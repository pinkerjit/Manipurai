# SAYOL AI – Storage, Audio Compression & GPU-Free Deployment Guide

## 1. GPU-Free Default Architecture (Runs 100% on CPU)
All everyday SAYOL AI operations execute directly inside the Node/TypeScript Express server and PostgreSQL without requiring a GPU:
- **Resumable Chunked Audio Uploads** (`/api/uploads/init`, `/chunk/:index`, `/complete`, `/status`)
- **Validation & Malware Scanning** (Magic-byte inspection + executable signature scanner + optional ClamAV `INSTREAM` daemon)
- **FFmpeg / FFprobe CPU Pipeline**:
  - Metadata & acoustic QA (duration, sample rate, silence ratio, noise floor dB, clipping detection)
  - Archives Original recording (if retention permits)
  - Encodes `flac_16k` (16kHz mono PCM-16 lossless FLAC for ML datasets)
  - Encodes `opus_playback` (24kHz mono 32kbps VBR Opus for lightweight browser streaming)
  - Never re-transcodes compressed audio unnecessarily
- **Private Storage & Short-Lived Signed URLs**:
  - Stores private object keys in PostgreSQL (`audio_storage_variants`), never raw unrestricted URLs
  - Verifies RBAC and speaker consent before issuing 120-second signed playback URLs
- **Dataset Preparation & JSONL Export**:
  - Speaker-separated train/val/test splitting, duration filtering, text normalization, and downloadable `.jsonl` manifests

## 2. Connecting Private S3-Compatible Object Storage (MinIO / R2 / AWS S3 / Backblaze)
Set these backend environment variables:
```
S3_ENDPOINT=https://s3.ap-southeast-1.amazonaws.com
S3_REGION=ap-southeast-1
S3_BUCKET=sayol-private-audio
S3_ACCESS_KEY=your_access_key
S3_SECRET_KEY=your_secret_key
STORAGE_SIGNING_SECRET=your_64_char_random_hex_secret
```
When `S3_*` variables are unset, SAYOL AI uses a confined private local vault (`.sayol_private_storage/`) outside `public/` and `dist/`.

## 3. Connecting Optional On-Demand GPU / AI Workers
Deploy `workers/fastapi_worker/main.py` on any GPU host (`uvicorn main:app --host 0.0.0.0 --port 8080`) and configure:
```
STT_WORKER_URL=https://gpu-worker.example.com
TTS_WORKER_URL=https://gpu-worker.example.com
TRAINING_WORKER_URL=https://gpu-worker.example.com
EXTERNAL_TTS_API_URL=
EXTERNAL_TTS_API_KEY=
```

## 4. Optional ClamAV & Redis
```
CLAMAV_HOST=127.0.0.1
CLAMAV_PORT=3310
REDIS_URL=redis://127.0.0.1:6379
MAX_AUDIO_UPLOAD_MB=100
```
