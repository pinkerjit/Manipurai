import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_POINTS_RULES,
  computeRewardPoints,
  detectSubmissionFraudSignals,
  maskUpiId,
  runAutomatedContributionVerification,
  validateConversionRequest,
  validatePayoutTransition,
  validateUpiId,
  validateWithdrawalRequest,
} from './rewardsCore';

test('runAutomatedContributionVerification preserves dialect variants and flags exact same-dialect duplicates', () => {
  const existingEntries = [
    { code: 'dict_001', romanized: 'Khurumjari', meitei: 'ꯈꯨꯔꯨꯝꯖꯔꯤ', english: 'Hello', dialect: 'Imphal Central Standard' },
  ];

  const dupCheck = runAutomatedContributionVerification({
    contributionType: 'word_romanized',
    wordRomanized: 'khurumjari',
    wordMeitei: 'ꯈꯨꯔꯨꯝꯖꯔꯤ',
    meaning: 'Formal greeting',
    dialect: 'Imphal Central Standard',
    existingEntries,
    existingSentences: [],
  });
  assert.equal(dupCheck.duplicateCandidateCode, 'dict_001');
  assert.equal(dupCheck.passedRequiredFields, true);

  const dialectCheck = runAutomatedContributionVerification({
    contributionType: 'dialect_variation',
    wordRomanized: 'khurumjaree',
    meaning: 'Greetings (Kakching variant)',
    dialect: 'Kakching',
    existingEntries,
    existingSentences: [],
  });
  assert.equal(dialectCheck.duplicateCandidateCode, null);
  assert.equal(dialectCheck.passedRequiredFields, true);
});

test('computeRewardPoints uses server rules + audio bonus + quality bonus and respects inactive rules', () => {
  const wordRule = DEFAULT_POINTS_RULES.find(r => r.ruleKey === 'word_romanized')!;
  assert.equal(
    computeRewardPoints({
      rule: { ...wordRule, isActive: true },
      hasApprovedAudio: true,
      audioQualityScore: 94,
    }),
    20
  );
  assert.equal(
    computeRewardPoints({
      rule: { ...wordRule, isActive: false },
      hasApprovedAudio: false,
    }),
    0
  );
});

test('validateConversionRequest & validateWithdrawalRequest enforce pending isolation and budget caps', () => {
  const convFail = validateConversionRequest({
    pointsToConvert: 150,
    approvedPointsAvailable: 100,
    minRedemptionPoints: 100,
    pointToInrRate: 0.1,
  });
  assert.equal(convFail.ok, false);

  const convOk = validateConversionRequest({
    pointsToConvert: 200,
    approvedPointsAvailable: 250,
    minRedemptionPoints: 100,
    pointToInrRate: 0.1,
  });
  assert.equal(convOk.ok, true);
  assert.equal(convOk.cashAmountInr, 20);

  const budgetFail = validateWithdrawalRequest({
    amountInr: 500,
    availableBalanceInr: 600,
    minWithdrawalInr: 10,
    availableBudgetInr: 250,
    hasValidUpi: true,
  });
  assert.equal(budgetFail.ok, false);
});

test('UPI masking and payout state machine prevent claiming paid without compliance & UTR reference', () => {
  assert.equal(validateUpiId('mousham.dev@okicici'), true);
  assert.equal(validateUpiId('invalid-upi'), false);
  assert.equal(maskUpiId('mousham@okicici'), 'mo*****@okicici');

  const noRef = validatePayoutTransition({
    currentStatus: 'processing',
    nextStatus: 'paid',
    complianceVerified: true,
    paymentReference: '',
  });
  assert.equal(noRef.ok, false);

  const noCompliance = validatePayoutTransition({
    currentStatus: 'pending',
    nextStatus: 'approved',
    complianceVerified: false,
  });
  assert.equal(noCompliance.ok, false);

  const validPaid = validatePayoutTransition({
    currentStatus: 'processing',
    nextStatus: 'paid',
    complianceVerified: true,
    paymentReference: 'UTR432198765432',
  });
  assert.equal(validPaid.ok, true);
});

test('detectSubmissionFraudSignals flags duplicate checksums and daily limits without blocking similarity alone', () => {
  const flags = detectSubmissionFraudSignals({
    submissionsToday: 30,
    dailySubmissionLimit: 30,
    duplicateAudioShaMatch: true,
    duplicateContentCode: 'dict_001',
    similarityScore: 0.96,
  });
  assert.equal(flags.length, 3);
  assert.equal(flags.some(f => f.flagType === 'duplicate_audio_checksum' && f.severity === 'high'), true);
});
