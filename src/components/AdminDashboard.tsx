/**
 * SAYOL AI – Administrator Dashboard & AI Training Control Center
 * Manages the complete approval workflow:
 * User submission -> Auto validation -> Duplicate detection -> Audio QA -> Approval -> Training dataset export.
 */

import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Play,
  Pause,
  Layers,
  Database,
  Cpu,
  Activity,
  History,
  FileDown,
  Volume2,
  Sparkles,
  Search,
  Filter,
  CheckSquare,
  Square,
  RefreshCw,
  PlusCircle,
  BarChart3,
  Users,
  Banknote,
  Upload,
} from 'lucide-react';
import {
  User,
  Submission,
  DatasetVersion,
  ModelRegistryItem,
  TrainingJob,
  AuditLog,
} from '../types';
import { audioSynthesizer } from '../utils/audioSynthesizer';
import { AdminApiOpsPanel } from './AdminApiOpsPanel';
import { AdminRewardsConsole } from './rewards/AdminRewardsConsole';
import { AdminUploadHub } from './AdminUploadHub';
import { AdminFeedbackModerationPanel } from './phase5/HistorySettingsTab';

interface AdminDashboardProps {
  currentUser: User;
  onRefreshData?: () => void;
  onOpenDeveloperPortal?: () => void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  currentUser,
  onRefreshData,
  onOpenDeveloperPortal,
}) => {
  const [activeAdminTab, setActiveAdminTab] = useState<
    'analytics' | 'reviews' | 'moderation' | 'rewards' | 'dictionary' | 'datasets' | 'training' | 'audit' | 'knowledge' | 'upload'
  >('reviews');

  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [analytics, setAnalytics] = useState<any>(null);
  const [datasets, setDatasets] = useState<DatasetVersion[]>([]);
  const [models, setModels] = useState<ModelRegistryItem[]>([]);
  const [trainingJobs, setTrainingJobs] = useState<TrainingJob[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(false);

  // Knowledge Engine State
  const [knowledgeData, setKnowledgeData] = useState<any>(null);
  const [knowledgeLoading, setKnowledgeLoading] = useState(false);
  const [knowledgeStatusMsg, setKnowledgeStatusMsg] = useState<string | null>(null);

  // Review & Modal States
  const [selectedSubmission, setSelectedSubmission] = useState<Submission | null>(null);
  const [reviewComment, setReviewComment] = useState('');
  const [isEditMode, setIsEditMode] = useState(false);
  const [editForm, setEditForm] = useState<any>({});
  const [selectedSubIds, setSelectedSubIds] = useState<string[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // New Dataset / Job Modals
  const [showNewDatasetModal, setShowNewDatasetModal] = useState(false);
  const [newDatasetName, setNewDatasetName] = useState('');
  const [newDatasetTask, setNewDatasetTask] = useState<'TTS' | 'STT' | 'MT_TRANSLATION'>('TTS');

  const [showNewJobModal, setShowNewJobModal] = useState(false);
  const [newJobTask, setNewJobTask] = useState<'TTS' | 'STT' | 'Translation'>('TTS');
  const [newJobEpochs, setNewJobEpochs] = useState(50);

  const fetchAdminData = async () => {
    try {
      setLoading(true);
      const [subRes, anaRes, dsRes, mdlRes, jobRes, logRes, knRes] = await Promise.all([
        fetch('/api/contributions'),
        fetch('/api/admin/analytics'),
        fetch('/api/admin/datasets'),
        fetch('/api/admin/models'),
        fetch('/api/admin/training/jobs'),
        fetch('/api/admin/audit-logs'),
        fetch('/api/v1/admin/knowledge/config'),
      ]);

      const subData = await subRes.json();
      const anaData = await anaRes.json();
      const dsData = await dsRes.json();
      const mdlData = await mdlRes.json();
      const jobData = await jobRes.json();
      const logData = await logRes.json();
      const knData = await knRes.json();

      setSubmissions(subData.submissions || []);
      setAnalytics(anaData);
      setDatasets(dsData.datasets || []);
      setModels(mdlData.models || []);
      setTrainingJobs(jobData.jobs || []);
      setAuditLogs(logData.logs || []);
      setKnowledgeData(knData);
    } catch (e) {
      console.error('Admin fetch error:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAdminData();
  }, []);

  // Handle single review action
  const handleReviewAction = async (action: 'approve' | 'reject' | 'changes_requested') => {
    if (!selectedSubmission) return;

    try {
      const res = await fetch('/api/admin/reviews/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          submissionId: selectedSubmission.id,
          action,
          comment: reviewComment,
          reviewer: {
            id: currentUser.id,
            name: currentUser.name,
            role: currentUser.role,
          },
        }),
      });

      const data = await res.json();
      if (data.success) {
        setSelectedSubmission(null);
        setReviewComment('');
        fetchAdminData();
        if (onRefreshData) onRefreshData();
      }
    } catch (e) {
      console.error('Review action error:', e);
    }
  };

  const handleSaveEdit = async () => {
    if (!selectedSubmission) return;
    try {
      const res = await fetch('/api/admin/submissions/edit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          submissionId: selectedSubmission.id,
          updatedPayload: editForm,
          reviewer: {
            id: currentUser.id,
            name: currentUser.name,
            role: currentUser.role,
          },
        }),
      });
      const data = await res.json();
      if (data.success) {
        setSelectedSubmission(data.submission);
        setIsEditMode(false);
        fetchAdminData();
      }
    } catch (e) {
      console.error('Save edit error:', e);
    }
  };

  const handleDeleteSubmission = async (id: string) => {
    if (!confirm('Are you sure you want to permanently remove this submission?')) return;
    try {
      const res = await fetch(`/api/admin/submissions/${id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (data.success) {
        setSelectedSubmission(null);
        fetchAdminData();
      }
    } catch (e) {
      console.error('Delete error:', e);
    }
  };

  // Bulk actions
  const handleBulkAction = async (action: 'approve' | 'reject') => {
    if (!selectedSubIds.length) return;

    try {
      const res = await fetch('/api/admin/bulk-action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          submissionIds: selectedSubIds,
          action,
          comment: `Admin batch decision by ${currentUser.name}`,
        }),
      });

      const data = await res.json();
      if (data.success) {
        setSelectedSubIds([]);
        fetchAdminData();
      }
    } catch (e) {
      console.error('Bulk error:', e);
    }
  };

  const handleCreateDataset = async () => {
    try {
      const res = await fetch('/api/admin/datasets/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newDatasetName,
          taskType: newDatasetTask,
          license: 'CC-BY-4.0',
        }),
      });
      const data = await res.json();
      if (data.success) {
        setShowNewDatasetModal(false);
        setNewDatasetName('');
        fetchAdminData();
      }
    } catch (e) {
      console.error('Dataset create error:', e);
    }
  };

  const handleStartTrainingJob = async () => {
    try {
      const res = await fetch('/api/admin/training/jobs/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          taskType: newJobTask,
          datasetId: datasets[0]?.id,
          epochs: newJobEpochs,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setShowNewJobModal(false);
        fetchAdminData();
      }
    } catch (e) {
      console.error('Job start error:', e);
    }
  };

  const handleAdvanceTrainingJob = async (jobId: string) => {
    try {
      await fetch(`/api/admin/training/jobs/${jobId}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'advance' }),
      });
      fetchAdminData();
    } catch (e) {
      console.error('Advance error:', e);
    }
  };

  const handleToggleGrounding = async (featureKey: string) => {
    if (!knowledgeData?.config?.enabledFeatures) return;
    const currentVal = knowledgeData.config.enabledFeatures[featureKey];
    const updatedFeatures = {
      ...knowledgeData.config.enabledFeatures,
      [featureKey]: !currentVal,
    };

    try {
      const res = await fetch('/api/v1/admin/knowledge/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabledFeatures: updatedFeatures }),
      });
      const data = await res.json();
      if (data.success) {
        setKnowledgeData((prev: any) => ({ ...prev, config: data.config }));
      }
    } catch (e) {
      console.error('Update grounding toggle error:', e);
    }
  };

  const handleRollbackSnapshot = async (targetVersion: string) => {
    try {
      setKnowledgeLoading(true);
      const res = await fetch('/api/v1/admin/knowledge/rollback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetVersion }),
      });
      const data = await res.json();
      if (data.success) {
        setKnowledgeStatusMsg(`Rolled back active dictionary knowledge to ${targetVersion}`);
        setTimeout(() => setKnowledgeStatusMsg(null), 4000);
        fetchAdminData();
      }
    } catch (e) {
      console.error('Rollback error:', e);
    } finally {
      setKnowledgeLoading(false);
    }
  };

  const handleResolveFeedback = async (feedbackId: string, status: 'accepted' | 'dismissed') => {
    try {
      const res = await fetch(`/api/v1/admin/knowledge/feedback/${feedbackId}/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      const data = await res.json();
      if (data.success) {
        setKnowledgeStatusMsg(`Feedback report marked as ${status} by ${currentUser.name}.`);
        setTimeout(() => setKnowledgeStatusMsg(null), 4000);
        fetchAdminData();
      }
    } catch (e) {
      console.error('Resolve feedback error:', e);
    }
  };

  // Filter Submissions
  const filteredSubmissions = submissions.filter(s => {
    if (statusFilter !== 'all' && s.status !== statusFilter) return false;
    if (typeFilter !== 'all' && s.type !== typeFilter) return false;
    if (!searchQuery.trim()) return true;

    const q = searchQuery.toLowerCase().trim();
    return (
      s.title.toLowerCase().includes(q) ||
      s.contributor.name.toLowerCase().includes(q) ||
      (s.payload.romanized && s.payload.romanized.toLowerCase().includes(q)) ||
      (s.payload.english && s.payload.english.toLowerCase().includes(q)) ||
      (s.payload.meiteiMayek && s.payload.meiteiMayek.includes(q))
    );
  });

  const toggleSelectSub = (id: string) => {
    setSelectedSubIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 space-y-8">
      {/* Top Header */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#DDF2FF] dark:bg-[#172A44] text-[#142333] dark:text-[#5EC8FF] text-xs font-semibold mb-2">
            <ShieldCheck size={14} />
            <span>Administrator & Model Governance Console</span>
          </div>
          <h1 className="text-3xl font-extrabold text-[#142333] dark:text-[#F0F8FF]">
            Sayol AI Control Center
          </h1>
          <p className="text-xs text-[#4D657C] dark:text-[#8FB0CE]">
            Review submissions, inspect audio quality, generate versioned datasets, and train AI models.
          </p>
        </div>

        {/* Tab Switcher Pills */}
        <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-[#EBF6FE] dark:bg-[#0F1B2E] rounded-2xl border border-[#D4EAF8] dark:border-[#213652]">
          {[
            { id: 'reviews', label: 'Review Queue', icon: CheckCircle2 },
            { id: 'moderation', label: 'Moderation & Feedback', icon: ShieldCheck },
            { id: 'upload', label: 'Upload Hub', icon: Upload },
            { id: 'rewards', label: 'Rewards & Payouts', icon: Banknote },
            { id: 'analytics', label: 'Analytics', icon: BarChart3 },
            { id: 'knowledge', label: 'Knowledge Engine', icon: Sparkles },
            { id: 'datasets', label: 'Datasets', icon: Database },
            { id: 'training', label: 'AI Training', icon: Cpu },
            { id: 'audit', label: 'Audit Logs', icon: History },
          ].map(tab => {
            const Icon = tab.icon;
            const isActive = activeAdminTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveAdminTab(tab.id as any)}
                className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all ${
                  isActive
                    ? 'bg-white dark:bg-[#142238] text-[#142333] dark:text-[#F0F8FF] shadow-xs'
                    : 'text-[#4D657C] dark:text-[#8FB0CE] hover:bg-[#DCF0FD]'
                }`}
              >
                <Icon size={14} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* UPLOAD HUB TAB */}
      {activeAdminTab === 'upload' && (
        <AdminUploadHub
          defaultSpeakerName={currentUser.name}
          onUploaded={() => {
            fetchAdminData();
            if (onRefreshData) onRefreshData();
          }}
        />
      )}

      {/* 1. REVIEW QUEUE TAB */}
      {activeAdminTab === 'reviews' && (
        <div className="space-y-6">
          {/* Controls & Bulk Actions Bar */}
          <div className="glass-card rounded-2xl p-4 border border-[#D4EAF8] dark:border-[#213652] space-y-4">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="relative flex-1 w-full">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#768EA4]" size={16} />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Filter submissions by title, contributor, word or Meitei Mayek..."
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652] text-xs text-[#142333] dark:text-[#F0F8FF]"
                />
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                <select
                  value={statusFilter}
                  onChange={e => setStatusFilter(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-white dark:bg-[#142238] border border-[#D4EAF8] dark:border-[#213652] text-xs font-semibold text-[#142333] dark:text-[#F0F8FF]"
                >
                  <option value="all">All Statuses</option>
                  <option value="pending">Pending</option>
                  <option value="under_review">Under Review</option>
                  <option value="changes_requested">Changes Requested</option>
                  <option value="approved">Approved</option>
                  <option value="rejected">Rejected</option>
                </select>

                <select
                  value={typeFilter}
                  onChange={e => setTypeFilter(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-white dark:bg-[#142238] border border-[#D4EAF8] dark:border-[#213652] text-xs font-semibold text-[#142333] dark:text-[#F0F8FF]"
                >
                  <option value="all">All Types</option>
                  <option value="word">Words</option>
                  <option value="sentence">Sentences</option>
                  <option value="phrase">Phrases</option>
                  <option value="audio">Audio Clips</option>
                </select>
              </div>
            </div>

            {/* Bulk Selection Bar */}
            {selectedSubIds.length > 0 && (
              <div className="p-3 rounded-xl bg-[#DDF2FF] dark:bg-[#172A44] flex items-center justify-between text-xs font-bold text-[#142333] dark:text-[#5EC8FF]">
                <span>{selectedSubIds.length} submissions selected for bulk moderation</span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleBulkAction('approve')}
                    className="px-3 py-1.5 rounded-lg bg-[#3BB273] text-white hover:bg-[#349e66]"
                  >
                    Bulk Approve
                  </button>
                  <button
                    onClick={() => handleBulkAction('reject')}
                    className="px-3 py-1.5 rounded-lg bg-[#E25D5D] text-white hover:bg-[#cc4949]"
                  >
                    Bulk Reject
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Submissions Table / Queue */}
          <div className="glass-panel rounded-3xl border border-[#D4EAF8] dark:border-[#213652] overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#EBF6FE] dark:bg-[#0F1B2E] border-b border-[#D4EAF8] dark:border-[#213652] text-[#4D657C] dark:text-[#8FB0CE]">
                    <th className="p-4 w-10">
                      <button
                        onClick={() => {
                          if (selectedSubIds.length === filteredSubmissions.length) {
                            setSelectedSubIds([]);
                          } else {
                            setSelectedSubIds(filteredSubmissions.map(s => s.id));
                          }
                        }}
                      >
                        {selectedSubIds.length > 0 && selectedSubIds.length === filteredSubmissions.length ? (
                          <CheckSquare size={16} />
                        ) : (
                          <Square size={16} />
                        )}
                      </button>
                    </th>
                    <th className="p-4 font-bold uppercase text-[10px]">Type</th>
                    <th className="p-4 font-bold uppercase text-[10px]">Submission Title & Content</th>
                    <th className="p-4 font-bold uppercase text-[10px]">Meitei Mayek</th>
                    <th className="p-4 font-bold uppercase text-[10px]">Contributor</th>
                    <th className="p-4 font-bold uppercase text-[10px]">Duplicate Check</th>
                    <th className="p-4 font-bold uppercase text-[10px]">Audio QA</th>
                    <th className="p-4 font-bold uppercase text-[10px]">Status</th>
                    <th className="p-4 font-bold uppercase text-[10px] text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6F3FC] dark:divide-[#213652]">
                  {filteredSubmissions.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="p-12 text-center text-[#768EA4]">
                        No submissions match the current filter criteria.
                      </td>
                    </tr>
                  ) : (
                    filteredSubmissions.map(sub => {
                      const isSelected = selectedSubIds.includes(sub.id);
                      return (
                        <tr
                          key={sub.id}
                          className="hover:bg-[#F2FAFF] dark:hover:bg-[#111F33] transition-colors"
                        >
                          <td className="p-4">
                            <button onClick={() => toggleSelectSub(sub.id)}>
                              {isSelected ? (
                                <CheckSquare size={16} className="text-[#3BB273]" />
                              ) : (
                                <Square size={16} className="text-[#768EA4]" />
                              )}
                            </button>
                          </td>
                          <td className="p-4">
                            <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded-full bg-[#EBF6FE] dark:bg-[#142238] text-[#4D657C] dark:text-[#8FB0CE]">
                              {sub.type}
                            </span>
                          </td>
                          <td className="p-4 max-w-xs">
                            <div className="font-bold text-[#142333] dark:text-[#F0F8FF] truncate">
                              {sub.title}
                            </div>
                            <div className="text-[11px] text-[#768EA4] truncate">
                              {sub.payload.english || sub.payload.meaning || sub.payload.romanized}
                            </div>
                          </td>
                          <td className="p-4">
                            <span className="font-meetei font-bold text-sm text-[#142333] dark:text-[#F0F8FF]">
                              {sub.payload.meiteiMayek || '—'}
                            </span>
                          </td>
                          <td className="p-4">
                            <div className="font-medium text-[#142333] dark:text-[#F0F8FF]">
                              {sub.contributor.name}
                            </div>
                            <div className="text-[10px] text-[#768EA4]">{sub.payload.dialect?.split(' ')[0]}</div>
                          </td>
                          <td className="p-4">
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              sub.qualityReport.duplicateScore > 0.8
                                ? 'bg-[#E25D5D]/20 text-[#E25D5D]'
                                : sub.qualityReport.duplicateScore > 0.4
                                ? 'bg-[#F4B740]/20 text-[#b5801c]'
                                : 'bg-[#3BB273]/20 text-[#3BB273]'
                            }`}>
                              {(sub.qualityReport.duplicateScore * 100).toFixed(0)}% Match
                            </span>
                          </td>
                          <td className="p-4">
                            {sub.type === 'audio' || sub.payload.audioUrl ? (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#3BB273]/20 text-[#3BB273]">
                                {sub.qualityReport.audioQualityScore || 92}/100
                              </span>
                            ) : (
                              <span className="text-[10px] text-[#768EA4]">N/A (Text)</span>
                            )}
                          </td>
                          <td className="p-4">
                            <span className={`text-[10px] uppercase font-bold px-2 py-0.5 rounded-full ${
                              sub.status === 'approved' ? 'bg-[#3BB273]/20 text-[#3BB273]' :
                              sub.status === 'pending' ? 'bg-[#F4B740]/20 text-[#b5801c]' :
                              sub.status === 'under_review' ? 'bg-[#4F8EF7]/20 text-[#4F8EF7]' :
                              sub.status === 'changes_requested' ? 'bg-[#E25D5D]/20 text-[#E25D5D]' :
                              'bg-gray-100 text-gray-700'
                            }`}>
                              {sub.status}
                            </span>
                          </td>
                          <td className="p-4 text-right">
                            <button
                              onClick={() => {
                                setSelectedSubmission(sub);
                                setReviewComment('');
                                setIsEditMode(false);
                                setEditForm({ ...sub.payload });
                              }}
                              className="px-3 py-1.5 rounded-xl bg-[#DDF2FF] hover:bg-[#CBEAFF] text-[#142333] font-bold text-[11px] transition-transform active:scale-95"
                            >
                              Review
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 2. ANALYTICS TAB */}
      {activeAdminTab === 'analytics' && analytics && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="glass-card p-5 rounded-2xl border border-[#D4EAF8] dark:border-[#213652]">
              <span className="text-xs text-[#768EA4] block">Verified Dictionary</span>
              <span className="text-3xl font-black text-[#142333] dark:text-[#F0F8FF]">
                {analytics.metrics.totalWords}
              </span>
              <span className="text-[10px] text-[#3BB273] block mt-1">+12% this month</span>
            </div>
            <div className="glass-card p-5 rounded-2xl border border-[#D4EAF8] dark:border-[#213652]">
              <span className="text-xs text-[#768EA4] block">Acoustic Audio Corpus</span>
              <span className="text-3xl font-black text-[#142333] dark:text-[#5EC8FF]">
                {analytics.metrics.totalAudioHours} hrs
              </span>
              <span className="text-[10px] text-[#4D657C] block mt-1">48 kHz Studio Matched</span>
            </div>
            <div className="glass-card p-5 rounded-2xl border border-[#D4EAF8] dark:border-[#213652]">
              <span className="text-xs text-[#768EA4] block">Pending Moderation</span>
              <span className="text-3xl font-black text-[#F4B740]">
                {analytics.metrics.pendingSubmissions}
              </span>
              <span className="text-[10px] text-[#768EA4] block mt-1">Average QA latency 4 hrs</span>
            </div>
            <div className="glass-card p-5 rounded-2xl border border-[#D4EAF8] dark:border-[#213652]">
              <span className="text-xs text-[#768EA4] block">Deployed Models</span>
              <span className="text-3xl font-black text-[#4F8EF7]">
                {analytics.metrics.activeModelsCount}
              </span>
              <span className="text-[10px] text-[#4F8EF7] block mt-1">TTS, STT, Transformer</span>
            </div>
          </div>

          {/* Dialect Distribution */}
          <div className="glass-panel p-6 rounded-3xl border border-[#D4EAF8] dark:border-[#213652] space-y-4">
            <h3 className="text-sm font-bold text-[#142333] dark:text-[#F0F8FF]">
              Corpus Dialect Balance & Representation
            </h3>
            <div className="space-y-3">
              {analytics.dialectDistribution.map((d: any) => (
                <div key={d.name} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-semibold text-[#142333] dark:text-[#F0F8FF]">{d.name}</span>
                    <span className="text-[#768EA4]">{d.count} samples ({d.percentage}%)</span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-[#EBF6FE] dark:bg-[#142238] overflow-hidden">
                    <div
                      className="h-full bg-[#49B5FF] rounded-full"
                      style={{ width: `${d.percentage}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 3. DATASETS TAB */}
      {activeAdminTab === 'datasets' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-xl font-extrabold text-[#142333] dark:text-[#F0F8FF]">
                Versioned Manipuri Training Datasets
              </h2>
              <p className="text-xs text-[#768EA4]">
                Speaker-separated, balanced training / validation / test splits for TTS, STT and NMT.
              </p>
            </div>
            <button
              onClick={() => setShowNewDatasetModal(true)}
              className="px-4 py-2.5 rounded-xl bg-[#DDF2FF] hover:bg-[#CBEAFF] text-[#142333] font-bold text-xs flex items-center gap-2 shadow-xs"
            >
              <PlusCircle size={16} />
              <span>Snapshot New Dataset</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {datasets.map(ds => (
              <div
                key={ds.id}
                className="glass-card rounded-2xl p-6 border border-[#D4EAF8] dark:border-[#213652] space-y-4 flex flex-col justify-between"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded-full bg-[#DDF2FF] dark:bg-[#172A44] text-[#142333] dark:text-[#5EC8FF]">
                      {ds.taskType} • {ds.version}
                    </span>
                    <span className="text-xs font-semibold text-[#3BB273]">{ds.license}</span>
                  </div>
                  <h3 className="text-base font-bold text-[#142333] dark:text-[#F0F8FF] truncate">
                    {ds.name}
                  </h3>
                  <p className="text-xs text-[#4D657C] dark:text-[#8FB0CE] line-clamp-2">
                    {ds.description}
                  </p>
                </div>

                <div className="space-y-3 pt-2 border-t border-[#E6F3FC] dark:border-[#213652] text-xs">
                  <div className="grid grid-cols-2 gap-2">
                    <div className="p-2.5 rounded-xl bg-[#F2FAFF] dark:bg-[#0F1B2E]">
                      <span className="text-[10px] text-[#768EA4] block">Total Samples</span>
                      <span className="font-bold text-[#142333] dark:text-[#F0F8FF]">
                        {ds.totalSamples.toLocaleString()}
                      </span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-[#F2FAFF] dark:bg-[#0F1B2E]">
                      <span className="text-[10px] text-[#768EA4] block">Audio Length</span>
                      <span className="font-bold text-[#142333] dark:text-[#F0F8FF]">
                        {ds.totalAudioHours} hrs
                      </span>
                    </div>
                  </div>

                  <div className="text-[11px] text-[#768EA4]">
                    Split: <span className="font-semibold text-[#142333] dark:text-[#F0F8FF]">Train {ds.split.train}</span> •{' '}
                    <span>Val {ds.split.val}</span> • <span>Test {ds.split.test}</span>
                  </div>

                  <button
                    onClick={() => alert(`Exporting ${ds.name} in ${ds.format} format archive...`)}
                    className="w-full py-2.5 rounded-xl bg-white dark:bg-[#142238] border border-[#D4EAF8] dark:border-[#213652] text-xs font-bold text-[#142333] dark:text-[#F0F8FF] hover:bg-[#EBF6FE] flex items-center justify-center gap-1.5"
                  >
                    <FileDown size={14} />
                    <span>Export Archive ({ds.format})</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4. AI TRAINING TAB */}
      {activeAdminTab === 'training' && (
        <div className="space-y-8">
          {/* Models Registry */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xl font-extrabold text-[#142333] dark:text-[#F0F8FF]">
                  Production Models Registry
                </h2>
                <p className="text-xs text-[#768EA4]">
                  Active Manipuri TTS, STT and NMT checkpoints.
                </p>
              </div>
              <button
                onClick={() => setShowNewJobModal(true)}
                className="px-4 py-2.5 rounded-xl bg-[#DDF2FF] hover:bg-[#CBEAFF] text-[#142333] font-bold text-xs flex items-center gap-2 shadow-xs"
              >
                <Cpu size={16} />
                <span>Launch Training Job</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {models.map(m => (
                <div key={m.id} className="glass-card rounded-2xl p-5 border border-[#D4EAF8] dark:border-[#213652] space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded-full bg-[#3BB273]/20 text-[#3BB273]">
                      {m.status}
                    </span>
                    <span className="text-xs text-[#768EA4]">v{m.version}</span>
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-[#142333] dark:text-[#F0F8FF]">{m.name}</h3>
                    <p className="text-xs text-[#768EA4] mt-0.5">{m.architecture}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-[#F2FAFF] dark:bg-[#0F1B2E] space-y-1 text-xs">
                    {m.metrics.wer && <div>WER: <span className="font-bold text-[#142333] dark:text-[#F0F8FF]">{m.metrics.wer}%</span></div>}
                    {m.metrics.mos && <div>MOS: <span className="font-bold text-[#142333] dark:text-[#F0F8FF]">{m.metrics.mos} / 5.0</span></div>}
                    {m.metrics.bleu && <div>BLEU: <span className="font-bold text-[#142333] dark:text-[#F0F8FF]">{m.metrics.bleu}</span></div>}
                    {m.metrics.latencyMs && <div className="text-[10px] text-[#768EA4]">Latency: {m.metrics.latencyMs}ms</div>}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Active Training Jobs Monitor */}
          <div className="glass-panel rounded-3xl p-6 md:p-8 border border-[#D4EAF8] dark:border-[#213652] space-y-6">
            <h3 className="text-base font-bold text-[#142333] dark:text-[#F0F8FF] flex items-center gap-2">
              <Activity size={18} className="text-[#3BB273]" />
              Training & Fine-Tuning Pipeline Monitor
            </h3>

            <div className="space-y-6">
              {trainingJobs.map(job => (
                <div key={job.id} className="p-5 rounded-2xl bg-white dark:bg-[#0F1B2E] border border-[#E1F1FC] dark:border-[#213652] space-y-4">
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className={`text-[10px] uppercase font-bold px-2 py-0.5 rounded-full ${
                          job.status === 'running' ? 'bg-[#3BB273]/20 text-[#3BB273] animate-pulse' :
                          job.status === 'completed' ? 'bg-[#4F8EF7]/20 text-[#4F8EF7]' :
                          'bg-gray-100 text-gray-700'
                        }`}>
                          {job.status}
                        </span>
                        <h4 className="text-sm font-bold text-[#142333] dark:text-[#F0F8FF]">{job.name}</h4>
                      </div>
                      <p className="text-xs text-[#768EA4] mt-1">Dataset: {job.datasetName} • Epoch {job.currentEpoch}/{job.epochs}</p>
                    </div>

                    <div className="flex items-center gap-2">
                      {job.status === 'running' && (
                        <button
                          onClick={() => handleAdvanceTrainingJob(job.id)}
                          className="px-3 py-1.5 rounded-xl bg-[#DDF2FF] hover:bg-[#CBEAFF] text-[#142333] font-bold text-xs shadow-xs"
                        >
                          Step Epoch Forward
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Epoch Progress Bar */}
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs text-[#768EA4]">
                      <span>Progress: {((job.currentEpoch / job.epochs) * 100).toFixed(0)}%</span>
                      <span>Current Loss: {job.currentLoss.toFixed(4)} ({job.targetMetricName}: {job.currentMetricValue})</span>
                    </div>
                    <div className="w-full h-2.5 rounded-full bg-[#EBF6FE] dark:bg-[#142238] overflow-hidden">
                      <div
                        className="h-full bg-[#3BB273] rounded-full transition-all duration-300"
                        style={{ width: `${(job.currentEpoch / job.epochs) * 100}%` }}
                      />
                    </div>
                  </div>

                  {/* Terminal Log Console */}
                  <div className="p-3 rounded-xl bg-[#0B1422] text-[#B3E1FF] font-mono text-[11px] space-y-1 max-h-32 overflow-y-auto">
                    {job.logs.map((log, lIdx) => (
                      <div key={lIdx}>{log}</div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 5. AUDIT LOGS TAB */}
      {activeAdminTab === 'audit' && (
        <div className="glass-panel rounded-3xl p-6 md:p-8 border border-[#D4EAF8] dark:border-[#213652] space-y-4">
          <h2 className="text-xl font-extrabold text-[#142333] dark:text-[#F0F8FF]">Security & Governance Audit Trail</h2>
          <div className="divide-y divide-[#E6F3FC] dark:divide-[#213652]">
            {auditLogs.map(log => (
              <div key={log.id} className="py-3 flex items-center justify-between text-xs">
                <div>
                  <div className="font-bold text-[#142333] dark:text-[#F0F8FF]">
                    <span className="font-mono text-[#4F8EF7] mr-2">[{log.action}]</span>
                    {log.details}
                  </div>
                  <div className="text-[10px] text-[#768EA4] mt-0.5">
                    By {log.userName} • IP {log.ip} • Entity: {log.entityType} ({log.entityId})
                  </div>
                </div>
                <span className="text-[10px] text-[#768EA4]">
                  {new Date(log.timestamp).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 6. KNOWLEDGE ENGINE & VERSIONING TAB */}
      {activeAdminTab === 'knowledge' && (
        <div className="space-y-6">
          {knowledgeStatusMsg && (
            <div className="p-4 rounded-2xl bg-[#DDF2FF] dark:bg-[#172A44] border border-[#3BB273] text-xs font-bold text-[#142333] dark:text-[#F0F8FF] flex items-center gap-2 animate-fade-in">
              <CheckCircle2 size={16} className="text-[#3BB273]" />
              <span>{knowledgeStatusMsg}</span>
            </div>
          )}

          {/* Top Engine Overview */}
          <div className="glass-panel rounded-3xl p-6 md:p-8 border border-[#D4EAF8] dark:border-[#213652] space-y-4">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#3BB273] animate-pulse" />
                  <span className="text-[10px] uppercase font-bold tracking-wider text-[#3BB273]">
                    Active Central Ground Truth
                  </span>
                </div>
                <h2 className="text-xl font-extrabold text-[#142333] dark:text-[#F0F8FF] mt-1">
                  Centralized Manipuri Knowledge Engine
                </h2>
                <p className="text-xs text-[#4D657C] dark:text-[#8FB0CE]">
                  All user-facing AI features query this verified dictionary knowledge base before generating responses.
                </p>
              </div>
              <span className="text-xs font-bold px-3 py-1.5 rounded-xl bg-[#DDF2FF] dark:bg-[#172A44] text-[#142333] dark:text-[#5EC8FF] border border-[#49B5FF]">
                Lexicon: {knowledgeData?.activeVersion || 'DICT-v2.1.0'}
              </span>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-2">
              <div className="p-4 rounded-2xl bg-[#F2FAFF] dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652]">
                <div className="text-[10px] uppercase font-bold text-[#768EA4]">Grounding Invocations</div>
                <div className="text-2xl font-black text-[#142333] dark:text-[#F0F8FF] mt-1">
                  {knowledgeData?.metrics?.totalGroundingQueries?.toLocaleString() || '1,482'}
                </div>
                <div className="text-[10px] text-[#3BB273] mt-0.5">Live API throughput</div>
              </div>
              <div className="p-4 rounded-2xl bg-[#F2FAFF] dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652]">
                <div className="text-[10px] uppercase font-bold text-[#768EA4]">Lexical Hit Ratio</div>
                <div className="text-2xl font-black text-[#3BB273] mt-1">94.8%</div>
                <div className="text-[10px] text-[#768EA4] mt-0.5">&lt;12ms verified lookup</div>
              </div>
              <div className="p-4 rounded-2xl bg-[#F2FAFF] dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652]">
                <div className="text-[10px] uppercase font-bold text-[#768EA4]">Verified Words</div>
                <div className="text-2xl font-black text-[#142333] dark:text-[#F0F8FF] mt-1">
                  {knowledgeData?.verifiedWordsCount ?? 8}
                </div>
                <div className="text-[10px] text-[#768EA4] mt-0.5">Dual-script indexing</div>
              </div>
              <div className="p-4 rounded-2xl bg-[#F2FAFF] dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652]">
                <div className="text-[10px] uppercase font-bold text-[#768EA4]">Anomaly Reports</div>
                <div className="text-2xl font-black text-[#F4B740] mt-1">
                  {(knowledgeData?.feedbacks || []).filter((f: any) => f.status === 'pending').length}
                </div>
                <div className="text-[10px] text-[#768EA4] mt-0.5">Pending linguist audit</div>
              </div>
            </div>
          </div>

          {/* AI Feature Grounding Matrix */}
          <div className="glass-panel rounded-3xl p-6 md:p-8 border border-[#D4EAF8] dark:border-[#213652] space-y-4">
            <h3 className="text-base font-bold text-[#142333] dark:text-[#F0F8FF] flex items-center gap-2">
              <Sparkles size={18} className="text-[#3BB273]" />
              AI Feature Grounding Enforcement Matrix
            </h3>
            <p className="text-xs text-[#4D657C] dark:text-[#8FB0CE]">
              Enforce strict dictionary lookup before generative completion so unverified suggestions are never labeled as verified.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pt-2">
              {[
                { key: 'chatbot', label: 'AI Chatbot', desc: 'Retrieves verified definitions and Meitei Mayek citations prior to answering.' },
                { key: 'english_to_manipuri', label: 'English to Manipuri MT', desc: 'Enforces exact word matches for core lexical tokens.' },
                { key: 'manipuri_to_english', label: 'Manipuri to English MT', desc: 'Grounds sentence translation against verified phrase bank.' },
                { key: 'writing_assistant', label: 'Writing Suite & Spellcheck', desc: 'Validates orthography against verified lexicon.' },
                { key: 'tts_pronunciation', label: 'TTS Acoustic Reference', desc: 'Injects human phoneme recordings for speech synthesis.' },
                { key: 'stt_adaptation', label: 'STT Vocabulary Adaptation', desc: 'Feeds language model n-grams to acoustic decoder.' },
              ].map(feat => {
                const isEnabled = knowledgeData?.config?.enabledFeatures?.[feat.key] ?? true;
                return (
                  <div
                    key={feat.key}
                    className="p-4 rounded-2xl bg-white dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652] flex flex-col justify-between space-y-3"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-xs text-[#142333] dark:text-[#F0F8FF]">{feat.label}</span>
                        <button
                          role="switch"
                          aria-checked={isEnabled}
                          aria-label={`Toggle strict grounding for ${feat.label}`}
                          onClick={() => handleToggleGrounding(feat.key)}
                          className={`w-10 h-6 rounded-full transition-colors relative p-0.5 shrink-0 ${
                            isEnabled ? 'bg-[#3BB273]' : 'bg-gray-300 dark:bg-gray-700'
                          }`}
                        >
                          <div
                            className={`w-5 h-5 rounded-full bg-white transition-transform ${
                              isEnabled ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                      <p className="text-[11px] text-[#768EA4] mt-1.5">{feat.desc}</p>
                    </div>
                    <div className="pt-2 border-t border-[#E6F3FC] dark:border-[#213652] flex items-center justify-between text-[10px]">
                      <span className="text-[#768EA4]">Status:</span>
                      <span className={`font-bold ${isEnabled ? 'text-[#3BB273]' : 'text-[#768EA4]'}`}>
                        {isEnabled ? 'Strict Grounding Active' : 'Passthrough Mode'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Dictionary Version Snapshots & Rollback */}
          <div className="glass-panel rounded-3xl p-6 md:p-8 border border-[#D4EAF8] dark:border-[#213652] space-y-4">
            <h3 className="text-base font-bold text-[#142333] dark:text-[#F0F8FF] flex items-center gap-2">
              <Database size={18} className="text-[#4F8EF7]" />
              Central Dictionary Version Registry & Rollback
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-[#D4EAF8] dark:border-[#213652] text-[#768EA4]">
                    <th className="py-2.5 font-bold">Version</th>
                    <th className="py-2.5 font-bold">Release Summary</th>
                    <th className="py-2.5 font-bold">Entries</th>
                    <th className="py-2.5 font-bold">Date</th>
                    <th className="py-2.5 font-bold">State</th>
                    <th className="py-2.5 font-bold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6F3FC] dark:divide-[#213652]">
                  {(knowledgeData?.versions || []).map((ver: any) => {
                    const isActive = ver.version === knowledgeData?.activeVersion;
                    return (
                      <tr key={ver.version}>
                        <td className="py-3 font-mono font-bold text-[#142333] dark:text-[#F0F8FF]">{ver.version}</td>
                        <td className="py-3 text-[#4D657C] dark:text-[#8FB0CE]">{ver.changeSummary}</td>
                        <td className="py-3">{ver.publishedCount} entries</td>
                        <td className="py-3 text-[#768EA4]">{new Date(ver.timestamp).toLocaleDateString()}</td>
                        <td className="py-3">
                          {isActive ? (
                            <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded-full bg-[#3BB273]/20 text-[#3BB273]">
                              Active
                            </span>
                          ) : (
                            <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded-full bg-gray-100 dark:bg-gray-800 text-gray-500">
                              Archived
                            </span>
                          )}
                        </td>
                        <td className="py-3 text-right">
                          {!isActive && (
                            <button
                              disabled={knowledgeLoading}
                              onClick={() => handleRollbackSnapshot(ver.version)}
                              className="px-3 py-1.5 rounded-xl border border-[#F4B740] text-[#b5801c] hover:bg-[#F4B740]/10 text-xs font-bold transition-colors"
                            >
                              Rollback to This
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* User Feedback Queue */}
          <div className="glass-panel rounded-3xl p-6 md:p-8 border border-[#D4EAF8] dark:border-[#213652] space-y-4">
            <h3 className="text-base font-bold text-[#142333] dark:text-[#F0F8FF] flex items-center gap-2">
              <AlertTriangle size={18} className="text-[#F4B740]" />
              User Correction & Translation Anomaly Queue
            </h3>
            <div className="space-y-3 pt-1">
              {(knowledgeData?.feedbacks || []).length === 0 ? (
                <div className="p-6 text-center text-xs text-[#768EA4] bg-white dark:bg-[#0F1B2E] rounded-2xl border border-[#D4EAF8] dark:border-[#213652]">
                  No pending user anomaly reports. All translations validated.
                </div>
              ) : (
                (knowledgeData?.feedbacks || []).map((fb: any) => (
                  <div
                    key={fb.id}
                    className="p-4 rounded-2xl bg-white dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652] flex flex-col md:flex-row items-start md:items-center justify-between gap-4"
                  >
                    <div className="space-y-1 text-xs">
                      <div className="flex items-center gap-2">
                        <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-md ${
                          fb.status === 'accepted'
                            ? 'bg-[#3BB273]/20 text-[#3BB273]'
                            : fb.status === 'dismissed'
                            ? 'bg-gray-200 text-gray-600'
                            : 'bg-[#F4B740]/20 text-[#b5801c]'
                        }`}>
                          {fb.status}
                        </span>
                        <span className="font-bold text-[#142333] dark:text-[#F0F8FF]">
                          Source: "{fb.sourceText}"
                        </span>
                      </div>
                      <div className="text-[#4D657C] dark:text-[#8FB0CE]">
                        Reason: <span className="font-semibold">{fb.reason}</span>
                      </div>
                      {fb.suggestedCorrection && (
                        <div className="text-[#3BB273] font-semibold">
                          Suggested correction: {fb.suggestedCorrection}
                        </div>
                      )}
                    </div>
                    {fb.status === 'pending' && (
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => handleResolveFeedback(fb.id, 'accepted')}
                          className="px-3 py-1.5 rounded-xl bg-[#DDF2FF] hover:bg-[#CBEAFF] text-[#142333] font-bold text-xs"
                        >
                          Accept Correction
                        </button>
                        <button
                          onClick={() => handleResolveFeedback(fb.id, 'dismissed')}
                          className="px-3 py-1.5 rounded-xl border border-[#D4EAF8] text-[#4D657C] hover:bg-[#EBF6FE] font-bold text-xs"
                        >
                          Dismiss
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Unified API Keys, Monitoring Traces, Cache & Backups */}
          <AdminApiOpsPanel
            onStatusMessage={msg => {
              setKnowledgeStatusMsg(msg);
              setTimeout(() => setKnowledgeStatusMsg(null), 5000);
            }}
            onRefreshParent={() => {
              fetchAdminData();
              if (onRefreshData) onRefreshData();
            }}
            onOpenDeveloperPortal={onOpenDeveloperPortal}
          />
        </div>
      )}

      {/* 7. COMMUNITY REWARDS, WALLET & PAYOUT GOVERNANCE */}
      {activeAdminTab === 'rewards' && <AdminRewardsConsole />}

      {/* 8. MERGED MODERATION ADMIN (COMMUNITY LANGUAGE FEEDBACK) */}
      {activeAdminTab === 'moderation' && <AdminFeedbackModerationPanel />}

      {/* Interactive Review Modal */}
      {selectedSubmission && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
          <div className="glass-panel max-w-2xl w-full rounded-3xl p-6 md:p-8 space-y-6 shadow-2xl border border-[#D4EAF8] dark:border-[#213652] max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between pb-3 border-b border-[#E6F3FC] dark:border-[#213652]">
              <div>
                <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded-full bg-[#DDF2FF] dark:bg-[#172A44] text-[#142333] dark:text-[#5EC8FF]">
                  Reviewing {selectedSubmission.type}
                </span>
                <h3 className="text-xl font-bold text-[#142333] dark:text-[#F0F8FF] mt-1">
                  {selectedSubmission.title}
                </h3>
                <p className="text-xs text-[#768EA4]">Submitted by {selectedSubmission.contributor.name} ({selectedSubmission.contributor.email})</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setIsEditMode(!isEditMode)}
                  className={`px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors ${
                    isEditMode
                      ? 'bg-[#F4B740] text-[#142333] border-[#F4B740]'
                      : 'border-[#D4EAF8] dark:border-[#213652] text-[#4D657C] dark:text-[#A9C1D8] hover:bg-[#EBF6FE]'
                  }`}
                >
                  {isEditMode ? 'Cancel Edit' : 'Edit Content'}
                </button>
                <button onClick={() => setSelectedSubmission(null)} className="p-2 text-[#768EA4]">✕</button>
              </div>
            </div>

            {/* Content Inspection or Edit Mode */}
            <div className="space-y-4 text-xs md:text-sm">
              {isEditMode ? (
                <div className="p-4 rounded-2xl bg-[#EBF6FE]/40 dark:bg-[#142238]/40 border border-[#49B5FF] space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#142333] dark:text-[#F0F8FF]">
                      Edit & Normalize Submission Content
                    </span>
                    <button
                      onClick={handleSaveEdit}
                      className="px-3 py-1.5 rounded-lg bg-[#3BB273] text-white font-bold text-xs shadow-xs"
                    >
                      Save Changes
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-semibold text-[#4D657C] dark:text-[#8FB0CE] block mb-1">
                        Romanized Manipuri:
                      </label>
                      <input
                        type="text"
                        value={editForm.romanized || ''}
                        onChange={e => setEditForm({ ...editForm, romanized: e.target.value })}
                        className="w-full p-2.5 rounded-xl bg-white dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652] text-xs font-bold"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-[#4D657C] dark:text-[#8FB0CE] block mb-1">
                        Meitei Mayek (ꯃꯤꯇꯩ ꯃꯌꯦꯛ):
                      </label>
                      <input
                        type="text"
                        value={editForm.meiteiMayek || ''}
                        onChange={e => setEditForm({ ...editForm, meiteiMayek: e.target.value })}
                        className="w-full p-2.5 rounded-xl bg-white dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652] text-xs font-meetei font-bold"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-[#4D657C] dark:text-[#8FB0CE] block mb-1">
                      English Meaning / Translation:
                    </label>
                    <input
                      type="text"
                      value={editForm.english || editForm.meaning || ''}
                      onChange={e => setEditForm({ ...editForm, english: e.target.value, meaning: e.target.value })}
                      className="w-full p-2.5 rounded-xl bg-white dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652] text-xs"
                    />
                  </div>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="p-3.5 rounded-xl bg-white dark:bg-[#0F1B2E] border border-[#E1F1FC] dark:border-[#213652]">
                      <span className="text-[10px] text-[#768EA4] block">Romanized Manipuri:</span>
                      <span className="font-bold text-base text-[#142333] dark:text-[#F0F8FF]">
                        {selectedSubmission.payload.romanized || '—'}
                      </span>
                    </div>
                    <div className="p-3.5 rounded-xl bg-white dark:bg-[#0F1B2E] border border-[#E1F1FC] dark:border-[#213652]">
                      <span className="text-[10px] text-[#768EA4] block">Meitei Mayek (ꯃꯤꯇꯩ ꯃꯌꯦꯛ):</span>
                      <span className="font-meetei font-bold text-xl text-[#142333] dark:text-[#F0F8FF]">
                        {selectedSubmission.payload.meiteiMayek || '—'}
                      </span>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl bg-white dark:bg-[#0F1B2E] border border-[#E1F1FC] dark:border-[#213652]">
                    <span className="text-[10px] text-[#768EA4] block">English Meaning / Translation:</span>
                    <span className="font-semibold text-sm text-[#142333] dark:text-[#F0F8FF]">
                      {selectedSubmission.payload.english || selectedSubmission.payload.meaning}
                    </span>
                  </div>
                </>
              )}

              {/* Automatic Quality Diagnostics */}
              <div className="p-4 rounded-2xl bg-[#F2FAFF] dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652] space-y-2">
                <span className="text-xs font-bold text-[#142333] dark:text-[#F0F8FF] block">
                  Automatic AI Quality & Duplicate Check
                </span>
                <div className="flex items-center gap-4 text-xs">
                  <div>
                    <span className="text-[#768EA4]">Duplicate Score: </span>
                    <span className="font-bold">{(selectedSubmission.qualityReport.duplicateScore * 100).toFixed(0)}%</span>
                  </div>
                  {selectedSubmission.qualityReport.audioQualityScore && (
                    <div>
                      <span className="text-[#768EA4]">Audio Quality: </span>
                      <span className="font-bold text-[#3BB273]">{selectedSubmission.qualityReport.audioQualityScore}/100</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Audio Playback if attached */}
              {selectedSubmission.payload.audioUrl && (
                <div className="p-4 rounded-2xl bg-[#EBF6FE] dark:bg-[#142238] flex items-center justify-between">
                  <div>
                    <span className="text-xs font-bold text-[#142333] dark:text-[#F0F8FF] block">Attached Audio Recording</span>
                    <span className="text-[10px] text-[#768EA4]">Duration: {selectedSubmission.payload.audioDuration || 2.5}s • Clean Acoustics</span>
                  </div>
                  <button
                    onClick={() => audioSynthesizer.playPhoneticSyllables(selectedSubmission.payload.romanized || 'Khurumjari')}
                    className="px-4 py-2 rounded-xl bg-[#DDF2FF] text-[#142333] font-bold text-xs flex items-center gap-1.5"
                  >
                    <Volume2 size={16} />
                    <span>Play Audio</span>
                  </button>
                </div>
              )}

              {/* Reviewer Comment Box */}
              <div>
                <label className="text-xs font-semibold text-[#4D657C] dark:text-[#8FB0CE] block mb-1">
                  Reviewer Notes / Feedback:
                </label>
                <textarea
                  value={reviewComment}
                  onChange={e => setReviewComment(e.target.value)}
                  rows={2}
                  placeholder="Add specific comments or request corrections..."
                  className="w-full p-3 rounded-xl bg-white dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652] text-xs text-[#142333] dark:text-[#F0F8FF]"
                />
              </div>
            </div>

            {/* Decision Actions */}
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E6F3FC] dark:border-[#213652]">
              <button
                onClick={() => handleReviewAction('approve')}
                className="flex-1 py-3 rounded-xl bg-[#3BB273] hover:bg-[#349e66] text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm"
              >
                <CheckCircle2 size={16} />
                <span>Approve & Publish to Dataset</span>
              </button>
              <button
                onClick={() => handleReviewAction('changes_requested')}
                className="px-4 py-3 rounded-xl bg-[#F4B740] hover:bg-[#e0a433] text-[#142333] font-bold text-xs flex items-center gap-1.5"
              >
                <AlertTriangle size={16} />
                <span>Request Correction</span>
              </button>
              <button
                onClick={() => handleReviewAction('reject')}
                className="px-4 py-3 rounded-xl bg-[#E25D5D] hover:bg-[#cc4949] text-white font-bold text-xs flex items-center gap-1.5"
              >
                <XCircle size={16} />
                <span>Reject</span>
              </button>
              <button
                onClick={() => handleDeleteSubmission(selectedSubmission.id)}
                className="px-3 py-3 rounded-xl border border-[#E25D5D] text-[#E25D5D] hover:bg-[#E25D5D]/10 font-bold text-xs"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Snapshot Dataset Modal */}
      {showNewDatasetModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
          <div className="glass-panel max-w-md w-full rounded-3xl p-6 space-y-4 border border-[#D4EAF8] dark:border-[#213652]">
            <h3 className="text-base font-bold text-[#142333] dark:text-[#F0F8FF]">Snapshot New Dataset Version</h3>
            <div className="space-y-3 text-xs">
              <div>
                <label className="font-semibold block mb-1">Dataset Name</label>
                <input
                  type="text"
                  value={newDatasetName}
                  onChange={e => setNewDatasetName(e.target.value)}
                  placeholder="e.g. SAYOL-TTS-MANIPURI-STUDIO-v2"
                  className="w-full p-2.5 rounded-xl border border-[#D4EAF8] dark:border-[#213652] bg-white dark:bg-[#0F1B2E]"
                />
              </div>
              <div>
                <label className="font-semibold block mb-1">Task Type</label>
                <select
                  value={newDatasetTask}
                  onChange={e => setNewDatasetTask(e.target.value as any)}
                  className="w-full p-2.5 rounded-xl border border-[#D4EAF8] dark:border-[#213652] bg-white dark:bg-[#0F1B2E]"
                >
                  <option value="TTS">Text-To-Speech (TTS)</option>
                  <option value="STT">Speech Recognition (STT)</option>
                  <option value="MT_TRANSLATION">Machine Translation (NMT)</option>
                </select>
              </div>
            </div>
            <div className="flex gap-2 pt-2">
              <button
                onClick={() => setShowNewDatasetModal(false)}
                className="flex-1 py-2 rounded-xl border text-xs"
              >
                Cancel
              </button>
              <button
                onClick={handleCreateDataset}
                className="flex-1 py-2 rounded-xl bg-[#DDF2FF] text-[#142333] font-bold text-xs"
              >
                Create Dataset Version
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Launch Job Modal */}
      {showNewJobModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
          <div className="glass-panel max-w-md w-full rounded-3xl p-6 space-y-4 border border-[#D4EAF8] dark:border-[#213652]">
            <h3 className="text-base font-bold text-[#142333] dark:text-[#F0F8FF]">Launch AI Training Job</h3>
            <div className="space-y-3 text-xs">
              <div>
                <label className="font-semibold block mb-1">Task Architecture</label>
                <select
                  value={newJobTask}
                  onChange={e => setNewJobTask(e.target.value as any)}
                  className="w-full p-2.5 rounded-xl border border-[#D4EAF8] dark:border-[#213652] bg-white dark:bg-[#0F1B2E]"
                >
                  <option value="TTS">VITS Manipuri End-to-End TTS</option>
                  <option value="STT">Whisper Manipuri Fine-Tuning</option>
                  <option value="Translation">Transformer Seq2Seq Translation</option>
                </select>
              </div>
              <div>
                <label className="font-semibold block mb-1">Epochs</label>
                <input
                  type="number"
                  value={newJobEpochs}
                  onChange={e => setNewJobEpochs(Number(e.target.value))}
                  className="w-full p-2.5 rounded-xl border border-[#D4EAF8] dark:border-[#213652] bg-white dark:bg-[#0F1B2E]"
                />
              </div>
            </div>
            <div className="flex gap-2 pt-2">
              <button
                onClick={() => setShowNewJobModal(false)}
                className="flex-1 py-2 rounded-xl border text-xs"
              >
                Cancel
              </button>
              <button
                onClick={handleStartTrainingJob}
                className="flex-1 py-2 rounded-xl bg-[#DDF2FF] text-[#142333] font-bold text-xs"
              >
                Start Training
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
