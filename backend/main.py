"""Alight FastAPI Backend — 3D Normals, Depth & Semantic Life Mask Generation."""

from __future__ import annotations

import logging
import os
import sys
from pathlib import Path
from typing import Literal

_BACKEND_DIR = Path(__file__).resolve().parent
if str(_BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(_BACKEND_DIR))

from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from gemini_client import GEMINI_MODEL, generate_maps_with_gemini
from image_utils import Resolution, normalize_uploaded_image, postprocess_generated_map
from mock_generator import generate_mock_maps
from prompts import MediumMode

# Load backend/.env if present
load_dotenv(_BACKEND_DIR / ".env")

logger = logging.getLogger("alight.backend")
logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")

ALLOWED_CONTENT_TYPES = {
    "image/png",
    "image/jpeg",
    "image/jpg",
    "image/webp",
    "application/octet-stream",  # fallback for clients that omit MIME type; validated by Pillow
}


def _get_api_key() -> str | None:
    key = (os.getenv("GEMINI_API_KEY") or "").strip()
    if not key or key.lower() == "your_key_here":
        return None
    return key


app = FastAPI(
    title="Alight API",
    description="Relight and animate any image with 3D surface normals, depth, and semantic life masks.",
    version="0.1.0",
)

# Enable CORS for the Vite dev server (and common local ports)
cors_origins = [
    origin.strip()
    for origin in os.getenv(
        "CORS_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173",
    ).split(",")
    if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class HealthResponse(BaseModel):
    status: Literal["ok"]
    gemini_configured: bool
    mock_mode_default: bool
    model: str


class ProcessResponse(BaseModel):
    albedo: str
    normals: str
    depth: str
    life_mask: str
    width: int
    height: int
    mock: bool = False


@app.get("/api/health", response_model=HealthResponse)
async def health_check() -> HealthResponse:
    """Return service health and whether Gemini API or Mock Mode is active."""
    api_key = _get_api_key()
    return HealthResponse(
        status="ok",
        gemini_configured=api_key is not None,
        mock_mode_default=api_key is None,
        model=GEMINI_MODEL,
    )


@app.post("/api/process", response_model=ProcessResponse)
async def process_image(
    image: UploadFile = File(..., description="Uploaded image file (PNG/JPG/WEBP)"),
    medium_mode: MediumMode = Form("depicted"),
    resolution: Resolution = Form("1K"),
    mock_form: bool = Form(False, alias="mock"),
    mock_query: bool = Query(False, alias="mock"),
) -> ProcessResponse:
    """Generate aligned 3D normals, relative depth, and semantic life mask for an image."""
    if image.content_type and image.content_type.lower() not in ALLOWED_CONTENT_TYPES:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported content type '{image.content_type}'. Upload PNG, JPG, or WEBP.",
        )

    raw_bytes = await image.read()
    try:
        albedo_img, albedo_b64, width, height = normalize_uploaded_image(
            raw_bytes, resolution=resolution
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    api_key = _get_api_key()
    use_mock = bool(mock_form or mock_query or api_key is None)

    if use_mock:
        logger.info(
            "Processing image (%dx%d, medium=%s, res=%s) in MOCK MODE",
            width,
            height,
            medium_mode,
            resolution,
        )
        normals_b64, depth_b64, life_b64 = generate_mock_maps(
            albedo_img, medium_mode=medium_mode
        )
        return ProcessResponse(
            albedo=albedo_b64,
            normals=normals_b64,
            depth=depth_b64,
            life_mask=life_b64,
            width=width,
            height=height,
            mock=True,
        )

    logger.info(
        "Processing image (%dx%d, medium=%s, res=%s) via Gemini Interactions API (%s)",
        width,
        height,
        medium_mode,
        resolution,
        GEMINI_MODEL,
    )
    try:
        normals_raw, depth_raw, life_raw = await generate_maps_with_gemini(
            api_key=api_key,
            albedo_b64=albedo_b64,
            medium_mode=medium_mode,
            resolution=resolution,
        )
    except Exception as exc:
        logger.exception("Gemini Interactions API call failed")
        raise HTTPException(
            status_code=502,
            detail=f"Gemini Interactions API error: {exc}",
        ) from exc

    target_size = (width, height)
    try:
        normals_b64 = postprocess_generated_map(normals_raw, target_size, is_depth=False)
        depth_b64 = postprocess_generated_map(depth_raw, target_size, is_depth=True)
        life_b64 = postprocess_generated_map(life_raw, target_size, is_depth=False)
    except Exception as exc:
        logger.exception("Failed to post-process generated maps")
        raise HTTPException(
            status_code=500,
            detail=f"Map post-processing error: {exc}",
        ) from exc

    return ProcessResponse(
        albedo=albedo_b64,
        normals=normals_b64,
        depth=depth_b64,
        life_mask=life_b64,
        width=width,
        height=height,
        mock=False,
    )


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
