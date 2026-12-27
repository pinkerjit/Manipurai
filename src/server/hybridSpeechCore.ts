/**
 * SAYOL AI – Hybrid Manipuri Speech Core (Pure Domain Logic)
 *
 * Pure, deterministic helpers for:
 * - Manipuri Romanized / Meitei Mayek dual-script consistency checks
 * - Acoustic SNR / clipping / health grading
 * - Consent-gated HuggingFace & Coqui VITS/LJSpeech dataset format builders
 * - Exportable Python training scripts (Whisper STT & Coqui VITS TTS, CPU-safe + optional GPU)
 * - Cloud Run + GCS bucket production readiness diagnostics & deploy script generator
 */

import {
  csvCell,
  type ExportDatasetItem,
} from './voiceDataEngineCore.ts';

export interface HybridExportDatasetItem extends ExportDatasetItem {
  originalAudioObjectKey?: string;
  opusAudioObjectKey?: string;
  licenseCode?: string;
  consentAiTraining?: boolean;
  consentExport?: boolean;
}

export interface ScriptValidationResult {
  valid: boolean;
  detectedScript: 'romanized' | 'meitei_mayek' | 'mixed' | 'english' | 'empty';
  hasMeiteiMayek: boolean;
  hasLatin: boolean;
  hasDigits: boolean;
  wordCount: number;
  charCount: number;
  warnings: string[];
}

const MEITEI_MAYEK_CHAR_RE = /[\uABC0-\uABFF\uAAE0-\uAAFF]/;
const LATIN_CHAR_RE = /[A-Za-z]/;
const DIGIT_CHAR_RE = /\d/;

export function validateManipuriScriptConsistency(params: {
  transcript: string;
  meiteiMayek?: string;
  expectedScript?: 'auto' | 'romanized' | 'meitei_mayek' | 'english';
}): ScriptValidationResult {
  const clean = String(params.transcript || '').trim();
  const warnings: string[] = [];

  if (!clean) {
    return {
      valid: false,
      detectedScript: 'empty',
      hasMeiteiMayek: false,
      hasLatin: false,
      hasDigits: false,
      wordCount: 0,
      charCount: 0,
      warnings: ['Transcript is empty. Type or edit the Manipuri transcript before saving or training.'],
    };
  }

  const hasMeiteiMayek = MEITEI_MAYEK_CHAR_RE.test(clean);
  const hasLatin = LATIN_CHAR_RE.test(clean);
  const hasDigits = DIGIT_CHAR_RE.test(clean);
  const words = clean.split(/\s+/).filter(Boolean);

  let detectedScript: ScriptValidationResult['detectedScript'] = 'romanized';
  if (hasMeiteiMayek && hasLatin) {
    detectedScript = 'mixed';
    warnings.push('Mixed Meitei Mayek and Latin letters detected in the same field; verify intended code-switching.');
  } else if (hasMeiteiMayek) {
    detectedScript = 'meitei_mayek';
  } else if (params.expectedScript === 'english') {
    detectedScript = 'english';
  } else {
    detectedScript = 'romanized';
  }

  if (params.expectedScript === 'meitei_mayek' && !hasMeiteiMayek) {
    warnings.push('Expected Meitei Mayek script (ꯃꯩꯇꯩ ꯃꯌꯦꯛ), but no Meitei Mayek characters were found.');
  }
  if (params.expectedScript === 'romanized' && hasMeiteiMayek && !hasLatin) {
    warnings.push('Expected Romanized Manipuri, but text is in Meitei Mayek script.');
  }
  if (hasDigits) {
    warnings.push('Digits detected; consider spelling out Manipuri numerals for TTS/STT dataset consistency.');
  }
  if (/[<>[\]{}]/.test(clean)) {
    warnings.push('Unusual markup/bracket characters detected in transcript.');
  }

  return {
    valid: true,
    detectedScript,
    hasMeiteiMayek,
    hasLatin,
    hasDigits,
    wordCount: words.length,
    charCount: clean.length,
    warnings,
  };
}

export interface AcousticHealthResult {
  snrDb: number;
  tier: 'tts_studio_clean' | 'stt_acceptable' | 'needs_rerecording';
  warnings: string[];
  ttsClean: boolean;
  sttUsable: boolean;
}

export function evaluateAcousticHealth(params: {
  rmsDbfs: number;
  noiseFloorDb: number;
  clippingDetected: boolean;
  silenceRatio: number;
  durationSec: number;
}): AcousticHealthResult {
  const warnings: string[] = [];
  const snrDb = Number((params.rmsDbfs - params.noiseFloorDb).toFixed(1));

  if (params.durationSec < 0.35) {
    warnings.push('Clip is shorter than 0.35s; speak a full word or phrase.');
  }
  if (params.clippingDetected) {
    warnings.push('Clipping detected; lower microphone gain or step slightly back from mic.');
  }
  if (snrDb < 12) {
    warnings.push(`Low estimated SNR (${snrDb} dB); background noise is close to voice level.`);
  }
  if (params.noiseFloorDb > -30) {
    warnings.push(`High ambient noise floor (${params.noiseFloorDb.toFixed(1)} dB).`);
  }
  if (params.silenceRatio > 0.6) {
    warnings.push('Over 60% silence; trim leading/trailing pauses.');
  }

  const sttUsable = params.durationSec >= 0.3 && snrDb >= 8 && params.silenceRatio <= 0.78;
  const ttsClean =
    sttUsable &&
    !params.clippingDetected &&
    snrDb >= 18 &&
    params.noiseFloorDb <= -32 &&
    params.silenceRatio <= 0.45 &&
    params.durationSec >= 0.4 &&
    params.durationSec <= 30;

  const tier: AcousticHealthResult['tier'] = ttsClean
    ? 'tts_studio_clean'
    : sttUsable
    ? 'stt_acceptable'
    : 'needs_rerecording';

  return {
    snrDb,
    tier,
    warnings,
    ttsClean,
    sttUsable,
  };
}

/**
 * Filter strictly consent-gated items for dataset export.
 * Never export items where aiTraining or datasetExport consent is false.
 */
export function filterExportEligibleItems<T extends HybridExportDatasetItem>(items: T[]): T[] {
  return items.filter(item => {
    const aiOk = item.consentAiTraining !== false;
    const exportOk = item.consentExport !== false;
    const hasPath = Boolean(item.audioObjectKey && item.audioObjectKey.trim());
    const hasText = Boolean(item.transcript && item.transcript.trim());
    return aiOk && exportOk && hasPath && hasText;
  });
}

export function buildHuggingFaceDatasetPackage(params: {
  versionCode: string;
  name: string;
  taskType: 'stt' | 'tts' | 'mt';
  licenseCode?: string;
  items: HybridExportDatasetItem[];
}): {
  metadataCsv: string;
  datasetInfosJson: string;
  readmeMd: string;
  eligibleCount: number;
  excludedCount: number;
} {
  const eligible = filterExportEligibleItems(params.items);
  const excludedCount = params.items.length - eligible.length;
  const license = params.licenseCode || 'CC-BY-4.0';

  const header = [
    'file_name',
    'record_code',
    'split',
    'transcription',
    'romanized_text',
    'meitei_mayek',
    'english_translation',
    'dialect',
    'speaker_id',
    'duration_sec',
    'language',
    'script',
    'source_module',
    'original_audio_path',
    'opus_audio_path',
    'consent_ai_training',
    'consent_export',
    'license',
  ].join(',');

  const rows = eligible.map(item =>
    [
      csvCell(item.audioObjectKey),
      csvCell(item.recordCode),
      csvCell(item.split === 'val' ? 'validation' : item.split),
      csvCell(item.transcript),
      csvCell(item.detectedScript === 'meitei_mayek' ? '' : item.transcript),
      csvCell(item.meiteiMayek || (item.detectedScript === 'meitei_mayek' ? item.transcript : '')),
      csvCell(item.englishTranslation || ''),
      csvCell(item.dialect),
      csvCell(item.speakerAnonymousId),
      csvCell(Number(item.durationSec || 0).toFixed(3)),
      csvCell(item.detectedLanguage || 'manipuri'),
      csvCell(item.detectedScript || 'romanized'),
      csvCell(item.sourceModule),
      csvCell(item.originalAudioObjectKey || item.audioObjectKey),
      csvCell(item.opusAudioObjectKey || ''),
      csvCell('true'),
      csvCell('true'),
      csvCell(license),
    ].join(',')
  );

  const metadataCsv = [header, ...rows].join('\n');

  const splitStats = (splitName: 'train' | 'val' | 'test') => {
    const subset = eligible.filter(i => i.split === splitName);
    return {
      name: splitName === 'val' ? 'validation' : splitName,
      num_examples: subset.length,
      num_bytes: subset.reduce((sum, i) => sum + Math.round((i.durationSec || 0) * 32000), 0),
    };
  };

  const datasetInfosJson = JSON.stringify(
    {
      [params.versionCode]: {
        description: `${params.name} — SAYOL AI consent-gated Manipuri (${params.taskType.toUpperCase()}) corpus preserving Romanized, Meitei Mayek, dialect labels, and speaker-disjoint splits.`,
        license,
        features: {
          file_name: { dtype: 'string', _type: 'Value' },
          transcription: { dtype: 'string', _type: 'Value' },
          meitei_mayek: { dtype: 'string', _type: 'Value' },
          english_translation: { dtype: 'string', _type: 'Value' },
          dialect: { dtype: 'string', _type: 'Value' },
          speaker_id: { dtype: 'string', _type: 'Value' },
          duration_sec: { dtype: 'float32', _type: 'Value' },
        },
        splits: {
          train: splitStats('train'),
          validation: splitStats('val'),
          test: splitStats('test'),
        },
      },
    },
    null,
    2
  );

  const totalSec = eligible.reduce((sum, i) => sum + Number(i.durationSec || 0), 0);
  const uniqueSpeakers = new Set(eligible.map(i => i.speakerAnonymousId)).size;

  const readmeMd = [
    `---`,
    `language:`,
    `- mni`,
    `- en`,
    `license: ${license.toLowerCase()}`,
    `task_categories:`,
    `- ${params.taskType === 'tts' ? 'text-to-speech' : 'automatic-speech-recognition'}`,
    `pretty_name: ${params.name}`,
    `---`,
    ``,
    `# ${params.name} (${params.versionCode})`,
    ``,
    `Exported from SAYOL AI Unified Manipuri Voice Data Engine.`,
    `- Eligible consented utterances: **${eligible.length}** (excluded without AI/export consent: ${excludedCount})`,
    `- Unique pseudonymous speakers: **${uniqueSpeakers}** (speaker-disjoint train/validation/test splits)`,
    `- Total audio duration: **${totalSec.toFixed(1)}s**`,
    `- Dual-script preserved: Romanized Manipuri + Meitei Mayek + dialect metadata`,
    `- Voice cloning is **prohibited** unless separate explicit speaker authorization exists.`,
    ``,
    `## Loading with HuggingFace Datasets (CPU or GPU)`,
    '```python',
    'from datasets import load_dataset',
    'ds = load_dataset("audiofolder", data_dir="./dataset_dir")',
    '```',
  ].join('\n');

  return {
    metadataCsv,
    datasetInfosJson,
    readmeMd,
    eligibleCount: eligible.length,
    excludedCount,
  };
}

function sanitizePipeField(val: unknown): string {
  return String(val ?? '')
    .replace(/\|/g, ' ')
    .replace(/[\r\n]+/g, ' ')
    .trim();
}

export function buildCoquiTtsDatasetPackage(params: {
  versionCode: string;
  name: string;
  licenseCode?: string;
  items: HybridExportDatasetItem[];
}): {
  metadataCsv: string;
  metadataTrainCsv: string;
  metadataValCsv: string;
  metadataTestCsv: string;
  speakersJson: string;
  eligibleCount: number;
  excludedCount: number;
} {
  const eligible = filterExportEligibleItems(params.items);
  const excludedCount = params.items.length - eligible.length;

  const formatRow = (item: HybridExportDatasetItem) => {
    const transcript = sanitizePipeField(item.transcript);
    const normalized = sanitizePipeField(transcript.toLowerCase().replace(/\s+/g, ' '));
    const audioPath = sanitizePipeField(item.audioObjectKey);
    const speaker = sanitizePipeField(item.speakerAnonymousId);
    const dialect = sanitizePipeField(item.dialect);
    const orig = sanitizePipeField(item.originalAudioObjectKey || item.audioObjectKey);
    return `${audioPath}|${speaker}|${transcript}|${normalized}|${dialect}|${item.split}|${orig}`;
  };

  const metadataCsv = eligible.map(formatRow).join('\n');
  const metadataTrainCsv = eligible.filter(i => i.split === 'train').map(formatRow).join('\n');
  const metadataValCsv = eligible.filter(i => i.split === 'val').map(formatRow).join('\n');
  const metadataTestCsv = eligible.filter(i => i.split === 'test').map(formatRow).join('\n');

  const speakersList = Array.from(new Set(eligible.map(i => i.speakerAnonymousId))).sort();
  const speakerMap: Record<string, number> = {};
  speakersList.forEach((s, idx) => {
    speakerMap[s] = idx;
  });

  return {
    metadataCsv,
    metadataTrainCsv,
    metadataValCsv,
    metadataTestCsv,
    speakersJson: JSON.stringify(
      {
        datasetVersion: params.versionCode,
        datasetName: params.name,
        license: params.licenseCode || 'CC-BY-4.0',
        speakerCount: speakersList.length,
        speakerIdMap: speakerMap,
        note: 'Pipe-delimited Coqui TTS format: audio_path|speaker_id|transcript|normalized_transcript|dialect|split|original_audio_path',
      },
      null,
      2
    ),
    eligibleCount: eligible.length,
    excludedCount,
  };
}

export function generateWhisperSttTrainingScript(params: {
  datasetVersionCode: string;
  baseModel?: string;
  epochs?: number;
}): string {
  const model = params.baseModel || 'openai/whisper-small';
  const epochs = Math.max(1, Math.min(200, Number(params.epochs) || 15));
  return `#!/usr/bin/env python3
"""
SAYOL AI - Manipuri Whisper STT Fine-Tuning Script (${params.datasetVersionCode})
CPU-first compatible, automatically accelerates on CUDA GPU when attached.
Expects HuggingFace metadata.csv exported from SAYOL AI alongside downloaded audio files.
"""

import os
import csv
import torch
import soundfile as sf
from pathlib import Path
from dataclasses import dataclass
from typing import Any, Dict, List
import evaluate
from datasets import Dataset, DatasetDict
from transformers import (
    WhisperProcessor,
    WhisperForConditionalGeneration,
    Seq2SeqTrainingArguments,
    Seq2SeqTrainer,
)

DATASET_DIR = Path(os.environ.get("SAYOL_DATASET_DIR", "./sayol_dataset"))
OUTPUT_DIR = Path(os.environ.get("SAYOL_OUTPUT_DIR", "./outputs/whisper-manipuri"))
BASE_MODEL = os.environ.get("SAYOL_BASE_MODEL", "${model}")
EPOCHS = int(os.environ.get("SAYOL_EPOCHS", "${epochs}"))


def load_sayol_metadata(csv_path: Path) -> DatasetDict:
    buckets = {"train": [], "validation": [], "test": []}
    with csv_path.open("r", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for row in reader:
            split = row.get("split", "train")
            if split == "val":
                split = "validation"
            if split not in buckets:
                split = "train"
            audio_file = DATASET_DIR / row["file_name"]
            if audio_file.exists():
                buckets[split].append({
                    "audio_path": str(audio_file),
                    "transcription": row["transcription"],
                    "dialect": row.get("dialect", ""),
                    "speaker_id": row.get("speaker_id", ""),
                })
    return DatasetDict({k: Dataset.from_list(v) for k, v in buckets.items() if len(v) > 0})


def main():
    use_cuda = torch.cuda.is_available()
    print(f"[SAYOL] Device: {'CUDA GPU' if use_cuda else 'CPU (no GPU required)'}")
    ds = load_sayol_metadata(DATASET_DIR / "metadata.csv")
    if "train" not in ds or len(ds["train"]) == 0:
        raise RuntimeError("No training audio rows resolved inside SAYOL_DATASET_DIR.")

    processor = WhisperProcessor.from_pretrained(BASE_MODEL, task="transcribe")
    model = WhisperForConditionalGeneration.from_pretrained(BASE_MODEL)
    model.config.forced_decoder_ids = None
    model.config.suppress_tokens = []

    def prepare_batch(batch):
        speech, sr = sf.read(batch["audio_path"])
        if speech.ndim > 1:
            speech = speech.mean(axis=1)
        features = processor.feature_extractor(speech, sampling_rate=16000).input_features[0]
        labels = processor.tokenizer(batch["transcription"]).input_ids
        return {"input_features": features, "labels": labels}

    encoded = ds.map(prepare_batch, remove_columns=ds["train"].column_names)
    wer_metric = evaluate.load("wer")

    @dataclass
    class DataCollator:
        def __call__(self, features: List[Dict[str, Any]]) -> Dict[str, torch.Tensor]:
            input_feats = [{"input_features": f["input_features"]} for f in features]
            batch = processor.feature_extractor.pad(input_feats, return_tensors="pt")
            label_feats = [{"input_ids": f["labels"]} for f in features]
            labels_batch = processor.tokenizer.pad(label_feats, return_tensors="pt")
            labels = labels_batch["input_ids"].masked_fill(labels_batch.attention_mask.ne(1), -100)
            batch["labels"] = labels
            return batch

    def compute_metrics(pred):
        pred_ids = pred.predictions
        label_ids = pred.label_ids
        label_ids[label_ids == -100] = processor.tokenizer.pad_token_id
        pred_str = processor.tokenizer.batch_decode(pred_ids, skip_special_tokens=True)
        label_str = processor.tokenizer.batch_decode(label_ids, skip_special_tokens=True)
        return {"wer": wer_metric.compute(predictions=pred_str, references=label_str)}

    args = Seq2SeqTrainingArguments(
        output_dir=str(OUTPUT_DIR),
        per_device_train_batch_size=4 if use_cuda else 2,
        gradient_accumulation_steps=2,
        learning_rate=1e-5,
        num_train_epochs=EPOCHS,
        eval_strategy="epoch" if "validation" in encoded else "no",
        save_strategy="epoch",
        predict_with_generate=True,
        fp16=use_cuda,
        no_cuda=not use_cuda,
        logging_steps=10,
        report_to=[],
    )

    trainer = Seq2SeqTrainer(
        args=args,
        model=model,
        train_dataset=encoded["train"],
        eval_dataset=encoded.get("validation"),
        data_collator=DataCollator(),
        compute_metrics=compute_metrics,
        processing_class=processor.feature_extractor,
    )
    trainer.train()
    trainer.save_model(str(OUTPUT_DIR / "final"))
    processor.save_pretrained(str(OUTPUT_DIR / "final"))
    print(f"[SAYOL] Saved model checkpoint to {OUTPUT_DIR / 'final'}")


if __name__ == "__main__":
    main()
`;
}

export function generateCoquiVitsTtsTrainingScript(params: {
  datasetVersionCode: string;
  epochs?: number;
}): string {
  const epochs = Math.max(10, Math.min(1000, Number(params.epochs) || 100));
  return `#!/usr/bin/env python3
"""
SAYOL AI - Manipuri Coqui VITS TTS Training Script (${params.datasetVersionCode})
Expects Coqui pipe-delimited metadata_train.csv and metadata_val.csv exported from SAYOL AI.
Runs on CPU for smoke tests/dry runs; attach a CUDA GPU for full acoustic convergence.
"""

import os
import torch
from pathlib import Path

DATASET_DIR = Path(os.environ.get("SAYOL_DATASET_DIR", "./sayol_dataset"))
OUTPUT_DIR = Path(os.environ.get("SAYOL_OUTPUT_DIR", "./outputs/vits-manipuri"))
EPOCHS = int(os.environ.get("SAYOL_EPOCHS", "${epochs}"))


def custom_sayol_formatter(root_path: str, meta_file: str, **kwargs):
    txt_file = Path(root_path) / meta_file
    items = []
    with txt_file.open("r", encoding="utf-8") as f:
        for line in f:
            parts = line.rstrip("\\n").split("|")
            if len(parts) < 4:
                continue
            wav_rel, speaker_id, transcript = parts[0], parts[1], parts[2]
            audio_abs = str(Path(root_path) / wav_rel)
            items.append({
                "text": transcript,
                "audio_file": audio_abs,
                "speaker_name": speaker_id,
                "root_path": root_path,
            })
    return items


def main():
    from TTS.tts.configs.vits_config import VitsConfig
    from TTS.tts.configs.shared_configs import BaseDatasetConfig, CharactersConfig
    from TTS.tts.models.vits import Vits
    from TTS.tts.datasets import load_tts_samples
    from TTS.utils.audio import AudioProcessor
    from trainer import Trainer, TrainerArgs

    use_cuda = torch.cuda.is_available()
    print(f"[SAYOL] Coqui VITS target device: {'CUDA GPU' if use_cuda else 'CPU (smoke test mode)'}")

    dataset_cfg = BaseDatasetConfig(
        formatter="custom",
        meta_file_train="metadata_train.csv",
        meta_file_val="metadata_val.csv",
        path=str(DATASET_DIR),
    )

    # Supports Romanized Manipuri + Meitei Mayek characters (U+ABC0..U+ABFF)
    meitei_chars = "".join(chr(c) for c in range(0xABC0, 0xAC00))
    chars_cfg = CharactersConfig(
        characters="abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ' -" + meitei_chars,
        punctuations=".,?!:; ",
        pad="<PAD>",
        eos="<EOS>",
        bos="<BOS>",
    )

    config = VitsConfig(
        batch_size=8 if use_cuda else 2,
        eval_batch_size=4 if use_cuda else 2,
        epochs=EPOCHS,
        output_path=str(OUTPUT_DIR),
        datasets=[dataset_cfg],
        characters=chars_cfg,
        use_speaker_embedding=True,
    )

    ap = AudioProcessor.init_from_config(config)
    train_samples, eval_samples = load_tts_samples(
        dataset_cfg, eval_split=True, formatter=custom_sayol_formatter
    )
    model = Vits.init_from_config(config)
    trainer = Trainer(
        TrainerArgs(use_accelerate=use_cuda),
        config,
        str(OUTPUT_DIR),
        model=model,
        train_samples=train_samples,
        eval_samples=eval_samples,
    )
    trainer.fit()


if __name__ == "__main__":
    main()
`;
}

export function generatePythonRequirementsTxt(): string {
  return [
    '# SAYOL AI - Manipuri STT & TTS Training Requirements (CPU & Optional CUDA GPU)',
    'torch>=2.3.0',
    'transformers>=4.44.0',
    'datasets>=2.20.0',
    'evaluate>=0.4.2',
    'jiwer>=3.0.4',
    'soundfile>=0.12.1',
    'librosa>=0.10.2',
    'google-cloud-storage>=2.18.0',
    '# Optional for Coqui VITS neural TTS training:',
    '# TTS>=0.22.0',
  ].join('\n');
}

export function generateGcsDatasetFetchScript(): string {
  return `#!/usr/bin/env python3
"""
SAYOL AI - Fetch Private GCS Audio Files Using Exported metadata.csv / manifest.jsonl
Preserves speaker IDs, dialects, original audio, and FLAC/Opus files locally for training.
"""
import csv
import os
from pathlib import Path
from google.cloud import storage

BUCKET_NAME = os.environ["GCS_VOICE_BUCKET"]
METADATA_CSV = Path(os.environ.get("SAYOL_METADATA_CSV", "./metadata.csv"))
OUT_DIR = Path(os.environ.get("SAYOL_DATASET_DIR", "./sayol_dataset"))

def main():
    client = storage.Client()
    bucket = client.bucket(BUCKET_NAME)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    with METADATA_CSV.open("r", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            obj_key = row.get("file_name") or row.get("audio_path")
            if not obj_key:
                continue
            dest = OUT_DIR / obj_key
            dest.parent.mkdir(parents=True, exist_ok=True)
            if not dest.exists():
                bucket.blob(obj_key).download_to_filename(str(dest))
    print(f"[SAYOL] Downloaded consented dataset audio into {OUT_DIR}")

if __name__ == "__main__":
    main()
`;
}

export function generateCloudRunGcsDeployScript(params?: {
  projectId?: string;
  region?: string;
  serviceName?: string;
  bucketName?: string;
  sqlInstance?: string;
}): string {
  const projectId = params?.projectId || 'YOUR_GCP_PROJECT_ID';
  const region = params?.region || 'asia-south1';
  const serviceName = params?.serviceName || 'sayol-ai-voice';
  const bucketName = params?.bucketName || 'sayol-ai-voice-private';
  const sqlInstance = params?.sqlInstance || `${projectId}:${region}:sayol-postgres`;

  return `#!/usr/bin/env bash
set -euo pipefail

# SAYOL AI Production Deployment: Google Cloud Run + Private GCS Bucket + Cloud SQL PostgreSQL
PROJECT_ID="\${GOOGLE_CLOUD_PROJECT_ID:-${projectId}}"
REGION="\${GOOGLE_CLOUD_REGION:-${region}}"
SERVICE_NAME="\${CLOUD_RUN_SERVICE:-${serviceName}}"
GCS_BUCKET="\${GCS_VOICE_BUCKET:-${bucketName}}"
CLOUD_SQL_CONN="\${CLOUD_SQL_CONNECTION_NAME:-${sqlInstance}}"

echo "[1/4] Creating private GCS bucket with uniform access & lifecycle rules..."
gcloud storage buckets create "gs://\${GCS_BUCKET}" \\
  --project="\${PROJECT_ID}" \\
  --location="\${REGION}" \\
  --uniform-bucket-level-access \\
  --public-access-prevention || true

cat > /tmp/sayol-gcs-lifecycle.json <<'EOF'
{
  "lifecycle": {
    "rule": [
      { "action": { "type": "Delete" }, "condition": { "age": 2, "matchesPrefix": ["temp/"] } },
      { "action": { "type": "SetStorageClass", "storageClass": "NEARLINE" }, "condition": { "age": 90, "matchesPrefix": ["original/"] } }
    ]
  }
}
EOF
gcloud storage buckets update "gs://\${GCS_BUCKET}" --lifecycle-file=/tmp/sayol-gcs-lifecycle.json

echo "[2/4] Building and pushing container image..."
gcloud builds submit --project="\${PROJECT_ID}" --tag "gcr.io/\${PROJECT_ID}/\${SERVICE_NAME}:latest" .

echo "[3/4] Deploying Cloud Run service (CPU Opus compression + PostgreSQL + GCS)..."
gcloud run deploy "\${SERVICE_NAME}" \\
  --project="\${PROJECT_ID}" \\
  --region="\${REGION}" \\
  --image="gcr.io/\${PROJECT_ID}/\${SERVICE_NAME}:latest" \\
  --platform=managed \\
  --allow-unauthenticated \\
  --cpu=2 --memory=2Gi --min-instances=0 --max-instances=4 \\
  --add-cloudsql-instances="\${CLOUD_SQL_CONN}" \\
  --set-env-vars="NODE_ENV=production,GOOGLE_CLOUD_PROJECT_ID=\${PROJECT_ID},GCS_VOICE_BUCKET=\${GCS_BUCKET},CLOUD_SQL_CONNECTION_NAME=\${CLOUD_SQL_CONN}" \\
  --update-secrets="DATABASE_URL=SAYOL_DATABASE_URL:latest,GEMINI_API_KEY=SAYOL_GEMINI_API_KEY:latest,STORAGE_SIGNING_SECRET=SAYOL_SIGNING_SECRET:latest"

echo "[4/4] Done! Attach EXTERNAL_TTS_API_URL / STT_WORKER_URL / TRAINING_WORKER_URL via Secret Manager whenever ready."
`;
}

export interface ReadinessCheckItem {
  id: string;
  label: string;
  configured: boolean;
  requiredForProduction: boolean;
  envVars: string[];
  detail: string;
}

export function computeDeployReadiness(env: Record<string, string | undefined> = process.env): {
  readyScorePercent: number;
  checks: ReadinessCheckItem[];
  cpuModeActive: boolean;
} {
  const hasSqlPoolEnv = Boolean(
    env['DATABASE_URL'] ||
      ((env['SQL_HOST'] || env['DB_HOST']) &&
        (env['SQL_USER'] || env['DB_USER']) &&
        (env['SQL_DB_NAME'] || env['DB_NAME']))
  );

  const checks: ReadinessCheckItem[] = [
    {
      id: 'cloud_sql',
      label: 'Google Cloud SQL (PostgreSQL)',
      configured: hasSqlPoolEnv,
      requiredForProduction: true,
      envVars: ['SQL_HOST', 'SQL_DB_NAME', 'CLOUD_SQL_INSTANCE_CONNECTION_NAME', 'DATABASE_URL'],
      detail: hasSqlPoolEnv
        ? `Cloud SQL PostgreSQL pool active (${env['SQL_DB_NAME'] || env['DB_NAME'] || 'DATABASE_URL'}).`
        : 'Configure SQL_HOST / SQL_USER / SQL_DB_NAME or DATABASE_URL for Cloud SQL PostgreSQL.',
    },
    {
      id: 'gcs_bucket',
      label: 'Private Google Cloud Storage Bucket',
      configured: Boolean(env['GCS_VOICE_BUCKET'] && String(env['GCS_VOICE_BUCKET']).trim()),
      requiredForProduction: true,
      envVars: ['GCS_VOICE_BUCKET', 'GOOGLE_CLOUD_PROJECT_ID'],
      detail: env['GCS_VOICE_BUCKET']
        ? `GCS bucket configured (${env['GCS_VOICE_BUCKET']}).`
        : 'Unset — currently using confined local private vault (.sayol_private_storage) in dev.',
    },
    {
      id: 'signing_secret',
      label: 'HMAC Signed Playback Secret',
      configured: Boolean(env['STORAGE_SIGNING_SECRET'] && String(env['STORAGE_SIGNING_SECRET']).length >= 16),
      requiredForProduction: true,
      envVars: ['STORAGE_SIGNING_SECRET'],
      detail: env['STORAGE_SIGNING_SECRET']
        ? 'Dedicated signing secret configured.'
        : 'Using ephemeral per-process secret in dev; set STORAGE_SIGNING_SECRET for stateless Cloud Run.',
    },
    {
      id: 'gemini_stt',
      label: 'Optional Gemini Audio STT (Experimental)',
      configured: Boolean(env['GEMINI_API_KEY'] && env['GEMINI_API_KEY'] !== 'MY_GEMINI_API_KEY'),
      requiredForProduction: false,
      envVars: ['GEMINI_API_KEY'],
      detail:
        env['GEMINI_API_KEY'] && env['GEMINI_API_KEY'] !== 'MY_GEMINI_API_KEY'
          ? 'Server GEMINI_API_KEY detected; verify Manipuri transcription quality via human edit.'
          : 'Unset — STT defaults to local audio QA + human transcript verification.',
    },
    {
      id: 'external_tts',
      label: 'Configurable External TTS Provider Adapter',
      configured: Boolean(
        (env['EXTERNAL_TTS_API_URL'] && env['EXTERNAL_TTS_API_KEY']) || env['TTS_WORKER_URL']
      ),
      requiredForProduction: false,
      envVars: ['EXTERNAL_TTS_API_URL', 'EXTERNAL_TTS_API_KEY', 'TTS_WORKER_URL'],
      detail:
        env['TTS_WORKER_URL'] || env['EXTERNAL_TTS_API_URL']
          ? 'External TTS endpoint configured via server proxy.'
          : 'Not set — using local IPA Formant preview until your TTS provider/model is attached.',
    },
    {
      id: 'gpu_training_worker',
      label: 'Optional External GPU Training Worker',
      configured: Boolean(env['TRAINING_WORKER_URL']),
      requiredForProduction: false,
      envVars: ['TRAINING_WORKER_URL'],
      detail: env['TRAINING_WORKER_URL']
        ? 'External GPU worker URL attached.'
        : 'Not required now — CPU Opus pipeline & Python export scripts run without GPU.',
    },
  ];

  const requiredChecks = checks.filter(c => c.requiredForProduction);
  const requiredPassed = requiredChecks.filter(c => c.configured).length;
  const readyScorePercent = Math.round((requiredPassed / Math.max(1, requiredChecks.length)) * 100);

  return {
    readyScorePercent,
    checks,
    cpuModeActive: !Boolean(env['TRAINING_WORKER_URL']),
  };
}
