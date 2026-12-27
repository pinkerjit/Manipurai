import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  BookPlus,
  MessageSquarePlus,
  Mic,
  History,
  Coins,
  IndianRupee,
  ArrowUpRight,
  Receipt,
  LogIn,
  Menu,
  X,
  Volume2,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Clock,
  Keyboard,
} from 'lucide-react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { auth, signInWithGoogle } from '../../lib/firebase';
import { MANIPURI_DIALECTS, meiteiMayekToRoman, romanToMeiteiMayek } from '../../utils/linguistics';
import { p5Fetch } from '../phase5/phase5Api';
import { ContributorAudioCapture } from './ContributorAudioCapture';
import { ContributorWalletsPanel } from './ContributorWalletsPanel';
import { UnifiedContributionSection } from './UnifiedContributionSection';
import {
  CONTRIBUTION_CONSENT_DEFAULT,
  type CashTxRecord,
  type CashWallet,
  type ContributionRecord,
  type GlobalRewardsConfig,
  type PayoutRecord,
  type PointsTxRecord,
  type PointsWallet,
  type RewardsRule,
  type WithdrawalRecord,
  formatContributionLabel,
  formatInr,
} from './RewardsTypes';

type ContributorNav =
  | 'dashboard'
  | 'contribute'
  | 'submit_word'
  | 'submit_sentence'
  | 'record_audio'
  | 'history'
  | 'points_wallet'
  | 'cash_rewards'
  | 'withdraw_money'
  | 'payout_history';

const NAV_ITEMS: { id: ContributorNav; label: string; icon: React.ComponentType<any> }[] = [
  { id: 'dashboard', label: 'Contributor Dashboard', icon: LayoutDashboard },
  { id: 'contribute', label: 'Contribute (Words, Sentences & Audio)', icon: BookPlus },
  { id: 'history', label: 'Contribution History', icon: History },
  { id: 'points_wallet', label: 'Points Wallet', icon: Coins },
  { id: 'cash_rewards', label: 'Cash Rewards', icon: IndianRupee },
  { id: 'withdraw_money', label: 'Withdraw Money', icon: ArrowUpRight },
  { id: 'payout_history', label: 'Payout History', icon: Receipt },
];

interface Props {
  onOpenKeyboard: () => void;
  defaultSubTab?: string;
}

const EMPTY_PTS_WALLET: PointsWallet = {
  id: 'unauth',
  totalEarnedPoints: 0,
  pendingPoints: 0,
  approvedPoints: 0,
  redeemedPoints: 0,
  reversedPoints: 0,
};

const EMPTY_CASH_WALLET: CashWallet = {
  id: 'unauth',
  availableBalanceInr: 0,
  lockedWithdrawalInr: 0,
  totalPaidInr: 0,
  upiIdMasked: null,
  accountHolderName: null,
  payoutVerified: false,
  hasUpi: false,
};

export const ContributorRewardsPortal: React.FC<Props> = ({ onOpenKeyboard, defaultSubTab }) => {
  const initialPage = (
    NAV_ITEMS.some(n => n.id === defaultSubTab) ? defaultSubTab : 'dashboard'
  ) as ContributorNav;
  const [activeNav, setActiveNav] = useState<ContributorNav>(initialPage);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [fbUser, setFbUser] = useState<FirebaseUser | null>(auth?.currentUser || null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ msg: string; isError?: boolean } | null>(null);

  const [rules, setRules] = useState<RewardsRule[]>([]);
  const [globalConfig, setGlobalConfig] = useState<GlobalRewardsConfig>({
    pointToInrRate: 0.1,
    minRedemptionPoints: 1000,
    minWithdrawalInr: 100,
    maxDailyRewardPoints: 500,
    maxMonthlyRewardPoints: 5000,
    dailySubmissionLimit: 30,
    eligibilityNote: 'Verified registered contributors.',
    expiryDays: null,
    monthlyBudgetCapInr: 25000,
  });
  const [budgetAvailableInr, setBudgetAvailableInr] = useState(25000);
  const [pointsWallet, setPointsWallet] = useState<PointsWallet>(EMPTY_PTS_WALLET);
  const [cashWallet, setCashWallet] = useState<CashWallet>(EMPTY_CASH_WALLET);
  const [contributions, setContributions] = useState<ContributionRecord[]>([]);
  const [recentApproved, setRecentApproved] = useState<any[]>([]);
  const [pointsTransactions, setPointsTransactions] = useState<PointsTxRecord[]>([]);
  const [cashTransactions, setCashTransactions] = useState<CashTxRecord[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRecord[]>([]);
  const [payouts, setPayouts] = useState<PayoutRecord[]>([]);

  // Word / Dialect / Correction Form State
  const [wordType, setWordType] = useState<
    'word_romanized' | 'word_meitei' | 'english_meaning' | 'dialect_variation' | 'dictionary_correction'
  >('word_romanized');
  const [wordRomanized, setWordRomanized] = useState('');
  const [wordMeitei, setWordMeitei] = useState('');
  const [wordEnglish, setWordEnglish] = useState('');
  const [meaning, setMeaning] = useState('');
  const [partOfSpeech, setPartOfSpeech] = useState('noun');
  const [dialect, setDialect] = useState('Imphal Central Standard');
  const [altSpellings, setAltSpellings] = useState('');
  const [targetEntryCode, setTargetEntryCode] = useState('');
  const [correctionNotes, setCorrectionNotes] = useState('');
  const [sourceReference, setSourceReference] = useState('Community native knowledge');
  const [wordConsent, setWordConsent] = useState({ ...CONTRIBUTION_CONSENT_DEFAULT });
  const [submittingWord, setSubmittingWord] = useState(false);

  // Sentence Form State
  const [sentType, setSentType] = useState<'sentence' | 'sentence_translation'>('sentence');
  const [sentenceText, setSentenceText] = useState('');
  const [sentenceTranslation, setSentenceTranslation] = useState('');
  const [sentDialect, setSentDialect] = useState('Imphal Central Standard');
  const [sentSource, setSentSource] = useState('Everyday Manipuri speech');
  const [sentConsent, setSentConsent] = useState({ ...CONTRIBUTION_CONSENT_DEFAULT });
  const [submittingSent, setSubmittingSent] = useState(false);

  // History Filters & Deletion Request
  const [historyFilter, setHistoryFilter] = useState('all');
  const [deletionTarget, setDeletionTarget] = useState<ContributionRecord | null>(null);
  const [deletionReason, setDeletionReason] = useState('');

  const notify = (msg: string, isError = false) => {
    setToast({ msg, isError });
    window.setTimeout(() => setToast(null), 4200);
  };

  const loadData = async (currentAuthUser: FirebaseUser | null) => {
    try {
      setLoading(true);
      const cfgRes = await p5Fetch('/api/rewards/config');
      const cfgData = await cfgRes.json();
      if (cfgData.rules) setRules(cfgData.rules);
      if (cfgData.globalConfig) setGlobalConfig(cfgData.globalConfig);
      if (cfgData.budgetSummary) setBudgetAvailableInr(cfgData.budgetSummary.availableBudgetInr ?? 0);
      if (cfgData.recentApproved) setRecentApproved(cfgData.recentApproved);

      if (currentAuthUser) {
        const dashRes = await p5Fetch('/api/rewards/dashboard');
        if (dashRes.ok) {
          const dash = await dashRes.json();
          setPointsWallet(dash.pointsWallet || EMPTY_PTS_WALLET);
          setCashWallet(dash.cashWallet || EMPTY_CASH_WALLET);
          setContributions(dash.contributions || []);
          setPointsTransactions(dash.pointsTransactions || []);
          setCashTransactions(dash.cashTransactions || []);
          setWithdrawals(dash.withdrawals || []);
          setPayouts(dash.payouts || []);
          setBudgetAvailableInr(dash.budgetAvailableInr ?? 0);
        }
      } else {
        setPointsWallet(EMPTY_PTS_WALLET);
        setCashWallet(EMPTY_CASH_WALLET);
        setContributions([]);
      }
    } catch {
      notify('Could not load contributor rewards data.', true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!auth) {
      loadData(null);
      return;
    }
    return onAuthStateChanged(auth, u => {
      setFbUser(u);
      loadData(u);
    });
  }, []);

  const handleSignIn = async () => {
    try {
      await signInWithGoogle();
      notify('Signed in with Google.');
    } catch {
      notify('Google Sign-In was cancelled or unavailable.', true);
    }
  };

  const handleSubmitWord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fbUser) return handleSignIn();
    try {
      setSubmittingWord(true);
      const res = await p5Fetch('/api/rewards/contributions', {
        method: 'POST',
        body: JSON.stringify({
          contributionType: wordType,
          script: wordType === 'word_meitei' ? 'meitei_mayek' : 'romanized',
          wordRomanized,
          wordMeitei,
          wordEnglish,
          meaning: meaning || wordEnglish,
          partOfSpeech,
          dialect,
          alternativeSpellings: altSpellings.split(',').map(s => s.trim()).filter(Boolean),
          targetEntryCode: targetEntryCode || null,
          correctionNotes,
          sourceReference,
          consent: wordConsent,
        }),
      });
      const data = await res.json();
      if (!res.ok) return notify(data.error || 'Submission failed.', true);
      notify(`Submitted ${data.contribution.contributionCode} (${data.estimatedPendingPoints} pending pts).`);
      setWordRomanized('');
      setWordMeitei('');
      setWordEnglish('');
      setMeaning('');
      setAltSpellings('');
      setCorrectionNotes('');
      await loadData(fbUser);
      setActiveNav('history');
    } catch {
      notify('Failed to submit contribution.', true);
    } finally {
      setSubmittingWord(false);
    }
  };

  const handleSubmitSentence = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fbUser) return handleSignIn();
    try {
      setSubmittingSent(true);
      const res = await p5Fetch('/api/rewards/contributions', {
        method: 'POST',
        body: JSON.stringify({
          contributionType: sentType,
          script: 'romanized',
          sentenceText,
          sentenceTranslation,
          dialect: sentDialect,
          sourceReference: sentSource,
          consent: sentConsent,
        }),
      });
      const data = await res.json();
      if (!res.ok) return notify(data.error || 'Sentence submission failed.', true);
      notify(`Submitted ${data.contribution.contributionCode} (${data.estimatedPendingPoints} pending pts).`);
      setSentenceText('');
      setSentenceTranslation('');
      await loadData(fbUser);
      setActiveNav('history');
    } catch {
      notify('Failed to submit sentence.', true);
    } finally {
      setSubmittingSent(false);
    }
  };

  const handlePlayContributionAudio = async (id: string) => {
    try {
      const res = await p5Fetch(`/api/rewards/contributions/${id}/audio-url?variant=opus_playback`);
      const data = await res.json();
      if (!res.ok) return notify(data.error || 'Playback restricted.', true);
      const audio = new Audio(data.signedUrl);
      await audio.play();
    } catch {
      notify('Audio playback failed.', true);
    }
  };

  const handleRequestDeletion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deletionTarget) return;
    try {
      const res = await p5Fetch(`/api/rewards/consent/${deletionTarget.id}/request-deletion`, {
        method: 'POST',
        body: JSON.stringify({ reason: deletionReason }),
      });
      const data = await res.json();
      if (!res.ok) return notify(data.error || 'Deletion request failed.', true);
      notify(data.limitationNotice || 'Data deletion request recorded.');
      setDeletionTarget(null);
      setDeletionReason('');
      loadData(fbUser);
    } catch {
      notify('Failed to submit deletion request.', true);
    }
  };

  const approvedContribs = contributions.filter(c => c.status === 'approved').length;
  const rejectedContribs = contributions.filter(c => c.status === 'rejected' || c.status === 'changes_requested').length;
  const filteredHistory = contributions.filter(c =>
    historyFilter === 'all' ? true : c.status === historyFilter
  );

  return (
    <div className="max-w-[1440px] mx-auto px-3 sm:px-6 py-4">
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 px-4 py-3 rounded-2xl text-xs font-semibold shadow-xl border backdrop-blur-md ${
            toast.isError
              ? 'bg-red-600 text-white border-red-400'
              : 'bg-[#142333] dark:bg-[#2F9EF2] text-white border-[#273B52]'
          }`}
        >
          {toast.msg}
        </div>
      )}

      {/* Consent Deletion Request Modal */}
      {deletionTarget && (
        <div className="fixed inset-0 z-50 bg-[#0B1829]/45 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleRequestDeletion}
            className="w-full max-w-md rounded-3xl bg-white dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] p-6 space-y-4 text-xs shadow-2xl"
          >
            <h3 className="text-sm font-bold text-[#142333] dark:text-white">
              Request Data Withdrawal / Deletion ({deletionTarget.contributionCode})
            </h3>
            <p className="text-[#5E7B96] dark:text-[#9CB7D1]">
              We will disable future public display and future AI training export upon review. Note: copies already lawfully distributed in released datasets or embedded in previously trained model weights cannot be retroactively purged.
            </p>
            <textarea
              required
              minLength={5}
              rows={3}
              value={deletionReason}
              onChange={e => setDeletionReason(e.target.value)}
              placeholder="Explain why you are requesting withdrawal or correction..."
              className="w-full px-3 py-2 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletionTarget(null)}
                className="px-4 py-2 rounded-full border border-[#D9ECF8] dark:border-[#213652] font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-full bg-red-600 text-white font-semibold"
              >
                Submit Withdrawal Request
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Mobile Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-[#0B1829]/40 backdrop-blur-xs" onClick={() => setDrawerOpen(false)} />
          <aside className="relative w-72 max-w-[85vw] bg-white dark:bg-[#101D31] h-full p-4 overflow-y-auto space-y-2 border-r border-[#D9ECF8] dark:border-[#213652]">
            <div className="flex items-center justify-between mb-3">
              <span className="font-bold text-sm">Contributor Portal</span>
              <button onClick={() => setDrawerOpen(false)} aria-label="Close drawer" className="p-1.5">
                <X size={18} />
              </button>
            </div>
            {NAV_ITEMS.map(item => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    setActiveNav(item.id);
                    setDrawerOpen(false);
                  }}
                  className={`w-full px-3.5 py-2.5 rounded-full text-xs font-semibold flex items-center gap-2.5 ${
                    activeNav === item.id
                      ? 'bg-gradient-to-r from-[#5EC8FF] to-[#32A0F2] text-white'
                      : 'text-[#4D657C] dark:text-[#A9C1D8]'
                  }`}
                >
                  <Icon size={15} /> {item.label}
                </button>
              );
            })}
          </aside>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-6">
        {/* Left Sidebar */}
        <aside className="hidden lg:flex flex-col justify-between rounded-[28px] bg-white/85 dark:bg-[#122036] border border-white dark:border-[#213652] p-4 h-[calc(100vh-96px)] sticky top-6 shadow-[0_14px_40px_-18px_rgba(41,134,204,0.16)]">
          <div className="space-y-3 overflow-y-auto">
            <div className="px-2">
              <div className="text-sm font-extrabold text-[#142333] dark:text-white">
                Contributor & Rewards
              </div>
              <p className="text-[11px] text-[#5E7B96] dark:text-[#8FB0CE]">
                Manipuri Language Program
              </p>
            </div>
            <nav className="space-y-1">
              {NAV_ITEMS.map(item => {
                const Icon = item.icon;
                const active = activeNav === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => setActiveNav(item.id)}
                    className={`w-full px-3.5 py-2.5 rounded-2xl text-xs font-semibold flex items-center gap-2.5 transition-all text-left ${
                      active
                        ? 'bg-gradient-to-r from-[#5EC8FF] to-[#32A0F2] text-white shadow-xs'
                        : 'text-[#4D657C] dark:text-[#9CB7D1] hover:bg-[#EAF6FF] dark:hover:bg-[#1A2C44]'
                    }`}
                  >
                    <Icon size={15} className="shrink-0" />
                    <span className="leading-snug">{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
          <div className="pt-3 border-t border-[#E6F3FC] dark:border-[#213652] text-xs">
            {fbUser ? (
              <div className="px-2">
                <div className="font-bold truncate">{fbUser.displayName || 'Contributor'}</div>
                <div className="text-[11px] text-[#5E7B96] truncate">{fbUser.email}</div>
              </div>
            ) : (
              <button
                onClick={handleSignIn}
                className="w-full py-2.5 rounded-full bg-gradient-to-r from-[#5EC8FF] to-[#32A0F2] text-white font-semibold flex items-center justify-center gap-1.5"
              >
                <LogIn size={14} /> Sign in with Google
              </button>
            )}
          </div>
        </aside>

        {/* Main Content */}
        <div className="min-w-0 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <button
                onClick={() => setDrawerOpen(true)}
                aria-label="Open contributor navigation"
                className="lg:hidden p-2 rounded-full bg-white dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652]"
              >
                <Menu size={18} />
              </button>
              <div>
                <h1 className="text-xl sm:text-2xl font-bold text-[#142333] dark:text-white">
                  {NAV_ITEMS.find(n => n.id === activeNav)?.label}
                </h1>
                <p className="text-xs text-[#5E7B96] dark:text-[#9CB7D1]">
                  Earn points on verified Manipuri words, sentences, dialect variants, corrections, and recordings.
                </p>
              </div>
            </div>
            {!fbUser && (
              <button
                onClick={handleSignIn}
                className="px-4 py-2 rounded-full bg-gradient-to-r from-[#5EC8FF] to-[#32A0F2] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs whitespace-nowrap shrink-0"
              >
                <LogIn size={14} /> Sign in to Submit & Earn
              </button>
            )}
          </div>

          {!fbUser && (
            <div className="rounded-3xl bg-[#F0F9FF] dark:bg-[#122238] border border-[#CBE6F8] dark:border-[#243E5F] p-4 text-xs text-[#4D657C] dark:text-[#9CB7D1]">
              You are viewing the public Contributor Program overview. Sign in with Google to track your pending/approved points, submit verified Manipuri contributions, manage consent, and request administrator-verified UPI payouts.
            </div>
          )}

          {/* 1. CONTRIBUTOR DASHBOARD */}
          {activeNav === 'dashboard' && (
            <div className="space-y-5">
              {/* 3-Step Contributor Onboarding Guide */}
              <div className="rounded-3xl bg-white/95 dark:bg-[#122036] border border-[#DCE8DC] dark:border-[#213652] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-bold text-[#142333] dark:text-white">
                      How Manipuri Voice Contribution &amp; Rewards Work
                    </h2>
                    <p className="text-xs text-[#5E7B96] dark:text-[#9CB7D1]">
                      Help build SAYOL AI&apos;s open Manipuri speech dataset in 3 simple steps.
                    </p>
                  </div>
                  <button
                    onClick={() => setActiveNav('contribute')}
                    className="px-4 py-2 rounded-full bg-[#D8EAD7] hover:bg-[#CDE4CB] text-[#1F2A1F] text-xs font-bold inline-flex items-center gap-1.5 shadow-xs"
                  >
                    <Mic size={13} /> Start Voice Contribution
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                  <div className="rounded-2xl bg-[#FAFDFA] dark:bg-[#0D192B] border border-[#E6F0E6] dark:border-[#213652] p-3.5 space-y-1">
                    <div className="font-bold text-[#142333] dark:text-white">1. Pick Word or Sentence</div>
                    <p className="text-[11px] text-[#5E7B96] dark:text-[#9CB7D1]">
                      Submit a Romanized or Meitei Mayek word, phrase, or dialect variant with English meaning.
                    </p>
                  </div>
                  <div className="rounded-2xl bg-[#FAFDFA] dark:bg-[#0D192B] border border-[#E6F0E6] dark:border-[#213652] p-3.5 space-y-1">
                    <div className="font-bold text-[#142333] dark:text-white">2. Record Clear Audio &amp; Consent</div>
                    <p className="text-[11px] text-[#5E7B96] dark:text-[#9CB7D1]">
                      Record in a quiet room (compressed safely with Opus) and set explicit AI training/export consent.
                    </p>
                  </div>
                  <div className="rounded-2xl bg-[#FAFDFA] dark:bg-[#0D192B] border border-[#E6F0E6] dark:border-[#213652] p-3.5 space-y-1">
                    <div className="font-bold text-[#142333] dark:text-white">3. Earn Verified Rewards</div>
                    <p className="text-[11px] text-[#5E7B96] dark:text-[#9CB7D1]">
                      Once Reviewer QA approves your audio &amp; transcript, points unlock for UPI withdrawal.
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="rounded-3xl bg-white/92 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] p-5">
                  <div className="text-xs text-[#5E7B96]">Approved Points</div>
                  <div className="text-2xl font-bold font-mono tabular-nums mt-1 text-[#142333] dark:text-white">
                    {pointsWallet.approvedPoints}
                  </div>
                  <div className="text-[11px] text-[#5E7B96] mt-1">
                    Total earned: {pointsWallet.totalEarnedPoints} pts
                  </div>
                </div>
                <div className="rounded-3xl bg-white/92 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] p-5">
                  <div className="text-xs text-[#5E7B96]">Pending Review Points</div>
                  <div className="text-2xl font-bold font-mono tabular-nums mt-1 text-amber-600">
                    {pointsWallet.pendingPoints}
                  </div>
                  <div className="text-[11px] text-[#5E7B96] mt-1">
                    Credited only after admin approval
                  </div>
                </div>
                <div className="rounded-3xl bg-white/92 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] p-5">
                  <div className="text-xs text-[#5E7B96]">Redeemable Cash Balance</div>
                  <div className="text-2xl font-bold font-mono tabular-nums mt-1 text-emerald-600">
                    {formatInr(cashWallet.availableBalanceInr)}
                  </div>
                  <div className="text-[11px] text-[#5E7B96] mt-1">
                    Paid out: {formatInr(cashWallet.totalPaidInr)}
                  </div>
                </div>
                <div className="rounded-3xl bg-white/92 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] p-5">
                  <div className="text-xs text-[#5E7B96]">Submission Standing</div>
                  <div className="text-2xl font-bold font-mono tabular-nums mt-1 text-[#1A73C7] dark:text-[#7ED0FF]">
                    {approvedContribs} / {contributions.length}
                  </div>
                  <div className="text-[11px] text-[#5E7B96] mt-1">
                    Approved · {rejectedContribs} returned
                  </div>
                </div>
              </div>

              {/* Quick Actions */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <button
                  onClick={() => setActiveNav('contribute')}
                  className="p-4 rounded-3xl bg-white/92 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] text-left hover:border-[#5EC8FF] transition-colors"
                >
                  <div className="text-xs font-bold text-[#142333] dark:text-white">Contribute Words, Sentences & Audio</div>
                  <div className="text-[11px] text-[#5E7B96] mt-1">
                    {rules.length > 0 ? `${Math.min(...rules.map(r => r.basePoints))}–${Math.max(...rules.map(r => r.basePoints + r.audioBonusPoints))} pts` : 'Points by category'} · Live 3-type ID & waveform meter
                  </div>
                </button>
                <button
                  onClick={() => setActiveNav('history')}
                  className="p-4 rounded-3xl bg-white/92 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] text-left hover:border-[#5EC8FF] transition-colors"
                >
                  <div className="text-xs font-bold text-[#142333] dark:text-white">Contribution History</div>
                  <div className="text-[11px] text-[#5E7B96] mt-1">Track approval status & audio QA</div>
                </button>
                <button
                  onClick={() => setActiveNav('withdraw_money')}
                  className="p-4 rounded-3xl bg-white/92 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] text-left hover:border-[#5EC8FF] transition-colors"
                >
                  <div className="text-xs font-bold text-[#142333] dark:text-white">Withdraw via UPI</div>
                  <div className="text-[11px] text-[#5E7B96] mt-1">Min {formatInr(globalConfig.minWithdrawalInr)} · Admin verified</div>
                </button>
              </div>

              {/* Active Reward Rates Table */}
              <div className="rounded-3xl bg-white/92 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] overflow-hidden">
                <div className="px-5 py-3.5 border-b border-[#E6F3FC] dark:border-[#213652] flex flex-wrap justify-between gap-2 text-xs">
                  <span className="font-bold text-[#142333] dark:text-white">Active Manipuri Contribution Reward Schedule</span>
                  <span className="font-mono tabular-nums text-[#5E7B96]">
                    Rate: 100 pts = {formatInr(100 * globalConfig.pointToInrRate)} · Daily limit: {globalConfig.dailySubmissionLimit}/day
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="border-b border-[#E6F3FC] dark:border-[#213652] text-[#5E7B96]">
                        <th className="py-2.5 px-4">Contribution Category</th>
                        <th className="py-2.5 px-4 text-right">Base Points</th>
                        <th className="py-2.5 px-4 text-right">Audio Bonus</th>
                        <th className="py-2.5 px-4 text-right">Quality Bonus</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFF7FD] dark:divide-[#1E314A]">
                      {rules.map(r => (
                        <tr key={r.ruleKey}>
                          <td className="py-2.5 px-4 font-medium">{r.label}</td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">{r.basePoints} pts</td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">+{r.audioBonusPoints} pts</td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">+{r.qualityBonusPoints} pts</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {recentApproved.length > 0 && (
                <div className="rounded-3xl bg-white/92 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] p-5 text-xs space-y-2">
                  <div className="font-bold text-[#142333] dark:text-white">Recently Approved Community Contributions</div>
                  <div className="divide-y divide-[#EFF7FD] dark:divide-[#1E314A]">
                    {recentApproved.map(item => (
                      <div key={item.id} className="py-2 flex flex-wrap justify-between gap-2">
                        <span>
                          <strong>{item.wordRomanized || item.sentenceText}</strong>{' '}
                          <span className="font-meetei text-[#1A73C7]">{item.wordMeitei}</span> · {item.meaning || item.wordEnglish}
                        </span>
                        <span className="font-mono text-[#5E7B96]">
                          {item.dialect} · +{item.assignedPoints} pts
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 2-4. UNIFIED CONTRIBUTION SECTION */}
          {activeNav === 'contribute' && (
            <UnifiedContributionSection
              authenticated={Boolean(fbUser)}
              globalConfig={globalConfig}
              onRequireSignIn={handleSignIn}
              onOpenKeyboard={onOpenKeyboard}
              onSubmitted={() => {
                loadData(fbUser);
                setActiveNav('history');
              }}
              onNotify={notify}
            />
          )}

          {/* 5. CONTRIBUTION HISTORY */}
          {activeNav === 'history' && (
            <div className="rounded-3xl bg-white/92 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E6F3FC] dark:border-[#213652] flex flex-wrap items-center justify-between gap-3 text-xs">
                <span className="font-bold text-[#142333] dark:text-white">
                  Submission History & Automated Verification Status
                </span>
                <select
                  value={historyFilter}
                  onChange={e => setHistoryFilter(e.target.value)}
                  className="px-3 py-1.5 rounded-full border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B]"
                >
                  <option value="all">All statuses</option>
                  <option value="pending">Pending review</option>
                  <option value="approved">Approved</option>
                  <option value="changes_requested">Correction requested</option>
                  <option value="rejected">Rejected</option>
                  <option value="duplicate">Duplicate</option>
                </select>
              </div>
              <div className="divide-y divide-[#EFF7FD] dark:divide-[#1E314A] text-xs">
                {loading ? (
                  <div className="p-6 text-center text-[#5E7B96]">Loading contributions...</div>
                ) : filteredHistory.length === 0 ? (
                  <div className="p-6 text-center text-[#5E7B96]">
                    No submissions found for this filter.
                  </div>
                ) : (
                  filteredHistory.map(c => (
                    <div key={c.id} className="p-4 flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1 min-w-[240px] flex-1">
                        <div className="font-bold text-[#142333] dark:text-white">
                          {c.wordRomanized || c.sentenceText || c.targetEntryCode || c.contributionCode}{' '}
                          {c.wordMeitei && <span className="font-meetei text-[#1A73C7]">{c.wordMeitei}</span>}
                        </div>
                        <div className="text-[#4D657C] dark:text-[#9CB7D1]">
                          {c.meaning || c.wordEnglish || c.sentenceTranslation || c.correctionNotes}
                        </div>
                        <div className="text-[11px] font-mono text-[#5E7B96] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span>{c.contributionCode} · {formatContributionLabel(c.contributionType)} · {c.dialect} · {new Date(c.createdAt).toLocaleDateString()}</span>
                          {c.autoVerificationJson?.threeTypeIdentification?.decision?.combinedStatus && (
                            <span className="px-1.5 py-0.5 rounded bg-[#EAF6FF] dark:bg-[#172A44] text-[#1A73C7] dark:text-[#7ED0FF] text-[10px] font-semibold">
                              {c.autoVerificationJson.threeTypeIdentification.decision.combinedStatus}
                            </span>
                          )}
                        </div>
                        {c.autoVerificationJson?.warnings?.length > 0 && (
                          <div className="text-[11px] text-amber-600">
                            Auto-check note: {c.autoVerificationJson.warnings.join(' ')}
                          </div>
                        )}
                        {c.reviews && c.reviews[0]?.comment && (
                          <div className="text-[11px] text-[#142333] dark:text-[#CFE6FA]">
                            Reviewer note: {c.reviews[0].comment}
                          </div>
                        )}
                        {c.consent?.deletionRequested && (
                          <div className="text-[11px] text-red-600">
                            Data withdrawal status: {c.consent.deletionReviewedStatus} ({c.consent.deletionRequestReason})
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <span className="font-mono tabular-nums font-semibold">
                          {c.status === 'approved' ? (
                            <span className="text-emerald-600 inline-flex items-center gap-1"><CheckCircle2 size={13} /> Approved (+{c.assignedPoints} pts)</span>
                          ) : c.status === 'rejected' || c.status === 'duplicate' ? (
                            <span className="text-red-600 inline-flex items-center gap-1"><AlertCircle size={13} /> {c.status}</span>
                          ) : (
                            <span className="text-amber-600 inline-flex items-center gap-1"><Clock size={13} /> {c.status.replace(/_/g, ' ')} ({c.assignedPoints} pending pts)</span>
                          )}
                        </span>
                        {c.audio && (
                          <button
                            onClick={() => handlePlayContributionAudio(c.id)}
                            className="px-3 py-1.5 rounded-full bg-[#EAF6FF] dark:bg-[#1B3554] text-[#1A73C7] dark:text-[#7ED0FF] font-semibold inline-flex items-center gap-1"
                          >
                            <Volume2 size={13} /> Play ({c.audio.qualityScore}/100)
                          </button>
                        )}
                        {!c.consent?.deletionRequested && (
                          <button
                            onClick={() => setDeletionTarget(c)}
                            title="Request data withdrawal / deletion"
                            className="px-2.5 py-1.5 rounded-full border border-[#D9ECF8] dark:border-[#213652] text-[#5E7B96] hover:text-red-600 inline-flex items-center gap-1"
                          >
                            <Trash2 size={12} /> Withdraw data
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* 6-9. WALLETS & PAYOUTS */}
          {(activeNav === 'points_wallet' ||
            activeNav === 'cash_rewards' ||
            activeNav === 'withdraw_money' ||
            activeNav === 'payout_history') && (
            <ContributorWalletsPanel
              view={activeNav}
              authenticated={Boolean(fbUser)}
              onRequireSignIn={handleSignIn}
              pointsWallet={pointsWallet}
              cashWallet={cashWallet}
              globalConfig={globalConfig}
              budgetAvailableInr={budgetAvailableInr}
              pointsTransactions={pointsTransactions}
              cashTransactions={cashTransactions}
              withdrawals={withdrawals}
              payouts={payouts}
              onRefresh={() => loadData(fbUser)}
              onNotify={notify}
            />
          )}
        </div>
      </div>
    </div>
  );
};
