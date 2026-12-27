/**
 * Dataset Manager & Training Studio Modules
 * Strictly consent-gated datasets with speaker-separated train/val/test splitting,
 * QA diagnostics, eligible-only export, and honest GPU worker status for training jobs.
 */

import React, { useState } from 'react';
import {
  Search,
  Download,
  Plus,
  Cpu,
  AlertCircle,
  Pause,
  Play,
  XCircle,
  Database,
  Volume2,
  CheckCircle2,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase';
import type { AudioContributionRow } from './StudioTypes';

interface DatasetManagerTabProps {
  contributions: AudioContributionRow[];
  datasets: any[];
  onRefresh: () => void;
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export const DatasetManagerTab: React.FC<DatasetManagerTabProps> = ({
  contributions,
  datasets,
  onRefresh,
  onToast,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [scriptFilter, setScriptFilter] = useState('all');
  const [dialectFilter, setDialectFilter] = useState('all');
  const [newName, setNewName] = useState('');
  const [newTask, setNewTask] = useState<'STT' | 'TTS' | 'MT'>('STT');
  const [creating, setCreating] = useState(false);

  const [activeAudioUrl, setActiveAudioUrl] = useState<{ code: string; url: string; variant: string } | null>(null);
  const [prepReport, setPrepReport] = useState<any>(null);

  const dialects = Array.from(new Set(contributions.map(c => c.dialect).filter(Boolean) as string[]));

  const filtered = contributions.filter(r => {
    if (statusFilter !== 'all' && r.status !== statusFilter) return false;
    if (scriptFilter !== 'all' && r.script !== scriptFilter) return false;
    if (dialectFilter !== 'all' && r.dialect !== dialectFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        r.contributionCode.toLowerCase().includes(q) ||
        r.transcriptText.toLowerCase().includes(q) ||
        r.speakerCode.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const handlePlaySigned = async (contributionId: number, code: string) => {
    try {
      const res = await authFetch(`/api/contributions/${contributionId}/signed-url?variant=opus_playback`);
      const json = await res.json();
      if (!res.ok) {
        onToast(json.error || 'Signed playback denied.', 'error');
        return;
      }
      setActiveAudioUrl({ code, url: json.signedUrl, variant: json.variantType });
    } catch {
      onToast('Failed to request signed audio URL.', 'error');
    }
  };

  const handleCreateDataset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const res = await fetch('/api/datasets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newName.trim(),
          taskType: newTask,
          description: 'Speaker-separated dataset built strictly from approved & AI-training-consented records.',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onToast(data.error || 'Could not create dataset version.', 'error');
        return;
      }
      setNewName('');
      onToast(
        `Created ${data.dataset.version} (${data.dataset.totalItems} eligible items, ${data.excludedForMissingConsent} excluded for missing training consent).`,
        'success'
      );
      onRefresh();
    } catch {
      onToast('Dataset creation failed.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleExport = async (id: number, version: string) => {
    try {
      const res = await fetch(`/api/datasets/${id}/export`);
      const data = await res.json();
      if (!res.ok) {
        onToast(data.error || 'Export failed.', 'error');
        return;
      }
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${version}-eligible-export.json`;
      a.click();
      URL.revokeObjectURL(url);
      onToast(
        `Exported ${data.exportEligibleCount} records (${data.excludedDueToExportConsent} excluded for export consent).`,
        'success'
      );
    } catch {
      onToast('Failed to export dataset.', 'error');
    }
  };

  const handleExportJsonl = async (id: number, version: string) => {
    try {
      const res = await fetch(`/api/datasets/${id}/export-jsonl`);
      if (!res.ok) {
        onToast('JSONL export failed.', 'error');
        return;
      }
      const text = await res.text();
      const blob = new Blob([text], { type: 'application/x-ndjson' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${version}-manifest.jsonl`;
      a.click();
      URL.revokeObjectURL(url);
      onToast(`Downloaded ${version} JSONL training manifest.`, 'success');
    } catch {
      onToast('Failed to export JSONL manifest.', 'error');
    }
  };

  const handleRunPrepDiagnostics = async (id: number) => {
    try {
      const res = await fetch(`/api/datasets/${id}/prepare-prep`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        onToast(data.error || 'Prep check failed.', 'error');
        return;
      }
      setPrepReport(data);
      onToast(`CPU prep diagnostics completed for ${data.datasetVersion}.`, 'success');
    } catch {
      onToast('Failed to run dataset prep diagnostics.', 'error');
    }
  };

  const handleExportPackage = async (
    id: number,
    version: string,
    format: 'huggingface' | 'coqui' | 'python_scripts'
  ) => {
    try {
      const res = await fetch(`/api/datasets/${id}/export-package?format=${format}`);
      const data = await res.json();
      if (!res.ok) {
        onToast(data.error || 'Package export failed.', 'error');
        return;
      }
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${version}-${format}-bundle.json`;
      a.click();
      URL.revokeObjectURL(url);
      onToast(`Downloaded ${version} ${format.replace(/_/g, ' ')} bundle.`, 'success');
    } catch {
      onToast('Failed to download dataset package.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-[#142333] dark:text-white">
          Dataset Manager & CPU Training Prep
        </h2>
        <p className="text-xs text-[#4D657C] dark:text-[#8FB0CE]">
          Inspect FLAC/Opus variants, stream privately via signed URLs, enforce consent eligibility, split strictly by speaker, and export JSONL manifests.
        </p>
      </div>

      {/* Inline Signed Audio Player */}
      {activeAudioUrl && (
        <div className="rounded-3xl bg-white/95 dark:bg-[#142238] border border-[#CBE6F8] dark:border-[#243E5F] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs shadow-xs">
          <div className="font-semibold text-[#142333] dark:text-white flex items-center gap-2">
            <Volume2 size={15} className="text-[#32A0F2]" />
            <span>Playing {activeAudioUrl.code} ({activeAudioUrl.variant} · 120s signed URL)</span>
          </div>
          <audio src={activeAudioUrl.url} controls autoPlay className="h-9 flex-1 max-w-md" />
        </div>
      )}

      {/* Create Dataset Version */}
      <form
        onSubmit={handleCreateDataset}
        className="rounded-3xl border border-[#D9ECF8] dark:border-[#213652] bg-white/95 dark:bg-[#142238] p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shadow-xs"
      >
        <input
          type="text"
          required
          value={newName}
          onChange={e => setNewName(e.target.value)}
          placeholder="New dataset name (e.g. SAYOL-STT-Imphal-v2)"
          className="flex-1 px-4 py-2 rounded-full border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] text-xs text-[#142333] dark:text-white"
        />
        <select
          value={newTask}
          onChange={e => setNewTask(e.target.value as any)}
          className="px-3.5 py-2 rounded-full border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] text-xs font-medium text-[#142333] dark:text-white"
        >
          <option value="STT">STT</option>
          <option value="TTS">TTS</option>
          <option value="MT">Translation</option>
        </select>
        <button
          type="submit"
          disabled={creating}
          className="px-5 py-2 rounded-full bg-gradient-to-r from-[#5EC8FF] to-[#32A0F2] text-white text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap shadow-xs"
        >
          <Plus size={14} />
          <span>{creating ? 'Building...' : 'Build versioned dataset'}</span>
        </button>
      </form>

      {/* Versioned Datasets Table */}
      <div className="rounded-3xl border border-[#D9ECF8] dark:border-[#213652] bg-white/95 dark:bg-[#142238] overflow-hidden shadow-xs">
        <div className="px-5 py-3.5 border-b border-[#E4F2FC] dark:border-[#213652] flex items-center gap-2 text-xs font-semibold text-[#142333] dark:text-white">
          <Database size={14} className="text-[#32A0F2]" />
          <span>Versioned datasets ({datasets.length})</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="border-b border-[#E4F2FC] dark:border-[#213652] text-[#5E7B96]">
                <th className="py-2.5 px-4 font-semibold">Version & Name</th>
                <th className="py-2.5 px-4 font-semibold">Task</th>
                <th className="py-2.5 px-4 font-semibold text-right">Items</th>
                <th className="py-2.5 px-4 font-semibold text-right">Speakers</th>
                <th className="py-2.5 px-4 font-semibold">Split (Train / Val / Test)</th>
                <th className="py-2.5 px-4 font-semibold text-right">Prep & Export</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFF7FD] dark:divide-[#1E314A]">
              {datasets.map(ds => (
                <tr key={ds.id} className="hover:bg-[#F5FAFF] dark:hover:bg-[#192A42]">
                  <td className="py-3 px-4">
                    <div className="font-semibold text-[#142333] dark:text-white">{ds.name}</div>
                    <div className="text-[11px] font-mono text-[#5E7B96]">{ds.version} · {ds.licenseCode}</div>
                  </td>
                  <td className="py-3 px-4">{ds.taskType}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{ds.totalItems}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{ds.speakerCount}</td>
                  <td className="py-3 px-4 font-mono tabular-nums text-[#5E7B96] dark:text-[#8FB0CE]">
                    {ds.trainCount} / {ds.valCount} / {ds.testCount} · {ds.speakerSeparated ? 'No leakage' : 'Single speaker'}
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap space-x-1">
                    <button
                      onClick={() => handleRunPrepDiagnostics(ds.id)}
                      className="px-2.5 py-1 rounded-full border border-[#CBE6F8] dark:border-[#243E5F] text-[11px] font-semibold hover:bg-[#EAF6FF] dark:hover:bg-[#1B3554] inline-flex items-center gap-1"
                    >
                      <Cpu size={11} /> Prep QA
                    </button>
                    <button
                      onClick={() => handleExportPackage(ds.id, ds.version, 'huggingface')}
                      className="px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[11px] font-semibold inline-flex items-center gap-1"
                      title="Download HuggingFace AudioFolder package (metadata.csv, dataset_infos.json, README)"
                    >
                      <Download size={11} /> HF
                    </button>
                    <button
                      onClick={() => handleExportPackage(ds.id, ds.version, 'coqui')}
                      className="px-2.5 py-1 rounded-full bg-violet-50 dark:bg-violet-950/50 text-violet-700 dark:text-violet-300 border border-violet-200 dark:border-violet-800 text-[11px] font-semibold inline-flex items-center gap-1"
                      title="Download Coqui VITS / LJSpeech split CSVs and speakers.json"
                    >
                      <Download size={11} /> Coqui
                    </button>
                    <button
                      onClick={() => handleExportPackage(ds.id, ds.version, 'python_scripts')}
                      className="px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-[11px] font-semibold inline-flex items-center gap-1"
                      title="Download Whisper STT, Coqui VITS TTS, GCS fetcher & Cloud Run deploy scripts"
                    >
                      <Download size={11} /> Py Scripts
                    </button>
                    <button
                      onClick={() => handleExportJsonl(ds.id, ds.version)}
                      className="px-2.5 py-1 rounded-full bg-[#EAF6FF] dark:bg-[#1B3554] text-[#1A73C7] dark:text-[#7ED0FF] text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      <Download size={11} /> JSONL
                    </button>
                    <button
                      onClick={() => handleExport(ds.id, ds.version)}
                      className="px-2.5 py-1 rounded-full border border-[#D9ECF8] dark:border-[#213652] text-[11px] font-semibold hover:bg-[#F4FAFF] inline-flex items-center gap-1"
                    >
                      <Download size={11} /> JSON
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* CPU Prep Diagnostics Report */}
      {prepReport && (
        <div className="rounded-3xl bg-[#F0F9FF]/90 dark:bg-[#122238] border border-[#CBE6F8] dark:border-[#243E5F] p-5 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="font-bold text-[#142333] dark:text-white flex items-center gap-2">
              <CheckCircle2 size={15} className="text-[#32A0F2]" />
              <span>CPU Dataset Preparation Report: {prepReport.datasetVersion}</span>
            </div>
            <button onClick={() => setPrepReport(null)} className="text-[11px] font-semibold text-[#5E7B96] hover:underline">
              Dismiss
            </button>
          </div>
          <p className="text-[#4D657C] dark:text-[#9CB7D1]">{prepReport.honestPrepNote}</p>
          <div className="flex flex-wrap gap-4 font-mono text-[11px] text-[#1A73C7] dark:text-[#7ED0FF]">
            <span>Duration Pass: {prepReport.durationFilteredPassCount}/{prepReport.totalItems}</span>
            <span>16kHz Mono FLAC Ready: {prepReport.flac16kReadyCount}/{prepReport.totalItems}</span>
            <span>Speaker Separated: {prepReport.speakerSeparated ? 'Yes (Zero leakage)' : 'Single speaker'}</span>
          </div>
        </div>
      )}

      {/* Audio Records QA Table */}
      <div className="rounded-3xl border border-[#D9ECF8] dark:border-[#213652] bg-white/95 dark:bg-[#142238] overflow-hidden shadow-xs">
        <div className="p-4 border-b border-[#E4F2FC] dark:border-[#213652] flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#768EA4]" />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search code, transcript, or speaker ID..."
              className="w-full pl-9 pr-3 py-1.5 rounded-full border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] text-xs text-[#142333] dark:text-white"
            />
          </div>
          <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className="px-3 py-1.5 rounded-full border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] text-xs">
            <option value="all">All statuses</option>
            <option value="submitted">Submitted</option>
            <option value="processing">Processing</option>
            <option value="pending_review">Pending review</option>
            <option value="approved">Approved</option>
            <option value="needs_correction">Needs correction</option>
            <option value="rejected">Rejected</option>
            <option value="restricted">Restricted</option>
          </select>
          <select value={scriptFilter} onChange={e => setScriptFilter(e.target.value)} className="px-3 py-1.5 rounded-full border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] text-xs">
            <option value="all">All scripts</option>
            <option value="romanized">Romanized</option>
            <option value="meitei_mayek">Meitei Mayek</option>
            <option value="english">English</option>
          </select>
          <select value={dialectFilter} onChange={e => setDialectFilter(e.target.value)} className="px-3 py-1.5 rounded-full border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] text-xs">
            <option value="all">All dialects</option>
            {dialects.map(d => <option key={d} value={d}>{d}</option>)}
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="border-b border-[#E4F2FC] dark:border-[#213652] text-[#5E7B96]">
                <th className="py-2.5 px-4 font-semibold">Code & Speaker</th>
                <th className="py-2.5 px-4 font-semibold">Transcript & Variants</th>
                <th className="py-2.5 px-4 font-semibold">Consent (Dict/Play/Train/Export)</th>
                <th className="py-2.5 px-4 font-semibold text-right">QA / Dur</th>
                <th className="py-2.5 px-4 font-semibold text-right">Audio / Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFF7FD] dark:divide-[#1E314A]">
              {filtered.map(r => (
                <tr key={r.id} className="hover:bg-[#F5FAFF] dark:hover:bg-[#192A42]">
                  <td className="py-2.5 px-4 font-mono">
                    <div className="font-semibold text-[#142333] dark:text-white">{r.contributionCode}</div>
                    <div className="text-[11px] text-[#5E7B96]">{r.speakerCode} · {r.dialect || 'Unspecified'}</div>
                  </td>
                  <td className="py-2.5 px-4 max-w-xs">
                    <div className="text-[#142333] dark:text-white truncate">{r.transcriptText}</div>
                    <div className="text-[11px] text-[#5E7B96] flex items-center gap-1.5 flex-wrap mt-0.5">
                      <span>{r.script} · {r.environment}</span>
                      {(r.storageVariants || []).map(v => (
                        <span key={v.variantType} className="px-1.5 py-0.5 rounded bg-[#EAF6FF] dark:bg-[#1B3554] text-[#1A73C7] dark:text-[#7ED0FF] font-mono text-[10px]">
                          {v.variantType === 'flac_16k' ? 'FLAC 16k' : v.variantType === 'opus_playback' ? 'OPUS' : 'ORIG'}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="py-2.5 px-4 font-mono text-[11px] text-[#5E7B96]">
                    {r.publicDictionaryDisplay ? 'Y' : 'N'} / {r.publicAudioPlayback ? 'Y' : 'N'} /{' '}
                    <span className={r.aiModelTraining ? 'text-emerald-600 font-semibold' : 'text-rose-600'}>
                      {r.aiModelTraining ? 'Y' : 'N'}
                    </span>{' '}
                    / {r.datasetExportRedistribution ? 'Y' : 'N'}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                    <div>{Math.round(r.qaOverallScore || 0)}/100</div>
                    <div className="text-[11px] text-[#5E7B96]">{Number(r.durationSeconds).toFixed(1)}s{r.qaClipping ? ' · Clip' : ''}{r.qaIsDuplicate ? ' · Dup' : ''}</div>
                  </td>
                  <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-2">
                    {(r.storageVariants?.length ?? 0) > 0 && (
                      <button
                        type="button"
                        onClick={() => handlePlaySigned(r.id, r.contributionCode)}
                        className="px-2.5 py-1 rounded-full bg-[#EAF6FF] dark:bg-[#1B3554] text-[#1A73C7] dark:text-[#7ED0FF] font-semibold text-[11px] inline-flex items-center gap-1"
                      >
                        <Play size={10} /> Play
                      </button>
                    )}
                    <span className="capitalize text-[#4D657C] dark:text-[#9CB7D1]">
                      {r.status.replace(/_/g, ' ')}
                    </span>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-[#5E7B96]">
                    No audio records match your filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

interface TrainingStudioTabProps {
  datasets: any[];
  trainingData: { projects: any[]; jobs: any[]; logs: any[]; worker: any };
  onRefresh: () => void;
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export const TrainingStudioTab: React.FC<TrainingStudioTabProps> = ({
  datasets,
  trainingData,
  onRefresh,
  onToast,
}) => {
  const [taskType, setTaskType] = useState<'STT' | 'TTS'>('STT');
  const [datasetVersionId, setDatasetVersionId] = useState<string>(String(datasets[0]?.id || ''));
  const [baseModel, setBaseModel] = useState('openai/whisper-small');
  const [epochs, setEpochs] = useState(30);
  const [lr, setLr] = useState('0.0001');
  const [submitting, setSubmitting] = useState(false);

  const workerConfigured = Boolean(trainingData.worker?.configured);

  const handleCreateJob = async (e: React.FormEvent) => {
    e.preventDefault();
    const dsId = datasetVersionId || String(datasets[0]?.id || '');
    if (!dsId) {
      onToast('Create an approved dataset version first.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/training/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          taskType,
          datasetVersionId: Number(dsId),
          baseModel,
          totalEpochs: epochs,
          hyperparameters: { learningRate: Number(lr) || 0.0001, batchSize: 8 },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onToast(data.error || 'Could not queue training job.', 'error');
        return;
      }
      onToast(
        workerConfigured
          ? `Training job ${data.job.jobCode} queued.`
          : `Job ${data.job.jobCode} saved as setup_required (no GPU worker attached).`,
        'info'
      );
      onRefresh();
    } catch {
      onToast('Failed to submit training job.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleJobAction = async (id: number, action: 'pause' | 'resume' | 'cancel') => {
    try {
      await fetch(`/api/training/jobs/${id}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      onRefresh();
    } catch {
      onToast('Action failed.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
          Training Studio
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Configure PyTorch TTS and STT training runs dispatched to external or self-hosted GPU workers.
        </p>
      </div>

      {/* Honest Worker Setup Banner + Direct Exportable Training Scripts */}
      <div
        className={`p-4 rounded-2xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
          workerConfigured
            ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
            : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300'
        }`}
      >
        <div className="flex items-start gap-3">
          <AlertCircle size={16} className="shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-semibold">
              Compute worker status: {workerConfigured ? 'Connected' : 'CPU-first mode (No GPU attached yet)'}
            </div>
            <div>{trainingData.worker?.message} Download ready-to-run Whisper STT &amp; Coqui VITS Python scripts below for Colab, Kaggle, or Vertex AI.</div>
          </div>
        </div>
        {datasets.length > 0 && (
          <button
            type="button"
            onClick={async () => {
              const targetId = Number(datasetVersionId || datasets[0]?.id);
              const res = await fetch(`/api/datasets/${targetId}/export-package?format=python_scripts`);
              if (!res.ok) return onToast('Failed to export training scripts.', 'error');
              const data = await res.json();
              const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `sayol-training-scripts-ds${targetId}.json`;
              a.click();
              URL.revokeObjectURL(url);
              onToast('Downloaded exportable Python STT/TTS training script bundle.', 'success');
            }}
            className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-slate-900 dark:text-white font-semibold inline-flex items-center gap-1.5 shrink-0"
          >
            <Download size={13} /> Download Python Training Scripts
          </button>
        )}
      </div>

      <form
        onSubmit={handleCreateJob}
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 grid grid-cols-1 md:grid-cols-5 gap-3 items-end text-xs"
      >
        <label className="space-y-1">
          <span className="font-semibold text-slate-700 dark:text-slate-300">Task</span>
          <select
            value={taskType}
            onChange={e => {
              const t = e.target.value as 'STT' | 'TTS';
              setTaskType(t);
              setBaseModel(t === 'STT' ? 'openai/whisper-small' : 'coqui/vits-base');
            }}
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
          >
            <option value="STT">STT</option>
            <option value="TTS">TTS</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="font-semibold text-slate-700 dark:text-slate-300">Dataset version</span>
          <select
            value={datasetVersionId || String(datasets[0]?.id || '')}
            onChange={e => setDatasetVersionId(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
          >
            {datasets.map(ds => (
              <option key={ds.id} value={ds.id}>{ds.version} ({ds.totalItems} items)</option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className="font-semibold text-slate-700 dark:text-slate-300">Base model</span>
          <input
            type="text"
            value={baseModel}
            onChange={e => setBaseModel(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
          />
        </label>
        <label className="space-y-1">
          <span className="font-semibold text-slate-700 dark:text-slate-300">Epochs / LR</span>
          <div className="flex gap-1.5">
            <input type="number" min={1} max={500} value={epochs} onChange={e => setEpochs(Number(e.target.value))} className="w-16 px-2 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
            <input type="text" value={lr} onChange={e => setLr(e.target.value)} className="flex-1 min-w-0 px-2 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
          </div>
        </label>
        <button
          type="submit"
          disabled={submitting}
          className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold flex items-center justify-center gap-1.5"
        >
          <Cpu size={14} />
          <span>{submitting ? 'Saving...' : 'Create job'}</span>
        </button>
      </form>

      {/* Jobs Table */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-100 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white">
          Training jobs ({trainingData.jobs.length})
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {trainingData.jobs.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">No training jobs created yet.</div>
          ) : (
            trainingData.jobs.map(job => (
              <div key={job.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div className="space-y-1">
                  <div className="font-semibold text-slate-900 dark:text-white font-mono">
                    {job.jobCode} · {job.taskType} · {job.baseModel}
                  </div>
                  <div className="text-slate-500 tabular-nums">
                    Status: {job.status.replace(/_/g, ' ')} · Epoch {job.currentEpoch}/{job.totalEpochs} · GPU: {job.gpuUtilization ?? 'Not attached'}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button onClick={() => handleJobAction(job.id, 'pause')} className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center gap-1">
                    <Pause size={12} /> Pause
                  </button>
                  <button onClick={() => handleJobAction(job.id, 'resume')} className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center gap-1">
                    <Play size={12} /> Resume
                  </button>
                  <button onClick={() => handleJobAction(job.id, 'cancel')} className="px-2.5 py-1.5 rounded-lg border border-rose-200 dark:border-rose-900 text-rose-600 flex items-center gap-1">
                    <XCircle size={12} /> Cancel
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Training Logs */}
      {trainingData.logs.length > 0 && (
        <div className="rounded-2xl bg-slate-950 text-slate-200 p-4 font-mono text-[11px] space-y-1 max-h-48 overflow-y-auto">
          {trainingData.logs.map(l => (
            <div key={l.id}>
              [{l.level.toUpperCase()}] {l.message}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
