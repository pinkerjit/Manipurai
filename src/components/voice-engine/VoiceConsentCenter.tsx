/**
 * SAYOL AI – Voice Data Consent Center
 * Lets users inspect their own voice recordings, view actual storage compression
 * savings, manage all 5 separate consent flags, withdraw future AI training permission,
 * or request coordinated recording deletion.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { ShieldCheck, Trash2, Ban, RefreshCw, AlertCircle, Volume2 } from 'lucide-react';
import { getPhase5SessionKey, p5Fetch } from '../phase5/phase5Api';
import { formatBytesCompact } from '../../utils/browserAudioCompressor';

interface MyRecording {
  id: string;
  assetId?: string | null;
  recordCode: string;
  sourceModule: string;
  status: string;
  privacyScope: string;
  dialect: string;
  detectedLanguage: string;
  detectedScript: string;
  sensitiveContentFlag: boolean;
  transcript: string;
  durationSec: number;
  qualityScore: number;
  hasAudio: boolean;
  playbackUrl: string | null;
  compression?: {
    codec: string;
    bitrateKbps: number;
    compressionProfile: string;
    processingStatus: string;
    originalSizeBytes: number;
    compressedSizeBytes: number;
    storageSavedBytes: number;
    savedPercent: number;
    compressionRatio: number;
    storageProvider: string;
  } | null;
  consent: {
    serviceProcessing: boolean;
    personalLearning: boolean;
    publicSharing: boolean;
    aiTraining: boolean;
    datasetExport: boolean;
    consentSource: string;
    withdrawnAt: string | null;
  } | null;
  createdAt: string;
}

export const VoiceConsentCenter: React.FC<{
  onNotify?: (msg: string, isError?: boolean) => void;
}> = ({ onNotify }) => {
  const [recordings, setRecordings] = useState<MyRecording[]>([]);
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadRecordings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await p5Fetch('/api/voice-engine/my-recordings', {
        headers: { 'x-sayol-session-key': getPhase5SessionKey() },
      });
      const json = await res.json();
      if (res.ok) {
        setRecordings(json.recordings || []);
        setNotice(json.releasedDatasetNotice || '');
      }
    } catch {
      // ignore transient error
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadRecordings();
  }, [loadRecordings]);

  const handleWithdraw = async (id: string) => {
    setBusyId(id);
    try {
      const res = await p5Fetch('/api/voice-engine/consent/withdraw', {
        method: 'POST',
        headers: { 'x-sayol-session-key': getPhase5SessionKey() },
        body: JSON.stringify({ recordId: id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not withdraw consent.');
      onNotify?.('Future AI training consent withdrawn.');
      await loadRecordings();
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Action failed.', true);
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setBusyId(id);
    try {
      const res = await p5Fetch('/api/voice-engine/deletion-request', {
        method: 'POST',
        headers: { 'x-sayol-session-key': getPhase5SessionKey() },
        body: JSON.stringify({ recordId: id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not delete recording.');
      onNotify?.('Recording removed from active storage and future training.');
      await loadRecordings();
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Deletion failed.', true);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="rounded-3xl bg-white dark:bg-[#1D261D] border border-[#DCE8DC] dark:border-[#2D3B2D] p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-[#1F2A1F] dark:text-[#F4FFF4] flex items-center gap-2">
            <ShieldCheck size={16} className="text-[#3BB273]" />
            Voice Data Consent Center
          </h2>
          <p className="text-xs text-[#556455] dark:text-[#BCC8BC] mt-0.5">
            Review every recording you contributed, manage AI training permission, or request deletion.
          </p>
        </div>
        <button
          type="button"
          onClick={loadRecordings}
          className="px-3 py-1.5 rounded-xl bg-[#EEF6EE] dark:bg-[#141B14] border border-[#DCE8DC] dark:border-[#2D3B2D] text-xs font-semibold text-[#1F2A1F] dark:text-[#F4FFF4] inline-flex items-center gap-1.5"
        >
          <RefreshCw size={12} /> Refresh
        </button>
      </div>

      {notice && (
        <div className="rounded-2xl bg-[#EEF6EE] dark:bg-[#141B14] border border-[#DCE8DC] dark:border-[#2D3B2D] p-3 text-[11px] text-[#556455] dark:text-[#BCC8BC] flex items-start gap-2">
          <AlertCircle size={14} className="shrink-0 mt-0.5 text-[#3BB273]" />
          <span>{notice}</span>
        </div>
      )}

      {loading ? (
        <div className="text-xs text-[#7A8A7A] py-4">Loading your voice recordings...</div>
      ) : recordings.length === 0 ? (
        <div className="rounded-2xl bg-[#F4F9F4] dark:bg-[#141B14] border border-[#E8F2E8] dark:border-[#2D3B2D] p-5 text-xs text-[#556455] dark:text-[#BCC8BC]">
          You have not contributed any recordings in this session yet. Use <strong>Dictionary &amp; Voice</strong>, <strong>Voice Assistant</strong>, <strong>Pronunciation Coach</strong>, or <strong>My Vocabulary</strong> to record voluntarily.
        </div>
      ) : (
        <div className="space-y-3">
          {recordings.map((rec) => (
            <div
              key={rec.id}
              className="rounded-2xl bg-[#FAFDFA] dark:bg-[#141B14] border border-[#DCE8DC] dark:border-[#2D3B2D] p-4 space-y-2.5 text-xs"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="font-bold text-[#1F2A1F] dark:text-[#F4FFF4]">
                    {rec.transcript || '(No transcript)'}{' '}
                    <span className="font-mono font-normal text-[10px] text-[#7A8A7A]">{rec.recordCode}</span>
                  </div>
                  <div className="text-[11px] text-[#556455] dark:text-[#BCC8BC]">
                    {rec.sourceModule} · {rec.dialect} · {rec.durationSec.toFixed(1)}s · QA {rec.qualityScore}/100 · Status: <strong>{rec.status}</strong>
                  </div>
                  {rec.compression && rec.compression.originalSizeBytes > 0 && (
                    <div className="text-[11px] text-[#3BB273] font-medium mt-0.5">
                      {formatBytesCompact(rec.compression.originalSizeBytes)} →{' '}
                      {formatBytesCompact(rec.compression.compressedSizeBytes)}
                      {rec.compression.savedPercent > 0
                        ? ` (${rec.compression.savedPercent}% storage saved)`
                        : ''}
                    </div>
                  )}
                </div>
                {rec.sensitiveContentFlag && (
                  <span className="px-2 py-0.5 rounded-lg bg-[#E25D5D]/15 text-[#b83737] dark:text-[#f28b8b] text-[10px] font-semibold">
                    Sensitive blocked
                  </span>
                )}
              </div>

              {rec.consent && (
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 text-[10px]">
                  {[
                    ['Service', rec.consent.serviceProcessing],
                    ['Learning', rec.consent.personalLearning],
                    ['Public Dict', rec.consent.publicSharing],
                    ['AI Training', rec.consent.aiTraining],
                    ['Export', rec.consent.datasetExport],
                  ].map(([label, val]) => (
                    <div
                      key={String(label)}
                      className={`px-2 py-1 rounded-lg border text-center font-semibold ${
                        val
                          ? 'bg-[#D8EAD7] border-[#8CCB89] text-[#1F2A1F]'
                          : 'bg-white dark:bg-[#1D261D] border-[#DCE8DC] dark:border-[#2D3B2D] text-[#7A8A7A]'
                      }`}
                    >
                      {label}: {val ? 'Yes' : 'No'}
                    </div>
                  ))}
                </div>
              )}

              {rec.hasAudio && rec.playbackUrl && (
                <div className="flex items-center gap-2 pt-1">
                  <Volume2 size={13} className="text-[#3BB273] shrink-0" />
                  <audio controls src={rec.playbackUrl} className="h-8 flex-1 max-w-sm" />
                </div>
              )}

              {rec.status !== 'deleted' && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {rec.consent?.aiTraining && (
                    <button
                      type="button"
                      disabled={busyId === rec.id}
                      onClick={() => handleWithdraw(rec.id)}
                      className="px-3 py-1.5 rounded-xl border border-[#DCE8DC] dark:border-[#2D3B2D] bg-white dark:bg-[#1D261D] hover:bg-[#EEF6EE] text-[#1F2A1F] dark:text-[#F4FFF4] text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      <Ban size={12} /> Withdraw Training Consent
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyId === rec.id}
                    onClick={() => handleDelete(rec.id)}
                    className="px-3 py-1.5 rounded-xl bg-[#E25D5D]/10 hover:bg-[#E25D5D]/20 text-[#b83737] dark:text-[#f28b8b] text-[11px] font-semibold inline-flex items-center gap-1"
                  >
                    <Trash2 size={12} /> Delete Recording
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
