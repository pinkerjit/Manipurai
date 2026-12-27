/**
 * SAYOL AI – Community Contributions, Points Engine, Dual Wallets,
 * Manual Admin-Verified UPI Payouts, Budget & Fraud Governance Router.
 */

import express, { type Request, type Response } from 'express';
import crypto from 'crypto';
import fsp from 'fs/promises';
import os from 'os';
import path from 'path';
import { and, desc, eq, gte, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  cashRewardTransactions,
  cashRewardWallets,
  contributionAudio,
  contributionPointsRules,
  contributionReviews,
  contributions,
  contributorConsent,
  dictionaryEntries,
  dictionaryVariants,
  fraudFlags,
  payoutRecords,
  pronunciationRecords,
  pointsTransactions,
  rewardAuditLogs,
  rewardBudget,
  sentences,
  audioFingerprints,
  contributionDuplicates,
  contributionSimilarityResults,
  userPointsWallets,
  userRoles,
  users,
  withdrawalRequests,
} from '../db/schema.ts';
import {
  identifyWordContribution,
  identifySentenceContribution,
  computeAudioFingerprint,
  identifyAudioContribution,
  makeContributionDecision,
  type ExistingWordCandidate,
  type ExistingSentenceCandidate,
  type AudioFingerprint,
  type ContributionRewardRates,
} from './contributionIdentificationEngine.ts';
import { initIdentificationTables } from './initIdentificationTables.ts';
import { getOrCreateDbUser, getUserPrimaryRole } from '../db/studioQueries.ts';
import { optionalAuth, type AuthRequest, type StudioRole } from '../middleware/auth.ts';
import {
  DEFAULT_POINTS_RULES,
  type ContributionKind,
  type PayoutStatus,
  classifyContributionType,
  computeRewardPoints,
  detectSubmissionFraudSignals,
  maskUpiId,
  runAutomatedContributionVerification,
  validateConversionRequest,
  validatePayoutTransition,
  validateUpiId,
  validateWithdrawalRequest,
} from './rewardsCore.ts';
import {
  analyzeAudioSignals,
  createShortLivedPlaybackUrl,
  isS3Configured,
  probeAudioFile,
  runFfmpegVariants,
  scanMalwareBuffer,
  storePrivateObject,
} from './audioPipelineService.ts';
import { validateAudioUpload, validateMagicBytes } from './voiceAdapters.ts';
import { generateIPA, meiteiMayekToRoman, romanToMeiteiMayek } from '../utils/linguistics.ts';

const ROLE_WEIGHT: Record<StudioRole, number> = {
  contributor: 1,
  reviewer: 2,
  dataset_manager: 3,
  ml_engineer: 4,
  administrator: 5,
  super_administrator: 6,
};

// Sliding-window in-memory rate limiter for contribution & payout actions
const rateBuckets = new Map<string, number[]>();
function checkRateLimit(bucketKey: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const hits = (rateBuckets.get(bucketKey) || []).filter(ts => now - ts < windowMs);
  if (hits.length >= maxRequests) {
    rateBuckets.set(bucketKey, hits);
    return false;
  }
  hits.push(now);
  rateBuckets.set(bucketKey, hits);
  return true;
}

function getFiscalMonth(): string {
  return new Date().toISOString().slice(0, 7); // YYYY-MM
}

function sanitizeOptionalExt(mimeType: string, filename = ''): string {
  const m = (mimeType || '').split(';')[0].trim().toLowerCase();
  if (m.includes('wav')) return '.wav';
  if (m.includes('flac')) return '.flac';
  if (m.includes('mpeg') || m.includes('mp3')) return '.mp3';
  if (m.includes('ogg')) return '.ogg';
  if (m.includes('webm')) return '.webm';
  if (m.includes('mp4') || m.includes('m4a')) return '.m4a';
  const ext = path.extname(filename).toLowerCase();
  return ['.wav', '.mp3', '.flac', '.ogg', '.webm', '.m4a'].includes(ext) ? ext : '.wav';
}

export function createRewardsRouter(): express.Router {
  const router = express.Router();
  router.use(optionalAuth);

  let _seededPromise: Promise<void> | null = null;
  async function ensureRewardsSeeded() {
    if (_seededPromise) return _seededPromise;
    _seededPromise = (async () => {
      try {
        for (const r of DEFAULT_POINTS_RULES) {
          await db
            .insert(contributionPointsRules)
            .values({
              ...r,
              isActive: true,
            })
            .onConflictDoNothing();
        }

        const fiscalMonth = getFiscalMonth();
        const existingBudget = await db.select().from(rewardBudget).limit(1);
        if (existingBudget.length === 0) {
          await db
            .insert(rewardBudget)
            .values({
              budgetCode: `BUDGET-${fiscalMonth}`,
              fiscalMonth,
              totalAllocatedInr: 25000,
              availableBudgetInr: 25000,
              approvedUnpaidInr: 0,
              totalPaidInr: 0,
              monthlySpentInr: 0,
              notes: 'Initial Manipuri community language & voice contribution reward pool',
            })
            .onConflictDoNothing();
        }

        await initIdentificationTables();
      } catch (err) {
        console.error('[Rewards:Seed]', err);
      }
    })();
    return _seededPromise;
  }

  async function ensureUserWallets(userId: number) {
    const [existingPts] = await db
      .select()
      .from(userPointsWallets)
      .where(eq(userPointsWallets.userId, userId))
      .limit(1);
    const ptsWallet =
      existingPts ||
      (
        await db
          .insert(userPointsWallets)
          .values({ userId })
          .onConflictDoNothing()
          .returning()
      )[0] ||
      (await db.select().from(userPointsWallets).where(eq(userPointsWallets.userId, userId)).limit(1))[0];

    const [existingCash] = await db
      .select()
      .from(cashRewardWallets)
      .where(eq(cashRewardWallets.userId, userId))
      .limit(1);
    const cashWallet =
      existingCash ||
      (
        await db
          .insert(cashRewardWallets)
          .values({ userId })
          .onConflictDoNothing()
          .returning()
      )[0] ||
      (await db.select().from(cashRewardWallets).where(eq(cashRewardWallets.userId, userId)).limit(1))[0];

    return { ptsWallet, cashWallet };
  }

  async function resolveActor(req: AuthRequest) {
    if (req.user?.uid) {
      const dbUser = await getOrCreateDbUser(
        req.user.uid,
        req.user.email || `${req.user.uid}@sayol.local`,
        req.user.name
      );
      const role = await getUserPrimaryRole(dbUser.id);
      return { dbUser, role, authenticated: true };
    }
    return { dbUser: null, role: 'contributor' as StudioRole, authenticated: false };
  }

  async function requireAuthActor(req: AuthRequest, res: Response, minRole: StudioRole = 'contributor') {
    await ensureRewardsSeeded();
    const actor = await resolveActor(req);
    if (!actor.authenticated || !actor.dbUser) {
      res.status(401).json({ error: 'Authentication required. Please sign in with Google to continue.' });
      return null;
    }
    if (ROLE_WEIGHT[actor.role] < ROLE_WEIGHT[minRole]) {
      res.status(403).json({ error: `Forbidden: requires role "${minRole}" or higher.` });
      return null;
    }
    return actor;
  }

  async function getActiveBudgetAndGlobalSettings() {
    await ensureRewardsSeeded();
    const rules = await db.select().from(contributionPointsRules).orderBy(contributionPointsRules.ruleKey);
    const firstRule = rules[0];
    const [budget] = await db.select().from(rewardBudget).orderBy(desc(rewardBudget.updatedAt)).limit(1);
    return {
      rules,
      globalConfig: {
        pointToInrRate: firstRule?.pointToInrRate ?? 0.1,
        minRedemptionPoints: firstRule?.minRedemptionPoints ?? 100,
        minWithdrawalInr: firstRule?.minWithdrawalInr ?? 10,
        maxDailyRewardPoints: firstRule?.maxDailyRewardPoints ?? 300,
        maxMonthlyRewardPoints: firstRule?.maxMonthlyRewardPoints ?? 3000,
        dailySubmissionLimit: firstRule?.dailySubmissionLimit ?? 30,
        eligibilityNote: firstRule?.eligibilityNote ?? 'Verified registered contributors with clean review standing.',
        expiryDays: firstRule?.expiryDays ?? null,
        monthlyBudgetCapInr: firstRule?.monthlyBudgetCapInr ?? 25000,
      },
      budget,
    };
  }

  // ========================================================================
  // 1. PUBLIC PROGRAM CONFIG & SAFE OVERVIEW
  // ========================================================================
  router.get('/rewards/config', async (req: AuthRequest, res: Response) => {
    try {
      const { rules, globalConfig, budget } = await getActiveBudgetAndGlobalSettings();
      const actor = await resolveActor(req);
      const recentApproved = await db
        .select({
          id: contributions.id,
          contributionCode: contributions.contributionCode,
          contributionType: contributions.contributionType,
          wordRomanized: contributions.wordRomanized,
          wordMeitei: contributions.wordMeitei,
          wordEnglish: contributions.wordEnglish,
          meaning: contributions.meaning,
          sentenceText: contributions.sentenceText,
          dialect: contributions.dialect,
          assignedPoints: contributions.assignedPoints,
          createdAt: contributions.createdAt,
        })
        .from(contributions)
        .where(eq(contributions.status, 'approved'))
        .orderBy(desc(contributions.createdAt))
        .limit(8);

      res.json({
        authenticated: actor.authenticated,
        role: actor.role,
        rules,
        globalConfig,
        budgetSummary: {
          availableBudgetInr: budget?.availableBudgetInr ?? 0,
          payoutsOpen: (budget?.availableBudgetInr ?? 0) >= globalConfig.minWithdrawalInr,
          payoutChannel: 'manual_admin_upi',
          automatedGatewayConfigured: false,
        },
        storageProvider: isS3Configured() ? 's3' : 'local_private',
        recentApproved,
      });
    } catch (err) {
      console.error('[Rewards:config]', err);
      res.status(500).json({ error: 'Failed to load rewards configuration.' });
    }
  });

  // ========================================================================
  // 2. CONTRIBUTOR DASHBOARD, WALLETS, SUBMISSIONS & PAYOUT HISTORY
  // ========================================================================
  router.get('/rewards/dashboard', async (req: AuthRequest, res: Response) => {
    try {
      const actor = await requireAuthActor(req, res, 'contributor');
      if (!actor) return;

      const userId = actor.dbUser.id;
      const { ptsWallet, cashWallet } = await ensureUserWallets(userId);
      const { rules, globalConfig, budget } = await getActiveBudgetAndGlobalSettings();

      const myContributions = await db
        .select()
        .from(contributions)
        .where(eq(contributions.userId, userId))
        .orderBy(desc(contributions.createdAt))
        .limit(100);

      const audioRows = await db.select().from(contributionAudio);
      const consentRows = await db.select().from(contributorConsent).where(eq(contributorConsent.userId, userId));
      const reviewRows = await db.select().from(contributionReviews).orderBy(desc(contributionReviews.createdAt));

      const enrichedContributions = myContributions.map(c => ({
        ...c,
        audio: audioRows.find(a => a.contributionId === c.id) || null,
        consent: consentRows.find(cs => cs.contributionId === c.id) || null,
        reviews: reviewRows.filter(r => r.contributionId === c.id),
      }));

      const ptsLedger = await db
        .select()
        .from(pointsTransactions)
        .where(eq(pointsTransactions.userId, userId))
        .orderBy(desc(pointsTransactions.createdAt))
        .limit(50);

      const cashLedger = await db
        .select()
        .from(cashRewardTransactions)
        .where(eq(cashRewardTransactions.userId, userId))
        .orderBy(desc(cashRewardTransactions.createdAt))
        .limit(50);

      const withdrawals = await db
        .select({
          id: withdrawalRequests.id,
          requestCode: withdrawalRequests.requestCode,
          amountInr: withdrawalRequests.amountInr,
          pointsRedeemed: withdrawalRequests.pointsRedeemed,
          upiIdSnapshotMasked: withdrawalRequests.upiIdSnapshotMasked,
          status: withdrawalRequests.status,
          complianceVerified: withdrawalRequests.complianceVerified,
          paymentReference: withdrawalRequests.paymentReference,
          adminNote: withdrawalRequests.adminNote,
          reviewedAt: withdrawalRequests.reviewedAt,
          paidAt: withdrawalRequests.paidAt,
          createdAt: withdrawalRequests.createdAt,
        })
        .from(withdrawalRequests)
        .where(eq(withdrawalRequests.userId, userId))
        .orderBy(desc(withdrawalRequests.createdAt));

      const payouts = await db
        .select()
        .from(payoutRecords)
        .where(eq(payoutRecords.userId, userId))
        .orderBy(desc(payoutRecords.executedAt));

      res.json({
        user: {
          id: actor.dbUser.id,
          displayName: actor.dbUser.displayName,
          email: actor.dbUser.email,
          role: actor.role,
        },
        rules,
        globalConfig,
        budgetAvailableInr: budget?.availableBudgetInr ?? 0,
        pointsWallet: ptsWallet,
        cashWallet: {
          id: cashWallet.id,
          availableBalanceInr: cashWallet.availableBalanceInr,
          lockedWithdrawalInr: cashWallet.lockedWithdrawalInr,
          totalPaidInr: cashWallet.totalPaidInr,
          upiIdMasked: cashWallet.upiIdMasked,
          accountHolderName: cashWallet.accountHolderName,
          payoutVerified: cashWallet.payoutVerified,
          hasUpi: Boolean(cashWallet.upiIdMasked),
        },
        contributions: enrichedContributions,
        pointsTransactions: ptsLedger,
        cashTransactions: cashLedger,
        withdrawals,
        payouts,
      });
    } catch (err) {
      console.error('[Rewards:dashboard]', err);
      res.status(500).json({ error: 'Failed to load contributor rewards dashboard.' });
    }
  });

  function extractRewardRates(rulesList: typeof contributionPointsRules.$inferSelect[]): ContributionRewardRates {
    const find = (key: string) => rulesList.find(r => r.ruleKey === key && r.isActive);
    const wordRule = find('word_romanized') || find('word_meitei');
    const wordAudioRule = find('word_audio');
    const sentRule = find('sentence');
    const sentAudioRule = find('sentence_audio');
    const dialectRule = find('dialect_variation');
    return {
      newWordPoints: wordRule?.basePoints ?? 10,
      wordAudioBonusPoints: wordRule?.audioBonusPoints ?? 10,
      wordAudioOnlyPoints: wordAudioRule?.basePoints ?? 10,
      newSentencePoints: sentRule?.basePoints ?? 15,
      sentenceAudioBonusPoints: sentRule?.audioBonusPoints ?? 15,
      sentenceAudioOnlyPoints: sentAudioRule?.basePoints ?? 15,
      dialectVariationPoints: dialectRule?.basePoints ?? 10,
    };
  }

  async function loadIdentificationCandidates() {
    const dictRows = await db
      .select({
        id: dictionaryEntries.id,
        code: dictionaryEntries.entryCode,
        romanized: dictionaryEntries.wordRomanized,
        meitei: dictionaryEntries.wordMeitei,
        english: dictionaryEntries.wordEnglish,
        meaning: dictionaryEntries.meaning,
        dialect: dictionaryEntries.dialect,
        status: dictionaryEntries.status,
      })
      .from(dictionaryEntries)
      .limit(500);

    const contribRows = await db
      .select({
        id: contributions.id,
        code: contributions.contributionCode,
        romanized: contributions.wordRomanized,
        meitei: contributions.wordMeitei,
        english: contributions.wordEnglish,
        meaning: contributions.meaning,
        sentenceText: contributions.sentenceText,
        sentenceTranslation: contributions.sentenceTranslation,
        dialect: contributions.dialect,
        status: contributions.status,
      })
      .from(contributions)
      .orderBy(desc(contributions.createdAt))
      .limit(500);

    const pendingContribs = contribRows.filter(c => c.status === 'pending' || c.status === 'under_review');
    const archivedContribs = contribRows.filter(c => c.status === 'rejected' || c.status === 'duplicate');

    const existingWordCandidates: ExistingWordCandidate[] = [
      ...dictRows.map(d => ({
        id: String(d.id),
        code: d.code,
        romanized: d.romanized,
        meitei: d.meitei,
        english: d.english,
        meaning: d.meaning,
        dialect: d.dialect,
        status: d.status,
        source: 'approved_dictionary' as const,
      })),
      ...pendingContribs
        .filter(p => !p.sentenceText && (p.romanized || p.meitei))
        .map(p => ({
          id: String(p.id),
          code: p.code,
          romanized: p.romanized,
          meitei: p.meitei,
          english: p.english,
          meaning: p.meaning,
          dialect: p.dialect,
          status: p.status,
          source: 'pending_contribution' as const,
        })),
      ...archivedContribs
        .filter(a => !a.sentenceText && (a.romanized || a.meitei))
        .map(a => ({
          id: String(a.id),
          code: a.code,
          romanized: a.romanized,
          meitei: a.meitei,
          english: a.english,
          meaning: a.meaning,
          dialect: a.dialect,
          status: a.status,
          source: 'archived_record' as const,
        })),
    ];

    const sentenceRows = await db
      .select({
        id: sentences.id,
        code: sentences.sentenceCode,
        text: sentences.sentenceText,
        meitei: sentences.sentenceMeitei,
        translation: sentences.englishTranslation,
        dialect: sentences.dialect,
        status: sentences.status,
      })
      .from(sentences)
      .limit(500);

    const existingSentenceCandidates: ExistingSentenceCandidate[] = [
      ...sentenceRows.map(s => ({
        id: String(s.id),
        code: s.code,
        text: s.text,
        meitei: s.meitei || '',
        translation: s.translation,
        dialect: s.dialect,
        status: s.status,
        source: 'corpus_sentences' as const,
      })),
      ...pendingContribs
        .filter(p => p.sentenceText && p.sentenceText.trim().length > 3)
        .map(p => ({
          id: String(p.id),
          code: p.code,
          text: p.sentenceText,
          meitei: p.meitei || '',
          translation: p.sentenceTranslation,
          dialect: p.dialect,
          status: p.status,
          source: 'pending_contribution' as const,
        })),
    ];

    const [fpRows, audioMetaRows] = await Promise.all([
      db.select().from(audioFingerprints).orderBy(desc(audioFingerprints.createdAt)).limit(500),
      db
        .select({
          id: contributionAudio.id,
          contributionId: contributionAudio.contributionId,
          speakerCode: contributionAudio.speakerCode,
          fileSizeBytes: contributionAudio.fileSizeBytes,
          noiseFloorDb: contributionAudio.noiseFloorDb,
          clippingDetected: contributionAudio.clippingDetected,
        })
        .from(contributionAudio)
        .limit(500),
    ]);

    const contribById = new Map(contribRows.map(c => [c.id, c]));
    const audioById = new Map(audioMetaRows.map(a => [a.id, a]));
    const audioByContribId = new Map(audioMetaRows.map(a => [a.contributionId, a]));

    const existingAudioRecords: AudioFingerprint[] = fpRows.map(f => {
      const parentContrib = f.contributionId ? contribById.get(f.contributionId) : undefined;
      const parentAudio =
        (f.contributionAudioId ? audioById.get(f.contributionAudioId) : undefined) ||
        (f.contributionId ? audioByContribId.get(f.contributionId) : undefined);
      const assocText = parentContrib
        ? parentContrib.sentenceText || parentContrib.romanized || parentContrib.meitei || ''
        : '';
      return {
        sha256: f.sha256Checksum,
        acousticHash: '',
        durationSec: f.durationSec,
        sampleRateHz: f.sampleRate,
        fileSizeBytes: parentAudio?.fileSizeBytes ?? 0,
        rmsEnergy: -24,
        silenceRatio: f.silenceRatio,
        noiseFloorDb: parentAudio?.noiseFloorDb ?? -40,
        clippingDetected: Boolean(f.clippingDetected || parentAudio?.clippingDetected),
        zeroCrossingRate: 0.05,
        spectralBands: (f.acousticBands as number[]) || [],
        associatedText: assocText,
        normalizedText: assocText.trim().toLowerCase(),
        speakerCode: parentAudio?.speakerCode || '',
        contributionCode: parentContrib?.code || undefined,
        dialect: parentContrib?.dialect || 'Imphal Central Standard',
      };
    });

    return { existingWordCandidates, existingSentenceCandidates, existingAudioRecords };
  }

  // ========================================================================
  // 2.5 LIVE CONTRIBUTION IDENTIFICATION (THREE-TYPE ENGINE)
  // ========================================================================
  router.post('/rewards/contributions/identify', async (req: AuthRequest, res: Response) => {
    try {
      const { rules, globalConfig } = await getActiveBudgetAndGlobalSettings();
      const rewardRates = extractRewardRates(rules);
      const body = req.body || {};
      let wordRomanized = String(body.wordRomanized || '').trim();
      let wordMeitei = String(body.wordMeitei || '').trim();
      const wordEnglish = String(body.wordEnglish || '').trim();
      const meaning = String(body.meaning || '').trim();
      let sentenceText = String(body.sentenceText || '').trim();
      let sentenceMeitei = String(body.sentenceMeitei || '').trim();
      const sentenceTranslation = String(body.sentenceTranslation || '').trim();
      const dialect = String(body.dialect || 'Imphal Central Standard').trim();

      if (wordRomanized && !wordMeitei) {
        wordMeitei = romanToMeiteiMayek(wordRomanized);
      } else if (wordMeitei && !wordRomanized) {
        wordRomanized = meiteiMayekToRoman(wordMeitei);
      }
      if (sentenceText && !sentenceMeitei) {
        sentenceMeitei = romanToMeiteiMayek(sentenceText);
      } else if (sentenceMeitei && !sentenceText) {
        sentenceText = meiteiMayekToRoman(sentenceMeitei);
      }

      const { existingWordCandidates, existingSentenceCandidates, existingAudioRecords } =
        await loadIdentificationCandidates();

      // 1. Audio identification (if audio data provided)
      let audioResult = null;
      let audioSha256Prefix: string | null = null;
      const hasAudio = Boolean(body.audioBase64 || body.audioSha256 || body.hasAudio);

      if (hasAudio) {
        let rawFp: AudioFingerprint | null = null;
        if (body.audioBase64) {
          try {
            const rawBuf = Buffer.from(String(body.audioBase64).replace(/^data:[^;]+;base64,/, ''), 'base64');
            rawFp = computeAudioFingerprint({
              buffer: rawBuf,
              durationSec: Number(body.audioDurationSec || 1.5),
              silenceRatio: body.audioSilenceRatio !== undefined ? Number(body.audioSilenceRatio) : undefined,
              noiseFloorDb: body.audioNoiseFloorDb !== undefined ? Number(body.audioNoiseFloorDb) : undefined,
              clippingDetected: Boolean(body.audioClippingDetected),
              associatedText: sentenceText || wordRomanized || sentenceMeitei || wordMeitei,
              dialect,
            });
          } catch (e) {
            console.error('[Identify:AudioFpErr]', e);
          }
        } else if (body.audioSha256) {
          rawFp = {
            sha256: String(body.audioSha256),
            acousticHash: '',
            durationSec: Number(body.audioDurationSec || 1.5),
            sampleRateHz: 44100,
            fileSizeBytes: 1000,
            rmsEnergy: -24,
            silenceRatio: Number(body.audioSilenceRatio ?? 0.1),
            noiseFloorDb: Number(body.audioNoiseFloorDb ?? -35),
            clippingDetected: Boolean(body.audioClippingDetected),
            zeroCrossingRate: 0.05,
            spectralBands: Array(16).fill(0.1),
            associatedText: sentenceText || wordRomanized || sentenceMeitei || wordMeitei,
            normalizedText: (sentenceText || wordRomanized || sentenceMeitei || wordMeitei).toLowerCase(),
            speakerCode: '',
            dialect,
          };
        }

        if (rawFp) {
          audioSha256Prefix = rawFp.sha256.slice(0, 12);
          audioResult = identifyAudioContribution({
            fingerprint: rawFp,
            associatedText: sentenceText || wordRomanized || sentenceMeitei || wordMeitei,
            dialect,
            existingAudioRecords,
          });
        }
      }

      // 2. Word identification
      const wordResult = identifyWordContribution({
        wordRomanized,
        wordMeitei,
        wordEnglish,
        meaning,
        dialect,
        existingEntries: existingWordCandidates.filter(c => c.source === 'approved_dictionary'),
        pendingContributions: existingWordCandidates.filter(c => c.source === 'pending_contribution'),
        archivedContributions: existingWordCandidates.filter(c => c.source === 'archived_record'),
      });

      // 3. Sentence identification
      const sentenceResult = identifySentenceContribution({
        sentenceText,
        sentenceMeitei,
        sentenceTranslation,
        dialect,
        existingSentences: existingSentenceCandidates.filter(c => c.source === 'corpus_sentences'),
        pendingSentences: existingSentenceCandidates.filter(c => c.source === 'pending_contribution'),
      });

      // 4. Combined decision using live configurable DB reward rules
      const decision = makeContributionDecision({
        wordRomanized,
        wordMeitei,
        wordEnglish,
        meaning,
        sentenceText,
        sentenceMeitei,
        sentenceTranslation,
        dialect,
        hasAudio,
        wordResult,
        sentenceResult,
        audioResult,
        rewardRates,
      });

      res.json({
        wordResult,
        sentenceResult,
        audioResult,
        audioSha256Prefix,
        decision,
        pointToInrRate: globalConfig.pointToInrRate,
        rewardRates,
      });
    } catch (err) {
      console.error('[Rewards:identify]', err);
      res.status(500).json({ error: 'Identification failed.' });
    }
  });

  // ========================================================================
  // 2.6 SEARCH EXISTING DICTIONARY WORDS & SENTENCES (WITH AUDIO COUNTS)
  // ========================================================================
  router.get('/rewards/corpus/search', async (req: AuthRequest, res: Response) => {
    try {
      const { rules, globalConfig } = await getActiveBudgetAndGlobalSettings();
      const rewardRates = extractRewardRates(rules);
      const q = String(req.query.q || '').trim().toLowerCase();
      const typeFilter = String(req.query.type || 'all').toLowerCase();

      const [dictRows, sentRows, pronRows] = await Promise.all([
        db
          .select({
            id: dictionaryEntries.id,
            code: dictionaryEntries.entryCode,
            romanized: dictionaryEntries.wordRomanized,
            meitei: dictionaryEntries.wordMeitei,
            english: dictionaryEntries.wordEnglish,
            meaning: dictionaryEntries.meaning,
            partOfSpeech: dictionaryEntries.partOfSpeech,
            dialect: dictionaryEntries.dialect,
            status: dictionaryEntries.status,
          })
          .from(dictionaryEntries)
          .orderBy(desc(dictionaryEntries.updatedAt))
          .limit(200),
        db
          .select({
            id: sentences.id,
            code: sentences.sentenceCode,
            text: sentences.sentenceText,
            meitei: sentences.sentenceMeitei,
            translation: sentences.englishTranslation,
            dialect: sentences.dialect,
            status: sentences.status,
          })
          .from(sentences)
          .orderBy(desc(sentences.updatedAt))
          .limit(200),
        db
          .select({
            entryId: pronunciationRecords.entryId,
          })
          .from(pronunciationRecords)
          .limit(1000),
      ]);

      const pronCountMap = new Map<number, number>();
      for (const p of pronRows) {
        if (p.entryId) {
          pronCountMap.set(p.entryId, (pronCountMap.get(p.entryId) || 0) + 1);
        }
      }

      const words = (typeFilter === 'sentences' ? [] : dictRows)
        .filter(w => {
          if (!q) return true;
          return (
            (w.romanized || '').toLowerCase().includes(q) ||
            (w.meitei || '').toLowerCase().includes(q) ||
            (w.english || '').toLowerCase().includes(q) ||
            (w.meaning || '').toLowerCase().includes(q) ||
            (w.code || '').toLowerCase().includes(q)
          );
        })
        .slice(0, 30)
        .map(w => ({
          kind: 'word' as const,
          id: String(w.id),
          code: w.code,
          romanized: w.romanized,
          meitei: w.meitei,
          english: w.english,
          meaning: w.meaning,
          partOfSpeech: w.partOfSpeech,
          dialect: w.dialect,
          audioCount: pronCountMap.get(w.id) || 0,
        }));

      const matchedSentences = (typeFilter === 'words' ? [] : sentRows)
        .filter(s => {
          if (!q) return true;
          return (
            (s.text || '').toLowerCase().includes(q) ||
            (s.meitei || '').toLowerCase().includes(q) ||
            (s.translation || '').toLowerCase().includes(q) ||
            (s.code || '').toLowerCase().includes(q)
          );
        })
        .slice(0, 30)
        .map(s => ({
          kind: 'sentence' as const,
          id: String(s.id),
          code: s.code,
          text: s.text,
          meitei: s.meitei || '',
          translation: s.translation,
          dialect: s.dialect,
          audioCount: 0,
        }));

      res.json({
        words,
        sentences: matchedSentences,
        rewardRates,
        pointToInrRate: globalConfig.pointToInrRate,
      });
    } catch (err) {
      console.error('[Rewards:corpus-search]', err);
      res.status(500).json({ error: 'Failed to search dictionary and sentence corpus.' });
    }
  });

  // ========================================================================
  // 3. SUBMIT CONTRIBUTION (ALL 10 TYPES + OPTIONAL PRIVATE AUDIO PIPELINE)
  // ========================================================================
  router.post('/rewards/contributions', async (req: AuthRequest, res: Response) => {
    try {
      const actor = await requireAuthActor(req, res, 'contributor');
      if (!actor) return;

      const userId = actor.dbUser.id;
      if (!checkRateLimit(`contrib:${userId}`, 25, 15 * 60 * 1000)) {
        return res.status(429).json({ error: 'Rate limit reached. Please wait a few minutes before submitting again.' });
      }

      const { rules, globalConfig } = await getActiveBudgetAndGlobalSettings();
      const body = req.body || {};
      const contributionType = String(body.contributionType || 'word_romanized') as ContributionKind;
      const validTypes: ContributionKind[] = [
        'word_romanized',
        'word_meitei',
        'english_meaning',
        'sentence',
        'sentence_translation',
        'word_audio',
        'sentence_audio',
        'dialect_variation',
        'dictionary_correction',
        'pronunciation_example',
      ];
      if (!validTypes.includes(contributionType)) {
        return res.status(400).json({ error: 'Unsupported contribution type.' });
      }

      let wordRomanized = String(body.wordRomanized || '').trim();
      let wordMeitei = String(body.wordMeitei || '').trim();
      const wordEnglish = String(body.wordEnglish || '').trim();
      const meaning = String(body.meaning || '').trim();
      let sentenceText = String(body.sentenceText || '').trim();
      let sentenceMeitei = String(body.sentenceMeitei || '').trim();
      const sentenceTranslation = String(body.sentenceTranslation || '').trim();
      const partOfSpeech = String(body.partOfSpeech || 'noun').trim();
      const dialect = String(body.dialect || 'Imphal Central Standard').trim();
      const sourceReference = String(body.sourceReference || 'Community native knowledge').trim();
      const targetEntryCode = body.targetEntryCode ? String(body.targetEntryCode).trim() : null;
      const correctionNotes = String(body.correctionNotes || '').trim();
      const script = String(body.script || 'romanized').trim();
      const alternativeSpellings = Array.isArray(body.alternativeSpellings)
        ? body.alternativeSpellings.map((s: unknown) => String(s).trim()).filter(Boolean)
        : String(body.alternativeSpellings || '')
            .split(',')
            .map(s => s.trim())
            .filter(Boolean);

      if (wordRomanized && !wordMeitei) {
        wordMeitei = romanToMeiteiMayek(wordRomanized);
      } else if (wordMeitei && !wordRomanized) {
        wordRomanized = meiteiMayekToRoman(wordMeitei);
      }
      if (sentenceText && !sentenceMeitei) {
        sentenceMeitei = romanToMeiteiMayek(sentenceText);
      } else if (sentenceMeitei && !sentenceText) {
        sentenceText = meiteiMayekToRoman(sentenceMeitei);
      }

      // Query existing dictionary entries & sentences for automated verification
      const existingDictRows = await db
        .select({
          entryCode: dictionaryEntries.entryCode,
          wordRomanized: dictionaryEntries.wordRomanized,
          wordMeitei: dictionaryEntries.wordMeitei,
          wordEnglish: dictionaryEntries.wordEnglish,
          dialect: dictionaryEntries.dialect,
        })
        .from(dictionaryEntries)
        .limit(300);

      const existingContribSentences = await db
        .select({
          contributionCode: contributions.contributionCode,
          sentenceText: contributions.sentenceText,
        })
        .from(contributions)
        .limit(200);

      const autoVerification = runAutomatedContributionVerification({
        contributionType,
        wordEnglish,
        wordRomanized,
        wordMeitei,
        meaning,
        sentenceText,
        sentenceTranslation,
        dialect,
        targetEntryCode,
        correctionNotes,
        existingEntries: existingDictRows.map(d => ({
          code: d.entryCode,
          romanized: d.wordRomanized,
          meitei: d.wordMeitei,
          english: d.wordEnglish,
          dialect: d.dialect,
        })),
        existingSentences: existingContribSentences
          .filter(s => Boolean(s.sentenceText))
          .map(s => ({ code: s.contributionCode, text: s.sentenceText })),
      });

      if (!autoVerification.passedRequiredFields) {
        return res.status(400).json({
          error: autoVerification.warnings[0] || 'Please fill in all required language fields.',
          autoVerification,
        });
      }

      // Check daily contribution count
      const startOfDay = new Date();
      startOfDay.setHours(0, 0, 0, 0);
      const todayContribs = await db
        .select({ id: contributions.id })
        .from(contributions)
        .where(and(eq(contributions.userId, userId), gte(contributions.createdAt, startOfDay)));

      // Optional inline audio buffer check BEFORE database insert
      let processedAudio: {
        buffer: Buffer;
        mimeType: string;
        filename: string;
        sha256: string;
        durationSec: number;
        sampleRateHz: number;
        silenceRatio: number;
        noiseFloorDb: number;
        clippingDetected: boolean;
        qualityScore: number;
        qualityReport: Record<string, unknown>;
        originalKey: string | null;
        flacKey: string;
        opusKey: string;
        duplicateSha: boolean;
      } | null = null;

      if (body.audioBase64) {
        const mimeType = String(body.audioMimeType || 'audio/wav');
        const filename = String(body.audioFilename || 'recording.wav');
        const rawBuf = Buffer.from(String(body.audioBase64).replace(/^data:[^;]+;base64,/, ''), 'base64');

        const sizeCheck = validateAudioUpload({
          mimeType,
          fileSizeBytes: rawBuf.byteLength,
          durationSeconds: Number(body.audioDurationSec || 1.0),
        });
        if (!sizeCheck.ok) {
          return res.status(400).json({ error: sizeCheck.errors[0] || 'Invalid audio file.' });
        }

        const magic = validateMagicBytes(rawBuf, mimeType);
        if (!magic.ok) {
          return res.status(400).json({ error: magic.reason || 'Audio magic bytes failed validation.' });
        }

        const scan = await scanMalwareBuffer(rawBuf);
        if (!scan.clean) {
          return res.status(400).json({ error: `Security check rejected upload: ${scan.threat || 'blocked'}` });
        }

        const sha256 = crypto.createHash('sha256').update(rawBuf).digest('hex');
        const dupSha = await db
          .select({ id: contributionAudio.id })
          .from(contributionAudio)
          .where(eq(contributionAudio.sha256, sha256))
          .limit(1);

        const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'sayol-rw-'));
        try {
          const ext = sanitizeOptionalExt(mimeType, filename);
          const srcPath = path.join(tmpDir, `src${ext}`);
          const flacPath = path.join(tmpDir, 'out_16k.flac');
          const opusPath = path.join(tmpDir, 'out_32k.opus');
          await fsp.writeFile(srcPath, rawBuf);

          const probed = await probeAudioFile(srcPath);
          if (probed.durationSeconds < 0.2 || probed.durationSeconds > 120) {
            return res.status(400).json({ error: `Audio duration (${probed.durationSeconds.toFixed(1)}s) must be between 0.2s and 120s.` });
          }

          const signal = await analyzeAudioSignals(srcPath, probed.durationSeconds);
          await runFfmpegVariants({ sourcePath: srcPath, outFlacPath: flacPath, outOpusPath: opusPath });

          const flacBuf = await fsp.readFile(flacPath);
          const opusBuf = await fsp.readFile(opusPath);
          const dateFolder = getFiscalMonth();
          const baseName = `RW-${Date.now().toString(36).toUpperCase()}`;

          const preserveOriginal = body.preserveOriginal !== false;
          let originalKey: string | null = null;
          if (preserveOriginal) {
            originalKey = `rewards/original/${dateFolder}/${baseName}${ext}`;
            await storePrivateObject(originalKey, rawBuf, mimeType);
          }

          const flacKey = `rewards/flac/${dateFolder}/${baseName}.flac`;
          const opusKey = `rewards/opus/${dateFolder}/${baseName}.opus`;
          await storePrivateObject(flacKey, flacBuf, 'audio/flac');
          await storePrivateObject(opusKey, opusBuf, 'audio/ogg');

          const silencePenalty = signal.silenceRatio > 0.65 ? 25 : signal.silenceRatio > 0.45 ? 10 : 0;
          const clipPenalty = signal.clippingDetected ? 20 : 0;
          const noisePenalty = signal.noiseFloorDb > -25 ? 15 : 0;
          const qualityScore = Math.max(20, Math.min(100, 96 - silencePenalty - clipPenalty - noisePenalty));

          processedAudio = {
            buffer: rawBuf,
            mimeType,
            filename,
            sha256,
            durationSec: Number(probed.durationSeconds.toFixed(2)),
            sampleRateHz: probed.sampleRateHz,
            silenceRatio: signal.silenceRatio,
            noiseFloorDb: signal.noiseFloorDb,
            clippingDetected: signal.clippingDetected,
            qualityScore,
            qualityReport: {
              silenceRatio: signal.silenceRatio,
              noiseFloorDb: signal.noiseFloorDb,
              normalizedRmsDb: signal.normalizedRmsDb,
              clippingDetected: signal.clippingDetected,
              originalArchived: Boolean(originalKey),
              flacBytes: flacBuf.byteLength,
              opusBytes: opusBuf.byteLength,
            },
            originalKey,
            flacKey,
            opusKey,
            duplicateSha: dupSha.length > 0,
          };
        } finally {
          await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
        }
      }

      const { existingWordCandidates, existingSentenceCandidates, existingAudioRecords } =
        await loadIdentificationCandidates();
      const rewardRates = extractRewardRates(rules);

      // Audio fingerprint and identification
      let audioResult = null;
      let computedFp: AudioFingerprint | null = null;
      if (processedAudio) {
        computedFp = computeAudioFingerprint({
          buffer: processedAudio.buffer,
          durationSec: processedAudio.durationSec,
          sampleRateHz: processedAudio.sampleRateHz,
          silenceRatio: processedAudio.silenceRatio,
          noiseFloorDb: processedAudio.noiseFloorDb,
          clippingDetected: processedAudio.clippingDetected,
          associatedText: sentenceText || wordRomanized || sentenceMeitei || wordMeitei,
          dialect,
          speakerCode: `SPK-${1000 + userId}`,
        });
        audioResult = identifyAudioContribution({
          fingerprint: computedFp,
          associatedText: sentenceText || wordRomanized || sentenceMeitei || wordMeitei,
          dialect,
          existingAudioRecords,
        });
      }

      // Word identification (includes approved dictionary, pending, and archived records)
      const wordResult = identifyWordContribution({
        wordRomanized,
        wordMeitei,
        wordEnglish,
        meaning,
        dialect,
        existingEntries: existingWordCandidates.filter(c => c.source === 'approved_dictionary'),
        pendingContributions: existingWordCandidates.filter(c => c.source === 'pending_contribution'),
        archivedContributions: existingWordCandidates.filter(c => c.source === 'archived_record'),
      });

      // Sentence identification (Romanized + Meitei Mayek + translation)
      const sentenceResult = identifySentenceContribution({
        sentenceText,
        sentenceMeitei,
        sentenceTranslation,
        dialect,
        existingSentences: existingSentenceCandidates.filter(c => c.source === 'corpus_sentences'),
        pendingSentences: existingSentenceCandidates.filter(c => c.source === 'pending_contribution'),
      });

      // Combined decision & server-side rewards from configurable DB rules
      const decision = makeContributionDecision({
        wordRomanized,
        wordMeitei,
        wordEnglish,
        meaning,
        sentenceText,
        sentenceMeitei,
        sentenceTranslation,
        dialect,
        hasAudio: Boolean(processedAudio),
        wordResult,
        sentenceResult,
        audioResult,
        rewardRates,
      });

      const estimatedPoints = decision.isDuplicate ? 0 : decision.proposedRewardPoints;

      const code = `CTB-${Date.now().toString(36).toUpperCase()}`;
      const consent = body.consent || {};
      const publicDictionaryDisplay = consent.publicDictionaryDisplay !== false;
      const publicAudioPlayback = consent.publicAudioPlayback !== false;
      const aiModelTraining = Boolean(consent.aiModelTraining);
      const datasetExportRedistribution = Boolean(consent.datasetExportRedistribution);
      const voiceCloningOptIn = Boolean(consent.voiceCloningOptIn);

      const fraudSignals = detectSubmissionFraudSignals({
        submissionsToday: todayContribs.length,
        dailySubmissionLimit: globalConfig.dailySubmissionLimit,
        duplicateAudioShaMatch: Boolean(processedAudio?.duplicateSha),
        duplicateContentCode: autoVerification.duplicateCandidateCode,
        similarityScore: autoVerification.similarityScore,
      });

      const result = await db.transaction(async tx => {
        await ensureUserWallets(userId);
        const [ptsWallet] = await tx
          .select()
          .from(userPointsWallets)
          .where(eq(userPointsWallets.userId, userId))
          .limit(1);

        const [created] = await tx
          .insert(contributions)
          .values({
            contributionCode: code,
            userId,
            contributionType,
            script,
            wordEnglish,
            wordRomanized,
            wordMeitei,
            meaning,
            sentenceText,
            sentenceTranslation,
            partOfSpeech,
            dialect,
            alternativeSpellings,
            sourceReference,
            targetEntryCode,
            correctionNotes,
            status: 'pending',
            autoVerificationJson: {
              ...autoVerification,
              classification: {
                category: decision.detectedCategory,
                suggestedPoints: decision.proposedRewardPoints,
                confidence: 0.95,
              },
              threeTypeIdentification: {
                wordResult,
                sentenceResult,
                audioResult,
                decision,
              },
            } as any,
            detectedContributionType: decision.detectedCategory,
            classificationConfidence: 0.95,
            hasAudio: Boolean(processedAudio),
            hasMeaning: Boolean(meaning || wordEnglish),
            hasTranslation: Boolean(sentenceTranslation),
            proposedPoints: decision.proposedRewardPoints,
            approvedPoints: 0,
            reviewStatus: 'pending',
            classificationStatus: 'auto_classified',
            duplicateMatchCode: wordResult.matchedEntry?.code || sentenceResult.matchedSentence?.code || (audioResult?.isExactChecksum ? 'audio_exact_duplicate' : null),
            similarityScore: Math.max(wordResult.similarityScore, sentenceResult.similarityScore, audioResult?.similarityScore || 0),
            assignedPoints: estimatedPoints,
            rewardCredited: false,
          })
          .returning();

        await tx.insert(contributorConsent).values({
          contributionId: created.id,
          userId,
          publicDictionaryDisplay,
          publicAudioPlayback,
          aiModelTraining,
          datasetExportRedistribution,
          voiceCloningOptIn,
        });

        let audioRow = null;
        if (processedAudio) {
          const [insertedAudio] = await tx
            .insert(contributionAudio)
            .values({
              contributionId: created.id,
              speakerCode: `SPK-${1000 + userId}`,
              originalObjectKey: processedAudio.originalKey,
              flacObjectKey: processedAudio.flacKey,
              opusObjectKey: processedAudio.opusKey,
              mimeType: processedAudio.mimeType,
              durationSec: processedAudio.durationSec,
              sampleRateHz: processedAudio.sampleRateHz,
              fileSizeBytes: processedAudio.buffer.byteLength,
              sha256: processedAudio.sha256,
              silenceRatio: processedAudio.silenceRatio,
              noiseFloorDb: processedAudio.noiseFloorDb,
              clippingDetected: processedAudio.clippingDetected,
              qualityScore: processedAudio.qualityScore,
              qualityReportJson: processedAudio.qualityReport,
              malwareScanResult: 'clean',
            })
            .returning();
          audioRow = insertedAudio;

          if (computedFp) {
            await tx.insert(audioFingerprints).values({
              contributionId: created.id,
              contributionAudioId: audioRow.id,
              sha256Checksum: processedAudio.sha256,
              durationSec: processedAudio.durationSec,
              silenceRatio: processedAudio.silenceRatio,
              clippingDetected: processedAudio.clippingDetected,
              sampleRate: processedAudio.sampleRateHz,
              acousticBands: computedFp.spectralBands,
            });
          }
        }

        // Store similarity record
        await tx.insert(contributionSimilarityResults).values({
          contributionId: created.id,
          comparisonTargetType: wordResult.matchedEntry ? 'dictionary_entry' : (sentenceResult.matchedSentence ? 'sentence' : (audioResult?.matchedRecord?.sha256 ? 'audio_contribution' : 'none')),
          comparisonTargetId: wordResult.matchedEntry?.id || sentenceResult.matchedSentence?.id || audioResult?.matchedRecord?.sha256 || 'none',
          similarityScore: Math.max(wordResult.similarityScore, sentenceResult.similarityScore, audioResult?.similarityScore || 0),
          matchingFields: {
            romanized: wordResult.matchedEntry?.romanized,
            meitei: wordResult.matchedEntry?.meitei,
            english: wordResult.matchedEntry?.english,
            meaning: wordResult.matchedEntry?.meaning,
            text: sentenceResult.matchedSentence?.text,
            translation: sentenceResult.matchedSentence?.translation,
            sha256: audioResult?.matchedRecord?.sha256,
            acousticSimilarity: audioResult?.similarityScore,
          },
          decisionStatus: decision.combinedStatus,
        });

        // Store duplicate record if duplicate or high similarity detected
        if (decision.isDuplicate || wordResult.similarityScore >= 0.80 || sentenceResult.similarityScore >= 0.80 || audioResult?.isExactChecksum) {
          await tx.insert(contributionDuplicates).values({
            contributionId: created.id,
            candidateEntityId: wordResult.matchedEntry?.id || sentenceResult.matchedSentence?.id || (audioResult?.matchedRecord?.speakerCode ? 'audio_' + audioResult.matchedRecord.speakerCode : 'duplicate_candidate'),
            candidateEntityType: wordResult.matchedEntry ? 'dictionary_entry' : (sentenceResult.matchedSentence ? 'sentence' : 'audio_contribution'),
            duplicateType: audioResult?.isExactChecksum ? 'exact_audio' : (wordResult.isExact ? 'exact_word' : (sentenceResult.isExact ? 'exact_sentence' : 'high_similarity')),
            similarityScore: Math.max(wordResult.similarityScore, sentenceResult.similarityScore, audioResult?.similarityScore || 0),
            isDismissedByAdmin: false,
          });
        }

        // Credit PENDING points only (never redeemable or cash until admin approves!)
        if (estimatedPoints > 0 && ptsWallet) {
          await tx
            .update(userPointsWallets)
            .set({
              pendingPoints: ptsWallet.pendingPoints + estimatedPoints,
              updatedAt: new Date(),
            })
            .where(eq(userPointsWallets.id, ptsWallet.id));

          await tx.insert(pointsTransactions).values({
            userId,
            walletId: ptsWallet.id,
            contributionId: created.id,
            txType: 'credit_pending',
            pointsDelta: estimatedPoints,
            balanceAfterApproved: ptsWallet.approvedPoints,
            idempotencyKey: `pending:${created.id}`,
            reason: `Submitted ${contributionType} (${code}) awaiting admin approval [${decision.combinedStatus}]`,
            actorUserId: userId,
          });
        }

        for (const f of fraudSignals) {
          await tx.insert(fraudFlags).values({
            userId,
            contributionId: created.id,
            flagType: f.flagType,
            severity: f.severity,
            details: f.details,
            similarityScore: autoVerification.similarityScore,
            status: 'open',
          });
        }

        await tx.insert(rewardAuditLogs).values({
          actorUserId: userId,
          actorEmail: actor.dbUser.email,
          actorRole: actor.role,
          action: 'CONTRIBUTION_SUBMITTED',
          entityType: 'contribution',
          entityId: created.contributionCode,
          details: `Submitted ${contributionType}${processedAudio ? ' with verified audio' : ''}; classified: ${decision.detectedCategory} (${decision.combinedStatus}); proposed points: ${estimatedPoints}.`,
          pointsDelta: 0,
        });

        return { created, audioRow };
      });

      res.status(201).json({
        success: true,
        contribution: result.created,
        audio: result.audioRow,
        identification: {
          wordResult,
          sentenceResult,
          audioResult,
          decision,
        },
        estimatedPendingPoints: estimatedPoints,
      });
    } catch (err: any) {
      console.error('[Rewards:submit]', err);
      res.status(500).json({ error: err?.message || 'Failed to submit contribution.' });
    }
  });

  // ========================================================================
  // 4. PRIVATE SIGNED PLAYBACK URL FOR CONTRIBUTION AUDIO
  // ========================================================================
  router.get('/rewards/contributions/:id/audio-url', async (req: AuthRequest, res: Response) => {
    try {
      const id = String(req.params.id || '');
      const variant = String(req.query.variant || 'opus_playback');
      const [contrib] = await db.select().from(contributions).where(eq(contributions.id, id)).limit(1);
      if (!contrib) return res.status(404).json({ error: 'Contribution not found.' });

      const [audio] = await db
        .select()
        .from(contributionAudio)
        .where(eq(contributionAudio.contributionId, id))
        .limit(1);
      if (!audio) return res.status(404).json({ error: 'No audio attached to this contribution.' });

      const [consent] = await db
        .select()
        .from(contributorConsent)
        .where(eq(contributorConsent.contributionId, id))
        .limit(1);

      const actor = await resolveActor(req);
      const isReviewer = actor.authenticated && ROLE_WEIGHT[actor.role] >= ROLE_WEIGHT['reviewer'];
      const isOwner = Boolean(actor.authenticated && actor.dbUser && actor.dbUser.id === contrib.userId);
      const publicAllowed = contrib.status === 'approved' && Boolean(consent?.publicAudioPlayback);

      if (!isReviewer && !isOwner && !publicAllowed) {
        return res.status(403).json({
          error: 'Access denied: audio playback requires contributor ownership, reviewer sign-in, or approved public consent.',
        });
      }

      const objectKey =
        variant === 'flac_16k'
          ? audio.flacObjectKey
          : variant === 'original'
            ? audio.originalObjectKey
            : audio.opusObjectKey || audio.flacObjectKey || audio.originalObjectKey;

      if (!objectKey) return res.status(404).json({ error: 'Requested audio variant not available.' });

      const signed = createShortLivedPlaybackUrl({
        objectKey,
        storageProvider: isS3Configured() ? 's3' : 'local_private',
        contributionId: 0,
        variantType: variant,
        ttlSeconds: 120,
      });

      res.json({
        ...signed,
        contributionCode: contrib.contributionCode,
        variant,
      });
    } catch (err) {
      console.error('[Rewards:audio-url]', err);
      res.status(500).json({ error: 'Failed to generate signed audio URL.' });
    }
  });

  // ========================================================================
  // 5. CONSENT & DATA DELETION / WITHDRAWAL REQUEST
  // ========================================================================
  router.post('/rewards/consent/:contributionId/request-deletion', async (req: AuthRequest, res: Response) => {
    try {
      const actor = await requireAuthActor(req, res, 'contributor');
      if (!actor) return;

      const contributionId = String(req.params.contributionId || '');
      const reason = String(req.body?.reason || '').trim();
      if (reason.length < 5) {
        return res.status(400).json({ error: 'Please explain why you are requesting withdrawal or deletion (min 5 characters).' });
      }

      const [consent] = await db
        .select()
        .from(contributorConsent)
        .where(
          and(
            eq(contributorConsent.contributionId, contributionId),
            eq(contributorConsent.userId, actor.dbUser.id)
          )
        )
        .limit(1);

      if (!consent) return res.status(404).json({ error: 'Consent record not found for your account.' });

      const restrictionNote = consent.datasetExportRedistribution || consent.aiModelTraining
        ? 'Note: Future distribution is halted upon review; copies already lawfully redistributed or embedded into prior model weights cannot be retroactively purged.'
        : 'Eligible for full removal from active public display upon reviewer confirmation.';

      const [updated] = await db
        .update(contributorConsent)
        .set({
          deletionRequested: true,
          deletionRequestReason: reason,
          deletionReviewedStatus: 'requested',
          publicDictionaryDisplay: false,
          publicAudioPlayback: false,
          aiModelTraining: false,
          datasetExportRedistribution: false,
          updatedAt: new Date(),
        })
        .where(eq(contributorConsent.id, consent.id))
        .returning();

      await db.insert(rewardAuditLogs).values({
        actorUserId: actor.dbUser.id,
        actorEmail: actor.dbUser.email,
        actorRole: actor.role,
        action: 'CONSENT_DELETION_REQUESTED',
        entityType: 'contributor_consent',
        entityId: contributionId,
        details: `${reason} | ${restrictionNote}`,
      });

      res.json({ success: true, consent: updated, limitationNotice: restrictionNote });
    } catch (err) {
      console.error('[Rewards:consent-deletion]', err);
      res.status(500).json({ error: 'Failed to submit data withdrawal request.' });
    }
  });

  // ========================================================================
  // 6. WALLET: UPI CREDENTIALS, POINTS -> CASH CONVERSION & WITHDRAWALS
  // ========================================================================
  router.put('/rewards/wallet/upi', async (req: AuthRequest, res: Response) => {
    try {
      const actor = await requireAuthActor(req, res, 'contributor');
      if (!actor) return;

      const upiId = String(req.body?.upiId || '').trim();
      const accountHolderName = String(req.body?.accountHolderName || '').trim();
      if (!validateUpiId(upiId)) {
        return res.status(400).json({ error: 'Enter a valid UPI ID (e.g., yourname@okicici).' });
      }
      if (accountHolderName.length < 2) {
        return res.status(400).json({ error: 'Enter the account holder name matching your UPI ID.' });
      }

      const masked = maskUpiId(upiId);
      const { cashWallet } = await ensureUserWallets(actor.dbUser.id);

      const [updated] = await db
        .update(cashRewardWallets)
        .set({
          upiIdMasked: masked,
          upiIdProtected: upiId, // Server-side only; never serialized in public APIs
          accountHolderName,
          payoutVerified: false, // Requires admin compliance check upon withdrawal
          updatedAt: new Date(),
        })
        .where(eq(cashRewardWallets.id, cashWallet.id))
        .returning();

      await db.insert(rewardAuditLogs).values({
        actorUserId: actor.dbUser.id,
        actorEmail: actor.dbUser.email,
        actorRole: actor.role,
        action: 'UPI_CREDENTIALS_UPDATED',
        entityType: 'cash_reward_wallet',
        entityId: updated.id,
        details: `Updated masked UPI payout destination to ${masked}.`,
      });

      res.json({
        success: true,
        upiIdMasked: updated.upiIdMasked,
        accountHolderName: updated.accountHolderName,
        payoutVerified: updated.payoutVerified,
      });
    } catch (err) {
      console.error('[Rewards:upi]', err);
      res.status(500).json({ error: 'Failed to save UPI details.' });
    }
  });

  router.post('/rewards/wallet/convert', async (req: AuthRequest, res: Response) => {
    try {
      const actor = await requireAuthActor(req, res, 'contributor');
      if (!actor) return;

      const userId = actor.dbUser.id;
      const pointsToConvert = Math.floor(Number(req.body?.pointsToConvert || 0));
      const { globalConfig } = await getActiveBudgetAndGlobalSettings();

      const out = await db.transaction(async tx => {
        await ensureUserWallets(userId);
        const [ptsWallet] = await tx
          .select()
          .from(userPointsWallets)
          .where(eq(userPointsWallets.userId, userId))
          .limit(1);
        const [cashWallet] = await tx
          .select()
          .from(cashRewardWallets)
          .where(eq(cashRewardWallets.userId, userId))
          .limit(1);

        const check = validateConversionRequest({
          pointsToConvert,
          approvedPointsAvailable: ptsWallet.approvedPoints,
          minRedemptionPoints: globalConfig.minRedemptionPoints,
          pointToInrRate: globalConfig.pointToInrRate,
        });
        if (!check.ok) {
          throw Object.assign(new Error(check.reason), { status: 400 });
        }

        const newApprovedPts = ptsWallet.approvedPoints - pointsToConvert;
        const newCashBalance = Number((cashWallet.availableBalanceInr + check.cashAmountInr).toFixed(2));
        const idemKey = `convert:${userId}:${Date.now()}:${crypto.randomUUID().slice(0, 8)}`;

        const [updatedPts] = await tx
          .update(userPointsWallets)
          .set({
            approvedPoints: newApprovedPts,
            redeemedPoints: ptsWallet.redeemedPoints + pointsToConvert,
            updatedAt: new Date(),
          })
          .where(eq(userPointsWallets.id, ptsWallet.id))
          .returning();

        await tx.insert(pointsTransactions).values({
          userId,
          walletId: ptsWallet.id,
          txType: 'redeem_to_cash',
          pointsDelta: -pointsToConvert,
          balanceAfterApproved: newApprovedPts,
          idempotencyKey: `pts-${idemKey}`,
          reason: `Converted ${pointsToConvert} approved points to ₹${check.cashAmountInr.toFixed(2)}`,
          actorUserId: userId,
        });

        const [updatedCash] = await tx
          .update(cashRewardWallets)
          .set({
            availableBalanceInr: newCashBalance,
            updatedAt: new Date(),
          })
          .where(eq(cashRewardWallets.id, cashWallet.id))
          .returning();

        await tx.insert(cashRewardTransactions).values({
          userId,
          walletId: cashWallet.id,
          txType: 'conversion_credit',
          amountInr: check.cashAmountInr,
          pointsConverted: pointsToConvert,
          conversionRateUsed: globalConfig.pointToInrRate,
          balanceAfterInr: newCashBalance,
          idempotencyKey: `cash-${idemKey}`,
          referenceCode: idemKey.slice(0, 18),
          note: `Converted ${pointsToConvert} approved points at ₹${globalConfig.pointToInrRate}/pt`,
          actorUserId: userId,
        });

        await tx.insert(rewardAuditLogs).values({
          actorUserId: userId,
          actorEmail: actor.dbUser.email,
          actorRole: actor.role,
          action: 'POINTS_CONVERTED_TO_CASH',
          entityType: 'cash_reward_wallet',
          entityId: cashWallet.id,
          details: `Converted ${pointsToConvert} approved points -> ₹${check.cashAmountInr.toFixed(2)}.`,
          financialDeltaInr: check.cashAmountInr,
          pointsDelta: -pointsToConvert,
        });

        return { updatedPts, updatedCash, cashAmountInr: check.cashAmountInr };
      });

      res.json({
        success: true,
        pointsWallet: out.updatedPts,
        cashAmountInr: out.cashAmountInr,
        availableBalanceInr: out.updatedCash.availableBalanceInr,
      });
    } catch (err: any) {
      res.status(err?.status || 500).json({ error: err?.message || 'Failed to convert points.' });
    }
  });

  router.post('/rewards/withdrawals', async (req: AuthRequest, res: Response) => {
    try {
      const actor = await requireAuthActor(req, res, 'contributor');
      if (!actor) return;

      const userId = actor.dbUser.id;
      if (!checkRateLimit(`withdraw:${userId}`, 5, 15 * 60 * 1000)) {
        return res.status(429).json({ error: 'Too many withdrawal attempts. Please try again later.' });
      }

      const amountInr = Number(req.body?.amountInr || 0);
      const { globalConfig } = await getActiveBudgetAndGlobalSettings();

      const out = await db.transaction(async tx => {
        await ensureUserWallets(userId);
        const [cashWallet] = await tx
          .select()
          .from(cashRewardWallets)
          .where(eq(cashRewardWallets.userId, userId))
          .limit(1);
        const [budget] = await tx.select().from(rewardBudget).orderBy(desc(rewardBudget.updatedAt)).limit(1);

        const check = validateWithdrawalRequest({
          amountInr,
          availableBalanceInr: cashWallet.availableBalanceInr,
          minWithdrawalInr: globalConfig.minWithdrawalInr,
          availableBudgetInr: budget?.availableBudgetInr ?? 0,
          hasValidUpi: Boolean(cashWallet.upiIdProtected && cashWallet.upiIdMasked),
        });
        if (!check.ok) {
          throw Object.assign(new Error(check.reason), { status: 400 });
        }

        const cleanAmount = Number(amountInr.toFixed(2));
        const newAvail = Number((cashWallet.availableBalanceInr - cleanAmount).toFixed(2));
        const newLocked = Number((cashWallet.lockedWithdrawalInr + cleanAmount).toFixed(2));
        const reqCode = `WD-${Date.now().toString(36).toUpperCase()}`;

        await tx
          .update(cashRewardWallets)
          .set({
            availableBalanceInr: newAvail,
            lockedWithdrawalInr: newLocked,
            updatedAt: new Date(),
          })
          .where(eq(cashRewardWallets.id, cashWallet.id));

        const [withdrawal] = await tx
          .insert(withdrawalRequests)
          .values({
            requestCode: reqCode,
            userId,
            amountInr: cleanAmount,
            pointsRedeemed: Math.round(cleanAmount / globalConfig.pointToInrRate),
            upiIdSnapshotMasked: cashWallet.upiIdMasked!,
            upiIdSnapshotProtected: cashWallet.upiIdProtected!,
            status: 'pending',
          })
          .returning();

        await tx.insert(cashRewardTransactions).values({
          userId,
          walletId: cashWallet.id,
          txType: 'withdrawal_lock',
          amountInr: -cleanAmount,
          balanceAfterInr: newAvail,
          idempotencyKey: `lock:${withdrawal.id}`,
          referenceCode: reqCode,
          note: `Locked ₹${cleanAmount.toFixed(2)} for withdrawal request ${reqCode}`,
          actorUserId: userId,
        });

        if (budget) {
          await tx
            .update(rewardBudget)
            .set({
              availableBudgetInr: Number((budget.availableBudgetInr - cleanAmount).toFixed(2)),
              approvedUnpaidInr: Number((budget.approvedUnpaidInr + cleanAmount).toFixed(2)),
              updatedAt: new Date(),
            })
            .where(eq(rewardBudget.id, budget.id));
        }

        // Flag suspicious large or rapid withdrawal cleanly for admin review
        if (cleanAmount >= 1000) {
          await tx.insert(fraudFlags).values({
            userId,
            withdrawalId: withdrawal.id,
            flagType: 'suspicious_payout',
            severity: 'medium',
            details: `High-value withdrawal request ${reqCode} (₹${cleanAmount.toFixed(2)}) queued for extra admin ownership review.`,
            status: 'open',
          });
        }

        await tx.insert(rewardAuditLogs).values({
          actorUserId: userId,
          actorEmail: actor.dbUser.email,
          actorRole: actor.role,
          action: 'WITHDRAWAL_REQUESTED',
          entityType: 'withdrawal_request',
          entityId: reqCode,
          details: `Requested ₹${cleanAmount.toFixed(2)} payout to ${cashWallet.upiIdMasked}. Status: pending.`,
          financialDeltaInr: -cleanAmount,
        });

        return {
          id: withdrawal.id,
          requestCode: withdrawal.requestCode,
          amountInr: withdrawal.amountInr,
          upiIdSnapshotMasked: withdrawal.upiIdSnapshotMasked,
          status: withdrawal.status,
          createdAt: withdrawal.createdAt,
        };
      });

      res.status(201).json({ success: true, withdrawal: out });
    } catch (err: any) {
      res.status(err?.status || 500).json({ error: err?.message || 'Failed to create withdrawal request.' });
    }
  });

  // ========================================================================
  // 7. ADMIN GOVERNANCE: OVERVIEW, REVIEW QUEUE, POINTS RULES, BUDGET, PAYOUTS, FRAUD, ROLES, AUDIT
  // ========================================================================
  router.get('/rewards/admin/overview', async (req: AuthRequest, res: Response) => {
    try {
      const actor = await requireAuthActor(req, res, 'reviewer');
      if (!actor) return;

      const { rules, globalConfig, budget } = await getActiveBudgetAndGlobalSettings();
      const allContribs = await db.select().from(contributions).orderBy(desc(contributions.createdAt)).limit(250);
      const allAudio = await db.select().from(contributionAudio);
      const allConsent = await db.select().from(contributorConsent);
      const allReviews = await db.select().from(contributionReviews).orderBy(desc(contributionReviews.createdAt));
      const allUsers = await db
        .select({ id: users.id, email: users.email, displayName: users.displayName, isActive: users.isActive, createdAt: users.createdAt })
        .from(users);
      const allRoles = await db.select().from(userRoles);
      const allPtsWallets = await db.select().from(userPointsWallets);
      const allCashWallets = await db
        .select({
          id: cashRewardWallets.id,
          userId: cashRewardWallets.userId,
          availableBalanceInr: cashRewardWallets.availableBalanceInr,
          lockedWithdrawalInr: cashRewardWallets.lockedWithdrawalInr,
          totalPaidInr: cashRewardWallets.totalPaidInr,
          upiIdMasked: cashRewardWallets.upiIdMasked,
          accountHolderName: cashRewardWallets.accountHolderName,
          payoutVerified: cashRewardWallets.payoutVerified,
        })
        .from(cashRewardWallets);

      const allWithdrawals = await db
        .select({
          id: withdrawalRequests.id,
          requestCode: withdrawalRequests.requestCode,
          userId: withdrawalRequests.userId,
          amountInr: withdrawalRequests.amountInr,
          pointsRedeemed: withdrawalRequests.pointsRedeemed,
          upiIdSnapshotMasked: withdrawalRequests.upiIdSnapshotMasked,
          status: withdrawalRequests.status,
          complianceVerified: withdrawalRequests.complianceVerified,
          paymentReference: withdrawalRequests.paymentReference,
          adminNote: withdrawalRequests.adminNote,
          reviewedAt: withdrawalRequests.reviewedAt,
          paidAt: withdrawalRequests.paidAt,
          createdAt: withdrawalRequests.createdAt,
        })
        .from(withdrawalRequests)
        .orderBy(desc(withdrawalRequests.createdAt));

      const allPayouts = await db.select().from(payoutRecords).orderBy(desc(payoutRecords.executedAt));
      const allFraud = await db.select().from(fraudFlags).orderBy(desc(fraudFlags.createdAt));
      const allFingerprints = await db.select().from(audioFingerprints).limit(500);
      const allSimResults = await db.select().from(contributionSimilarityResults).limit(500);
      const allDuplicates = await db.select().from(contributionDuplicates).limit(500);
      const logs = await db.select().from(rewardAuditLogs).orderBy(desc(rewardAuditLogs.createdAt)).limit(150);

      const userMap = new Map(allUsers.map(u => [u.id, u]));

      const enrichedContribs = allContribs.map(c => {
        const userContribs = allContribs.filter(x => x.userId === c.userId);
        return {
          ...c,
          contributorName: userMap.get(c.userId)?.displayName || 'Contributor',
          contributorEmail: userMap.get(c.userId)?.email || '',
          audio: allAudio.find(a => a.contributionId === c.id) || null,
          audioFingerprint: allFingerprints.find(f => f.contributionId === c.id) || null,
          similarityResults: allSimResults.filter(s => s.contributionId === c.id),
          duplicates: allDuplicates.filter(d => d.contributionId === c.id),
          contributorHistory: {
            total: userContribs.length,
            approved: userContribs.filter(x => x.status === 'approved').length,
            rejected: userContribs.filter(x => x.status === 'rejected').length,
            duplicates: userContribs.filter(x => x.status === 'duplicate').length,
          },
          consent: allConsent.find(cs => cs.contributionId === c.id) || null,
          reviews: allReviews.filter(r => r.contributionId === c.id),
          flags: allFraud.filter(f => f.contributionId === c.id),
        };
      });

      const contributorsList = allUsers.map(u => {
        const roles = allRoles.filter(r => r.userId === u.id).map(r => r.role);
        const pts = allPtsWallets.find(w => w.userId === u.id);
        const cash = allCashWallets.find(w => w.userId === u.id);
        const contribCount = allContribs.filter(c => c.userId === u.id).length;
        const approvedCount = allContribs.filter(c => c.userId === u.id && c.status === 'approved').length;
        return {
          ...u,
          roles,
          contribCount,
          approvedCount,
          pointsWallet: pts || { totalEarnedPoints: 0, pendingPoints: 0, approvedPoints: 0, redeemedPoints: 0, reversedPoints: 0 },
          cashWallet: cash || { availableBalanceInr: 0, lockedWithdrawalInr: 0, totalPaidInr: 0, upiIdMasked: null, accountHolderName: null },
        };
      });

      res.json({
        actorRole: actor.role,
        rules,
        globalConfig,
        budget,
        contributions: enrichedContribs,
        contributors: contributorsList,
        withdrawals: allWithdrawals.map(w => ({
          ...w,
          userName: userMap.get(w.userId)?.displayName || 'Contributor',
          userEmail: userMap.get(w.userId)?.email || '',
        })),
        payouts: allPayouts.map(p => ({
          ...p,
          userName: userMap.get(p.userId)?.displayName || 'Contributor',
        })),
        fraudFlags: allFraud.map(f => ({
          ...f,
          userEmail: f.userId ? userMap.get(f.userId)?.email || '' : '',
        })),
        auditLogs: logs,
      });
    } catch (err) {
      console.error('[Rewards:admin-overview]', err);
      res.status(500).json({ error: 'Failed to load admin rewards overview.' });
    }
  });

  // Admin: Review Contribution (Approve / Edit+Approve / Audio Only / Dialect / Merge / Reject / Request Correction / Mark Duplicate)
  router.post('/rewards/admin/reviews/:id', async (req: AuthRequest, res: Response) => {
    try {
      const actor = await requireAuthActor(req, res, 'reviewer');
      if (!actor) return;

      const contributionId = String(req.params.id || '');
      const action = String(req.body?.action || '') as
        | 'approve'
        | 'edit_and_approve'
        | 'approve_audio_only'
        | 'approve_dialect'
        | 'merge'
        | 'reject'
        | 'request_correction'
        | 'mark_duplicate';
      const comment = String(req.body?.comment || '').trim();
      const publishToDictionary = req.body?.publishToDictionary !== false;
      const allowDuplicateOverride = Boolean(req.body?.allowDuplicateOverride);
      const mergeTargetCode = req.body?.mergeTargetCode ? String(req.body.mergeTargetCode).trim() : null;
      const edited = req.body?.editedFields || {};
      const adminOverridePoints =
        req.body?.pointsAwarded !== undefined && req.body?.pointsAwarded !== null && req.body?.pointsAwarded !== ''
          ? Math.max(0, Math.min(500, Math.round(Number(req.body.pointsAwarded))))
          : null;

      const allowedActions = [
        'approve',
        'edit_and_approve',
        'approve_audio_only',
        'approve_dialect',
        'merge',
        'reject',
        'request_correction',
        'mark_duplicate',
      ];
      if (!allowedActions.includes(action)) {
        return res.status(400).json({ error: 'Invalid review action.' });
      }
      if ((action === 'reject' || action === 'request_correction') && comment.length < 3) {
        return res.status(400).json({ error: 'Provide a clear feedback reason for rejection or correction request.' });
      }

      const { rules } = await getActiveBudgetAndGlobalSettings();
      const rewardRates = extractRewardRates(rules);

      const out = await db.transaction(async tx => {
        const [contrib] = await tx
          .select()
          .from(contributions)
          .where(eq(contributions.id, contributionId))
          .limit(1);
        if (!contrib) throw Object.assign(new Error('Contribution not found.'), { status: 404 });

        const [audio] = await tx
          .select()
          .from(contributionAudio)
          .where(eq(contributionAudio.contributionId, contrib.id))
          .limit(1);
        const [consent] = await tx
          .select()
          .from(contributorConsent)
          .where(eq(contributorConsent.contributionId, contrib.id))
          .limit(1);

        await ensureUserWallets(contrib.userId);
        const [ptsWallet] = await tx
          .select()
          .from(userPointsWallets)
          .where(eq(userPointsWallets.userId, contrib.userId))
          .limit(1);

        const threeType = (contrib.autoVerificationJson as any)?.threeTypeIdentification || null;
        const isExactAudioDuplicate = Boolean(threeType?.audioResult?.isExactChecksum);

        const isApproving =
          action === 'approve' ||
          action === 'edit_and_approve' ||
          action === 'approve_audio_only' ||
          action === 'approve_dialect';

        // Block double-rewarding exact duplicate audio files unless explicitly overridden with documented reason
        if (isApproving && isExactAudioDuplicate && !allowDuplicateOverride) {
          throw Object.assign(
            new Error('Exact duplicate audio checksum detected. Duplicate audio files cannot be rewarded twice without an explicit admin override and reason.'),
            { status: 409 }
          );
        }
        if (isApproving && isExactAudioDuplicate && allowDuplicateOverride && comment.length < 5) {
          throw Object.assign(
            new Error('Provide a documented reason (min 5 chars) to override exact audio duplicate protection.'),
            { status: 400 }
          );
        }

        const nextStatus = isApproving
          ? 'approved'
          : action === 'reject'
            ? 'rejected'
            : action === 'request_correction'
              ? 'changes_requested'
              : 'duplicate';

        const nextReviewStatus = isApproving
          ? 'approved'
          : action === 'merge'
            ? 'merged'
            : action === 'reject'
              ? 'rejected'
              : action === 'request_correction'
                ? 'changes_requested'
                : 'duplicate';

        if (isApproving && contrib.rewardCredited) {
          return { idempotent: true, contribution: contrib };
        }

        const isSentenceContrib = Boolean(
          (contrib.sentenceText && contrib.sentenceText.trim().length > 0) ||
          (contrib.detectedContributionType || '').startsWith('SENTENCE')
        );

        let finalPoints = 0;
        if (isApproving) {
          if (adminOverridePoints !== null) {
            finalPoints = adminOverridePoints;
          } else if (action === 'approve_audio_only') {
            finalPoints = isSentenceContrib ? (rewardRates.sentenceAudioOnlyPoints ?? 15) : (rewardRates.wordAudioOnlyPoints ?? 10);
          } else if (action === 'approve_dialect') {
            const base = rewardRates.dialectVariationPoints ?? 10;
            finalPoints = audio && !isExactAudioDuplicate ? base + (rewardRates.wordAudioBonusPoints ?? 10) : base;
          } else if ((contrib.proposedPoints ?? 0) > 0) {
            finalPoints = contrib.proposedPoints;
          } else {
            const rule = rules.find(r => r.contributionType === contrib.contributionType) || rules[0];
            finalPoints = computeRewardPoints({
              rule,
              hasApprovedAudio: Boolean(audio && !isExactAudioDuplicate),
              audioQualityScore: audio?.qualityScore ?? null,
              adminOverridePoints: null,
            });
          }
        } else if (action === 'merge' && audio && !isExactAudioDuplicate && req.body?.rewardMergedAudio) {
          finalPoints = isSentenceContrib ? (rewardRates.sentenceAudioOnlyPoints ?? 15) : (rewardRates.wordAudioOnlyPoints ?? 10);
        }

        const nextRomanized = String(edited.wordRomanized ?? contrib.wordRomanized).trim();
        const nextMeitei = String(edited.wordMeitei ?? contrib.wordMeitei).trim();
        const nextEnglish = String(edited.wordEnglish ?? contrib.wordEnglish).trim();
        const nextMeaning = String(edited.meaning ?? contrib.meaning).trim();
        const nextSentence = String(edited.sentenceText ?? contrib.sentenceText).trim();
        const nextSentTrans = String(edited.sentenceTranslation ?? contrib.sentenceTranslation).trim();
        const nextDialect = String(edited.dialect ?? contrib.dialect).trim();

        let publishedEntryCode = contrib.publishedEntryCode;

        if (action === 'merge') {
          publishedEntryCode = mergeTargetCode || contrib.duplicateMatchCode || contrib.targetEntryCode || publishedEntryCode;
          await tx
            .update(contributionDuplicates)
            .set({ isDismissedByAdmin: true })
            .where(eq(contributionDuplicates.contributionId, contrib.id));
        }

        if (
          isApproving &&
          publishToDictionary &&
          consent?.publicDictionaryDisplay !== false &&
          (nextRomanized || nextMeitei) &&
          !nextSentence
        ) {
          const entryCode =
            (action === 'approve_audio_only' || action === 'approve_dialect') && contrib.duplicateMatchCode
              ? contrib.duplicateMatchCode
              : contrib.targetEntryCode || `dict_${Date.now().toString(36)}`;
          const [existingEntry] = await tx
            .select()
            .from(dictionaryEntries)
            .where(eq(dictionaryEntries.entryCode, entryCode))
            .limit(1);

          let dictId: number;
          if (existingEntry) {
            if (action !== 'approve_audio_only' && action !== 'approve_dialect') {
              await tx
                .update(dictionaryEntries)
                .set({
                  wordEnglish: nextEnglish || existingEntry.wordEnglish,
                  wordRomanized: nextRomanized || existingEntry.wordRomanized,
                  wordMeitei: nextMeitei || existingEntry.wordMeitei,
                  meaning: nextMeaning || existingEntry.meaning,
                  dialect: nextDialect || existingEntry.dialect,
                  status: 'published',
                  verifiedBy: actor.dbUser.id,
                  version: existingEntry.version + 1,
                  updatedAt: new Date(),
                })
                .where(eq(dictionaryEntries.id, existingEntry.id));
            }
            dictId = existingEntry.id;
          } else {
            const [inserted] = await tx
              .insert(dictionaryEntries)
              .values({
                entryCode,
                wordEnglish: nextEnglish || nextMeaning || nextRomanized,
                wordRomanized: nextRomanized || nextMeitei,
                wordMeitei: nextMeitei || romanToMeiteiMayek(nextRomanized),
                meaning: nextMeaning || nextEnglish || 'Approved community Manipuri entry',
                partOfSpeech: contrib.partOfSpeech,
                category: 'Community Verified',
                dialect: nextDialect,
                exampleSentences: nextSentence
                  ? [{ english: nextSentTrans, romanized: nextSentence, meiteiMayek: romanToMeiteiMayek(nextSentence) }]
                  : [],
                status: 'published',
                verifiedBy: actor.dbUser.id,
                createdBy: contrib.userId,
              })
              .returning();
            dictId = inserted.id;
          }

          if ((contrib.contributionType === 'dialect_variation' || action === 'approve_dialect') && nextRomanized) {
            await tx.insert(dictionaryVariants).values({
              entryId: dictId,
              variantText: nextRomanized,
              script: 'romanized',
              dialect: nextDialect,
              isCanonical: false,
              status: 'approved',
            });
          }

          if (audio) {
            await tx.insert(pronunciationRecords).values({
              entryId: dictId,
              ipa: generateIPA(nextRomanized || nextSentence || 'sayol'),
              approvedPronunciation: nextRomanized || nextSentence,
              dialect: nextDialect,
              audioStorageKey: audio.opusObjectKey || audio.flacObjectKey || audio.originalObjectKey,
              audioDurationSec: audio.durationSec,
              status: 'approved',
              verifiedBy: actor.dbUser.id,
            });
          }
          publishedEntryCode = entryCode;
        }

        // Publish approved new sentences to the verified sentences corpus table
        if (isApproving && publishToDictionary && nextSentence && consent?.publicDictionaryDisplay !== false) {
          if (action !== 'approve_audio_only') {
            const sentCode = `SENT-${Date.now().toString(36).toUpperCase()}`;
            await tx
              .insert(sentences)
              .values({
                sentenceCode: sentCode,
                sentenceText: nextSentence,
                sentenceMeitei: nextMeitei || romanToMeiteiMayek(nextSentence),
                englishTranslation: nextSentTrans || nextMeaning || nextEnglish || nextSentence,
                dialect: nextDialect,
                status: 'approved',
                createdBy: contrib.userId,
              })
              .onConflictDoNothing();
            publishedEntryCode = publishedEntryCode || sentCode;
          }
        }

        const shouldCreditReward = (isApproving || (action === 'merge' && finalPoints > 0)) && finalPoints > 0;

        const [updatedContrib] = await tx
          .update(contributions)
          .set({
            wordRomanized: nextRomanized,
            wordMeitei: nextMeitei,
            wordEnglish: nextEnglish,
            meaning: nextMeaning,
            sentenceText: nextSentence,
            sentenceTranslation: nextSentTrans,
            dialect: nextDialect,
            status: nextStatus,
            reviewStatus: nextReviewStatus,
            approvedPoints: shouldCreditReward ? finalPoints : 0,
            assignedPoints: shouldCreditReward ? finalPoints : 0,
            rewardCredited: shouldCreditReward,
            publishedEntryCode,
            updatedAt: new Date(),
          })
          .where(eq(contributions.id, contrib.id))
          .returning();

        await tx.insert(contributionReviews).values({
          contributionId: contrib.id,
          reviewerId: actor.dbUser.id,
          action,
          comment: comment || (isApproving ? 'Verified and approved.' : `Marked ${nextReviewStatus}.`),
          pointsAwarded: finalPoints,
          editedFieldsJson: Object.keys(edited).length > 0 ? edited : null,
        });

        // Idempotent wallet ledger adjustment
        if (shouldCreditReward && ptsWallet && !contrib.rewardCredited) {
          const pendingToClear = Math.min(ptsWallet.pendingPoints, contrib.assignedPoints);
          const nextApproved = ptsWallet.approvedPoints + finalPoints;
          await tx
            .update(userPointsWallets)
            .set({
              pendingPoints: ptsWallet.pendingPoints - pendingToClear,
              approvedPoints: nextApproved,
              totalEarnedPoints: ptsWallet.totalEarnedPoints + finalPoints,
              updatedAt: new Date(),
            })
            .where(eq(userPointsWallets.id, ptsWallet.id));

          await tx
            .insert(pointsTransactions)
            .values({
              userId: contrib.userId,
              walletId: ptsWallet.id,
              contributionId: contrib.id,
              txType: 'approve_credit',
              pointsDelta: finalPoints,
              balanceAfterApproved: nextApproved,
              idempotencyKey: `approve:${contrib.id}`,
              reason: `Admin ${action.replace(/_/g, ' ')} for ${contrib.contributionCode}${comment ? `: ${comment}` : ''}`,
              actorUserId: actor.dbUser.id,
            })
            .onConflictDoNothing();
        } else if (!shouldCreditReward && contrib.assignedPoints > 0 && ptsWallet && contrib.status === 'pending') {
          const pendingToClear = Math.min(ptsWallet.pendingPoints, contrib.assignedPoints);
          if (pendingToClear > 0) {
            await tx
              .update(userPointsWallets)
              .set({
                pendingPoints: ptsWallet.pendingPoints - pendingToClear,
                updatedAt: new Date(),
              })
              .where(eq(userPointsWallets.id, ptsWallet.id));

            await tx
              .insert(pointsTransactions)
              .values({
                userId: contrib.userId,
                walletId: ptsWallet.id,
                contributionId: contrib.id,
                txType: 'reject_pending',
                pointsDelta: -pendingToClear,
                balanceAfterApproved: ptsWallet.approvedPoints,
                idempotencyKey: `reject:${contrib.id}:${Date.now()}`,
                reason: `Cleared pending points (${action}): ${comment || 'Not approved'}`,
                actorUserId: actor.dbUser.id,
              })
              .onConflictDoNothing();
          }
        }

        await tx.insert(rewardAuditLogs).values({
          actorUserId: actor.dbUser.id,
          actorEmail: actor.dbUser.email,
          actorRole: actor.role,
          action: `CONTRIBUTION_${action.toUpperCase()}`,
          entityType: 'contribution',
          entityId: contrib.contributionCode,
          details: `Action: ${action}. Review status: ${nextReviewStatus}. Points awarded: ${finalPoints}. ${allowDuplicateOverride ? '[DUP OVERRIDE] ' : ''}${comment}`,
          pointsDelta: finalPoints,
        });

        return { idempotent: false, contribution: updatedContrib };
      });

      res.json({ success: true, ...out });
    } catch (err: any) {
      console.error('[Rewards:review]', err);
      res.status(err?.status || 500).json({ error: err?.message || 'Review update failed.' });
    }
  });

  // Admin: Override Automatic Identification Classification with Documented Reason
  router.post('/rewards/admin/contributions/:id/override-classification', async (req: AuthRequest, res: Response) => {
    try {
      const actor = await requireAuthActor(req, res, 'reviewer');
      if (!actor) return;

      const contributionId = String(req.params.id || '');
      const reason = String(req.body?.reason || '').trim();
      const detectedContributionType = req.body?.detectedContributionType
        ? String(req.body.detectedContributionType).trim()
        : undefined;
      const wordStatusCode = req.body?.wordStatusCode ? String(req.body.wordStatusCode).trim() : undefined;
      const sentenceStatusCode = req.body?.sentenceStatusCode ? String(req.body.sentenceStatusCode).trim() : undefined;
      const audioStatusCode = req.body?.audioStatusCode ? String(req.body.audioStatusCode).trim() : undefined;
      const proposedPointsInput =
        req.body?.proposedPoints !== undefined && req.body?.proposedPoints !== null && req.body?.proposedPoints !== ''
          ? Math.max(0, Math.min(500, Math.round(Number(req.body.proposedPoints))))
          : undefined;

      if (reason.length < 5) {
        return res.status(400).json({ error: 'Provide a documented reason (minimum 5 characters) to override identification.' });
      }

      const updated = await db.transaction(async tx => {
        const [contrib] = await tx
          .select()
          .from(contributions)
          .where(eq(contributions.id, contributionId))
          .limit(1);
        if (!contrib) throw Object.assign(new Error('Contribution not found.'), { status: 404 });

        const autoJson = { ...(contrib.autoVerificationJson as any) };
        const threeType = { ...(autoJson.threeTypeIdentification || {}) };

        if (wordStatusCode && threeType.wordResult) {
          threeType.wordResult = { ...threeType.wordResult, statusCode: wordStatusCode, overriddenByAdmin: true };
        }
        if (sentenceStatusCode && threeType.sentenceResult) {
          threeType.sentenceResult = { ...threeType.sentenceResult, statusCode: sentenceStatusCode, overriddenByAdmin: true };
        }
        if (audioStatusCode && threeType.audioResult) {
          threeType.audioResult = { ...threeType.audioResult, statusCode: audioStatusCode, overriddenByAdmin: true };
        }
        if (threeType.decision) {
          const parts: string[] = [];
          if (wordStatusCode || threeType.wordResult?.statusCode) {
            if (threeType.sentenceResult?.matchedSentence || (contrib.sentenceText && contrib.sentenceText.trim().length > 0)) {
              parts.push(sentenceStatusCode || threeType.sentenceResult?.statusCode || 'NEW_SENTENCE');
            } else {
              parts.push(wordStatusCode || threeType.wordResult?.statusCode || 'NEW_WORD');
            }
          } else if (sentenceStatusCode || threeType.sentenceResult?.statusCode) {
            parts.push(sentenceStatusCode || threeType.sentenceResult?.statusCode);
          }
          if (audioStatusCode || threeType.audioResult?.statusCode) {
            parts.push(audioStatusCode || threeType.audioResult?.statusCode);
          }
          threeType.decision = {
            ...threeType.decision,
            combinedStatus: parts.length ? parts.join(' + ') : threeType.decision.combinedStatus,
            detectedCategory: detectedContributionType || threeType.decision.detectedCategory,
            proposedRewardPoints: proposedPointsInput ?? threeType.decision.proposedRewardPoints,
            overriddenByAdmin: true,
          };
        }

        autoJson.threeTypeIdentification = threeType;

        const nextProposedPoints = proposedPointsInput ?? contrib.proposedPoints;

        // Keep pending wallet points synced if still pending
        if (contrib.status === 'pending' && proposedPointsInput !== undefined && proposedPointsInput !== contrib.assignedPoints) {
          const [ptsWallet] = await tx
            .select()
            .from(userPointsWallets)
            .where(eq(userPointsWallets.userId, contrib.userId))
            .limit(1);
          if (ptsWallet) {
            const delta = proposedPointsInput - contrib.assignedPoints;
            await tx
              .update(userPointsWallets)
              .set({
                pendingPoints: Math.max(0, ptsWallet.pendingPoints + delta),
                updatedAt: new Date(),
              })
              .where(eq(userPointsWallets.id, ptsWallet.id));
            await tx.insert(pointsTransactions).values({
              userId: contrib.userId,
              walletId: ptsWallet.id,
              contributionId: contrib.id,
              txType: delta >= 0 ? 'credit_pending' : 'reject_pending',
              pointsDelta: delta,
              balanceAfterApproved: ptsWallet.approvedPoints,
              idempotencyKey: `override:${contrib.id}:${Date.now()}`,
              reason: `Admin identification override: ${reason}`,
              actorUserId: actor.dbUser.id,
            });
          }
        }

        const [saved] = await tx
          .update(contributions)
          .set({
            detectedContributionType: detectedContributionType || contrib.detectedContributionType,
            classificationStatus: 'admin_overridden',
            classificationOverrideBy: actor.dbUser.id,
            classificationOverrideReason: reason,
            proposedPoints: nextProposedPoints,
            assignedPoints: contrib.status === 'pending' ? nextProposedPoints : contrib.assignedPoints,
            autoVerificationJson: autoJson,
            updatedAt: new Date(),
          })
          .where(eq(contributions.id, contrib.id))
          .returning();

        await tx.insert(rewardAuditLogs).values({
          actorUserId: actor.dbUser.id,
          actorEmail: actor.dbUser.email,
          actorRole: actor.role,
          action: 'IDENTIFICATION_OVERRIDDEN',
          entityType: 'contribution',
          entityId: contrib.contributionCode,
          details: `Overrode classification (type=${saved.detectedContributionType}, word=${wordStatusCode || 'unchanged'}, sent=${sentenceStatusCode || 'unchanged'}, audio=${audioStatusCode || 'unchanged'}, pts=${nextProposedPoints}). Reason: ${reason}`,
          pointsDelta: 0,
        });

        return saved;
      });

      res.json({ success: true, contribution: updated });
    } catch (err: any) {
      console.error('[Rewards:override-classification]', err);
      res.status(err?.status || 500).json({ error: err?.message || 'Failed to override classification.' });
    }
  });

  // Admin: Configure Points Rules & Conversion Settings
  router.patch('/rewards/admin/rules', async (req: AuthRequest, res: Response) => {
    try {
      const actor = await requireAuthActor(req, res, 'administrator');
      if (!actor) return;

      const { ruleKey, basePoints, audioBonusPoints, qualityBonusPoints, isActive, globalConfig } = req.body || {};

      if (ruleKey) {
        await db
          .update(contributionPointsRules)
          .set({
            basePoints: Math.max(0, Math.round(Number(basePoints ?? 10))),
            audioBonusPoints: Math.max(0, Math.round(Number(audioBonusPoints ?? 0))),
            qualityBonusPoints: Math.max(0, Math.round(Number(qualityBonusPoints ?? 0))),
            isActive: Boolean(isActive ?? true),
            updatedBy: actor.dbUser.id,
            updatedAt: new Date(),
          })
          .where(eq(contributionPointsRules.ruleKey, String(ruleKey)));
      }

      if (globalConfig) {
        await db.update(contributionPointsRules).set({
          pointToInrRate: Math.max(0.01, Number(globalConfig.pointToInrRate ?? 0.1)),
          minRedemptionPoints: Math.max(10, Math.round(Number(globalConfig.minRedemptionPoints ?? 100))),
          minWithdrawalInr: Math.max(1, Number(globalConfig.minWithdrawalInr ?? 10)),
          maxDailyRewardPoints: Math.max(10, Math.round(Number(globalConfig.maxDailyRewardPoints ?? 300))),
          maxMonthlyRewardPoints: Math.max(50, Math.round(Number(globalConfig.maxMonthlyRewardPoints ?? 3000))),
          dailySubmissionLimit: Math.max(1, Math.round(Number(globalConfig.dailySubmissionLimit ?? 30))),
          eligibilityNote: String(globalConfig.eligibilityNote || 'Verified registered contributors.'),
          expiryDays:
            globalConfig.expiryDays === null || globalConfig.expiryDays === ''
              ? null
              : Math.max(7, Math.round(Number(globalConfig.expiryDays))),
          monthlyBudgetCapInr: Math.max(100, Number(globalConfig.monthlyBudgetCapInr ?? 25000)),
          updatedBy: actor.dbUser.id,
          updatedAt: new Date(),
        });
      }

      await db.insert(rewardAuditLogs).values({
        actorUserId: actor.dbUser.id,
        actorEmail: actor.dbUser.email,
        actorRole: actor.role,
        action: 'POINTS_RULES_UPDATED',
        entityType: 'contribution_points_rules',
        entityId: String(ruleKey || 'global_policy'),
        details: `Updated reward rules / conversion rate settings.`,
      });

      const updated = await getActiveBudgetAndGlobalSettings();
      res.json({ success: true, ...updated });
    } catch (err) {
      console.error('[Rewards:rules]', err);
      res.status(500).json({ error: 'Failed to update reward rules.' });
    }
  });

  // Admin: Manual Reward Reversal with Documented Reason
  router.post('/rewards/admin/points/reverse', async (req: AuthRequest, res: Response) => {
    try {
      const actor = await requireAuthActor(req, res, 'administrator');
      if (!actor) return;

      const targetUserId = Number(req.body?.userId);
      const points = Math.floor(Number(req.body?.points || 0));
      const reason = String(req.body?.reason || '').trim();

      if (!Number.isInteger(targetUserId) || points <= 0 || reason.length < 5) {
        return res.status(400).json({ error: 'Specify user, positive points amount, and documented reason (min 5 chars).' });
      }

      const out = await db.transaction(async tx => {
        await ensureUserWallets(targetUserId);
        const [wallet] = await tx
          .select()
          .from(userPointsWallets)
          .where(eq(userPointsWallets.userId, targetUserId))
          .limit(1);

        const deduct = Math.min(wallet.approvedPoints, points);
        if (deduct <= 0) {
          throw Object.assign(new Error('Target user has 0 approved points available to reverse.'), { status: 400 });
        }

        const nextApproved = wallet.approvedPoints - deduct;
        const [updated] = await tx
          .update(userPointsWallets)
          .set({
            approvedPoints: nextApproved,
            reversedPoints: wallet.reversedPoints + deduct,
            updatedAt: new Date(),
          })
          .where(eq(userPointsWallets.id, wallet.id))
          .returning();

        await tx.insert(pointsTransactions).values({
          userId: targetUserId,
          walletId: wallet.id,
          txType: 'manual_reversal',
          pointsDelta: -deduct,
          balanceAfterApproved: nextApproved,
          idempotencyKey: `reverse:${targetUserId}:${Date.now()}`,
          reason: `Admin manual reversal: ${reason}`,
          actorUserId: actor.dbUser.id,
        });

        await tx.insert(rewardAuditLogs).values({
          actorUserId: actor.dbUser.id,
          actorEmail: actor.dbUser.email,
          actorRole: actor.role,
          action: 'MANUAL_REWARD_REVERSAL',
          entityType: 'user_points_wallet',
          entityId: wallet.id,
          details: `Reversed ${deduct} approved points for user #${targetUserId}. Reason: ${reason}`,
          pointsDelta: -deduct,
        });

        return updated;
      });

      res.json({ success: true, wallet: out });
    } catch (err: any) {
      res.status(err?.status || 500).json({ error: err?.message || 'Reward reversal failed.' });
    }
  });

  // Admin: Budget Adjustment (Requires explicit confirmation)
  router.post('/rewards/admin/budget/adjust', async (req: AuthRequest, res: Response) => {
    try {
      const actor = await requireAuthActor(req, res, 'administrator');
      if (!actor) return;

      const deltaInr = Number(req.body?.deltaInr || 0);
      const note = String(req.body?.note || '').trim();
      const confirmed = Boolean(req.body?.confirmAdjustment);

      if (!confirmed || !Number.isFinite(deltaInr) || deltaInr === 0 || note.length < 4) {
        return res.status(400).json({ error: 'Financial budget adjustment requires confirmation, non-zero INR delta, and audit note.' });
      }

      const [budget] = await db.select().from(rewardBudget).orderBy(desc(rewardBudget.updatedAt)).limit(1);
      if (!budget) return res.status(404).json({ error: 'Reward budget record not found.' });

      const nextAvail = Number((budget.availableBudgetInr + deltaInr).toFixed(2));
      const nextAllocated = Number((budget.totalAllocatedInr + deltaInr).toFixed(2));
      if (nextAvail < 0 || nextAllocated < 0) {
        return res.status(400).json({ error: 'Adjustment would result in a negative budget pool.' });
      }

      const [updated] = await db
        .update(rewardBudget)
        .set({
          totalAllocatedInr: nextAllocated,
          availableBudgetInr: nextAvail,
          notes: note,
          updatedBy: actor.dbUser.id,
          updatedAt: new Date(),
        })
        .where(eq(rewardBudget.id, budget.id))
        .returning();

      await db.insert(rewardAuditLogs).values({
        actorUserId: actor.dbUser.id,
        actorEmail: actor.dbUser.email,
        actorRole: actor.role,
        action: 'REWARD_BUDGET_ADJUSTED',
        entityType: 'reward_budget',
        entityId: budget.budgetCode,
        details: `Adjusted reward pool by ₹${deltaInr.toFixed(2)} (available: ₹${nextAvail.toFixed(2)}). Note: ${note}`,
        financialDeltaInr: deltaInr,
      });

      res.json({ success: true, budget: updated });
    } catch (err) {
      console.error('[Rewards:budget]', err);
      res.status(500).json({ error: 'Failed to adjust reward budget.' });
    }
  });

  // Admin: Withdrawal & Manual UPI Payout Lifecycle
  router.post('/rewards/admin/withdrawals/:id/status', async (req: AuthRequest, res: Response) => {
    try {
      const actor = await requireAuthActor(req, res, 'administrator');
      if (!actor) return;

      const withdrawalId = String(req.params.id || '');
      const nextStatus = String(req.body?.status || '') as PayoutStatus;
      const complianceVerified = Boolean(req.body?.complianceVerified);
      const paymentReference = String(req.body?.paymentReference || '').trim();
      const adminNote = String(req.body?.adminNote || '').trim();

      const out = await db.transaction(async tx => {
        const [wd] = await tx
          .select()
          .from(withdrawalRequests)
          .where(eq(withdrawalRequests.id, withdrawalId))
          .limit(1);
        if (!wd) throw Object.assign(new Error('Withdrawal request not found.'), { status: 404 });

        const effectiveCompliance = complianceVerified || wd.complianceVerified;
        const check = validatePayoutTransition({
          currentStatus: wd.status as PayoutStatus,
          nextStatus,
          complianceVerified: effectiveCompliance,
          paymentReference,
        });
        if (!check.ok) throw Object.assign(new Error(check.reason), { status: 400 });

        const [cashWallet] = await tx
          .select()
          .from(cashRewardWallets)
          .where(eq(cashRewardWallets.userId, wd.userId))
          .limit(1);
        const [budget] = await tx.select().from(rewardBudget).orderBy(desc(rewardBudget.updatedAt)).limit(1);

        const [updatedWd] = await tx
          .update(withdrawalRequests)
          .set({
            status: nextStatus,
            complianceVerified: effectiveCompliance,
            paymentReference: paymentReference || wd.paymentReference,
            adminNote: adminNote || wd.adminNote,
            reviewedBy: actor.dbUser.id,
            reviewedAt: new Date(),
            paidAt: nextStatus === 'paid' ? new Date() : wd.paidAt,
            updatedAt: new Date(),
          })
          .where(eq(withdrawalRequests.id, wd.id))
          .returning();

        if (nextStatus === 'paid' && cashWallet) {
          await tx
            .update(cashRewardWallets)
            .set({
              lockedWithdrawalInr: Math.max(0, Number((cashWallet.lockedWithdrawalInr - wd.amountInr).toFixed(2))),
              totalPaidInr: Number((cashWallet.totalPaidInr + wd.amountInr).toFixed(2)),
              payoutVerified: true,
              updatedAt: new Date(),
            })
            .where(eq(cashRewardWallets.id, cashWallet.id));

          await tx.insert(payoutRecords).values({
            withdrawalRequestId: wd.id,
            userId: wd.userId,
            amountInr: wd.amountInr,
            payoutChannel: 'manual_admin_upi',
            paymentReference,
            status: 'paid',
            receiptNote: adminNote || 'Verified manual UPI payout executed.',
            executedBy: actor.dbUser.id,
          });

          await tx.insert(cashRewardTransactions).values({
            userId: wd.userId,
            walletId: cashWallet.id,
            txType: 'withdrawal_paid',
            amountInr: -wd.amountInr,
            balanceAfterInr: cashWallet.availableBalanceInr,
            idempotencyKey: `paid:${wd.id}`,
            referenceCode: paymentReference,
            note: `UPI payout completed (${wd.requestCode}) ref ${paymentReference}`,
            actorUserId: actor.dbUser.id,
          });

          if (budget) {
            await tx
              .update(rewardBudget)
              .set({
                approvedUnpaidInr: Math.max(0, Number((budget.approvedUnpaidInr - wd.amountInr).toFixed(2))),
                totalPaidInr: Number((budget.totalPaidInr + wd.amountInr).toFixed(2)),
                monthlySpentInr: Number((budget.monthlySpentInr + wd.amountInr).toFixed(2)),
                updatedAt: new Date(),
              })
              .where(eq(rewardBudget.id, budget.id));
          }
        } else if ((nextStatus === 'rejected' || nextStatus === 'failed') && cashWallet) {
          const refundedAvail = Number((cashWallet.availableBalanceInr + wd.amountInr).toFixed(2));
          await tx
            .update(cashRewardWallets)
            .set({
              availableBalanceInr: refundedAvail,
              lockedWithdrawalInr: Math.max(0, Number((cashWallet.lockedWithdrawalInr - wd.amountInr).toFixed(2))),
              updatedAt: new Date(),
            })
            .where(eq(cashRewardWallets.id, cashWallet.id));

          await tx.insert(cashRewardTransactions).values({
            userId: wd.userId,
            walletId: cashWallet.id,
            txType: 'withdrawal_refund',
            amountInr: wd.amountInr,
            balanceAfterInr: refundedAvail,
            idempotencyKey: `refund:${wd.id}:${nextStatus}`,
            referenceCode: wd.requestCode,
            note: `Refunded locked balance (${nextStatus}): ${adminNote || 'Returned to available balance'}`,
            actorUserId: actor.dbUser.id,
          });

          if (budget) {
            await tx
              .update(rewardBudget)
              .set({
                availableBudgetInr: Number((budget.availableBudgetInr + wd.amountInr).toFixed(2)),
                approvedUnpaidInr: Math.max(0, Number((budget.approvedUnpaidInr - wd.amountInr).toFixed(2))),
                updatedAt: new Date(),
              })
              .where(eq(rewardBudget.id, budget.id));
          }
        }

        await tx.insert(rewardAuditLogs).values({
          actorUserId: actor.dbUser.id,
          actorEmail: actor.dbUser.email,
          actorRole: actor.role,
          action: `PAYOUT_${nextStatus.toUpperCase()}`,
          entityType: 'withdrawal_request',
          entityId: wd.requestCode,
          details: `Transitioned ${wd.requestCode} (₹${wd.amountInr.toFixed(2)}) -> ${nextStatus}. Ref: ${paymentReference || 'N/A'}. ${adminNote}`,
          financialDeltaInr: nextStatus === 'paid' ? -wd.amountInr : 0,
        });

        return updatedWd;
      });

      res.json({
        success: true,
        withdrawal: {
          id: out.id,
          requestCode: out.requestCode,
          status: out.status,
          paymentReference: out.paymentReference,
          complianceVerified: out.complianceVerified,
          adminNote: out.adminNote,
        },
      });
    } catch (err: any) {
      res.status(err?.status || 500).json({ error: err?.message || 'Failed to update payout status.' });
    }
  });

  // Admin: Authenticated Payout Destination Verification Lookup (Audit-Logged)
  router.get('/rewards/admin/withdrawals/:id/upi-verify', async (req: AuthRequest, res: Response) => {
    try {
      const actor = await requireAuthActor(req, res, 'administrator');
      if (!actor) return;

      const withdrawalId = String(req.params.id || '');
      const [wd] = await db
        .select()
        .from(withdrawalRequests)
        .where(eq(withdrawalRequests.id, withdrawalId))
        .limit(1);
      if (!wd) return res.status(404).json({ error: 'Withdrawal request not found.' });

      await db.insert(rewardAuditLogs).values({
        actorUserId: actor.dbUser.id,
        actorEmail: actor.dbUser.email,
        actorRole: actor.role,
        action: 'ADMIN_VIEWED_PAYOUT_UPI',
        entityType: 'withdrawal_request',
        entityId: wd.requestCode,
        details: `Administrator inspected verified UPI destination for manual payout execution.`,
      });

      res.json({
        requestCode: wd.requestCode,
        upiId: wd.upiIdSnapshotProtected,
        upiIdMasked: wd.upiIdSnapshotMasked,
      });
    } catch {
      res.status(500).json({ error: 'Failed to retrieve payout destination.' });
    }
  });

  // Admin: Fraud Flag Resolution
  router.patch('/rewards/admin/fraud/:id', async (req: AuthRequest, res: Response) => {
    try {
      const actor = await requireAuthActor(req, res, 'reviewer');
      if (!actor) return;

      const id = String(req.params.id || '');
      const status = String(req.body?.status || 'dismissed');
      const resolvedNote = String(req.body?.resolvedNote || 'Reviewed by moderation team.').trim();
      if (!['dismissed', 'action_taken'].includes(status)) {
        return res.status(400).json({ error: 'Invalid fraud resolution status.' });
      }

      const [updated] = await db
        .update(fraudFlags)
        .set({
          status,
          resolvedNote,
          resolvedBy: actor.dbUser.id,
          resolvedAt: new Date(),
        })
        .where(eq(fraudFlags.id, id))
        .returning();
      if (!updated) return res.status(404).json({ error: 'Fraud flag not found.' });

      await db.insert(rewardAuditLogs).values({
        actorUserId: actor.dbUser.id,
        actorEmail: actor.dbUser.email,
        actorRole: actor.role,
        action: 'FRAUD_FLAG_RESOLVED',
        entityType: 'fraud_flag',
        entityId: id,
        details: `Status: ${status}. Note: ${resolvedNote}`,
      });

      res.json({ success: true, flag: updated });
    } catch {
      res.status(500).json({ error: 'Failed to resolve fraud flag.' });
    }
  });

  // Super Admin: Assign Role (contributor | reviewer | administrator | super_administrator)
  router.patch('/rewards/admin/users/:userId/role', async (req: AuthRequest, res: Response) => {
    try {
      const actor = await requireAuthActor(req, res, 'super_administrator');
      if (!actor) return;

      const targetUserId = Number(req.params.userId);
      const role = String(req.body?.role || '') as StudioRole;
      if (!Number.isInteger(targetUserId) || !['contributor', 'reviewer', 'administrator', 'super_administrator'].includes(role)) {
        return res.status(400).json({ error: 'Invalid user ID or role.' });
      }

      await db
        .insert(userRoles)
        .values({ userId: targetUserId, role, grantedBy: actor.dbUser.id })
        .onConflictDoNothing();

      await db.insert(rewardAuditLogs).values({
        actorUserId: actor.dbUser.id,
        actorEmail: actor.dbUser.email,
        actorRole: actor.role,
        action: 'ROLE_GRANTED',
        entityType: 'user',
        entityId: String(targetUserId),
        details: `Granted role "${role}" to user #${targetUserId}.`,
      });

      res.json({ success: true, userId: targetUserId, role });
    } catch {
      res.status(500).json({ error: 'Failed to update user role.' });
    }
  });

  // Admin: Export Reward & Financial Summary Report (JSON / CSV)
  router.get('/rewards/admin/reports/export', async (req: AuthRequest, res: Response) => {
    try {
      const actor = await requireAuthActor(req, res, 'administrator');
      if (!actor) return;

      const format = String(req.query.format || 'json');
      const payouts = await db.select().from(payoutRecords).orderBy(desc(payoutRecords.executedAt));
      const [budget] = await db.select().from(rewardBudget).orderBy(desc(rewardBudget.updatedAt)).limit(1);

      if (format === 'csv') {
        const header = 'payout_id,withdrawal_request_id,user_id,amount_inr,channel,payment_reference,status,executed_at\n';
        const rows = payouts
          .map(
            p =>
              `${p.id},${p.withdrawalRequestId},${p.userId},${p.amountInr},${p.payoutChannel},"${p.paymentReference}",${p.status},${p.executedAt.toISOString()}`
          )
          .join('\n');
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="sayol-reward-payouts-report.csv"');
        return res.send(header + rows);
      }

      res.json({
        exportedAt: new Date().toISOString(),
        budget,
        payoutsCount: payouts.length,
        payouts,
      });
    } catch {
      res.status(500).json({ error: 'Failed to export reward report.' });
    }
  });

  return router;
}
