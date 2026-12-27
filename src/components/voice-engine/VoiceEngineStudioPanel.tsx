/**
 * SAYOL AI – Centralized Voice Data Engine Admin Studio Panel
 * Connects into Voice Dataset Studio and Unified Admin Panel:
 * - Totals across all 5 sources (Dictionary, Voice Assistant, Coach, Vocabulary, Community)
 * - Legacy consent audit visibility (aiTraining = false)
 * - Audio review queue with signed playback, transcript correction, approve/reject/exclude
 * - Speaker-disjoint STT/TTS dataset builder + JSONL / CSV / Colab bundle exports
 * - Honest CPU-only / unconfigured GPU/STT/TTS/S3 notices
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  Database,
  CheckCircle2,
  XCircle,
  Ban,
  Download,
  RefreshCw,
  ShieldAlert,
  Cpu,
  Layers,
  LogIn,
  Play,
  Search,
  Square,
} from 'lucide-react';
import { p5Fetch } from '../phase5/phase5Api';
import { signInWithGoogle } from '../../lib/firebase';
import { useAdminAudioPlayer } from '../../utils/adminAudioPlayer';

export const VoiceEngineStudioPanel: React.FC<{
  onNotify?: (msg: string, isError?: boolean) => void;
}> = ({ onNotify }) => {
  const [overview, setOverview] = useState<any | null>(null);
  const [records, setRecords] = useState<any[]>([]);
  const [authError, setAuthError] = useState('');
  const [loading, setLoading] = useState(true);
  const [sourceFilter, setSourceFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [transcriptEdits, setTranscriptEdits] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const { playingId, togglePlay } = useAdminAudioPlayer();

  const loadAll = useCallback(async () => {
    setLoading(true);
    setAuthError('');
    try {
      const [ovRes, recRes] = await Promise.all([
        p5Fetch('/api/voice-engine/admin/overview'),
        p5Fetch(
          `/api/voice-engine/admin/records?source=${encodeURIComponent(sourceFilter)}&status=${encodeURIComponent(statusFilter)}&q=${encodeURIComponent(search)}`
        ),
      ]);
      const ovJson = await ovRes.json();
      if (!ovRes.ok) {
        setAuthError(ovJson.error || 'Reviewer or Administrator sign-in required.');
        setLoading(false);
        return;
      }
      const recJson = await recRes.json();
      setOverview(ovJson);
      setRecords(recJson.records || []);
    } catch {
      setAuthError('Unable to reach Voice Data Engine backend.');
    } finally {
      setLoading(false);
    }
  }, [sourceFilter, statusFilter, search]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleReview = async (record: any, decision: 'approve' | 'reject' | 'exclude_from_training') => {
    setBusyId(record.id);
    try {
      const res = await p5Fetch(`/api/voice-engine/admin/records/${record.id}/review`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          pronunciationVerified: decision === 'approve',
          correctedTranscript: transcriptEdits[record.id] ?? record.transcript,
          notes: `Reviewed in Voice Engine Studio (${decision}).`,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Review failed.');
      onNotify?.(`${record.recordCode} updated -> ${json.status}`);
      await loadAll();
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Review failed.', true);
    } finally {
      setBusyId(null);
    }
  };

  const handleBuildDataset = async (taskType: 'STT' | 'TTS') => {
    setBusyId(`build_${taskType}`);
    try {
      const res = await p5Fetch('/api/voice-engine/admin/datasets/build', {
        method: 'POST',
        body: JSON.stringify({
          taskType,
          name: `SAYOL ${taskType} Speaker-Disjoint Snapshot`,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `No eligible ${taskType} recordings yet.`);
      onNotify?.(`Built dataset ${json.datasetVersion.versionCode} (${json.datasetVersion.totalItems} items).`);
      await loadAll();
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Dataset build failed.', true);
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateJob = async (datasetVersionId: string, taskType: 'stt' | 'tts', targetPlatform: string) => {
    try {
      const res = await p5Fetch('/api/voice-engine/admin/training-jobs', {
        method: 'POST',
        body: JSON.stringify({ datasetVersionId, taskType, targetPlatform }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not create job manifest.');
      onNotify?.(`${json.trainingJob.jobCode}: ${json.trainingJob.honestNotice}`);
      await loadAll();
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Job creation failed.', true);
    }
  };

  const handleExport = async (
    versionId: string,
    format: 'jsonl' | 'csv' | 'colab' | 'huggingface' | 'coqui' | 'python_scripts',
    target: 'stt' | 'tts'
  ) => {
    try {
      const res = await p5Fetch(`/api/voice-engine/admin/datasets/${versionId}/export?format=${format}&target=${target}`);
      if (!res.ok) throw new Error('Export failed.');
      const text = await res.text();
      const ext = ['colab', 'huggingface', 'coqui', 'python_scripts'].includes(format) ? 'json' : format;
      const blob = new Blob([text], { type: 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `sayol-${target}-${format}.${ext}`;
      a.click();
      URL.revokeObjectURL(url);
      onNotify?.(`Downloaded ${target.toUpperCase()} ${format.replace(/_/g, ' ')} export.`);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Export failed.', true);
    }
  };

  if (authError) {
    return (
      <div className="rounded-3xl bg-white dark:bg-[#1D261D] border border-[#DCE8DC] dark:border-[#2D3B2D] p-8 text-center space-y-3">
        <ShieldAlert size={28} className="mx-auto text-[#F4B740]" />
        <h3 className="text-base font-bold text-[#1F2A1F] dark:text-[#F4FFF4]">
          Voice Data Engine Requires Reviewer / Admin Sign-In
        </h3>
        <p className="text-xs text-[#556455] dark:text-[#BCC8BC] max-w-md mx-auto">{authError}</p>
        <button
          type="button"
          onClick={async () => {
            try {
              await signInWithGoogle();
              await loadAll();
            } catch {
              onNotify?.('Sign-in cancelled or unavailable.', true);
            }
          }}
          className="px-4 py-2.5 rounded-2xl bg-[#D8EAD7] hover:bg-[#CDE4CB] text-[#1F2A1F] text-xs font-semibold inline-flex items-center gap-1.5"
        >
          <LogIn size={14} /> Sign in with Google
        </button>
      </div>
    );
  }

  const t = overview?.totals || {};
  const infra = overview?.infrastructure || {};

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#1F2A1F] dark:text-[#F4FFF4] flex items-center gap-2">
            <Database size={18} className="text-[#3BB273]" />
            Centralized Manipuri Voice Data Engine
          </h2>
          <p className="text-xs text-[#556455] dark:text-[#BCC8BC]">
            One PostgreSQL pipeline uniting Dictionary, Voice Assistant, Pronunciation Coach, My Vocabulary, and Community Contributions.
          </p>
        </div>
        <button
          type="button"
          onClick={loadAll}
          className="px-3.5 py-2 rounded-2xl bg-[#EEF6EE] dark:bg-[#1D261D] border border-[#DCE8DC] dark:border-[#2D3B2D] text-xs font-semibold text-[#1F2A1F] dark:text-[#F4FFF4] inline-flex items-center gap-1.5"
        >
          <RefreshCw size={13} /> Refresh
        </button>
      </div>

      {/* Honest Infrastructure / No-GPU Notice */}
      <div className="rounded-2xl bg-[#EEF6EE] dark:bg-[#1D261D] border border-[#DCE8DC] dark:border-[#2D3B2D] p-3.5 text-xs text-[#1F2A1F] dark:text-[#F4FFF4] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Cpu size={15} className="text-[#3BB273] shrink-0" />
          <span>
            Storage: <strong>{infra.s3Configured ? 'Private S3 Bucket' : 'Confined Local Private Vault (.sayol_private_storage)'}</strong>
            {' · '}GPU Worker: <strong>{infra.trainingWorker?.configured ? 'Configured' : 'Not connected (CPU prep + Colab/Kaggle export ready)'}</strong>
          </span>
        </div>
        <span className="text-[11px] text-[#556455] dark:text-[#BCC8BC]">
          Legacy audited: {t.legacyAudited ?? 0} (aiTraining = false)
        </span>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
        {[
          ['Total Records', t.totalRecordings ?? 0],
          ['Pending Review', t.pendingReview ?? 0],
          ['Approved', t.approved ?? 0],
          ['STT Eligible', t.sttEligible ?? 0],
          ['TTS Eligible', t.ttsEligible ?? 0],
          ['Unique Speakers', t.uniqueSpeakers ?? 0],
          ['Private Only', t.privateOnly ?? 0],
          ['Excluded', t.excludedFromTraining ?? 0],
          ['Duplicates', t.duplicates ?? 0],
          ['Sensitive Blocked', t.sensitiveBlocked ?? 0],
          ['Total Duration', `${(t.totalDurationSec ?? 0).toFixed(1)}s`],
          ['Storage Used', `${((t.totalStorageBytes ?? 0) / 1024).toFixed(1)} KB`],
        ].map(([label, val]) => (
          <div
            key={String(label)}
            className="rounded-2xl bg-white dark:bg-[#1D261D] border border-[#DCE8DC] dark:border-[#2D3B2D] p-3.5"
          >
            <div className="text-[10px] font-medium text-[#7A8A7A]">{label}</div>
            <div className="text-lg font-bold text-[#1F2A1F] dark:text-[#F4FFF4] mt-0.5 tabular-nums">{val}</div>
          </div>
        ))}
      </div>

      {/* Source & Dialect Distribution */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-white dark:bg-[#1D261D] border border-[#DCE8DC] dark:border-[#2D3B2D] p-4 space-y-2 text-xs">
          <h3 className="font-bold text-[#1F2A1F] dark:text-[#F4FFF4]">By Source Module</h3>
          {Object.entries(overview?.sourceCounts || {}).length === 0 ? (
            <div className="text-[#7A8A7A]">No recordings yet.</div>
          ) : (
            Object.entries(overview?.sourceCounts || {}).map(([k, v]) => (
              <div key={k} className="flex justify-between py-1 border-b border-[#EEF3EE] dark:border-[#2D3B2D] last:border-0">
                <span className="text-[#556455] dark:text-[#BCC8BC]">{k}</span>
                <strong className="text-[#1F2A1F] dark:text-[#F4FFF4]">{String(v)}</strong>
              </div>
            ))
          )}
        </div>
        <div className="rounded-2xl bg-white dark:bg-[#1D261D] border border-[#DCE8DC] dark:border-[#2D3B2D] p-4 space-y-2 text-xs">
          <h3 className="font-bold text-[#1F2A1F] dark:text-[#F4FFF4]">By Manipuri Dialect</h3>
          {Object.entries(overview?.dialectCounts || {}).length === 0 ? (
            <div className="text-[#7A8A7A]">No recordings yet.</div>
          ) : (
            Object.entries(overview?.dialectCounts || {}).map(([k, v]) => (
              <div key={k} className="flex justify-between py-1 border-b border-[#EEF3EE] dark:border-[#2D3B2D] last:border-0">
                <span className="text-[#556455] dark:text-[#BCC8BC]">{k}</span>
                <strong className="text-[#1F2A1F] dark:text-[#F4FFF4]">{String(v)}</strong>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Filters & Review Queue */}
      <div className="rounded-3xl bg-white dark:bg-[#1D261D] border border-[#DCE8DC] dark:border-[#2D3B2D] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-[#1F2A1F] dark:text-[#F4FFF4]">Unified Review &amp; Eligibility Queue</h3>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="flex items-center gap-1.5 rounded-xl border border-[#DCE8DC] dark:border-[#2D3B2D] bg-[#FAFDFA] dark:bg-[#141B14] px-2.5 py-1.5">
              <Search size={13} className="text-[#7A8A7A]" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search code / text..."
                className="bg-transparent text-xs focus:outline-hidden w-36"
              />
            </div>
            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="rounded-xl border border-[#DCE8DC] dark:border-[#2D3B2D] bg-[#FAFDFA] dark:bg-[#141B14] px-2.5 py-1.5"
            >
              <option value="ALL">All Sources</option>
              <option value="DICTIONARY_VOICE">Dictionary &amp; Voice</option>
              <option value="VOICE_ASSISTANT">Voice Assistant</option>
              <option value="PRONUNCIATION_COACH">Pronunciation Coach</option>
              <option value="MY_VOCABULARY">My Vocabulary</option>
              <option value="COMMUNITY_CONTRIBUTION">Community Contributions</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-xl border border-[#DCE8DC] dark:border-[#2D3B2D] bg-[#FAFDFA] dark:bg-[#141B14] px-2.5 py-1.5"
            >
              <option value="all">All Statuses</option>
              <option value="pending_review">Pending Review</option>
              <option value="approved">Approved</option>
              <option value="private_only">Private Only</option>
              <option value="excluded_from_training">Excluded</option>
              <option value="rejected">Rejected</option>
              <option value="deleted">Deleted</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div className="text-xs text-[#7A8A7A] py-4">Loading queue...</div>
        ) : records.length === 0 ? (
          <div className="text-xs text-[#7A8A7A] py-6 text-center">No voice records match the current filter.</div>
        ) : (
          <div className="space-y-3">
            {records.map((rec) => (
              <div
                key={rec.id}
                className="rounded-2xl bg-[#FAFDFA] dark:bg-[#141B14] border border-[#DCE8DC] dark:border-[#2D3B2D] p-4 space-y-2.5 text-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-[#1F2A1F] dark:text-[#F4FFF4]">
                      {rec.recordCode} · <span className="text-[#3BB273]">{rec.sourceModule}</span>
                      {rec.dictionaryEntryCode ? ` · ${rec.dictionaryEntryCode}` : ''}
                    </div>
                    <div className="text-[11px] text-[#556455] dark:text-[#BCC8BC]">
                      Speaker {rec.speakerAnonymousId} · {rec.dialect} · {rec.detectedLanguage}/{rec.detectedScript} ({rec.contentLevel}) · QA {rec.qualityScore}/100 · {rec.durationSec.toFixed(1)}s · {rec.duplicateStatus}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-[10px] font-semibold">
                    <span className="px-2 py-0.5 rounded-lg bg-[#EEF6EE] dark:bg-[#1D261D] text-[#1F2A1F] dark:text-[#F4FFF4]">
                      {rec.status}
                    </span>
                    {rec.eligibility?.sttEligible && (
                      <span className="px-2 py-0.5 rounded-lg bg-[#3BB273]/15 text-[#227e4c]">STT OK</span>
                    )}
                    {rec.eligibility?.ttsEligible && (
                      <span className="px-2 py-0.5 rounded-lg bg-[#4F8EF7]/15 text-[#2558b5]">TTS OK</span>
                    )}
                    {rec.sensitiveContentFlag && (
                      <span className="px-2 py-0.5 rounded-lg bg-[#E25D5D]/15 text-[#b83737]">Sensitive</span>
                    )}
                  </div>
                </div>

                {rec.hasAudio && rec.playbackUrl && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => togglePlay(rec.id, rec.playbackUrl, rec.transcript || rec.recordCode)}
                      className={`px-3 py-1.5 rounded-xl font-bold text-xs inline-flex items-center gap-1.5 transition-colors shrink-0 ${
                        playingId === rec.id
                          ? 'bg-[#3BB273] text-white'
                          : 'bg-[#D8EAD7] hover:bg-[#CDE4CB] text-[#1F2A1F]'
                      }`}
                    >
                      {playingId === rec.id ? <Square size={12} fill="currentColor" /> : <Play size={12} fill="currentColor" />}
                      <span>{playingId === rec.id ? 'Stop Audio' : 'Play Audio'}</span>
                    </button>
                    <audio controls src={rec.playbackUrl} className="w-full max-w-md h-8" />
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2 items-center">
                  <input
                    value={transcriptEdits[rec.id] ?? rec.transcript}
                    onChange={(e) => setTranscriptEdits((prev) => ({ ...prev, [rec.id]: e.target.value }))}
                    placeholder="Correct transcript before approving..."
                    className="rounded-xl border border-[#DCE8DC] dark:border-[#2D3B2D] bg-white dark:bg-[#1D261D] px-3 py-1.5 text-xs"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      disabled={busyId === rec.id || rec.status === 'deleted'}
                      onClick={() => handleReview(rec, 'approve')}
                      className="px-3 py-1.5 rounded-xl bg-[#D8EAD7] hover:bg-[#CDE4CB] text-[#1F2A1F] font-semibold inline-flex items-center gap-1"
                    >
                      <CheckCircle2 size={12} /> Approve
                    </button>
                    <button
                      type="button"
                      disabled={busyId === rec.id || rec.status === 'deleted'}
                      onClick={() => handleReview(rec, 'exclude_from_training')}
                      className="px-3 py-1.5 rounded-xl bg-[#F4B740]/20 text-[#8a600e] dark:text-[#f8cf76] font-semibold inline-flex items-center gap-1"
                    >
                      <Ban size={12} /> Exclude Training
                    </button>
                    <button
                      type="button"
                      disabled={busyId === rec.id || rec.status === 'deleted'}
                      onClick={() => handleReview(rec, 'reject')}
                      className="px-3 py-1.5 rounded-xl bg-[#E25D5D]/15 text-[#b83737] dark:text-[#f28b8b] font-semibold inline-flex items-center gap-1"
                    >
                      <XCircle size={12} /> Reject
                    </button>
                  </div>
                </div>

                {rec.consent && (
                  <div className="text-[10px] text-[#7A8A7A]">
                    Consents → Learning: {rec.consent.personalLearning ? 'Yes' : 'No'} · Public Dict: {rec.consent.publicSharing ? 'Yes' : 'No'} · AI Training: {rec.consent.aiTraining ? 'Yes' : 'No'} · Export: {rec.consent.datasetExport ? 'Yes' : 'No'} ({rec.consent.consentSource})
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Speaker-Disjoint Dataset Builder & Export */}
      <div className="rounded-3xl bg-white dark:bg-[#1D261D] border border-[#DCE8DC] dark:border-[#2D3B2D] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#1F2A1F] dark:text-[#F4FFF4] flex items-center gap-1.5">
              <Layers size={15} className="text-[#3BB273]" />
              Speaker-Disjoint Dataset Builder &amp; Export
            </h3>
            <p className="text-[11px] text-[#556455] dark:text-[#BCC8BC]">
              Builds train/val/test splits with zero speaker overlap strictly from approved, consented recordings.
            </p>
          </div>
          <div className="flex gap-2 text-xs">
            <button
              type="button"
              disabled={busyId === 'build_STT'}
              onClick={() => handleBuildDataset('STT')}
              className="px-3.5 py-2 rounded-2xl bg-[#D8EAD7] hover:bg-[#CDE4CB] text-[#1F2A1F] font-semibold"
            >
              Build STT Dataset
            </button>
            <button
              type="button"
              disabled={busyId === 'build_TTS'}
              onClick={() => handleBuildDataset('TTS')}
              className="px-3.5 py-2 rounded-2xl border border-[#DCE8DC] dark:border-[#2D3B2D] bg-[#FAFDFA] dark:bg-[#141B14] text-[#1F2A1F] dark:text-[#F4FFF4] font-semibold"
            >
              Build TTS Dataset (Strict)
            </button>
          </div>
        </div>

        {(overview?.datasets || []).length === 0 ? (
          <div className="text-xs text-[#7A8A7A]">No versioned voice datasets built yet.</div>
        ) : (
          <div className="space-y-2.5 text-xs">
            {overview.datasets.map((ds: any) => (
              <div
                key={ds.id}
                className="rounded-2xl bg-[#FAFDFA] dark:bg-[#141B14] border border-[#DCE8DC] dark:border-[#2D3B2D] p-3.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  <div className="font-bold text-[#1F2A1F] dark:text-[#F4FFF4]">
                    {ds.versionCode} · {ds.taskType} ({ds.totalItems} items, {ds.uniqueSpeakers} speakers)
                  </div>
                  <div className="text-[11px] text-[#556455] dark:text-[#BCC8BC]">
                    train {ds.trainCount} / val {ds.valCount} / test {ds.testCount} · speaker-disjoint: {ds.speakerDisjoint ? 'Yes' : 'No'} · {ds.totalDurationSec}s
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleExport(ds.id, 'huggingface', ds.taskType === 'TTS' ? 'tts' : 'stt')}
                    className="px-2.5 py-1.5 rounded-xl bg-[#D8EAD7] text-[#1F2A1F] font-semibold inline-flex items-center gap-1"
                  >
                    <Download size={12} /> HF Package
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExport(ds.id, 'coqui', ds.taskType === 'TTS' ? 'tts' : 'stt')}
                    className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-[#1D261D] border border-[#DCE8DC] dark:border-[#2D3B2D] font-semibold inline-flex items-center gap-1"
                  >
                    <Download size={12} /> Coqui VITS
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExport(ds.id, 'python_scripts', ds.taskType === 'TTS' ? 'tts' : 'stt')}
                    className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-[#1D261D] border border-[#DCE8DC] dark:border-[#2D3B2D] font-semibold inline-flex items-center gap-1"
                  >
                    <Download size={12} /> Python Scripts
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExport(ds.id, 'jsonl', ds.taskType === 'TTS' ? 'tts' : 'stt')}
                    className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-[#1D261D] border border-[#DCE8DC] dark:border-[#2D3B2D] font-semibold inline-flex items-center gap-1"
                  >
                    <Download size={12} /> JSONL
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExport(ds.id, 'csv', ds.taskType === 'TTS' ? 'tts' : 'stt')}
                    className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-[#1D261D] border border-[#DCE8DC] dark:border-[#2D3B2D] font-semibold inline-flex items-center gap-1"
                  >
                    <Download size={12} /> CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExport(ds.id, 'colab', ds.taskType === 'TTS' ? 'tts' : 'stt')}
                    className="px-2.5 py-1.5 rounded-xl bg-[#EEF6EE] dark:bg-[#1D261D] border border-[#DCE8DC] dark:border-[#2D3B2D] font-semibold inline-flex items-center gap-1"
                  >
                    <Download size={12} /> Colab Bundle
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCreateJob(ds.id, ds.taskType === 'TTS' ? 'tts' : 'stt', 'google_colab')}
                    className="px-2.5 py-1.5 rounded-xl border border-[#DCE8DC] dark:border-[#2D3B2D] bg-[#EEF6EE] dark:bg-[#1D261D] font-semibold"
                  >
                    Create Colab Job
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Audit & Deletion Requests */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <div className="rounded-2xl bg-white dark:bg-[#1D261D] border border-[#DCE8DC] dark:border-[#2D3B2D] p-4 space-y-2">
          <h3 className="font-bold text-[#1F2A1F] dark:text-[#F4FFF4]">Deletion &amp; Withdrawal Requests</h3>
          {(overview?.deletionRequests || []).length === 0 ? (
            <div className="text-[#7A8A7A]">No deletion or withdrawal requests.</div>
          ) : (
            overview.deletionRequests.slice(0, 8).map((d: any) => (
              <div key={d.id} className="py-1.5 border-b border-[#EEF3EE] dark:border-[#2D3B2D] last:border-0">
                <div className="font-semibold text-[#1F2A1F] dark:text-[#F4FFF4]">{d.requestType} · {d.status}</div>
                <div className="text-[11px] text-[#556455]">{d.reason}</div>
              </div>
            ))
          )}
        </div>
        <div className="rounded-2xl bg-white dark:bg-[#1D261D] border border-[#DCE8DC] dark:border-[#2D3B2D] p-4 space-y-2">
          <h3 className="font-bold text-[#1F2A1F] dark:text-[#F4FFF4]">Recent Voice Engine Audit Logs</h3>
          {(overview?.auditLogs || []).slice(0, 8).map((a: any) => (
            <div key={a.id} className="py-1.5 border-b border-[#EEF3EE] dark:border-[#2D3B2D] last:border-0">
              <div className="font-semibold text-[#1F2A1F] dark:text-[#F4FFF4]">{a.action}</div>
              <div className="text-[11px] text-[#556455] truncate">{a.details}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
