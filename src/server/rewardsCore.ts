/**
 * SAYOL AI – Pure Business Logic for Community Contributions, Automated Verification,
 * Configurable Points Engine, Dual Wallets, UPI Payout State Machine & Fraud Signals.
 */

export type ContributionKind =
  | 'word_romanized'
  | 'word_meitei'
  | 'english_meaning'
  | 'sentence'
  | 'sentence_translation'
  | 'word_audio'
  | 'sentence_audio'
  | 'dialect_variation'
  | 'dictionary_correction'
  | 'pronunciation_example';

export type PayoutStatus =
  | 'pending'
  | 'under_review'
  | 'approved'
  | 'processing'
  | 'paid'
  | 'rejected'
  | 'failed';

export interface PointsRuleConfig {
  ruleKey: string;
  label: string;
  contributionType: string;
  basePoints: number;
  audioBonusPoints: number;
  qualityBonusPoints: number;
  isActive: boolean;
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

export const DEFAULT_POINTS_RULES: Omit<PointsRuleConfig, 'isActive'>[] = [
  {
    ruleKey: 'word_romanized',
    label: 'New Word with Meaning',
    contributionType: 'word_romanized',
    basePoints: 10,
    audioBonusPoints: 10,
    qualityBonusPoints: 0,
    pointToInrRate: 0.1,
    minRedemptionPoints: 1000,
    minWithdrawalInr: 100,
    maxDailyRewardPoints: 500,
    maxMonthlyRewardPoints: 5000,
    dailySubmissionLimit: 30,
    eligibilityNote: 'Verified registered contributors with clean review standing.',
    expiryDays: null,
    monthlyBudgetCapInr: 25000,
  },
  {
    ruleKey: 'word_meitei',
    label: 'New Meitei Mayek Word with Meaning',
    contributionType: 'word_meitei',
    basePoints: 10,
    audioBonusPoints: 10,
    qualityBonusPoints: 0,
    pointToInrRate: 0.1,
    minRedemptionPoints: 1000,
    minWithdrawalInr: 100,
    maxDailyRewardPoints: 500,
    maxMonthlyRewardPoints: 5000,
    dailySubmissionLimit: 30,
    eligibilityNote: 'Verified registered contributors with clean review standing.',
    expiryDays: null,
    monthlyBudgetCapInr: 25000,
  },
  {
    ruleKey: 'english_meaning',
    label: 'Approved English Meaning & Translation',
    contributionType: 'english_meaning',
    basePoints: 10,
    audioBonusPoints: 10,
    qualityBonusPoints: 0,
    pointToInrRate: 0.1,
    minRedemptionPoints: 1000,
    minWithdrawalInr: 100,
    maxDailyRewardPoints: 500,
    maxMonthlyRewardPoints: 5000,
    dailySubmissionLimit: 30,
    eligibilityNote: 'Verified registered contributors with clean review standing.',
    expiryDays: null,
    monthlyBudgetCapInr: 25000,
  },
  {
    ruleKey: 'sentence',
    label: 'New Sentence with Meaning',
    contributionType: 'sentence',
    basePoints: 15,
    audioBonusPoints: 15,
    qualityBonusPoints: 0,
    pointToInrRate: 0.1,
    minRedemptionPoints: 1000,
    minWithdrawalInr: 100,
    maxDailyRewardPoints: 500,
    maxMonthlyRewardPoints: 5000,
    dailySubmissionLimit: 30,
    eligibilityNote: 'Verified registered contributors with clean review standing.',
    expiryDays: null,
    monthlyBudgetCapInr: 25000,
  },
  {
    ruleKey: 'sentence_translation',
    label: 'Approved Sentence English Translation',
    contributionType: 'sentence_translation',
    basePoints: 15,
    audioBonusPoints: 15,
    qualityBonusPoints: 0,
    pointToInrRate: 0.1,
    minRedemptionPoints: 1000,
    minWithdrawalInr: 100,
    maxDailyRewardPoints: 500,
    maxMonthlyRewardPoints: 5000,
    dailySubmissionLimit: 30,
    eligibilityNote: 'Verified registered contributors with clean review standing.',
    expiryDays: null,
    monthlyBudgetCapInr: 25000,
  },
  {
    ruleKey: 'word_audio',
    label: 'Word Pronunciation Audio',
    contributionType: 'word_audio',
    basePoints: 10,
    audioBonusPoints: 0,
    qualityBonusPoints: 0,
    pointToInrRate: 0.1,
    minRedemptionPoints: 1000,
    minWithdrawalInr: 100,
    maxDailyRewardPoints: 500,
    maxMonthlyRewardPoints: 5000,
    dailySubmissionLimit: 30,
    eligibilityNote: 'Verified registered contributors with clean review standing.',
    expiryDays: null,
    monthlyBudgetCapInr: 25000,
  },
  {
    ruleKey: 'sentence_audio',
    label: 'Sentence Pronunciation Audio',
    contributionType: 'sentence_audio',
    basePoints: 15,
    audioBonusPoints: 0,
    qualityBonusPoints: 0,
    pointToInrRate: 0.1,
    minRedemptionPoints: 1000,
    minWithdrawalInr: 100,
    maxDailyRewardPoints: 500,
    maxMonthlyRewardPoints: 5000,
    dailySubmissionLimit: 30,
    eligibilityNote: 'Verified registered contributors with clean review standing.',
    expiryDays: null,
    monthlyBudgetCapInr: 25000,
  },
  {
    ruleKey: 'dialect_variation',
    label: 'Verified Dialect Variation',
    contributionType: 'dialect_variation',
    basePoints: 10,
    audioBonusPoints: 5,
    qualityBonusPoints: 0,
    pointToInrRate: 0.1,
    minRedemptionPoints: 1000,
    minWithdrawalInr: 100,
    maxDailyRewardPoints: 500,
    maxMonthlyRewardPoints: 5000,
    dailySubmissionLimit: 30,
    eligibilityNote: 'Verified registered contributors with clean review standing.',
    expiryDays: null,
    monthlyBudgetCapInr: 25000,
  },
  {
    ruleKey: 'dictionary_correction',
    label: 'Approved Correction',
    contributionType: 'dictionary_correction',
    basePoints: 5,
    audioBonusPoints: 0,
    qualityBonusPoints: 0,
    pointToInrRate: 0.1,
    minRedemptionPoints: 1000,
    minWithdrawalInr: 100,
    maxDailyRewardPoints: 500,
    maxMonthlyRewardPoints: 5000,
    dailySubmissionLimit: 30,
    eligibilityNote: 'Verified registered contributors with clean review standing.',
    expiryDays: null,
    monthlyBudgetCapInr: 25000,
  },
  {
    ruleKey: 'pronunciation_example',
    label: 'Additional Pronunciation Example',
    contributionType: 'pronunciation_example',
    basePoints: 12,
    audioBonusPoints: 5,
    qualityBonusPoints: 0,
    pointToInrRate: 0.1,
    minRedemptionPoints: 1000,
    minWithdrawalInr: 100,
    maxDailyRewardPoints: 500,
    maxMonthlyRewardPoints: 5000,
    dailySubmissionLimit: 30,
    eligibilityNote: 'Verified registered contributors with clean review standing.',
    expiryDays: null,
    monthlyBudgetCapInr: 25000,
  },
];

const MEITEI_MAYEK_REGEX = /[\uABC0-\uABFF\uAAE0-\uAAFF]/;
const LATIN_WORD_REGEX = /[A-Za-z]/;

export function normalizeTextToken(input: string): string {
  return String(input || '')
    .trim()
    .toLowerCase()
    .replace(/[.,!?;:'"()[\]{}]/g, '')
    .replace(/\s+/g, ' ');
}

export function trigramSimilarity(a: string, b: string): number {
  const s1 = normalizeTextToken(a);
  const s2 = normalizeTextToken(b);
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1;
  if (s1.length < 2 || s2.length < 2) return s1 === s2 ? 1 : 0;

  const grams = (str: string) => {
    const out = new Set<string>();
    for (let i = 0; i <= str.length - 2; i += 1) {
      out.add(str.slice(i, i + 2));
    }
    return out;
  };
  const g1 = grams(s1);
  const g2 = grams(s2);
  let overlap = 0;
  for (const g of g1) {
    if (g2.has(g)) overlap += 1;
  }
  return Number(((2 * overlap) / (g1.size + g2.size)).toFixed(3));
}

export interface AutoVerificationInput {
  contributionType: ContributionKind;
  wordEnglish?: string;
  wordRomanized?: string;
  wordMeitei?: string;
  meaning?: string;
  sentenceText?: string;
  sentenceTranslation?: string;
  dialect?: string;
  targetEntryCode?: string | null;
  correctionNotes?: string;
  existingEntries: { code: string; romanized: string; meitei: string; english: string; dialect?: string }[];
  existingSentences: { code: string; text: string }[];
}

export interface AutoVerificationResult {
  passedRequiredFields: boolean;
  scriptValid: boolean;
  translationComplete: boolean;
  duplicateCandidateCode: string | null;
  similarityScore: number;
  warnings: string[];
  checkedAt: string;
}

/**
 * Assists human reviewers with non-punitive duplicate, script, and completeness checks.
 * Preserves valid dialect variants and unfamiliar regional Manipuri words.
 */
export function runAutomatedContributionVerification(
  input: AutoVerificationInput
): AutoVerificationResult {
  const warnings: string[] = [];
  const wordRom = String(input.wordRomanized || '').trim();
  const wordMei = String(input.wordMeitei || '').trim();
  const wordEng = String(input.wordEnglish || '').trim();
  const meaning = String(input.meaning || '').trim();
  const sent = String(input.sentenceText || '').trim();
  const sentTrans = String(input.sentenceTranslation || '').trim();
  const dialect = String(input.dialect || 'Imphal Central Standard').trim();

  let passedRequiredFields = true;
  let scriptValid = true;
  let translationComplete = true;

  if (
    input.contributionType === 'word_romanized' ||
    input.contributionType === 'word_meitei' ||
    input.contributionType === 'english_meaning' ||
    input.contributionType === 'dialect_variation' ||
    input.contributionType === 'word_audio'
  ) {
    if (!wordRom && !wordMei) {
      passedRequiredFields = false;
      warnings.push('Provide either Romanized Manipuri or Meitei Mayek word text.');
    }
    if (!meaning && !wordEng) {
      translationComplete = false;
      warnings.push('English meaning or gloss is missing.');
    }
    if (input.contributionType === 'word_meitei' && !MEITEI_MAYEK_REGEX.test(wordMei)) {
      scriptValid = false;
      warnings.push('Meitei Mayek contribution should contain Meitei Mayek Unicode characters (ꯃꯩꯇꯩ).');
    }
    if (input.contributionType === 'word_romanized' && wordRom && !LATIN_WORD_REGEX.test(wordRom)) {
      scriptValid = false;
      warnings.push('Romanized field should contain Latin characters.');
    }
  } else if (
    input.contributionType === 'sentence' ||
    input.contributionType === 'sentence_translation' ||
    input.contributionType === 'sentence_audio'
  ) {
    if (!sent || sent.split(/\s+/).length < 2) {
      passedRequiredFields = false;
      warnings.push('Sentence submissions should include at least two words.');
    }
    if (!sentTrans) {
      translationComplete = false;
      warnings.push('English sentence translation is missing.');
    }
  } else if (input.contributionType === 'dictionary_correction') {
    if (!input.targetEntryCode || !String(input.correctionNotes || '').trim()) {
      passedRequiredFields = false;
      warnings.push('Specify the target dictionary entry code and correction explanation.');
    }
  } else if (input.contributionType === 'pronunciation_example') {
    if (!wordRom && !sent) {
      passedRequiredFields = false;
      warnings.push('Provide a word or sentence for the pronunciation example.');
    }
  }

  let duplicateCandidateCode: string | null = null;
  let maxSim = 0;

  const isSentenceType =
    input.contributionType === 'sentence' ||
    input.contributionType === 'sentence_translation' ||
    input.contributionType === 'sentence_audio';

  if (isSentenceType && sent) {
    const normSent = normalizeTextToken(sent);
    for (const ex of input.existingSentences) {
      const sim = trigramSimilarity(normSent, ex.text);
      if (sim > maxSim) {
        maxSim = sim;
        if (sim >= 0.85) {
          duplicateCandidateCode = ex.code;
        }
      }
    }
    if (duplicateCandidateCode) {
      warnings.push(`Potential duplicate or near-duplicate sentence (${duplicateCandidateCode}, ${(maxSim * 100).toFixed(0)}% match). Reviewer will verify.`);
    }
  } else if ((wordRom || wordMei) && input.contributionType !== 'dictionary_correction') {
    const normRom = normalizeTextToken(wordRom);
    for (const ex of input.existingEntries) {
      const sameDialect = !ex.dialect || normalizeTextToken(ex.dialect) === normalizeTextToken(dialect);
      const romSim = normRom && ex.romanized ? trigramSimilarity(normRom, ex.romanized) : 0;
      const meiExact = wordMei && ex.meitei && normalizeTextToken(wordMei) === normalizeTextToken(ex.meitei) ? 1 : 0;
      const sim = Math.max(romSim, meiExact);
      if (sim > maxSim) {
        maxSim = sim;
        // Preserve dialect variations: only flag exact candidate if same dialect and not explicitly dialect_variation
        if (
          sim >= 0.92 &&
          input.contributionType !== 'dialect_variation' &&
          input.contributionType !== 'pronunciation_example' &&
          sameDialect
        ) {
          duplicateCandidateCode = ex.code;
        }
      }
    }
    if (duplicateCandidateCode) {
      warnings.push(`Matches existing dictionary entry ${duplicateCandidateCode}. Please verify whether this is a dialect variation or duplicate.`);
    }
  }

  return {
    passedRequiredFields,
    scriptValid,
    translationComplete,
    duplicateCandidateCode,
    similarityScore: maxSim,
    warnings,
    checkedAt: new Date().toISOString(),
  };
}

export function computeRewardPoints(params: {
  rule: Pick<PointsRuleConfig, 'basePoints' | 'audioBonusPoints' | 'qualityBonusPoints' | 'isActive'>;
  hasApprovedAudio: boolean;
  audioQualityScore?: number | null;
  adminOverridePoints?: number | null;
}): number {
  if (typeof params.adminOverridePoints === 'number' && Number.isFinite(params.adminOverridePoints)) {
    return Math.max(0, Math.min(500, Math.round(params.adminOverridePoints)));
  }
  if (!params.rule.isActive) return 0;

  let total = params.rule.basePoints;
  if (params.hasApprovedAudio && params.rule.audioBonusPoints > 0) {
    total += params.rule.audioBonusPoints;
  }
  if (
    params.hasApprovedAudio &&
    typeof params.audioQualityScore === 'number' &&
    params.audioQualityScore >= 90 &&
    params.rule.qualityBonusPoints > 0
  ) {
    total += params.rule.qualityBonusPoints;
  }
  return Math.max(0, Math.round(total));
}

export function validateConversionRequest(params: {
  pointsToConvert: number;
  approvedPointsAvailable: number;
  minRedemptionPoints: number;
  pointToInrRate: number;
}): { ok: boolean; reason?: string; cashAmountInr: number } {
  const pts = Math.floor(params.pointsToConvert);
  if (!Number.isFinite(pts) || pts <= 0) {
    return { ok: false, reason: 'Enter a positive whole number of approved points to convert.', cashAmountInr: 0 };
  }
  if (pts < params.minRedemptionPoints) {
    return {
      ok: false,
      reason: `Minimum redemption is ${params.minRedemptionPoints} approved points.`,
      cashAmountInr: 0,
    };
  }
  if (pts > params.approvedPointsAvailable) {
    return {
      ok: false,
      reason: `Insufficient approved points (${params.approvedPointsAvailable} available). Pending points cannot be redeemed.`,
      cashAmountInr: 0,
    };
  }
  const cashAmountInr = Number((pts * params.pointToInrRate).toFixed(2));
  return { ok: true, cashAmountInr };
}

export function validateWithdrawalRequest(params: {
  amountInr: number;
  availableBalanceInr: number;
  minWithdrawalInr: number;
  availableBudgetInr: number;
  hasValidUpi: boolean;
}): { ok: boolean; reason?: string } {
  const amount = Number(params.amountInr);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, reason: 'Enter a valid withdrawal amount in ₹.' };
  }
  if (!params.hasValidUpi) {
    return { ok: false, reason: 'Save a valid UPI ID before requesting a withdrawal.' };
  }
  if (amount < params.minWithdrawalInr) {
    return { ok: false, reason: `Minimum withdrawal is ₹${params.minWithdrawalInr.toFixed(2)}.` };
  }
  if (amount > params.availableBalanceInr + 0.0001) {
    return { ok: false, reason: `Insufficient redeemable cash balance (₹${params.availableBalanceInr.toFixed(2)} available).` };
  }
  if (amount > params.availableBudgetInr + 0.0001) {
    return {
      ok: false,
      reason: `Withdrawal exceeds available monthly reward pool budget (₹${params.availableBudgetInr.toFixed(2)} remaining).`,
    };
  }
  return { ok: true };
}

export function validateUpiId(upi: string): boolean {
  const trimmed = String(upi || '').trim();
  return /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9]{2,32}$/.test(trimmed);
}

export function maskUpiId(upi: string): string {
  const trimmed = String(upi || '').trim();
  const at = trimmed.indexOf('@');
  if (at <= 0) return '***';
  const local = trimmed.slice(0, at);
  const handle = trimmed.slice(at + 1);
  const visiblePrefix = local.slice(0, Math.min(2, local.length));
  return `${visiblePrefix}${'*'.repeat(Math.max(3, local.length - visiblePrefix.length))}@${handle}`;
}

export function validatePayoutTransition(params: {
  currentStatus: PayoutStatus;
  nextStatus: PayoutStatus;
  complianceVerified: boolean;
  paymentReference?: string | null;
}): { ok: boolean; reason?: string } {
  const allowedTransitions: Record<PayoutStatus, PayoutStatus[]> = {
    pending: ['under_review', 'approved', 'rejected'],
    under_review: ['approved', 'rejected'],
    approved: ['processing', 'paid', 'rejected', 'failed'],
    processing: ['paid', 'failed', 'rejected'],
    paid: [],
    rejected: [],
    failed: ['processing', 'rejected'],
  };

  if (!allowedTransitions[params.currentStatus]?.includes(params.nextStatus)) {
    return {
      ok: false,
      reason: `Cannot transition payout from "${params.currentStatus}" to "${params.nextStatus}".`,
    };
  }

  if (params.nextStatus === 'approved' || params.nextStatus === 'processing' || params.nextStatus === 'paid') {
    if (!params.complianceVerified) {
      return {
        ok: false,
        reason: 'Account ownership & compliance verification must be confirmed before approving or paying.',
      };
    }
  }

  if (params.nextStatus === 'paid') {
    const ref = String(params.paymentReference || '').trim();
    if (ref.length < 6) {
      return {
        ok: false,
        reason: 'A verified UPI payment/UTR reference (at least 6 characters) is required before marking Paid.',
      };
    }
  }

  return { ok: true };
}

export function detectSubmissionFraudSignals(params: {
  submissionsToday: number;
  dailySubmissionLimit: number;
  duplicateAudioShaMatch: boolean;
  duplicateContentCode: string | null;
  similarityScore: number;
}): { flagType: string; severity: 'low' | 'medium' | 'high'; details: string }[] {
  const flags: { flagType: string; severity: 'low' | 'medium' | 'high'; details: string }[] = [];

  if (params.duplicateAudioShaMatch) {
    flags.push({
      flagType: 'duplicate_audio_checksum',
      severity: 'high',
      details: 'Identical audio SHA-256 checksum detected on an earlier contribution.',
    });
  }
  if (params.submissionsToday >= params.dailySubmissionLimit) {
    flags.push({
      flagType: 'daily_limit',
      severity: 'medium',
      details: `Contributor reached daily submission threshold (${params.submissionsToday}/${params.dailySubmissionLimit}).`,
    });
  }
  if (params.duplicateContentCode && params.similarityScore >= 0.95) {
    flags.push({
      flagType: 'high_similarity',
      severity: 'low',
      details: `High textual overlap (${Math.round(params.similarityScore * 100)}%) with ${params.duplicateContentCode}. Flagged for human review without auto-penalty.`,
    });
  }

  return flags;
}

export type DetectedContributionType =
  | 'WORD_ONLY'
  | 'WORD_WITH_AUDIO'
  | 'SENTENCE_ONLY'
  | 'SENTENCE_WITH_AUDIO'
  | 'WORD_WITH_AUDIO_AND_TRANSLATION'
  | 'SENTENCE_WITH_AUDIO_AND_TRANSLATION'
  | 'DIALECT_VARIATION'
  | 'CORRECTION'
  | 'INCOMPLETE_SUBMISSION';

export interface ClassificationInput {
  wordEnglish?: string;
  wordRomanized?: string;
  wordMeitei?: string;
  meaning?: string;
  sentenceText?: string;
  sentenceTranslation?: string;
  correctionNotes?: string;
  targetEntryCode?: string | null;
  hasAudio: boolean;
}

export function classifyContributionType(input: ClassificationInput): {
  detectedType: DetectedContributionType;
  confidence: number;
  hasAudio: boolean;
  hasMeaning: boolean;
  hasTranslation: boolean;
  suggestedPoints: number;
} {
  const wordText = String(input.wordRomanized || input.wordMeitei || input.wordEnglish || '').trim();
  const sentText = String(input.sentenceText || '').trim();
  const meaningText = String(input.meaning || input.wordEnglish || '').trim();
  const transText = String(input.sentenceTranslation || '').trim();
  const correctionText = String(input.correctionNotes || input.targetEntryCode || '').trim();
  const hasAudio = Boolean(input.hasAudio);

  if (correctionText && input.targetEntryCode) {
    return { detectedType: 'CORRECTION', confidence: 0.98, hasAudio, hasMeaning: Boolean(meaningText), hasTranslation: Boolean(transText), suggestedPoints: 5 };
  }

  if (!wordText && !sentText && !correctionText) {
    return { detectedType: 'INCOMPLETE_SUBMISSION', confidence: 1.0, hasAudio, hasMeaning: false, hasTranslation: false, suggestedPoints: 0 };
  }

  const isSentence = sentText.length > 0 || (wordText.includes(' ') && wordText.split(/\s+/).length >= 3);
  const hasMeaning = Boolean(meaningText && meaningText.toLowerCase() !== wordText.toLowerCase());
  const hasTranslation = Boolean(transText || (hasMeaning && isSentence));

  if (isSentence || sentText) {
    if (hasAudio && (hasTranslation || transText)) {
      return { detectedType: 'SENTENCE_WITH_AUDIO_AND_TRANSLATION', confidence: 0.96, hasAudio: true, hasMeaning, hasTranslation: true, suggestedPoints: 30 };
    }
    if (hasAudio) {
      return { detectedType: 'SENTENCE_WITH_AUDIO', confidence: 0.93, hasAudio: true, hasMeaning, hasTranslation, suggestedPoints: 30 };
    }
    return { detectedType: 'SENTENCE_ONLY', confidence: 0.91, hasAudio: false, hasMeaning, hasTranslation, suggestedPoints: 15 };
  } else {
    if (hasAudio && hasMeaning) {
      return { detectedType: 'WORD_WITH_AUDIO_AND_TRANSLATION', confidence: 0.97, hasAudio: true, hasMeaning: true, hasTranslation: true, suggestedPoints: 20 };
    }
    if (hasAudio) {
      return { detectedType: 'WORD_WITH_AUDIO', confidence: 0.94, hasAudio: true, hasMeaning, hasTranslation, suggestedPoints: 20 };
    }
    return { detectedType: 'WORD_ONLY', confidence: 0.92, hasAudio: false, hasMeaning, hasTranslation, suggestedPoints: 10 };
  }
}

