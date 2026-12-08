"""Image validation, normalization, encoding, and map post-processing utilities."""

from __future__ import annotations

import base64
import io
from typing import Literal

from PIL import Image, ImageFilter, ImageOps

Resolution = Literal["1K", "2K"]

RESOLUTION_MAX_DIM: dict[Resolution, int] = {
    "1K": 1024,
    "2K": 2048,
}

SUPPORTED_FORMATS = {"PNG", "JPEG", "WEBP"}


def image_to_png_base64(image: Image.Image) -> str:
    """Encode a PIL Image as lossless PNG and return raw base64 UTF-8 string."""
    buf = io.BytesIO()
    image.save(buf, format="PNG", compress_level=6)
    return base64.b64encode(buf.getvalue()).decode("ascii")


def normalize_uploaded_image(
    raw_bytes: bytes,
    resolution: Resolution = "1K",
) -> tuple[Image.Image, str, int, int]:
    """Validate and normalize an uploaded PNG/JPG/WEBP image to lossless RGB PNG.

    Resizes down proportionally if the longest dimension exceeds the target limit
    (1024px for 1K, 2048px for 2K). Returns (pil_image, base64_png, width, height).
    """
    if not raw_bytes:
        raise ValueError("Uploaded image file is empty.")

    try:
        with Image.open(io.BytesIO(raw_bytes)) as opened:
            fmt = (opened.format or "").upper()
            if fmt not in SUPPORTED_FORMATS:
                raise ValueError(
                    f"Unsupported image format '{fmt or 'unknown'}'. "
                    "Supported formats: PNG, JPG/JPEG, WEBP."
                )
            transposed = ImageOps.exif_transpose(opened)
            img = _to_rgb(transposed)
    except ValueError:
        raise
    except Exception as exc:
        raise ValueError(f"Could not decode uploaded image: {exc}") from exc

    max_dim = RESOLUTION_MAX_DIM[resolution]
    width, height = img.size
    longest = max(width, height)
    if longest > max_dim:
        scale = max_dim / float(longest)
        new_width = max(1, int(round(width * scale)))
        new_height = max(1, int(round(height * scale)))
        img = img.resize((new_width, new_height), Image.Resampling.LANCZOS)
        width, height = img.size

    b64_png = image_to_png_base64(img)
    return img, b64_png, width, height


def postprocess_generated_map(
    raw_png_bytes: bytes,
    target_size: tuple[int, int],
    *,
    is_depth: bool = False,
) -> str:
    """Resize a generated PNG map to exact target_size and clean depth maps.

    Depth maps are converted to grayscale ('L') and passed through a 3x3 median
    filter to eliminate edge anti-aliasing artifacts.
    """
    with Image.open(io.BytesIO(raw_png_bytes)) as opened:
        if is_depth:
            img = opened.convert("L")
            if img.size != target_size:
                img = img.resize(target_size, Image.Resampling.LANCZOS)
            img = img.filter(ImageFilter.MedianFilter(size=3))
        else:
            img = _to_rgb(opened)
            if img.size != target_size:
                img = img.resize(target_size, Image.Resampling.LANCZOS)

    return image_to_png_base64(img)


def _to_rgb(img: Image.Image) -> Image.Image:
    """Convert any PIL image cleanly to RGB, compositing transparency onto black."""
    if img.mode == "RGB":
        return img.copy()
    if img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info):
        rgba = img.convert("RGBA")
        background = Image.new("RGB", rgba.size, (0, 0, 0))
        background.paste(rgba, mask=rgba.split()[3])
        return background
    return img.convert("RGB")
