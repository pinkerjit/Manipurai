/**
 * SAYOL AI – Voice & Dataset Studio
 * Unified blue, purple & white workspace backed by PostgreSQL (Cloud SQL + Drizzle ORM)
 * and Firebase Google Authentication with 11 integrated navigation modules.
 */

import React, { useState, useEffect, useCallback } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import {
  LayoutDashboard,
  Volume2,
  Mic,
  Upload,
  Database,
  Cpu,
  BarChart3,
  Rocket,
  KeyRound,
  Users,
  ShieldCheck,
  RefreshCw,
  LogIn,
  LogOut,
  CheckCircle2,
  AlertCircle,
  Menu,
  X,
  HardDrive,
} from 'lucide-react';
import { auth, signInWithGoogle, logOut, authFetch } from '../../lib/firebase';
import { TtsStudioTab } from './TtsStudioTab';
import { SttStudioTab } from './SttStudioTab';
import { AudioCollectionTab } from './AudioCollectionTab';
import { DatasetManagerTab, TrainingStudioTab } from './DatasetTrainingTab';
import { ModelEvaluationTab, DeployedModelsTab } from './EvaluationDeployTab';
import { StorageDashboardTab } from './StorageDashboardTab';
import { AdminApiOpsPanel } from '../AdminApiOpsPanel';
import { VoiceEngineStudioPanel } from '../voice-engine/VoiceEngineStudioPanel';
import type { AudioContributionRow, StudioSectionId } from './StudioTypes';

interface VoiceDatasetStudioProps {
  onOpenDeveloperPortal?: () => void;
}

const NAV_SECTIONS: { id: StudioSectionId; label: string; icon: React.ComponentType<any> }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'voice_engine', label: 'Voice Data Engine', icon: Database },
  { id: 'tts', label: 'TTS Studio', icon: Volume2 },
  { id: 'stt', label: 'STT Studio', icon: Mic },
  { id: 'collect', label: 'Audio Collection', icon: Upload },
  { id: 'datasets', label: 'Dataset Manager', icon: Database },
  { id: 'storage', label: 'Storage & Pipeline', icon: HardDrive },
  { id: 'training', label: 'Training Studio', icon: Cpu },
  { id: 'evaluation', label: 'Model Evaluation', icon: BarChart3 },
  { id: 'deployments', label: 'Deployed Models', icon: Rocket },
  { id: 'api', label: 'API Management', icon: KeyRound },
  { id: 'contributions', label: 'User Contributions', icon: Users },
  { id: 'admin', label: 'Admin Settings', icon: ShieldCheck },
];

export const VoiceDatasetStudio: React.FC<VoiceDatasetStudioProps> = ({
  onOpenDeveloperPortal,
}) => {
  const [activeSection, setActiveSection] = useState<StudioSectionId>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [studioRole, setStudioRole] = useState<string>('guest');

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toast, setToast] = useState<{ msg: string; tone: 'info' | 'success' | 'error' } | null>(null);

  const [overview, setOverview] = useState<any>(null);
  const [contributions, setContributions] = useState<AudioContributionRow[]>([]);
  const [datasets, setDatasets] = useState<any[]>([]);
  const [trainingData, setTrainingData] = useState<any>({ projects: [], jobs: [], logs: [], worker: {} });
  const [models, setModels] = useState<any[]>([]);
  const [adminUsers, setAdminUsers] = useState<any[]>([]);
  const [availableRoles, setAvailableRoles] = useState<string[]>([]);
  const [auditData, setAuditData] = useState<{ auditLogs: any[]; usageLogs: any[] }>({
    auditLogs: [],
    usageLogs: [],
  });

  const showToast = useCallback((msg: string, tone: 'info' | 'success' | 'error' = 'info') => {
    setToast({ msg, tone });
    setTimeout(() => setToast(null), 4200);
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async user => {
      setFirebaseUser(user);
      if (user) {
        try {
          const res = await authFetch('/api/studio/me');
          const data = await res.json();
          setStudioRole(data.user?.role || 'contributor');
        } catch {
          setStudioRole('contributor');
        }
      } else {
        setStudioRole('guest');
      }
    });
    return () => unsub();
  }, []);

  const loadAllStudioData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [ovRes, cRes, dsRes, trRes, mRes, uRes, aRes] = await Promise.all([
        fetch('/api/studio/overview'),
        fetch('/api/audio/contributions'),
        fetch('/api/datasets'),
        fetch('/api/training/projects'),
        fetch('/api/models'),
        fetch('/api/studio/admin/users'),
        fetch('/api/studio/audit-logs'),
      ]);
      if (!ovRes.ok) throw new Error('Unable to reach Studio API.');

      const [ov, co, ds, tr, mo, us, au] = await Promise.all([
        ovRes.json(),
        cRes.json(),
        dsRes.json(),
        trRes.json(),
        mRes.json(),
        uRes.json(),
        aRes.json(),
      ]);

      setOverview(ov);
      setContributions(co.contributions || []);
      setDatasets(ds.datasets || []);
      setTrainingData(tr);
      setModels(mo.models || []);
      setAdminUsers(us.users || []);
      setAvailableRoles(us.availableRoles || []);
      setAuditData({ auditLogs: au.auditLogs || [], usageLogs: au.usageLogs || [] });
    } catch (e: any) {
      setErrorMsg(e?.message || 'Failed to load Voice & Dataset Studio.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAllStudioData();
  }, [loadAllStudioData]);

  const handleGoogleSignIn = async () => {
    try {
      await signInWithGoogle();
      showToast('Signed in with Google.', 'success');
    } catch {
      showToast('Google Sign-In was cancelled or blocked.', 'error');
    }
  };

  const handleSignOut = async () => {
    await logOut();
    showToast('Signed out.', 'info');
  };

  const handleGrantRole = async (userId: number, role: string) => {
    try {
      const res = await authFetch(`/api/studio/admin/users/${userId}/role`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Role update denied.', 'error');
        return;
      }
      showToast(`Granted role "${role}".`, 'success');
      loadAllStudioData();
    } catch {
      showToast('Sign in as Super Administrator to change roles.', 'error');
    }
  };

  const handleContributionStatus = async (id: number, status: string) => {
    try {
      const res = await authFetch(`/api/audio/contributions/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Moderation requires Reviewer sign-in.', 'error');
        return;
      }
      showToast(`Updated recording status to ${status.replace(/_/g, ' ')}.`, 'success');
      loadAllStudioData();
    } catch {
      showToast('Sign in with Reviewer role or higher to moderate.', 'error');
    }
  };

  const ttsAdapters = overview?.adapters?.tts || [];
  const sttAdapters = overview?.adapters?.stt || [];
  const deployedTts = models.find(m => m.taskType === 'TTS' && m.status === 'deployed');
  const deployedStt = models.find(m => m.taskType === 'STT' && m.status === 'deployed');

  const isVerifiedStudioAdmin = ['reviewer', 'administrator', 'super_administrator'].includes(studioRole);
  const visibleNavSections = NAV_SECTIONS.filter(sec => sec.id !== 'admin' || isVerifiedStudioAdmin);

  return (
    <div className="min-h-screen sayol-shell-bg text-[var(--sayol-text-primary)]">
      <div className="max-w-[1440px] mx-auto flex">
        {/* Sidebar Navigation (Desktop) */}
        <aside className="hidden lg:flex flex-col w-64 shrink-0 sayol-sidebar backdrop-blur-xl min-h-screen p-4 justify-between gap-6">
          <div className="space-y-5">
            <div className="px-2 space-y-0.5">
              <div className="text-sm font-bold tracking-tight text-[var(--sayol-accent)]">
                Voice & Dataset Studio
              </div>
              <div className="text-[11px] text-[var(--sayol-text-muted)]">
                Manipuri Speech & AI Pipeline
              </div>
            </div>

            <nav className="space-y-1">
              {visibleNavSections.map(sec => {
                const Icon = sec.icon;
                const active = activeSection === sec.id;
                return (
                  <button
                    key={sec.id}
                    onClick={() => setActiveSection(sec.id)}
                    className={`w-full flex items-center gap-2.5 px-3.5 py-2 rounded-2xl text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'sayol-active-pill font-semibold shadow-xs'
                        : 'text-[var(--sayol-text-secondary)] sayol-hover-item'
                    }`}
                  >
                    <Icon size={15} className="shrink-0" />
                    <span>{sec.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Auth Box */}
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5 text-xs">
            {firebaseUser ? (
              <div className="space-y-2">
                <div className="px-2">
                  <div className="font-semibold truncate text-slate-900 dark:text-white">
                    {firebaseUser.displayName || firebaseUser.email}
                  </div>
                  <div className="text-[11px] text-slate-500 capitalize">
                    Role: {studioRole.replace(/_/g, ' ')}
                  </div>
                </div>
                <button
                  onClick={handleSignOut}
                  className="w-full py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold flex items-center justify-center gap-1.5"
                >
                  <LogOut size={13} /> Sign out
                </button>
              </div>
            ) : (
              <button
                onClick={handleGoogleSignIn}
                className="w-full py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-700 hover:to-violet-700 text-white font-semibold flex items-center justify-center gap-1.5 shadow-xs"
              >
                <LogIn size={14} /> Sign in with Google
              </button>
            )}
          </div>
        </aside>

        {/* Main Studio Viewport */}
        <div className="flex-1 min-w-0 flex flex-col">
          {/* Breadcrumb Toolbar */}
          <div className="px-4 sm:px-6 lg:px-8 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
                className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700"
                aria-label="Toggle studio navigation"
              >
                {mobileMenuOpen ? <X size={16} /> : <Menu size={16} />}
              </button>
              <div className="text-xs text-slate-500 flex items-center gap-2 truncate">
                <span>SAYOL Studio</span>
                <span aria-hidden="true">/</span>
                <span className="font-semibold text-slate-900 dark:text-white">
                  {NAV_SECTIONS.find(s => s.id === activeSection)?.label}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={loadAllStudioData}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap"
              >
                <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
                <span className="hidden sm:inline">Refresh</span>
              </button>
              {!firebaseUser && (
                <button
                  onClick={handleGoogleSignIn}
                  className="lg:hidden px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold whitespace-nowrap"
                >
                  Sign in
                </button>
              )}
            </div>
          </div>

          {/* Mobile Drawer */}
          {mobileMenuOpen && (
            <div className="lg:hidden border-b border-[var(--sayol-border)] bg-[var(--sayol-surface)] p-3 grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              {visibleNavSections.map(sec => {
                const Icon = sec.icon;
                const active = activeSection === sec.id;
                return (
                  <button
                    key={sec.id}
                    onClick={() => {
                      setActiveSection(sec.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex items-center gap-2 px-3 py-2 rounded-2xl text-xs font-medium ${
                      active
                        ? 'sayol-active-pill font-semibold'
                        : 'text-[var(--sayol-text-secondary)] sayol-hover-item'
                    }`}
                  >
                    <Icon size={14} />
                    <span className="truncate">{sec.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Toast */}
          {toast && (
            <div
              className={`mx-4 sm:mx-6 lg:mx-8 mt-4 p-3 rounded-xl border text-xs font-medium flex items-center gap-2 ${
                toast.tone === 'error'
                  ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                  : toast.tone === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                  : 'bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800 text-indigo-800 dark:text-indigo-200'
              }`}
            >
              {toast.tone === 'error' ? <AlertCircle size={15} /> : <CheckCircle2 size={15} />}
              <span>{toast.msg}</span>
            </div>
          )}

          {/* Error Banner */}
          {errorMsg && (
            <div className="mx-4 sm:mx-6 lg:mx-8 mt-4 p-4 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between">
              <span>{errorMsg}</span>
              <button onClick={loadAllStudioData} className="font-semibold underline">Retry</button>
            </div>
          )}

          {/* Content Area */}
          <div className="p-4 sm:p-6 lg:p-8 flex-1">
            {loading && !overview ? (
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map(i => (
                  <div key={i} className="h-24 rounded-2xl bg-slate-200/70 dark:bg-slate-800 animate-pulse" />
                ))}
              </div>
            ) : (
              <>
                {/* 1. OVERVIEW */}
                {activeSection === 'overview' && overview && (
                  <div className="space-y-6">
                    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                      <div>
                        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                          Manipuri Voice & Dataset Studio
                        </h1>
                        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
                          Centralized workspace for consented audio collection, speaker-separated datasets, and evaluated Manipuri TTS/STT models.
                        </p>
                      </div>
                      <button
                        onClick={() => setActiveSection('collect')}
                        className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-700 hover:to-violet-700 text-white text-xs font-semibold whitespace-nowrap shrink-0"
                      >
                        Contribute audio
                      </button>
                    </div>

                    {/* KPI Strip */}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                        <div className="text-xs text-slate-500">Approved dictionary entries</div>
                        <div className="text-2xl font-bold font-mono tabular-nums mt-1 text-slate-900 dark:text-white">
                          {overview.approvedDictionaryEntries}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-1">{overview.dictionaryVersion}</div>
                      </div>
                      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                        <div className="text-xs text-slate-500">Approved audio recordings</div>
                        <div className="text-2xl font-bold font-mono tabular-nums mt-1 text-indigo-700 dark:text-indigo-400">
                          {overview.approvedAudioRecordings}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                          {overview.datasetDurationSeconds}s ({overview.datasetHours} hrs)
                        </div>
                      </div>
                      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                        <div className="text-xs text-slate-500">Contributing speakers</div>
                        <div className="text-2xl font-bold font-mono tabular-nums mt-1 text-violet-700 dark:text-violet-400">
                          {overview.totalSpeakers}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-1">Pseudonymous IDs</div>
                      </div>
                      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                        <div className="text-xs text-slate-500">Dataset quality score</div>
                        <div className="text-2xl font-bold font-mono tabular-nums mt-1 text-blue-700 dark:text-blue-400">
                          {overview.datasetQualityScore}/100
                        </div>
                        <div className="text-[11px] text-slate-500 mt-1">{overview.trainingJobsCount} training jobs</div>
                      </div>
                    </div>

                    {/* Model & Adapter Readiness */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2 text-xs">
                        <div className="font-semibold text-slate-900 dark:text-white">TTS model status</div>
                        <div className="text-slate-600 dark:text-slate-300">
                          {deployedTts
                            ? `${deployedTts.name} v${deployedTts.version} · Active preview`
                            : 'No deployed TTS model yet'}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          External FastAPI TTS worker: {ttsAdapters.find((a: any) => a.id === 'sayol_vits_fastapi')?.status === 'ready' ? 'Connected' : 'Setup required'}
                        </div>
                      </div>
                      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2 text-xs">
                        <div className="font-semibold text-slate-900 dark:text-white">STT model status</div>
                        <div className="text-slate-600 dark:text-slate-300">
                          {deployedStt
                            ? `${deployedStt.name} v${deployedStt.version}`
                            : 'Setup required (audio validation & dictionary hints ready)'}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          GPU training worker: {trainingData.worker?.configured ? 'Connected' : 'Setup required'}
                        </div>
                      </div>
                    </div>

                    {/* Recent Contributions Table */}
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                      <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-900 dark:text-white">Recent audio contributions</span>
                        <button onClick={() => setActiveSection('contributions')} className="text-indigo-600 dark:text-indigo-400 font-medium hover:underline">
                          View all
                        </button>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left">
                          <thead>
                            <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500">
                              <th className="py-2.5 px-4 font-semibold">Code</th>
                              <th className="py-2.5 px-4 font-semibold">Transcript</th>
                              <th className="py-2.5 px-4 font-semibold">Speaker</th>
                              <th className="py-2.5 px-4 font-semibold text-right">Duration</th>
                              <th className="py-2.5 px-4 font-semibold">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {(overview.recentContributions || []).map((c: any) => (
                              <tr key={c.id}>
                                <td className="py-2.5 px-4 font-mono text-slate-700 dark:text-slate-300">{c.code}</td>
                                <td className="py-2.5 px-4 max-w-xs truncate text-slate-900 dark:text-white">{c.transcriptText}</td>
                                <td className="py-2.5 px-4 font-mono text-slate-500">{c.speakerCode}</td>
                                <td className="py-2.5 px-4 text-right font-mono tabular-nums">{Number(c.durationSeconds).toFixed(1)}s</td>
                                <td className="py-2.5 px-4 capitalize text-slate-600 dark:text-slate-400">{c.status.replace(/_/g, ' ')}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                )}

                {activeSection === 'tts' && <TtsStudioTab adapters={ttsAdapters} onToast={showToast} />}
                {activeSection === 'stt' && <SttStudioTab adapters={sttAdapters} onToast={showToast} />}
                {activeSection === 'collect' && (
                  <AudioCollectionTab onSubmitted={loadAllStudioData} onToast={showToast} />
                )}
                {activeSection === 'datasets' && (
                  <DatasetManagerTab
                    contributions={contributions}
                    datasets={datasets}
                    onRefresh={loadAllStudioData}
                    onToast={showToast}
                  />
                )}
                {activeSection === 'storage' && (
                  <StorageDashboardTab isAdmin={isVerifiedStudioAdmin} onToast={showToast} />
                )}
                {activeSection === 'training' && (
                  <TrainingStudioTab
                    datasets={datasets}
                    trainingData={trainingData}
                    onRefresh={loadAllStudioData}
                    onToast={showToast}
                  />
                )}
                {activeSection === 'evaluation' && (
                  <ModelEvaluationTab models={models} onRefresh={loadAllStudioData} onToast={showToast} />
                )}
                {activeSection === 'deployments' && (
                  <DeployedModelsTab models={models} onRefresh={loadAllStudioData} onToast={showToast} />
                )}
                {activeSection === 'api' && (
                  <AdminApiOpsPanel
                    onStatusMessage={msg => showToast(msg, 'info')}
                    onRefreshParent={loadAllStudioData}
                    onOpenDeveloperPortal={onOpenDeveloperPortal}
                  />
                )}

                {/* 10. USER CONTRIBUTIONS */}
                {activeSection === 'contributions' && (
                  <div className="space-y-4">
                    <div>
                      <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
                        User Contributions & Review Queue
                      </h2>
                      <p className="text-xs text-slate-500">
                        Moderation transitions require a signed-in Reviewer role or higher enforced server-side.
                      </p>
                    </div>
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead>
                          <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500">
                            <th className="py-2.5 px-4 font-semibold">Code</th>
                            <th className="py-2.5 px-4 font-semibold">Transcript & Script</th>
                            <th className="py-2.5 px-4 font-semibold">Consent Summary</th>
                            <th className="py-2.5 px-4 font-semibold">Status</th>
                            <th className="py-2.5 px-4 font-semibold text-right">Moderation</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {contributions.map(c => (
                            <tr key={c.id}>
                              <td className="py-3 px-4 font-mono">{c.contributionCode}</td>
                              <td className="py-3 px-4">
                                <div className="font-medium text-slate-900 dark:text-white">{c.transcriptText}</div>
                                <div className="text-[11px] text-slate-500">{c.script} · {c.speakerCode}</div>
                              </td>
                              <td className="py-3 px-4 text-[11px] text-slate-600 dark:text-slate-400">
                                Dict: {c.publicDictionaryDisplay ? 'Yes' : 'No'} · Play: {c.publicAudioPlayback ? 'Yes' : 'No'} · Train: {c.aiModelTraining ? 'Yes' : 'No'} · Export: {c.datasetExportRedistribution ? 'Yes' : 'No'}
                              </td>
                              <td className="py-3 px-4 capitalize">{c.status.replace(/_/g, ' ')}</td>
                              <td className="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
                                <button
                                  onClick={() => handleContributionStatus(c.id, 'approved')}
                                  className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold text-[11px]"
                                >
                                  Approve
                                </button>
                                <button
                                  onClick={() => handleContributionStatus(c.id, 'needs_correction')}
                                  className="px-2.5 py-1 rounded-lg border border-amber-300 text-amber-700 dark:text-amber-400 font-semibold text-[11px]"
                                >
                                  Needs fix
                                </button>
                                <button
                                  onClick={() => handleContributionStatus(c.id, 'rejected')}
                                  className="px-2.5 py-1 rounded-lg border border-rose-300 text-rose-600 font-semibold text-[11px]"
                                >
                                  Reject
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* CENTRALIZED VOICE DATA ENGINE */}
                {activeSection === 'voice_engine' && (
                  <VoiceEngineStudioPanel
                    onNotify={(msg, isErr) => showToast(msg, isErr ? 'error' : 'success')}
                  />
                )}

                {/* 11. ADMIN SETTINGS */}
                {activeSection === 'admin' && (
                  <div className="space-y-6">
                    <div>
                      <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
                        Admin Settings & RBAC
                      </h2>
                      <p className="text-xs text-slate-500">
                        Manage server-enforced roles, review external compute/storage readiness, and inspect PostgreSQL audit logs.
                      </p>
                    </div>

                    {/* Integration Readiness */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1">
                        <div className="font-semibold text-slate-900 dark:text-white">Private Object Storage (S3)</div>
                        <div className="text-slate-600 dark:text-slate-400">{overview?.adapters?.storage?.status || 'setup_required'}</div>
                        <p className="text-[11px] text-slate-500">{overview?.adapters?.storage?.message}</p>
                      </div>
                      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1">
                        <div className="font-semibold text-slate-900 dark:text-white">PyTorch Training Worker</div>
                        <div className="text-slate-600 dark:text-slate-400">{overview?.adapters?.trainingWorker?.status || 'setup_required'}</div>
                        <p className="text-[11px] text-slate-500">{overview?.adapters?.trainingWorker?.message}</p>
                      </div>
                      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1">
                        <div className="font-semibold text-slate-900 dark:text-white">PostgreSQL & Google Auth</div>
                        <div className="text-emerald-700 dark:text-emerald-400 font-semibold">Connected</div>
                        <p className="text-[11px] text-slate-500">21 relational tables active with server-side ID token verification.</p>
                      </div>
                    </div>

                    {/* RBAC Users Table */}
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                      <div className="px-5 py-3 border-b border-slate-100 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white">
                        Role-based access control ({availableRoles.length} roles)
                      </div>
                      <table className="w-full text-xs text-left">
                        <thead>
                          <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500">
                            <th className="py-2.5 px-4 font-semibold">User</th>
                            <th className="py-2.5 px-4 font-semibold">Roles</th>
                            <th className="py-2.5 px-4 font-semibold text-right">Grant Role</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {adminUsers.length === 0 ? (
                            <tr>
                              <td colSpan={3} className="p-6 text-center text-slate-500">
                                Sign in with Google to register the first user account.
                              </td>
                            </tr>
                          ) : (
                            adminUsers.map(u => (
                              <tr key={u.id}>
                                <td className="py-3 px-4">
                                  <div className="font-semibold text-slate-900 dark:text-white">{u.displayName}</div>
                                  <div className="text-[11px] text-slate-500">{u.email}</div>
                                </td>
                                <td className="py-3 px-4 text-slate-600 dark:text-slate-400">
                                  {(u.roles || []).join(', ')}
                                </td>
                                <td className="py-3 px-4 text-right">
                                  <select
                                    defaultValue=""
                                    onChange={e => {
                                      if (e.target.value) handleGrantRole(u.id, e.target.value);
                                      e.target.value = '';
                                    }}
                                    className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                                  >
                                    <option value="">Assign role...</option>
                                    {availableRoles.map(r => (
                                      <option key={r} value={r}>{r.replace(/_/g, ' ')}</option>
                                    ))}
                                  </select>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>

                    {/* Audit Trail */}
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2">
                      <div className="text-xs font-semibold text-slate-900 dark:text-white">Security & governance audit trail</div>
                      <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto text-xs">
                        {auditData.auditLogs.map(log => (
                          <div key={log.id} className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                            <div>
                              <span className="font-mono text-indigo-600 dark:text-indigo-400 mr-2">{log.action}</span>
                              <span className="text-slate-700 dark:text-slate-300">{log.details}</span>
                            </div>
                            <span className="text-[11px] font-mono text-slate-500 shrink-0 tabular-nums">
                              {new Date(log.createdAt).toLocaleString()}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
