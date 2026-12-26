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
    setOverridePoints(String(c.assignedPoints || 10));
    setIsEditing(false);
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
    action: 'approve' | 'edit_and_approve' | 'reject' | 'request_correction' | 'mark_duplicate',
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

            {/* Review Inspector */}
            <div className="rounded-3xl bg-white/95 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] p-5 text-xs space-y-4">
              {!selectedContrib ? (
                <div className="py-12 text-center text-[#5E7B96]">
                  Select any submission from the queue to inspect language fields, automated checks, audio quality, and assign rewards.
                </div>
              ) : (
                <>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-mono text-[11px] text-[#5E7B96]">{selectedContrib.contributionCode}</div>
                      <h3 className="text-base font-bold text-[#142333] dark:text-white">
                        {selectedContrib.wordRomanized || selectedContrib.sentenceText || selectedContrib.targetEntryCode}
                      </h3>
                    </div>
                    <button
                      onClick={() => setIsEditing(!isEditing)}
                      className="px-3 py-1 rounded-full border border-[#D9ECF8] dark:border-[#213652] font-semibold inline-flex items-center gap-1"
                    >
                      <Edit3 size={12} /> {isEditing ? 'Done Editing' : 'Edit Fields'}
                    </button>
                  </div>

                  {isEditing ? (
                    <div className="space-y-2">
                      <input
                        type="text"
                        value={editFields.wordRomanized}
                        onChange={e => setEditFields({ ...editFields, wordRomanized: e.target.value })}
                        placeholder="Romanized word"
                        className="w-full px-3 py-2 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B]"
                      />
                      <input
                        type="text"
                        value={editFields.wordMeitei}
                        onChange={e => setEditFields({ ...editFields, wordMeitei: e.target.value })}
                        placeholder="Meitei Mayek"
                        className="w-full px-3 py-2 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] font-meetei"
                      />
                      <input
                        type="text"
                        value={editFields.meaning}
                        onChange={e => setEditFields({ ...editFields, meaning: e.target.value })}
                        placeholder="Meaning"
                        className="w-full px-3 py-2 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B]"
                      />
                      <input
                        type="text"
                        value={editFields.dialect}
                        onChange={e => setEditFields({ ...editFields, dialect: e.target.value })}
                        placeholder="Dialect"
                        className="w-full px-3 py-2 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B]"
                      />
                    </div>
                  ) : (
                    <div className="space-y-1 text-[#4D657C] dark:text-[#9CB7D1]">
                      <div><strong>Meitei Mayek:</strong> <span className="font-meetei">{selectedContrib.wordMeitei || '—'}</span></div>
                      <div><strong>English / Meaning:</strong> {selectedContrib.meaning || selectedContrib.wordEnglish || selectedContrib.sentenceTranslation || '—'}</div>
                      <div><strong>Dialect:</strong> {selectedContrib.dialect} · <strong>POS:</strong> {selectedContrib.partOfSpeech}</div>
                      {selectedContrib.alternativeSpellings.length > 0 && (
                        <div><strong>Alt Spellings:</strong> {selectedContrib.alternativeSpellings.join(', ')}</div>
                      )}
                      {selectedContrib.correctionNotes && (
                        <div><strong>Correction Note:</strong> {selectedContrib.correctionNotes}</div>
                      )}
                      <div><strong>Contributor:</strong> {selectedContrib.contributorName} ({selectedContrib.contributorEmail})</div>
                    </div>
                  )}

                  {/* Automated Verification Warnings */}
                  <div className="p-3 rounded-2xl bg-[#F0F9FF] dark:bg-[#0D192B] border border-[#CBE6F8] dark:border-[#213652] space-y-1">
                    <div className="font-semibold text-[#142333] dark:text-white">
                      Automated Assistive Checks (Similarity: {Math.round((selectedContrib.similarityScore || 0) * 100)}%)
                    </div>
                    {selectedContrib.autoVerificationJson?.warnings?.length ? (
                      selectedContrib.autoVerificationJson.warnings.map((w, i) => (
                        <div key={i} className="text-amber-600">{w}</div>
                      ))
                    ) : (
                      <div className="text-emerald-600">All automated script, completeness, and duplicate checks passed.</div>
                    )}
                  </div>

                  {/* Audio & Comparison */}
                  {selectedContrib.audio && (
                    <div className="p-3 rounded-2xl border border-[#D9ECF8] dark:border-[#213652] space-y-2">
                      <div className="font-mono tabular-nums">
                        Audio QA: <strong>{selectedContrib.audio.qualityScore}/100</strong> · {selectedContrib.audio.durationSec}s · Silence {Math.round(selectedContrib.audio.silenceRatio * 100)}%
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          onClick={() => handlePlayAudio(selectedContrib.id)}
                          className="px-3 py-1.5 rounded-full bg-[#EAF6FF] dark:bg-[#1B3554] text-[#1A73C7] font-semibold inline-flex items-center gap-1"
                        >
                          <Volume2 size={13} /> Play Contributor Recording
                        </button>
                        <button
                          onClick={() =>
                            playPreviewTts(selectedContrib.wordRomanized || selectedContrib.sentenceText || 'khurumjari')
                          }
                          className="px-3 py-1.5 rounded-full border border-[#D9ECF8] dark:border-[#213652] font-semibold inline-flex items-center gap-1"
                        >
                          <Volume2 size={13} /> Compare Reference Audio
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Points & Feedback */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <label className="space-y-1">
                      <span className="font-semibold">Reward Points (Server Verified)</span>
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
                      onClick={() => handleReviewAction(isEditing ? 'edit_and_approve' : 'approve', true)}
                      className="px-4 py-2 rounded-full bg-emerald-600 text-white font-semibold inline-flex items-center gap-1"
                    >
                      <CheckCircle2 size={14} /> Approve & Publish
                    </button>
                    <button
                      onClick={() => handleReviewAction('request_correction', false)}
                      className="px-3.5 py-2 rounded-full bg-amber-500 text-white font-semibold"
                    >
                      Request Correction
                    </button>
                    <button
                      onClick={() => handleReviewAction('mark_duplicate', false)}
                      className="px-3.5 py-2 rounded-full border border-[#D9ECF8] dark:border-[#213652] font-semibold"
                    >
                      Mark Duplicate
                    </button>
                    <button
                      onClick={() => handleReviewAction('reject', false)}
                      className="px-3.5 py-2 rounded-full bg-red-600 text-white font-semibold inline-flex items-center gap-1"
                    >
                      <XCircle size={14} /> Reject
                    </button>
                  </div>
                </>
              )}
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
