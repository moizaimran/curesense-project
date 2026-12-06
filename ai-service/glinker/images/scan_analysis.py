# ==============================================================================
# glinker/images/scan_analysis.py
#
# Preprocessing + SageMaker inference for X-ray, CT and MRI scans.
# Runs on EC2 — no GPU needed; preprocessing is CPU-only.
# SageMaker endpoint (ml.g4dn.xlarge) does the actual MedGemma inference.
# ==============================================================================

from __future__ import annotations

import base64
import gc
import io
import json
import os

import boto3
import numpy as np
from botocore.config import Config

SAGEMAKER_ENDPOINT = os.environ.get("SAGEMAKER_ENDPOINT", "curesense-medgemma")
AWS_REGION         = os.environ.get("AWS_DEFAULT_REGION", "ap-southeast-2")

_sm_client = None

def _get_sm_client():
    global _sm_client
    if _sm_client is None:
        _sm_client = boto3.client(
            "sagemaker-runtime",
            region_name=AWS_REGION,
            config=Config(read_timeout=300, retries={"max_attempts": 0}),
        )
    return _sm_client


# ── Prompts ───────────────────────────────────────────────────────────────────

_XRAY_PROMPT = """\
You are a radiologist assistant. Output ONLY a single JSON object — no reasoning, no steps, no explanation outside the JSON.

If this image is NOT a medical X-ray or radiograph (e.g. it is a photo of scenery, people, food, \
or any non-medical subject), your entire response must be exactly:
{"not_medical": true, "message": "This does not appear to be a medical image. Please upload a valid X-ray, CT scan, or MRI."}

If it IS a valid X-ray or radiograph, your entire response must be exactly this JSON object \
(begin with {{ and end with }}, no text before or after):

{
  "summary":          "<3-4 sentence clinical description: imaging modality, anatomy visualised, technique, key observations>",
  "findings":         ["<specific finding 1>", "<specific finding 2>"],
  "flagged_abnormal": false,
  "impression":       "<concise overall radiological impression>"
}
Set flagged_abnormal to true ONLY if you see clearly pathological findings."""

_CT_MRI_PROMPT_TEMPLATE = """\
You are a radiologist assistant. Output ONLY a single JSON object — no reasoning, no steps, no explanation outside the JSON.

The image shows {n} medical scan slices stacked vertically (top to bottom).

If this does NOT look like a CT or MRI scan (e.g. it is a photo of scenery, people, or any \
non-medical subject), your entire response must be exactly:
{{"not_medical": true, "message": "This does not appear to be a medical scan. Please upload a valid CT or MRI as a ZIP file of DICOM images."}}

If it IS a valid CT or MRI scan, your entire response must be exactly this JSON object \
(begin with {{ and end with }}, no text before or after):

{{
  "summary":          "<3-4 sentence clinical description: imaging modality, anatomy visualised, slice planes shown, key observations>",
  "findings":         ["<specific finding 1>", "<specific finding 2>"],
  "flagged_abnormal": false,
  "impression":       "<concise overall radiological impression>"
}}
Set flagged_abnormal to true ONLY if you see clearly pathological findings."""


# ── Preprocessing (CPU) ───────────────────────────────────────────────────────

MAX_SLICES       = 85
INFERENCE_SLICES = 4
TILE             = 448
_IMG_EXTS        = {".jpg", ".jpeg", ".png", ".bmp", ".tif", ".tiff"}
_DCM_EXTS        = {".dcm", ".dicom", ""}


def _ext(name: str) -> str:
    return os.path.splitext(name.lower())[1]


def _is_zip(data: bytes) -> bool:
    return data[:2] == b"PK"


MAX_SIDE = 1024  # cap image dimensions before sending to SageMaker

def _image_to_b64(img) -> str:
    # Resize if larger than MAX_SIDE to avoid sending huge payloads
    w, h = img.size
    if max(w, h) > MAX_SIDE:
        scale = MAX_SIDE / max(w, h)
        img = img.resize((int(w * scale), int(h * scale)))
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=85)
    return base64.b64encode(buf.getvalue()).decode()


def _apply_hu_window(arr, wl, ww):
    lo, hi = wl - ww / 2.0, wl + ww / 2.0
    return np.clip((arr - lo) / (hi - lo), 0.0, 1.0)


def _ct_slices_to_images(volume):
    from PIL import Image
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


def _mri_slices_to_images(volume):
    from PIL import Image
    v_min, v_max = float(volume.min()), float(volume.max())
    norm = (
        np.zeros_like(volume, dtype=np.uint8)
        if v_max == v_min
        else ((volume - v_min) / (v_max - v_min) * 255).astype(np.uint8)
    )
    total  = norm.shape[0]
    step   = max(1, total // MAX_SLICES)
    slices = norm[::step][:MAX_SLICES]
    return [Image.fromarray(sl, mode="L").convert("RGB") for sl in slices]


def _build_montage(images):
    from PIL import Image as PILImage
    n = len(images)
    if n <= INFERENCE_SLICES:
        selected = images
    else:
        indices  = [int(round(i / (INFERENCE_SLICES - 1) * (n - 1))) for i in range(INFERENCE_SLICES)]
        selected = [images[i] for i in indices]
    resized = [img.resize((TILE, TILE)) for img in selected]
    canvas  = PILImage.new("RGB", (TILE, TILE * len(resized)))
    for i, img in enumerate(resized):
        canvas.paste(img, (0, i * TILE))
    return canvas, len(selected)


def _load_volume_from_zip(data: bytes, modality: str):
    import zipfile
    from PIL import Image
    with zipfile.ZipFile(io.BytesIO(data)) as zf:
        all_names = zf.namelist()
        dcm_names = [n for n in all_names if _ext(n) in _DCM_EXTS and not n.endswith("/")]
        if dcm_names:
            return _dicoms_from_zip(zf, dcm_names, modality)
        img_names = sorted([n for n in all_names if _ext(n) in _IMG_EXTS])
        if img_names:
            images = []
            for name in img_names:
                try:
                    images.append(Image.open(io.BytesIO(zf.read(name))).convert("RGB"))
                except Exception:
                    pass
            if images:
                return images
    raise ValueError("No recognised medical image files found in the ZIP.")


def _dicoms_from_zip(zf, dcm_names: list, modality: str):
    import pydicom
    slices = []
    for name in dcm_names:
        try:
            slices.append(pydicom.dcmread(io.BytesIO(zf.read(name))))
        except Exception:
            continue
    if not slices:
        raise ValueError("No readable DICOM slices found.")

    series_map: dict = {}
    for dcm in slices:
        uid = getattr(dcm, "SeriesInstanceUID", "__none__")
        series_map.setdefault(uid, []).append(dcm)
    if len(series_map) > 1:
        best_uid = max(series_map, key=lambda u: len(series_map[u]))
        slices   = series_map[best_uid]

    def _sort_key(dcm):
        try:    return float(dcm.ImagePositionPatient[2])
        except Exception: pass
        try:    return float(dcm.InstanceNumber)
        except Exception: return 0.0

    slices.sort(key=_sort_key)
    arrays = []
    for dcm in slices:
        try:
            arr = pydicom.pixels.apply_rescale(dcm.pixel_array, dcm).astype(np.float32)
        except Exception:
            try:    arr = dcm.pixel_array.astype(np.float32)
            except Exception: continue
        if arr.ndim == 2:
            arrays.append(arr)
    if not arrays:
        raise ValueError("Could not decode DICOM pixel data.")
    volume = np.stack(arrays)
    return _ct_slices_to_images(volume) if modality.upper() == "CT" else _mri_slices_to_images(volume)


# ── SageMaker call ────────────────────────────────────────────────────────────

def _call_sagemaker(image_b64: str, prompt: str) -> str:
    payload = json.dumps({"image_base64": image_b64, "prompt": prompt})
    resp    = _get_sm_client().invoke_endpoint(
        EndpointName = SAGEMAKER_ENDPOINT,
        ContentType  = "application/json",
        Accept       = "application/json",
        Body         = payload,
    )
    result = json.loads(resp["Body"].read())
    # Newer HuggingFace inference toolkit double-serializes: list of JSON strings
    if isinstance(result, list):
        result = result[0] if result else {}
    if isinstance(result, str):
        result = json.loads(result)
    if result.get("error"):
        raise RuntimeError(f"SageMaker error: {result['error']}")
    return result.get("raw_text", "")


import re as _re

class NonMedicalImageError(ValueError):
    """Raised when the uploaded image is not a medical scan."""


def _parse_output(raw: str) -> dict:
    # Strip model special tokens (e.g. <unused95>) that break JSON parsing
    cleaned = _re.sub(r"<[^>]{1,30}>", "", raw)

    # Find the LAST {...} block — model may output chain-of-thought before JSON
    best = None
    start = 0
    while True:
        s = cleaned.find("{", start)
        if s == -1:
            break
        e = cleaned.rfind("}", s)
        if e == -1:
            break
        candidate = cleaned[s:e + 1]
        try:
            parsed = json.loads(candidate)
            if isinstance(parsed, dict):
                best = parsed
        except json.JSONDecodeError:
            pass
        start = s + 1

    if best is None:
        return {"summary": raw.strip(), "findings": [], "flagged_abnormal": False, "impression": ""}

    if best.get("not_medical"):
        raise NonMedicalImageError(
            best.get("message", "This does not appear to be a medical image. Please upload a valid X-ray, CT, or MRI.")
        )
    return best


# ── Public API ────────────────────────────────────────────────────────────────

def analyze_xray(image_base64: str) -> dict:
    from PIL import Image
    img_bytes = base64.b64decode(image_base64)
    img       = Image.open(io.BytesIO(img_bytes)).convert("RGB")
    b64       = _image_to_b64(img)
    # Free large objects before the SageMaker call to avoid OOM
    img.close()
    del img, img_bytes
    gc.collect()
    raw    = _call_sagemaker(b64, _XRAY_PROMPT)
    del b64
    result = _parse_output(raw)
    result["model_used"] = "medgemma-1.5-4b"
    return result


def analyze_ct_mri(image_base64: str, modality: str = "ct") -> dict:
    from PIL import Image
    img_bytes    = base64.b64decode(image_base64)
    modality_up  = modality.upper()
    volume_images = None

    if _is_zip(img_bytes):
        try:
            volume_images = _load_volume_from_zip(img_bytes, modality_up)
        except ValueError as exc:
            raise ValueError(str(exc))

    if volume_images is None:
        try:
            import pydicom
            dcm    = pydicom.dcmread(io.BytesIO(img_bytes))
            volume = pydicom.pixels.apply_rescale(dcm.pixel_array, dcm).astype(np.float32)
            if volume.ndim == 2:
                volume = volume[np.newaxis, ...]
            volume_images = (
                _ct_slices_to_images(volume) if modality_up == "CT"
                else _mri_slices_to_images(volume)
            )
        except Exception:
            pass

    if volume_images is None:
        volume_images = [Image.open(io.BytesIO(img_bytes)).convert("RGB")]

    montage, n_slices = _build_montage(volume_images)
    prompt            = _CT_MRI_PROMPT_TEMPLATE.format(n=n_slices)
    raw               = _call_sagemaker(_image_to_b64(montage), prompt)
    result            = _parse_output(raw)
    result["modality"]   = modality_up
    result["model_used"] = "medgemma-1.5-4b"
    return result
