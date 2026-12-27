/**
 * SAYOL AI – Phase 5 Unified History, Profile/Settings, and Admin Governance Panels
 */

import React, { useEffect, useState } from 'react';
import {
  History,
  Trash2,
  ShieldCheck,
  Bell,
  UserCircle,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Save,
  LogIn,
} from 'lucide-react';
import { p5Fetch } from './phase5Api';
import { auth, signInWithGoogle } from '../../lib/firebase';
import { VoiceConsentCenter } from '../voice-engine/VoiceConsentCenter';

interface NotifyProps {
  onNotify: (msg: string, isError?: boolean) => void;
}

// ------------------------------------------------------------
// 1. UNIFIED HISTORY TAB
// ------------------------------------------------------------
export const HistoryTab: React.FC<NotifyProps & { onOpenConversation: (id: number) => void }> = ({
  onOpenConversation,
}) => {
  const [data, setData] = useState<{
    conversations: { id: number; title: string; channel: string; updatedAt: string }[];
    translations: { id: number; sourceText: string; targetText: string; createdAt: string }[];
    pronunciationAttempts: { id: number; targetText: string; speechClarityLabel: string; createdAt: string }[];
    feedback: { id: number; sourceModule: string; feedbackType: string; status: string; createdAt: string }[];
  } | null>(null);

  useEffect(() => {
    p5Fetch('/api/phase5/history')
      .then(r => r.json())
      .then(j => setData(j))
      .catch(() => {});
  }, []);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <History size={22} className="text-blue-500 dark:text-[#5EC8FF]" />
          Activity History
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Recent conversations, translations, pronunciation practice, and community reports.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-3xl bg-white dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#D9ECF8] dark:border-[#213652] p-5 space-y-2">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">Conversations</h2>
          {(data?.conversations || []).length === 0 ? (
            <p className="text-xs text-slate-400">No conversations recorded yet.</p>
          ) : (
            data!.conversations.map(c => (
              <button
                key={c.id}
                onClick={() => onOpenConversation(c.id)}
                className="w-full text-left py-2 border-b border-slate-100 dark:border-slate-800 last:border-0 text-xs flex justify-between gap-2"
              >
                <span className="font-semibold text-slate-900 dark:text-white truncate">{c.title}</span>
                <span className="text-slate-400 uppercase text-[10px] shrink-0">{c.channel}</span>
              </button>
            ))
          )}
        </div>

        <div className="rounded-3xl bg-white dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#D9ECF8] dark:border-[#213652] p-5 space-y-2">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">Translations</h2>
          {(data?.translations || []).length === 0 ? (
            <p className="text-xs text-slate-400">No translations recorded yet.</p>
          ) : (
            data!.translations.map(t => (
              <div key={t.id} className="py-2 border-b border-slate-100 dark:border-slate-800 last:border-0 text-xs">
                <div className="font-semibold text-slate-900 dark:text-white truncate">{t.sourceText}</div>
                <div className="text-blue-600 dark:text-[#7ED0FF] truncate">{t.targetText}</div>
              </div>
            ))
          )}
        </div>

        <div className="rounded-3xl bg-white dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#D9ECF8] dark:border-[#213652] p-5 space-y-2">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">Pronunciation Practice</h2>
          {(data?.pronunciationAttempts || []).length === 0 ? (
            <p className="text-xs text-slate-400">No pronunciation attempts yet.</p>
          ) : (
            data!.pronunciationAttempts.map(p => (
              <div key={p.id} className="py-2 border-b border-slate-100 dark:border-slate-800 last:border-0 text-xs flex justify-between">
                <span className="font-semibold text-slate-900 dark:text-white">{p.targetText}</span>
                <span className="text-slate-500 capitalize">{p.speechClarityLabel.replace('_', ' ')}</span>
              </div>
            ))
          )}
        </div>

        <div className="rounded-3xl bg-white dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#D9ECF8] dark:border-[#213652] p-5 space-y-2">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">Submitted Feedback</h2>
          {(data?.feedback || []).length === 0 ? (
            <p className="text-xs text-slate-400">No feedback reports submitted yet.</p>
          ) : (
            data!.feedback.map(f => (
              <div key={f.id} className="py-2 border-b border-slate-100 dark:border-slate-800 last:border-0 text-xs flex justify-between">
                <span className="text-slate-800 dark:text-slate-200 capitalize">{f.sourceModule} · {f.feedbackType.replace(/_/g, ' ')}</span>
                <span className="text-slate-500 capitalize">{f.status}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

// ------------------------------------------------------------
// 2. SETTINGS, PROFILE, PRIVACY & DATA DELETION TAB
// ------------------------------------------------------------
export const SettingsTab: React.FC<NotifyProps & { onSignIn: () => void; isAuthenticated: boolean }> = ({
  onNotify,
  onSignIn,
  isAuthenticated,
}) => {
  const [prefs, setPrefs] = useState({
    preferredScript: 'both',
    preferredDialect: 'Imphal Central Standard',
    languageLevel: 'Beginner',
    dailyGoalMinutes: 15,
    allowTrainingConsentDefault: false,
    privacyPublicProfile: false,
  });
  const [notifs, setNotifs] = useState({
    dailyReminder: true,
    streakAlerts: true,
    contributionUpdates: true,
    feedbackResponses: true,
    reminderTime: '19:00',
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    p5Fetch('/api/phase5/profile')
      .then(r => r.json())
      .then(j => {
        if (j.preferences) setPrefs(prev => ({ ...prev, ...j.preferences }));
        if (j.notifications) setNotifs(prev => ({ ...prev, ...j.notifications }));
      })
      .catch(() => {});
  }, [isAuthenticated]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await p5Fetch('/api/phase5/profile', {
        method: 'PATCH',
        body: JSON.stringify({ preferences: prefs, notifications: notifs }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save settings.');
      onNotify('Profile preferences saved to PostgreSQL.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Save failed.', true);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteData = async () => {
    try {
      const res = await p5Fetch('/api/phase5/profile/data', { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Deletion requires Google Sign-In.');
      onNotify(data.message || 'Personal data deleted.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Data deletion failed.', true);
    }
  };

  return (
    <div className="space-y-5 max-w-3xl">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <UserCircle size={22} className="text-[#3DA8F7]" />
          Profile & Settings
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Manage language script preferences, dialect, notifications, privacy consent, and account data.
        </p>
      </div>

      {!isAuthenticated && (
        <div className="rounded-3xl bg-sky-50/80 dark:bg-[#142740] border border-[#CBE6F8] dark:border-[#D9ECF8] dark:border-[#243E5F] p-5 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-700 dark:text-[#CFEAFF]">
            Sign in with Google to persist profile settings, email verification status, and cross-device history.
          </div>
          <button
            onClick={onSignIn}
            className="px-4 py-2 rounded-full bg-gradient-to-r from-sky-500 to-[#32A0F2] text-white text-xs font-semibold"
          >
            Sign in with Google
          </button>
        </div>
      )}

      <div className="rounded-3xl bg-white dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#D9ECF8] dark:border-[#213652] p-6 space-y-4">
        <h2 className="text-sm font-bold text-slate-900 dark:text-white">Language & Learning Preferences</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <label className="block font-medium text-slate-700 dark:text-slate-300">
            Preferred Script
            <select
              value={prefs.preferredScript}
              onChange={e => setPrefs(p => ({ ...p, preferredScript: e.target.value }))}
              className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
            >
              <option value="both">Dual Script (Romanized + Meitei Mayek)</option>
              <option value="romanized">Romanized Manipuri</option>
              <option value="meitei_mayek">Meitei Mayek</option>
            </select>
          </label>
          <label className="block font-medium text-slate-700 dark:text-slate-300">
            Preferred Dialect
            <select
              value={prefs.preferredDialect}
              onChange={e => setPrefs(p => ({ ...p, preferredDialect: e.target.value }))}
              className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
            >
              <option>Imphal Central Standard</option>
              <option>Thoubal Variety</option>
              <option>Bishnupur Variety</option>
              <option>Kakching Variety</option>
            </select>
          </label>
          <label className="block font-medium text-slate-700 dark:text-slate-300">
            Language Level
            <select
              value={prefs.languageLevel}
              onChange={e => setPrefs(p => ({ ...p, languageLevel: e.target.value }))}
              className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
            >
              <option>Beginner</option>
              <option>Intermediate</option>
              <option>Advanced</option>
            </select>
          </label>
          <label className="block font-medium text-slate-700 dark:text-slate-300">
            Daily Goal (minutes)
            <input
              type="number"
              min={5}
              max={180}
              value={prefs.dailyGoalMinutes}
              onChange={e => setPrefs(p => ({ ...p, dailyGoalMinutes: Number(e.target.value) }))}
              className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
            />
          </label>
        </div>
      </div>

      <div className="rounded-3xl bg-white dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#D9ECF8] dark:border-[#213652] p-6 space-y-3">
        <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Bell size={15} className="text-blue-500" /> Notifications & Privacy
        </h2>
        {[
          { key: 'dailyReminder', label: 'Daily Manipuri study reminder' },
          { key: 'streakAlerts', label: 'Learning streak alerts' },
          { key: 'contributionUpdates', label: 'Audio & dictionary review updates' },
          { key: 'feedbackResponses', label: 'Community feedback responses' },
        ].map(row => (
          <label key={row.key} className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-300">
            <span>{row.label}</span>
            <input
              type="checkbox"
              checked={Boolean(notifs[row.key as keyof typeof notifs])}
              onChange={e => setNotifs(n => ({ ...n, [row.key]: e.target.checked }))}
              className="rounded text-[#2B93E8]"
            />
          </label>
        ))}

        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
          <label className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-300">
            <span>Default optional AI training consent on feedback</span>
            <input
              type="checkbox"
              checked={prefs.allowTrainingConsentDefault}
              onChange={e => setPrefs(p => ({ ...p, allowTrainingConsentDefault: e.target.checked }))}
              className="rounded text-[#2B93E8]"
            />
          </label>
        </div>

        <button
          onClick={handleSave}
          disabled={saving}
          className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-sky-500 to-[#32A0F2] text-white text-xs font-semibold inline-flex items-center gap-1.5"
        >
          <Save size={14} /> Save Preferences
        </button>
      </div>

      <VoiceConsentCenter onNotify={onNotify} />

      <div className="rounded-3xl bg-white dark:bg-[#142238] border border-red-100 dark:border-red-900/40 p-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-red-600 dark:text-red-400">Delete Personal Activity Data</h3>
          <p className="text-xs text-slate-500">
            Removes your conversations, translations, saved vocabulary, pronunciation attempts, and learning progress.
          </p>
        </div>
        <button
          onClick={handleDeleteData}
          className="px-4 py-2 rounded-xl bg-red-500 hover:bg-red-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
        >
          <Trash2 size={13} /> Delete My Data
        </button>
      </div>
    </div>
  );
};

// ------------------------------------------------------------
// 3. FEEDBACK MODERATION & CURRICULUM METRICS PANEL (Merged into Admin Panel)
// ------------------------------------------------------------
export const AdminFeedbackModerationPanel: React.FC<{
  onNotify?: (msg: string, isError?: boolean) => void;
}> = ({ onNotify }) => {
  const [data, setData] = useState<{
    metrics: { totalFeedback: number; openFeedback: number; trainingConsentedFeedback: number; totalCourses: number; totalLessons: number };
    feedback: { id: number; sourceModule: string; entityId: string; originalText: string; suggestedText: string; feedbackType: string; allowTrainingConsent: boolean; status: string }[];
    auditLogs: { id: number; action: string; details: string; actorEmail: string; createdAt: string }[];
  } | null>(null);
  const [authError, setAuthError] = useState('');
  const [statusBanner, setStatusBanner] = useState<{ msg: string; isError?: boolean } | null>(null);

  const notify = (msg: string, isError = false) => {
    setStatusBanner({ msg, isError });
    onNotify?.(msg, isError);
    window.setTimeout(() => setStatusBanner(null), 4000);
  };

  const loadAdmin = async () => {
    setAuthError('');
    if (!auth?.currentUser) {
      setAuthError('Sign in with Google and hold role "reviewer" or higher to moderate community language feedback.');
      return;
    }
    try {
      const res = await p5Fetch('/api/phase5/admin/overview');
      const json = await res.json();
      if (!res.ok) {
        setAuthError(json.error || 'Reviewer or Administrator sign-in required for Phase 5 moderation queue.');
        return;
      }
      setData(json);
    } catch {
      setAuthError('Could not load feedback moderation queue.');
    }
  };

  useEffect(() => {
    loadAdmin();
  }, []);

  const reviewFeedback = async (id: number, decision: 'accepted' | 'rejected') => {
    try {
      const res = await p5Fetch(`/api/phase5/feedback/${id}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision, reviewComment: `Reviewed via Unified Admin Panel (${decision}).` }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Review action denied.');
      notify(`Feedback #${id} marked ${decision}. Dictionary entries unchanged until manual edit.`);
      loadAdmin();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Review failed.', true);
    }
  };

  if (authError) {
    return (
      <div className="glass-panel rounded-3xl border border-[#D4EAF8] dark:border-[#213652] p-8 text-center space-y-3">
        <AlertCircle size={28} className="mx-auto text-[#3DA8F7]" />
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          Feedback Moderation Requires Verified Reviewer Sign-In
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">{authError}</p>
        <button
          type="button"
          onClick={async () => {
            try {
              await signInWithGoogle();
              await loadAdmin();
            } catch {
              notify('Google Sign-In was cancelled or unavailable.', true);
            }
          }}
          className="px-4 py-2 rounded-full bg-gradient-to-r from-[#5EC8FF] to-[#32A0F2] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm"
        >
          <LogIn size={14} /> Sign in with Google
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {statusBanner && (
        <div
          className={`p-3 rounded-2xl text-xs font-semibold ${
            statusBanner.isError
              ? 'bg-[#E25D5D]/15 text-[#b83737] dark:text-[#f28b8b]'
              : 'bg-[#3BB273]/15 text-[#227e4c] dark:text-[#6fd99f]'
          }`}
        >
          {statusBanner.msg}
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-white dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#213652] p-4">
          <div className="text-[11px] text-slate-500">Open reports</div>
          <div className="text-xl font-bold text-slate-900 dark:text-white">{data?.metrics.openFeedback ?? 0}</div>
        </div>
        <div className="rounded-2xl bg-white dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#213652] p-4">
          <div className="text-[11px] text-slate-500">Training-consented</div>
          <div className="text-xl font-bold text-slate-900 dark:text-white">{data?.metrics.trainingConsentedFeedback ?? 0}</div>
        </div>
        <div className="rounded-2xl bg-white dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#213652] p-4">
          <div className="text-[11px] text-slate-500">Published courses</div>
          <div className="text-xl font-bold text-slate-900 dark:text-white">{data?.metrics.totalCourses ?? 0}</div>
        </div>
        <div className="rounded-2xl bg-white dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#213652] p-4">
          <div className="text-[11px] text-slate-500">Published lessons</div>
          <div className="text-xl font-bold text-slate-900 dark:text-white">{data?.metrics.totalLessons ?? 0}</div>
        </div>
      </div>

      <div className="rounded-3xl bg-white dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#213652] p-5 space-y-3">
        <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <ShieldCheck size={16} className="text-blue-500" /> Community Language Feedback Queue
        </h2>
        {(data?.feedback || []).length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
            No community feedback reports awaiting moderation.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {(data?.feedback || []).map(fb => (
              <div key={fb.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="space-y-0.5 max-w-xl">
                  <div className="font-bold text-slate-900 dark:text-white">
                    {fb.sourceModule} · {fb.feedbackType.replace(/_/g, ' ')} ({fb.entityId})
                  </div>
                  <div className="text-slate-600 dark:text-slate-300">{fb.originalText}</div>
                  {fb.suggestedText && <div className="text-blue-600 dark:text-[#7ED0FF]">Suggestion: {fb.suggestedText}</div>}
                  <div className="text-[10px] text-slate-400">
                    Training consent: {fb.allowTrainingConsent ? 'Explicitly granted' : 'Not granted'} · Status: {fb.status}
                  </div>
                </div>
                {fb.status === 'open' && (
                  <div className="flex gap-1.5">
                    <button
                      onClick={() => reviewFeedback(fb.id, 'accepted')}
                      className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      <CheckCircle2 size={12} /> Accept
                    </button>
                    <button
                      onClick={() => reviewFeedback(fb.id, 'rejected')}
                      className="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      <XCircle size={12} /> Reject
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
