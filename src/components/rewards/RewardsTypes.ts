export interface RewardsRule {
  id: string;
  ruleKey: string;
  label: string;
  contributionType: string;
  basePoints: number;
  audioBonusPoints: number;
  qualityBonusPoints: number;
  isActive: boolean;
}

export interface GlobalRewardsConfig {
  pointToInrRate: number;
  minRedemptionPoints: number;
  minWithdrawalInr: number;
  maxDailyRewardPoints: number;
  maxMonthlyRewardPoints: number;
  dailySubmissionLimit: number;
  eligibilityNote: string;
  expiryDays: number | null;
  monthlyBudgetCapInr: number;
}

export interface ContributionAudioMeta {
  id: string;
  speakerCode: string;
  mimeType: string;
  durationSec: number;
  sampleRateHz: number;
  fileSizeBytes: number;
  sha256: string;
  silenceRatio: number;
  noiseFloorDb: number;
  clippingDetected: boolean;
  qualityScore: number;
  malwareScanResult: string;
  flacObjectKey?: string | null;
  opusObjectKey?: string | null;
  originalObjectKey?: string | null;
}

export interface ContributionConsentMeta {
  id: string;
  publicDictionaryDisplay: boolean;
  publicAudioPlayback: boolean;
  aiModelTraining: boolean;
  datasetExportRedistribution: boolean;
  voiceCloningOptIn: boolean;
  deletionRequested: boolean;
  deletionRequestReason?: string | null;
  deletionReviewedStatus: string;
}

export interface ContributionRecord {
  id: string;
  contributionCode: string;
  userId: number;
  contributorName?: string;
  contributorEmail?: string;
  contributionType: string;
  script: string;
  wordEnglish: string;
  wordRomanized: string;
  wordMeitei: string;
  meaning: string;
  sentenceText: string;
  sentenceTranslation: string;
  partOfSpeech: string;
  dialect: string;
  alternativeSpellings: string[];
  sourceReference: string;
  targetEntryCode?: string | null;
  correctionNotes: string;
  status: string;
  autoVerificationJson: {
    passedRequiredFields: boolean;
    scriptValid: boolean;
    translationComplete: boolean;
    duplicateCandidateCode: string | null;
    similarityScore: number;
    warnings: string[];
    checkedAt: string;
    classification?: {
      category: string;
      suggestedPoints: number;
      confidence: number;
    };
    threeTypeIdentification?: {
      wordResult: WordIdentificationResult | null;
      sentenceResult: SentenceIdentificationResult | null;
      audioResult: AudioIdentificationResult | null;
      decision: ContributionDecisionResult;
    };
  };
  detectedContributionType?: string;
  classificationConfidence?: number;
  hasAudio?: boolean;
  hasMeaning?: boolean;
  hasTranslation?: boolean;
  proposedPoints?: number;
  approvedPoints?: number;
  reviewStatus?: string;
  classificationStatus?: string;
  classificationOverrideReason?: string | null;
  duplicateMatchCode?: string | null;
  similarityScore: number;
  assignedPoints: number;
  rewardCredited: boolean;
  publishedEntryCode?: string | null;
  createdAt: string;
  audio?: ContributionAudioMeta | null;
  audioFingerprint?: {
    id: string;
    sha256Checksum: string;
    durationSec: number;
    silenceRatio: number;
    clippingDetected: boolean;
    sampleRate: number;
    acousticBands: number[];
  } | null;
  similarityResults?: {
    id: string;
    comparisonTargetType: string;
    comparisonTargetId: string;
    similarityScore: number;
    matchingFields: Record<string, any>;
    decisionStatus: string;
  }[];
  duplicates?: {
    id: string;
    candidateEntityId: string;
    candidateEntityType: string;
    duplicateType: string;
    similarityScore: number;
    isDismissedByAdmin: boolean;
  }[];
  contributorHistory?: {
    total: number;
    approved: number;
    rejected: number;
    duplicates: number;
  };
  consent?: ContributionConsentMeta | null;
  reviews?: { id: string; action: string; comment: string; pointsAwarded: number; createdAt: string }[];
  flags?: { id: string; flagType: string; severity: string; details: string; status: string }[];
}

export type WordStatusCode =
  | 'NEW_WORD'
  | 'EXISTING_WORD'
  | 'POSSIBLE_DUPLICATE'
  | 'NEW_MEANING'
  | 'DIALECT_VARIATION';

export type SentenceStatusCode =
  | 'NEW_SENTENCE'
  | 'EXISTING_SENTENCE'
  | 'POSSIBLE_DUPLICATE'
  | 'NEW_TRANSLATION'
  | 'DIALECT_VARIATION';

export type AudioStatusCode =
  | 'NEW_AUDIO'
  | 'EXACT_AUDIO_DUPLICATE'
  | 'POSSIBLE_SIMILAR_AUDIO'
  | 'NEW_PRONUNCIATION_RECORDING'
  | 'NEEDS_REVIEW';

export interface WordIdentificationResult {
  status: string;
  statusCode: WordStatusCode;
  similarityScore: number;
  matchedEntry: {
    id: string;
    code: string;
    romanized: string;
    meitei: string;
    english: string;
    meaning: string;
    dialect: string;
    status: string;
    source: string;
  } | null;
  matchedSource: string | null;
  isExact: boolean;
  explanation: string;
  overriddenByAdmin?: boolean;
}

export interface SentenceIdentificationResult {
  status: string;
  statusCode: SentenceStatusCode;
  similarityScore: number;
  matchedSentence: {
    id: string;
    code: string;
    text: string;
    meitei?: string;
    translation: string;
    dialect: string;
    status: string;
    source: string;
  } | null;
  matchedSource: string | null;
  isExact: boolean;
  explanation: string;
  overriddenByAdmin?: boolean;
}

export interface AudioIdentificationResult {
  status: string;
  statusCode: AudioStatusCode;
  similarityScore: number;
  isExactChecksum: boolean;
  qualityScore: number;
  matchedRecord: {
    contributionCode?: string;
    speakerCode?: string;
    dialect?: string;
    durationSec?: number;
    sha256?: string;
  } | null;
  explanation: string;
  overriddenByAdmin?: boolean;
}

export interface ContributionDecisionResult {
  decisionStatus: string;
  detectedCategory: string;
  combinedStatus: string;
  proposedRewardPoints: number;
  isDuplicate: boolean;
  requiresReview: boolean;
  matchingEntitySummary: {
    id: string;
    code: string;
    title: string;
    subtitle: string;
    dialect?: string;
    source?: string;
  } | null;
  explanation: string;
  reasons: string[];
  overriddenByAdmin?: boolean;
}

export interface IdentificationResponse {
  wordResult: WordIdentificationResult;
  sentenceResult: SentenceIdentificationResult;
  audioResult: AudioIdentificationResult | null;
  audioSha256Prefix?: string | null;
  decision: ContributionDecisionResult;
  pointToInrRate: number;
  rewardRates: {
    newWordPoints?: number;
    wordAudioBonusPoints?: number;
    wordAudioOnlyPoints?: number;
    newSentencePoints?: number;
    sentenceAudioBonusPoints?: number;
    sentenceAudioOnlyPoints?: number;
    dialectVariationPoints?: number;
  };
}

export interface CorpusWordItem {
  kind: 'word';
  id: string;
  code: string;
  romanized: string;
  meitei: string;
  english: string;
  meaning: string;
  partOfSpeech: string;
  dialect: string;
  audioCount: number;
}

export interface CorpusSentenceItem {
  kind: 'sentence';
  id: string;
  code: string;
  text: string;
  meitei: string;
  translation: string;
  dialect: string;
  audioCount: number;
}

export interface PointsWallet {
  id: string;
  totalEarnedPoints: number;
  pendingPoints: number;
  approvedPoints: number;
  redeemedPoints: number;
  reversedPoints: number;
}

export interface CashWallet {
  id: string;
  availableBalanceInr: number;
  lockedWithdrawalInr: number;
  totalPaidInr: number;
  upiIdMasked: string | null;
  accountHolderName: string | null;
  payoutVerified: boolean;
  hasUpi: boolean;
}

export interface WithdrawalRecord {
  id: string;
  requestCode: string;
  userId?: number;
  userName?: string;
  userEmail?: string;
  amountInr: number;
  pointsRedeemed: number;
  upiIdSnapshotMasked: string;
  status: string;
  complianceVerified: boolean;
  paymentReference?: string | null;
  adminNote: string;
  reviewedAt?: string | null;
  paidAt?: string | null;
  createdAt: string;
}

export interface PayoutRecord {
  id: string;
  withdrawalRequestId: string;
  userId: number;
  userName?: string;
  amountInr: number;
  payoutChannel: string;
  paymentReference: string;
  status: string;
  receiptNote: string;
  executedAt: string;
}

export interface PointsTxRecord {
  id: string;
  txType: string;
  pointsDelta: number;
  balanceAfterApproved: number;
  reason: string;
  createdAt: string;
}

export interface CashTxRecord {
  id: string;
  txType: string;
  amountInr: number;
  pointsConverted: number;
  balanceAfterInr: number;
  referenceCode?: string | null;
  note: string;
  createdAt: string;
}

export interface RewardBudgetMeta {
  id: string;
  budgetCode: string;
  fiscalMonth: string;
  totalAllocatedInr: number;
  availableBudgetInr: number;
  approvedUnpaidInr: number;
  totalPaidInr: number;
  monthlySpentInr: number;
  notes: string;
  updatedAt: string;
}

export function formatInr(amount: number): string {
  return `₹${Number(amount || 0).toFixed(2)}`;
}

export function formatContributionLabel(type: string): string {
  const map: Record<string, string> = {
    word_romanized: 'Romanized Word',
    word_meitei: 'Meitei Mayek Word',
    english_meaning: 'English Meaning',
    sentence: 'Manipuri Sentence',
    sentence_translation: 'Sentence Translation',
    word_audio: 'Word Audio',
    sentence_audio: 'Sentence Audio',
    dialect_variation: 'Dialect Variation',
    dictionary_correction: 'Dictionary Correction',
    pronunciation_example: 'Pronunciation Example',
  };
  return map[type] || type.replace(/_/g, ' ');
}

export const CONTRIBUTION_CONSENT_DEFAULT = {
  publicDictionaryDisplay: true,
  publicAudioPlayback: true,
  aiModelTraining: false,
  datasetExportRedistribution: false,
  voiceCloningOptIn: false,
};
