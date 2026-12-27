/**
 * Storage Management & GPU-Free CPU Pipeline Dashboard
 * Displays real Original vs FLAC (16kHz mono) vs Opus (32k) byte breakdown,
 * compression savings, contributor & dataset storage, monthly upload volume,
 * duplicate storage, temp chunk storage, retention policy guardrails, and S3/Worker setup guide.
 */

import React, { useEffect, useState, useCallback } from 'react';
import {
  HardDrive,
  Trash2,
  ShieldCheck,
  RefreshCw,
  Server,
  AlertCircle,
  Lock,
  Cloud,
  Download,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase';

interface StorageDashboardTabProps {
  isAdmin: boolean;
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

function fmtBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export const StorageDashboardTab: React.FC<StorageDashboardTabProps> = ({ isAdmin, onToast }) => {
  const [data, setData] = useState<any>(null);
  const [readiness, setReadiness] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [cleaning, setCleaning] = useState(false);
  const [savingPolicy, setSavingPolicy] = useState(false);

  const [tempTtlHours, setTempTtlHours] = useState(24);
  const [rawRetentionDays, setRawRetentionDays] = useState(365);
  const [maxUploadMb, setMaxUploadMb] = useState(100);
  const [protectApproved, setProtectApproved] = useState(true);
  const [protectDataset, setProtectDataset] = useState(true);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const [res, rRes] = await Promise.all([
        fetch('/api/storage/dashboard'),
        fetch('/api/studio/deploy-readiness'),
      ]);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load storage dashboard.');
      setData(json);
      if (rRes.ok) {
        setReadiness(await rRes.json());
      }
      if (json.retentionPolicy) {
        setTempTtlHours(json.retentionPolicy.tempUploadTtlHours ?? 24);
        setRawRetentionDays(json.retentionPolicy.rawArchiveRetentionDays ?? 365);
        setMaxUploadMb(json.retentionPolicy.maxUploadSizeMb ?? 100);
        setProtectApproved(Boolean(json.retentionPolicy.protectApprovedAssets));
        setProtectDataset(Boolean(json.retentionPolicy.protectConsentedDatasetAssets));
      }
    } catch (e: any) {
      onToast(e?.message || 'Unable to load storage metrics.', 'error');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const handleCleanupTemp = async () => {
    setCleaning(true);
    try {
      const res = await authFetch('/api/storage/cleanup-temp', { method: 'POST' });
      const json = await res.json();
      if (!res.ok) {
        onToast(json.error || 'Cleanup requires Administrator sign-in.', 'error');
        return;
      }
      onToast(
        `Cleaned ${json.expiredSessionsCleaned} expired temp session(s) (${fmtBytes(json.bytesReclaimed)} reclaimed).`,
        'success'
      );
      loadDashboard();
    } catch {
      onToast('Temp cleanup failed.', 'error');
    } finally {
      setCleaning(false);
    }
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPolicy(true);
    try {
      const res = await authFetch('/api/storage/retention-policy', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tempUploadTtlHours: tempTtlHours,
          rawArchiveRetentionDays: rawRetentionDays,
          maxUploadSizeMb: maxUploadMb,
          protectApprovedAssets: protectApproved,
          protectConsentedDatasetAssets: protectDataset,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        onToast(json.error || 'Retention update requires Administrator role.', 'error');
        return;
      }
      onToast('Storage retention & upload limits updated.', 'success');
      loadDashboard();
    } catch {
      onToast('Failed to save retention policy.', 'error');
    } finally {
      setSavingPolicy(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map(i => (
          <div key={i} className="h-24 rounded-3xl bg-white/70 dark:bg-[#142238] animate-pulse" />
        ))}
      </div>
    );
  }

  const s = data?.summary || {};
  const infra = data?.infrastructure || {};

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-[#142333] dark:text-[#F0F8FF]">
            Storage & CPU Audio Pipeline
          </h2>
          <p className="text-xs text-[#4D657C] dark:text-[#8FB0CE]">
            Private object storage metrics, lossless FLAC vs Opus compression savings, and GPU-free CPU processing readiness.
          </p>
        </div>
        <button
          onClick={loadDashboard}
          className="px-3.5 py-2 rounded-full bg-white/90 dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#213652] text-xs font-semibold flex items-center gap-1.5 self-start sm:self-auto"
        >
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          Refresh metrics
        </button>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-3xl bg-white/90 dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#213652] p-5 shadow-xs">
          <div className="text-xs text-[#5E7B96] dark:text-[#8FB0CE]">Total Private Storage</div>
          <div className="text-2xl font-bold font-mono tabular-nums mt-1 text-[#142333] dark:text-white">
            {fmtBytes(s.totalStoredBytes || 0)}
          </div>
          <div className="text-[11px] text-[#5E7B96] dark:text-[#8FB0CE] mt-1">
            {s.storedVariantCount || 0} stored variant objects
          </div>
        </div>

        <div className="rounded-3xl bg-white/90 dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#213652] p-5 shadow-xs">
          <div className="text-xs text-[#5E7B96] dark:text-[#8FB0CE]">Original Archive Size</div>
          <div className="text-2xl font-bold font-mono tabular-nums mt-1 text-[#1A73C7] dark:text-[#7ED0FF]">
            {fmtBytes(s.originalBytes || 0)}
          </div>
          <div className="text-[11px] text-[#5E7B96] dark:text-[#8FB0CE] mt-1">
            Preserved per consent & retention policy
          </div>
        </div>

        <div className="rounded-3xl bg-white/90 dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#213652] p-5 shadow-xs">
          <div className="text-xs text-[#5E7B96] dark:text-[#8FB0CE]">FLAC (16kHz) / Opus (32k)</div>
          <div className="text-lg font-bold font-mono tabular-nums mt-1 text-emerald-600 dark:text-emerald-400">
            {fmtBytes(s.flacBytes || 0)} / {fmtBytes(s.opusBytes || 0)}
          </div>
          <div className="text-[11px] text-emerald-700 dark:text-emerald-300 mt-1">
            {s.compressionSavingsPercent || 0}% Opus playback reduction vs original
          </div>
        </div>

        <div className="rounded-3xl bg-white/90 dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#213652] p-5 shadow-xs">
          <div className="text-xs text-[#5E7B96] dark:text-[#8FB0CE]">Duplicates & Temp Chunks</div>
          <div className="text-lg font-bold font-mono tabular-nums mt-1 text-[#142333] dark:text-white">
            {fmtBytes(s.duplicateBytes || 0)} / {fmtBytes(s.tempBytes || 0)}
          </div>
          <div className="text-[11px] text-[#5E7B96] dark:text-[#8FB0CE] mt-1">
            {s.duplicateCount || 0} duplicate(s) · {s.tempFilesCount || 0} temp file(s)
          </div>
        </div>
      </div>

      {/* Infrastructure & GPU-Free Readiness */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
        <div className="rounded-3xl bg-white/90 dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#213652] p-5 space-y-1.5">
          <div className="flex items-center gap-2 font-bold text-[#142333] dark:text-white">
            <Lock size={15} className="text-[#32A0F2]" /> Private Object Storage
          </div>
          <div className="font-semibold text-emerald-700 dark:text-emerald-400">
            {infra.storageProvider}
          </div>
          <p className="text-[11px] text-[#5E7B96] dark:text-[#8FB0CE]">
            Only short-lived 120s signed URLs are issued after server RBAC & speaker consent verification.
          </p>
        </div>

        <div className="rounded-3xl bg-white/90 dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#213652] p-5 space-y-1.5">
          <div className="flex items-center gap-2 font-bold text-[#142333] dark:text-white">
            <Server size={15} className="text-[#32A0F2]" /> CPU FFmpeg & Malware Scan
          </div>
          <div className="font-semibold text-emerald-700 dark:text-emerald-400">
            Active on CPU (Zero GPU needed)
          </div>
          <p className="text-[11px] text-[#5E7B96] dark:text-[#8FB0CE]">
            Scanner: {infra.clamavConfigured ? 'ClamAV Daemon + Heuristic' : 'Magic-Byte + Heuristic Signature Guard'}. Never re-transcodes compressed audio.
          </p>
        </div>

        <div className="rounded-3xl bg-white/90 dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#213652] p-5 space-y-1.5">
          <div className="flex items-center gap-2 font-bold text-[#142333] dark:text-white">
            <HardDrive size={15} className="text-[#32A0F2]" /> Optional Cloud GPU Worker
          </div>
          <div className={`font-semibold ${infra.gpuTrainingWorkerConfigured ? 'text-emerald-600' : 'text-amber-600 dark:text-amber-400'}`}>
            {infra.gpuTrainingWorkerConfigured ? 'Connected' : 'Setup required (CPU mode active)'}
          </div>
          <p className="text-[11px] text-[#5E7B96] dark:text-[#8FB0CE]">
            Redis: {infra.redisConfigured ? 'Connected' : 'In-process queue'} · FastAPI GPU Worker: {infra.gpuTrainingWorkerConfigured ? 'Ready' : 'Attach TRAINING_WORKER_URL anytime'}.
          </p>
        </div>
      </div>

      {/* Cloud Run + GCS Production Readiness */}
      {readiness && (
        <div className="rounded-3xl bg-white/95 dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#213652] p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-bold text-[#142333] dark:text-white flex items-center gap-2">
                <Cloud size={15} className="text-emerald-600" />
                Cloud Run + GCS Production Readiness ({readiness.readyScorePercent ?? 0}% core ready ·{' '}
                {(readiness.checks || []).filter((c: any) => c.configured).length}/{(readiness.checks || []).length} checks)
              </div>
              <p className="text-[11px] text-[#5E7B96] dark:text-[#8FB0CE] mt-0.5">
                {readiness.cpuModeActive ? 'CPU-first mode active (no GPU required). ' : 'External GPU worker attached. '}
                Review required environment variables before deploying stateless Cloud Run containers.
              </p>
            </div>
            <a
              href="/api/studio/deploy-script"
              download="deploy-cloudrun-gcs.sh"
              className="px-3.5 py-2 rounded-full bg-[#D8EAD7] hover:bg-[#CDE4CB] text-[#1F2A1F] font-semibold inline-flex items-center gap-1.5"
            >
              <Download size={13} /> Download deploy-cloudrun-gcs.sh
            </a>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {(readiness.checks || []).map((chk: any) => (
              <div
                key={chk.id}
                className="rounded-2xl border border-[#E6F0E6] dark:border-[#213652] bg-[#FAFDFA] dark:bg-[#0D192B] p-3 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#142333] dark:text-white">{chk.label}</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      chk.configured
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : chk.requiredForProduction
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {chk.configured ? 'Configured' : chk.requiredForProduction ? 'Action needed' : 'Optional'}
                  </span>
                </div>
                <p className="text-[11px] text-[#5E7B96] dark:text-[#8FB0CE]">{chk.detail}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Storage by Dataset & Monthly Volume */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-3xl bg-white/90 dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#213652] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E4F2FC] dark:border-[#213652] text-xs font-bold text-[#142333] dark:text-white">
            Storage by Dataset Version
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-[#E4F2FC] dark:border-[#213652] text-[#5E7B96]">
                  <th className="py-2.5 px-4 font-semibold">Dataset</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Items</th>
                  <th className="py-2.5 px-4 font-semibold text-right">FLAC / Opus</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFF7FD] dark:divide-[#1E314A]">
                {(data?.storageByDataset || []).map((ds: any) => (
                  <tr key={ds.datasetId}>
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-[#142333] dark:text-white">{ds.name}</div>
                      <div className="text-[11px] font-mono text-[#5E7B96]">{ds.version}</div>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{ds.itemCount}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#5E7B96]">
                      {fmtBytes(ds.flacBytes)} / {fmtBytes(ds.opusBytes)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                      {fmtBytes(ds.totalBytes)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-3xl bg-white/90 dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#213652] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E4F2FC] dark:border-[#213652] text-xs font-bold text-[#142333] dark:text-white">
            Monthly Upload Volume & Contributors
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-[#E4F2FC] dark:border-[#213652] text-[#5E7B96]">
                  <th className="py-2.5 px-4 font-semibold">Month</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Clips</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Duration</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Volume</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFF7FD] dark:divide-[#1E314A]">
                {(data?.monthlyVolume || []).map((m: any) => (
                  <tr key={m.month}>
                    <td className="py-2.5 px-4 font-mono font-semibold text-[#142333] dark:text-white">{m.month}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{m.recordings}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{Number(m.durationSeconds).toFixed(1)}s</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{fmtBytes(m.bytes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Storage by Contributor (Pseudonymous IDs) */}
      <div className="rounded-3xl bg-white/90 dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#213652] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E4F2FC] dark:border-[#213652] text-xs font-bold text-[#142333] dark:text-white">
          Storage by Contributor (Pseudonymous Speaker IDs)
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="border-b border-[#E4F2FC] dark:border-[#213652] text-[#5E7B96]">
                <th className="py-2.5 px-4 font-semibold">Speaker ID</th>
                <th className="py-2.5 px-4 font-semibold text-right">Recordings</th>
                <th className="py-2.5 px-4 font-semibold text-right">Original</th>
                <th className="py-2.5 px-4 font-semibold text-right">FLAC (16k)</th>
                <th className="py-2.5 px-4 font-semibold text-right">Opus (32k)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFF7FD] dark:divide-[#1E314A]">
              {(data?.storageByContributor || []).slice(0, 10).map((c: any) => (
                <tr key={c.speakerCode}>
                  <td className="py-2.5 px-4 font-mono font-semibold">{c.speakerCode}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">{c.recordings}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">{fmtBytes(c.originalBytes)}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">{fmtBytes(c.flacBytes)}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">{fmtBytes(c.opusBytes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Retention Policy & Safe Cleanup (Admin Controls Only) */}
      {isAdmin && (
        <form
          onSubmit={handleSavePolicy}
          className="rounded-3xl bg-white/90 dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#213652] p-5 space-y-4 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-bold text-[#142333] dark:text-white flex items-center gap-1.5">
                <ShieldCheck size={15} className="text-[#32A0F2]" /> Retention Guardrails & Safe Cleanup
              </div>
              <p className="text-[11px] text-[#5E7B96] dark:text-[#8FB0CE] mt-0.5">
                Protected assets: {data?.retentionPreview?.protectedCount || 0} approved/dataset-linked files will never be auto-deleted.
              </p>
            </div>
            <button
              type="button"
              onClick={handleCleanupTemp}
              disabled={cleaning}
              className="px-3.5 py-2 rounded-full border border-[#CBE6F8] dark:border-[#243E5F] hover:bg-[#EAF6FF] dark:hover:bg-[#1C304A] font-semibold flex items-center gap-1.5"
            >
              <Trash2 size={13} />
              <span>{cleaning ? 'Cleaning...' : 'Clean expired temp chunks'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="space-y-1">
              <span className="font-semibold">Temp upload TTL (hours)</span>
              <input
                type="number"
                min={1}
                max={168}
                value={tempTtlHours}
                onChange={e => setTempTtlHours(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold">Rejected archive retention (days)</span>
              <input
                type="number"
                min={30}
                max={3650}
                value={rawRetentionDays}
                onChange={e => setRawRetentionDays(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold">Max audio upload size (MB)</span>
              <input
                type="number"
                min={5}
                max={1024}
                value={maxUploadMb}
                onChange={e => setMaxUploadMb(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] font-mono"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
            <div className="flex flex-wrap gap-4">
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={protectApproved} onChange={e => setProtectApproved(e.target.checked)} className="accent-[#32A0F2]" />
                <span>Protect approved assets</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={protectDataset} onChange={e => setProtectDataset(e.target.checked)} className="accent-[#32A0F2]" />
                <span>Protect dataset-linked assets</span>
              </label>
            </div>
            <button
              type="submit"
              disabled={savingPolicy}
              className="px-4 py-2 rounded-full bg-gradient-to-r from-[#5EC8FF] to-[#32A0F2] text-white font-semibold shadow-xs"
            >
              {savingPolicy ? 'Saving...' : 'Save retention policy'}
            </button>
          </div>
        </form>
      )}

      {/* Setup Guide for S3 / Redis / FastAPI Worker */}
      <div className="rounded-3xl bg-[#F0F9FF]/90 dark:bg-[#122238] border border-[#CBE6F8] dark:border-[#243E5F] p-5 text-xs space-y-2">
        <div className="font-bold text-[#142333] dark:text-white flex items-center gap-2">
          <AlertCircle size={15} className="text-[#32A0F2]" /> Optional External Storage & GPU Worker Configuration
        </div>
        <p className="text-[#4D657C] dark:text-[#9CB7D1]">
          All upload, FFmpeg compression, metadata, QA, and dataset export tools run on CPU right now. To connect external private S3 storage or an on-demand Python FastAPI GPU worker (`workers/fastapi_worker/main.py`), set these server environment variables (see `docs/DEPLOYMENT_CONFIG.md`):
        </p>
        <div className="font-mono text-[11px] bg-white/85 dark:bg-[#0D192B] border border-[#D9ECF8] dark:border-[#213652] rounded-2xl p-3 text-[#1A73C7] dark:text-[#7ED0FF] overflow-x-auto">
          S3_ENDPOINT · S3_REGION · S3_BUCKET · S3_ACCESS_KEY · S3_SECRET_KEY · STORAGE_SIGNING_SECRET · CLAMAV_HOST · REDIS_URL · STT_WORKER_URL · TTS_WORKER_URL · TRAINING_WORKER_URL
        </div>
      </div>
    </div>
  );
};
