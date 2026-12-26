/**
 * SAYOL AI – PostgreSQL Query Layer for Voice & Dataset Studio
 * Uses Drizzle ORM type-safe queries, atomic upserts, soft-delete guards,
 * and sanitized error handling (never leaks schema internals).
 */

import crypto from 'crypto';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  users,
  userRoles,
  dictionaryEntries,
  dictionaryVariants,
  pronunciationRecords,
  speakers,
  audioContributions,
  audioConsentRecords,
  datasetVersions,
  datasetItems,
  datasetQualityChecks,
  trainingProjects,
  trainingJobs,
  trainingLogs,
  modelRegistry,
  modelEvaluations,
  modelDeployments,
  usageLogs,
  moderationHistory,
  auditLogs,
  audioStorageVariants,
  audioProcessingJobs,
} from './schema.ts';
import type { DictionaryEntry } from '../types/index.ts';
import { generateIPA } from '../utils/linguistics.ts';
import { normalizeManipuriText } from '../utils/knowledgeEngine.ts';
import type { StudioRole } from '../middleware/auth.ts';

function wrapDbError(context: string, error: unknown): never {
  console.error(`[DB:${context}]`, error);
  throw new Error('Database operation failed. Please try again later.', { cause: error });
}

export async function getOrCreateDbUser(uid: string, email: string, displayName?: string) {
  try {
    const cleanEmail = email.trim().toLowerCase();
    const rows = await db
      .insert(users)
      .values({
        uid,
        email: cleanEmail,
        displayName: displayName?.trim() || cleanEmail.split('@')[0],
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email: cleanEmail, updatedAt: new Date() },
      })
      .returning();
    const user = rows[0];
    // Ensure default role exists
    await db
      .insert(userRoles)
      .values({ userId: user.id, role: 'contributor' })
      .onConflictDoNothing();

    if (cleanEmail === 'datamousham@gmail.com') {
      for (const adminRole of ['administrator', 'super_administrator', 'reviewer', 'dataset_manager', 'ml_engineer']) {
        await db
          .insert(userRoles)
          .values({ userId: user.id, role: adminRole })
          .onConflictDoNothing();
      }
    }

    return user;
  } catch (err) {
    wrapDbError('getOrCreateDbUser', err);
  }
}

export async function getUserPrimaryRole(userId: number): Promise<StudioRole> {
  try {
    const roles = await db.select().from(userRoles).where(eq(userRoles.userId, userId));
    const priority: StudioRole[] = [
      'super_administrator',
      'administrator',
      'ml_engineer',
      'dataset_manager',
      'reviewer',
      'contributor',
    ];
    for (const p of priority) {
      if (roles.some(r => r.role === p)) return p;
    }
    return 'contributor';
  } catch (err) {
    wrapDbError('getUserPrimaryRole', err);
  }
}

/**
 * Idempotent baseline seeding invoked lazily by API handlers only if
 * dictionary_entries / speakers / model_registry are empty.
 */
let _seedPromise: Promise<void> | null = null;

export async function ensureStudioSeeded(initialDict: DictionaryEntry[]) {
  if (_seedPromise) return _seedPromise;
  _seedPromise = (async () => {
    try {
      const existingModels = await db.select({ id: modelRegistry.id }).from(modelRegistry).limit(1);
      const existingDict = await db.select({ id: dictionaryEntries.id }).from(dictionaryEntries).limit(1);

      if (existingDict.length === 0) {
        for (const entry of initialDict) {
          const inserted = await db
            .insert(dictionaryEntries)
            .values({
              entryCode: entry.id,
              wordEnglish: entry.wordEnglish,
              wordRomanized: entry.wordRomanized,
              wordMeitei: entry.wordMeitei,
              meaning: entry.meaning || entry.definition,
              partOfSpeech: entry.partOfSpeech,
              category: entry.category,
              dialect: entry.dialect,
              exampleSentences: entry.examples || [],
              status: entry.status === 'published' ? 'published' : 'pending_review',
              version: 1,
            })
            .onConflictDoNothing()
            .returning();

          const dbEntry = inserted[0];
          if (dbEntry) {
            for (const alt of entry.alternativeSpellings || []) {
              await db.insert(dictionaryVariants).values({
                entryId: dbEntry.id,
                variantText: alt,
                script: 'romanized',
                dialect: entry.dialect,
                isCanonical: false,
                status: 'approved',
              });
            }
            await db.insert(pronunciationRecords).values({
              entryId: dbEntry.id,
              ipa: entry.ipa || generateIPA(entry.wordRomanized),
              dialect: entry.dialect,
              audioStorageKey: entry.audioUrl ? `approved/dict/${entry.id}.wav` : null,
              status: 'approved',
            });
          }
        }
      }

      if (existingModels.length === 0) {
        const defaultSpeakers = [
          { speakerCode: 'SPK-1001', dialect: 'Imphal Central Standard', ageRange: '25-34', region: 'Imphal East' },
          { speakerCode: 'SPK-1002', dialect: 'Thoubal Variety', ageRange: '35-44', region: 'Thoubal' },
          { speakerCode: 'SPK-1003', dialect: 'Bishnupur Variety', ageRange: '18-24', region: 'Bishnupur' },
          { speakerCode: 'SPK-1004', dialect: 'Imphal Central Standard', ageRange: '45-54', region: 'Imphal West' },
        ];
        const insertedSpeakers: number[] = [];
        for (const s of defaultSpeakers) {
          const row = await db
            .insert(speakers)
            .values({ ...s, voiceCloningConsented: false })
            .onConflictDoNothing()
            .returning();
          if (row[0]) insertedSpeakers.push(row[0].id);
        }

        const allSpks =
          insertedSpeakers.length > 0
            ? insertedSpeakers
            : (await db.select({ id: speakers.id }).from(speakers)).map(r => r.id);

        if (allSpks.length > 0) {
          const seedAudio = [
            {
              code: 'AUD-0001',
              spkIdx: 0,
              type: 'word',
              text: 'Khurumjari',
              rom: 'Khurumjari',
              mayek: 'ꯈꯨꯔꯨꯝꯖꯔꯤ',
              script: 'romanized',
              dialect: 'Imphal Central Standard',
              env: 'studio',
              dur: 1.6,
              status: 'approved',
              train: true,
              exportOk: true,
            },
            {
              code: 'AUD-0002',
              spkIdx: 1,
              type: 'sentence',
              text: 'Eikhoi Manipurda leijei',
              rom: 'Eikhoi Manipurda leijei',
              mayek: 'ꯑꯩꯈꯣꯏ ꯃꯅꯤꯄꯨꯔꯗ ꯂꯩꯖꯩ',
              script: 'romanized',
              dialect: 'Thoubal Variety',
              env: 'quiet_indoor',
              dur: 2.8,
              status: 'approved',
              train: true,
              exportOk: true,
            },
            {
              code: 'AUD-0003',
              spkIdx: 2,
              type: 'phrase',
              text: 'ꯊꯥꯒꯠꯆꯔꯤ',
              rom: 'Thagatchari',
              mayek: 'ꯊꯥꯒꯠꯆꯔꯤ',
              script: 'meitei_mayek',
              dialect: 'Bishnupur Variety',
              env: 'quiet_indoor',
              dur: 1.9,
              status: 'approved',
              train: true,
              exportOk: false, // Explicitly demonstrates consent separation
            },
            {
              code: 'AUD-0004',
              spkIdx: 3,
              type: 'reading_passage',
              text: 'Loktak pat ashi Manipurgi khwaidagi chaoba patni.',
              rom: 'Loktak pat ashi Manipurgi khwaidagi chaoba patni.',
              mayek: 'ꯂꯣꯛꯇꯥꯛ ꯄꯥꯠ ꯑꯁꯤ ꯃꯅꯤꯄꯨꯔꯒꯤ ꯈ꯭ꯋꯥꯏꯗꯒꯤ ꯆꯥꯎꯕ ꯄꯥꯠꯅꯤ',
              script: 'romanized',
              dialect: 'Imphal Central Standard',
              env: 'studio',
              dur: 5.4,
              status: 'pending_review',
              train: false,
              exportOk: false,
            },
          ];

          for (const a of seedAudio) {
            const spkId = allSpks[a.spkIdx % allSpks.length];
            const hash = crypto.createHash('sha256').update(a.code).digest('hex');
            const cRows = await db
              .insert(audioContributions)
              .values({
                contributionCode: a.code,
                speakerId: spkId,
                contributionType: a.type,
                transcriptText: a.text,
                normalizedText: normalizeManipuriText(a.text),
                romanizedEquivalent: a.rom,
                meiteiEquivalent: a.mayek,
                script: a.script,
                recordingLanguage: 'Manipuri',
                dialect: a.dialect,
                environment: a.env,
                mimeType: 'audio/wav',
                fileSizeBytes: Math.round(a.dur * 32000),
                durationSeconds: a.dur,
                sampleRateHz: 16000,
                audioSha256: hash,
                status: a.status,
                recordingDate: '2026-02-18',
              })
              .onConflictDoNothing()
              .returning();

            const contrib = cRows[0];
            if (contrib) {
              await db
                .insert(audioConsentRecords)
                .values({
                  contributionId: contrib.id,
                  speakerId: spkId,
                  publicDictionaryDisplay: true,
                  publicAudioPlayback: true,
                  aiModelTraining: a.train,
                  datasetExportRedistribution: a.exportOk,
                  voiceCloningExplicit: false,
                  licenseCode: 'CC-BY-4.0',
                })
                .onConflictDoNothing();

              await db.insert(datasetQualityChecks).values({
                contributionId: contrib.id,
                isDuplicate: false,
                silenceRatio: a.env === 'studio' ? 0.14 : 0.24,
                clippingDetected: false,
                noiseFloorDb: a.env === 'studio' ? -54 : -41,
                durationValid: true,
                alignmentScore: a.status === 'approved' ? 0.94 : 0.81,
                overallScore: a.env === 'studio' ? 95 : 88,
                malwareScanStatus: 'clean',
                notes: 'Automated baseline signal inspection passed.',
              });
            }
          }
        }

        // Seed baseline dataset version
        const dsRows = await db
          .insert(datasetVersions)
          .values({
            name: 'SAYOL-Manipuri-Core',
            version: 'DS-v1.0.0',
            taskType: 'STT',
            description: 'Approved and AI-training-consented Manipuri recordings with speaker separation.',
            licenseCode: 'CC-BY-4.0',
            totalItems: 3,
            totalDurationSeconds: 6.3,
            speakerCount: 3,
            qualityScore: 91.5,
            trainCount: 2,
            valCount: 0,
            testCount: 1,
            speakerSeparated: true,
            status: 'approved',
          })
          .onConflictDoNothing()
          .returning();

        const dsId = dsRows[0]?.id ?? null;

        // Seed honest model registry entries
        await db
          .insert(modelRegistry)
          .values([
            {
              modelCode: 'mdl_tts_preview',
              name: 'SAYOL Formant Preview',
              version: '0.9.0',
              taskType: 'TTS',
              adapterKey: 'sayol_phonetic_preview',
              supportedScripts: ['romanized', 'meitei_mayek'],
              supportedDialects: ['Imphal Central Standard'],
              supportedStyles: ['natural', 'calm', 'serious'],
              datasetVersionId: dsId,
              status: 'deployed',
              metricsSummary: {},
              endpointUrl: '/api/tts/generate',
            },
            {
              modelCode: 'mdl_tts_vits_candidate',
              name: 'SAYOL Manipuri VITS (Worker Required)',
              version: '0.1.0-alpha',
              taskType: 'TTS',
              adapterKey: 'sayol_vits_fastapi',
              supportedScripts: ['romanized', 'meitei_mayek'],
              supportedDialects: ['Imphal Central Standard', 'Thoubal Variety'],
              supportedStyles: ['natural', 'happy', 'sad', 'excited', 'calm', 'serious', 'storytelling'],
              datasetVersionId: dsId,
              status: 'candidate',
              metricsSummary: {},
              endpointUrl: null,
            },
            {
              modelCode: 'mdl_stt_whisper_candidate',
              name: 'SAYOL Whisper-Manipuri (Worker Required)',
              version: '0.1.0-alpha',
              taskType: 'STT',
              adapterKey: 'sayol_whisper_fastapi',
              supportedScripts: ['romanized', 'meitei_mayek'],
              supportedDialects: ['Imphal Central Standard', 'Thoubal Variety', 'Bishnupur Variety'],
              supportedStyles: ['natural'],
              datasetVersionId: dsId,
              status: 'candidate',
              metricsSummary: {},
              endpointUrl: null,
            },
          ])
          .onConflictDoNothing();

        await db.insert(auditLogs).values({
          actorEmail: 'system@sayol.ai',
          action: 'STUDIO_SCHEMA_BOOTSTRAP',
          entityType: 'System',
          entityId: 'voice_dataset_studio',
          details: 'Initialized baseline Manipuri studio speakers, consented audio samples, and model adapters in PostgreSQL.',
          ipAddress: '127.0.0.1',
        });
      }

      // Ensure baseline dataset DS-v1.0.0 has its speaker-separated dataset_items linked
      const [coreDs] = await db
        .select({ id: datasetVersions.id })
        .from(datasetVersions)
        .where(eq(datasetVersions.version, 'DS-v1.0.0'))
        .limit(1);
      if (coreDs) {
        const existingItems = await db
          .select({ id: datasetItems.id })
          .from(datasetItems)
          .where(eq(datasetItems.datasetVersionId, coreDs.id))
          .limit(1);
        if (existingItems.length === 0) {
          const splitPlan: Array<{ code: string; split: string }> = [
            { code: 'AUD-0001', split: 'train' },
            { code: 'AUD-0002', split: 'train' },
            { code: 'AUD-0003', split: 'test' },
          ];
          for (const item of splitPlan) {
            const [c] = await db
              .select({ id: audioContributions.id, speakerId: audioContributions.speakerId })
              .from(audioContributions)
              .where(eq(audioContributions.contributionCode, item.code))
              .limit(1);
            if (c) {
              await db
                .insert(datasetItems)
                .values({
                  datasetVersionId: coreDs.id,
                  contributionId: c.id,
                  speakerId: c.speakerId,
                  split: item.split,
                  alignmentStatus: 'verified',
                  included: true,
                })
                .onConflictDoNothing();
            }
          }
        }
      }
    } catch (err) {
      console.error('Studio seed error:', err);
      _seedPromise = null;
    }
  })();
  return _seedPromise;
}

export async function logUsage(params: {
  requestId: string;
  endpoint: string;
  method: string;
  statusCode: number;
  latencyMs: number;
  taskType?: string;
  userId?: number;
  metadata?: Record<string, unknown>;
}) {
  try {
    await db.insert(usageLogs).values({
      requestId: params.requestId,
      endpoint: params.endpoint,
      method: params.method,
      statusCode: params.statusCode,
      latencyMs: Math.max(1, Math.round(params.latencyMs)),
      taskType: params.taskType,
      userId: params.userId,
      metadata: params.metadata,
    });
  } catch (err) {
    console.error('[DB:logUsage]', err);
  }
}

export async function writeAuditLog(params: {
  userId?: number;
  actorEmail?: string;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
  ipAddress?: string;
}) {
  try {
    await db.insert(auditLogs).values({
      userId: params.userId,
      actorEmail: params.actorEmail || 'studio@sayol.ai',
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      details: params.details,
      ipAddress: params.ipAddress || '127.0.0.1',
    });
  } catch (err) {
    console.error('[DB:writeAuditLog]', err);
  }
}

export async function getStudioOverviewStats() {
  try {
    const [dictCount] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(dictionaryEntries)
      .where(and(eq(dictionaryEntries.status, 'published'), isNull(dictionaryEntries.deletedAt)));

    const [approvedAudio] = await db
      .select({
        count: sql<number>`count(*)::int`,
        durationSec: sql<number>`coalesce(sum(${audioContributions.durationSeconds}), 0)::float`,
      })
      .from(audioContributions)
      .where(and(eq(audioContributions.status, 'approved'), isNull(audioContributions.deletedAt)));

    const [totalSpeakers] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(speakers)
      .where(isNull(speakers.deletedAt));

    const [avgQa] = await db
      .select({ avg: sql<number>`coalesce(avg(${datasetQualityChecks.overallScore}), 0)::float` })
      .from(datasetQualityChecks);

    const [jobCount] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(trainingJobs);

    const recentContributions = await db
      .select({
        id: audioContributions.id,
        code: audioContributions.contributionCode,
        type: audioContributions.contributionType,
        transcriptText: audioContributions.transcriptText,
        script: audioContributions.script,
        dialect: audioContributions.dialect,
        durationSeconds: audioContributions.durationSeconds,
        status: audioContributions.status,
        createdAt: audioContributions.createdAt,
        speakerCode: speakers.speakerCode,
      })
      .from(audioContributions)
      .innerJoin(speakers, eq(audioContributions.speakerId, speakers.id))
      .where(isNull(audioContributions.deletedAt))
      .orderBy(desc(audioContributions.createdAt))
      .limit(6);

    const recentJobs = await db
      .select()
      .from(trainingJobs)
      .orderBy(desc(trainingJobs.createdAt))
      .limit(5);

    const models = await db
      .select()
      .from(modelRegistry)
      .where(isNull(modelRegistry.deletedAt))
      .orderBy(desc(modelRegistry.updatedAt));

    return {
      approvedDictionaryEntries: dictCount?.count ?? 0,
      approvedAudioRecordings: approvedAudio?.count ?? 0,
      datasetDurationSeconds: Number((approvedAudio?.durationSec ?? 0).toFixed(1)),
      datasetHours: Number(((approvedAudio?.durationSec ?? 0) / 3600).toFixed(4)),
      totalSpeakers: totalSpeakers?.count ?? 0,
      datasetQualityScore: Number((avgQa?.avg ?? 0).toFixed(1)),
      trainingJobsCount: jobCount?.count ?? 0,
      recentContributions,
      recentJobs,
      models,
    };
  } catch (err) {
    wrapDbError('getStudioOverviewStats', err);
  }
}

export async function listAudioContributionsWithConsent(filters: {
  status?: string;
  script?: string;
  dialect?: string;
  speaker?: string;
  q?: string;
}) {
  try {
    const rows = await db
      .select({
        id: audioContributions.id,
        contributionCode: audioContributions.contributionCode,
        contributionType: audioContributions.contributionType,
        transcriptText: audioContributions.transcriptText,
        normalizedText: audioContributions.normalizedText,
        romanizedEquivalent: audioContributions.romanizedEquivalent,
        meiteiEquivalent: audioContributions.meiteiEquivalent,
        script: audioContributions.script,
        recordingLanguage: audioContributions.recordingLanguage,
        dialect: audioContributions.dialect,
        environment: audioContributions.environment,
        mimeType: audioContributions.mimeType,
        fileSizeBytes: audioContributions.fileSizeBytes,
        durationSeconds: audioContributions.durationSeconds,
        sampleRateHz: audioContributions.sampleRateHz,
        audioSha256: audioContributions.audioSha256,
        datasetTag: audioContributions.datasetTag,
        status: audioContributions.status,
        recordingDate: audioContributions.recordingDate,
        version: audioContributions.version,
        createdAt: audioContributions.createdAt,
        speakerId: speakers.id,
        speakerCode: speakers.speakerCode,
        ageRange: speakers.ageRange,
        publicDictionaryDisplay: audioConsentRecords.publicDictionaryDisplay,
        publicAudioPlayback: audioConsentRecords.publicAudioPlayback,
        aiModelTraining: audioConsentRecords.aiModelTraining,
        datasetExportRedistribution: audioConsentRecords.datasetExportRedistribution,
        voiceCloningExplicit: audioConsentRecords.voiceCloningExplicit,
        licenseCode: audioConsentRecords.licenseCode,
        qaOverallScore: datasetQualityChecks.overallScore,
        qaIsDuplicate: datasetQualityChecks.isDuplicate,
        qaSilenceRatio: datasetQualityChecks.silenceRatio,
        qaClipping: datasetQualityChecks.clippingDetected,
        qaNoiseFloorDb: datasetQualityChecks.noiseFloorDb,
        qaDurationValid: datasetQualityChecks.durationValid,
        qaMalwareStatus: datasetQualityChecks.malwareScanStatus,
        qaNotes: datasetQualityChecks.notes,
      })
      .from(audioContributions)
      .innerJoin(speakers, eq(audioContributions.speakerId, speakers.id))
      .leftJoin(audioConsentRecords, eq(audioConsentRecords.contributionId, audioContributions.id))
      .leftJoin(datasetQualityChecks, eq(datasetQualityChecks.contributionId, audioContributions.id))
      .where(isNull(audioContributions.deletedAt))
      .orderBy(desc(audioContributions.createdAt));

    const variants = await db
      .select({
        contributionId: audioStorageVariants.contributionId,
        variantType: audioStorageVariants.variantType,
        storageProvider: audioStorageVariants.storageProvider,
        codec: audioStorageVariants.codec,
        sampleRateHz: audioStorageVariants.sampleRateHz,
        bitrateKbps: audioStorageVariants.bitrateKbps,
        channels: audioStorageVariants.channels,
        fileSizeBytes: audioStorageVariants.fileSizeBytes,
      })
      .from(audioStorageVariants)
      .where(isNull(audioStorageVariants.deletedAt));

    const jobs = await db.select().from(audioProcessingJobs);

    return rows
      .filter(r => {
        if (filters.status && filters.status !== 'all' && r.status !== filters.status) return false;
        if (filters.script && filters.script !== 'all' && r.script !== filters.script) return false;
        if (filters.dialect && filters.dialect !== 'all' && !(r.dialect || '').toLowerCase().includes(filters.dialect.toLowerCase())) return false;
        if (filters.speaker && filters.speaker !== 'all' && r.speakerCode !== filters.speaker) return false;
        if (filters.q) {
          const ql = filters.q.toLowerCase();
          const hay = `${r.contributionCode} ${r.transcriptText} ${r.romanizedEquivalent || ''} ${r.meiteiEquivalent || ''} ${r.speakerCode}`.toLowerCase();
          if (!hay.includes(ql)) return false;
        }
        return true;
      })
      .map(r => ({
        ...r,
        storageVariants: variants.filter(v => v.contributionId === r.id),
        pipelineJob: jobs.find(j => j.contributionId === r.id) || null,
      }));
  } catch (err) {
    wrapDbError('listAudioContributionsWithConsent', err);
  }
}

export async function recordModeration(params: {
  entityType: string;
  entityId: string;
  previousStatus?: string;
  newStatus: string;
  comment?: string;
  reviewerId?: number;
}) {
  try {
    await db.insert(moderationHistory).values(params);
  } catch (err) {
    console.error('[DB:recordModeration]', err);
  }
}

export async function listAllModelsWithEvals() {
  try {
    const models = await db
      .select()
      .from(modelRegistry)
      .where(isNull(modelRegistry.deletedAt))
      .orderBy(desc(modelRegistry.updatedAt));
    const evals = await db
      .select()
      .from(modelEvaluations)
      .orderBy(desc(modelEvaluations.createdAt));
    const deploys = await db
      .select()
      .from(modelDeployments)
      .orderBy(desc(modelDeployments.deployedAt));

    return models.map(m => ({
      ...m,
      evaluations: evals.filter(e => e.modelId === m.id),
      deployments: deploys.filter(d => d.modelId === m.id),
    }));
  } catch (err) {
    wrapDbError('listAllModelsWithEvals', err);
  }
}

export async function listTrainingFull() {
  try {
    const projects = await db
      .select()
      .from(trainingProjects)
      .where(isNull(trainingProjects.deletedAt))
      .orderBy(desc(trainingProjects.createdAt));
    const jobs = await db
      .select()
      .from(trainingJobs)
      .orderBy(desc(trainingJobs.createdAt));
    const logs = await db
      .select()
      .from(trainingLogs)
      .orderBy(desc(trainingLogs.createdAt))
      .limit(120);
    return { projects, jobs, logs };
  } catch (err) {
    wrapDbError('listTrainingFull', err);
  }
}

export async function getDatasetDetails(datasetId: number) {
  try {
    const [dataset] = await db
      .select()
      .from(datasetVersions)
      .where(and(eq(datasetVersions.id, datasetId), isNull(datasetVersions.deletedAt)));
    if (!dataset) return null;

    const items = await db
      .select({
        id: datasetItems.id,
        split: datasetItems.split,
        alignmentStatus: datasetItems.alignmentStatus,
        included: datasetItems.included,
        contributionId: audioContributions.id,
        contributionCode: audioContributions.contributionCode,
        transcriptText: audioContributions.transcriptText,
        script: audioContributions.script,
        dialect: audioContributions.dialect,
        durationSeconds: audioContributions.durationSeconds,
        status: audioContributions.status,
        speakerCode: speakers.speakerCode,
        aiModelTraining: audioConsentRecords.aiModelTraining,
        datasetExportRedistribution: audioConsentRecords.datasetExportRedistribution,
        licenseCode: audioConsentRecords.licenseCode,
      })
      .from(datasetItems)
      .innerJoin(audioContributions, eq(datasetItems.contributionId, audioContributions.id))
      .innerJoin(speakers, eq(datasetItems.speakerId, speakers.id))
      .leftJoin(audioConsentRecords, eq(audioConsentRecords.contributionId, audioContributions.id))
      .where(eq(datasetItems.datasetVersionId, datasetId));

    return { dataset, items };
  } catch (err) {
    wrapDbError('getDatasetDetails', err);
  }
}

export async function listStudioUsersAndRoles() {
  try {
    const uRows = await db
      .select({
        id: users.id,
        uid: users.uid,
        email: users.email,
        displayName: users.displayName,
        mfaEnabled: users.mfaEnabled,
        points: users.points,
        isActive: users.isActive,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(isNull(users.deletedAt))
      .orderBy(desc(users.createdAt));

    const rRows = await db.select().from(userRoles);
    return uRows.map(u => ({
      ...u,
      roles: rRows.filter(r => r.userId === u.id).map(r => r.role),
    }));
  } catch (err) {
    wrapDbError('listStudioUsersAndRoles', err);
  }
}

export async function listStudioAuditLogs(limit = 50) {
  try {
    return await db
      .select()
      .from(auditLogs)
      .orderBy(desc(auditLogs.createdAt))
      .limit(Math.min(200, Math.max(10, limit)));
  } catch (err) {
    wrapDbError('listStudioAuditLogs', err);
  }
}

export async function listRecentUsageLogs(limit = 40) {
  try {
    return await db
      .select()
      .from(usageLogs)
      .orderBy(desc(usageLogs.createdAt))
      .limit(Math.min(200, Math.max(10, limit)));
  } catch (err) {
    wrapDbError('listRecentUsageLogs', err);
  }
}
