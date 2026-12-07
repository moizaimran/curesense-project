# Scan preprocessing and MedGemma output parsing (glinker/images/scan_analysis.py).
# SageMaker is never called: _call_sagemaker is replaced with a fake.
import base64
import io
import zipfile

import numpy as np
import pytest
from PIL import Image

from glinker.images import scan_analysis as sa


# ── helpers ──────────────────────────────────────────────────────────────────

def png_bytes(color=(10, 20, 30), size=(64, 64)):
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format="PNG")
    return buf.getvalue()


def zip_bytes(files):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for name, data in files.items():
            zf.writestr(name, data)
    return buf.getvalue()


def dicom_bytes(pixels, series_uid, z, instance):
    """A minimal CT DICOM slice, written in memory."""
    from pydicom.dataset import Dataset, FileMetaDataset
    from pydicom.uid import ExplicitVRLittleEndian, generate_uid

    meta = FileMetaDataset()
    meta.MediaStorageSOPClassUID = "1.2.840.10008.5.1.4.1.1.2"  # CT Image Storage
    meta.MediaStorageSOPInstanceUID = generate_uid()
    meta.TransferSyntaxUID = ExplicitVRLittleEndian

    ds = Dataset()
    ds.file_meta = meta
    ds.SOPClassUID = meta.MediaStorageSOPClassUID
    ds.SOPInstanceUID = meta.MediaStorageSOPInstanceUID
    ds.SeriesInstanceUID = series_uid
    ds.Modality = "CT"
    ds.InstanceNumber = instance
    ds.ImagePositionPatient = [0, 0, z]
    ds.Rows, ds.Columns = pixels.shape
    ds.SamplesPerPixel = 1
    ds.PhotometricInterpretation = "MONOCHROME2"
    ds.BitsAllocated = 16
    ds.BitsStored = 16
    ds.HighBit = 15
    ds.PixelRepresentation = 1
    ds.RescaleSlope = 1
    ds.RescaleIntercept = 0
    ds.PixelData = pixels.astype(np.int16).tobytes()

    buf = io.BytesIO()
    ds.save_as(buf, enforce_file_format=True)
    return buf.getvalue()


@pytest.fixture
def fake_sagemaker(monkeypatch):
    """Replace the SageMaker call; records what would have been sent."""
    calls = []

    def fake(image_b64, prompt):
        calls.append({"image_b64": image_b64, "prompt": prompt})
        return fake.reply

    fake.reply = '{"summary": "No acute findings", "findings": [], "flagged_abnormal": false, "impression": "Normal"}'
    fake.calls = calls
    monkeypatch.setattr(sa, "_call_sagemaker", fake)
    return fake


# ── preprocessing ────────────────────────────────────────────────────────────

def test_hu_window_clips_to_0_1():
    arr = np.array([-2000.0, 40.0, 3000.0])
    out = sa._apply_hu_window(arr, wl=40, ww=80)
    assert out.tolist() == [0.0, 0.5, 1.0]


def test_ct_slices_become_three_window_rgb_images():
    volume = np.full((2, 8, 8), 40.0, dtype=np.float32)  # soft-tissue HU everywhere
    images = sa._ct_slices_to_images(volume)
    assert len(images) == 2
    r, g, b = images[0].getpixel((0, 0))
    # 40 HU sits exactly mid-window for the soft-tissue (G) and brain (B) channels
    assert (g, b) == (127, 127)
    assert 0 < r < 255


def test_ct_long_volumes_are_capped():
    volume = np.zeros((sa.MAX_SLICES * 3, 4, 4), dtype=np.float32)
    assert len(sa._ct_slices_to_images(volume)) == sa.MAX_SLICES


def test_mri_constant_volume_does_not_divide_by_zero():
    images = sa._mri_slices_to_images(np.full((3, 4, 4), 7.0))
    assert len(images) == 3
    assert images[0].mode == "RGB"
    assert images[0].getpixel((0, 0)) == (0, 0, 0)


def test_montage_takes_four_evenly_spaced_slices_including_first_and_last():
    images = [Image.new("RGB", (32, 32), (i, i, i)) for i in range(10)]
    canvas, n = sa._build_montage(images)
    assert n == sa.INFERENCE_SLICES == 4
    assert canvas.size == (sa.TILE, sa.TILE * 4)
    tops = [canvas.getpixel((5, i * sa.TILE + 5))[0] for i in range(4)]
    assert tops == [0, 3, 6, 9]


def test_montage_with_few_images_keeps_them_all():
    canvas, n = sa._build_montage([Image.new("RGB", (16, 16))] * 2)
    assert n == 2
    assert canvas.size == (sa.TILE, sa.TILE * 2)


def test_large_images_are_downscaled_before_sending():
    b64 = sa._image_to_b64(Image.new("RGB", (4000, 2000)))
    img = Image.open(io.BytesIO(base64.b64decode(b64)))
    assert max(img.size) == sa.MAX_SIDE
    assert img.format == "JPEG"


def test_zip_detection():
    assert sa._is_zip(zip_bytes({"a.png": png_bytes()}))
    assert not sa._is_zip(png_bytes())


def test_zip_of_images_loads_in_name_order():
    data = zip_bytes({"2.png": png_bytes((200, 0, 0)), "1.png": png_bytes((0, 200, 0))})
    images = sa._load_volume_from_zip(data, "CT")
    assert [img.getpixel((0, 0)) for img in images] == [(0, 200, 0), (200, 0, 0)]


def test_zip_without_medical_images_is_rejected():
    with pytest.raises(ValueError, match="No recognised medical image"):
        sa._load_volume_from_zip(zip_bytes({"notes.txt": b"hello"}), "CT")


def test_dicom_zip_uses_the_largest_series_in_slice_order():
    main, scout = "1.2.3.100", "1.2.3.200"
    files = {
        # main axial series (3 slices, stored out of order), HU value = slice position
        "DICOM/IM0003": dicom_bytes(np.full((8, 8), 300), main, z=30, instance=3),
        "DICOM/IM0001": dicom_bytes(np.full((8, 8), -500), main, z=10, instance=1),
        "DICOM/IM0002": dicom_bytes(np.full((8, 8), 40), main, z=20, instance=2),
        # a 1-slice scout series that must be ignored
        "DICOM/IM9999": dicom_bytes(np.full((8, 8), 1000), scout, z=0, instance=1),
    }
    images = sa._load_volume_from_zip(zip_bytes(files), "CT")
    assert len(images) == 3
    # Green channel = soft-tissue window: -500 → 0, 40 → mid, 300 → 255
    greens = [img.getpixel((0, 0))[1] for img in images]
    assert greens == [0, 127, 255]


# ── output parsing ───────────────────────────────────────────────────────────

def test_parse_plain_json():
    assert sa._parse_output('{"summary": "ok", "findings": ["a"]}') == {"summary": "ok", "findings": ["a"]}


def test_parse_strips_model_special_tokens():
    raw = '<unused95>{"summary": "clear lungs", "flagged_abnormal": false}<end_of_turn>'
    assert sa._parse_output(raw)["summary"] == "clear lungs"


def test_parse_takes_the_last_json_block_after_reasoning():
    raw = 'Thinking about {"draft": true} … final answer: {"summary": "final", "flagged_abnormal": true}'
    assert sa._parse_output(raw) == {"summary": "final", "flagged_abnormal": True}


def test_parse_without_json_falls_back_to_plain_summary():
    assert sa._parse_output("  The image shows a normal chest.  ") == {
        "summary": "The image shows a normal chest.",
        "findings": [],
        "flagged_abnormal": False,
        "impression": "",
    }


def test_non_medical_image_raises_a_friendly_error():
    raw = '{"not_medical": true, "message": "This looks like a cat photo."}'
    with pytest.raises(sa.NonMedicalImageError, match="cat photo"):
        sa._parse_output(raw)


# ── public entry points (SageMaker faked) ────────────────────────────────────

def test_analyze_xray_returns_parsed_result(fake_sagemaker):
    result = sa.analyze_xray(base64.b64encode(png_bytes()).decode())
    assert result["summary"] == "No acute findings"
    assert result["model_used"] == "medgemma-1.5-4b"
    assert len(fake_sagemaker.calls) == 1


def test_analyze_ct_mri_from_zip_sends_one_montage(fake_sagemaker):
    data = zip_bytes({f"{i}.png": png_bytes((i * 20, 0, 0)) for i in range(6)})
    result = sa.analyze_ct_mri(base64.b64encode(data).decode(), "ct")
    assert result["modality"] == "CT"
    assert len(fake_sagemaker.calls) == 1
    sent = Image.open(io.BytesIO(base64.b64decode(fake_sagemaker.calls[0]["image_b64"])))
    # 4 stacked tiles (448×1792) fit within MAX_SIDE after downscaling
    assert sent.size[1] == 4 * sent.size[0]
