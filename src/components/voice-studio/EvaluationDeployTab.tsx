/**
 * Model Evaluation & Deployment Registry Tabs
 * Separate STT (WER/CER) and TTS (pronunciation/naturalness/intelligibility/prosody)
 * evaluation workflows, plus admin & evaluation-gated model deployments.
 */

import React, { useState } from 'react';
import { BarChart3, Rocket, ShieldCheck, AlertCircle } from 'lucide-react';
import { authFetch } from '../../lib/firebase';

interface EvaluationTabProps {
  models: any[];
  onRefresh: () => void;
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export const ModelEvaluationTab: React.FC<EvaluationTabProps> = ({
  models,
  onRefresh,
  onToast,
}) => {
  const [selectedModelId, setSelectedModelId] = useState<string>(String(models[0]?.id || ''));
  const [refText, setRefText] = useState('eikhoi manipurda leijei');
  const [hypText, setHypText] = useState('eikhoi manipurda leijei');
  const [pronAcc, setPronAcc] = useState(4.2);
  const [naturalness, setNaturalness] = useState(4.0);
  const [intelligibility, setIntelligibility] = useState(4.3);
  const [prosody, setProsody] = useState(3.8);
  const [feedback, setFeedback] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const activeModel = models.find(m => String(m.id) === (selectedModelId || String(models[0]?.id))) || models[0];
  const isStt = activeModel?.taskType === 'STT';

  const handleRecordEval = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeModel) return;
    setSubmitting(true);
    try {
      const payload = isStt
        ? {
            referenceText: refText,
            hypothesisText: hypText,
            reviewerFeedback: feedback,
            speakerSeparatedVerified: true,
          }
        : {
            pronunciationAccuracy: pronAcc,
            naturalnessRating: naturalness,
            intelligibility,
            prosodyScore: prosody,
            reviewerFeedback: feedback,
            speakerSeparatedVerified: true,
          };
      const res = await fetch(`/api/models/${activeModel.id}/evaluate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        onToast(data.error || 'Evaluation failed.', 'error');
        return;
      }
      setFeedback('');
      onToast(`Recorded ${activeModel.taskType} evaluation for ${activeModel.name}.`, 'success');
      onRefresh();
    } catch {
      onToast('Failed to save evaluation.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
          Model Evaluation
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Separate speaker-isolated evaluation workflows for STT (WER / CER) and TTS (listening ratings).
        </p>
      </div>

      <form
        onSubmit={handleRecordEval}
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 text-xs"
      >
        <label className="block space-y-1">
          <span className="font-semibold text-slate-700 dark:text-slate-300">Select model to evaluate</span>
          <select
            value={selectedModelId || String(models[0]?.id || '')}
            onChange={e => setSelectedModelId(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
          >
            {models.map(m => (
              <option key={m.id} value={m.id}>
                {m.name} v{m.version} ({m.taskType}) — {m.evaluations?.length || 0} evaluations
              </option>
            ))}
          </select>
        </label>

        {isStt ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="space-y-1">
              <span className="font-semibold text-slate-700 dark:text-slate-300">Reference transcript</span>
              <textarea rows={2} value={refText} onChange={e => setRefText(e.target.value)} className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-slate-700 dark:text-slate-300">Model hypothesis</span>
              <textarea rows={2} value={hypText} onChange={e => setHypText(e.target.value)} className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </label>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: 'Pronunciation (1–5)', value: pronAcc, set: setPronAcc },
              { label: 'Naturalness (1–5)', value: naturalness, set: setNaturalness },
              { label: 'Intelligibility (1–5)', value: intelligibility, set: setIntelligibility },
              { label: 'Prosody (1–5)', value: prosody, set: setProsody },
            ].map(item => (
              <label key={item.label} className="space-y-1">
                <span className="font-semibold text-slate-700 dark:text-slate-300">{item.label}</span>
                <input
                  type="number"
                  min={1}
                  max={5}
                  step={0.1}
                  value={item.value}
                  onChange={e => item.set(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                />
              </label>
            ))}
          </div>
        )}

        <label className="block space-y-1">
          <span className="font-semibold text-slate-700 dark:text-slate-300">Reviewer notes</span>
          <input
            type="text"
            value={feedback}
            onChange={e => setFeedback(e.target.value)}
            placeholder="Dialect consistency, noise sensitivity, or pronunciation observations..."
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
        </label>

        <button
          type="submit"
          disabled={submitting || !activeModel}
          className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold flex items-center gap-1.5"
        >
          <BarChart3 size={14} />
          <span>{submitting ? 'Saving...' : 'Compute & save evaluation'}</span>
        </button>
      </form>

      {/* Evaluation Comparison Table */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-100 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white">
          Model evaluation history & comparison
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500">
                <th className="py-2.5 px-4 font-semibold">Model</th>
                <th className="py-2.5 px-4 font-semibold">Task</th>
                <th className="py-2.5 px-4 font-semibold text-right">WER / CER</th>
                <th className="py-2.5 px-4 font-semibold text-right">TTS Ratings (Pron/Nat/Int)</th>
                <th className="py-2.5 px-4 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {models.map(m => {
                const latest = m.evaluations?.[0];
                return (
                  <tr key={m.id}>
                    <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">
                      {m.name} <span className="font-mono text-slate-500 font-normal">v{m.version}</span>
                    </td>
                    <td className="py-3 px-4">{m.taskType}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {latest && latest.wer !== null
                        ? `${(latest.wer * 100).toFixed(1)}% / ${(latest.cer * 100).toFixed(1)}%`
                        : '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {latest && latest.naturalnessRating !== null
                        ? `${latest.pronunciationAccuracy} / ${latest.naturalnessRating} / ${latest.intelligibility}`
                        : '—'}
                    </td>
                    <td className="py-3 px-4 capitalize text-slate-600 dark:text-slate-400">{m.status}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

interface DeployedModelsTabProps {
  models: any[];
  onRefresh: () => void;
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export const DeployedModelsTab: React.FC<DeployedModelsTabProps> = ({
  models,
  onRefresh,
  onToast,
}) => {
  const handleDeploy = async (modelId: number, name: string) => {
    try {
      const res = await authFetch(`/api/models/${modelId}/deploy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ environment: 'staging' }),
      });
      const data = await res.json();
      if (!res.ok) {
        onToast(data.error || 'Deployment gate blocked.', 'error');
        return;
      }
      onToast(`Deployed ${name} to staging.`, 'success');
      onRefresh();
    } catch {
      onToast('Deployment failed. Sign in with Administrator role.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
          Deployed Models Registry
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Deployment requires at least one completed evaluation and server-verified Administrator approval.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {models.map(m => {
          const hasEval = (m.evaluations?.length || 0) > 0;
          return (
            <div
              key={m.id}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4 text-xs"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span className="font-mono">{m.taskType} · v{m.version}</span>
                  <span className="capitalize font-semibold text-indigo-600 dark:text-indigo-400">{m.status}</span>
                </div>
                <div className="text-sm font-bold text-slate-900 dark:text-white">{m.name}</div>
                <div className="text-slate-500">
                  Scripts: {(m.supportedScripts || []).join(', ')}
                </div>
                <div className="text-slate-500">
                  Supported styles: {(m.supportedStyles || []).join(', ')}
                </div>
                <div className="text-slate-500 font-mono">
                  Endpoint: {m.endpointUrl || 'Not deployed'}
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                {!hasEval && (
                  <div className="text-[11px] text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                    <AlertCircle size={12} /> Evaluation required before deploy
                  </div>
                )}
                {m.status === 'deployed' ? (
                  <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold flex items-center gap-1.5">
                    <ShieldCheck size={14} /> Active in runtime registry
                  </div>
                ) : (
                  <button
                    onClick={() => handleDeploy(m.id, m.name)}
                    disabled={!hasEval}
                    className="w-full py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 text-white font-semibold flex items-center justify-center gap-1.5"
                  >
                    <Rocket size={13} />
                    <span>Approve & deploy (staging)</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
