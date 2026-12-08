"""Prompt templates for Alight's concurrent Gemini Interactions API passes."""

from typing import Literal

MediumMode = Literal["depicted", "physical"]

NORMALS_BASE_PROMPT = (
    "Generate a camera-space 3D surface normal map aligned 1:1 with every pixel "
    "(+x right, +y up, +z toward viewer; R=(1-nx)/2*255, G=(1+ny)/2*255, B=(1+nz)/2*255): "
    "camera-facing (+Z) is light blue (128,128,255), left (-X) is pinkish red (255,128,128), "
    "right (+X) is teal (0,128,128), up (+Y) is light green (128,255,128), "
    "down (-Y) is purple (128,0,128), stripping away lighting, shadows, and textures."
)

NORMALS_MEDIUM_CLAUSES: dict[MediumMode, str] = {
    "depicted": (
        " If the image depicts a painting, drawing, illustration, or printed photograph, "
        "ignore the flat canvas, paper creases, or glass and predict the true 3D surface "
        "normals of the depicted scene and subjects inside it."
    ),
    "physical": (
        " Predict the physical surface normals of the actual medium "
        "(e.g., flat glass, canvas texture, paper folds) rather than what is depicted inside."
    ),
}

DEPTH_BASE_PROMPT = (
    "Generate a dense, smooth, pixel-aligned 1:1 grayscale depth map of this image. "
    "Pure white (#FFFFFF) represents the closest foreground pixels to the camera, and "
    "pure black (#000000) represents the farthest background pixels. "
    "Smooth continuous gradients only, no textures, no lighting, no text, no borders."
)

DEPTH_MEDIUM_CLAUSES: dict[MediumMode, str] = {
    "depicted": (
        " If the image depicts a painting, drawing, illustration, or printed photograph, "
        "ignore the flat canvas, paper creases, or glass and predict the true 3D relative "
        "depth of the depicted scene and subjects inside it."
    ),
    "physical": (
        " Predict the physical surface depth of the actual medium "
        "(e.g., flat glass, canvas texture, paper folds) rather than what is depicted inside."
    ),
}

LIFE_MASK_PROMPT = (
    "Generate a 1:1 pixel-aligned RGB semantic mask on a pure black (#000000) background "
    "with no original textures or shading, encoding three independent motion and lighting "
    "channels: RED (255,0,0) for organic breathing/pulsing areas (torso, chest, living body); "
    "GREEN (0,255,0) for elements that sway in wind (hair, capes, fabric edges, foliage, "
    "water, smoke); BLUE (0,0,255) for truly self-illuminating light sources only (fire, "
    "flames, candles, lamps, neon, magic spells, glowing screens, or supernaturally glowing "
    "eyes — do NOT mask normal human eyes or skin). Channels may overlap additively. "
    "Everything else must be pure black (#000000)."
)


def build_normals_prompt(medium_mode: MediumMode) -> str:
    return NORMALS_BASE_PROMPT + NORMALS_MEDIUM_CLAUSES[medium_mode]


def build_depth_prompt(medium_mode: MediumMode) -> str:
    return DEPTH_BASE_PROMPT + DEPTH_MEDIUM_CLAUSES[medium_mode]


def build_life_mask_prompt() -> str:
    return LIFE_MASK_PROMPT
