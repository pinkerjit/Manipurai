export type StudioSectionId =
  | 'overview'
  | 'tts'
  | 'stt'
  | 'collect'
  | 'datasets'
  | 'storage'
  | 'training'
  | 'evaluation'
  | 'deployments'
  | 'api'
  | 'contributions'
  | 'voice_engine'
  | 'admin';

export interface TtsAdapterView {
  id: string;
  name: string;
  providerType: string;
  status: 'ready' | 'setup_required';
  supportedScripts: string[];
  supportedStyles: string[];
  supportsVoiceCloning: boolean;
  setupHint: string;
}

export interface SttAdapterView {
  id: string;
  name: string;
  providerType: string;
  status: 'ready' | 'setup_required';
  supportsWordTimestamps: boolean;
  supportsConfidence: boolean;
  setupHint: string;
}

export interface AudioStorageVariantView {
  variantType: 'original' | 'flac_16k' | 'opus_playback' | string;
  storageProvider: string;
  codec: string;
  sampleRateHz: number;
  bitrateKbps: number | null;
  channels: number;
  fileSizeBytes: number;
}

export interface AudioPipelineJobView {
  id: number;
  currentStage: string;
  stageStatusJson: Record<string, { status: string; detail?: string; at?: string }>;
  malwareScanResult: string;
  ffmpegCommandSummary: string | null;
  originalArchived: boolean;
  silenceRatio: number;
  noiseFloorDb: number;
  normalizedRmsDb: number | null;
  clippingDetected: boolean;
  alignmentSummary: string | null;
  errorMessage: string | null;
}

export interface AudioContributionRow {
  id: number;
  contributionCode: string;
  contributionType: string;
  transcriptText: string;
  normalizedText: string | null;
  romanizedEquivalent: string | null;
  meiteiEquivalent: string | null;
  script: string;
  recordingLanguage: string;
  dialect: string | null;
  environment: string;
  mimeType: string;
  fileSizeBytes: number;
  durationSeconds: number;
  sampleRateHz: number;
  datasetTag: string | null;
  status: string;
  recordingDate: string;
  version: number;
  createdAt: string;
  speakerCode: string;
  ageRange: string | null;
  publicDictionaryDisplay: boolean | null;
  publicAudioPlayback: boolean | null;
  aiModelTraining: boolean | null;
  datasetExportRedistribution: boolean | null;
  voiceCloningExplicit: boolean | null;
  licenseCode: string | null;
  qaOverallScore: number | null;
  qaIsDuplicate: boolean | null;
  qaSilenceRatio: number | null;
  qaClipping: boolean | null;
  qaNoiseFloorDb: number | null;
  qaDurationValid: boolean | null;
  qaMalwareStatus: string | null;
  qaNotes: string | null;
  storageVariants?: AudioStorageVariantView[];
  pipelineJob?: AudioPipelineJobView | null;
}
