/**
 * SAYOL AI – Centralized Manipuri Voice Data Engine (Core Pure Logic)
 *
 * Pure, deterministic, database-independent domain logic:
 * - Supported audio formats and validation
 * - Automatic Manipuri language / script / level / code-switching detection
 * - Sensitive content detection (passwords, OTPs, payment cards, UPI, phone, email)
 * - Strict 5-flag consent & STT vs stricter TTS eligibility evaluation
 * - Speaker-disjoint train / val / test splitting (zero speaker leakage)
 * - Unique reward reference generation across all source modules
 * - Honest Colab / Kaggle / Cloud GPU manifest bundle builder
 * - CSV / JSONL exporters with formula-injection neutralization
 */

import crypto from 'crypto';

export type VoiceSourceModule =
  | 'DICTIONARY_VOICE'
  | 'VOICE_ASSISTANT'
  | 'PRONUNCIATION_COACH'
  | 'MY_VOCABULARY'
  | 'COMMUNITY_CONTRIBUTION';

export const VOICE_SOURCE_DEFINITIONS: ReadonlyArray<{
  sourceCode: VoiceSourceModule;
  label: string;
  description: string;
  defaultPrivacy: 'private' | 'review_required';
  rewardEligibleByDefault: boolean;
}> = [
  {
    sourceCode: 'DICTIONARY_VOICE',
    label: 'Dictionary & Voice',
    description: 'Pronunciation recordings and dialect variations linked to approved Manipuri dictionary entries and sentences.',
    defaultPrivacy: 'review_required',
    rewardEligibleByDefault: true,
  },
  {
    sourceCode: 'VOICE_ASSISTANT',
    label: 'Voice Assistant',
    description: 'Spoken user queries kept private by default. Contributed only after explicit opt-in consent and sensitive-content screening.',
    defaultPrivacy: 'private',
    rewardEligibleByDefault: false,
  },
  {
    sourceCode: 'PRONUNCIATION_COACH',
    label: 'Pronunciation Coach',
    description: 'Practice recordings captured during learning. Training consent is requested explicitly after practice with attempts tagged honestly.',
    defaultPrivacy: 'private',
    rewardEligibleByDefault: false,
  },
  {
    sourceCode: 'MY_VOCABULARY',
    label: 'My Vocabulary',
    description: 'Personal vocabulary recordings kept private by default with separate choices for public dictionary sharing and AI training.',
    defaultPrivacy: 'private',
    rewardEligibleByDefault: false,
  },
  {
    sourceCode: 'COMMUNITY_CONTRIBUTION',
    label: 'Community Contributions',
    description: 'Voluntary community word, sentence, and pronunciation submissions routed through 3-type duplicate checking and review.',
    defaultPrivacy: 'review_required',
    rewardEligibleByDefault: true,
  },
];

export const SUPPORTED_AUDIO_FORMATS = ['wav', 'flac', 'mp3', 'm4a', 'webm', 'opus'] as const;
export type SupportedAudioFormat = (typeof SUPPORTED_AUDIO_FORMATS)[number];

export const MIME_TO_FORMAT_MAP: Readonly<Record<string, SupportedAudioFormat>> = {
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/flac': 'flac',
  'audio/x-flac': 'flac',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/m4a': 'm4a',
  'audio/webm': 'webm',
  'audio/ogg': 'opus',
  'audio/opus': 'opus',
};

export const RELEASED_DATASET_NOTICE =
  'Withdrawing consent or deleting a recording removes it from active playback, future dataset builds, and future AI training. Already-released dataset snapshots or previously trained model weights cannot be retroactively altered.';

export function normalizeAudioFormat(mimeType: string, filename?: string): SupportedAudioFormat | null {
  const cleanMime = String(mimeType || '').split(';')[0].trim().toLowerCase();
  if (cleanMime && MIME_TO_FORMAT_MAP[cleanMime]) {
    return MIME_TO_FORMAT_MAP[cleanMime];
  }
  if (filename) {
    const ext = filename.toLowerCase().split('.').pop() || '';
    if (ext === 'ogg') return 'opus';
    if ((SUPPORTED_AUDIO_FORMATS as readonly string[]).includes(ext)) {
      return ext as SupportedAudioFormat;
    }
  }
  return null;
}

// ============================================================================
// MANIPURI LANGUAGE / SCRIPT / LEVEL / CODE-SWITCHING CLASSIFIER
// ============================================================================

const MEITEI_MAYEK_REGEX = /[\uABC0-\uABFF\uAAE0-\uAAFF]/;
const LATIN_REGEX = /[a-zA-Z]/;

const COMMON_MANIPURI_ROMAN_TOKENS = new Set([
  'khurumjari', 'khurumjaree', 'eigi', 'nangi', 'eingonda', 'nangonda', 'ming', 'kari', 'koui',
  'kamdouri', 'nang', 'ei', 'mahaak', 'mahak', 'hak', 'leibak', 'punshi', 'eikhoi', 'nakhoi',
  'chanabi', 'chanaba', 'ching', 'pukning', 'nungshi', 'nungshibi', 'ishor', 'lai', 'nungai',
  'yamna', 'phajei', 'phajaba', 'chaba', 'thakpa', 'chatpa', 'lakpa', 'tamba', 'paba', 'iba',
  'khangba', 'khangde', 'khangli', 'haiba', 'haibi', 'loire', 'loina', 'adum', 'adubu', 'adu',
  'masigi', 'masi', 'asigi', 'asi', 'maram', 'touba', 'tourani', 'touri', 'leiri', 'leire',
  'leite', 'thokpa', 'haina', 'matam', 'numit', 'tha', 'chahi', 'yum', 'lam', 'ishing', 'mei',
  'nungshit', 'malem', 'ima', 'ipa', 'eche', 'echan', 'inao', 'eboi', 'ebema', 'manipur',
  'meitei', 'kangleipak', 'imphal', 'moirang', 'thoubal', 'bishnupur', 'kakching', 'sanaleibak',
  'amatta', 'ama', 'ani', 'ahum', 'mari', 'manga', 'taruk', 'taret', 'nipal', 'mapal', 'tara',
  'chaak', 'thoiding', 'singju', 'eromba', 'kangsoi', 'sana', 'laining', 'shumang', 'pung',
  'khongjom', 'sangai', 'loktak', 'shiroy', 'sajibu', 'yaoshang', 'cheiraoba', 'ningol', 'chakouba',
  'hei', 'ho', 'ne', 'khangbida', 'khonglei', 'loushang', 'wahan', 'wahei', 'lon', 'mashing',
]);

const COMMON_ENGLISH_TOKENS = new Set([
  'the', 'is', 'are', 'am', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'do',
  'does', 'did', 'can', 'could', 'will', 'would', 'should', 'please', 'thank', 'thanks', 'hello',
  'hi', 'good', 'morning', 'evening', 'night', 'what', 'how', 'where', 'when', 'why', 'who',
  'name', 'my', 'your', 'our', 'their', 'this', 'that', 'these', 'those', 'and', 'but', 'or',
  'with', 'for', 'from', 'about', 'into', 'help', 'translate', 'meaning', 'english', 'word',
  'sentence', 'water', 'food', 'house', 'love', 'friend', 'school', 'book', 'today', 'tomorrow',
  'yesterday', 'go', 'come', 'eat', 'drink', 'speak', 'listen', 'learn', 'practice', 'record',
  'voice', 'audio', 'password', 'otp', 'code', 'card', 'bank', 'account', 'number', 'phone',
  'email', 'upi', 'pin', 'cvv', 'payment', 'transfer',
]);

export interface SpeechClassification {
  detectedLanguage: 'manipuri' | 'english' | 'mixed';
  detectedScript: 'romanized' | 'meitei_mayek' | 'english' | 'mixed';
  contentLevel: 'word' | 'sentence' | 'conversational';
  codeSwitchingDetected: boolean;
  isUncertain: boolean;
  manipuriTokenHits: number;
  englishTokenHits: number;
}

export function classifyManipuriSpeech(
  text: string,
  options?: { isConversationalSource?: boolean; meiteiMayekText?: string }
): SpeechClassification {
  const combined = `${text || ''} ${options?.meiteiMayekText || ''}`.trim();
  const hasMeitei = MEITEI_MAYEK_REGEX.test(combined);
  const hasLatin = LATIN_REGEX.test(String(text || ''));

  const tokens = String(text || '')
    .toLowerCase()
    .replace(/[^a-z'\s-]/g, ' ')
    .split(/\s+/)
    .map(t => t.replace(/^[-']+|[-']+$/g, ''))
    .filter(Boolean);

  let manipuriHits = 0;
  let englishHits = 0;

  for (const tok of tokens) {
    if (COMMON_MANIPURI_ROMAN_TOKENS.has(tok)) {
      manipuriHits += 1;
    } else if (COMMON_ENGLISH_TOKENS.has(tok)) {
      englishHits += 1;
    } else if (
      // Typical Romanized Manipuri suffix cues
      /(?:jari|jaree|douri|khong|thokpa|chatpa|leiri|leire|phajei|nanggi|eigee|ningol|khangba|touba|touri|ngai|saba|paba|thakpa|lambi|macha|yamna|pukning)$/.test(tok)
    ) {
      manipuriHits += 1;
    }
  }

  let detectedLanguage: 'manipuri' | 'english' | 'mixed' = 'manipuri';
  let codeSwitchingDetected = false;
  let isUncertain = false;

  if (!combined) {
    detectedLanguage = 'manipuri';
    isUncertain = true;
  } else if (hasMeitei && englishHits > 0) {
    detectedLanguage = 'mixed';
    codeSwitchingDetected = true;
  } else if (hasMeitei) {
    detectedLanguage = 'manipuri';
  } else if (manipuriHits > 0 && englishHits > 0) {
    detectedLanguage = 'mixed';
    codeSwitchingDetected = true;
  } else if (englishHits > 0 && manipuriHits === 0) {
    detectedLanguage = 'english';
  } else if (manipuriHits > 0) {
    detectedLanguage = 'manipuri';
  } else {
    // No clear lexical hits — assume Manipuri romanized but mark uncertain for human review
    detectedLanguage = 'manipuri';
    isUncertain = true;
  }

  let detectedScript: 'romanized' | 'meitei_mayek' | 'english' | 'mixed' = 'romanized';
  if (hasMeitei && hasLatin) {
    detectedScript = 'mixed';
  } else if (hasMeitei) {
    detectedScript = 'meitei_mayek';
  } else if (detectedLanguage === 'english') {
    detectedScript = 'english';
  } else if (detectedLanguage === 'mixed') {
    detectedScript = 'mixed';
  } else {
    detectedScript = 'romanized';
  }

  const wordCount = String(text || '').trim().split(/\s+/).filter(Boolean).length;
  let contentLevel: 'word' | 'sentence' | 'conversational' = 'word';
  if (options?.isConversationalSource) {
    contentLevel = 'conversational';
  } else if (wordCount <= 2 && !/[.?!,]/.test(String(text || ''))) {
    contentLevel = 'word';
  } else if (wordCount <= 14) {
    contentLevel = 'sentence';
  } else {
    contentLevel = 'conversational';
  }

  return {
    detectedLanguage,
    detectedScript,
    contentLevel,
    codeSwitchingDetected,
    isUncertain,
    manipuriTokenHits: manipuriHits,
    englishTokenHits: englishHits,
  };
}

// ============================================================================
// SENSITIVE CONTENT DETECTION (Voice Assistant / Private Audio Protection)
// ============================================================================

export interface SensitiveContentCheck {
  flagged: boolean;
  reasons: string[];
}

export function detectSensitiveVoiceContent(text: string): SensitiveContentCheck {
  const input = String(text || '').trim();
  if (!input) return { flagged: false, reasons: [] };

  const reasons: string[] = [];

  if (/\b(?:password|passcode|pin\s*(?:is|number|:)?\s*\d{4,8}|cvv|secret\s*key)\b/i.test(input)) {
    reasons.push('Possible password, PIN, CVV, or secret credential detected.');
  }
  if (/\b(?:otp|one[\s-]?time[\s-]?password|verification\s*code)\b/i.test(input)) {
    reasons.push('Possible OTP / verification code reference detected.');
  }
  // Email address
  if (/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(input)) {
    reasons.push('Email address detected.');
  }
  // UPI ID handle (excludes normal email domains handled above)
  if (/\b[a-z0-9._-]{3,}@(?:ybl|okaxis|okicici|oksbi|okhdfcbank|paytm|ibl|axl|upi)\b/i.test(input)) {
    reasons.push('UPI payment handle detected.');
  }
  // 13–19 digit payment card pattern (with optional spaces/dashes)
  const digitsOnlyCandidates = input.match(/(?:\d[\s-]?){13,19}/g) || [];
  if (digitsOnlyCandidates.some(m => m.replace(/\D/g, '').length >= 13 && m.replace(/\D/g, '').length <= 19)) {
    reasons.push('Possible payment card or bank account number detected.');
  }
  // Phone number (10+ digits)
  const phoneMatch = input.match(/(?:\+?\d{1,3}[\s-]?)?\b\d{10,12}\b/);
  if (phoneMatch) {
    reasons.push('Possible phone number detected.');
  }
  // Aadhaar / national ID style 12-digit grouped number
  if (/\b\d{4}\s\d{4}\s\d{4}\b/.test(input)) {
    reasons.push('Possible 12-digit government ID number detected.');
  }

  return {
    flagged: reasons.length > 0,
    reasons,
  };
}

// ============================================================================
// STRICT 5-FLAG CONSENT & STT vs STRICTER TTS ELIGIBILITY GATE
// ============================================================================

export interface VoiceConsentFlags {
  serviceProcessing: boolean;
  personalLearning: boolean;
  publicSharing: boolean;
  aiTraining: boolean;
  datasetExport: boolean;
}

export interface EligibilityInput {
  consent: VoiceConsentFlags;
  qualityScore: number;
  clippingDetected: boolean;
  invalidAudio: boolean;
  silenceRatio: number;
  durationSec: number;
  transcriptText: string;
  transcriptVerified: boolean;
  reviewStatus: string; // private_only | pending_review | approved | rejected | excluded_from_training | deletion_requested | deleted
  sensitiveContentFlag: boolean;
  isExactAudioDuplicate?: boolean;
  malwareScanStatus?: string;
}

export interface EligibilityResult {
  sttEligible: boolean;
  ttsEligible: boolean;
  publicDictionaryEligible: boolean;
  exportEligible: boolean;
  blockingReasons: string[];
}

export function evaluateVoiceEligibility(input: EligibilityInput): EligibilityResult {
  const blockingReasons: string[] = [];
  const hasTranscript = String(input.transcriptText || '').trim().length > 0;
  const approved = input.reviewStatus === 'approved';
  const malwareClean = !input.malwareScanStatus || input.malwareScanStatus === 'clean';

  if (input.reviewStatus === 'deleted' || input.reviewStatus === 'deletion_requested') {
    blockingReasons.push('Recording has an active deletion request or is deleted.');
  }
  if (input.reviewStatus === 'excluded_from_training') {
    blockingReasons.push('Recording was excluded from AI training.');
  }
  if (input.sensitiveContentFlag) {
    blockingReasons.push('Flagged for possible sensitive personal/financial content.');
  }
  if (!malwareClean) {
    blockingReasons.push('Malware scan did not pass cleanly.');
  }
  if (input.invalidAudio) {
    blockingReasons.push('Audio file failed technical validity checks.');
  }
  if (!input.consent.aiTraining) {
    blockingReasons.push('Explicit AI training consent is missing.');
  }
  if (!approved) {
    blockingReasons.push(`Human review status is "${input.reviewStatus}" (must be "approved").`);
  }
  if (!hasTranscript) {
    blockingReasons.push('Transcript is missing.');
  }
  if (input.isExactAudioDuplicate) {
    blockingReasons.push('Exact duplicate audio checksum detected.');
  }

  const publicDictionaryEligible =
    approved &&
    input.consent.publicSharing &&
    !input.sensitiveContentFlag &&
    !input.invalidAudio &&
    malwareClean;

  const sttEligible =
    approved &&
    input.consent.aiTraining &&
    !input.sensitiveContentFlag &&
    !input.invalidAudio &&
    malwareClean &&
    hasTranscript &&
    !input.isExactAudioDuplicate &&
    input.qualityScore >= 50 &&
    input.durationSec >= 0.3 &&
    input.durationSec <= 180;

  // TTS requires noticeably stricter acoustic cleanliness, verified transcript, and no clipping
  const ttsReasons: string[] = [];
  if (sttEligible) {
    if (input.qualityScore < 75) ttsReasons.push('TTS requires quality score ≥ 75.');
    if (input.clippingDetected) ttsReasons.push('TTS excludes recordings with amplitude clipping.');
    if (input.silenceRatio > 0.45) ttsReasons.push('TTS excludes recordings with >45% silence.');
    if (!input.transcriptVerified) ttsReasons.push('TTS requires a reviewer-verified transcript.');
    if (input.durationSec < 0.4 || input.durationSec > 30) {
      ttsReasons.push('TTS requires segment duration between 0.4s and 30s.');
    }
  }
  const ttsEligible = sttEligible && ttsReasons.length === 0;
  if (sttEligible && !ttsEligible) {
    blockingReasons.push(...ttsReasons);
  }

  const exportEligible = sttEligible && input.consent.datasetExport;
  if (sttEligible && !input.consent.datasetExport) {
    blockingReasons.push('Dataset export consent is not granted.');
  }

  return {
    sttEligible,
    ttsEligible,
    publicDictionaryEligible,
    exportEligible,
    blockingReasons,
  };
}

// ============================================================================
// SPEAKER-DISJOINT TRAIN / VAL / TEST SPLITTING
// ============================================================================

export function assignSpeakerDisjointSplits<
  T extends { id: string; anonymousSpeakerId: string }
>(
  items: T[],
  trainRatio = 0.7,
  valRatio = 0.15
): {
  assignments: Array<{ item: T; split: 'train' | 'val' | 'test' }>;
  trainSpeakers: string[];
  valSpeakers: string[];
  testSpeakers: string[];
  hasLeakage: boolean;
} {
  const uniqueSpeakers = Array.from(new Set(items.map(i => i.anonymousSpeakerId))).sort();
  const trainSpeakers: string[] = [];
  const valSpeakers: string[] = [];
  const testSpeakers: string[] = [];

  if (uniqueSpeakers.length <= 1) {
    trainSpeakers.push(...uniqueSpeakers);
  } else if (uniqueSpeakers.length === 2) {
    trainSpeakers.push(uniqueSpeakers[0]);
    testSpeakers.push(uniqueSpeakers[1]);
  } else {
    const trainEnd = Math.max(1, Math.round(uniqueSpeakers.length * trainRatio));
    const valEnd = Math.max(trainEnd + 1, Math.round(uniqueSpeakers.length * (trainRatio + valRatio)));
    uniqueSpeakers.forEach((spk, idx) => {
      if (idx < trainEnd) trainSpeakers.push(spk);
      else if (idx < valEnd && idx < uniqueSpeakers.length - 1) valSpeakers.push(spk);
      else testSpeakers.push(spk);
    });
  }

  const trainSet = new Set(trainSpeakers);
  const valSet = new Set(valSpeakers);

  const assignments = items.map(item => ({
    item,
    split: (trainSet.has(item.anonymousSpeakerId)
      ? 'train'
      : valSet.has(item.anonymousSpeakerId)
      ? 'val'
      : 'test') as 'train' | 'val' | 'test',
  }));

  const hasLeakage =
    trainSpeakers.some(s => valSet.has(s) || testSpeakers.includes(s)) ||
    valSpeakers.some(s => testSpeakers.includes(s));

  return { assignments, trainSpeakers, valSpeakers, testSpeakers, hasLeakage };
}

// ============================================================================
// UNIQUE REWARD REFERENCE (Cross-Module Anti-Double-Reward)
// ============================================================================

export function computeUniqueRewardRef(sourceModule: VoiceSourceModule, sha256Checksum: string): {
  rewardReferenceKey: string;
  rewardEligible: boolean;
} {
  const cleanHash = String(sha256Checksum || '').trim().toLowerCase();
  // Deduplicates across all modules using the audio asset's cryptographic checksum
  const keyHash = crypto.createHash('sha256').update(`sayol_voice_reward:${cleanHash}`).digest('hex').slice(0, 24);
  const rewardEligible =
    sourceModule === 'DICTIONARY_VOICE' || sourceModule === 'COMMUNITY_CONTRIBUTION';
  return {
    rewardReferenceKey: `VREW-${keyHash}`,
    rewardEligible,
  };
}

// ============================================================================
// CSV / JSONL / COLAB BUNDLE EXPORTERS (Formula-Injection Safe)
// ============================================================================

export function csvCell(value: unknown): string {
  const raw = String(value ?? '');
  // Mitigate spreadsheet formula injection (=, +, -, @, tab, CR)
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export interface ExportDatasetItem {
  recordCode: string;
  split: 'train' | 'val' | 'test';
  audioObjectKey: string;
  transcript: string;
  meiteiMayek?: string;
  englishTranslation?: string;
  dialect: string;
  speakerAnonymousId: string;
  durationSec: number;
  sourceModule: string;
  detectedLanguage: string;
  detectedScript: string;
}

export function buildJsonlManifest(items: ExportDatasetItem[]): string {
  return items
    .map(item =>
      JSON.stringify({
        record_code: item.recordCode,
        split: item.split,
        audio_path: item.audioObjectKey,
        text: item.transcript,
        meitei_mayek: item.meiteiMayek || '',
        english: item.englishTranslation || '',
        dialect: item.dialect,
        speaker_id: item.speakerAnonymousId,
        duration_sec: Number(item.durationSec.toFixed(3)),
        source_module: item.sourceModule,
        language: item.detectedLanguage,
        script: item.detectedScript,
      })
    )
    .join('\n');
}

export function buildCsvManifest(items: ExportDatasetItem[]): string {
  const header = [
    'record_code',
    'split',
    'audio_path',
    'text',
    'meitei_mayek',
    'english',
    'dialect',
    'speaker_id',
    'duration_sec',
    'source_module',
    'language',
    'script',
  ].join(',');
  const rows = items.map(item =>
    [
      csvCell(item.recordCode),
      csvCell(item.split),
      csvCell(item.audioObjectKey),
      csvCell(item.transcript),
      csvCell(item.meiteiMayek || ''),
      csvCell(item.englishTranslation || ''),
      csvCell(item.dialect),
      csvCell(item.speakerAnonymousId),
      csvCell(item.durationSec.toFixed(3)),
      csvCell(item.sourceModule),
      csvCell(item.detectedLanguage),
      csvCell(item.detectedScript),
    ].join(',')
  );
  return [header, ...rows].join('\n');
}

export function buildColabTrainingBundle(params: {
  versionCode: string;
  taskType: 'stt' | 'tts';
  items: ExportDatasetItem[];
}) {
  const trainCount = params.items.filter(i => i.split === 'train').length;
  const valCount = params.items.filter(i => i.split === 'val').length;
  const testCount = params.items.filter(i => i.split === 'test').length;

  return {
    bundleVersion: '1.0',
    datasetVersionCode: params.versionCode,
    taskType: params.taskType,
    status: 'manifest_ready_awaiting_external_gpu',
    honestNotice:
      'SAYOL AI runs CPU-only ingestion and preparation. No GPU model training has executed. Export these files into Google Colab, Kaggle, or a dedicated GPU worker to train.',
    recommendedPipeline:
      params.taskType === 'stt'
        ? 'Whisper-small / Whisper-medium fine-tuning (16kHz mono FLAC)'
        : 'VITS / FastSpeech2 / XTTS-v2 (strict QA subset, verified transcripts, single/multi-speaker)',
    splits: { trainCount, valCount, testCount, total: params.items.length },
    requiredEnvVars: ['TRAINING_WORKER_URL', 'S3_ENDPOINT', 'S3_BUCKET', 'S3_ACCESS_KEY', 'S3_SECRET_KEY'],
    colabSteps: [
      '1. Download the exported manifest.jsonl and approved FLAC/16kHz audio archive from private storage.',
      '2. Upload manifest.jsonl to your Google Colab or Kaggle notebook workspace.',
      '3. Verify speaker_id sets have zero overlap across train, val, and test splits.',
      '4. Run your STT (Whisper) or TTS (VITS) training script on the GPU runtime.',
      '5. Upload resulting WER/CER/MOS metrics back into Voice Dataset Studio before approving any model.',
    ],
    manifestJsonlPreview: params.items.slice(0, 50).map(item => ({
      record_code: item.recordCode,
      split: item.split,
      audio_path: item.audioObjectKey,
      text: item.transcript,
      dialect: item.dialect,
      speaker_id: item.speakerAnonymousId,
      duration_sec: Number(item.durationSec.toFixed(3)),
    })),
  };
}

/**
 * Generates a simple anonymous speaker identifier from user/session key
 * (never exposes raw email, name, or user ID in dataset exports).
 */
export function deriveAnonymousSpeakerId(seed: string): string {
  const hash = crypto.createHash('sha256').update(`sayol_anon_spk:${seed}`).digest('hex').slice(0, 10).toUpperCase();
  return `VSPK-${hash}`;
}
