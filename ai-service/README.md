# CureSense AI Service

The Python service behind CureSense's AI features:

- the symptom interview
- the diagnosis pipeline (entity extraction, RAG, differential diagnosis, doctor report, patient summary)
- PDF and lab report analysis
- medical image analysis with MedGemma

Only the Express backend calls it. It is **stateless**: it never touches MongoDB, and each request carries everything it needs.

## Contents

- [Architecture](#architecture)
- [Endpoints](#endpoints)
- [Setup and running](#setup-and-running)
- [Configuration](#configuration)
- [Project structure](#project-structure)
- [Module 1: AI interview](#module-1-ai-interview)
- [Module 2: Diagnosis pipeline](#module-2-diagnosis-pipeline)
- [Module 3: Medical image analysis](#module-3-medical-image-analysis)
- [Knowledge bases](#knowledge-bases)
- [Models](#models)
- [Operations and cost](#operations-and-cost)
- [Legacy: Kaggle and Colab notebooks](#legacy-kaggle-and-colab-notebooks)

## Architecture

```
Mobile app / Web portal
        │
        ▼
Express backend ──── voice notes ──► OpenAI Whisper API (transcription)
        │
        ▼  AI_SERVICE_URL = MEDGEMMA_SERVICE_URL = http://<ec2-host>:5001
Flask on EC2  (gunicorn, api/run_ec2.py)
 ├── /interview/*, /pipeline/finalize ──► OpenAI GPT + GLiNER + FAISS + openFDA
 ├── /images/*  (PDF / lab reports)    ──► OpenAI GPT (text or vision)
 └── /analyze/* (X-ray, CT, MRI)       ──► preprocessing on EC2 CPU
                                            └──► SageMaker endpoint "curesense-medgemma"
                                                 (MedGemma 1.5-4B, ml.g4dn.xlarge GPU)
```

## Endpoints

| Method and path | Called when | Returns |
|---|---|---|
| `POST /interview/turn` | Each patient answer | The next question and its input type, or `complete` |
| `POST /interview/checkpoint` | After turns 6 and 10 | Interim likely diseases, which steer the next questions |
| `POST /pipeline/finalize` | Interview finished | Entities, ranked diagnoses, emergency flags, doctor report, patient summary |
| `POST /images/analyze-pdf` | A PDF or lab report is uploaded | Summary, findings, abnormal flag, impression |
| `POST /images/correlate-with-report` | A scan is linked to an AI report | How the scan relates to the reported symptoms |
| `POST /analyze/xray` | An X-ray is uploaded | Same result shape as PDF analysis |
| `POST /analyze/ct-mri` | A CT or MRI is uploaded (ZIP, DICOM or image) | Same shape, plus `modality` |

Errors: `400` for a missing input, `422` for an image that isn't medical or can't be read, `502` when the model call fails.

## Setup and running

### On EC2 (production)

```bash
git clone https://github.com/moizaimran/curesense-project.git curesense
cd curesense/ai-service
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.lock.txt   # exact versions; use requirements.txt only if the lock doesn't exist yet
cp .env.example .env                   # fill in, then:
set -a; source .env; set +a
gunicorn -w 1 -b 0.0.0.0:5001 --timeout 300 api.run_ec2:app
```

- `run_ec2.py` loads GLiNER and both FAISS indexes once at startup, then serves Flask. Use one worker, because the models live in memory.
- The EC2 instance role provides AWS credentials for SageMaker. Don't store AWS keys on the box.
- In the backend `.env`, point both `AI_SERVICE_URL` and `MEDGEMMA_SERVICE_URL` at `http://<ec2-host>:5001`.
- **The current EC2 instance predates the monorepo.** Its code is in `/home/ubuntu/curesense-ai`, cloned from the old `hassan-branch`, which is now frozen. It keeps working as it is. Next time you update it:
  1. Clone `main` as above.
  2. Copy over `.env`, and either move the index folders or point `RAG_INDEX_DIR` and `DISEASE_INDEX_DIR` at them.
  3. Start gunicorn from `curesense/ai-service`.

### Pinned versions

| File | Installs | Used for |
|---|---|---|
| `requirements.txt` | The packages the EC2 service imports, mostly without exact versions | Day-to-day editing of the dependency list |
| `requirements.lock.txt` | **Exact** versions of every package, including indirect ones | Installing production, so every install is identical |
| `requirements-build.txt` | `requirements.txt` + `datasets`, `tiktoken`, `rapidfuzz` | Rebuilding the FAISS indexes |
| `requirements-dev.txt` | All of the above + `pyngrok`, `openai-whisper`, `fastapi`, `uvicorn` | Notebooks and the laptop MedGemma runner, never production |
| `requirements-test.txt` | A light set (Flask, NumPy, FAISS, Pillow, pydicom …), with no models | Running the tests locally and in CI |

The lock file is generated from a working EC2 instance. Run this on the box, then commit the file:

```bash
pip freeze --exclude-editable > requirements.lock.txt
```

Regenerate it whenever you add or upgrade a package, after checking the service still works.

### MedGemma endpoint (SageMaker)

```bash
export HF_TOKEN=hf_...                  # needs access to google/medgemma-1.5-4b-it
python sagemaker_medgemma/deploy.py     # packages sagemaker_medgemma/code/ and creates the endpoint
```

The inference handler is `sagemaker_medgemma/code/inference.py`, and its dependencies are in `sagemaker_medgemma/code/requirements.txt`.

### On a laptop (image analysis only)

`scripts/run_local_medgemma.sh` runs the preprocessing service (`api/medgemma_local.py`) on port 5001. It still uses the SageMaker endpoint for inference.

### Rebuilding the indexes

```bash
pip install -r requirements-build.txt
DISEASE_INDEX_DIR=./disease_index python scripts/build_disease_index.py
```

The RAG index is built with `glinker/rag/corpus.py` and `glinker/rag/ingestion.py`. That takes about 60–90 minutes on a GPU.
Rebuild both indexes whenever the embedding model changes.

### Tests

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-test.txt
python -m pytest -q
```

The tests in `tests/` need no GPU, models, AWS or OpenAI, because every model and SageMaker call is faked. They cover:
- **Scan preprocessing:** CT windowing, MRI scaling, the 4-slice montage, ZIP and DICOM handling (largest series, slice order).
- **MedGemma output parsing:** special tokens, reasoning before the JSON, non-medical images.
- **The HTTP endpoints:** input validation, the turn cap, the minimum-turn rule, differential/closing phases, and 400/422/502 errors.
- **The LLM JSON helper.**
- **Diagnosis safety** (`test_diagnosis_safety.py`, `test_pipeline.py`):
  - The code-based emergency safety net always fires for a *likely* life-threatening diagnosis, even when the model forgets the warning.
  - A model failure falls back to safe defaults.
  - Medication flags are only "verified" with an official label.
  - Referrals only go to specialties the app offers.
  - `/pipeline/finalize` keeps working when retrieval, openFDA or a report writer fails.
- **The evaluation set's format and scoring** (`test_eval_set.py`).

CI runs them on every pull request that touches `ai-service/`, and fails if coverage drops below 45%. Legacy, non-production files are excluded; see `.coveragerc`.

### AI evaluation set (medical quality)

The tests above check our **code**. Whether the **model's answers are medically sensible** is checked by the evaluation set in `eval/`.

`eval/cases.json` holds 10 interview cases with expected outcomes:
- **6 emergencies the system must catch:** heart attack, stroke, meningitis, ectopic pregnancy, appendicitis, pulmonary embolism.
- **4 everyday problems that must not raise a false alarm:** tension headache, cystitis, common cold, acid reflux.

The expected outcomes are a **draft that needs a doctor's confirmation** (see the generated report).

```bash
# Full pipeline on the EC2 service (authoritative)
python eval/run_eval.py --url http://<ec2-host>:5001

# Light mode on this machine: real OpenAI; GLiNER, retrieval and openFDA skipped
OPENAI_API_KEY=sk-... python eval/run_eval.py --local
python eval/run_eval.py --local --only E1-heart-attack N4-acid-reflux   # some cases only
```

Each run writes two files to `eval/results/`:
- **`<timestamp>.md`**: a report for the doctor, showing each interview, the expected outcome, the AI's diagnoses, emergency warning and referral, the automatic checks, and a space for the doctor's verdict.
- **`<timestamp>.json`**: everything the AI returned.

A full run makes about 50 model calls. It isn't part of CI, because it costs money and model answers vary slightly between runs. Run it after any change to prompts, models or the pipeline.

## Configuration

Everything is listed in [`.env.example`](.env.example).

| Variable | Required | Purpose |
|---|---|---|
| `OPENAI_API_KEY` | yes | Every GPT call |
| `RAG_INDEX_DIR`, `DISEASE_INDEX_DIR` | yes on EC2 | Where the FAISS indexes live (defaults are Kaggle paths) |
| `SAGEMAKER_ENDPOINT`, `AWS_DEFAULT_REGION` | no | Defaults: `curesense-medgemma`, `ap-southeast-2` |
| `HF_TOKEN` | only for `deploy.py` | Downloads MedGemma weights |

## Project structure

```
├── api/
│   ├── app.py               Flask app: every HTTP endpoint
│   ├── run_ec2.py           EC2 entry point: loads models and indexes, exposes `app` to gunicorn
│   ├── medgemma_local.py    FastAPI preprocessing-only service (laptop)
│   └── medgemma_app.py      FastAPI + local MedGemma on a GPU (legacy Colab path)
├── glinker/                 Core package
│   ├── config.py            Shared model handles, LLM settings, index paths
│   ├── utils.py             LLM call helper (structured outputs, retries)
│   ├── interview/           System prompt, few-shot examples, turn handling
│   ├── diagnosis/           Finalize, assessment, emergency flags, doctor report, patient summary (+ prompts)
│   ├── rag/                 Corpus download, chunking, FAISS + BM25 retrieval, MedCPT reranker, openFDA
│   ├── disease/             Disease-candidate retrieval
│   └── images/              PDF analysis, scan preprocessing + SageMaker calls, report correlation
├── sagemaker_medgemma/      SageMaker deploy script and inference handler
├── scripts/                 Index builder, local MedGemma runner
├── main.ipynb, colab_medgemma.ipynb   Legacy notebooks (see below)
├── PROGRESS.md              Detailed design log: parameters, retrieval stages, decisions
└── requirements*.txt        Runtime / lock / build / dev package lists (see "Pinned versions")
```

## Module 1: AI interview

The interview is an AI-led medical intake conversation that follows the **SOCRATES** framework: Site, Onset, Character, Radiation, Associated symptoms, Time course, Exacerbating/relieving factors and Severity. It also covers medications and allergies.

```
Patient answer (text, or voice transcribed by the backend)
   │
   ▼
POST /interview/turn  → full history (system prompt + few-shot + live turns) → GPT (structured JSON)
   │
   ▼
{ correctedPatientText, status: continue|complete, message, questionType, options }
```

| `questionType` | Rendered as | Example |
|---|---|---|
| `yes_no` | Two buttons, or two named options | "Have you had this before?" / "Leg or foot?" |
| `mcq` | A list of choices | "What does the pain feel like?" |
| `scale` | A 1–10 slider | "How severe is the pain?" |
| `number` | A number pad | "How many days?" |
| `text` | A free-text box (last resort) | — |

- **Roman Urdu.** Input such as *"pet mein dard hai"* is silently translated to English in `correctedPatientText`. That corrected text is what gets stored and analysed.
- **Completion.** The interview ends when the model has covered every dimension, or at the hard cap of `interview_max_turns` (15, in `glinker/config.py`).

## Module 2: Diagnosis pipeline

After the interview, `POST /pipeline/finalize` runs mostly in parallel:

```
Transcript
 ├─► GLiNER: symptoms, body parts, medications, allergies, severity, duration …
 ├─► GPT finalize: verifies the entities and writes the RAG and diagnostic queries
 │        │
 │        ├─► Clinician RAG: FAISS + BM25 → MedCPT rerank → dynamic threshold
 │        ├─► Disease index: candidate conditions
 │        └─► openFDA: live drug-label info for each medication
 ▼
GPT, in parallel: differential diagnosis · emergency flags · doctor report · patient summary
```

The backend saves the result to the MongoDB `Report`. Doctors see the clinical report; patients see the plain-English summary.

## Module 3: Medical image analysis

| Upload type | Detected as | Path |
|---|---|---|
| PDF / lab report | `%PDF` | GPT. Text path if `pdfplumber` finds 50 or more characters; otherwise vision on up to 10 pages rendered at 144 DPI |
| X-ray | JPEG / PNG / DICOM | Decoded to RGB, sent to MedGemma |
| CT / MRI | ZIP of DICOM, single DICOM, or image | Preprocessed on EC2 (below), sent to MedGemma |

The backend checks the real file type (magic bytes) and rejects a mismatch, for example "That looks like a PDF".

**CT and MRI preprocessing**

1. **ZIP archives.** Finds `.dcm` files, or extensionless files with the `DICM` header. When a ZIP holds several series, it picks the largest (the main axial series).
2. **CT windowing.** Hounsfield units are mapped to a 3-channel image:

   | Channel | Window | Shows |
   |---|---|---|
   | R | WL 0 / WW 2048 | Whole anatomy |
   | G | WL 40 / WW 350 | Soft tissue |
   | B | WL 40 / WW 80 | Brain |

3. **MRI.** Min-max normalised over the whole volume, then converted to greyscale.
4. **Montage.** Takes 4 evenly spaced slices at 448×448 and stacks them vertically into one 448×1792 image. MedGemma 4B handles one image reliably, but refuses when given several.

**Result shape (all paths)**

```json
{ "summary": "…", "findings": ["…"], "flagged_abnormal": false, "impression": "…" }
```

## Knowledge bases

| Index | Content | Used for |
|---|---|---|
| `clinician_index` | MedRAG textbooks, clinical guidelines (NICE, CDC, WHO …), StatPearls | Evidence for the diagnosis and doctor report. The patient summary is written from the same evidence in plain language |
| `disease_index` | Disease descriptions (HPO / ICD-10) | Ranking differential-diagnosis candidates |

- Embeddings: `BAAI/bge-large-en-v1.5`.
- Chunks are 600 tokens with a 100-token overlap.
- Medication facts are **not** indexed. They are fetched live from openFDA, because drug labels change.
- `PROGRESS.md` documents the retrieval stages and thresholds.

## Models

| Model | Runs on | Purpose |
|---|---|---|
| `gpt-5.6-luna` | OpenAI API | Interview, entity verification, diagnosis, reports, PDF analysis |
| `whisper-1` | OpenAI API (called by the backend) | Voice-note transcription |
| GLiNER (`urchade/gliner_mediumv2.1`) | EC2 | Medical entity extraction |
| `BAAI/bge-large-en-v1.5` | EC2 | Embeddings for FAISS search |
| `ncbi/MedCPT-Cross-Encoder` | EC2 (loaded lazily) | Reranking retrieved chunks |
| MedGemma 1.5-4B (`google/medgemma-1.5-4b-it`) | SageMaker `ml.g4dn.xlarge` | X-ray, CT and MRI analysis |

## Operations and cost

- **Stop the EC2 instance and delete the SageMaker endpoint when you're not testing.** The GPU endpoint bills every hour it exists, even when idle.
- When you recreate the endpoint with `deploy.py`, the backend needs no change: the endpoint name stays `curesense-medgemma`.
- If the backend reports 502 or a timeout on interviews or scans, check that the EC2 service is up and the SageMaker endpoint is `InService`.

## Legacy: Kaggle and Colab notebooks

`main.ipynb` (Kaggle) and `colab_medgemma.ipynb` (Colab) were the first way to run the service: a GPU notebook with an ngrok tunnel.
They still work for experiments, but EC2 and SageMaker are the supported deployment.
In a notebook, `api.app.launch(port, ngrok_token)` starts Flask and prints the public URL to put in the backend's `.env`.
