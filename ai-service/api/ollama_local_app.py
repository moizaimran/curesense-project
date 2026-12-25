# ==============================================================================
# api/ollama_local_app.py — Local FastAPI service for dev/testing
#
# Reuses all preprocessing from medgemma_app.py (CT HU windowing, DICOM
# extraction, montage) but calls Ollama instead of loading a local model.
# No GPU or torch required — preprocessing runs on CPU.
#
# Usage:
#   cd curesense/ai-service
#   source venv_local/bin/activate
#   uvicorn api.ollama_local_app:app --port 5002 --reload
#
# Backend .env:
#   MEDGEMMA_SERVICE_URL=http://localhost:5002
#   OLLAMA_URL=   (leave empty — this service calls Ollama directly)
# ==============================================================================

from __future__ import annotations

import base64
import io
import json
import os
import zipfile
from typing import Optional

import numpy as np
import requests
from fastapi import FastAPI, HTTPException
from PIL import Image, ImageOps, ImageFile
ImageFile.LOAD_TRUNCATED_IMAGES = True
from pydantic import BaseModel

app = FastAPI(title="CureSense Ollama Local Service", version="1.0")

OLLAMA_URL   = os.environ.get("OLLAMA_URL",   "http://localhost:11434")
OLLAMA_MODEL = os.environ.get("OLLAMA_MODEL", "medgemma:4b")

MAX_SLICES      = 85
INFERENCE_SLICES = 4


# ── CT/MRI preprocessing (identical to medgemma_app.py) ──────────────────────

def _apply_hu_window(arr: np.ndarray, wl: float, ww: float) -> np.ndarray:
    lo, hi = wl - ww / 2.0, wl + ww / 2.0
    return np.clip((arr - lo) / (hi - lo), 0.0, 1.0)


def _ct_slices_to_images(volume: np.ndarray) -> list:
    total  = volume.shape[0]
    step   = max(1, total // MAX_SLICES)
    slices = volume[::step][:MAX_SLICES]
    images = []
    for sl in slices:
        r = (_apply_hu_window(sl, wl=0,  ww=2048) * 255).astype(np.uint8)
        g = (_apply_hu_window(sl, wl=40, ww=350)  * 255).astype(np.uint8)
        b = (_apply_hu_window(sl, wl=40, ww=80)   * 255).astype(np.uint8)
        images.append(Image.fromarray(np.stack([r, g, b], axis=-1), mode="RGB"))
    return images


def _mri_slices_to_images(volume: np.ndarray) -> list:
    v_min, v_max = float(volume.min()), float(volume.max())
    norm = np.zeros_like(volume, dtype=np.uint8) if v_max == v_min else (
        (volume - v_min) / (v_max - v_min) * 255
    ).astype(np.uint8)
    total  = norm.shape[0]
    step   = max(1, total // MAX_SLICES)
    slices = norm[::step][:MAX_SLICES]
    return [Image.fromarray(sl, mode="L").convert("RGB") for sl in slices]


def _create_thumbnail_montage(images: list, max_tiles: int = 9, tile_size: int = 128) -> str:
    if not images:
        return ""
    n    = min(len(images), max_tiles)
    picks = images[:n] if len(images) <= n else [
        images[int(round(i / (n - 1) * (len(images) - 1)))] for i in range(n)
    ] if n > 1 else [images[0]]
    cols    = min(3, n)
    rows    = (n + cols - 1) // cols
    montage = Image.new("RGB", (cols * tile_size, rows * tile_size), (0, 0, 0))
    for idx, img in enumerate(picks):
        thumb = img.copy().convert("RGB")
        thumb.thumbnail((tile_size, tile_size), Image.LANCZOS)
        x = (idx % cols) * tile_size + (tile_size - thumb.width) // 2
        y = (idx // cols) * tile_size + (tile_size - thumb.height) // 2
        montage.paste(thumb, (x, y))
    buf = io.BytesIO()
    montage.save(buf, format="JPEG", quality=65)
    return base64.b64encode(buf.getvalue()).decode()


def _ext(name: str) -> str:
    return "." + name.rsplit(".", 1)[-1].lower() if "." in name.split("/")[-1] else ""


def _load_volume_from_zip(zip_bytes: bytes, modality: str) -> list:
    import pydicom

    _DCM_EXTS  = {".dcm"}
    _IMG_EXTS  = {".jpg", ".jpeg", ".png"}
    _SKIP_NAMES = {"dicomdir", "dicom_dir"}

    with zipfile.ZipFile(io.BytesIO(zip_bytes)) as zf:
        all_names = [n for n in zf.namelist() if not n.endswith("/")]

        dcm_names = sorted([n for n in all_names if _ext(n) in _DCM_EXTS])

        if not dcm_names:
            candidates = [n for n in all_names if _ext(n) == "" and n.split("/")[-1].lower() not in _SKIP_NAMES]
            for name in candidates:
                try:
                    header = zf.read(name)[:132]
                    if len(header) >= 132 and header[128:132] == b"DICM":
                        dcm_names.append(name)
                except Exception:
                    pass
            dcm_names.sort()

        if any(_ext(n) in {".par", ".rec"} for n in all_names):
            raise ValueError("Philips PAR/REC format is not supported. Please export as DICOM.")

        if dcm_names:
            slices_raw = []
            for name in dcm_names:
                try:
                    dcm = pydicom.dcmread(io.BytesIO(zf.read(name)))
                    slices_raw.append(dcm)
                except Exception:
                    continue

            if not slices_raw:
                raise ValueError("No readable DICOM slices found.")

            series_map: dict = {}
            for dcm in slices_raw:
                uid = getattr(dcm, "SeriesInstanceUID", "__none__")
                series_map.setdefault(uid, []).append(dcm)
            if len(series_map) > 1:
                best_uid = max(series_map, key=lambda u: len(series_map[u]))
                slices_raw = series_map[best_uid]

            def _sort_key(d):
                try:    return float(d.ImagePositionPatient[2])
                except: pass
                try:    return float(d.InstanceNumber)
                except: return 0.0

            slices_raw.sort(key=_sort_key)

            arrays = []
            for dcm in slices_raw:
                try:
                    arr = pydicom.pixels.apply_rescale(dcm.pixel_array, dcm).astype(np.float32)
                except Exception:
                    try:    arr = dcm.pixel_array.astype(np.float32)
                    except: continue
                if arr.ndim == 2:
                    arrays.append(arr)

            if not arrays:
                raise ValueError("Could not decode DICOM pixel data.")

            volume = np.stack(arrays)
            return _ct_slices_to_images(volume) if modality.upper() == "CT" else _mri_slices_to_images(volume)

        img_names = sorted([n for n in all_names if _ext(n) in _IMG_EXTS])
        if img_names:
            images = []
            for name in img_names:
                try:    images.append(Image.open(io.BytesIO(zf.read(name))).convert("RGB"))
                except: pass
            if images:
                return images

    raise ValueError("No recognised medical image files found in the ZIP.")


# ── Quality check ─────────────────────────────────────────────────────────────

def _check_quality(img: Image.Image) -> str | None:
    gray = np.array(img.convert("L"), dtype=np.float32)
    mean = gray.mean()
    if mean < 10:
        return "Image appears very dark — results may be unreliable."
    if mean > 245:
        return "Image appears overexposed — results may be unreliable."
    return None


# ── Prompts ───────────────────────────────────────────────────────────────────

# Layer 1 — System-level enforcement via Ollama's system field.
# Processed before the user prompt; much harder for the model to ignore.
_SYSTEM_PROMPT = """\
You are a strict medical imaging classifier integrated into a clinical platform.

ABSOLUTE RULE: If the image is not a genuine medical scan (X-ray, CT, or MRI), \
you MUST output exactly this JSON and nothing else:
{"not_medical": true, "message": "This does not appear to be a medical image. Please upload a valid X-ray, CT scan, or MRI."}

Images that are NOT medical scans include but are not limited to:
- Photos of people, faces, selfies, portraits
- Screenshots, app interfaces, documents, text, PDFs
- Food, objects, animals, nature, scenery
- Drawings, diagrams, charts, illustrations
- Ultrasound, fundus, dermatoscopy, or any non-radiological image

When in doubt, always output the not_medical JSON. Never attempt to describe or analyse a non-medical image.\
"""

# Layer 2 — Stronger per-modality user prompts with explicit rejection examples.
_XRAY_PROMPT_BASE = """\
Analyse this image as a radiologist.

STEP 1 — Is this a genuine medical X-ray or radiograph?
Reject immediately if it looks like any of these: a photo of a person or face, a selfie, \
a screenshot, a document, food, an animal, scenery, a drawing, a chart, or anything other \
than a radiograph showing bone/soft-tissue structures under X-ray radiation.
If you have ANY doubt, treat it as non-medical.

If NOT a valid X-ray, your entire response must be exactly:
{"not_medical": true, "message": "This does not appear to be a medical image. Please upload a valid X-ray, CT scan, or MRI."}

STEP 2 — Only if it IS a genuine X-ray, respond with ONLY this JSON (no preamble, no explanation):
{
  "summary":          "<2-3 sentence plain-language description of what you see>",
  "findings":         ["<finding 1>", "<finding 2>"],
  "flagged_abnormal": false,
  "impression":       "<overall radiological impression>"
}
Set flagged_abnormal to true ONLY for clearly pathological findings (consolidation, effusion, mass, fracture, pneumothorax). Set false for a normal X-ray."""

_CT_MRI_PROMPT_BASE = """\
Analyse this image as a radiologist.

STEP 1 — Is this a genuine CT or MRI scan?
The image should show greyscale or colour-mapped cross-sectional anatomy (axial/coronal/sagittal slices). \
Reject immediately if it looks like a photo, selfie, screenshot, document, drawing, food, animal, scenery, \
or any non-radiological image. If you have ANY doubt, treat it as non-medical.

If NOT a valid CT or MRI, your entire response must be exactly:
{"not_medical": true, "message": "This does not appear to be a medical scan. Please upload a valid CT or MRI as a ZIP of DICOM images."}

STEP 2 — Only if it IS a genuine CT or MRI, respond with ONLY this JSON (no preamble, no explanation):
{
  "summary":          "<2-3 sentence description of the overall scan>",
  "findings":         ["<finding 1>", "<finding 2>"],
  "flagged_abnormal": false,
  "impression":       "<overall radiological impression>"
}
Set flagged_abnormal to true ONLY for clearly pathological findings (mass, haemorrhage, infarct, fracture, significant oedema). Set false for a normal scan."""


def _build_prompt(base: str, patient_age: int | None, clinical_context: str) -> str:
    extras = []
    if patient_age is not None: extras.append(f"Patient age: {patient_age} years.")
    if clinical_context:        extras.append(f"Clinical context: {clinical_context}")
    return base + ("\n\nAdditional context:\n" + "\n".join(extras) if extras else "")


# ── Ollama inference ──────────────────────────────────────────────────────────

def _image_to_base64(img: Image.Image) -> str:
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=90)
    return base64.b64encode(buf.getvalue()).decode()


def _call_ollama(prompt: str, image_b64: str) -> str:
    resp = requests.post(
        f"{OLLAMA_URL}/api/generate",
        json={
            "model":  OLLAMA_MODEL,
            "system": _SYSTEM_PROMPT,
            "prompt": prompt,
            "images": [image_b64],
            "stream": False,
        },
        timeout=180,
    )
    if resp.status_code != 200:
        raise HTTPException(status_code=502, detail=f"Ollama returned HTTP {resp.status_code}: {resp.text[:200]}")
    return resp.json().get("response", "")


# Layer 3 — Catch text-based rejections when the model ignores JSON formatting.
_REJECTION_PHRASES = [
    "not a medical", "not an x-ray", "not an xray", "not a ct", "not a mri",
    "not a scan", "this is not", "cannot analyze", "can't analyze",
    "doesn't appear to be", "does not appear to be", "not appear to be a medical",
    "i cannot", "i'm unable", "i am unable", "not medical", "selfie",
    "photograph of a person", "photo of a person", "not a radiograph",
    "no medical imaging", "unable to analyze", "not suitable", "not an image of",
]


def _parse_response(text: str) -> dict:
    start = text.find("{")
    end   = text.rfind("}") + 1
    if start != -1 and end > 0:
        try:
            return json.loads(text[start:end])
        except json.JSONDecodeError:
            pass
    lower = text.lower()
    if any(phrase in lower for phrase in _REJECTION_PHRASES):
        return {
            "not_medical": True,
            "message": "This does not appear to be a medical image. Please upload a valid X-ray, CT scan, or MRI.",
        }
    return {"summary": text.strip(), "findings": [], "flagged_abnormal": False, "impression": ""}


def _check_not_medical(result: dict):
    if result.get("not_medical"):
        raise HTTPException(
            status_code=422,
            detail=result.get("message", "This does not appear to be a medical image."),
        )


# ── Endpoints ─────────────────────────────────────────────────────────────────

class XrayRequest(BaseModel):
    image_base64:     str
    patient_age:      Optional[int] = None
    clinical_context: Optional[str] = None


class CtMriRequest(BaseModel):
    image_base64:     str
    modality:         Optional[str] = "ct"
    patient_age:      Optional[int] = None
    clinical_context: Optional[str] = None


@app.get("/health")
def health():
    return {"status": "ok", "model": OLLAMA_MODEL, "ollama_url": OLLAMA_URL}


def _decode_base64(b64: str) -> bytes:
    # Strip data URL prefix e.g. "data:image/png;base64,iVBO..."
    if "," in b64[:80]:
        b64 = b64.split(",", 1)[1]
    # Fix padding
    b64 = b64.strip()
    missing = len(b64) % 4
    if missing:
        b64 += "=" * (4 - missing)
    return base64.b64decode(b64)


@app.post("/analyze/xray")
def analyze_xray(req: XrayRequest):
    try:
        img_bytes = _decode_base64(req.image_base64)
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Invalid base64 image data: {exc}")

    try:
        img = ImageOps.exif_transpose(Image.open(io.BytesIO(img_bytes))).convert("RGB")
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Could not decode image: {exc}")

    quality_warning = _check_quality(img)
    prompt  = _build_prompt(_XRAY_PROMPT_BASE, req.patient_age, req.clinical_context or "")
    img_b64 = _image_to_base64(img)

    text   = _call_ollama(prompt, img_b64)
    result = _parse_response(text)
    _check_not_medical(result)

    if quality_warning:
        result["quality_warning"] = quality_warning
    return result


@app.post("/analyze/ct-mri")
def analyze_ct_mri(req: CtMriRequest):
    try:
        img_bytes = _decode_base64(req.image_base64)
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Invalid base64 data: {exc}")

    modality  = (req.modality or "ct").upper()
    volume_images = None

    if img_bytes[:4] == b"PK\x03\x04":
        try:
            volume_images = _load_volume_from_zip(img_bytes, modality)
        except Exception as exc:
            raise HTTPException(status_code=422, detail=str(exc))

    if volume_images is None:
        try:
            import pydicom
            dcm    = pydicom.dcmread(io.BytesIO(img_bytes))
            volume = pydicom.pixels.apply_rescale(dcm.pixel_array, dcm).astype(np.float32)
            if volume.ndim == 2:
                volume = volume[np.newaxis, ...]
            volume_images = _ct_slices_to_images(volume) if modality == "CT" else _mri_slices_to_images(volume)
        except Exception:
            pass

    if volume_images is None:
        try:
            volume_images = [Image.open(io.BytesIO(img_bytes)).convert("RGB")]
        except Exception as exc:
            raise HTTPException(status_code=422, detail=f"Could not decode image: {exc}")

    n = len(volume_images)
    if n <= INFERENCE_SLICES:
        selected = volume_images
    else:
        indices  = [int(round(i / (INFERENCE_SLICES - 1) * (n - 1))) for i in range(INFERENCE_SLICES)]
        selected = [volume_images[i] for i in indices]

    # Stack slices into a vertical montage (same as EC2 Flask approach)
    TILE   = 448
    canvas = Image.new("RGB", (TILE, TILE * len(selected)))
    for i, img in enumerate(selected):
        canvas.paste(img.resize((TILE, TILE), Image.LANCZOS), (0, i * TILE))

    prompt  = _build_prompt(_CT_MRI_PROMPT_BASE, req.patient_age, req.clinical_context or "")
    img_b64 = _image_to_base64(canvas)

    text   = _call_ollama(prompt, img_b64)
    result = _parse_response(text)
    _check_not_medical(result)

    result["modality"]   = modality
    result["model_used"] = OLLAMA_MODEL
    try:
        result["thumbnail_b64"] = _create_thumbnail_montage(selected)
    except Exception:
        result["thumbnail_b64"] = ""

    return result
