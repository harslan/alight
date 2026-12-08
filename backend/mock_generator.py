"""Synthetic map generator for Alight's Mock Mode (no Gemini API calls required)."""

from __future__ import annotations

import numpy as np
from PIL import Image, ImageFilter

from image_utils import image_to_png_base64
from prompts import MediumMode


def generate_mock_maps(
    albedo_img: Image.Image,
    medium_mode: MediumMode = "depicted",
) -> tuple[str, str, str]:
    """Generate physically valid synthetic normals, depth, and life mask PNGs.

    Returns base64-encoded PNG strings: (normals_b64, depth_b64, life_mask_b64).
    """
    width, height = albedo_img.size
    gray = albedo_img.convert("L")
    luma = np.asarray(gray, dtype=np.float32) / 255.0

    # Normalized image coordinates: x in [-1, 1] left->right, y in [-1, 1] top->bottom
    xs = np.linspace(-1.0, 1.0, width, dtype=np.float32)
    ys = np.linspace(-1.0, 1.0, height, dtype=np.float32)
    grid_x, grid_y = np.meshgrid(xs, ys)

    # Smooth luminance cue for composition-aware relief
    blur_radius = max(3.0, min(width, height) * 0.025)
    smooth_luma = (
        np.asarray(gray.filter(ImageFilter.GaussianBlur(radius=blur_radius)), dtype=np.float32)
        / 255.0
    )

    if medium_mode == "physical":
        # Flat physical medium (canvas / paper / glass) with gentle warp & weave
        wave = 0.04 * np.sin(grid_x * np.pi * 1.5) * np.cos(grid_y * np.pi * 1.2)
        depth_float = np.clip(0.84 + wave, 0.0, 1.0)

        # Fine canvas weave micro-normals
        px = np.arange(width, dtype=np.float32)[None, :]
        py = np.arange(height, dtype=np.float32)[:, None]
        weave = 0.008 * (np.sin(px * 0.9) + np.sin(py * 0.9))
        height_field = depth_float + weave
        strength = 1.6
    else:
        # Depicted 3D scene: foreground-centered subject dome blended with smooth luminance
        radial_sq = (grid_x / 0.85) ** 2 + ((grid_y - 0.08) / 0.95) ** 2
        dome = np.exp(-radial_sq * 1.15)
        depth_float = np.clip(0.12 + 0.58 * dome + 0.30 * smooth_luma, 0.0, 1.0)

        # Fine detail cue for crisp relighting normals
        detail_radius = max(1.0, min(width, height) * 0.004)
        detail_luma = (
            np.asarray(gray.filter(ImageFilter.GaussianBlur(radius=detail_radius)), dtype=np.float32)
            / 255.0
        )
        height_field = 0.72 * depth_float + 0.28 * detail_luma
        strength = 3.2

    # --- 1. Depth Map (smooth grayscale + 3x3 median filter) ---
    depth_u8 = np.clip(np.round(depth_float * 255.0), 0, 255).astype(np.uint8)
    depth_img = Image.fromarray(depth_u8, mode="L").filter(ImageFilter.MedianFilter(size=3))
    depth_b64 = image_to_png_base64(depth_img)

    # --- 2. Camera-Space 3D Surface Normals ---
    # +x right, +y up, +z toward viewer
    # np.gradient returns (d/dy_down, d/dx_right)
    dh_dy_down, dh_dx_right = np.gradient(height_field)
    scale = strength * (min(width, height) / 128.0)

    # Surface normal of z = h(x, y): (-dh/dx, -dh/dy_up, 1) = (-dh/dx_right, +dh/dy_down, 1)
    nx = -dh_dx_right * scale
    ny = dh_dy_down * scale
    nz = np.ones_like(nx, dtype=np.float32)

    norm = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6
    nx /= norm
    ny /= norm
    nz /= norm

    # Exact encoding from prompt:
    # R=(1-nx)/2*255, G=(1+ny)/2*255, B=(1+nz)/2*255
    r_chan = np.clip(np.round(((1.0 - nx) * 0.5) * 255.0), 0, 255).astype(np.uint8)
    g_chan = np.clip(np.round(((1.0 + ny) * 0.5) * 255.0), 0, 255).astype(np.uint8)
    b_chan = np.clip(np.round(((1.0 + nz) * 0.5) * 255.0), 0, 255).astype(np.uint8)
    normals_arr = np.stack([r_chan, g_chan, b_chan], axis=-1)
    normals_img = Image.fromarray(normals_arr, mode="RGB")
    normals_b64 = image_to_png_base64(normals_img)

    # --- 3. Semantic Life Mask (RGB on pure black #000000) ---
    # RED: organic breathing/pulsing (lower-center torso/subject region)
    torso_dist = (grid_x / 0.45) ** 2 + ((grid_y - 0.32) / 0.42) ** 2
    torso_mask = np.clip(1.0 - torso_dist, 0.0, 1.0) ** 1.5
    subject_weight = np.clip((smooth_luma - 0.08) / 0.35, 0.0, 1.0)
    life_r = torso_mask * (0.35 + 0.65 * subject_weight)

    # GREEN: wind sway (edges, flowing hair/fabric/foliage perimeter)
    edge_mag = np.sqrt(dh_dx_right**2 + dh_dy_down**2)
    edge_norm = edge_mag / (np.percentile(edge_mag, 98) + 1e-5)
    sway_band = np.exp(-((grid_x / 0.72) ** 2 + ((grid_y + 0.12) / 0.68) ** 2) * 1.4)
    life_g = np.clip(edge_norm * 1.15 * sway_band, 0.0, 1.0)
    life_g = np.where(life_g > 0.14, life_g, 0.0)

    # BLUE: emissive / specular highlights (brightest ~4% of pixels, gently bloomed)
    hi_thresh = max(0.72, float(np.percentile(luma, 96)))
    emissive_raw = np.clip((luma - hi_thresh) / max(1e-4, 1.0 - hi_thresh), 0.0, 1.0)
    emissive_img = Image.fromarray(
        np.clip(np.round(emissive_raw * 255.0), 0, 255).astype(np.uint8), mode="L"
    ).filter(ImageFilter.GaussianBlur(radius=max(1.5, min(width, height) * 0.006)))
    life_b = np.asarray(emissive_img, dtype=np.float32) / 255.0
    life_b = np.where(life_b > 0.12, np.clip(life_b * 1.6, 0.0, 1.0), 0.0)

    if medium_mode == "physical":
        # Flat physical objects have minimal organic breathing/sway, keep subtle speculars
        life_r *= 0.0
        life_g *= 0.15

    life_arr = np.stack(
        [
            np.clip(np.round(life_r * 255.0), 0, 255).astype(np.uint8),
            np.clip(np.round(life_g * 255.0), 0, 255).astype(np.uint8),
            np.clip(np.round(life_b * 255.0), 0, 255).astype(np.uint8),
        ],
        axis=-1,
    )
    life_img = Image.fromarray(life_arr, mode="RGB")
    life_b64 = image_to_png_base64(life_img)

    return normals_b64, depth_b64, life_b64
