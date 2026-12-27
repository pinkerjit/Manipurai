/**
 * SAYOL AI – Admin Voice & Speech Compression Dashboard Panel
 * Manages centralized Xiph Opus compression, Cloud SQL metadata analytics,
 * Google Cloud Storage private bucket status & lifecycle rules, compression profiles,
 * feature flags (EnCodec/DAC off by default, AudioDec blocked), failed job retries,
 * signed playback inspection, and coordinated storage+DB deletion.
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Cpu,
  Database,
  HardDrive,
  Lock,
  LogIn,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Square,
  Trash2,
} from 'lucide-react';
import { p5Fetch } from './phase5/phase5Api';
import { signInWithGoogle } from '../lib/firebase';
import { useAdminAudioPlayer } from '../utils/adminAudioPlayer';
import { formatBytesCompact } from '../utils/browserAudioCompressor';

export const AdminVoiceCompressionPanel: React.FC<{
  onNotify?: (msg: string, isError?: boolean) => void;
}> = ({ onNotify }) => {
  const [stats, setStats] = useState<any | null>(null);
  const [jobsData, setJobsData] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [profileEdits, setProfileEdits] = useState<Record<string, any>>({});
  const [confirmDeleteAsset, setConfirmDeleteAsset] = useState<{ assetId: string; label: string } | null>(null);
  const [inspectItem, setInspectItem] = useState<any | null>(null);
  const { playingId, togglePlay } = useAdminAudioPlayer();

  const loadAll = useCallback(async () => {
    setLoading(true);
    setAuthError('');
    try {
      const [statsRes, jobsRes] = await Promise.all([
        p5Fetch('/api/v1/admin/audio/compression-stats'),
        p5Fetch(`/api/v1/admin/audio/processing-jobs?status=${encodeURIComponent(statusFilter)}`),
      ]);
      const statsJson = await statsRes.json();
      if (!statsRes.ok) {
        setAuthError(statsJson.error || 'Administrator sign-in required.');
        setLoading(false);
        return;
      }
      const jobsJson = await jobsRes.json();
      setStats(statsJson);
      setJobsData(jobsJson.items || []);

      const nextEdits: Record<string, any> = {};
      for (const p of statsJson.profiles || []) {
        nextEdits[p.profileKey] = {
          bitrateKbps: p.bitrateKbps,
          sampleRateHz: p.sampleRateHz,
          channels: p.channels,
          complexity: p.complexity,
          application: p.application,
        };
      }
      setProfileEdits(nextEdits);
    } catch {
      setAuthError('Unable to reach Voice Compression Engine backend.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleToggleGlobal = async (patch: Record<string, unknown>) => {
    setBusyKey('global_config');
    try {
      const res = await p5Fetch('/api/v1/admin/audio/config', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to update configuration.');
      onNotify?.('Compression configuration updated in Cloud SQL.');
      await loadAll();
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Update failed.', true);
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveProfile = async (profileKey: string, setAsDefault = false) => {
    setBusyKey(`prof_${profileKey}`);
    try {
      const ed = profileEdits[profileKey] || {};
      const res = await p5Fetch(`/api/v1/admin/audio/profiles/${encodeURIComponent(profileKey)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          ...ed,
          ...(setAsDefault ? { isDefault: true } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to update profile.');
      onNotify?.(`Updated profile "${profileKey}".`);
      await loadAll();
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Profile update failed.', true);
    } finally {
      setBusyKey(null);
    }
  };

  const handleRetryJob = async (jobId: string) => {
    setBusyKey(`retry_${jobId}`);
    try {
      const res = await p5Fetch(`/api/v1/admin/audio/jobs/${encodeURIComponent(jobId)}/retry`, {
        method: 'POST',
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Retry failed.');
      onNotify?.(`Retried job successfully (${json.result?.savedPercent ?? 0}% saved).`);
      await loadAll();
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Retry failed.', true);
    } finally {
      setBusyKey(null);
    }
  };

  const handleReprocessAsset = async (assetId: string) => {
    setBusyKey(`reproc_${assetId}`);
    try {
      const res = await p5Fetch(`/api/v1/audio/${encodeURIComponent(assetId)}/reprocess`, {
        method: 'POST',
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Reprocess failed.');
      onNotify?.(`Reprocessed from original archive (${json.result?.savedPercent ?? 0}% saved).`);
      await loadAll();
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Reprocess failed.', true);
    } finally {
      setBusyKey(null);
    }
  };

  const handleExecuteDelete = async () => {
    if (!confirmDeleteAsset) return;
    const { assetId } = confirmDeleteAsset;
    setConfirmDeleteAsset(null);
    setBusyKey(`del_${assetId}`);
    try {
      const res = await p5Fetch(`/api/v1/audio/${encodeURIComponent(assetId)}`, {
        method: 'DELETE',
        body: JSON.stringify({ reason: 'Administrator deletion from Voice Compression console' }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Coordinated delete failed.');
      onNotify?.('Audio asset deleted across object storage and Cloud SQL.');
      await loadAll();
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Delete failed.', true);
    } finally {
      setBusyKey(null);
    }
  };

  const handleApplyLifecycle = async () => {
    setBusyKey('lifecycle');
    try {
      const res = await p5Fetch('/api/v1/admin/audio/lifecycle/apply', {
        method: 'POST',
        body: JSON.stringify({ tempDays: stats?.gcsStorage?.lifecycleTempDays || 2 }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Lifecycle configuration failed.');
      onNotify?.(json.applied ? 'GCS bucket lifecycle rules applied.' : json.reason || 'GCS not configured.');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Lifecycle request failed.', true);
    } finally {
      setBusyKey(null);
    }
  };

  if (authError) {
    return (
      <div className="rounded-3xl bg-white dark:bg-[#1D261D] border border-[#DCE8DC] dark:border-[#2D3B2D] p-8 text-center space-y-3">
        <ShieldAlert size={28} className="mx-auto text-[#F4B740]" />
        <h3 className="text-base font-bold text-[#1F2A1F] dark:text-[#F4FFF4]">
          Voice Compression Console Requires Administrator Sign-In
        </h3>
        <p className="text-xs text-[#556455] dark:text-[#BCC8BC] max-w-md mx-auto">{authError}</p>
        <button
          type="button"
          onClick={() => signInWithGoogle().then(() => loadAll())}
          className="px-5 py-2.5 rounded-2xl bg-[#D8EAD7] hover:bg-[#CDE4CB] text-[#1F2A1F] text-xs font-semibold inline-flex items-center gap-2"
        >
          <LogIn size={14} /> Sign in with Google
        </button>
      </div>
    );
  }

  if (loading && !stats) {
    return (
      <div className="rounded-3xl bg-white dark:bg-[#1D261D] border border-[#DCE8DC] dark:border-[#2D3B2D] p-8 text-xs text-[#556455]">
        Loading Voice &amp; Speech Compression Engine analytics...
      </div>
    );
  }

  const t = stats?.totals || {};
  const gcs = stats?.gcsStorage || {};
  const gcsCost = stats?.gcsCostEstimate || {};
  const caps = stats?.codecCapabilities || {};
  const profiles: any[] = stats?.profiles || [];
  const defaultProfile = profiles.find((p) => p.isDefault) || profiles[0];
  const compressionEnabled = defaultProfile?.compressionEnabled ?? true;

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-3xl bg-white dark:bg-[#1D261D] border border-[#DCE8DC] dark:border-[#2D3B2D] p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#3BB273] uppercase tracking-wide">
            <Sliders size={13} /> Xiph Opus Engine · Cloud SQL PostgreSQL + Private GCS Storage
          </div>
          <h2 className="text-lg font-extrabold text-[#1F2A1F] dark:text-[#F4FFF4]">
            Voice &amp; Speech Compression Control Center
          </h2>
          <p className="text-xs text-[#556455] dark:text-[#BCC8BC]">
            Tracks real original vs Opus-compressed audio footprints, job queues, Cloud Storage costs, and codec licensing.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busyKey === 'global_config'}
            onClick={() => handleToggleGlobal({ compressionEnabled: !compressionEnabled })}
            className={`px-4 py-2 rounded-2xl text-xs font-semibold border transition-colors ${
              compressionEnabled
                ? 'bg-[#D8EAD7] border-[#8CCB89] text-[#1F2A1F]'
                : 'bg-[#F4F9F4] dark:bg-[#141B14] border-[#DCE8DC] dark:border-[#2D3B2D] text-[#556455]'
            }`}
          >
            Opus Compression: {compressionEnabled ? 'Enabled' : 'Paused'}
          </button>
          <button
            type="button"
            onClick={loadAll}
            className="px-3.5 py-2 rounded-2xl bg-[#EEF6EE] dark:bg-[#141B14] border border-[#DCE8DC] dark:border-[#2D3B2D] text-xs font-semibold text-[#1F2A1F] dark:text-[#F4FFF4] inline-flex items-center gap-1.5"
          >
            <RefreshCw size={13} /> Refresh
          </button>
        </div>
      </div>

      {/* KPI Metrics Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
        {[
          { label: 'Audio Files', value: t.totalAudioFiles ?? 0 },
          { label: 'Compressed', value: t.compressedCount ?? 0 },
          { label: 'Pending / Failed', value: `${t.pendingCount ?? 0} / ${t.failedCount ?? 0}` },
          { label: 'Original Size', value: formatBytesCompact(t.totalOriginalBytes ?? 0) },
          { label: 'Compressed Size', value: formatBytesCompact(t.totalCompressedBytes ?? 0) },
          { label: 'Storage Saved', value: `${formatBytesCompact(t.totalStorageSavedBytes ?? 0)} (${t.storageSavingsPercent ?? 0}%)` },
          { label: 'Avg Ratio', value: `${t.averageCompressionRatio ?? 1}x` },
          { label: 'AI-Eligible', value: `${t.trainingEligibleCount ?? 0} (${t.averageDurationSec ?? 0}s avg)` },
        ].map((card) => (
          <div
            key={card.label}
            className="rounded-2xl bg-white dark:bg-[#1D261D] border border-[#DCE8DC] dark:border-[#2D3B2D] p-3.5"
          >
            <div className="text-[10px] font-semibold uppercase tracking-wide text-[#7A8A7A]">{card.label}</div>
            <div className="text-sm font-extrabold text-[#1F2A1F] dark:text-[#F4FFF4] mt-1">{card.value}</div>
          </div>
        ))}
      </div>

      {/* Cloud Architecture, Storage & Source Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Google Cloud Storage & Cost Estimate */}
        <div className="rounded-3xl bg-white dark:bg-[#1D261D] border border-[#DCE8DC] dark:border-[#2D3B2D] p-5 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-bold text-[#1F2A1F] dark:text-[#F4FFF4] flex items-center gap-1.5">
              <Cloud size={15} className="text-[#3BB273]" /> Private Storage &amp; GCS Estimate
            </span>
            <span
              className={`px-2 py-0.5 rounded-lg text-[10px] font-bold ${
                gcs.gcsConfigured
                  ? 'bg-[#D8EAD7] text-[#1F2A1F]'
                  : 'bg-[#EEF6EE] dark:bg-[#141B14] text-[#556455]'
              }`}
            >
              {gcs.activeProvider === 'gcs' ? 'GCS Private Bucket' : gcs.activeProvider === 's3' ? 'S3 Private' : 'Private Local Vault (Preview)'}
            </span>
          </div>

          <div className="space-y-1.5 text-[#556455] dark:text-[#BCC8BC]">
            <div>
              Bucket: <strong className="font-mono text-[#1F2A1F] dark:text-[#F4FFF4]">{gcs.bucketName || 'Not set (GCS_VOICE_BUCKET)'}</strong>
            </div>
            <div>
              Signed URL TTL: <strong>{gcs.signedUrlTtlSeconds || 180}s</strong> · Temp cleanup: <strong>{gcs.lifecycleTempDays || 2}d</strong>
            </div>
            <div className="pt-1 border-t border-[#E8F2E8] dark:border-[#2D3B2D]">
              <div>Est. Original Only (Standard): <strong>${gcsCost.originalOnlyMonthlyUsd ?? 0}/mo</strong></div>
              <div>Est. Compressed Only (Standard): <strong className="text-[#3BB273]">${gcsCost.compressedOnlyMonthlyUsd ?? 0}/mo</strong></div>
              <div>Projected Annual Tiered Savings: <strong>${gcsCost.projectedAnnualStorageSavingsIfTieredUsd ?? 0}/yr</strong></div>
            </div>
          </div>

          <button
            type="button"
            disabled={busyKey === 'lifecycle'}
            onClick={handleApplyLifecycle}
            className="w-full py-2 rounded-xl bg-[#EEF6EE] dark:bg-[#141B14] border border-[#DCE8DC] dark:border-[#2D3B2D] text-[#1F2A1F] dark:text-[#F4FFF4] font-semibold hover:bg-[#D8EAD7]"
          >
            {gcs.gcsConfigured ? 'Sync GCS Bucket Lifecycle Rules' : 'Check GCS Lifecycle Readiness'}
          </button>
        </div>

        {/* Source Module Breakdown */}
        <div className="rounded-3xl bg-white dark:bg-[#1D261D] border border-[#DCE8DC] dark:border-[#2D3B2D] p-5 space-y-3 text-xs">
          <div className="font-bold text-[#1F2A1F] dark:text-[#F4FFF4] flex items-center gap-1.5">
            <Database size={15} className="text-[#3BB273]" /> Breakdown by Voice Source
          </div>
          <div className="space-y-2">
            {Object.keys(stats?.sourceBreakdown || {}).length === 0 ? (
              <div className="text-[#7A8A7A]">No compressed audio assets recorded yet.</div>
            ) : (
              Object.entries(stats.sourceBreakdown).map(([src, info]: [string, any]) => (
                <div
                  key={src}
                  className="p-2.5 rounded-xl bg-[#FAFDFA] dark:bg-[#141B14] border border-[#E8F2E8] dark:border-[#2D3B2D] flex items-center justify-between"
                >
                  <div>
                    <div className="font-semibold text-[#1F2A1F] dark:text-[#F4FFF4]">{src}</div>
                    <div className="text-[10px] text-[#7A8A7A]">{info.count} file(s)</div>
                  </div>
                  <div className="text-right text-[11px]">
                    <span className="text-[#7A8A7A]">{formatBytesCompact(info.originalBytes)}</span> →{' '}
                    <strong className="text-[#3BB273]">{formatBytesCompact(info.compressedBytes)}</strong>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Codec Usage & Detected Container Support */}
        <div className="rounded-3xl bg-white dark:bg-[#1D261D] border border-[#DCE8DC] dark:border-[#2D3B2D] p-5 space-y-3 text-xs">
          <div className="font-bold text-[#1F2A1F] dark:text-[#F4FFF4] flex items-center gap-1.5">
            <Cpu size={15} className="text-[#3BB273]" /> Detected Container Codecs
          </div>
          <div className="text-[11px] text-[#556455] dark:text-[#BCC8BC]">
            Engine: <strong>{caps.ffmpegVersion || 'Unavailable'}</strong>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(caps.formatDetails || []).map((fmt: any) => (
              <span
                key={fmt.format}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border ${
                  fmt.decoderDetected
                    ? 'bg-[#D8EAD7] border-[#8CCB89] text-[#1F2A1F]'
                    : 'bg-[#F4F9F4] border-[#DCE8DC] text-[#9AA89A]'
                }`}
              >
                {fmt.format.toUpperCase()} {fmt.decoderDetected ? '✓' : '✕'}
              </span>
            ))}
          </div>
          <div className="pt-2 border-t border-[#E8F2E8] dark:border-[#2D3B2D] space-y-1.5">
            <div className="font-semibold text-[#1F2A1F] dark:text-[#F4FFF4]">Optional Neural Codecs (Feature-Flagged Off)</div>
            <label className="flex items-center justify-between text-[11px]">
              <span>facebookresearch/encodec (MIT code / CC-BY-NC weights)</span>
              <input
                type="checkbox"
                checked={Boolean(defaultProfile?.neuralEncodecEnabled)}
                onChange={(e) => handleToggleGlobal({ neuralEncodecEnabled: e.target.checked })}
                className="accent-[#3BB273]"
              />
            </label>
            <label className="flex items-center justify-between text-[11px]">
              <span>descript-audio-codec (MIT)</span>
              <input
                type="checkbox"
                checked={Boolean(defaultProfile?.neuralDacEnabled)}
                onChange={(e) => handleToggleGlobal({ neuralDacEnabled: e.target.checked })}
                className="accent-[#3BB273]"
              />
            </label>
            <div className="flex items-center justify-between text-[11px] text-[#b83737] dark:text-[#f28b8b]">
              <span>AudioDec (Unresolved license)</span>
              <span className="inline-flex items-center gap-1 font-bold">
                <Lock size={11} /> BLOCKED
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Configurable Compression Profiles */}
      <div className="rounded-3xl bg-white dark:bg-[#1D261D] border border-[#DCE8DC] dark:border-[#2D3B2D] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-[#1F2A1F] dark:text-[#F4FFF4] flex items-center gap-2">
            <HardDrive size={15} className="text-[#3BB273]" /> Configurable Opus Compression Profiles
          </h3>
          <span className="text-[11px] text-[#7A8A7A]">Defaults to Voice Standard (24 kbps · 16 kHz Mono VOIP)</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3 text-xs">
          {profiles.map((p) => {
            const ed = profileEdits[p.profileKey] || p;
            return (
              <div
                key={p.profileKey}
                className={`rounded-2xl p-4 border space-y-2.5 ${
                  p.isDefault
                    ? 'bg-[#EEF6EE] dark:bg-[#182418] border-[#8CCB89]'
                    : 'bg-[#FAFDFA] dark:bg-[#141B14] border-[#DCE8DC] dark:border-[#2D3B2D]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-[#1F2A1F] dark:text-[#F4FFF4]">{p.label}</div>
                    <div className="text-[10px] font-mono text-[#7A8A7A]">{p.profileKey}</div>
                  </div>
                  {p.isDefault && (
                    <span className="px-2 py-0.5 rounded-lg bg-[#D8EAD7] text-[#1F2A1F] text-[10px] font-bold">
                      Default
                    </span>
                  )}
                </div>

                <p className="text-[11px] text-[#556455] dark:text-[#BCC8BC] leading-snug">{p.description}</p>

                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <label className="block">
                    Bitrate (kbps)
                    <input
                      type="number"
                      min={8}
                      max={256}
                      value={ed.bitrateKbps ?? p.bitrateKbps}
                      onChange={(e) =>
                        setProfileEdits((prev) => ({
                          ...prev,
                          [p.profileKey]: { ...ed, bitrateKbps: Number(e.target.value) },
                        }))
                      }
                      className="mt-0.5 w-full rounded-xl border border-[#DCE8DC] dark:border-[#2D3B2D] bg-white dark:bg-[#1D261D] px-2 py-1"
                    />
                  </label>
                  <label className="block">
                    Sample Rate
                    <select
                      value={ed.sampleRateHz ?? p.sampleRateHz}
                      onChange={(e) =>
                        setProfileEdits((prev) => ({
                          ...prev,
                          [p.profileKey]: { ...ed, sampleRateHz: Number(e.target.value) },
                        }))
                      }
                      className="mt-0.5 w-full rounded-xl border border-[#DCE8DC] dark:border-[#2D3B2D] bg-white dark:bg-[#1D261D] px-2 py-1"
                    >
                      {[8000, 12000, 16000, 24000, 48000].map((sr) => (
                        <option key={sr} value={sr}>{sr / 1000} kHz</option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="flex items-center gap-1.5 pt-1">
                  <button
                    type="button"
                    disabled={busyKey === `prof_${p.profileKey}`}
                    onClick={() => handleSaveProfile(p.profileKey, false)}
                    className="flex-1 py-1.5 rounded-xl bg-white dark:bg-[#1D261D] border border-[#DCE8DC] dark:border-[#2D3B2D] hover:bg-[#D8EAD7] text-[11px] font-semibold inline-flex items-center justify-center gap-1"
                  >
                    <Save size={11} /> Save
                  </button>
                  {!p.isDefault && (
                    <button
                      type="button"
                      disabled={busyKey === `prof_${p.profileKey}`}
                      onClick={() => handleSaveProfile(p.profileKey, true)}
                      className="px-2.5 py-1.5 rounded-xl bg-[#D8EAD7] hover:bg-[#CDE4CB] text-[#1F2A1F] text-[11px] font-semibold"
                    >
                      Set Default
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Audio Compression Assets & Job Queue Table */}
      <div className="rounded-3xl bg-white dark:bg-[#1D261D] border border-[#DCE8DC] dark:border-[#2D3B2D] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-[#1F2A1F] dark:text-[#F4FFF4] flex items-center gap-2">
            <Activity size={15} className="text-[#3BB273]" /> Compressed Audio Assets &amp; Processing Jobs
          </h3>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-1.5 rounded-xl bg-[#FAFDFA] dark:bg-[#141B14] border border-[#DCE8DC] dark:border-[#2D3B2D] text-xs font-semibold"
          >
            <option value="all">All Processing Statuses</option>
            <option value="completed">Completed</option>
            <option value="skipped_already_compressed">Skipped (Already Opus)</option>
            <option value="pending">Pending</option>
            <option value="failed">Failed</option>
            <option value="deleted">Deleted</option>
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#E8F2E8] dark:border-[#2D3B2D] text-[10px] uppercase text-[#7A8A7A]">
                <th className="py-2.5 pr-3">Record / Source</th>
                <th className="py-2.5 px-3">Codec &amp; Profile</th>
                <th className="py-2.5 px-3">Orig → Comp</th>
                <th className="py-2.5 px-3">Savings</th>
                <th className="py-2.5 px-3">Status &amp; QA</th>
                <th className="py-2.5 px-3">Play</th>
                <th className="py-2.5 pl-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF3EE] dark:divide-[#2D3B2D]">
              {jobsData.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-[#7A8A7A]">
                    No audio compression records match this filter yet.
                  </td>
                </tr>
              ) : (
                jobsData.map((item) => (
                  <tr key={item.assetId} className="hover:bg-[#FAFDFA] dark:hover:bg-[#182018]">
                    <td className="py-3 pr-3">
                      <div className="font-bold text-[#1F2A1F] dark:text-[#F4FFF4]">{item.recordCode}</div>
                      <div className="text-[10px] text-[#7A8A7A]">
                        {item.sourceModule} · {item.storageProvider} · {item.durationSec}s
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-semibold">{item.codec.toUpperCase()} · {item.bitrateKbps} kbps</div>
                      <div className="text-[10px] text-[#7A8A7A]">{item.compressionProfile} ({item.sampleRateHz}Hz)</div>
                    </td>
                    <td className="py-3 px-3 font-mono text-[11px]">
                      {formatBytesCompact(item.originalSizeBytes)} → {formatBytesCompact(item.compressedSizeBytes)}
                    </td>
                    <td className="py-3 px-3">
                      <span className="font-bold text-[#3BB273]">
                        {item.savedPercent}% ({item.compressionRatio}x)
                      </span>
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-semibold">{item.processingStatus}</div>
                      {item.qualityReport && (
                        <div className="text-[10px] text-[#7A8A7A]">
                          QA {item.qualityReport.qualityScore}/100 · {item.qualityReport.outputValidationStatus}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      {item.playbackUrl ? (
                        <button
                          type="button"
                          onClick={() => togglePlay(item.assetId, item.playbackUrl, item.transcript || item.sourceModule || 'Khurumjari')}
                          className={`px-2.5 py-1.5 rounded-xl font-semibold inline-flex items-center gap-1 ${
                            playingId === item.assetId
                              ? 'bg-[#E25D5D] text-white'
                              : 'bg-[#D8EAD7] hover:bg-[#CDE4CB] text-[#1F2A1F]'
                          }`}
                        >
                          {playingId === item.assetId ? <Square size={11} /> : <Play size={11} />}
                          {playingId === item.assetId ? 'Stop' : 'Play'}
                        </button>
                      ) : (
                        <span className="text-[10px] text-[#9AA89A]">No file</span>
                      )}
                    </td>
                    <td className="py-3 pl-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setInspectItem(item)}
                          className="px-2.5 py-1 rounded-lg bg-[#EEF6EE] dark:bg-[#141B14] border border-[#DCE8DC] dark:border-[#2D3B2D] text-[11px] font-semibold"
                        >
                          Inspect
                        </button>
                        {item.processingStatus !== 'deleted' && (
                          <button
                            type="button"
                            disabled={busyKey === `reproc_${item.assetId}`}
                            onClick={() => handleReprocessAsset(item.assetId)}
                            className="px-2.5 py-1 rounded-lg bg-[#EEF6EE] dark:bg-[#141B14] border border-[#DCE8DC] dark:border-[#2D3B2D] text-[11px] font-semibold inline-flex items-center gap-1"
                            title="Reprocess from original archive"
                          >
                            <RotateCcw size={11} /> Reprocess
                          </button>
                        )}
                        {item.job && item.job.status === 'failed' && !item.job.deadLetter && (
                          <button
                            type="button"
                            disabled={busyKey === `retry_${item.job.id}`}
                            onClick={() => handleRetryJob(item.job.id)}
                            className="px-2.5 py-1 rounded-lg bg-[#F4B740]/20 text-[#9c6b08] text-[11px] font-semibold"
                          >
                            Retry Job
                          </button>
                        )}
                        {item.processingStatus !== 'deleted' && (
                          <button
                            type="button"
                            disabled={busyKey === `del_${item.assetId}`}
                            onClick={() => setConfirmDeleteAsset({ assetId: item.assetId, label: item.recordCode })}
                            className="p-1.5 rounded-lg text-[#b83737] hover:bg-[#E25D5D]/15"
                            title="Coordinated Delete"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Dependency & License Inventory */}
      <div className="rounded-3xl bg-white dark:bg-[#1D261D] border border-[#DCE8DC] dark:border-[#2D3B2D] p-5 space-y-3">
        <h3 className="text-sm font-bold text-[#1F2A1F] dark:text-[#F4FFF4] flex items-center gap-2">
          <ShieldCheck size={15} className="text-[#3BB273]" /> Open-Source Codec &amp; Dependency License Inventory
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
          {(stats?.dependencyInventory || []).map((dep: any) => (
            <div
              key={dep.name}
              className="rounded-2xl p-3 bg-[#FAFDFA] dark:bg-[#141B14] border border-[#E8F2E8] dark:border-[#2D3B2D] space-y-1"
            >
              <div className="flex items-center justify-between gap-2">
                <strong className="text-[#1F2A1F] dark:text-[#F4FFF4]">{dep.name}</strong>
                <span
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                    dep.blockedForCommercial
                      ? 'bg-[#E25D5D]/15 text-[#b83737]'
                      : 'bg-[#D8EAD7] text-[#1F2A1F]'
                  }`}
                >
                  {dep.blockedForCommercial ? 'Commercial Blocked' : dep.license}
                </span>
              </div>
              <div className="text-[11px] text-[#556455] dark:text-[#BCC8BC]">{dep.notes}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Metadata Inspection Modal */}
      {inspectItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <div className="w-full max-w-lg rounded-3xl bg-white dark:bg-[#1D261D] border border-[#DCE8DC] dark:border-[#2D3B2D] p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-[#1F2A1F] dark:text-[#F4FFF4]">
                Compression Metadata · {inspectItem.recordCode}
              </h4>
              <button type="button" onClick={() => setInspectItem(null)} className="text-[#7A8A7A] font-bold">✕</button>
            </div>
            <div className="grid grid-cols-2 gap-2 text-[#556455] dark:text-[#BCC8BC]">
              <div>Source: <strong>{inspectItem.sourceModule}</strong></div>
              <div>Provider: <strong>{inspectItem.storageProvider}</strong></div>
              <div>Original Format: <strong>{inspectItem.originalFormat}</strong></div>
              <div>Compressed Format: <strong>{inspectItem.compressedFormat}</strong></div>
              <div>Original Bytes: <strong>{inspectItem.originalSizeBytes}</strong></div>
              <div>Compressed Bytes: <strong>{inspectItem.compressedSizeBytes}</strong></div>
              <div>Codec Version: <strong>{inspectItem.codecVersion}</strong></div>
              <div>Ratio / Saved: <strong>{inspectItem.compressionRatio}x / {inspectItem.savedPercent}%</strong></div>
            </div>
            {inspectItem.qualityReport && (
              <div className="p-3 rounded-2xl bg-[#FAFDFA] dark:bg-[#141B14] border border-[#E8F2E8] dark:border-[#2D3B2D] space-y-1">
                <div className="font-bold text-[#1F2A1F] dark:text-[#F4FFF4]">Quality &amp; Output Validation</div>
                <div>Score: {inspectItem.qualityReport.qualityScore}/100 · Silence: {Math.round((inspectItem.qualityReport.silenceRatio || 0) * 100)}% · Noise: {inspectItem.qualityReport.noiseFloorDb} dB</div>
                <div>Validation: <strong>{inspectItem.qualityReport.outputValidationStatus}</strong></div>
              </div>
            )}
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setInspectItem(null)}
                className="px-4 py-2 rounded-xl bg-[#D8EAD7] text-[#1F2A1F] font-semibold"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Custom Coordinated Delete Confirmation Modal */}
      {confirmDeleteAsset && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-[#1D261D] border border-[#DCE8DC] dark:border-[#2D3B2D] p-6 space-y-4 text-xs">
            <div className="flex items-center gap-2 text-sm font-bold text-[#b83737]">
              <AlertTriangle size={18} /> Confirm Coordinated Audio Deletion
            </div>
            <p className="text-[#556455] dark:text-[#BCC8BC]">
              This will permanently remove original and compressed Opus objects for <strong>{confirmDeleteAsset.label}</strong> from private storage and mark the Cloud SQL record as deleted.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteAsset(null)}
                className="px-4 py-2 rounded-xl border border-[#DCE8DC] font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleExecuteDelete}
                className="px-4 py-2 rounded-xl bg-[#E25D5D] text-white font-semibold"
              >
                Delete Permanently
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
