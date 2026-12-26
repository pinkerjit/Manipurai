import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square, Upload, RotateCcw, Play, CheckCircle2, AlertCircle, Keyboard } from 'lucide-react';
import { MANIPURI_DIALECTS, meiteiMayekToRoman, romanToMeiteiMayek } from '../../utils/linguistics';
import { CONTRIBUTION_CONSENT_DEFAULT, type ContributionRecord } from './RewardsTypes';
import { p5Fetch } from '../phase5/phase5Api';

interface Props {
  authenticated: boolean;
  onRequireSignIn: () => void;
  onOpenKeyboard: () => void;
  onSubmitted: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export const ContributorAudioCapture: React.FC<Props> = ({
  authenticated,
  onRequireSignIn,
  onOpenKeyboard,
  onSubmitted,
  onNotify,
}) => {
  const [contributionType, setContributionType] = useState<'word_audio' | 'sentence_audio' | 'pronunciation_example'>(
    'word_audio'
  );
  const [wordRomanized, setWordRomanized] = useState('');
  const [wordMeitei, setWordMeitei] = useState('');
  const [meaning, setMeaning] = useState('');
  const [sentenceText, setSentenceText] = useState('');
  const [sentenceTranslation, setSentenceTranslation] = useState('');
  const [dialect, setDialect] = useState('Imphal Central Standard');
  const [sourceReference, setSourceReference] = useState('Native speaker recording');
  const [targetEntryCode, setTargetEntryCode] = useState('');
  const [preserveOriginal, setPreserveOriginal] = useState(true);
  const [consent, setConsent] = useState({ ...CONTRIBUTION_CONSENT_DEFAULT });

  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [audioFile, setAudioFile] = useState<{
    base64: string;
    mimeType: string;
    filename: string;
    previewUrl: string;
    sizeBytes: number;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [lastResult, setLastResult] = useState<ContributionRecord | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (audioFile?.previewUrl) URL.revokeObjectURL(audioFile.previewUrl);
    };
  }, [audioFile]);

  const blobToBase64 = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read audio bytes.'));
      reader.readAsDataURL(blob);
    });

  const handleStartRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : 'audio/mp4';

      const rec = new MediaRecorder(stream, { mimeType });
      chunksRef.current = [];
      rec.ondataavailable = e => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        const blob = new Blob(chunksRef.current, { type: mimeType });
        const base64 = await blobToBase64(blob);
        const previewUrl = URL.createObjectURL(blob);
        setAudioFile({
          base64,
          mimeType,
          filename: `mic_${Date.now()}.webm`,
          previewUrl,
          sizeBytes: blob.size,
        });
      };
      recorderRef.current = rec;
      rec.start();
      setIsRecording(true);
      setRecordSeconds(0);
      timerRef.current = window.setInterval(() => setRecordSeconds(s => s + 1), 1000);
    } catch {
      onNotify('Microphone access was denied or unavailable in this browser.', true);
    }
  };

  const handleStopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setIsRecording(false);
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const base64 = await blobToBase64(file);
    const previewUrl = URL.createObjectURL(file);
    setAudioFile({
      base64,
      mimeType: file.type || 'audio/wav',
      filename: file.name,
      previewUrl,
      sizeBytes: file.size,
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authenticated) {
      onRequireSignIn();
      return;
    }
    if (!audioFile) {
      onNotify('Please record or upload a pronunciation audio file first.', true);
      return;
    }

    try {
      setSubmitting(true);
      setUploadProgress(25);
      const timer = window.setInterval(() => {
        setUploadProgress(p => (p < 85 ? p + 12 : p));
      }, 240);

      const res = await p5Fetch('/api/rewards/contributions', {
        method: 'POST',
        body: JSON.stringify({
          contributionType,
          script: wordMeitei ? 'mixed' : 'romanized',
          wordRomanized,
          wordMeitei,
          wordEnglish: meaning,
          meaning,
          sentenceText,
          sentenceTranslation,
          dialect,
          sourceReference,
          targetEntryCode: targetEntryCode || null,
          preserveOriginal,
          consent,
          audioBase64: audioFile.base64,
          audioMimeType: audioFile.mimeType,
          audioFilename: audioFile.filename,
        }),
      });
      window.clearInterval(timer);
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'Audio contribution failed validation.', true);
        setUploadProgress(0);
        return;
      }

      setUploadProgress(100);
      setLastResult({ ...data.contribution, audio: data.audio });
      onNotify(`Audio verified (FLAC + Opus saved) and queued. Pending ${data.estimatedPendingPoints} pts.`);
      onSubmitted();
    } catch {
      onNotify('Upload failed due to a network or server error.', true);
      setUploadProgress(0);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-3xl bg-white/92 dark:bg-[#122036] border border-[#D9ECF8] dark:border-[#213652] p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#142333] dark:text-white">
              Record or Upload Pronunciation Audio
            </h2>
            <p className="text-xs text-[#5E7B96] dark:text-[#9CB7D1] mt-1">
              Supports WAV, MP3, M4A, FLAC, OGG, and WebM. Automatically checks format, silence, clipping, noise floor, and encodes private 16kHz FLAC + 32kbps Opus variants.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenKeyboard}
            className="px-3 py-1.5 rounded-full border border-[#D9ECF8] dark:border-[#213652] text-xs font-semibold text-[#1A73C7] dark:text-[#7ED0FF] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Keyboard size={14} /> Meitei Keyboard
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <label className="space-y-1">
              <span className="font-semibold text-[#142333] dark:text-white">Audio Contribution Type</span>
              <select
                value={contributionType}
                onChange={e => setContributionType(e.target.value as any)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B]"
              >
                <option value="word_audio">Word Pronunciation Audio (20 pts)</option>
                <option value="sentence_audio">Sentence Pronunciation Audio (25 pts)</option>
                <option value="pronunciation_example">Additional Pronunciation Example (20 pts)</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-[#142333] dark:text-white">Dialect Variety</span>
              <select
                value={dialect}
                onChange={e => setDialect(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B]"
              >
                {MANIPURI_DIALECTS.map(d => (
                  <option key={d.id} value={d.name}>{d.name}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-[#142333] dark:text-white">Target Dictionary Code (Optional)</span>
              <input
                type="text"
                value={targetEntryCode}
                onChange={e => setTargetEntryCode(e.target.value)}
                placeholder="e.g. dict_001"
                className="w-full px-3 py-2.5 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B]"
              />
            </label>
          </div>

          {contributionType === 'sentence_audio' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="font-semibold">Spoken Manipuri Sentence</span>
                <input
                  type="text"
                  required
                  value={sentenceText}
                  onChange={e => setSentenceText(e.target.value)}
                  placeholder="e.g. Eikhoi Manipuri lon tamli."
                  className="w-full px-3 py-2.5 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B]"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">English Sentence Translation</span>
                <input
                  type="text"
                  required
                  value={sentenceTranslation}
                  onChange={e => setSentenceTranslation(e.target.value)}
                  placeholder="e.g. We are learning the Manipuri language."
                  className="w-full px-3 py-2.5 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B]"
                />
              </label>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <label className="space-y-1">
                <span className="font-semibold">Romanized Manipuri Word</span>
                <input
                  type="text"
                  required={!wordMeitei}
                  value={wordRomanized}
                  onChange={e => setWordRomanized(e.target.value)}
                  onBlur={() => {
                    if (wordRomanized && !wordMeitei) setWordMeitei(romanToMeiteiMayek(wordRomanized));
                  }}
                  placeholder="e.g. Khurumjari"
                  className="w-full px-3 py-2.5 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B]"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Meitei Mayek</span>
                <input
                  type="text"
                  value={wordMeitei}
                  onChange={e => setWordMeitei(e.target.value)}
                  onBlur={() => {
                    if (wordMeitei && !wordRomanized) setWordRomanized(meiteiMayekToRoman(wordMeitei));
                  }}
                  placeholder="e.g. ꯈꯨꯔꯨꯝꯖꯔꯤ"
                  className="w-full px-3 py-2.5 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] font-meetei"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">English Meaning</span>
                <input
                  type="text"
                  required
                  value={meaning}
                  onChange={e => setMeaning(e.target.value)}
                  placeholder="e.g. Respectful greeting"
                  className="w-full px-3 py-2.5 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B]"
                />
              </label>
            </div>
          )}

          {/* Mic + File Upload Controls */}
          <div className="pt-2 border-t border-[#E6F3FC] dark:border-[#213652] flex flex-wrap items-center gap-3 text-xs">
            {!isRecording ? (
              <button
                type="button"
                onClick={handleStartRecording}
                className="px-4 py-2.5 rounded-full bg-gradient-to-r from-[#5EC8FF] to-[#32A0F2] text-white font-semibold inline-flex items-center gap-2 shadow-xs whitespace-nowrap shrink-0"
              >
                <Mic size={15} /> Record Microphone
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStopRecording}
                className="px-4 py-2.5 rounded-full bg-red-600 text-white font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <Square size={14} /> Stop Recording ({recordSeconds}s)
              </button>
            )}

            <label className="px-4 py-2.5 rounded-full border border-[#CBE6F8] dark:border-[#243E5F] bg-[#F4FAFF] dark:bg-[#0D192B] font-semibold text-[#1A73C7] dark:text-[#7ED0FF] cursor-pointer inline-flex items-center gap-2 whitespace-nowrap shrink-0">
              <Upload size={14} /> Upload WAV / MP3 / M4A / FLAC
              <input
                type="file"
                accept=".wav,.mp3,.m4a,.flac,.ogg,.webm,audio/*"
                onChange={handleFilePick}
                className="hidden"
              />
            </label>

            {audioFile && (
              <div className="flex flex-wrap items-center gap-3">
                <audio controls src={audioFile.previewUrl} className="h-9 max-w-[260px]" />
                <button
                  type="button"
                  onClick={() => setAudioFile(null)}
                  className="px-3 py-1.5 rounded-full border border-[#D9ECF8] dark:border-[#213652] text-[#5E7B96] hover:text-red-500 inline-flex items-center gap-1"
                >
                  <RotateCcw size={13} /> Re-record
                </button>
                <span className="font-mono tabular-nums text-[#5E7B96]">
                  {audioFile.filename} · {(audioFile.sizeBytes / 1024).toFixed(1)} KB
                </span>
              </div>
            )}
          </div>

          {uploadProgress > 0 && (
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] font-mono tabular-nums text-[#5E7B96]">
                <span>Uploading & running CPU FFmpeg FLAC/Opus validation</span>
                <span>{uploadProgress}%</span>
              </div>
              <div className="h-2 rounded-full bg-[#E6F3FC] dark:bg-[#0D192B] overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#5EC8FF] to-[#32A0F2] transition-all duration-200"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          )}

          {/* Separate Granular Consent & Retention */}
          <div className="pt-3 border-t border-[#E6F3FC] dark:border-[#213652] space-y-2.5 text-xs">
            <div className="font-semibold text-[#142333] dark:text-white">
              Granular Speaker Consent & Intended Data Rights
            </div>
            <p className="text-[11px] text-[#5E7B96] dark:text-[#9CB7D1]">
              Reward approval only compensates verified community verification and never grants unlimited rights to reuse your voice. Audio is stored privately in object storage and played via short-lived signed URLs.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={consent.publicDictionaryDisplay}
                  onChange={e => setConsent({ ...consent, publicDictionaryDisplay: e.target.checked })}
                  className="mt-0.5 accent-[#32A0F2]"
                />
                <span>1. Allow approved transcript in public dictionary</span>
              </label>
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={consent.publicAudioPlayback}
                  onChange={e => setConsent({ ...consent, publicAudioPlayback: e.target.checked })}
                  className="mt-0.5 accent-[#32A0F2]"
                />
                <span>2. Allow learner playback via short-lived signed URLs</span>
              </label>
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={consent.aiModelTraining}
                  onChange={e => setConsent({ ...consent, aiModelTraining: e.target.checked })}
                  className="mt-0.5 accent-[#32A0F2]"
                />
                <span>3. Separate consent: allow 16kHz FLAC for AI model training</span>
              </label>
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={consent.datasetExportRedistribution}
                  onChange={e => setConsent({ ...consent, datasetExportRedistribution: e.target.checked })}
                  className="mt-0.5 accent-[#32A0F2]"
                />
                <span>4. Allow open dataset export & redistribution</span>
              </label>
            </div>
            <label className="flex items-start gap-2 cursor-pointer text-[11px] text-[#5E7B96]">
              <input
                type="checkbox"
                checked={preserveOriginal}
                onChange={e => setPreserveOriginal(e.target.checked)}
                className="mt-0.5 accent-[#32A0F2]"
              />
              <span>Preserve archival Original audio alongside FLAC training & Opus playback variants</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <input
              type="text"
              value={sourceReference}
              onChange={e => setSourceReference(e.target.value)}
              placeholder="Source / recording notes"
              className="flex-1 min-w-[220px] px-3 py-2 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] text-xs"
            />
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 rounded-full bg-gradient-to-r from-[#5EC8FF] to-[#32A0F2] text-white text-xs font-semibold shadow-sm hover:opacity-95 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {submitting ? 'Validating & Uploading...' : 'Submit Audio Contribution'}
            </button>
          </div>
        </form>
      </div>

      {/* Acoustic Quality Report After Upload */}
      {lastResult?.audio && (
        <div className="rounded-3xl bg-[#F0F9FF] dark:bg-[#122238] border border-[#CBE6F8] dark:border-[#243E5F] p-5 text-xs space-y-2">
          <div className="font-bold text-[#142333] dark:text-white flex items-center gap-2">
            <CheckCircle2 size={16} className="text-emerald-600" />
            Audio Quality & Compression Report · {lastResult.contributionCode}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 font-mono tabular-nums pt-1">
            <div>Duration: <strong>{lastResult.audio.durationSec}s</strong></div>
            <div>Quality: <strong>{lastResult.audio.qualityScore}/100</strong></div>
            <div>Silence: <strong>{Math.round(lastResult.audio.silenceRatio * 100)}%</strong></div>
            <div>Noise Floor: <strong>{lastResult.audio.noiseFloorDb} dB</strong></div>
            <div>Clipping: <strong>{lastResult.audio.clippingDetected ? 'Detected' : 'None'}</strong></div>
          </div>
          <div className="text-[#5E7B96] dark:text-[#9CB7D1]">
            Private Storage Variants: {lastResult.audio.originalObjectKey ? 'Original + ' : ''}FLAC (16kHz) + Opus (32k) · Malware scan: {lastResult.audio.malwareScanResult}
          </div>
        </div>
      )}
    </div>
  );
};
