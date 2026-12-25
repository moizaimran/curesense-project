# ==============================================================================
# sagemaker_medgemma/deploy.py
#
# Deploy MedGemma 2 E4B to a SageMaker real-time endpoint using raw boto3.
#
# Run from the ai-service/ folder of the repo:
#   export HF_TOKEN=hf_...
#   python sagemaker_medgemma/deploy.py
#
# Requires:
#   HF_TOKEN env var — HuggingFace token with access to google/medgemma-2-E4B-it
#   AWS credentials  — EC2 instance role with AmazonSageMakerFullAccess
# ==============================================================================

import os
import tarfile
import boto3

REGION        = "ap-southeast-2"
ACCOUNT_ID    = "593964940466"
ROLE_ARN      = f"arn:aws:iam::{ACCOUNT_ID}:role/curesense-sagemaker-role"
INSTANCE_TYPE = "ml.g4dn.xlarge"
ENDPOINT_NAME = "curesense-medgemma"
MODEL_NAME    = "curesense-medgemma2-model"
CONFIG_NAME   = "curesense-medgemma2-config"
S3_BUCKET     = f"sagemaker-{REGION}-{ACCOUNT_ID}"
S3_KEY        = "curesense-medgemma/model.tar.gz"
HF_TOKEN      = os.environ.get("HF_TOKEN", "")

# HuggingFace GPU inference DLC — PyTorch 2.6, transformers 5.5.3, Python 3.12, CUDA 12.4
# MedGemma 2 is built on Gemma 4 architecture — requires transformers 5.5.3+ for processor support.
IMAGE_URI = (
    f"763104351884.dkr.ecr.{REGION}.amazonaws.com/"
    "huggingface-pytorch-inference:2.6.0-transformers5.5.3-gpu-py312-cu124-ubuntu22.04-v2.2"
)

if not HF_TOKEN:
    raise ValueError("Set HF_TOKEN env var: export HF_TOKEN=hf_...")

s3 = boto3.client("s3", region_name=REGION)
sm = boto3.client("sagemaker", region_name=REGION)

# ── 1. Package inference.py into model.tar.gz ─────────────────────────────────
print("Packaging inference code ...")
tar_path   = "/tmp/model.tar.gz"
script_dir = os.path.join(os.path.dirname(__file__), "code")
with tarfile.open(tar_path, "w:gz") as tar:
    tar.add(os.path.join(script_dir, "inference.py"), arcname="code/inference.py")
print(f"  -> {tar_path}")

# ── 2. Create S3 bucket (idempotent) + upload ─────────────────────────────────
print(f"Ensuring S3 bucket s3://{S3_BUCKET} ...")
try:
    s3.head_bucket(Bucket=S3_BUCKET)
except Exception:
    s3.create_bucket(
        Bucket=S3_BUCKET,
        CreateBucketConfiguration={"LocationConstraint": REGION},
    )
    print("  -> created bucket")

print(f"Uploading model.tar.gz to s3://{S3_BUCKET}/{S3_KEY} ...")
s3.upload_file(tar_path, S3_BUCKET, S3_KEY)
model_data_url = f"s3://{S3_BUCKET}/{S3_KEY}"
print(f"  -> {model_data_url}")

# ── 3. Create SageMaker model ─────────────────────────────────────────────────
for name in [MODEL_NAME, "curesense-medgemma-model"]:
    try:
        sm.delete_model(ModelName=name)
        print(f"Deleted existing model {name}")
    except Exception:
        pass

print(f"Creating SageMaker model {MODEL_NAME} ...")
sm.create_model(
    ModelName=MODEL_NAME,
    ExecutionRoleArn=ROLE_ARN,
    PrimaryContainer={
        "Image": IMAGE_URI,
        "ModelDataUrl": model_data_url,
        "Environment": {
            "HF_MODEL_ID"               : "google/medgemma-2-E4B-it",
            "HF_TOKEN"                  : HF_TOKEN,
            "HF_TASK"                   : "image-text-to-text",
            "SAGEMAKER_PROGRAM"         : "inference.py",
            "SAGEMAKER_SUBMIT_DIRECTORY": "/opt/ml/model/code",
            "PYTORCH_CUDA_ALLOC_CONF"   : "expandable_segments:True",
            "MODEL_SERVER_TIMEOUT"      : "180",
        },
    },
)
print("  -> model created")

# ── 4. Create endpoint config ─────────────────────────────────────────────────
for name in [CONFIG_NAME, "curesense-medgemma-config"]:
    try:
        sm.delete_endpoint_config(EndpointConfigName=name)
        print(f"Deleted existing endpoint config {name}")
    except Exception:
        pass

print(f"Creating endpoint config {CONFIG_NAME} ...")
sm.create_endpoint_config(
    EndpointConfigName=CONFIG_NAME,
    ProductionVariants=[
        {
            "VariantName"         : "AllTraffic",
            "ModelName"           : MODEL_NAME,
            "InitialInstanceCount": 1,
            "InstanceType"        : INSTANCE_TYPE,
        }
    ],
)
print("  -> config created")

# ── 5. Create / update endpoint ───────────────────────────────────────────────
existing = [e["EndpointName"] for e in sm.list_endpoints()["Endpoints"]]
if ENDPOINT_NAME in existing:
    print(f"Updating endpoint {ENDPOINT_NAME} ...")
    sm.update_endpoint(EndpointName=ENDPOINT_NAME, EndpointConfigName=CONFIG_NAME)
else:
    print(f"Creating endpoint {ENDPOINT_NAME} ...")
    sm.create_endpoint(EndpointName=ENDPOINT_NAME, EndpointConfigName=CONFIG_NAME)

print(
    f"\nEndpoint creation kicked off — takes ~10-15 minutes to reach InService.\n"
    f"Monitor:  aws sagemaker describe-endpoint --endpoint-name {ENDPOINT_NAME} "
    f"--region {REGION} --query 'EndpointStatus'\n"
)
