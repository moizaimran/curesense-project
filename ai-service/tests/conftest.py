# Shared pytest setup for the AI service.
#
# The tests need no GPU, no models and no AWS/OpenAI access: model and
# SageMaker calls are replaced with fakes. Install the light test
# dependencies with:  pip install -r requirements-test.txt
import os
import sys

# Make `api` and `glinker` importable when running `pytest` from ai-service/
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
