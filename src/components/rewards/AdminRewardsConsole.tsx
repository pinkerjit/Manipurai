import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Volume2,
  ShieldCheck,
  Sliders,
  Users,
  Wallet,
  Banknote,
  PieChart,
  ShieldAlert,
  FileSpreadsheet,
  History,
  BookCheck,
  Headphones,
  ClipboardList,
  RefreshCw,
  Edit3,
  GitMerge,
  BookOpen,
  MessageSquareText,
  AudioLines,
  Shield,
} from 'lucide-react';
import { p5Fetch, playPreviewTts } from '../phase5/phase5Api';
import {
  type ContributionRecord,
  type GlobalRewardsConfig,
  type PayoutRecord,
  type RewardBudgetMeta,
  type RewardsRule,
  type WithdrawalRecord,
  formatContributionLabel,
  formatInr,
} from './RewardsTypes';

type AdminNav =
  | 'contribution_review'
  | 'audio_review'
  | 'dictionary_approval'
  | 'points_rules'
  | 'contributor_management'
  | 'wallet_management'
  | 'withdrawal_approvals'
  | 'payout_management'
  | 'reward_budget'
  | 'fraud_monitoring'
  | 'reward_reports'
  | 'audit_logs';

const ADMIN_PAGES: { id: AdminNav; label: string; icon: React.ComponentType<any> }[] = [
  { id: 'contribution_review', label: 'Contribution Review', icon: ClipboardList },
  { id: 'audio_review', label: 'Audio Review', icon: Headphones },
  { id: 'dictionary_approval', label: 'Dictionary Approval', icon: BookCheck },
  { id: 'points_rules', label: 'Points Rules', icon: Sliders },
  { id: 'contributor_management', label: 'Contributor Management', icon: Users },
  { id: 'wallet_management', label: 'Wallet Management', icon: Wallet },
  { id: 'withdrawal_approvals', label: 'Withdrawal Approvals', icon: ShieldCheck },
  { id: 'payout_management', label: 'Payout Management', icon: Banknote },
  { id: 'reward_budget', label: 'Reward Budget', icon: PieChart },
  { id: 'fraud_monitoring', label: 'Fraud Monitoring', icon: ShieldAlert },
  { id: 'reward_reports', label: 'Reward Reports', icon: FileSpreadsheet },
  { id: 'audit_logs', label: 'Audit Logs', icon: History },
];

export const AdminRewardsConsole: React.FC = () => {
  const [activePage, setActivePage] = useState<AdminNav>('contribution_review');
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ msg: string; isError?: boolean } | null>(null);

  const [actorRole, setActorRole] = useState('reviewer');
  const [rules, setRules] = useState<RewardsRule[]>([]);
  const [globalConfig, setGlobalConfig] = useState<GlobalRewardsConfig | null>(null);
  const [budget, setBudget] = useState<RewardBudgetMeta | null>(null);
  const [contributions, setContributions] = useState<ContributionRecord[]>([]);
  const [contributors, setContributors] = useState<any[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRecord[]>([]);
  const [payouts, setPayouts] = useState<PayoutRecord[]>([]);
  const [fraudFlags, setFraudFlags] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);

  // Review Queue Filters & Selected Item
  const [queueFilter, setQueueFilter] = useState<string>('pending');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reviewComment, setReviewComment] = useState('');
  const [overridePoints, setOverridePoints] = useState('');
  const [allowDuplicateOverride, setAllowDuplicateOverride] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editFields, setEditFields] = useState({
    wordRomanized: '',
    wordMeitei: '',
    wordEnglish: '',
    meaning: '',
    sentenceText: '',
    sentenceTranslation: '',
    dialect: '',
  });

  // Quick Identification Override Form
  const [showOverridePanel, setShowOverridePanel] = useState(false);
  const [overrideCategory, setOverrideCategory] = useState('');
  const [overrideWordStatus, setOverrideWordStatus] = useState('');
  const [overrideSentenceStatus, setOverrideSentenceStatus] = useState('');
  const [overrideAudioStatus, setOverrideAudioStatus] = useState('');
  const [overrideReason, setOverrideReason] = useState('');
  const [overridePtsInput, setOverridePtsInput] = useState('');
  const [savingOverride, setSavingOverride] = useState(false);

  // Rules & Budget Forms
  const [budgetDelta, setBudgetDelta] = useState('5000');
  const [budgetNote, setBudgetNote] = useState('');
  const [budgetConfirm, setBudgetConfirm] = useState(false);

  // Reversal Form
  const [reverseUserId, setReverseUserId] = useState('');
  const [reversePoints, setReversePoints] = useState('10');
  const [reverseReason, setReverseReason] = useState('');

  // Payout Execution Inputs per Withdrawal ID
  const [payoutRefMap, setPayoutRefMap] = useState<Record<string, string>>({});
  const [payoutNoteMap, setPayoutNoteMap] = useState<Record<string, string>>({});
  const [complianceMap, setComplianceMap] = useState<Record<string, boolean>>({});
  const [revealedUpiMap, setRevealedUpiMap] = useState<Record<string, string>>({});

  const notify = (msg: string, isError = false) => {
    setToast({ msg, isError });
    window.setTimeout(() => setToast(null), 4000);
  };

  const loadAdminOverview = async () => {
    try {
      setLoading(true);
      setAuthError(null);
      const res = await p5Fetch('/api/rewards/admin/overview');
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || 'Administrator or Language Reviewer sign-in required.');
        return;
      }
      setActorRole(data.actorRole);
      setRules(data.rules || []);
      setGlobalConfig(data.globalConfig || null);
      setBudget(data.budget || null);
      setContributions(data.contributions || []);
      setContributors(data.contributors || []);
      setWithdrawals(data.withdrawals || []);
      setPayouts(data.payouts || []);
      setFraudFlags(data.fraudFlags || []);
      setAuditLogs(data.auditLogs || []);
    } catch {
      setAuthError('Unable to reach rewards governance service.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAdminOverview();
  }, []);

  const selectedContrib = contributions.find(c => c.id === selectedId) || null;

  const selectContrib = (c: ContributionRecord) => {
    setSelectedId(c.id);
    setReviewComment('');
    setOverridePoints(String(c.proposedPoints ?? c.assignedPoints ?? 0));
    setAllowDuplicateOverride(false);
    setIsEditing(false);
    setShowOverridePanel(false);
    const threeType = c.autoVerificationJson?.threeTypeIdentification;
    setOverrideCategory(c.detectedContributionType || threeType?.decision?.detectedCategory || '');
    setOverrideWordStatus(threeType?.wordResult?.statusCode || '');
    setOverrideSentenceStatus(threeType?.sentenceResult?.statusCode || '');
    setOverrideAudioStatus(threeType?.audioResult?.statusCode || '');
    setOverrideReason(c.classificationOverrideReason || '');
    setOverridePtsInput(String(c.proposedPoints ?? c.assignedPoints ?? 0));
    setEditFields({
      wordRomanized: c.wordRomanized,
      wordMeitei: c.wordMeitei,
      wordEnglish: c.wordEnglish,
      meaning: c.meaning,
      sentenceText: c.sentenceText,
      sentenceTranslation: c.sentenceTranslation,
      dialect: c.dialect,
    });
  };

  const handleReviewAction = async (
    action:
      | 'approve'
      | 'edit_and_approve'
      | 'approve_audio_only'
      | 'approve_dialect'
      | 'merge'
      | 'reject'
      | 'request_correction'
      | 'mark_duplicate',
    publishToDictionary = true
  ) => {
    if (!selectedContrib) return;
    try {
      const res = await p5Fetch(`/api/rewards/admin/reviews/${selectedContrib.id}`, {
        method: 'POST',
        body: JSON.stringify({
          action,
          comment: reviewComment,
          publishToDictionary,
          allowDuplicateOverride,
          mergeTargetCode: selectedContrib.duplicateMatchCode || selectedContrib.targetEntryCode || null,
          pointsAwarded: overridePoints !== '' ? Number(overridePoints) : null,
          editedFields: isEditing ? editFields : {},
        }),
      });
      const data = await res.json();
      if (!res.ok) return notify(data.error || 'Review failed.', true);
      notify(`Contribution ${selectedContrib.contributionCode} updated (${action.replace(/_/g, ' ')}).`);
      setSelectedId(null);
      loadAdminOverview();
    } catch {
      notify('Failed to save review.', true);
    }
  };

  const handleOverrideClassification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedContrib) return;
    if (overrideReason.trim().length < 5) {
      return notify('Enter a documented reason (min 5 characters) for the override.', true);
    }
    try {
      setSavingOverride(true);
      const res = await p5Fetch(`/api/rewards/admin/contributions/${selectedContrib.id}/override-classification`, {
        method: 'POST',
        body: JSON.stringify({
          detectedContributionType: overrideCategory || undefined,
          wordStatusCode: overrideWordStatus || undefined,
          sentenceStatusCode: overrideSentenceStatus || undefined,
          audioStatusCode: overrideAudioStatus || undefined,
          proposedPoints: overridePtsInput !== '' ? Number(overridePtsInput) : undefined,
          reason: overrideReason.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) return notify(data.error || 'Override failed.', true);
      notify(`Identification overridden for ${selectedContrib.contributionCode} (audit logged).`);
      setShowOverridePanel(false);
      await loadAdminOverview();
    } catch {
      notify('Failed to override identification.', true);
    } finally {
      setSavingOverride(false);
    }
  };

  const handlePlayAudio = async (id: string) => {
    try {
      const res = await p5Fetch(`/api/rewards/contributions/${id}/audio-url?variant=opus_playback`);
      const data = await res.json();
      if (!res.ok) return notify(data.error || 'Audio playback restricted.', true);
      await new Audio(data.signedUrl).play();
    } catch {
      notify('Audio playback failed.', true);
    }
  };

  const handleSaveRule = async (r: RewardsRule) => {
    try {
      const res = await p5Fetch('/api/rewards/admin/rules', {
        method: 'PATCH',
        body: JSON.stringify({
          ruleKey: r.ruleKey,
          basePoints: r.basePoints,
          audioBonusPoints: r.audioBonusPoints,
          qualityBonusPoints: r.qualityBonusPoints,
          isActive: r.isActive,
        }),
      });
      if (!res.ok) return notify('Could not save rule.', true);
      notify(`Saved reward rule "${r.label}".`);
      loadAdminOverview();
    } catch {
      notify('Failed to update rule.', true);
    }
  };

  const handleSaveGlobalConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!globalConfig) return;
    try {
      const res = await p5Fetch('/api/rewards/admin/rules', {
        method: 'PATCH',
        body: JSON.stringify({ globalConfig }),
      });
      if (!res.ok) return notify('Could not update global conversion settings.', true);
      notify('Updated conversion rates, redemption thresholds, and caps.');
      loadAdminOverview();
    } catch {
      notify('Failed to update settings.', true);
    }
  };

  const handleAdjustBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await p5Fetch('/api/rewards/admin/budget/adjust', {
        method: 'POST',
        body: JSON.stringify({
          deltaInr: Number(budgetDelta),
          note: budgetNote,
          confirmAdjustment: budgetConfirm,
        }),
      });
      const data = await res.json();
      if (!res.ok) return notify(data.error || 'Budget adjustment rejected.', true);
      notify(`Reward budget adjusted (${formatInr(data.budget.availableBudgetInr)} available).`);
      setBudgetNote('');
      setBudgetConfirm(false);
      loadAdminOverview();
    } catch {
      notify('Budget adjustment failed.', true);
    }
  };

  const handleReversePoints = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await p5Fetch('/api/rewards/admin/points/reverse', {
        method: 'POST',
        body: JSON.stringify({
          userId: Number(reverseUserId),
          points: Number(reversePoints),
          reason: reverseReason,
        }),
      });
      const data = await res.json();
      if (!res.ok) return notify(data.error || 'Reversal failed.', true);
      notify('Points reversed with immutable audit record.');
      setReverseReason('');
      loadAdminOverview();
    } catch {
      notify('Points reversal failed.', true);
    }
  };

  const handleTransitionWithdrawal = async (
    w: WithdrawalRecord,
    nextStatus: 'under_review' | 'approved' | 'processing' | 'paid' | 'rejected' | 'failed'
  ) => {
    try {
      const res = await p5Fetch(`/api/rewards/admin/withdrawals/${w.id}/status`, {
        method: 'POST',
        body: JSON.stringify({
          status: nextStatus,
          complianceVerified: complianceMap[w.id] ?? w.complianceVerified,
          paymentReference: payoutRefMap[w.id] || w.paymentReference || '',
          adminNote: payoutNoteMap[w.id] || w.adminNote || '',
        }),
      });
      const data = await res.json();
      if (!res.ok) return notify(data.error || 'Payout transition blocked.', true);
      notify(`Withdrawal ${w.requestCode} marked "${nextStatus}".`);
      loadAdminOverview();
    } catch {
      notify('Failed to update payout.', true);
    }
  };

  const handleInspectUpi = async (w: WithdrawalRecord) => {
    try {
      const res = await p5Fetch(`/api/rewards/admin/withdrawals/${w.id}/upi-verify`);
      const data = await res.json();
      if (!res.ok) return notify(data.error || 'Denied.', true);
      setRevealedUpiMap(prev => ({ ...prev, [w.id]: data.upiId }));
    } catch {
      notify('UPI lookup failed.', true);
    }
  };

  const handleResolveFraud = async (id: string, status: 'dismissed' | 'action_taken') => {
    try {
      const res = await p5Fetch(`/api/rewards/admin/fraud/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, resolvedNote: `Admin marked ${status}` }),
      });
      if (!res.ok) return notify('Could not resolve flag.', true);
      notify(`Fraud flag marked ${status}.`);
      loadAdminOverview();
    } catch {
      notify('Error resolving fraud flag.', true);
    }
  };

  const handleGrantRole = async (userId: number, role: string) => {
    try {
      const res = await p5Fetch(`/api/rewards/admin/users/${userId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      });
      const data = await res.json();
      if (!res.ok) return notify(data.error || 'Role assignment requires super_administrator.', true);
      notify(`Assigned "${role}" role.`);
      loadAdminOverview();
    } catch {
      notify('Role update failed.', true);
    }
  };

  if (loading) {
    return (
      <div className="p-8 text-center text-xs text-[#5E7B96]">
        Loading Rewards & Contribution Governance Console...
      </div>
    );
  }

  if (authError) {
    return (
      <div className="rounded-3xl bg-white/95 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] p-8 text-center space-y-2 text-xs">
        <ShieldCheck size={28} className="mx-auto text-[#32A0F2]" />
        <div className="font-bold text-sm text-[#142333] dark:text-white">Administrator Access Required</div>
        <p className="text-[#5E7B96] dark:text-[#9CB7D1]">{authError}</p>
      </div>
    );
  }

  const filteredContribs = contributions.filter(c => {
    if (queueFilter === 'pending') return c.status === 'pending' || c.status === 'under_review';
    if (queueFilter === 'words') return c.contributionType.startsWith('word') || c.contributionType === 'english_meaning';
    if (queueFilter === 'sentences') return c.contributionType.startsWith('sentence');
    if (queueFilter === 'audio') return Boolean(c.audio);
    if (queueFilter === 'corrections') return c.contributionType === 'dictionary_correction';
    if (queueFilter === 'dialects') return c.contributionType === 'dialect_variation';
    if (queueFilter === 'flagged') return (c.flags && c.flags.length > 0) || Boolean(c.duplicateMatchCode);
    if (queueFilter === 'reviewed') return c.status !== 'pending';
    return true;
  });

  return (
    <div className="space-y-5">
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 px-4 py-3 rounded-2xl text-xs font-semibold shadow-xl border ${
            toast.isError ? 'bg-red-600 text-white border-red-400' : 'bg-[#142333] text-white border-[#273B52]'
          }`}
        >
          {toast.msg}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {ADMIN_PAGES.map(p => {
            const Icon = p.icon;
            const active = activePage === p.id;
            return (
              <button
                key={p.id}
                onClick={() => setActivePage(p.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition-all whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-gradient-to-r from-[#5EC8FF] to-[#32A0F2] text-white shadow-xs'
                    : 'bg-white/90 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] text-[#4D657C] dark:text-[#9CB7D1]'
                }`}
              >
                <Icon size={13} /> {p.label}
              </button>
            );
          })}
        </div>
        <button
          onClick={loadAdminOverview}
          className="px-3 py-1.5 rounded-full border border-[#D9ECF8] dark:border-[#213652] bg-white dark:bg-[#122036] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <RefreshCw size={13} /> Refresh ({actorRole})
        </button>
      </div>

      {/* 1. CONTRIBUTION REVIEW & 2. AUDIO REVIEW & 3. DICTIONARY APPROVAL */}
      {(activePage === 'contribution_review' ||
        activePage === 'audio_review' ||
        activePage === 'dictionary_approval') && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5 text-xs">
            {[
              { id: 'pending', label: 'Pending' },
              { id: 'words', label: 'Words' },
              { id: 'sentences', label: 'Sentences' },
              { id: 'audio', label: 'Audio Recordings' },
              { id: 'corrections', label: 'Corrections' },
              { id: 'dialects', label: 'Dialect Submissions' },
              { id: 'flagged', label: 'Flagged' },
              { id: 'reviewed', label: 'Previously Reviewed' },
              { id: 'all', label: 'All' },
            ].map(f => (
              <button
                key={f.id}
                onClick={() => setQueueFilter(f.id)}
                className={`px-3 py-1.5 rounded-full font-semibold ${
                  queueFilter === f.id
                    ? 'bg-[#142333] text-white dark:bg-[#32A0F2]'
                    : 'bg-[#F0F9FF] dark:bg-[#122238] text-[#4D657C] dark:text-[#9CB7D1]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_1fr] gap-5">
            <div className="rounded-3xl bg-white/95 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] divide-y divide-[#EFF7FD] dark:divide-[#1E314A] max-h-[600px] overflow-y-auto text-xs">
              {(activePage === 'audio_review'
                ? contributions.filter(c => Boolean(c.audio))
                : activePage === 'dictionary_approval'
                  ? contributions.filter(c => c.status === 'pending' || (c.status === 'approved' && !c.publishedEntryCode))
                  : filteredContribs
              ).map(c => (
                <button
                  key={c.id}
                  onClick={() => selectContrib(c)}
                  className={`w-full text-left p-4 hover:bg-[#F5FAFF] dark:hover:bg-[#192A42] transition-colors flex justify-between gap-3 ${
                    selectedId === c.id ? 'bg-[#EAF6FF] dark:bg-[#1B3554]' : ''
                  }`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="font-bold text-[#142333] dark:text-white truncate">
                      {c.wordRomanized || c.sentenceText || c.targetEntryCode || c.contributionCode}{' '}
                      <span className="font-meetei text-[#1A73C7]">{c.wordMeitei}</span>
                    </div>
                    <div className="text-[#5E7B96] truncate">
                      {c.meaning || c.wordEnglish || c.sentenceTranslation || c.correctionNotes}
                    </div>
                    <div className="text-[11px] font-mono text-[#5E7B96]">
                      {c.contributionCode} · {formatContributionLabel(c.contributionType)} · {c.contributorEmail}
                    </div>
                  </div>
                  <div className="text-right shrink-0 font-mono tabular-nums">
                    <div className="font-semibold capitalize">{c.status.replace(/_/g, ' ')}</div>
                    <div className="text-[11px] text-[#5E7B96]">{c.assignedPoints} pts</div>
                  </div>
                </button>
              ))}
              {filteredContribs.length === 0 && (
                <div className="p-8 text-center text-[#5E7B96]">No submissions match this filter.</div>
              )}
            </div>

            {/* Review Inspector — Side-by-Side Match View & Quick Override */}
            <div className="rounded-3xl bg-white/95 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] p-5 text-xs space-y-4">
              {!selectedContrib ? (
                <div className="py-12 text-center text-[#5E7B96]">
                  Select any submission from the queue to compare side-by-side against matched records, inspect all three identification engines, listen to audio, or override classification.
                </div>
              ) : (() => {
                const threeType = selectedContrib.autoVerificationJson?.threeTypeIdentification;
                const wordRes = threeType?.wordResult;
                const sentRes = threeType?.sentenceResult;
                const audioRes = threeType?.audioResult;
                const decision = threeType?.decision;
                const matchedWord = wordRes?.matchedEntry;
                const matchedSent = sentRes?.matchedSentence;
                const isExactAudioDup = Boolean(audioRes?.isExactChecksum);

                const badgeClass = (code?: string) => {
                  if (!code) return 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300';
                  if (code.includes('DUPLICATE') && code.startsWith('EXACT')) return 'bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300';
                  if (code.includes('POSSIBLE') || code.includes('REVIEW') || code.includes('DIALECT') || code.includes('NEW_MEANING') || code.includes('NEW_TRANSLATION')) {
                    return 'bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300';
                  }
                  if (code.startsWith('EXISTING')) return 'bg-sky-100 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300';
                  return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300';
                };

                return (
                  <>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="font-mono text-[11px] text-[#5E7B96] flex flex-wrap items-center gap-2">
                          <span>{selectedContrib.contributionCode}</span>
                          {selectedContrib.classificationStatus === 'admin_overridden' && (
                            <span className="px-2 py-0.5 rounded-full bg-purple-100 text-purple-700 dark:bg-purple-950/50 dark:text-purple-300 text-[10px] font-bold">
                              ADMIN OVERRIDDEN
                            </span>
                          )}
                        </div>
                        <h3 className="text-base font-bold text-[#142333] dark:text-white">
                          {selectedContrib.wordRomanized || selectedContrib.sentenceText || selectedContrib.targetEntryCode}
                        </h3>
                        {decision?.combinedStatus && (
                          <div className="mt-1 inline-flex items-center gap-1.5 font-mono text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-[#EAF6FF] dark:bg-[#172A44] text-[#1A73C7] dark:text-[#7ED0FF]">
                            {decision.combinedStatus}
                          </div>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => setIsEditing(!isEditing)}
                          className="px-3 py-1 rounded-full border border-[#D9ECF8] dark:border-[#213652] font-semibold inline-flex items-center gap-1"
                        >
                          <Edit3 size={12} /> {isEditing ? 'Done' : 'Edit Fields'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowOverridePanel(!showOverridePanel)}
                          className="px-3 py-1 rounded-full border border-purple-200 dark:border-purple-800 bg-purple-50 dark:bg-purple-950/30 text-purple-700 dark:text-purple-300 font-semibold inline-flex items-center gap-1"
                        >
                          <Shield size={12} /> {showOverridePanel ? 'Hide Override' : 'Quick Override'}
                        </button>
                      </div>
                    </div>

                    {/* Side-by-Side Comparison: Submitted vs Matched DB Record */}
                    {isEditing ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={editFields.wordRomanized}
                          onChange={e => setEditFields({ ...editFields, wordRomanized: e.target.value })}
                          placeholder="Romanized word"
                          className="px-3 py-2 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B]"
                        />
                        <input
                          type="text"
                          value={editFields.wordMeitei}
                          onChange={e => setEditFields({ ...editFields, wordMeitei: e.target.value })}
                          placeholder="Meitei Mayek"
                          className="px-3 py-2 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] font-meetei"
                        />
                        <input
                          type="text"
                          value={editFields.meaning}
                          onChange={e => setEditFields({ ...editFields, meaning: e.target.value })}
                          placeholder="Meaning"
                          className="px-3 py-2 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B]"
                        />
                        <input
                          type="text"
                          value={editFields.dialect}
                          onChange={e => setEditFields({ ...editFields, dialect: e.target.value })}
                          placeholder="Dialect"
                          className="px-3 py-2 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B]"
                        />
                        <input
                          type="text"
                          value={editFields.sentenceText}
                          onChange={e => setEditFields({ ...editFields, sentenceText: e.target.value })}
                          placeholder="Sentence text"
                          className="px-3 py-2 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B]"
                        />
                        <input
                          type="text"
                          value={editFields.sentenceTranslation}
                          onChange={e => setEditFields({ ...editFields, sentenceTranslation: e.target.value })}
                          placeholder="Sentence translation"
                          className="px-3 py-2 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B]"
                        />
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3" data-testid="side-by-side-comparison">
                        <div className="p-3 rounded-2xl border border-[#D9ECF8] dark:border-[#213652] bg-[#FAFDFE] dark:bg-[#0D192B] space-y-1">
                          <div className="text-[10px] font-bold uppercase tracking-wide text-[#5E7B96]">Submitted Entry</div>
                          <div><strong>Romanized:</strong> {selectedContrib.wordRomanized || selectedContrib.sentenceText || '—'}</div>
                          <div><strong>Meitei Mayek:</strong> <span className="font-meetei text-[#1A73C7]">{selectedContrib.wordMeitei || '—'}</span></div>
                          <div><strong>Meaning / Trans:</strong> {selectedContrib.meaning || selectedContrib.wordEnglish || selectedContrib.sentenceTranslation || '—'}</div>
                          <div><strong>Dialect:</strong> {selectedContrib.dialect}</div>
                          <div className="text-[11px] text-[#5E7B96] pt-1 border-t border-[#E6F3FC] dark:border-[#213652]">
                            {selectedContrib.contributorName} ({selectedContrib.contributorEmail})
                            {selectedContrib.contributorHistory && (
                              <div className="font-mono text-[10px]">
                                History: {selectedContrib.contributorHistory.total} total · {selectedContrib.contributorHistory.approved} approved · {selectedContrib.contributorHistory.duplicates} dup · {selectedContrib.contributorHistory.rejected} rej
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="p-3 rounded-2xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F4F9FD] dark:bg-[#0B1726] space-y-1">
                          <div className="text-[10px] font-bold uppercase tracking-wide text-[#5E7B96]">Matched Database Record</div>
                          {matchedWord ? (
                            <>
                              <div className="font-mono text-[10px] text-[#1A73C7]">{matchedWord.code} ({matchedWord.source?.replace(/_/g, ' ')})</div>
                              <div><strong>Romanized:</strong> {matchedWord.romanized}</div>
                              <div><strong>Meitei Mayek:</strong> <span className="font-meetei text-[#1A73C7]">{matchedWord.meitei || '—'}</span></div>
                              <div><strong>Meaning:</strong> {matchedWord.english} — {matchedWord.meaning}</div>
                              <div><strong>Dialect:</strong> {matchedWord.dialect} · Match <strong>{Math.round((wordRes?.similarityScore || 0) * 100)}%</strong></div>
                            </>
                          ) : matchedSent ? (
                            <>
                              <div className="font-mono text-[10px] text-[#1A73C7]">{matchedSent.code} ({matchedSent.source?.replace(/_/g, ' ')})</div>
                              <div><strong>Sentence:</strong> {matchedSent.text}</div>
                              {matchedSent.meitei && <div><strong>Meitei Mayek:</strong> <span className="font-meetei text-[#1A73C7]">{matchedSent.meitei}</span></div>}
                              <div><strong>Translation:</strong> {matchedSent.translation}</div>
                              <div><strong>Dialect:</strong> {matchedSent.dialect} · Match <strong>{Math.round((sentRes?.similarityScore || 0) * 100)}%</strong></div>
                            </>
                          ) : (
                            <div className="py-4 text-[#5E7B96]">
                              No matching dictionary entry or sentence found in database.
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Three Independent Identification Panels */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div className="p-2.5 rounded-xl border border-[#E6F3FC] dark:border-[#213652] space-y-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-bold flex items-center gap-1"><BookOpen size={12} /> Word</span>
                          <span className={`px-1.5 py-0.5 rounded font-mono text-[9px] font-bold ${badgeClass(wordRes?.statusCode)}`}>
                            {wordRes?.statusCode || '—'}
                          </span>
                        </div>
                        <div className="text-[10px] text-[#5E7B96] line-clamp-3">{wordRes?.explanation || 'No word identification recorded.'}</div>
                      </div>
                      <div className="p-2.5 rounded-xl border border-[#E6F3FC] dark:border-[#213652] space-y-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-bold flex items-center gap-1"><MessageSquareText size={12} /> Sentence</span>
                          <span className={`px-1.5 py-0.5 rounded font-mono text-[9px] font-bold ${badgeClass(sentRes?.statusCode)}`}>
                            {sentRes?.statusCode || '—'}
                          </span>
                        </div>
                        <div className="text-[10px] text-[#5E7B96] line-clamp-3">{sentRes?.explanation || 'No sentence identification recorded.'}</div>
                      </div>
                      <div className="p-2.5 rounded-xl border border-[#E6F3FC] dark:border-[#213652] space-y-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-bold flex items-center gap-1"><AudioLines size={12} /> Voice</span>
                          <span className={`px-1.5 py-0.5 rounded font-mono text-[9px] font-bold ${badgeClass(audioRes?.statusCode)}`}>
                            {audioRes?.statusCode || (selectedContrib.audio ? 'CHECKED' : 'NO AUDIO')}
                          </span>
                        </div>
                        <div className="text-[10px] text-[#5E7B96] line-clamp-3">
                          {audioRes?.explanation || 'No audio attached.'}
                        </div>
                      </div>
                    </div>

                    {/* Quick Override Identification Form */}
                    {showOverridePanel && (
                      <form
                        onSubmit={handleOverrideClassification}
                        className="p-3.5 rounded-2xl bg-purple-50/70 dark:bg-purple-950/25 border border-purple-200 dark:border-purple-800 space-y-2.5"
                      >
                        <div className="font-bold text-purple-900 dark:text-purple-200 flex items-center gap-1.5">
                          <Shield size={13} /> Override Identification Result (Audit Logged)
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <select
                            value={overrideCategory}
                            onChange={e => setOverrideCategory(e.target.value)}
                            aria-label="Override contribution category"
                            className="px-2.5 py-1.5 rounded-lg border border-purple-200 dark:border-purple-800 bg-white dark:bg-[#0D192B]"
                          >
                            <option value="">Keep detected category</option>
                            <option value="WORD_ONLY">WORD_ONLY</option>
                            <option value="WORD_WITH_AUDIO">WORD_WITH_AUDIO</option>
                            <option value="WORD_WITH_AUDIO_AND_TRANSLATION">WORD_WITH_AUDIO_AND_TRANSLATION</option>
                            <option value="SENTENCE_ONLY">SENTENCE_ONLY</option>
                            <option value="SENTENCE_WITH_AUDIO">SENTENCE_WITH_AUDIO</option>
                            <option value="SENTENCE_WITH_AUDIO_AND_TRANSLATION">SENTENCE_WITH_AUDIO_AND_TRANSLATION</option>
                            <option value="DIALECT_VARIATION">DIALECT_VARIATION</option>
                            <option value="CORRECTION">CORRECTION</option>
                          </select>
                          <select
                            value={overrideWordStatus}
                            onChange={e => setOverrideWordStatus(e.target.value)}
                            aria-label="Override word status"
                            className="px-2.5 py-1.5 rounded-lg border border-purple-200 dark:border-purple-800 bg-white dark:bg-[#0D192B]"
                          >
                            <option value="">Word status (unchanged)</option>
                            <option value="NEW_WORD">NEW_WORD</option>
                            <option value="EXISTING_WORD">EXISTING_WORD</option>
                            <option value="POSSIBLE_DUPLICATE">POSSIBLE_DUPLICATE</option>
                            <option value="NEW_MEANING">NEW_MEANING</option>
                            <option value="DIALECT_VARIATION">DIALECT_VARIATION</option>
                          </select>
                          <select
                            value={overrideSentenceStatus}
                            onChange={e => setOverrideSentenceStatus(e.target.value)}
                            aria-label="Override sentence status"
                            className="px-2.5 py-1.5 rounded-lg border border-purple-200 dark:border-purple-800 bg-white dark:bg-[#0D192B]"
                          >
                            <option value="">Sentence status (unchanged)</option>
                            <option value="NEW_SENTENCE">NEW_SENTENCE</option>
                            <option value="EXISTING_SENTENCE">EXISTING_SENTENCE</option>
                            <option value="POSSIBLE_DUPLICATE">POSSIBLE_DUPLICATE</option>
                            <option value="NEW_TRANSLATION">NEW_TRANSLATION</option>
                            <option value="DIALECT_VARIATION">DIALECT_VARIATION</option>
                          </select>
                          <select
                            value={overrideAudioStatus}
                            onChange={e => setOverrideAudioStatus(e.target.value)}
                            aria-label="Override audio status"
                            className="px-2.5 py-1.5 rounded-lg border border-purple-200 dark:border-purple-800 bg-white dark:bg-[#0D192B]"
                          >
                            <option value="">Audio status (unchanged)</option>
                            <option value="NEW_AUDIO">NEW_AUDIO</option>
                            <option value="NEW_PRONUNCIATION_RECORDING">NEW_PRONUNCIATION_RECORDING</option>
                            <option value="EXACT_AUDIO_DUPLICATE">EXACT_AUDIO_DUPLICATE</option>
                            <option value="POSSIBLE_SIMILAR_AUDIO">POSSIBLE_SIMILAR_AUDIO</option>
                            <option value="NEEDS_REVIEW">NEEDS_REVIEW</option>
                          </select>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-[120px_1fr] gap-2">
                          <input
                            type="number"
                            min={0}
                            max={500}
                            value={overridePtsInput}
                            onChange={e => setOverridePtsInput(e.target.value)}
                            placeholder="Proposed pts"
                            className="px-2.5 py-1.5 rounded-lg border border-purple-200 dark:border-purple-800 bg-white dark:bg-[#0D192B] font-mono"
                          />
                          <input
                            type="text"
                            required
                            minLength={5}
                            value={overrideReason}
                            onChange={e => setOverrideReason(e.target.value)}
                            placeholder="Documented reason for override (min 5 chars)..."
                            className="px-2.5 py-1.5 rounded-lg border border-purple-200 dark:border-purple-800 bg-white dark:bg-[#0D192B]"
                          />
                        </div>
                        <div className="flex justify-end">
                          <button
                            type="submit"
                            disabled={savingOverride}
                            className="px-3.5 py-1.5 rounded-full bg-purple-700 text-white font-semibold disabled:opacity-50"
                          >
                            {savingOverride ? 'Saving Override...' : 'Save Identification Override'}
                          </button>
                        </div>
                      </form>
                    )}

                    {/* Audio Playback & Fingerprint Metadata */}
                    {selectedContrib.audio && (
                      <div className="p-3 rounded-2xl border border-[#D9ECF8] dark:border-[#213652] space-y-2">
                        <div className="font-mono tabular-nums text-[11px] flex flex-wrap gap-x-3 gap-y-0.5">
                          <span>QA: <strong>{selectedContrib.audio.qualityScore}/100</strong></span>
                          <span>Duration: {selectedContrib.audio.durationSec}s</span>
                          <span>Silence: {Math.round(selectedContrib.audio.silenceRatio * 100)}%</span>
                          {selectedContrib.audio.clippingDetected && (
                            <span className="text-red-600 font-bold">Clipping</span>
                          )}
                        </div>
                        <div className="text-[10px] font-mono text-[#5E7B96]">
                          SHA-256: {selectedContrib.audio.sha256.slice(0, 16)}… · Fingerprints detect duplicate files only (not speaker identity).
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => handlePlayAudio(selectedContrib.id)}
                            className="px-3 py-1.5 rounded-full bg-[#EAF6FF] dark:bg-[#1B3554] text-[#1A73C7] font-semibold inline-flex items-center gap-1"
                          >
                            <Volume2 size={13} /> Play Contributor Recording
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              playPreviewTts(selectedContrib.wordRomanized || selectedContrib.sentenceText || 'khurumjari')
                            }
                            className="px-3 py-1.5 rounded-full border border-[#D9ECF8] dark:border-[#213652] font-semibold inline-flex items-center gap-1"
                          >
                            <Volume2 size={13} /> Reference TTS
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Duplicate Audio Safety Guard */}
                    {isExactAudioDup && (
                      <label className="flex items-center gap-2 p-2.5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={allowDuplicateOverride}
                          onChange={e => setAllowDuplicateOverride(e.target.checked)}
                          className="accent-red-600"
                        />
                        <span>Allow exact duplicate audio reward override (requires reason below)</span>
                      </label>
                    )}

                    {/* Points & Feedback */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <label className="space-y-1">
                        <span className="font-semibold">Approved Reward Points (Server Verified)</span>
                        <input
                          type="number"
                          min={0}
                          max={500}
                          value={overridePoints}
                          onChange={e => setOverridePoints(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] font-mono tabular-nums"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="font-semibold">Review Feedback / Reason</span>
                        <input
                          type="text"
                          value={reviewComment}
                          onChange={e => setReviewComment(e.target.value)}
                          placeholder="Required for rejection/changes"
                          className="w-full px-3 py-2 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B]"
                        />
                      </label>
                    </div>

                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleReviewAction(isEditing ? 'edit_and_approve' : 'approve', true)}
                        className="px-3.5 py-2 rounded-full bg-emerald-600 text-white font-semibold inline-flex items-center gap-1"
                      >
                        <CheckCircle2 size={14} /> Approve & Publish
                      </button>
                      {selectedContrib.audio && (
                        <button
                          type="button"
                          onClick={() => handleReviewAction('approve_audio_only', true)}
                          className="px-3 py-2 rounded-full bg-[#32A0F2] text-white font-semibold inline-flex items-center gap-1"
                        >
                          <AudioLines size={13} /> Approve Audio Only
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleReviewAction('approve_dialect', true)}
                        className="px-3 py-2 rounded-full border border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 font-semibold"
                      >
                        Approve Dialect
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReviewAction('merge', false)}
                        className="px-3 py-2 rounded-full border border-[#D9ECF8] dark:border-[#213652] font-semibold inline-flex items-center gap-1"
                      >
                        <GitMerge size={13} /> Merge Duplicate
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReviewAction('request_correction', false)}
                        className="px-3 py-2 rounded-full bg-amber-500 text-white font-semibold"
                      >
                        Request Correction
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReviewAction('reject', false)}
                        className="px-3 py-2 rounded-full bg-red-600 text-white font-semibold inline-flex items-center gap-1"
                      >
                        <XCircle size={14} /> Reject Duplicate / Claim
                      </button>
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* 4. POINTS RULES */}
      {activePage === 'points_rules' && globalConfig && (
        <div className="space-y-5 text-xs">
          <form
            onSubmit={handleSaveGlobalConfig}
            className="rounded-3xl bg-white/95 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] p-6 space-y-4"
          >
            <h3 className="text-sm font-bold text-[#142333] dark:text-white">
              Conversion Rates, Redemption Limits & Monthly Caps
            </h3>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <label className="space-y-1">
                <span className="font-semibold">₹ INR per Point (0.10 = ₹10/100pts)</span>
                <input
                  type="number"
                  step="0.01"
                  value={globalConfig.pointToInrRate}
                  onChange={e => setGlobalConfig({ ...globalConfig, pointToInrRate: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] font-mono tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Min Redemption (pts)</span>
                <input
                  type="number"
                  value={globalConfig.minRedemptionPoints}
                  onChange={e => setGlobalConfig({ ...globalConfig, minRedemptionPoints: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] font-mono tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Min Withdrawal (₹)</span>
                <input
                  type="number"
                  value={globalConfig.minWithdrawalInr}
                  onChange={e => setGlobalConfig({ ...globalConfig, minWithdrawalInr: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] font-mono tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Max Daily Points / User</span>
                <input
                  type="number"
                  value={globalConfig.maxDailyRewardPoints}
                  onChange={e => setGlobalConfig({ ...globalConfig, maxDailyRewardPoints: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] font-mono tabular-nums"
                />
              </label>
            </div>
            <button type="submit" className="px-4 py-2 rounded-full bg-gradient-to-r from-[#5EC8FF] to-[#32A0F2] text-white font-semibold">
              Save Global Conversion Settings
            </button>
          </form>

          <div className="rounded-3xl bg-white/95 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E6F3FC] dark:border-[#213652] font-bold">
              Per-Contribution Reward Rules
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-[#E6F3FC] dark:border-[#213652] text-[#5E7B96]">
                    <th className="py-2.5 px-4">Rule</th>
                    <th className="py-2.5 px-4">Base Pts</th>
                    <th className="py-2.5 px-4">Audio Bonus</th>
                    <th className="py-2.5 px-4">Quality Bonus</th>
                    <th className="py-2.5 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFF7FD] dark:divide-[#1E314A]">
                  {rules.map((r, idx) => (
                    <tr key={r.ruleKey}>
                      <td className="py-2.5 px-4 font-semibold">{r.label}</td>
                      <td className="py-2 px-4">
                        <input
                          type="number"
                          value={r.basePoints}
                          onChange={e => {
                            const next = [...rules];
                            next[idx] = { ...r, basePoints: Number(e.target.value) };
                            setRules(next);
                          }}
                          className="w-20 px-2 py-1 rounded-lg border border-[#D9ECF8] dark:border-[#213652] font-mono tabular-nums"
                        />
                      </td>
                      <td className="py-2 px-4">
                        <input
                          type="number"
                          value={r.audioBonusPoints}
                          onChange={e => {
                            const next = [...rules];
                            next[idx] = { ...r, audioBonusPoints: Number(e.target.value) };
                            setRules(next);
                          }}
                          className="w-20 px-2 py-1 rounded-lg border border-[#D9ECF8] dark:border-[#213652] font-mono tabular-nums"
                        />
                      </td>
                      <td className="py-2 px-4">
                        <input
                          type="number"
                          value={r.qualityBonusPoints}
                          onChange={e => {
                            const next = [...rules];
                            next[idx] = { ...r, qualityBonusPoints: Number(e.target.value) };
                            setRules(next);
                          }}
                          className="w-20 px-2 py-1 rounded-lg border border-[#D9ECF8] dark:border-[#213652] font-mono tabular-nums"
                        />
                      </td>
                      <td className="py-2 px-4 text-right">
                        <button
                          onClick={() => handleSaveRule(r)}
                          className="px-3 py-1 rounded-full bg-[#EAF6FF] dark:bg-[#1B3554] text-[#1A73C7] font-semibold"
                        >
                          Save
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 5. CONTRIBUTOR MANAGEMENT & 6. WALLET MANAGEMENT */}
      {(activePage === 'contributor_management' || activePage === 'wallet_management') && (
        <div className="space-y-5 text-xs">
          {activePage === 'wallet_management' && (
            <form
              onSubmit={handleReversePoints}
              className="rounded-3xl bg-white/95 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] p-5 space-y-3"
            >
              <div className="font-bold text-[#142333] dark:text-white">
                Manual Reward Reversal (Immutable Ledger Entry)
              </div>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <select
                  required
                  value={reverseUserId}
                  onChange={e => setReverseUserId(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B]"
                >
                  <option value="">Select contributor...</option>
                  {contributors.map(u => (
                    <option key={u.id} value={u.id}>
                      {u.displayName} ({u.pointsWallet.approvedPoints} pts)
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  required
                  value={reversePoints}
                  onChange={e => setReversePoints(e.target.value)}
                  placeholder="Points to reverse"
                  className="px-3 py-2 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] font-mono"
                />
                <input
                  type="text"
                  required
                  minLength={5}
                  value={reverseReason}
                  onChange={e => setReverseReason(e.target.value)}
                  placeholder="Documented audit reason..."
                  className="px-3 py-2 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B]"
                />
                <button type="submit" className="px-4 py-2 rounded-full bg-red-600 text-white font-semibold">
                  Reverse Approved Points
                </button>
              </div>
            </form>
          )}

          <div className="rounded-3xl bg-white/95 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-[#E6F3FC] dark:border-[#213652] text-[#5E7B96]">
                    <th className="py-2.5 px-4">Contributor</th>
                    <th className="py-2.5 px-4">Roles</th>
                    <th className="py-2.5 px-4 text-right">Approved / Pending Pts</th>
                    <th className="py-2.5 px-4 text-right">Cash / Paid (₹)</th>
                    <th className="py-2.5 px-4">Masked UPI</th>
                    {activePage === 'contributor_management' && <th className="py-2.5 px-4 text-right">Grant Role</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFF7FD] dark:divide-[#1E314A]">
                  {contributors.map(u => (
                    <tr key={u.id}>
                      <td className="py-2.5 px-4">
                        <div className="font-semibold">{u.displayName}</div>
                        <div className="text-[11px] text-[#5E7B96]">{u.email}</div>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[11px]">{(u.roles || []).join(', ')}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {u.pointsWallet.approvedPoints} / {u.pointsWallet.pendingPoints}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {formatInr(u.cashWallet.availableBalanceInr)} / {formatInr(u.cashWallet.totalPaidInr)}
                      </td>
                      <td className="py-2.5 px-4 font-mono">{u.cashWallet.upiIdMasked || '—'}</td>
                      {activePage === 'contributor_management' && (
                        <td className="py-2.5 px-4 text-right space-x-1 whitespace-nowrap">
                          {(['reviewer', 'administrator'] as const).map(role => (
                            <button
                              key={role}
                              onClick={() => handleGrantRole(u.id, role)}
                              className="px-2.5 py-1 rounded-full border border-[#D9ECF8] dark:border-[#213652] text-[11px] font-semibold"
                            >
                              + {role}
                            </button>
                          ))}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 7. WITHDRAWAL APPROVALS & 8. PAYOUT MANAGEMENT */}
      {(activePage === 'withdrawal_approvals' || activePage === 'payout_management') && (
        <div className="space-y-4 text-xs">
          <div className="rounded-3xl bg-[#F0F9FF] dark:bg-[#122238] border border-[#CBE6F8] dark:border-[#243E5F] p-4 text-[#4D657C] dark:text-[#9CB7D1]">
            Manual Administrator-Verified UPI Workflow: Confirm account ownership & compliance before approving. Recording an actual UPI payment/UTR reference (min 6 chars) is strictly enforced before marking any payout <strong>Paid</strong>.
          </div>

          <div className="rounded-3xl bg-white/95 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] divide-y divide-[#EFF7FD] dark:divide-[#1E314A]">
            {withdrawals.length === 0 ? (
              <div className="p-8 text-center text-[#5E7B96]">No withdrawal requests submitted yet.</div>
            ) : (
              withdrawals.map(w => (
                <div key={w.id} className="p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono font-bold text-[#142333] dark:text-white">{w.requestCode}</span> ·{' '}
                      <span>{w.userName} ({w.userEmail})</span> ·{' '}
                      <strong className="font-mono tabular-nums text-emerald-600">{formatInr(w.amountInr)}</strong>
                    </div>
                    <span className="font-mono font-semibold uppercase">{w.status}</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-mono text-[#5E7B96]">
                      UPI: {revealedUpiMap[w.id] || w.upiIdSnapshotMasked}
                    </span>
                    <button
                      onClick={() => handleInspectUpi(w)}
                      className="px-2.5 py-1 rounded-full border border-[#D9ECF8] dark:border-[#213652] text-[11px] font-semibold"
                    >
                      Audit-Logged UPI Reveal
                    </button>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={complianceMap[w.id] ?? w.complianceVerified}
                        onChange={e => setComplianceMap(prev => ({ ...prev, [w.id]: e.target.checked }))}
                        className="accent-[#32A0F2]"
                      />
                      <span>Ownership & compliance verified</span>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={payoutRefMap[w.id] ?? w.paymentReference ?? ''}
                      onChange={e => setPayoutRefMap(prev => ({ ...prev, [w.id]: e.target.value }))}
                      placeholder="Actual UPI UTR / Payment Reference (required for Paid)"
                      className="px-3 py-2 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] font-mono"
                    />
                    <input
                      type="text"
                      value={payoutNoteMap[w.id] ?? w.adminNote ?? ''}
                      onChange={e => setPayoutNoteMap(prev => ({ ...prev, [w.id]: e.target.value }))}
                      placeholder="Internal audit note..."
                      className="px-3 py-2 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B]"
                    />
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {w.status === 'pending' && (
                      <button
                        onClick={() => handleTransitionWithdrawal(w, 'under_review')}
                        className="px-3 py-1.5 rounded-full border border-[#D9ECF8] font-semibold"
                      >
                        Mark Under Review
                      </button>
                    )}
                    {(w.status === 'pending' || w.status === 'under_review') && (
                      <button
                        onClick={() => handleTransitionWithdrawal(w, 'approved')}
                        className="px-3 py-1.5 rounded-full bg-[#32A0F2] text-white font-semibold"
                      >
                        Approve Withdrawal
                      </button>
                    )}
                    {(w.status === 'approved' || w.status === 'failed') && (
                      <button
                        onClick={() => handleTransitionWithdrawal(w, 'processing')}
                        className="px-3 py-1.5 rounded-full bg-amber-500 text-white font-semibold"
                      >
                        Mark Processing
                      </button>
                    )}
                    {(w.status === 'approved' || w.status === 'processing') && (
                      <button
                        onClick={() => handleTransitionWithdrawal(w, 'paid')}
                        className="px-3.5 py-1.5 rounded-full bg-emerald-600 text-white font-semibold"
                      >
                        Confirm UPI Paid
                      </button>
                    )}
                    {w.status !== 'paid' && w.status !== 'rejected' && (
                      <button
                        onClick={() => handleTransitionWithdrawal(w, 'rejected')}
                        className="px-3 py-1.5 rounded-full bg-red-600 text-white font-semibold"
                      >
                        Reject & Refund Balance
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 9. REWARD BUDGET */}
      {activePage === 'reward_budget' && budget && (
        <div className="space-y-5 text-xs">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="rounded-3xl bg-white/95 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] p-5">
              <div className="text-[#5E7B96]">Total Allocated</div>
              <div className="text-xl font-bold font-mono tabular-nums mt-1">{formatInr(budget.totalAllocatedInr)}</div>
            </div>
            <div className="rounded-3xl bg-white/95 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] p-5">
              <div className="text-[#5E7B96]">Available Budget</div>
              <div className="text-xl font-bold font-mono tabular-nums mt-1 text-emerald-600">{formatInr(budget.availableBudgetInr)}</div>
            </div>
            <div className="rounded-3xl bg-white/95 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] p-5">
              <div className="text-[#5E7B96]">Approved Unpaid</div>
              <div className="text-xl font-bold font-mono tabular-nums mt-1 text-amber-600">{formatInr(budget.approvedUnpaidInr)}</div>
            </div>
            <div className="rounded-3xl bg-white/95 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] p-5">
              <div className="text-[#5E7B96]">Total Paid</div>
              <div className="text-xl font-bold font-mono tabular-nums mt-1 text-[#1A73C7]">{formatInr(budget.totalPaidInr)}</div>
            </div>
            <div className="rounded-3xl bg-white/95 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] p-5">
              <div className="text-[#5E7B96]">Monthly Spent</div>
              <div className="text-xl font-bold font-mono tabular-nums mt-1">{formatInr(budget.monthlySpentInr)}</div>
            </div>
          </div>

          <form
            onSubmit={handleAdjustBudget}
            className="rounded-3xl bg-white/95 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] p-6 space-y-4"
          >
            <h3 className="text-sm font-bold text-[#142333] dark:text-white">
              Confirmed Reward Budget Adjustment ({budget.fiscalMonth})
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <input
                type="number"
                step="0.01"
                required
                value={budgetDelta}
                onChange={e => setBudgetDelta(e.target.value)}
                placeholder="Delta INR (e.g. 5000 or -1000)"
                className="px-3.5 py-2.5 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] font-mono tabular-nums"
              />
              <input
                type="text"
                required
                value={budgetNote}
                onChange={e => setBudgetNote(e.target.value)}
                placeholder="Required authorization note..."
                className="px-3.5 py-2.5 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B]"
              />
            </div>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={budgetConfirm}
                onChange={e => setBudgetConfirm(e.target.checked)}
                className="accent-[#32A0F2]"
              />
              <span>I confirm this financial pool adjustment for audit logging</span>
            </label>
            <button type="submit" className="px-4 py-2 rounded-full bg-gradient-to-r from-[#5EC8FF] to-[#32A0F2] text-white font-semibold">
              Apply Budget Adjustment
            </button>
          </form>
        </div>
      )}

      {/* 10. FRAUD MONITORING */}
      {activePage === 'fraud_monitoring' && (
        <div className="rounded-3xl bg-white/95 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] divide-y divide-[#EFF7FD] dark:divide-[#1E314A] text-xs">
          {fraudFlags.length === 0 ? (
            <div className="p-8 text-center text-[#5E7B96]">No fraud or duplicate checksum flags recorded.</div>
          ) : (
            fraudFlags.map(f => (
              <div key={f.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="font-bold">
                    <AlertTriangle size={13} className="inline text-amber-600 mr-1" />
                    {f.flagType.replace(/_/g, ' ')} · Severity: {f.severity} · Status: {f.status}
                  </div>
                  <div className="text-[#5E7B96]">{f.details} {f.userEmail ? `(${f.userEmail})` : ''}</div>
                </div>
                {f.status === 'open' && (
                  <div className="flex gap-2">
                    <button
                      onClick={() => handleResolveFraud(f.id, 'dismissed')}
                      className="px-3 py-1.5 rounded-full border border-[#D9ECF8] font-semibold"
                    >
                      Dismiss (Legitimate)
                    </button>
                    <button
                      onClick={() => handleResolveFraud(f.id, 'action_taken')}
                      className="px-3 py-1.5 rounded-full bg-red-600 text-white font-semibold"
                    >
                      Mark Action Taken
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* 11. REWARD REPORTS */}
      {activePage === 'reward_reports' && (
        <div className="rounded-3xl bg-white/95 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] p-6 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#142333] dark:text-white">Financial & Contribution Reports</h3>
              <p className="text-[#5E7B96]">Export audited payout records and reward expenditure statements.</p>
            </div>
            <div className="flex gap-2">
              <a
                href="/api/rewards/admin/reports/export?format=csv"
                target="_blank"
                rel="noreferrer"
                className="px-4 py-2 rounded-full bg-gradient-to-r from-[#5EC8FF] to-[#32A0F2] text-white font-semibold"
              >
                Download CSV Report
              </a>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono tabular-nums">
            <div className="p-4 rounded-2xl bg-[#F7FBFF] dark:bg-[#0D192B]">
              Total Submissions: <strong>{contributions.length}</strong>
            </div>
            <div className="p-4 rounded-2xl bg-[#F7FBFF] dark:bg-[#0D192B]">
              Approved: <strong>{contributions.filter(c => c.status === 'approved').length}</strong>
            </div>
            <div className="p-4 rounded-2xl bg-[#F7FBFF] dark:bg-[#0D192B]">
              Withdrawals: <strong>{withdrawals.length}</strong>
            </div>
            <div className="p-4 rounded-2xl bg-[#F7FBFF] dark:bg-[#0D192B]">
              Paid Payouts: <strong>{payouts.length}</strong>
            </div>
          </div>
        </div>
      )}

      {/* 12. AUDIT LOGS */}
      {activePage === 'audit_logs' && (
        <div className="rounded-3xl bg-white/95 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] overflow-hidden text-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-[#E6F3FC] dark:border-[#213652] text-[#5E7B96]">
                  <th className="py-2.5 px-4">Action</th>
                  <th className="py-2.5 px-4">Actor</th>
                  <th className="py-2.5 px-4">Details</th>
                  <th className="py-2.5 px-4 text-right">Financial / Pts</th>
                  <th className="py-2.5 px-4 text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFF7FD] dark:divide-[#1E314A]">
                {auditLogs.map(log => (
                  <tr key={log.id}>
                    <td className="py-2.5 px-4 font-mono font-semibold">{log.action}</td>
                    <td className="py-2.5 px-4">{log.actorEmail || log.actorRole}</td>
                    <td className="py-2.5 px-4 text-[#4D657C] dark:text-[#9CB7D1]">{log.details}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {log.financialDeltaInr ? formatInr(log.financialDeltaInr) : ''} {log.pointsDelta ? `${log.pointsDelta} pts` : ''}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#5E7B96]">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
