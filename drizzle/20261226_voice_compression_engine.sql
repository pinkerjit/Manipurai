-- =============================================================================
-- SAYOL AI – Reversible PostgreSQL Migration: Voice & Speech Compression Engine
-- Preserves existing Google Cloud SQL (PostgreSQL) schema & data.
-- Extends existing tables (voice_audio_assets, voice_audio_processing_jobs,
-- voice_consent_records, voice_audio_quality_reports, voice_audit_logs) and
-- introduces voice_compression_profiles.
-- Applied via Drizzle schema push (cloudsql.UpdateSchema); kept for audit & DOWN rollback.
-- =============================================================================

-- +migrate Up
ALTER TABLE IF EXISTS public.voice_audio_assets
  ADD COLUMN IF NOT EXISTS user_id integer REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS source_module text,
  ADD COLUMN IF NOT EXISTS source_record_id text,
  ADD COLUMN IF NOT EXISTS gcs_bucket text,
  ADD COLUMN IF NOT EXISTS compressed_format text NOT NULL DEFAULT 'opus',
  ADD COLUMN IF NOT EXISTS compressed_size_bytes integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS storage_saved_bytes integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS compression_ratio real NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS codec text NOT NULL DEFAULT 'opus',
  ADD COLUMN IF NOT EXISTS codec_version text NOT NULL DEFAULT 'libopus',
  ADD COLUMN IF NOT EXISTS bitrate_kbps integer NOT NULL DEFAULT 24,
  ADD COLUMN IF NOT EXISTS compression_profile text NOT NULL DEFAULT 'voice_standard',
  ADD COLUMN IF NOT EXISTS processing_status text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS retention_expires_at timestamp,
  ADD COLUMN IF NOT EXISTS updated_at timestamp NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS voice_asset_user_idx ON public.voice_audio_assets (user_id);
CREATE INDEX IF NOT EXISTS voice_asset_status_idx ON public.voice_audio_assets (processing_status);
CREATE INDEX IF NOT EXISTS voice_asset_profile_idx ON public.voice_audio_assets (compression_profile);

ALTER TABLE IF EXISTS public.voice_consent_records
  ADD COLUMN IF NOT EXISTS audio_asset_id uuid REFERENCES public.voice_audio_assets(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_at timestamp NOT NULL DEFAULT now();

ALTER TABLE IF EXISTS public.voice_audio_processing_jobs
  ADD COLUMN IF NOT EXISTS audio_asset_id uuid REFERENCES public.voice_audio_assets(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS codec text NOT NULL DEFAULT 'opus',
  ADD COLUMN IF NOT EXISTS compression_profile text NOT NULL DEFAULT 'voice_standard',
  ADD COLUMN IF NOT EXISTS retry_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS dead_letter boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS idempotency_key text UNIQUE,
  ADD COLUMN IF NOT EXISTS processing_duration_ms integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS started_at timestamp,
  ADD COLUMN IF NOT EXISTS completed_at timestamp;

CREATE INDEX IF NOT EXISTS voice_proc_asset_idx ON public.voice_audio_processing_jobs (audio_asset_id);
CREATE INDEX IF NOT EXISTS voice_proc_status_idx ON public.voice_audio_processing_jobs (status);

ALTER TABLE IF EXISTS public.voice_audio_quality_reports
  ADD COLUMN IF NOT EXISTS audio_asset_id uuid REFERENCES public.voice_audio_assets(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS duration_valid boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS output_validation_status text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS report_json jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE IF EXISTS public.voice_audit_logs
  ADD COLUMN IF NOT EXISTS audio_asset_id uuid REFERENCES public.voice_audio_assets(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS user_id integer REFERENCES public.users(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.voice_compression_profiles (
  id serial PRIMARY KEY,
  profile_key text NOT NULL UNIQUE,
  label text NOT NULL,
  description text NOT NULL DEFAULT '',
  codec text NOT NULL DEFAULT 'opus',
  bitrate_kbps integer NOT NULL,
  sample_rate_hz integer NOT NULL,
  channels integer NOT NULL DEFAULT 1,
  complexity integer NOT NULL DEFAULT 10,
  application text NOT NULL DEFAULT 'voip',
  vbr boolean NOT NULL DEFAULT true,
  is_default boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  compression_enabled boolean NOT NULL DEFAULT true,
  neural_encodec_enabled boolean NOT NULL DEFAULT false,
  neural_dac_enabled boolean NOT NULL DEFAULT false,
  audiodec_blocked boolean NOT NULL DEFAULT true,
  updated_by text,
  updated_at timestamp NOT NULL DEFAULT now()
);

-- +migrate Down (Rollback Script)
DROP TABLE IF EXISTS public.voice_compression_profiles;

ALTER TABLE IF EXISTS public.voice_audit_logs
  DROP COLUMN IF EXISTS user_id,
  DROP COLUMN IF EXISTS audio_asset_id;

ALTER TABLE IF EXISTS public.voice_audio_quality_reports
  DROP COLUMN IF EXISTS report_json,
  DROP COLUMN IF EXISTS output_validation_status,
  DROP COLUMN IF EXISTS duration_valid,
  DROP COLUMN IF EXISTS audio_asset_id;

DROP INDEX IF EXISTS voice_proc_status_idx;
DROP INDEX IF EXISTS voice_proc_asset_idx;
ALTER TABLE IF EXISTS public.voice_audio_processing_jobs
  DROP COLUMN IF EXISTS completed_at,
  DROP COLUMN IF EXISTS started_at,
  DROP COLUMN IF EXISTS processing_duration_ms,
  DROP COLUMN IF EXISTS idempotency_key,
  DROP COLUMN IF EXISTS dead_letter,
  DROP COLUMN IF EXISTS retry_count,
  DROP COLUMN IF EXISTS compression_profile,
  DROP COLUMN IF EXISTS codec,
  DROP COLUMN IF EXISTS audio_asset_id;

ALTER TABLE IF EXISTS public.voice_consent_records
  DROP COLUMN IF EXISTS updated_at,
  DROP COLUMN IF EXISTS audio_asset_id;

DROP INDEX IF EXISTS voice_asset_profile_idx;
DROP INDEX IF EXISTS voice_asset_status_idx;
DROP INDEX IF EXISTS voice_asset_user_idx;
ALTER TABLE IF EXISTS public.voice_audio_assets
  DROP COLUMN IF EXISTS updated_at,
  DROP COLUMN IF EXISTS retention_expires_at,
  DROP COLUMN IF EXISTS processing_status,
  DROP COLUMN IF EXISTS compression_profile,
  DROP COLUMN IF EXISTS bitrate_kbps,
  DROP COLUMN IF EXISTS codec_version,
  DROP COLUMN IF EXISTS codec,
  DROP COLUMN IF EXISTS compression_ratio,
  DROP COLUMN IF EXISTS storage_saved_bytes,
  DROP COLUMN IF EXISTS compressed_size_bytes,
  DROP COLUMN IF EXISTS compressed_format,
  DROP COLUMN IF EXISTS gcs_bucket,
  DROP COLUMN IF EXISTS source_record_id,
  DROP COLUMN IF EXISTS source_module,
  DROP COLUMN IF EXISTS user_id;
