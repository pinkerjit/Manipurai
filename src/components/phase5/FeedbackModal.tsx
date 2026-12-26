/**
 * SAYOL AI – Community Language Feedback Modal
 * Strictly separates submitting feedback from granting AI training consent.
 * Feedback enters moderation queue and never silently alters approved dictionary entries.
 */

import React, { useState } from 'react';
import { X, Flag, ShieldCheck, Loader2 } from 'lucide-react';
import { p5Fetch, type FeedbackTarget } from './phase5Api';

interface FeedbackModalProps {
  target: FeedbackTarget | null;
  onClose: () => void;
  onSubmitted: (msg: string) => void;
  onError: (msg: string) => void;
}

const FEEDBACK_TYPES = [
  { value: 'incorrect_spelling', label: 'Incorrect spelling' },
  { value: 'incorrect_meaning', label: 'Incorrect meaning' },
  { value: 'incorrect_grammar', label: 'Incorrect grammar' },
  { value: 'incorrect_pronunciation', label: 'Incorrect pronunciation' },
  { value: 'wrong_dialect', label: 'Wrong dialect / regional variant' },
  { value: 'missing_word', label: 'Missing word' },
  { value: 'better_translation', label: 'Better translation suggestion' },
];

export const FeedbackModal: React.FC<FeedbackModalProps> = ({ target, onClose, onSubmitted, onError }) => {
  const [feedbackType, setFeedbackType] = useState('better_translation');
  const [suggestedText, setSuggestedText] = useState('');
  const [dialect, setDialect] = useState(target?.dialect || 'Imphal Central Standard');
  const [notes, setNotes] = useState('');
  const [allowTrainingConsent, setAllowTrainingConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  if (!target) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await p5Fetch('/api/phase5/feedback', {
        method: 'POST',
        body: JSON.stringify({
          sourceModule: target.sourceModule,
          entityId: target.entityId,
          originalText: target.originalText,
          suggestedText,
          feedbackType,
          dialect,
          notes,
          allowTrainingConsent,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not submit feedback.');
      onSubmitted('Report submitted for human review. Approved dictionary records remain protected.');
      onClose();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Feedback submission failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg rounded-3xl bg-white dark:bg-[#161124] border border-blue-100 dark:border-[#D9ECF8] dark:border-[#213652] shadow-2xl p-6">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-[#F0F9FF] dark:bg-[#1A314F] text-[#2B93E8] dark:text-[#7ED0FF] flex items-center justify-center">
              <Flag size={18} />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Report Language Feedback</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Source: {target.sourceModule} · ID: {target.entityId}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close feedback modal"
            className="p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="rounded-2xl bg-sky-50/70 dark:bg-slate-900/60 border border-[#D9ECF8] dark:border-slate-800 p-3 text-xs text-slate-700 dark:text-slate-300">
            <div className="font-semibold text-slate-500 dark:text-slate-400 mb-1">Flagged text</div>
            <div className="line-clamp-3">{target.originalText}</div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Feedback type
              <select
                value={feedbackType}
                onChange={e => setFeedbackType(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
              >
                {FEEDBACK_TYPES.map(t => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Dialect / variety
              <select
                value={dialect}
                onChange={e => setDialect(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
              >
                <option>Imphal Central Standard</option>
                <option>Thoubal Variety</option>
                <option>Bishnupur Variety</option>
                <option>Kakching Variety</option>
                <option>Cachar / Barak Valley</option>
                <option>Tripura Variety</option>
              </select>
            </label>
          </div>

          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            Suggested correction (optional)
            <input
              value={suggestedText}
              onChange={e => setSuggestedText(e.target.value)}
              placeholder="Write suggested Romanized, Meitei Mayek, or English form..."
              className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
            />
          </label>

          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            Notes for reviewers
            <textarea
              rows={2}
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="Explain context, spelling nuance, or regional usage..."
              className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white resize-none"
            />
          </label>

          {/* Strictly separate optional training consent */}
          <label className="flex items-start gap-2.5 rounded-2xl bg-[#F0F9FF]/60 dark:bg-[#122238] border border-purple-100 dark:border-[#D9ECF8] dark:border-[#213652] p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={allowTrainingConsent}
              onChange={e => setAllowTrainingConsent(e.target.checked)}
              className="mt-0.5 rounded border-purple-300 text-[#2B93E8] focus:ring-[#5EC8FF]"
            />
            <span className="text-[11px] leading-relaxed text-slate-700 dark:text-slate-300">
              <strong className="font-semibold text-[#1E7FD0] dark:text-[#7ED0FF]">Optional AI training permission:</strong>{' '}
              Allow my submitted suggestion to be considered for future Manipuri model training after human review. Submitting feedback does <em>not</em> grant this automatically.
            </span>
          </label>

          <div className="flex items-center justify-between pt-1">
            <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
              <ShieldCheck size={13} className="text-blue-500" />
              Queued for human review only
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-gradient-to-r from-blue-500 to-[#32A0F2] hover:opacity-95 disabled:opacity-60 inline-flex items-center gap-1.5"
              >
                {submitting && <Loader2 size={13} className="animate-spin" />}
                Submit Feedback
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
