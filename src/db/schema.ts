/**
 * SAYOL AI – Voice & Dataset Studio Relational PostgreSQL Schema (Drizzle ORM)
 * All 21 normalized tables with foreign keys, indexes, timestamps,
 * soft deletion (`deleted_at`), and version history fields.
 */

import {
  pgTable,
  serial,
  text,
  integer,
  real,
  boolean,
  timestamp,
  jsonb,
  index,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

// 1. users
export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(), // Firebase Auth UID
    email: text('email').notNull().unique(),
    displayName: text('display_name').notNull(),
    passwordHash: text('password_hash'), // Optional local auth hash (never exposed)
    mfaEnabled: boolean('mfa_enabled').default(false).notNull(),
    avatarUrl: text('avatar_url'),
    points: integer('points').default(0).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
    deletedAt: timestamp('deleted_at'),
  },
  (t) => [index('users_email_idx').on(t.email)]
);

// 2. user_roles
export const userRoles = pgTable(
  'user_roles',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull(), // contributor | reviewer | dataset_manager | ml_engineer | administrator | super_administrator
    grantedBy: integer('granted_by').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('user_roles_user_role_uidx').on(t.userId, t.role)]
);

// 3. dictionary_entries
export const dictionaryEntries = pgTable(
  'dictionary_entries',
  {
    id: serial('id').primaryKey(),
    entryCode: text('entry_code').notNull().unique(), // e.g., dict_001
    wordEnglish: text('word_english').notNull(),
    wordRomanized: text('word_romanized').notNull(),
    wordMeitei: text('word_meitei').notNull(),
    meaning: text('meaning').notNull(),
    partOfSpeech: text('part_of_speech').default('noun').notNull(),
    category: text('category').default('General').notNull(),
    dialect: text('dialect').default('Imphal Central Standard').notNull(),
    exampleSentences: jsonb('example_sentences').$type<
      { english: string; romanized: string; meiteiMayek: string }[]
    >().default([]).notNull(),
    status: text('status').default('pending_review').notNull(), // published | pending_review | restricted | archived
    version: integer('version').default(1).notNull(),
    verifiedBy: integer('verified_by').references(() => users.id),
    createdBy: integer('created_by').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
    deletedAt: timestamp('deleted_at'),
  },
  (t) => [
    index('dict_roman_idx').on(t.wordRomanized),
    index('dict_english_idx').on(t.wordEnglish),
    index('dict_status_idx').on(t.status),
  ]
);

// 4. dictionary_variants (script & spelling variants)
export const dictionaryVariants = pgTable(
  'dictionary_variants',
  {
    id: serial('id').primaryKey(),
    entryId: integer('entry_id')
      .references(() => dictionaryEntries.id, { onDelete: 'cascade' })
      .notNull(),
    variantText: text('variant_text').notNull(),
    script: text('script').notNull(), // romanized | meitei_mayek | english
    dialect: text('dialect'),
    isCanonical: boolean('is_canonical').default(false).notNull(),
    status: text('status').default('approved').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('dict_variants_entry_idx').on(t.entryId)]
);

// 5. pronunciation_records
export const pronunciationRecords = pgTable(
  'pronunciation_records',
  {
    id: serial('id').primaryKey(),
    entryId: integer('entry_id')
      .references(() => dictionaryEntries.id, { onDelete: 'cascade' })
      .notNull(),
    ipa: text('ipa').notNull(),
    approvedPronunciation: text('approved_pronunciation'),
    syllableBreakdown: text('syllable_breakdown'),
    dialect: text('dialect').default('Imphal Central Standard').notNull(),
    audioStorageKey: text('audio_storage_key'), // Private object key (never exposed directly)
    audioDurationSec: real('audio_duration_sec'),
    speakerId: integer('speaker_id').references(() => speakers.id),
    contributionId: integer('contribution_id'),
    status: text('status').default('approved').notNull(),
    verifiedBy: integer('verified_by').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
    deletedAt: timestamp('deleted_at'),
  },
  (t) => [index('pron_entry_idx').on(t.entryId)]
);

// 6. speakers
export const speakers = pgTable(
  'speakers',
  {
    id: serial('id').primaryKey(),
    speakerCode: text('speaker_code').notNull().unique(), // Pseudonymous speaker ID e.g. SPK-1042
    userId: integer('user_id').references(() => users.id),
    dialect: text('dialect').default('Imphal Central Standard'),
    ageRange: text('age_range'), // Optional: 18-24, 25-34, etc.
    genderOptional: text('gender_optional'),
    region: text('region'),
    voiceCloningConsented: boolean('voice_cloning_consented').default(false).notNull(), // Requires separate explicit consent
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
    deletedAt: timestamp('deleted_at'),
  },
  (t) => [index('speakers_code_idx').on(t.speakerCode)]
);

// 7. audio_contributions
export const audioContributions = pgTable(
  'audio_contributions',
  {
    id: serial('id').primaryKey(),
    contributionCode: text('contribution_code').notNull().unique(),
    contributorId: integer('contributor_id').references(() => users.id),
    speakerId: integer('speaker_id')
      .references(() => speakers.id)
      .notNull(),
    dictionaryEntryId: integer('dictionary_entry_id').references(() => dictionaryEntries.id),
    contributionType: text('contribution_type').notNull(), // word | phrase | sentence | conversation | reading_passage | pronunciation
    transcriptText: text('transcript_text').notNull(),
    normalizedText: text('normalized_text'),
    romanizedEquivalent: text('romanized_equivalent'),
    meiteiEquivalent: text('meitei_equivalent'),
    script: text('script').notNull(), // romanized | meitei_mayek | english
    recordingLanguage: text('recording_language').default('Manipuri').notNull(),
    dialect: text('dialect'),
    environment: text('environment').default('quiet_indoor').notNull(), // studio | quiet_indoor | outdoor | mobile
    audioStorageKey: text('audio_storage_key'), // Private S3-compatible object key or controlled ref
    mimeType: text('mime_type').default('audio/wav').notNull(),
    fileSizeBytes: integer('file_size_bytes').default(0).notNull(),
    durationSeconds: real('duration_seconds').default(0).notNull(),
    sampleRateHz: integer('sample_rate_hz').default(16000).notNull(),
    audioSha256: text('audio_sha256'),
    datasetTag: text('dataset_tag'),
    status: text('status').default('submitted').notNull(), // submitted | processing | pending_review | approved | rejected | needs_correction | restricted | archived
    recordingDate: text('recording_date').notNull(),
    version: integer('version').default(1).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
    deletedAt: timestamp('deleted_at'),
  },
  (t) => [
    index('audio_contrib_status_idx').on(t.status),
    index('audio_contrib_speaker_idx').on(t.speakerId),
    index('audio_contrib_script_idx').on(t.script),
    index('audio_contrib_hash_idx').on(t.audioSha256),
  ]
);

// 8. audio_consent_records (4 strictly separate consent flags)
export const audioConsentRecords = pgTable(
  'audio_consent_records',
  {
    id: serial('id').primaryKey(),
    contributionId: integer('contribution_id')
      .references(() => audioContributions.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    speakerId: integer('speaker_id')
      .references(() => speakers.id)
      .notNull(),
    publicDictionaryDisplay: boolean('public_dictionary_display').default(false).notNull(),
    publicAudioPlayback: boolean('public_audio_playback').default(false).notNull(),
    aiModelTraining: boolean('ai_model_training').default(false).notNull(),
    datasetExportRedistribution: boolean('dataset_export_redistribution').default(false).notNull(),
    voiceCloningExplicit: boolean('voice_cloning_explicit').default(false).notNull(), // Separate rights check
    licenseCode: text('license_code').default('CC-BY-4.0').notNull(),
    consentedAt: timestamp('consented_at').defaultNow().notNull(),
    revokedAt: timestamp('revoked_at'),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('consent_speaker_idx').on(t.speakerId)]
);

// 9. dataset_versions
export const datasetVersions = pgTable(
  'dataset_versions',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    version: text('version').notNull().unique(),
    taskType: text('task_type').notNull(), // TTS | STT | MT
    description: text('description').default('').notNull(),
    licenseCode: text('license_code').default('CC-BY-4.0').notNull(),
    totalItems: integer('total_items').default(0).notNull(),
    totalDurationSeconds: real('total_duration_seconds').default(0).notNull(),
    speakerCount: integer('speaker_count').default(0).notNull(),
    qualityScore: real('quality_score').default(0).notNull(),
    trainCount: integer('train_count').default(0).notNull(),
    valCount: integer('val_count').default(0).notNull(),
    testCount: integer('test_count').default(0).notNull(),
    speakerSeparated: boolean('speaker_separated').default(true).notNull(),
    status: text('status').default('draft').notNull(), // draft | approved | locked | archived
    createdBy: integer('created_by').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
    deletedAt: timestamp('deleted_at'),
  },
  (t) => [index('dataset_task_idx').on(t.taskType)]
);

// 10. dataset_items
export const datasetItems = pgTable(
  'dataset_items',
  {
    id: serial('id').primaryKey(),
    datasetVersionId: integer('dataset_version_id')
      .references(() => datasetVersions.id, { onDelete: 'cascade' })
      .notNull(),
    contributionId: integer('contribution_id')
      .references(() => audioContributions.id)
      .notNull(),
    speakerId: integer('speaker_id')
      .references(() => speakers.id)
      .notNull(),
    split: text('split').default('train').notNull(), // train | val | test
    alignmentStatus: text('alignment_status').default('pending').notNull(), // aligned | pending | needs_review
    included: boolean('included').default(true).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('dataset_item_unique_uidx').on(t.datasetVersionId, t.contributionId),
    index('dataset_items_split_idx').on(t.datasetVersionId, t.split),
  ]
);

// 11. dataset_quality_checks
export const datasetQualityChecks = pgTable(
  'dataset_quality_checks',
  {
    id: serial('id').primaryKey(),
    contributionId: integer('contribution_id')
      .references(() => audioContributions.id, { onDelete: 'cascade' })
      .notNull(),
    isDuplicate: boolean('is_duplicate').default(false).notNull(),
    duplicateOfId: integer('duplicate_of_id').references(() => audioContributions.id),
    silenceRatio: real('silence_ratio').default(0).notNull(),
    clippingDetected: boolean('clipping_detected').default(false).notNull(),
    noiseFloorDb: real('noise_floor_db').default(-45).notNull(),
    durationValid: boolean('duration_valid').default(true).notNull(),
    alignmentScore: real('alignment_score').default(0).notNull(),
    overallScore: real('overall_score').default(0).notNull(),
    malwareScanStatus: text('malware_scan_status').default('clean').notNull(), // clean | pending | flagged
    notes: text('notes'),
    checkedAt: timestamp('checked_at').defaultNow().notNull(),
  },
  (t) => [index('qa_contribution_idx').on(t.contributionId)]
);

// 12. training_projects
export const trainingProjects = pgTable(
  'training_projects',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    taskType: text('task_type').notNull(), // TTS | STT
    description: text('description').default('').notNull(),
    baseModel: text('base_model').notNull(),
    targetScripts: jsonb('target_scripts').$type<string[]>().default(['romanized', 'meitei_mayek']).notNull(),
    createdBy: integer('created_by').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
    deletedAt: timestamp('deleted_at'),
  }
);

// 13. training_jobs
export const trainingJobs = pgTable(
  'training_jobs',
  {
    id: serial('id').primaryKey(),
    jobCode: text('job_code').notNull().unique(),
    projectId: integer('project_id')
      .references(() => trainingProjects.id, { onDelete: 'cascade' })
      .notNull(),
    datasetVersionId: integer('dataset_version_id')
      .references(() => datasetVersions.id)
      .notNull(),
    taskType: text('task_type').notNull(), // TTS | STT
    baseModel: text('base_model').notNull(),
    hyperparameters: jsonb('hyperparameters').$type<Record<string, unknown>>().default({}).notNull(),
    status: text('status').default('setup_required').notNull(), // setup_required | pending_approval | queued | running | paused | cancelled | completed | failed
    workerAdapter: text('worker_adapter').default('external_fastapi_worker').notNull(),
    progressPercent: real('progress_percent').default(0).notNull(),
    currentEpoch: integer('current_epoch').default(0).notNull(),
    totalEpochs: integer('total_epochs').default(30).notNull(),
    gpuUtilization: real('gpu_utilization'),
    cpuUtilization: real('cpu_utilization'),
    latestCheckpoint: text('latest_checkpoint'),
    errorMessage: text('error_message'),
    approvedBy: integer('approved_by').references(() => users.id),
    startedAt: timestamp('started_at'),
    finishedAt: timestamp('finished_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('training_jobs_status_idx').on(t.status)]
);

// 14. training_logs
export const trainingLogs = pgTable(
  'training_logs',
  {
    id: serial('id').primaryKey(),
    jobId: integer('job_id')
      .references(() => trainingJobs.id, { onDelete: 'cascade' })
      .notNull(),
    level: text('level').default('info').notNull(), // info | warning | error
    message: text('message').notNull(),
    metricsJson: jsonb('metrics_json').$type<Record<string, number>>(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('training_logs_job_idx').on(t.jobId)]
);

// 15. model_registry
export const modelRegistry = pgTable(
  'model_registry',
  {
    id: serial('id').primaryKey(),
    modelCode: text('model_code').notNull().unique(),
    name: text('name').notNull(),
    version: text('version').notNull(),
    taskType: text('task_type').notNull(), // TTS | STT
    adapterKey: text('adapter_key').notNull(),
    supportedScripts: jsonb('supported_scripts').$type<string[]>().default(['romanized', 'meitei_mayek']).notNull(),
    supportedDialects: jsonb('supported_dialects').$type<string[]>().default(['Imphal Central Standard']).notNull(),
    supportedStyles: jsonb('supported_styles').$type<string[]>().default(['natural']).notNull(), // Real supported styles only
    datasetVersionId: integer('dataset_version_id').references(() => datasetVersions.id),
    trainingJobId: integer('training_job_id').references(() => trainingJobs.id),
    status: text('status').default('candidate').notNull(), // candidate | evaluated | approved | deployed | archived | rollback_target
    metricsSummary: jsonb('metrics_summary').$type<Record<string, number>>().default({}).notNull(),
    endpointUrl: text('endpoint_url'),
    approvedBy: integer('approved_by').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
    deletedAt: timestamp('deleted_at'),
  },
  (t) => [index('model_registry_task_status_idx').on(t.taskType, t.status)]
);

// 16. model_evaluations
export const modelEvaluations = pgTable(
  'model_evaluations',
  {
    id: serial('id').primaryKey(),
    modelId: integer('model_id')
      .references(() => modelRegistry.id, { onDelete: 'cascade' })
      .notNull(),
    datasetVersionId: integer('dataset_version_id').references(() => datasetVersions.id),
    evalType: text('eval_type').notNull(), // STT | TTS
    // STT metrics
    wer: real('wer'),
    cer: real('cer'),
    scriptConsistency: real('script_consistency'),
    // TTS metrics
    pronunciationAccuracy: real('pronunciation_accuracy'),
    naturalnessRating: real('naturalness_rating'),
    intelligibility: real('intelligibility'),
    prosodyScore: real('prosody_score'),
    audioQualityScore: real('audio_quality_score'),
    dialectNotes: text('dialect_notes'),
    reviewerFeedback: text('reviewer_feedback'),
    speakerSeparatedVerified: boolean('speaker_separated_verified').default(true).notNull(),
    evaluatorId: integer('evaluator_id').references(() => users.id),
    status: text('status').default('completed').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('model_evals_model_idx').on(t.modelId)]
);

// 17. model_deployments
export const modelDeployments = pgTable(
  'model_deployments',
  {
    id: serial('id').primaryKey(),
    modelId: integer('model_id')
      .references(() => modelRegistry.id)
      .notNull(),
    environment: text('environment').default('staging').notNull(), // staging | production
    endpointPath: text('endpoint_path').notNull(),
    status: text('status').default('active').notNull(), // active | rolled_back | stopped
    deployedBy: integer('deployed_by').references(() => users.id),
    previousDeploymentId: integer('previous_deployment_id'),
    notes: text('notes'),
    deployedAt: timestamp('deployed_at').defaultNow().notNull(),
    endedAt: timestamp('ended_at'),
  },
  (t) => [index('deployments_model_idx').on(t.modelId)]
);

// 18. api_keys (hashed only — never store raw key)
export const apiKeys = pgTable(
  'api_keys',
  {
    id: serial('id').primaryKey(),
    keyId: text('key_id').notNull().unique(),
    name: text('name').notNull(),
    ownerEmail: text('owner_email').notNull(),
    keyPrefix: text('key_prefix').notNull(),
    keyHash: text('key_hash').notNull(),
    scopes: jsonb('scopes').$type<string[]>().default([]).notNull(),
    rateLimitPerMin: integer('rate_limit_per_min').default(60).notNull(),
    monthlyQuota: integer('monthly_quota').default(50000).notNull(),
    requestsThisMonth: integer('requests_this_month').default(0).notNull(),
    status: text('status').default('active').notNull(), // active | revoked
    expiresAt: timestamp('expires_at'),
    lastUsedAt: timestamp('last_used_at'),
    revokedAt: timestamp('revoked_at'),
    createdBy: integer('created_by').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('api_keys_status_idx').on(t.status)]
);

// 19. usage_logs
export const usageLogs = pgTable(
  'usage_logs',
  {
    id: serial('id').primaryKey(),
    requestId: text('request_id').notNull(),
    userId: integer('user_id').references(() => users.id),
    apiKeyId: integer('api_key_id').references(() => apiKeys.id),
    endpoint: text('endpoint').notNull(),
    method: text('method').notNull(),
    statusCode: integer('status_code').notNull(),
    latencyMs: integer('latency_ms').notNull(),
    taskType: text('task_type'), // tts | stt | dictionary | dataset | training
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('usage_logs_endpoint_idx').on(t.endpoint),
    index('usage_logs_created_idx').on(t.createdAt),
  ]
);

// 20. moderation_history
export const moderationHistory = pgTable(
  'moderation_history',
  {
    id: serial('id').primaryKey(),
    entityType: text('entity_type').notNull(), // audio_contribution | dictionary_entry | model
    entityId: text('entity_id').notNull(),
    previousStatus: text('previous_status'),
    newStatus: text('new_status').notNull(),
    comment: text('comment'),
    reviewerId: integer('reviewer_id').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('mod_history_entity_idx').on(t.entityType, t.entityId)]
);

// 21. audit_logs
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id),
    actorEmail: text('actor_email'),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    details: text('details').notNull(),
    ipAddress: text('ip_address'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('audit_logs_action_idx').on(t.action),
    index('audit_logs_created_idx').on(t.createdAt),
  ]
);

// ======================================================
// PHASE 5: MANIPURI AI LEARNING & CONVERSATION PLATFORM
// Reuses existing users, dictionary_entries, speakers,
// audio_contributions, usage_logs, and audit_logs tables.
// ======================================================

// 22. user_preferences
export const userPreferences = pgTable('user_preferences', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  preferredScript: text('preferred_script').default('both').notNull(), // romanized | meitei_mayek | both
  preferredDialect: text('preferred_dialect').default('Imphal Central Standard').notNull(),
  languageLevel: text('language_level').default('Beginner').notNull(), // Beginner | Intermediate | Advanced
  learningGoals: jsonb('learning_goals').$type<string[]>().default(['Daily Conversation', 'Pronunciation']).notNull(),
  dailyGoalMinutes: integer('daily_goal_minutes').default(15).notNull(),
  themeMode: text('theme_mode').default('light').notNull(), // light | dark | system
  preferredVoiceAdapter: text('preferred_voice_adapter').default('sayol_phonetic_preview').notNull(),
  preferredSpeechRate: real('preferred_speech_rate').default(1.0).notNull(),
  emailVerified: boolean('email_verified').default(false).notNull(),
  allowTrainingConsentDefault: boolean('allow_training_consent_default').default(false).notNull(),
  privacyPublicProfile: boolean('privacy_public_profile').default(false).notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 23. conversations
export const conversations = pgTable(
  'conversations',
  {
    id: serial('id').primaryKey(),
    conversationCode: text('conversation_code').notNull().unique(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
    sessionKey: text('session_key'), // Scopes anonymous preview sessions cleanly
    title: text('title').notNull(),
    channel: text('channel').default('chat').notNull(), // chat | voice
    primaryScript: text('primary_script').default('mixed').notNull(),
    pinned: boolean('pinned').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
    deletedAt: timestamp('deleted_at'),
  },
  (t) => [
    index('conv_user_idx').on(t.userId),
    index('conv_session_idx').on(t.sessionKey),
    index('conv_updated_idx').on(t.updatedAt),
  ]
);

// 24. conversation_messages
export const conversationMessages = pgTable(
  'conversation_messages',
  {
    id: serial('id').primaryKey(),
    conversationId: integer('conversation_id')
      .references(() => conversations.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull(), // user | assistant | system
    content: text('content').notNull(),
    detectedLanguage: text('detected_language').default('english').notNull(),
    sourceClassification: text('source_classification').default('ai_generated_suggestion').notNull(), // verified_dictionary | partially_supported | ai_generated_suggestion
    modelAdapter: text('model_adapter').default('sayol_knowledge_engine').notNull(),
    audioStorageKey: text('audio_storage_key'),
    savedByUser: boolean('saved_by_user').default(false).notNull(),
    latencyMs: integer('latency_ms').default(0).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('conv_msgs_conv_idx').on(t.conversationId)]
);

// 25. ai_response_references
export const aiResponseReferences = pgTable(
  'ai_response_references',
  {
    id: serial('id').primaryKey(),
    messageId: integer('message_id')
      .references(() => conversationMessages.id, { onDelete: 'cascade' })
      .notNull(),
    dictionaryEntryId: integer('dictionary_entry_id').references(() => dictionaryEntries.id),
    entryCode: text('entry_code').notNull(),
    referenceType: text('reference_type').default('exact_match').notNull(), // exact_match | phrase | sentence | pronunciation
    wordEnglish: text('word_english').notNull(),
    wordRomanized: text('word_romanized').notNull(),
    wordMeitei: text('word_meitei').notNull(),
    ipa: text('ipa'),
    verificationStatus: text('verification_status').default('verified_dictionary').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('ai_refs_msg_idx').on(t.messageId)]
);

// 26. translation_history
export const translationHistory = pgTable(
  'translation_history',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
    sessionKey: text('session_key'),
    sourceText: text('source_text').notNull(),
    targetText: text('target_text').notNull(),
    sourceLang: text('source_lang').notNull(), // english | romanized | meitei_mayek
    targetLang: text('target_lang').notNull(), // english | romanized | meitei_mayek
    dialect: text('dialect').default('Imphal Central Standard').notNull(),
    preservedVariants: jsonb('preserved_variants').$type<string[]>().default([]).notNull(),
    alternatives: jsonb('alternatives').$type<string[]>().default([]).notNull(),
    wordByWord: jsonb('word_by_word')
      .$type<{ source: string; romanized: string; meiteiMayek: string; english: string; entryCode?: string; verified: boolean }[]>()
      .default([])
      .notNull(),
    grammarNotes: text('grammar_notes').default('').notNull(),
    sourceClassification: text('source_classification').default('ai_generated_suggestion').notNull(),
    dictionaryRefCodes: jsonb('dictionary_ref_codes').$type<string[]>().default([]).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('trans_hist_user_idx').on(t.userId),
    index('trans_hist_session_idx').on(t.sessionKey),
  ]
);

// 27. saved_translations
export const savedTranslations = pgTable(
  'saved_translations',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
    sessionKey: text('session_key'),
    translationHistoryId: integer('translation_history_id').references(() => translationHistory.id),
    sourceText: text('source_text').notNull(),
    targetText: text('target_text').notNull(),
    sourceLang: text('source_lang').notNull(),
    targetLang: text('target_lang').notNull(),
    dialect: text('dialect').default('Imphal Central Standard').notNull(),
    personalNote: text('personal_note').default('').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('saved_trans_user_idx').on(t.userId)]
);

// 28. vocabulary_collections
export const vocabularyCollections = pgTable(
  'vocabulary_collections',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
    sessionKey: text('session_key'),
    name: text('name').notNull(),
    description: text('description').default('').notNull(),
    colorAccent: text('color_accent').default('blue').notNull(), // blue | purple | indigo | violet | sky
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
    deletedAt: timestamp('deleted_at'),
  },
  (t) => [index('vocab_col_user_idx').on(t.userId)]
);

// 29. vocabulary_items
export const vocabularyItems = pgTable(
  'vocabulary_items',
  {
    id: serial('id').primaryKey(),
    collectionId: integer('collection_id')
      .references(() => vocabularyCollections.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
    sessionKey: text('session_key'),
    dictionaryEntryId: integer('dictionary_entry_id').references(() => dictionaryEntries.id),
    entryCode: text('entry_code').notNull(),
    wordEnglish: text('word_english').notNull(),
    wordRomanized: text('word_romanized').notNull(),
    wordMeitei: text('word_meitei').notNull(),
    ipa: text('ipa').default('').notNull(),
    dialect: text('dialect').default('Imphal Central Standard').notNull(),
    personalNote: text('personal_note').default('').notNull(),
    masteryScore: integer('mastery_score').default(0).notNull(), // 0 - 100
    practiceCount: integer('practice_count').default(0).notNull(),
    lastPracticedAt: timestamp('last_practiced_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('vocab_items_col_idx').on(t.collectionId),
    index('vocab_items_user_idx').on(t.userId),
  ]
);

// 30. learning_courses
export const learningCourses = pgTable(
  'learning_courses',
  {
    id: serial('id').primaryKey(),
    slug: text('slug').notNull().unique(),
    title: text('title').notNull(),
    category: text('category').notNull(), // Beginner | Intermediate | Advanced | Vocabulary | Daily conversation | Grammar | Sentence formation | Reading | Writing | Listening | Speaking
    level: text('level').default('Beginner').notNull(),
    description: text('description').default('').notNull(),
    badgeName: text('badge_name').default('Manipuri Explorer').notNull(),
    estimatedMinutes: integer('estimated_minutes').default(10).notNull(),
    orderIndex: integer('order_index').default(0).notNull(),
    published: boolean('published').default(true).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('learning_courses_cat_idx').on(t.category)]
);

// 31. learning_lessons
export const learningLessons = pgTable(
  'learning_lessons',
  {
    id: serial('id').primaryKey(),
    courseId: integer('course_id')
      .references(() => learningCourses.id, { onDelete: 'cascade' })
      .notNull(),
    slug: text('slug').notNull().unique(),
    title: text('title').notNull(),
    lessonType: text('lesson_type').default('vocabulary').notNull(), // vocabulary | grammar | reading | writing | listening | speaking | conversation
    summary: text('summary').default('').notNull(),
    contentMarkdown: text('content_markdown').default('').notNull(),
    dictionaryEntryCodes: jsonb('dictionary_entry_codes').$type<string[]>().default([]).notNull(),
    xpReward: integer('xp_reward').default(25).notNull(),
    orderIndex: integer('order_index').default(0).notNull(),
    published: boolean('published').default(true).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('learning_lessons_course_idx').on(t.courseId)]
);

// 32. learning_exercises
export const learningExercises = pgTable(
  'learning_exercises',
  {
    id: serial('id').primaryKey(),
    lessonId: integer('lesson_id')
      .references(() => learningLessons.id, { onDelete: 'cascade' })
      .notNull(),
    exerciseType: text('exercise_type').notNull(), // flashcard | multiple_choice | fill_blank | sentence_build | listening | translation
    prompt: text('prompt').notNull(),
    promptSubtext: text('prompt_subtext').default('').notNull(),
    optionsJson: jsonb('options_json').$type<string[]>().default([]).notNull(),
    correctAnswer: text('correct_answer').notNull(),
    explanation: text('explanation').default('').notNull(),
    dictionaryEntryCode: text('dictionary_entry_code'),
    orderIndex: integer('order_index').default(0).notNull(),
  },
  (t) => [index('learning_ex_lesson_idx').on(t.lessonId)]
);

// 33. quiz_attempts
export const quizAttempts = pgTable(
  'quiz_attempts',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
    sessionKey: text('session_key'),
    lessonId: integer('lesson_id')
      .references(() => learningLessons.id, { onDelete: 'cascade' })
      .notNull(),
    exerciseId: integer('exercise_id')
      .references(() => learningExercises.id, { onDelete: 'cascade' })
      .notNull(),
    userAnswer: text('user_answer').notNull(),
    isCorrect: boolean('is_correct').default(false).notNull(),
    scoreEarned: integer('score_earned').default(0).notNull(),
    timeSpentSec: real('time_spent_sec').default(0).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('quiz_attempts_lesson_idx').on(t.lessonId)]
);

// 34. learning_progress
export const learningProgress = pgTable(
  'learning_progress',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
    sessionKey: text('session_key'),
    lessonId: integer('lesson_id')
      .references(() => learningLessons.id, { onDelete: 'cascade' })
      .notNull(),
    status: text('status').default('not_started').notNull(), // not_started | in_progress | completed
    masteryPercent: integer('mastery_percent').default(0).notNull(),
    xpEarned: integer('xp_earned').default(0).notNull(),
    completedAt: timestamp('completed_at'),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('learning_prog_lesson_idx').on(t.lessonId)]
);

// 35. pronunciation_attempts
export const pronunciationAttempts = pgTable(
  'pronunciation_attempts',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
    sessionKey: text('session_key'),
    dictionaryEntryId: integer('dictionary_entry_id').references(() => dictionaryEntries.id),
    entryCode: text('entry_code'),
    targetText: text('target_text').notNull(),
    recognizedText: text('recognized_text').default('').notNull(),
    missingWords: jsonb('missing_words').$type<string[]>().default([]).notNull(),
    extraWords: jsonb('extra_words').$type<string[]>().default([]).notNull(),
    wordDifferences: jsonb('word_differences').$type<{ expected: string; heard: string; status: string }[]>().default([]).notNull(),
    speechClarityLabel: text('speech_clarity_label').default('setup_required').notNull(), // clear | review_suggested | setup_required
    durationSeconds: real('duration_seconds').default(0).notNull(),
    wordsPerMinute: real('words_per_minute').default(0).notNull(),
    confidenceSupported: boolean('confidence_supported').default(false).notNull(),
    confidenceScore: real('confidence_score'),
    phonemeScoringSupported: boolean('phoneme_scoring_supported').default(false).notNull(), // Strictly false unless real forced-aligner exists
    analysisAdapter: text('analysis_adapter').default('setup_required').notNull(),
    feedbackSummary: text('feedback_summary').default('').notNull(),
    audioStorageKey: text('audio_storage_key'),
    allowTrainingConsent: boolean('allow_training_consent').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('pron_attempts_entry_idx').on(t.entryCode)]
);

// 36. language_feedback (strictly separates feedback submission vs training consent)
export const languageFeedback = pgTable(
  'language_feedback',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    sessionKey: text('session_key'),
    sourceModule: text('source_module').notNull(), // chat | translation | dictionary | voice | learning
    entityId: text('entity_id').notNull(),
    originalText: text('original_text').notNull(),
    suggestedText: text('suggested_text').default('').notNull(),
    feedbackType: text('feedback_type').notNull(), // incorrect_spelling | incorrect_meaning | incorrect_grammar | incorrect_pronunciation | wrong_dialect | missing_word | better_translation
    dialect: text('dialect').default('Imphal Central Standard').notNull(),
    notes: text('notes').default('').notNull(),
    allowTrainingConsent: boolean('allow_training_consent').default(false).notNull(), // Separate consent flag!
    status: text('status').default('open').notNull(), // open | under_review | accepted | rejected | resolved
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('lang_feedback_status_idx').on(t.status),
    index('lang_feedback_mod_idx').on(t.sourceModule),
  ]
);

// 37. feedback_reviews (moderation workflow; never auto-mutates dictionary!)
export const feedbackReviews = pgTable(
  'feedback_reviews',
  {
    id: serial('id').primaryKey(),
    feedbackId: integer('feedback_id')
      .references(() => languageFeedback.id, { onDelete: 'cascade' })
      .notNull(),
    reviewerId: integer('reviewer_id').references(() => users.id),
    decision: text('decision').notNull(), // under_review | accepted | rejected | resolved
    reviewComment: text('review_comment').default('').notNull(),
    appliedToDictionary: boolean('applied_to_dictionary').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('feedback_rev_fb_idx').on(t.feedbackId)]
);

// 38. notification_preferences
export const notificationPreferences = pgTable('notification_preferences', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  dailyReminder: boolean('daily_reminder').default(true).notNull(),
  streakAlerts: boolean('streak_alerts').default(true).notNull(),
  contributionUpdates: boolean('contribution_updates').default(true).notNull(),
  feedbackResponses: boolean('feedback_responses').default(true).notNull(),
  productAnnouncements: boolean('product_announcements').default(false).notNull(),
  reminderTime: text('reminder_time').default('19:00').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 39. audio_storage_variants (Original archive + 16kHz mono FLAC + Opus playback private object keys)
export const audioStorageVariants = pgTable(
  'audio_storage_variants',
  {
    id: serial('id').primaryKey(),
    contributionId: integer('contribution_id')
      .references(() => audioContributions.id, { onDelete: 'cascade' })
      .notNull(),
    variantType: text('variant_type').notNull(), // original | flac_16k | opus_playback
    storageProvider: text('storage_provider').default('local_private').notNull(), // s3 | local_private
    objectKey: text('object_key').notNull(), // Private storage object key only (never public URL)
    mimeType: text('mime_type').notNull(),
    codec: text('codec').notNull(), // pcm_s16le | mp3 | flac | opus | aac
    sampleRateHz: integer('sample_rate_hz').default(16000).notNull(),
    bitrateKbps: integer('bitrate_kbps'),
    channels: integer('channels').default(1).notNull(),
    fileSizeBytes: integer('file_size_bytes').default(0).notNull(),
    sha256: text('sha256').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    deletedAt: timestamp('deleted_at'),
  },
  (t) => [
    uniqueIndex('audio_variant_contrib_type_uidx').on(t.contributionId, t.variantType),
    index('audio_variant_key_idx').on(t.objectKey),
  ]
);

// 40. upload_sessions (Resumable & chunked/multipart upload tracking)
export const uploadSessions = pgTable(
  'upload_sessions',
  {
    id: serial('id').primaryKey(),
    uploadId: text('upload_id').notNull().unique(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    filename: text('filename').notNull(),
    mimeType: text('mime_type').notNull(),
    totalSizeBytes: integer('total_size_bytes').notNull(),
    chunkSizeBytes: integer('chunk_size_bytes').notNull(),
    totalChunks: integer('total_chunks').notNull(),
    receivedChunks: jsonb('received_chunks').$type<number[]>().default([]).notNull(),
    sha256Expected: text('sha256_expected'),
    tempDirKey: text('temp_dir_key').notNull(),
    status: text('status').default('initiated').notNull(), // initiated | uploading | assembling | completed | aborted | expired
    contributionId: integer('contribution_id').references(() => audioContributions.id, { onDelete: 'set null' }),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('upload_sess_status_idx').on(t.status),
    index('upload_sess_expires_idx').on(t.expiresAt),
  ]
);

// 41. audio_processing_jobs (CPU pipeline: Validation -> Malware -> Metadata -> QA -> Compression -> Review)
export const audioProcessingJobs = pgTable(
  'audio_processing_jobs',
  {
    id: serial('id').primaryKey(),
    contributionId: integer('contribution_id')
      .references(() => audioContributions.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    currentStage: text('current_stage').default('validation').notNull(),
    stageStatusJson: jsonb('stage_status_json')
      .$type<Record<string, { status: string; detail?: string; at?: string }>>()
      .default({})
      .notNull(),
    malwareScanResult: text('malware_scan_result').default('pending').notNull(), // pending | clean | flagged
    ffmpegCommandSummary: text('ffmpeg_command_summary'),
    originalArchived: boolean('original_archived').default(false).notNull(),
    silenceRatio: real('silence_ratio').default(0).notNull(),
    noiseFloorDb: real('noise_floor_db').default(-45).notNull(),
    normalizedRmsDb: real('normalized_rms_db'),
    clippingDetected: boolean('clipping_detected').default(false).notNull(),
    alignmentSummary: text('alignment_summary'),
    errorMessage: text('error_message'),
    attempts: integer('attempts').default(0).notNull(),
    startedAt: timestamp('started_at'),
    finishedAt: timestamp('finished_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('audio_proc_stage_idx').on(t.currentStage)]
);

// 42. storage_retention_policies (Configurable retention & safe cleanup protections)
export const storageRetentionPolicies = pgTable('storage_retention_policies', {
  id: serial('id').primaryKey(),
  policyName: text('policy_name').default('default').notNull().unique(),
  tempUploadTtlHours: integer('temp_upload_ttl_hours').default(24).notNull(),
  rawArchiveRetentionDays: integer('raw_archive_retention_days').default(365).notNull(),
  protectApprovedAssets: boolean('protect_approved_assets').default(true).notNull(),
  protectConsentedDatasetAssets: boolean('protect_consented_dataset_assets').default(true).notNull(),
  maxUploadSizeMb: integer('max_upload_size_mb').default(100).notNull(),
  updatedBy: integer('updated_by').references(() => users.id),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// ======================================================
// COMMUNITY CONTRIBUTIONS, POINTS, WALLET & REWARDS
// 14 normalized UUID-based tables with immutable ledgers
// ======================================================

// 43. contributions
export const contributions = pgTable(
  'contributions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    contributionCode: text('contribution_code').notNull().unique(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    contributionType: text('contribution_type').notNull(), // word_romanized | word_meitei | english_meaning | sentence | sentence_translation | word_audio | sentence_audio | dialect_variation | dictionary_correction | pronunciation_example
    script: text('script').default('romanized').notNull(), // romanized | meitei_mayek | english | mixed
    wordEnglish: text('word_english').default('').notNull(),
    wordRomanized: text('word_romanized').default('').notNull(),
    wordMeitei: text('word_meitei').default('').notNull(),
    meaning: text('meaning').default('').notNull(),
    sentenceText: text('sentence_text').default('').notNull(),
    sentenceTranslation: text('sentence_translation').default('').notNull(),
    partOfSpeech: text('part_of_speech').default('noun').notNull(),
    dialect: text('dialect').default('Imphal Central Standard').notNull(),
    alternativeSpellings: jsonb('alternative_spellings').$type<string[]>().default([]).notNull(),
    sourceReference: text('source_reference').default('Community native knowledge').notNull(),
    targetEntryCode: text('target_entry_code'), // For corrections / additional pronunciation / dialect variants
    correctionNotes: text('correction_notes').default('').notNull(),
    status: text('status').default('pending').notNull(), // pending | under_review | approved | rejected | changes_requested | duplicate
    autoVerificationJson: jsonb('auto_verification_json')
      .$type<{
        passedRequiredFields: boolean;
        scriptValid: boolean;
        translationComplete: boolean;
        duplicateCandidateCode: string | null;
        similarityScore: number;
        warnings: string[];
        checkedAt: string;
      }>()
      .default({
        passedRequiredFields: true,
        scriptValid: true,
        translationComplete: true,
        duplicateCandidateCode: null,
        similarityScore: 0,
        warnings: [],
        checkedAt: '',
      })
      .notNull(),
    duplicateMatchCode: text('duplicate_match_code'),
    similarityScore: real('similarity_score').default(0).notNull(),
    detectedContributionType: text('detected_contribution_type'),
    classificationConfidence: real('classification_confidence').default(1.0).notNull(),
    hasAudio: boolean('has_audio').default(false).notNull(),
    hasMeaning: boolean('has_meaning').default(false).notNull(),
    hasTranslation: boolean('has_translation').default(false).notNull(),
    proposedPoints: integer('proposed_points').default(0).notNull(),
    approvedPoints: integer('approved_points').default(0).notNull(),
    reviewStatus: text('review_status').default('pending').notNull(),
    classificationStatus: text('classification_status').default('auto_classified').notNull(),
    classificationOverrideBy: integer('classification_override_by').references(() => users.id),
    classificationOverrideReason: text('classification_override_reason').default('').notNull(),
    assignedPoints: integer('assigned_points').default(0).notNull(),
    rewardCredited: boolean('reward_credited').default(false).notNull(),
    publishedEntryCode: text('published_entry_code'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('contrib_user_idx').on(t.userId),
    index('contrib_status_idx').on(t.status),
    index('contrib_type_idx').on(t.contributionType),
    index('contrib_created_idx').on(t.createdAt),
  ]
);

// 44. contribution_audio
export const contributionAudio = pgTable(
  'contribution_audio',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    contributionId: uuid('contribution_id')
      .references(() => contributions.id, { onDelete: 'cascade' })
      .notNull(),
    speakerCode: text('speaker_code').notNull(),
    originalObjectKey: text('original_object_key'), // Private object key only
    flacObjectKey: text('flac_object_key'), // 16kHz mono FLAC private key
    opusObjectKey: text('opus_object_key'), // 32kbps Opus private key
    mimeType: text('mime_type').default('audio/wav').notNull(),
    durationSec: real('duration_sec').default(0).notNull(),
    sampleRateHz: integer('sample_rate_hz').default(16000).notNull(),
    fileSizeBytes: integer('file_size_bytes').default(0).notNull(),
    sha256: text('sha256').notNull(),
    silenceRatio: real('silence_ratio').default(0).notNull(),
    noiseFloorDb: real('noise_floor_db').default(-45).notNull(),
    clippingDetected: boolean('clipping_detected').default(false).notNull(),
    qualityScore: integer('quality_score').default(0).notNull(),
    qualityReportJson: jsonb('quality_report_json').$type<Record<string, unknown>>().default({}).notNull(),
    malwareScanResult: text('malware_scan_result').default('clean').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('contrib_audio_contrib_idx').on(t.contributionId),
    index('contrib_audio_sha_idx').on(t.sha256),
  ]
);

// 45. contribution_reviews
export const contributionReviews = pgTable(
  'contribution_reviews',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    contributionId: uuid('contribution_id')
      .references(() => contributions.id, { onDelete: 'cascade' })
      .notNull(),
    reviewerId: integer('reviewer_id')
      .references(() => users.id)
      .notNull(),
    action: text('action').notNull(), // approve | reject | request_correction | mark_duplicate | edit_and_approve
    comment: text('comment').default('').notNull(),
    pointsAwarded: integer('points_awarded').default(0).notNull(),
    editedFieldsJson: jsonb('edited_fields_json').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('contrib_reviews_contrib_idx').on(t.contributionId)]
);

// 46. contribution_points_rules
export const contributionPointsRules = pgTable(
  'contribution_points_rules',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ruleKey: text('rule_key').notNull().unique(),
    label: text('label').notNull(),
    contributionType: text('contribution_type').notNull(),
    basePoints: integer('base_points').default(10).notNull(),
    audioBonusPoints: integer('audio_bonus_points').default(0).notNull(),
    qualityBonusPoints: integer('quality_bonus_points').default(5).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    pointToInrRate: real('point_to_inr_rate').default(0.1).notNull(), // 100 pts = ₹10
    minRedemptionPoints: integer('min_redemption_points').default(100).notNull(),
    minWithdrawalInr: real('min_withdrawal_inr').default(10).notNull(),
    maxDailyRewardPoints: integer('max_daily_reward_points').default(300).notNull(),
    maxMonthlyRewardPoints: integer('max_monthly_reward_points').default(3000).notNull(),
    dailySubmissionLimit: integer('daily_submission_limit').default(30).notNull(),
    eligibilityNote: text('eligibility_note').default('Verified registered contributors with clean review standing.').notNull(),
    expiryDays: integer('expiry_days'),
    monthlyBudgetCapInr: real('monthly_budget_cap_inr').default(25000).notNull(),
    updatedBy: integer('updated_by').references(() => users.id),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('points_rules_type_idx').on(t.contributionType)]
);

// 47. user_points_wallets
export const userPointsWallets = pgTable('user_points_wallets', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  totalEarnedPoints: integer('total_earned_points').default(0).notNull(),
  pendingPoints: integer('pending_points').default(0).notNull(),
  approvedPoints: integer('approved_points').default(0).notNull(),
  redeemedPoints: integer('redeemed_points').default(0).notNull(),
  reversedPoints: integer('reversed_points').default(0).notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 48. points_transactions (immutable ledger)
export const pointsTransactions = pgTable(
  'points_transactions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    walletId: uuid('wallet_id')
      .references(() => userPointsWallets.id, { onDelete: 'cascade' })
      .notNull(),
    contributionId: uuid('contribution_id').references(() => contributions.id),
    txType: text('tx_type').notNull(), // credit_pending | approve_credit | reject_pending | redeem_to_cash | manual_reversal | bonus_credit
    pointsDelta: integer('points_delta').notNull(),
    balanceAfterApproved: integer('balance_after_approved').notNull(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    reason: text('reason').notNull(),
    actorUserId: integer('actor_user_id').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('pts_tx_user_idx').on(t.userId),
    index('pts_tx_created_idx').on(t.createdAt),
  ]
);

// 49. cash_reward_wallets
export const cashRewardWallets = pgTable('cash_reward_wallets', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  availableBalanceInr: real('available_balance_inr').default(0).notNull(),
  lockedWithdrawalInr: real('locked_withdrawal_inr').default(0).notNull(),
  totalPaidInr: real('total_paid_inr').default(0).notNull(),
  upiIdMasked: text('upi_id_masked'), // Masked e.g. mo***@okicici (safe for UI)
  upiIdProtected: text('upi_id_protected'), // Server-side protected VPA (never returned in public APIs)
  accountHolderName: text('account_holder_name'),
  payoutVerified: boolean('payout_verified').default(false).notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 50. cash_reward_transactions (immutable ledger)
export const cashRewardTransactions = pgTable(
  'cash_reward_transactions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    walletId: uuid('wallet_id')
      .references(() => cashRewardWallets.id, { onDelete: 'cascade' })
      .notNull(),
    txType: text('tx_type').notNull(), // conversion_credit | withdrawal_lock | withdrawal_paid | withdrawal_refund | admin_adjustment
    amountInr: real('amount_inr').notNull(),
    pointsConverted: integer('points_converted').default(0).notNull(),
    conversionRateUsed: real('conversion_rate_used').default(0.1).notNull(),
    balanceAfterInr: real('balance_after_inr').notNull(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    referenceCode: text('reference_code'),
    note: text('note').default('').notNull(),
    actorUserId: integer('actor_user_id').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('cash_tx_user_idx').on(t.userId),
    index('cash_tx_created_idx').on(t.createdAt),
  ]
);

// 51. withdrawal_requests
export const withdrawalRequests = pgTable(
  'withdrawal_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    requestCode: text('request_code').notNull().unique(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    amountInr: real('amount_inr').notNull(),
    pointsRedeemed: integer('points_redeemed').default(0).notNull(),
    upiIdSnapshotMasked: text('upi_id_snapshot_masked').notNull(),
    upiIdSnapshotProtected: text('upi_id_snapshot_protected').notNull(),
    status: text('status').default('pending').notNull(), // pending | under_review | approved | processing | paid | rejected | failed
    complianceVerified: boolean('compliance_verified').default(false).notNull(),
    paymentReference: text('payment_reference'),
    adminNote: text('admin_note').default('').notNull(),
    reviewedBy: integer('reviewed_by').references(() => users.id),
    reviewedAt: timestamp('reviewed_at'),
    paidAt: timestamp('paid_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('withdraw_user_idx').on(t.userId),
    index('withdraw_status_idx').on(t.status),
  ]
);

// 52. payout_records
export const payoutRecords = pgTable(
  'payout_records',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    withdrawalRequestId: uuid('withdrawal_request_id')
      .references(() => withdrawalRequests.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    userId: integer('user_id')
      .references(() => users.id)
      .notNull(),
    amountInr: real('amount_inr').notNull(),
    payoutChannel: text('payout_channel').default('manual_admin_upi').notNull(),
    paymentReference: text('payment_reference').notNull(),
    status: text('status').default('paid').notNull(), // processing | paid | failed
    receiptNote: text('receipt_note').default('').notNull(),
    executedBy: integer('executed_by').references(() => users.id),
    executedAt: timestamp('executed_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('payout_user_idx').on(t.userId)]
);

// 53. reward_budget
export const rewardBudget = pgTable('reward_budget', {
  id: uuid('id').defaultRandom().primaryKey(),
  budgetCode: text('budget_code').notNull().unique(),
  fiscalMonth: text('fiscal_month').notNull(),
  totalAllocatedInr: real('total_allocated_inr').default(25000).notNull(),
  availableBudgetInr: real('available_budget_inr').default(25000).notNull(),
  approvedUnpaidInr: real('approved_unpaid_inr').default(0).notNull(),
  totalPaidInr: real('total_paid_inr').default(0).notNull(),
  monthlySpentInr: real('monthly_spent_inr').default(0).notNull(),
  notes: text('notes').default('Initial community contribution reward pool').notNull(),
  updatedBy: integer('updated_by').references(() => users.id),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 54. fraud_flags
export const fraudFlags = pgTable(
  'fraud_flags',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: integer('user_id').references(() => users.id),
    contributionId: uuid('contribution_id').references(() => contributions.id),
    withdrawalId: uuid('withdrawal_id').references(() => withdrawalRequests.id),
    flagType: text('flag_type').notNull(), // duplicate_content | duplicate_audio_checksum | high_similarity | rate_limit | daily_limit | suspicious_payout | abuse_alert
    severity: text('severity').default('low').notNull(), // low | medium | high
    details: text('details').notNull(),
    similarityScore: real('similarity_score').default(0).notNull(),
    status: text('status').default('open').notNull(), // open | dismissed | action_taken
    resolvedBy: integer('resolved_by').references(() => users.id),
    resolvedNote: text('resolved_note'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    resolvedAt: timestamp('resolved_at'),
  },
  (t) => [
    index('fraud_user_idx').on(t.userId),
    index('fraud_status_idx').on(t.status),
  ]
);

// 55. contributor_consent
export const contributorConsent = pgTable('contributor_consent', {
  id: uuid('id').defaultRandom().primaryKey(),
  contributionId: uuid('contribution_id')
    .references(() => contributions.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  publicDictionaryDisplay: boolean('public_dictionary_display').default(true).notNull(),
  publicAudioPlayback: boolean('public_audio_playback').default(true).notNull(),
  aiModelTraining: boolean('ai_model_training').default(false).notNull(),
  datasetExportRedistribution: boolean('dataset_export_redistribution').default(false).notNull(),
  voiceCloningOptIn: boolean('voice_cloning_opt_in').default(false).notNull(),
  deletionRequested: boolean('deletion_requested').default(false).notNull(),
  deletionRequestReason: text('deletion_request_reason'),
  deletionReviewedStatus: text('deletion_reviewed_status').default('none').notNull(), // none | requested | approved | restricted_by_training
  consentSummaryVersion: text('consent_summary_version').default('SAYOL-CONSENT-v2').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 56. reward_audit_logs
export const rewardAuditLogs = pgTable(
  'reward_audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    actorUserId: integer('actor_user_id').references(() => users.id),
    actorEmail: text('actor_email'),
    actorRole: text('actor_role').default('system').notNull(),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    details: text('details').notNull(),
    financialDeltaInr: real('financial_delta_inr').default(0).notNull(),
    pointsDelta: integer('points_delta').default(0).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('reward_audit_action_idx').on(t.action),
    index('reward_audit_created_idx').on(t.createdAt),
  ]
);

// 57. sentences
export const sentences = pgTable(
  'sentences',
  {
    id: serial('id').primaryKey(),
    sentenceCode: text('sentence_code').notNull().unique(), // e.g. SENT-001
    sentenceText: text('sentence_text').notNull(),
    sentenceMeitei: text('sentence_meitei').default('').notNull(),
    englishTranslation: text('english_translation').notNull(),
    dialect: text('dialect').default('Imphal Central Standard').notNull(),
    status: text('status').default('approved').notNull(), // approved | pending | archived
    createdBy: integer('created_by').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('sentences_text_idx').on(t.sentenceText),
    index('sentences_status_idx').on(t.status),
  ]
);

// 58. audio_fingerprints
export const audioFingerprints = pgTable(
  'audio_fingerprints',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    contributionId: uuid('contribution_id')
      .references(() => contributions.id, { onDelete: 'cascade' }),
    contributionAudioId: uuid('contribution_audio_id')
      .references(() => contributionAudio.id, { onDelete: 'cascade' }),
    sha256Checksum: text('sha256_checksum').notNull(),
    durationSec: real('duration_sec').default(0).notNull(),
    silenceRatio: real('silence_ratio').default(0).notNull(),
    clippingDetected: boolean('clipping_detected').default(false).notNull(),
    sampleRate: integer('sample_rate').default(44100).notNull(),
    acousticBands: jsonb('acoustic_bands').$type<number[]>().default([]).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('audio_fp_sha_idx').on(t.sha256Checksum),
    index('audio_fp_contrib_idx').on(t.contributionId),
  ]
);

// 59. contribution_duplicates
export const contributionDuplicates = pgTable(
  'contribution_duplicates',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    contributionId: uuid('contribution_id')
      .references(() => contributions.id, { onDelete: 'cascade' })
      .notNull(),
    candidateEntityId: text('candidate_entity_id').notNull(),
    candidateEntityType: text('candidate_entity_type').notNull(), // dictionary_entry | sentence | contribution | audio_contribution
    duplicateType: text('duplicate_type').notNull(), // exact_word | exact_sentence | exact_audio | high_similarity
    similarityScore: real('similarity_score').default(0).notNull(),
    isDismissedByAdmin: boolean('is_dismissed_by_admin').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('contrib_dups_contrib_idx').on(t.contributionId),
    index('contrib_dups_cand_idx').on(t.candidateEntityId),
  ]
);

// 60. contribution_similarity_results
export const contributionSimilarityResults = pgTable(
  'contribution_similarity_results',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    contributionId: uuid('contribution_id')
      .references(() => contributions.id, { onDelete: 'cascade' })
      .notNull(),
    comparisonTargetType: text('comparison_target_type').notNull(), // dictionary_entry | sentence | audio_fingerprint | contribution
    comparisonTargetId: text('comparison_target_id').notNull(),
    similarityScore: real('similarity_score').default(0).notNull(),
    matchingFields: jsonb('matching_fields')
      .$type<{
        romanized?: string;
        meitei?: string;
        meaning?: string;
        english?: string;
        text?: string;
        translation?: string;
        sha256?: string;
        acousticSimilarity?: number;
      }>()
      .default({})
      .notNull(),
    decisionStatus: text('decision_status').notNull(), // NEW WORD | EXACT WORD MATCH | POSSIBLE DUPLICATE | etc.
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('contrib_sim_contrib_idx').on(t.contributionId),
  ]
);

// ============================================================================
// SAYOL AI – CENTRALIZED MANIPURI VOICE DATA ENGINE (Tables 61–81)
// ============================================================================

// 61. voice_recording_sources
export const voiceRecordingSources = pgTable('voice_recording_sources', {
  id: serial('id').primaryKey(),
  sourceCode: text('source_code').notNull().unique(), // DICTIONARY_VOICE | VOICE_ASSISTANT | PRONUNCIATION_COACH | MY_VOCABULARY | COMMUNITY_CONTRIBUTION
  label: text('label').notNull(),
  description: text('description').default('').notNull(),
  defaultPrivacy: text('default_privacy').default('private').notNull(), // private | review_required
  rewardEligibleByDefault: boolean('reward_eligible_by_default').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 62. voice_speaker_profiles (privacy-conscious anonymous speaker profiles)
export const voiceSpeakerProfiles = pgTable(
  'voice_speaker_profiles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    anonymousSpeakerId: text('anonymous_speaker_id').notNull().unique(), // e.g. VSPK-A1B2C3
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    dialectLabel: text('dialect_label').default('Imphal Central Standard').notNull(),
    regionLabel: text('region_label').default('Manipur').notNull(),
    voluntaryDemographics: jsonb('voluntary_demographics').$type<Record<string, string>>().default({}).notNull(),
    demographicsConsentGranted: boolean('demographics_consent_granted').default(false).notNull(),
    assignedSplit: text('assigned_split'), // train | val | test (prevents speaker leakage!)
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('voice_speaker_user_idx').on(t.userId)]
);

// 63. voice_collection_records (central record across all 5 source modules)
export const voiceCollectionRecords = pgTable(
  'voice_collection_records',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    recordCode: text('record_code').notNull().unique(), // VREC-...
    sourceModule: text('source_module')
      .references(() => voiceRecordingSources.sourceCode)
      .notNull(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    sessionKey: text('session_key'),
    speakerProfileId: uuid('speaker_profile_id').references(() => voiceSpeakerProfiles.id, { onDelete: 'set null' }),
    // Cross-module foreign keys
    dictionaryEntryId: integer('dictionary_entry_id').references(() => dictionaryEntries.id, { onDelete: 'set null' }),
    dictionaryEntryCode: text('dictionary_entry_code'),
    vocabularyItemId: integer('vocabulary_item_id').references(() => vocabularyItems.id, { onDelete: 'set null' }),
    conversationId: integer('conversation_id').references(() => conversations.id, { onDelete: 'set null' }),
    pronunciationAttemptId: integer('pronunciation_attempt_id').references(() => pronunciationAttempts.id, { onDelete: 'set null' }),
    contributionId: uuid('contribution_id').references(() => contributions.id, { onDelete: 'set null' }),
    legacyAudioContributionId: integer('legacy_audio_contribution_id').references(() => audioContributions.id, { onDelete: 'set null' }),
    // Classification & workflow state
    detectedLanguage: text('detected_language').default('manipuri').notNull(), // manipuri | english | mixed
    detectedScript: text('detected_script').default('romanized').notNull(), // romanized | meitei_mayek | english | mixed
    contentLevel: text('content_level').default('word').notNull(), // word | sentence | conversational
    dialect: text('dialect').default('Imphal Central Standard').notNull(),
    isAttemptSuccessful: boolean('is_attempt_successful'),
    sensitiveContentFlag: boolean('sensitive_content_flag').default(false).notNull(),
    privacyScope: text('privacy_scope').default('private').notNull(), // private | public_dictionary | dataset_review
    status: text('status').default('pending_review').notNull(), // private_only | pending_review | approved | rejected | excluded_from_training | deletion_requested | deleted
    rewardReferenceKey: text('reward_reference_key').unique(), // Ensures one reward per unique audio asset across modules
    rewardEligible: boolean('reward_eligible').default(false).notNull(),
    recordedDate: text('recorded_date').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('voice_col_source_idx').on(t.sourceModule),
    index('voice_col_status_idx').on(t.status),
    index('voice_col_user_idx').on(t.userId),
    index('voice_col_dict_idx').on(t.dictionaryEntryId),
    index('voice_col_speaker_idx').on(t.speakerProfileId),
  ]
);

// 64. voice_audio_assets (private object references + compression metrics — NO raw audio blobs in Postgres)
export const voiceAudioAssets = pgTable(
  'voice_audio_assets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    recordId: uuid('record_id')
      .references(() => voiceCollectionRecords.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    sourceModule: text('source_module'),
    sourceRecordId: text('source_record_id'),
    originalObjectKey: text('original_object_key'),
    flacTrainingKey: text('flac_training_key'),
    opusPlaybackKey: text('opus_playback_key'),
    storageProvider: text('storage_provider').default('private_vault').notNull(), // gcs | s3 | private_vault | metadata_only
    gcsBucket: text('gcs_bucket'),
    originalFormat: text('original_format').default('wav').notNull(),
    compressedFormat: text('compressed_format').default('opus').notNull(),
    mimeType: text('mime_type').default('audio/wav').notNull(),
    fileSizeBytes: integer('file_size_bytes').default(0).notNull(),
    compressedSizeBytes: integer('compressed_size_bytes').default(0).notNull(),
    storageSavedBytes: integer('storage_saved_bytes').default(0).notNull(),
    compressionRatio: real('compression_ratio').default(1).notNull(),
    codec: text('codec').default('opus').notNull(),
    codecVersion: text('codec_version').default('libopus').notNull(),
    bitrateKbps: integer('bitrate_kbps').default(24).notNull(),
    durationSec: real('duration_sec').default(0).notNull(),
    sampleRateHz: integer('sample_rate_hz').default(16000).notNull(),
    channels: integer('channels').default(1).notNull(),
    compressionProfile: text('compression_profile').default('voice_standard').notNull(),
    processingStatus: text('processing_status').default('pending').notNull(), // pending | processing | completed | skipped_already_compressed | skipped_disabled | failed
    sha256Checksum: text('sha256_checksum').notNull(),
    malwareScanStatus: text('malware_scan_status').default('clean').notNull(), // clean | flagged | unconfigured
    retentionExpiresAt: timestamp('retention_expires_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('voice_asset_record_idx').on(t.recordId),
    index('voice_asset_sha_idx').on(t.sha256Checksum),
    index('voice_asset_user_idx').on(t.userId),
    index('voice_asset_status_idx').on(t.processingStatus),
    index('voice_asset_profile_idx').on(t.compressionProfile),
  ]
);

// 65. voice_consent_records (5 separate explicit consents per recording)
export const voiceConsentRecords = pgTable(
  'voice_consent_records',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    recordId: uuid('record_id')
      .references(() => voiceCollectionRecords.id, { onDelete: 'cascade' })
      .notNull(),
    audioAssetId: uuid('audio_asset_id').references(() => voiceAudioAssets.id, { onDelete: 'set null' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    serviceProcessing: boolean('service_processing').default(true).notNull(),
    personalLearning: boolean('personal_learning').default(false).notNull(),
    publicSharing: boolean('public_sharing').default(false).notNull(),
    aiTraining: boolean('ai_training').default(false).notNull(), // MUST be explicit, never preselected
    datasetExport: boolean('dataset_export').default(false).notNull(),
    consentVersion: text('consent_version').default('v1.0-2026').notNull(),
    consentSource: text('consent_source').default('explicit_checkbox').notNull(), // explicit_checkbox | legacy_audit_unclear | withdrawn
    purposeSummary: text('purpose_summary').default('User-selected voice workflow').notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    withdrawnAt: timestamp('withdrawn_at'),
    withdrawalReason: text('withdrawal_reason'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('voice_consent_record_idx').on(t.recordId),
    index('voice_consent_training_idx').on(t.aiTraining),
  ]
);

// 66. voice_audio_processing_jobs (CPU-only validation & compression queue with retry/idempotency)
export const voiceAudioProcessingJobs = pgTable(
  'voice_audio_processing_jobs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    recordId: uuid('record_id')
      .references(() => voiceCollectionRecords.id, { onDelete: 'cascade' })
      .notNull(),
    audioAssetId: uuid('audio_asset_id').references(() => voiceAudioAssets.id, { onDelete: 'cascade' }),
    jobType: text('job_type').default('validate_and_transcode').notNull(), // validate_and_transcode | opus_compress | stt_transcribe | qa_check
    status: text('status').default('queued').notNull(), // queued | processing | completed | failed | skipped
    codec: text('codec').default('opus').notNull(),
    compressionProfile: text('compression_profile').default('voice_standard').notNull(),
    workerMode: text('worker_mode').default('cpu_local').notNull(),
    progressPercent: integer('progress_percent').default(0).notNull(),
    errorMessage: text('error_message'),
    attempts: integer('attempts').default(0).notNull(),
    retryCount: integer('retry_count').default(0).notNull(),
    deadLetter: boolean('dead_letter').default(false).notNull(),
    idempotencyKey: text('idempotency_key').unique(),
    processingDurationMs: integer('processing_duration_ms').default(0).notNull(),
    startedAt: timestamp('started_at'),
    completedAt: timestamp('completed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('voice_proc_record_idx').on(t.recordId),
    index('voice_proc_asset_idx').on(t.audioAssetId),
    index('voice_proc_status_idx').on(t.status),
  ]
);

// 67. voice_audio_quality_reports
export const voiceAudioQualityReports = pgTable(
  'voice_audio_quality_reports',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    recordId: uuid('record_id')
      .references(() => voiceCollectionRecords.id, { onDelete: 'cascade' })
      .notNull(),
    audioAssetId: uuid('audio_asset_id').references(() => voiceAudioAssets.id, { onDelete: 'cascade' }),
    silenceRatio: real('silence_ratio').default(0).notNull(),
    noiseFloorDb: real('noise_floor_db').default(-45).notNull(),
    clippingDetected: boolean('clipping_detected').default(false).notNull(),
    invalidAudio: boolean('invalid_audio').default(false).notNull(),
    durationValid: boolean('duration_valid').default(true).notNull(),
    outputValidationStatus: text('output_validation_status').default('pending').notNull(), // pending | verified | fallback_original | failed
    qualityScore: integer('quality_score').default(0).notNull(),
    recommendation: text('recommendation').default('review').notNull(), // pass | review | reject
    issuesJson: jsonb('issues_json').$type<string[]>().default([]).notNull(),
    reportJson: jsonb('report_json').$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('voice_qa_record_idx').on(t.recordId)]
);

// 68. voice_transcripts
export const voiceTranscripts = pgTable(
  'voice_transcripts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    recordId: uuid('record_id')
      .references(() => voiceCollectionRecords.id, { onDelete: 'cascade' })
      .notNull(),
    originalTranscript: text('original_transcript').default('').notNull(),
    currentTranscript: text('current_transcript').default('').notNull(),
    meiteiMayekText: text('meitei_mayek_text').default('').notNull(),
    englishTranslation: text('english_translation').default('').notNull(),
    sttProvider: text('stt_provider').default('manual_or_user').notNull(),
    isUncertain: boolean('is_uncertain').default(false).notNull(),
    isVerified: boolean('is_verified').default(false).notNull(),
    codeSwitchingDetected: boolean('code_switching_detected').default(false).notNull(),
    verifiedBy: integer('verified_by').references(() => users.id, { onDelete: 'set null' }),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('voice_trans_record_idx').on(t.recordId)]
);

// 69. voice_transcript_corrections
export const voiceTranscriptCorrections = pgTable(
  'voice_transcript_corrections',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    transcriptId: uuid('transcript_id')
      .references(() => voiceTranscripts.id, { onDelete: 'cascade' })
      .notNull(),
    recordId: uuid('record_id')
      .references(() => voiceCollectionRecords.id, { onDelete: 'cascade' })
      .notNull(),
    previousText: text('previous_text').notNull(),
    correctedText: text('corrected_text').notNull(),
    reason: text('reason').default('').notNull(),
    correctedBy: integer('corrected_by').references(() => users.id, { onDelete: 'set null' }),
    actorRole: text('actor_role').default('user').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('voice_tcorr_record_idx').on(t.recordId)]
);

// 70. voice_dialect_labels
export const voiceDialectLabels = pgTable(
  'voice_dialect_labels',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    recordId: uuid('record_id')
      .references(() => voiceCollectionRecords.id, { onDelete: 'cascade' })
      .notNull(),
    dialect: text('dialect').notNull(),
    region: text('region').default('Manipur').notNull(),
    accentNotes: text('accent_notes').default('').notNull(),
    assignedBy: integer('assigned_by').references(() => users.id, { onDelete: 'set null' }),
    isVerified: boolean('is_verified').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('voice_dialect_record_idx').on(t.recordId)]
);

// 71. voice_duplicate_results (independent word / sentence / voice checks)
export const voiceDuplicateResults = pgTable(
  'voice_duplicate_results',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    recordId: uuid('record_id')
      .references(() => voiceCollectionRecords.id, { onDelete: 'cascade' })
      .notNull(),
    wordStatus: text('word_status').default('NOT_APPLICABLE').notNull(),
    sentenceStatus: text('sentence_status').default('NOT_APPLICABLE').notNull(),
    voiceStatus: text('voice_status').default('NEW_AUDIO').notNull(),
    exactShaDuplicateRecordId: uuid('exact_sha_duplicate_record_id'),
    matchedEntityCode: text('matched_entity_code'),
    similarityScore: real('similarity_score').default(0).notNull(),
    detailsJson: jsonb('details_json').$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('voice_dup_record_idx').on(t.recordId)]
);

// 72. voice_review_records
export const voiceReviewRecords = pgTable(
  'voice_review_records',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    recordId: uuid('record_id')
      .references(() => voiceCollectionRecords.id, { onDelete: 'cascade' })
      .notNull(),
    reviewerId: integer('reviewer_id').references(() => users.id, { onDelete: 'set null' }),
    reviewerEmail: text('reviewer_email').default('').notNull(),
    decision: text('decision').notNull(), // approve | reject | exclude_from_training | request_correction
    pronunciationVerified: boolean('pronunciation_verified').default(false).notNull(),
    notes: text('notes').default('').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('voice_rev_record_idx').on(t.recordId)]
);

// 73. voice_training_eligibility (strict STT vs TTS gate)
export const voiceTrainingEligibility = pgTable(
  'voice_training_eligibility',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    recordId: uuid('record_id')
      .references(() => voiceCollectionRecords.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    sttEligible: boolean('stt_eligible').default(false).notNull(),
    ttsEligible: boolean('tts_eligible').default(false).notNull(),
    publicDictionaryEligible: boolean('public_dictionary_eligible').default(false).notNull(),
    exportEligible: boolean('export_eligible').default(false).notNull(),
    blockingReasons: jsonb('blocking_reasons').$type<string[]>().default([]).notNull(),
    evaluatedAt: timestamp('evaluated_at').defaultNow().notNull(),
  },
  (t) => [
    index('voice_elig_stt_idx').on(t.sttEligible),
    index('voice_elig_tts_idx').on(t.ttsEligible),
  ]
);

// 74. voice_dataset_versions
export const voiceDatasetVersions = pgTable('voice_dataset_versions', {
  id: uuid('id').defaultRandom().primaryKey(),
  versionCode: text('version_code').notNull().unique(), // VDS-v1.0.0
  name: text('name').notNull(),
  taskType: text('task_type').default('STT').notNull(), // STT | TTS | BOTH
  status: text('status').default('ready').notNull(), // draft | ready | exported | archived
  totalItems: integer('total_items').default(0).notNull(),
  trainCount: integer('train_count').default(0).notNull(),
  valCount: integer('val_count').default(0).notNull(),
  testCount: integer('test_count').default(0).notNull(),
  uniqueSpeakers: integer('unique_speakers').default(0).notNull(),
  totalDurationSec: real('total_duration_sec').default(0).notNull(),
  speakerDisjoint: boolean('speaker_disjoint').default(true).notNull(),
  manifestSha256: text('manifest_sha256').default('').notNull(),
  provenanceNotes: text('provenance_notes').default('').notNull(),
  createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 75. voice_dataset_items
export const voiceDatasetItems = pgTable(
  'voice_dataset_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    datasetVersionId: uuid('dataset_version_id')
      .references(() => voiceDatasetVersions.id, { onDelete: 'cascade' })
      .notNull(),
    recordId: uuid('record_id')
      .references(() => voiceCollectionRecords.id, { onDelete: 'cascade' })
      .notNull(),
    split: text('split').default('train').notNull(), // train | val | test
    speakerAnonymousId: text('speaker_anonymous_id').notNull(),
    transcriptSnapshot: text('transcript_snapshot').notNull(),
    dialectSnapshot: text('dialect_snapshot').notNull(),
    durationSec: real('duration_sec').default(0).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('voice_ds_item_ver_idx').on(t.datasetVersionId),
    uniqueIndex('voice_ds_item_unique_uidx').on(t.datasetVersionId, t.recordId),
  ]
);

// 76. voice_dataset_exports
export const voiceDatasetExports = pgTable(
  'voice_dataset_exports',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    datasetVersionId: uuid('dataset_version_id')
      .references(() => voiceDatasetVersions.id, { onDelete: 'cascade' })
      .notNull(),
    format: text('format').default('jsonl').notNull(), // jsonl | csv | colab_bundle
    targetPipeline: text('target_pipeline').default('stt').notNull(), // stt | tts
    itemCount: integer('item_count').default(0).notNull(),
    exportedByEmail: text('exported_by_email').default('').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('voice_ds_exp_ver_idx').on(t.datasetVersionId)]
);

// 77. voice_model_versions
export const voiceModelVersions = pgTable('voice_model_versions', {
  id: uuid('id').defaultRandom().primaryKey(),
  modelCode: text('model_code').notNull().unique(),
  modelType: text('model_type').notNull(), // stt | tts | pronunciation
  providerAdapter: text('provider_adapter').default('external_configurable').notNull(),
  versionLabel: text('version_label').notNull(),
  datasetVersionId: uuid('dataset_version_id').references(() => voiceDatasetVersions.id, { onDelete: 'set null' }),
  status: text('status').default('unconfigured').notNull(), // unconfigured | draft | active | archived
  configNotes: text('config_notes').default('').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 78. voice_training_jobs (CPU prep + optional Colab / Kaggle / Cloud GPU adapter jobs)
export const voiceTrainingJobs = pgTable('voice_training_jobs', {
  id: uuid('id').defaultRandom().primaryKey(),
  jobCode: text('job_code').notNull().unique(),
  datasetVersionId: uuid('dataset_version_id').references(() => voiceDatasetVersions.id, { onDelete: 'set null' }),
  targetPlatform: text('target_platform').default('google_colab').notNull(), // google_colab | kaggle | cloud_gpu | dedicated_gpu
  taskType: text('task_type').default('stt').notNull(), // stt | tts | pronunciation
  status: text('status').default('manifest_ready').notNull(), // manifest_ready | awaiting_gpu_worker | running | completed | failed
  honestNotice: text('honest_notice').default('No GPU worker connected — export dataset manifest to run on Colab/Kaggle/Cloud GPU.').notNull(),
  createdByEmail: text('created_by_email').default('').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 79. voice_model_evaluations
export const voiceModelEvaluations = pgTable('voice_model_evaluations', {
  id: uuid('id').defaultRandom().primaryKey(),
  modelVersionId: uuid('model_version_id')
    .references(() => voiceModelVersions.id, { onDelete: 'cascade' })
    .notNull(),
  datasetVersionId: uuid('dataset_version_id').references(() => voiceDatasetVersions.id, { onDelete: 'set null' }),
  metricName: text('metric_name').notNull(), // wer | cer | mos
  metricValue: real('metric_value').notNull(),
  notes: text('notes').default('').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 80. voice_deletion_requests
export const voiceDeletionRequests = pgTable(
  'voice_deletion_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    recordId: uuid('record_id').references(() => voiceCollectionRecords.id, { onDelete: 'set null' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    requestType: text('request_type').default('delete_recording').notNull(), // withdraw_training | delete_recording
    reason: text('reason').default('').notNull(),
    status: text('status').default('completed').notNull(), // pending | completed
    releasedModelNotice: text('released_model_notice')
      .default('Removed from future training and active storage. Already-released datasets or previously trained model weights cannot be retroactively altered.')
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('voice_del_user_idx').on(t.userId)]
);

// 81. voice_audit_logs
export const voiceAuditLogs = pgTable(
  'voice_audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    recordId: uuid('record_id').references(() => voiceCollectionRecords.id, { onDelete: 'set null' }),
    audioAssetId: uuid('audio_asset_id').references(() => voiceAudioAssets.id, { onDelete: 'set null' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    actorEmail: text('actor_email').default('system').notNull(),
    actorRole: text('actor_role').default('system').notNull(),
    action: text('action').notNull(),
    details: text('details').default('').notNull(),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('voice_audit_action_idx').on(t.action)]
);

// 82. voice_compression_profiles (Admin-configurable Opus & optional neural codec feature flags)
export const voiceCompressionProfiles = pgTable('voice_compression_profiles', {
  id: serial('id').primaryKey(),
  profileKey: text('profile_key').notNull().unique(), // voice_low_bandwidth | voice_standard | voice_high_quality | voice_streaming | voice_archive
  label: text('label').notNull(),
  description: text('description').default('').notNull(),
  codec: text('codec').default('opus').notNull(),
  bitrateKbps: integer('bitrate_kbps').notNull(),
  sampleRateHz: integer('sample_rate_hz').notNull(),
  channels: integer('channels').default(1).notNull(),
  complexity: integer('complexity').default(10).notNull(),
  application: text('application').default('voip').notNull(), // voip | audio | restricted_lowdelay
  vbr: boolean('vbr').default(true).notNull(),
  isDefault: boolean('is_default').default(false).notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  compressionEnabled: boolean('compression_enabled').default(true).notNull(),
  neuralEncodecEnabled: boolean('neural_encodec_enabled').default(false).notNull(),
  neuralDacEnabled: boolean('neural_dac_enabled').default(false).notNull(),
  audiodecBlocked: boolean('audiodec_blocked').default(true).notNull(),
  updatedBy: text('updated_by'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});





