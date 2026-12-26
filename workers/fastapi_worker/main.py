"""
SAYOL AI – Optional Python FastAPI GPU Inference & Training Worker
Run on any external GPU machine (Colab, Cloud Run GPU, Lambda, RunPod, or local CUDA box)
and connect to the SAYOL AI Node/Express backend via:
  STT_WORKER_URL=https://your-worker-host
  TTS_WORKER_URL=https://your-worker-host
  TRAINING_WORKER_URL=https://your-worker-host
"""

import os
import tempfile
from typing import Optional, List
from fastapi import FastAPI, UploadFile, File, Form, Header, HTTPException
from pydantic import BaseModel

app = FastAPI(title="SAYOL AI GPU Worker", version="1.0.0")

WORKER_SHARED_SECRET = os.getenv("WORKER_SHARED_SECRET", "")


def check_auth(authorization: Optional[str]):
    if WORKER_SHARED_SECRET:
        if not authorization or authorization != f"Bearer {WORKER_SHARED_SECRET}":
            raise HTTPException(status_code=401, detail="Invalid worker authorization.")


class TtsRequest(BaseModel):
    text: str
    script: str = "romanized"
    style: str = "natural"
    speed: float = 1.0
    pitch: float = 1.0


class TrainingJobRequest(BaseModel):
    job_code: str
    task_type: str  # STT | TTS
    base_model: str
    manifest_jsonl_url: str
    total_epochs: int = 30
    learning_rate: float = 1e-4


@app.get("/health")
def health():
    torch_cuda = False
    try:
        import torch  # type: ignore
        torch_cuda = bool(torch.cuda.is_available())
    except Exception:
        torch_cuda = False
    return {
        "status": "ok",
        "cuda_available": torch_cuda,
        "services": ["stt", "tts", "training"],
    }


@app.post("/stt/transcribe")
async def stt_transcribe(
    audio: UploadFile = File(...),
    vocabulary_hints: Optional[str] = Form(None),
    authorization: Optional[str] = Header(None),
):
    check_auth(authorization)
    suffix = os.path.splitext(audio.filename or "audio.flac")[1] or ".flac"
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        tmp.write(await audio.read())
        tmp_path = tmp.name

    try:
        # Plug in fine-tuned Whisper / Wav2Vec2 Manipuri checkpoint here
        model_id = os.getenv("MANIPURI_STT_MODEL", "openai/whisper-small")
        return {
            "status": "worker_template_ready",
            "model": model_id,
            "hints_received": len((vocabulary_hints or "").split(",")) if vocabulary_hints else 0,
            "note": "Attach your fine-tuned PyTorch Whisper/Wav2Vec2 Manipuri weights in workers/fastapi_worker/main.py.",
        }
    finally:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)


@app.post("/tts/synthesize")
async def tts_synthesize(
    payload: TtsRequest,
    authorization: Optional[str] = Header(None),
):
    check_auth(authorization)
    return {
        "status": "worker_template_ready",
        "script": payload.script,
        "style": payload.style,
        "note": "Attach your fine-tuned Manipuri VITS / FastSpeech2 checkpoint to return WAV/Opus audio bytes.",
    }


@app.post("/training/jobs")
async def dispatch_training_job(
    job: TrainingJobRequest,
    authorization: Optional[str] = Header(None),
):
    check_auth(authorization)
    return {
        "status": "accepted",
        "job_code": job.job_code,
        "task_type": job.task_type,
        "base_model": job.base_model,
        "note": "Download dataset JSONL manifest via signed URL and start PyTorch GPU fine-tuning loop.",
    }
