"""
auto-bg — FastAPI Backend (Local Open-Source AI Version)
=========================
Serves the static SPA and handles local GPU inference for
background removal (BiRefNet) and generation (SDXL Inpaint).

Run:
    uvicorn main:app --reload
"""

import base64
import io
import logging
import asyncio
import numpy as np
from PIL import Image

from fastapi import FastAPI, File, Form, UploadFile
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

import torch
from diffusers import StableDiffusionXLInpaintPipeline

# For background removal
import rembg

# ──────────────────────────────────────────────
# Logging
# ──────────────────────────────────────────────
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("auto-bg-local")

# ──────────────────────────────────────────────
# Global Variables for Models
# ──────────────────────────────────────────────
# We use an asyncio.Lock to ensure only one heavy inference
# runs at a time, preventing Out-Of-Memory (OOM) errors.
inference_lock = asyncio.Lock()

device = "cuda" if torch.cuda.is_available() else "cpu"
logger.info(f"PyTorch Device selected: {device}")

# We will load the models lazily on startup to avoid blocking module import
sdxl_pipeline = None
rembg_session = None

async def init_models():
    """Load models into global memory on startup."""
    global sdxl_pipeline, rembg_session
    
    logger.info("Loading Rembg BiRefNet Session...")
    try:
        rembg_session = rembg.new_session("birefnet-general")
        logger.info("BiRefNet session loaded successfully.")
    except Exception as e:
        logger.error(f"Failed to load BiRefNet: {e}")

    logger.info("Loading SDXL Inpaint Pipeline...")
    try:
        sdxl_pipeline = StableDiffusionXLInpaintPipeline.from_pretrained(
            "diffusers/stable-diffusion-xl-1.0-inpainting-0.1",
            torch_dtype=torch.float16 if device == "cuda" else torch.float32,
            variant="fp16" if device == "cuda" else None,
            use_safetensors=True
        )
        sdxl_pipeline.to(device)
        logger.info("SDXL Inpaint Pipeline loaded successfully.")
    except Exception as e:
        logger.error(f"Failed to load SDXL Pipeline: {e}")

# ──────────────────────────────────────────────
# FastAPI App
# ──────────────────────────────────────────────
app = FastAPI(
    title="auto-bg API (Local AI)",
    description="Local AI Background Removal & Generation",
    version="3.0.0",
)

@app.on_event("startup")
async def startup_event():
    await init_models()

# ═══════════════════════════════════════════════
# Endpoint 1 — Dicut (Remove Background)
# ═══════════════════════════════════════════════

@app.post("/api/dicut")
async def dicut_remove_background(
    file: UploadFile = File(..., description="Image file to remove background from")
):
    """
    Remove the background from an uploaded image using local BiRefNet via rembg.
    """
    if rembg_session is None:
        return JSONResponse(status_code=503, content={"success": False, "error": "Model not loaded."})

    try:
        image_bytes = await file.read()
        input_image = Image.open(io.BytesIO(image_bytes)).convert("RGBA")
        
        async with inference_lock:
            logger.info("Processing Dicut (BiRefNet) for '%s'", file.filename)
            # Run rembg synchronously in a background thread to avoid blocking the event loop
            # although for a simple local app, we can just call it directly in the thread.
            output_image = rembg.remove(input_image, session=rembg_session)
        
        # Convert back to base64
        buffered = io.BytesIO()
        output_image.save(buffered, format="PNG")
        result_b64 = base64.b64encode(buffered.getvalue()).decode("utf-8")
        
        logger.info("Dicut success for '%s'", file.filename)
        return {"success": True, "image_base64": result_b64}
        
    except Exception as exc:
        logger.error("Error calling Dicut: %s", exc)
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": f"Internal error: {str(exc)}"},
        )


# ═══════════════════════════════════════════════
# Endpoint 2 — Add BG (Generate AI Background)
# ═══════════════════════════════════════════════

@app.post("/api/add-bg")
async def add_background(
    file: UploadFile = File(..., description="Transparent-background image"),
    prompt: str = Form(..., description="Background description prompt"),
    inference_steps: int = Form(30, description="Number of inference steps"),
    guidance_scale: float = Form(7.5, description="Guidance scale")
):
    """
    Generate an AI background for a transparent image using local SDXL Inpainting.
    The transparent area of the input is treated as the mask (area to inpaint).
    """
    if sdxl_pipeline is None:
        return JSONResponse(status_code=503, content={"success": False, "error": "SDXL Model not loaded."})

    try:
        image_bytes = await file.read()
        input_image = Image.open(io.BytesIO(image_bytes)).convert("RGBA")
        
        # Extract the alpha channel as a mask.
        # Pixels where alpha == 0 should be inpainted (white in mask),
        # where alpha > 0 should be preserved (black in mask).
        # We need to create a mask where the background (transparent) is white (255)
        # and the foreground (opaque) is black (0).
        alpha_channel = input_image.split()[3]
        mask_array = np.array(alpha_channel)
        
        # Invert: alpha=0 becomes 255 (inpainting region)
        # alpha=255 becomes 0 (preserved region)
        mask_array = 255 - mask_array
        
        # Create PIL mask image
        mask_image = Image.fromarray(mask_array).convert("RGB")
        
        # SDXL Inpainting expects input image to be RGB
        rgb_input = input_image.convert("RGB")
        
        # Optional: Resize inputs to 1024x1024 to match SDXL expected resolution,
        # otherwise we might get poor results or OOM on weird aspect ratios.
        max_size = 1024
        orig_width, orig_height = rgb_input.size
        ratio = min(max_size/orig_width, max_size/orig_height)
        
        # Ensure dimensions are multiples of 8 for stable diffusion
        if ratio < 1.0:
            new_width = int((orig_width * ratio) // 8 * 8)
            new_height = int((orig_height * ratio) // 8 * 8)
            new_size = (new_width, new_height)
        else:
            new_width = int(orig_width // 8 * 8)
            new_height = int(orig_height // 8 * 8)
            new_size = (new_width, new_height)
            
        rgb_input = rgb_input.resize(new_size, Image.Resampling.LANCZOS)
        mask_image = mask_image.resize(new_size, Image.Resampling.LANCZOS)
        input_image_resized = input_image.resize(new_size, Image.Resampling.LANCZOS)

        async with inference_lock:
            logger.info("Running SDXL Inpaint — prompt='%s', steps=%d", prompt[:60], inference_steps)
            
            # Using torch.inference_mode for better performance
            with torch.inference_mode():
                result = sdxl_pipeline(
                    prompt=prompt,
                    image=rgb_input,
                    mask_image=mask_image,
                    num_inference_steps=inference_steps,
                    guidance_scale=guidance_scale
                ).images[0]
            
            # Now composite the original foreground onto the generated image to ensure
            # it is perfectly preserved (sometimes SDXL alters the unmasked area slightly).
            final_composite = Image.alpha_composite(result.convert("RGBA"), input_image_resized)
        
        # Convert back to base64
        buffered = io.BytesIO()
        final_composite.save(buffered, format="PNG")
        result_b64 = base64.b64encode(buffered.getvalue()).decode("utf-8")
        
        logger.info("Add-BG success")
        return {"success": True, "image_base64": result_b64}
        
    except Exception as exc:
        logger.error("Error calling Add-BG: %s", exc)
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": f"Internal error: {str(exc)}"},
        )


# ═══════════════════════════════════════════════
# Serve Static Files (SPA)
# MUST be mounted LAST so the /api/* routes above
# are matched before the catch-all static handler.
# ═══════════════════════════════════════════════
app.mount("/", StaticFiles(directory="static", html=True), name="static")
