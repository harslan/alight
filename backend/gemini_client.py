"""Concurrent Gemini Interactions API client for Alight geometry & life passes."""

from __future__ import annotations

import asyncio
import base64
from typing import Any

from google import genai

from image_utils import Resolution
from prompts import (
    MediumMode,
    build_depth_prompt,
    build_life_mask_prompt,
    build_normals_prompt,
)

GEMINI_MODEL = "gemini-nano-banana-3"
GEMINI_HTTP_OPTIONS = {"api_version": "v1beta"}


def _extract_image_bytes(interaction: Any, pass_name: str) -> bytes:
    """Extract raw PNG/image bytes from a Gemini Interaction response."""
    outputs = getattr(interaction, "outputs", None) or []
    text_notes: list[str] = []

    for output in outputs:
        out_type = getattr(output, "type", None)
        if out_type == "image":
            data = getattr(output, "data", None)
            if isinstance(data, bytes):
                return data
            if isinstance(data, str) and data:
                # Strip optional data URL prefix if present
                if "," in data and data.lstrip().startswith("data:"):
                    data = data.split(",", 1)[1]
                return base64.b64decode(data)
        elif out_type == "text":
            text = getattr(output, "text", None)
            if text:
                text_notes.append(text)

    # Fallback inspection if SDK returns nested steps
    for step in getattr(interaction, "steps", None) or []:
        for content in getattr(step, "content", None) or []:
            if getattr(content, "type", None) == "image":
                data = getattr(content, "data", None)
                if isinstance(data, bytes):
                    return data
                if isinstance(data, str) and data:
                    return base64.b64decode(data)

    detail = f" Model text: {' '.join(text_notes)[:300]}" if text_notes else ""
    raise RuntimeError(f"Gemini Interactions API returned no image output for '{pass_name}'.{detail}")


async def _run_interaction_call(
    client: genai.Client,
    albedo_b64: str,
    prompt: str,
    resolution: Resolution,
    pass_name: str,
) -> bytes:
    """Invoke a single client.interactions.create call off the event loop."""

    def _create() -> Any:
        return client.interactions.create(
            model=GEMINI_MODEL,
            input=[
                {
                    "type": "image",
                    "data": albedo_b64,
                    "mime_type": "image/png",
                },
                {
                    "type": "text",
                    "text": prompt,
                },
            ],
            response_format={
                "type": "image",
                "image_size": resolution,
                "mime_type": "image/png",
            },
            generation_config={"thinking_level": "high"},
        )

    interaction = await asyncio.to_thread(_create)
    return _extract_image_bytes(interaction, pass_name)


async def generate_maps_with_gemini(
    api_key: str,
    albedo_b64: str,
    medium_mode: MediumMode,
    resolution: Resolution,
) -> tuple[bytes, bytes, bytes]:
    """Run all 3 Gemini Interactions passes concurrently via asyncio.gather.

    Returns raw image bytes: (normals_bytes, depth_bytes, life_mask_bytes).
    """
    client = genai.Client(api_key=api_key, http_options=GEMINI_HTTP_OPTIONS)

    normals_prompt = build_normals_prompt(medium_mode)
    depth_prompt = build_depth_prompt(medium_mode)
    life_prompt = build_life_mask_prompt()

    normals_bytes, depth_bytes, life_bytes = await asyncio.gather(
        _run_interaction_call(client, albedo_b64, normals_prompt, resolution, "normals"),
        _run_interaction_call(client, albedo_b64, depth_prompt, resolution, "depth"),
        _run_interaction_call(client, albedo_b64, life_prompt, resolution, "life_mask"),
    )
    return normals_bytes, depth_bytes, life_bytes
