# Deploying the AI service on EC2

The AI service runs directly on the GPU instance under **systemd**. Docker isn't used here: GPU drivers and CUDA inside containers add complexity this single box doesn't need.

## First-time setup (or moving the instance to the monorepo)

```bash
# On the EC2 instance (Ubuntu)
git clone https://github.com/moizaimran/curesense-project.git ~/curesense
cd ~/curesense/ai-service
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.lock.txt      # if the lock file doesn't exist yet: requirements.txt
cp .env.example .env && nano .env         # OPENAI_API_KEY, RAG_INDEX_DIR, DISEASE_INDEX_DIR …

sudo cp deploy/curesense-ai.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now curesense-ai
curl -s localhost:5001/interview/checkpoint -X POST -H 'Content-Type: application/json' -d '{}'   # → 400 "history is required" = it's up
```

If the indexes live in the old clone (`/home/ubuntu/curesense-ai/rag_index`, …), either move them or point `RAG_INDEX_DIR` and `DISEASE_INDEX_DIR` at them in `.env`.
Stop any old way of starting the service (a `screen`/`tmux` session or an older unit) so two copies don't fight over port 5001.

## Everyday commands

| Task | Command |
|---|---|
| Deploy new code | `cd ~/curesense && git pull && sudo systemctl restart curesense-ai` |
| Status | `systemctl status curesense-ai` |
| Logs (live) | `journalctl -u curesense-ai -f` |
| Stop / start | `sudo systemctl stop curesense-ai` / `sudo systemctl start curesense-ai` |

## Locking exact package versions

Once the service works on the instance, record the exact versions and commit them, so every future install is identical:

```bash
cd ~/curesense/ai-service && source .venv/bin/activate
pip freeze --exclude-editable > requirements.lock.txt
git add requirements.lock.txt && git commit -m "chore(deps): lock AI service package versions from EC2"
```

## Cost

The instance is a GPU machine, and SageMaker's MedGemma endpoint bills every hour it exists. When you're not testing, stop the instance and delete the endpoint. Recreate the endpoint with `python sagemaker_medgemma/deploy.py`.
