/**
 * SAYOL AI – Manipuri Language Intelligence Platform
 * Core Type Definitions & Interfaces
 */

export type ScriptType = 'english' | 'romanized' | 'meitei_mayek';

export type UserRole = 'admin' | 'reviewer' | 'contributor' | 'guest';

export type SubmissionType = 'word' | 'sentence' | 'phrase' | 'translation' | 'audio';

export type SubmissionStatus = 
  | 'draft' 
  | 'pending' 
  | 'processing' 
  | 'under_review' 
  | 'changes_requested' 
  | 'approved' 
  | 'rejected' 
  | 'published';

export type PartOfSpeech = 
  | 'noun' 
  | 'verb' 
  | 'adjective' 
  | 'adverb' 
  | 'pronoun' 
  | 'preposition' 
  | 'conjunction' 
  | 'interjection' 
  | 'idiom' 
  | 'particle';

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  avatarUrl?: string;
  dialect?: string;
  bio?: string;
  contributionsCount: number;
  approvedCount: number;
  points: number;
  badges: string[];
  createdAt: string;
}

export interface ReviewNote {
  id: string;
  reviewerId: string;
  reviewerName: string;
  action: 'comment' | 'approve' | 'reject' | 'changes_requested';
  comment: string;
  createdAt: string;
}

export interface QualityReport {
  duplicateScore: number; // 0 to 1
  isDuplicatePotential: boolean;
  duplicateMatchId?: string;
  audioQualityScore?: number; // 0 to 100
  noiseLevelDb?: number;
  silenceRatio?: number;
  clippingDetected?: boolean;
  durationSeconds?: number;
  warnings: string[];
}

export interface Submission {
  id: string;
  type: SubmissionType;
  status: SubmissionStatus;
  title: string;
  contributor: {
    id: string;
    name: string;
    email: string;
    role: UserRole;
  };
  payload: {
    english?: string;
    romanized?: string;
    meiteiMayek?: string;
    meaning?: string;
    definition?: string;
    literalMeaning?: string;
    contextualUsage?: string;
    partOfSpeech?: PartOfSpeech;
    category?: string;
    dialect?: string;
    pronunciation?: string;
    exampleUsage?: string;
    audioUrl?: string;
    audioDuration?: number;
    audioFormat?: string;
    noiseLevelDb?: number;
    silenceRatio?: number;
    clippingDetected?: boolean;
    speakerMetadata?: any;
    sourceLanguage?: string;
    targetLanguage?: string;
    contextNote?: string;
    licenseAgreement: boolean;
  };
  qualityReport: QualityReport;
  reviewNotes: ReviewNote[];
  reviewerId?: string;
  createdAt: string;
  updatedAt: string;
  publishedEntryId?: string;
}

export interface DictionaryEntry {
  id: string;
  wordEnglish: string;
  wordRomanized: string;
  wordMeitei: string;
  ipa: string;
  meaning: string;
  definition: string;
  partOfSpeech: PartOfSpeech;
  category: string;
  dialect: string;
  alternativeSpellings: string[];
  synonyms: string[];
  antonyms: string[];
  examples: {
    english: string;
    romanized: string;
    meiteiMayek: string;
  }[];
  audioUrl?: string;
  frequencyScore: number;
  status: 'published' | 'draft' | 'archived';
  verifiedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface SentenceEntry {
  id: string;
  english: string;
  romanized: string;
  meiteiMayek: string;
  category: string;
  dialect: string;
  audioUrl?: string;
  audioDuration?: number;
  speakerId?: string;
  status: 'published' | 'pending' | 'review';
  createdAt: string;
}

export interface PhraseEntry {
  id: string;
  english: string;
  romanized: string;
  meiteiMayek: string;
  literalMeaning: string;
  contextualUsage: string;
  category: string;
  dialect: string;
  audioUrl?: string;
  status: 'published' | 'pending';
  createdAt: string;
}

export interface TranslationRecord {
  id: string;
  sourceText: string;
  sourceScript: ScriptType;
  targetScript: ScriptType;
  translatedText: string;
  modelType: 'dictionary_fallback' | 'baseline_ai' | 'sayol_v1_fine_tuned';
  confidence: number;
  userCorrection?: string;
  timestamp: string;
}

export interface AudioRecordingItem {
  id: string;
  title: string;
  scriptType: ScriptType;
  transcript: string;
  audioUrl: string;
  durationSeconds: number;
  sampleRate: number;
  channels: number;
  format: 'wav' | 'webm' | 'mp3' | 'flac';
  dialect: string;
  speakerId: string;
  speakerName: string;
  consentGranted: boolean;
  licenseType: 'CC-BY-4.0' | 'CC0' | 'OpenManipuri-Research';
  status: 'pending' | 'approved' | 'rejected' | 'in_dataset';
  qualityScore: number;
  noiseDb: number;
  silenceRatio: number;
  clippingDetected: boolean;
  createdAt: string;
}

export interface DatasetVersion {
  id: string;
  name: string;
  version: string;
  taskType: 'TTS' | 'STT' | 'MT_TRANSLATION' | 'ASR_BENCHMARK';
  totalSamples: number;
  totalAudioHours: number;
  split: {
    train: number;
    val: number;
    test: number;
  };
  format: 'JSON' | 'CSV' | 'HuggingFace' | 'Tar_Audio';
  license: string;
  isLocked: boolean;
  description: string;
  createdAt: string;
}

export interface ModelRegistryItem {
  id: string;
  name: string;
  type: 'TTS' | 'STT' | 'Translation' | 'Transliteration';
  architecture: string;
  version: string;
  status: 'production' | 'evaluating' | 'deprecated';
  metrics: {
    wer?: number;
    bleu?: number;
    mos?: number;
    loss?: number;
    latencyMs?: number;
  };
  checkpointPath: string;
  deployedAt?: string;
}

export interface TrainingJob {
  id: string;
  name: string;
  taskType: 'TTS' | 'STT' | 'Translation';
  datasetId: string;
  datasetName: string;
  modelTarget: string;
  epochs: number;
  currentEpoch: number;
  learningRate: number;
  batchSize: number;
  currentLoss: number;
  targetMetricName: string;
  currentMetricValue: number;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'paused';
  logs: string[];
  lossHistory: number[];
  startedAt: string;
  completedAt?: string;
}

export interface AuditLog {
  id: string;
  timestamp: string;
  userId: string;
  userName: string;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
  ip: string;
}

export interface DialectInfo {
  id: string;
  code: string;
  name: string;
  nativeName: string;
  region: string;
  speakersEstimate: string;
  description: string;
  samplePhrase: {
    meitei: string;
    romanized: string;
    english: string;
  };
}
