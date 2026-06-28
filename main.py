"""
auto-bg — FastAPI Backend
=========================
Serves the static SPA and proxies image-processing requests
to the Photoroom API.

Run:
    uvicorn main:app --reload
"""

import base64
import logging

from fastapi import FastAPI, File, Form, Header, UploadFile
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
import requests as http_client  # Alias to avoid confusion with FastAPI's Request

# ──────────────────────────────────────────────
# Logging
# ──────────────────────────────────────────────
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("auto-bg")

# ──────────────────────────────────────────────
# FastAPI App
# ──────────────────────────────────────────────
app = FastAPI(
    title="auto-bg API",
    description="AI Background Removal & Generation powered by Photoroom",
    version="2.0.0",
)


# ═══════════════════════════════════════════════
# Endpoint 1 — Dicut (Remove Background)
# ═══════════════════════════════════════════════

@app.post("/api/dicut")
async def dicut_remove_background(
    file: UploadFile = File(..., description="Image file to remove background from"),
    x_api_key: str = Header(..., description="Photoroom API Key"),
):
    """
    Remove the background from an uploaded image.

    Proxies the request to the Photoroom Remove-Background API.

    - **Photoroom endpoint**: POST https://sdk.photoroom.com/v1/segment
    - **Input**: Any image (PNG, JPG, WEBP)
    - **Output**: PNG with transparent background (returned as base64 in JSON)
    """
    image_bytes = await file.read()

    # ──────────────────────────────────────────────────────────────────
    # PHOTOROOM API CALL — Remove Background (Dicut)
    #
    # Endpoint : POST https://sdk.photoroom.com/v1/segment
    # Headers  : x-api-key: <Photoroom API key>
    # Body (multipart/form-data):
    #   image_file : the uploaded image
    #
    # The API returns raw PNG bytes with a transparent background.
    #
    # Optional parameters you can add to `files` or `data`:
    #   - size     : output size (e.g. "hd", "medium")
    #   - format   : output format ("png", "jpg")
    #   - channels : color channels ("rgba", "rgb")
    #   - bg_color : solid background color (e.g. "#FFFFFF")
    #
    # Docs: https://www.photoroom.com/api/docs#tag/Background-Removal
    # ──────────────────────────────────────────────────────────────────
    url = "https://sdk.photoroom.com/v1/segment"
    headers = {"x-api-key": x_api_key}
    files = {
        "image_file": (
            file.filename or "input.png",
            image_bytes,
            file.content_type or "image/png",
        )
    }

    try:
        logger.info("Calling Photoroom Dicut API for '%s'", file.filename)
        response = http_client.post(url, headers=headers, files=files, timeout=60)

        if response.status_code == 200:
            result_b64 = base64.b64encode(response.content).decode("utf-8")
            logger.info("Dicut success for '%s'", file.filename)
            return {"success": True, "image_base64": result_b64}
        else:
            logger.warning(
                "Dicut API error %d: %s", response.status_code, response.text[:200]
            )
            return JSONResponse(
                status_code=response.status_code,
                content={"success": False, "error": response.text},
            )
    except http_client.exceptions.Timeout:
        return JSONResponse(
            status_code=504,
            content={"success": False, "error": "Photoroom API timed out."},
        )
    except http_client.exceptions.RequestException as exc:
        logger.error("Network error calling Dicut API: %s", exc)
        return JSONResponse(
            status_code=502,
            content={"success": False, "error": f"Network error: {exc}"},
        )


# ═══════════════════════════════════════════════
# Endpoint 2 — Add BG (Generate AI Background)
# ═══════════════════════════════════════════════

@app.post("/api/add-bg")
async def add_background(
    file: UploadFile = File(..., description="Transparent-background image"),
    prompt: str = Form(..., description="Background description prompt"),
    x_api_key: str = Header(..., description="Photoroom API Key"),
):
    """
    Generate an AI background for a transparent image.

    Proxies the request to the Photoroom Background-Generation API.

    - **Photoroom endpoint**: POST https://sdk.photoroom.com/v1/instant-backgrounds
    - **Input**: PNG with transparent background + text prompt
    - **Output**: Composited image with AI background (returned as base64 in JSON)
    """
    image_bytes = await file.read()

    # ──────────────────────────────────────────────────────────────────
    # PHOTOROOM API CALL — Generate AI Background
    #
    # Endpoint : POST https://image-api.photoroom.com/v2/edit
    # Headers  : x-api-key: <Photoroom API key>
    # Body (multipart/form-data):
    #   imageFile         : the transparent-background image
    #   background.prompt : text describing the desired background
    #
    # The API returns a composited image with the generated background.
    #
    # Docs: https://docs.photoroom.com/image-editing-api/which-endpoints-are-available
    # ──────────────────────────────────────────────────────────────────
    url = "https://image-api.photoroom.com/v2/edit"
    headers = {"x-api-key": x_api_key}
    files = {
        "imageFile": (
            file.filename or "input.png",
            image_bytes,
            file.content_type or "image/png",
        )
    }
    data = {"background.prompt": prompt}

    try:
        logger.info("Calling Photoroom Add-BG API — prompt='%s'", prompt[:60])
        response = http_client.post(
            url, headers=headers, files=files, data=data, timeout=90
        )

        if response.status_code == 200:
            result_b64 = base64.b64encode(response.content).decode("utf-8")
            logger.info("Add-BG success")
            return {"success": True, "image_base64": result_b64}
        else:
            logger.warning(
                "Add-BG API error %d: %s", response.status_code, response.text[:200]
            )
            return JSONResponse(
                status_code=response.status_code,
                content={"success": False, "error": response.text},
            )
    except http_client.exceptions.Timeout:
        return JSONResponse(
            status_code=504,
            content={"success": False, "error": "Photoroom API timed out."},
        )
    except http_client.exceptions.RequestException as exc:
        logger.error("Network error calling Add-BG API: %s", exc)
        return JSONResponse(
            status_code=502,
            content={"success": False, "error": f"Network error: {exc}"},
        )


# ═══════════════════════════════════════════════
# Serve Static Files (SPA)
# MUST be mounted LAST so the /api/* routes above
# are matched before the catch-all static handler.
# ═══════════════════════════════════════════════
app.mount("/", StaticFiles(directory="static", html=True), name="static")
