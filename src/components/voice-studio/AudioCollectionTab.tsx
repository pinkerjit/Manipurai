/**
 * Community Audio Collection Portal (Resumable Chunked Upload + CPU FFmpeg Pipeline)
 * Supports WAV, MP3, M4A, FLAC, OGG, and WebM recordings (file upload or live microphone),
 * SHA-256 verification, automatic chunk retries, FFmpeg FLAC/Opus compression tracking,
 * signed URL playback, and 4 strictly separate speaker consent declarations.
 */

import React, { useRef, useState } from 'react';
import {
  Upload,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Mic,
  Square,
  Play,
  Cpu,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase';

interface AudioCollectionTabProps {
  onSubmitted: () => void;
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

async function computeSha256Hex(buffer: ArrayBuffer): Promise<string> {
  const hashBuf = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(hashBuf))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

export const AudioCollectionTab: React.FC<AudioCollectionTabProps> = ({
  onSubmitted,
  onToast,
}) => {
  const [contributionType, setContributionType] = useState('sentence');
  const [transcriptText, setTranscriptText] = useState('');
  const [script, setScript] = useState('romanized');
  const [speakerCode, setSpeakerCode] = useState(`SPK-${Math.floor(2000 + Math.random() * 7999)}`);
  const [dialect, setDialect] = useState('Imphal Central Standard');
  const [environment, setEnvironment] = useState('quiet_indoor');
  const [recordingLanguage, setRecordingLanguage] = useState('Manipuri');
  const [ageRange, setAgeRange] = useState('');
  const [recordingDate, setRecordingDate] = useState(new Date().toISOString().slice(0, 10));
  const [durationSeconds, setDurationSeconds] = useState(2.5);

  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [fileInfo, setFileInfo] = useState<{ name: string; type: string; size: number } | null>(null);

  // Microphone recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recSec, setRecSec] = useState(0);
  const recRef = useRef<MediaRecorder | null>(null);
  const timerRef = useRef<number | null>(null);
  const recChunksRef = useRef<Blob[]>([]);

  // 4 strictly separate consent flags + optional explicit voice cloning consent
  const [publicDictionaryDisplay, setPublicDictionaryDisplay] = useState(true);
  const [publicAudioPlayback, setPublicAudioPlayback] = useState(true);
  const [aiModelTraining, setAiModelTraining] = useState(false);
  const [datasetExportRedistribution, setDatasetExportRedistribution] = useState(false);
  const [voiceCloningExplicit, setVoiceCloningExplicit] = useState(false);
  const [licenseCode, setLicenseCode] = useState('CC-BY-4.0');

  const [submitting, setSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{
    percent: number;
    chunkIndex: number;
    totalChunks: number;
    stageLabel: string;
  } | null>(null);
  const [pipelineResult, setPipelineResult] = useState<{
    contributionId: number;
    contributionCode: string;
    isDuplicate: boolean;
    job: any;
    variants: any[];
    signedAudioUrl?: string | null;
  } | null>(null);

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('audio/') && !/\.(wav|mp3|m4a|flac|ogg|webm)$/i.test(file.name)) {
      onToast('Only WAV, MP3, M4A, FLAC, OGG, or WebM audio files are accepted.', 'error');
      return;
    }
    setAudioFile(file);
    setFileInfo({ name: file.name, type: file.type || 'audio/wav', size: file.size });
    const url = URL.createObjectURL(file);
    const probe = new Audio(url);
    probe.onloadedmetadata = () => {
      if (Number.isFinite(probe.duration) && probe.duration > 0) {
        setDurationSeconds(Number(probe.duration.toFixed(1)));
      }
      URL.revokeObjectURL(url);
    };
  };

  const toggleRecording = async () => {
    if (isRecording) {
      if (timerRef.current) window.clearInterval(timerRef.current);
      recRef.current?.stop();
      setIsRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      recRef.current = rec;
      recChunksRef.current = [];
      rec.ondataavailable = ev => {
        if (ev.data.size > 0) recChunksRef.current.push(ev.data);
      };
      rec.onstop = () => {
        const mime = rec.mimeType || 'audio/webm';
        const blob = new Blob(recChunksRef.current, { type: mime });
        const file = new File([blob], `mic_${Date.now()}.webm`, { type: mime });
        setAudioFile(file);
        setFileInfo({ name: file.name, type: mime, size: file.size });
        setDurationSeconds(Math.max(0.5, Number(recSec.toFixed(1)) || 1.5));
        stream.getTracks().forEach(t => t.stop());
      };
      rec.start();
      setRecSec(0);
      setIsRecording(true);
      timerRef.current = window.setInterval(() => setRecSec(s => Number((s + 0.1).toFixed(1))), 100);
    } catch {
      onToast('Microphone permission denied or unavailable. You can attach an audio file instead.', 'error');
    }
  };

  const uploadChunkWithRetry = async (uploadId: string, index: number, chunk: Blob, maxRetries = 3) => {
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        const res = await authFetch(`/api/uploads/${uploadId}/chunk/${index}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: chunk,
        });
        if (res.ok) return await res.json();
        if (attempt === maxRetries) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || `Chunk ${index} failed.`);
        }
      } catch (err) {
        if (attempt === maxRetries) throw err;
        await new Promise(r => setTimeout(r, 250 * attempt));
      }
    }
  };

  const handleFetchSignedPreview = async (contributionId: number) => {
    try {
      const res = await authFetch(`/api/contributions/${contributionId}/signed-url?variant=opus_playback`);
      const json = await res.json();
      if (!res.ok) {
        onToast(json.error || 'Could not generate signed URL.', 'error');
        return;
      }
      setPipelineResult(prev => (prev ? { ...prev, signedAudioUrl: json.signedUrl } : prev));
    } catch {
      onToast('Failed to fetch signed playback URL.', 'error');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transcriptText.trim()) {
      onToast('Please enter the matching transcript text.', 'error');
      return;
    }
    setSubmitting(true);
    setPipelineResult(null);

    try {
      if (audioFile) {
        // Resumable chunked upload -> SHA-256 verification -> FFmpeg CPU compression pipeline
        setUploadProgress({ percent: 5, chunkIndex: 0, totalChunks: 1, stageLabel: 'Computing SHA-256 checksum...' });
        const arrayBuf = await audioFile.arrayBuffer();
        const sha256 = await computeSha256Hex(arrayBuf);

        const initRes = await authFetch('/api/uploads/init', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            filename: audioFile.name,
            mimeType: audioFile.type || 'audio/wav',
            totalSizeBytes: audioFile.size,
            chunkSizeBytes: 512 * 1024,
            sha256Expected: sha256,
          }),
        });
        const initJson = await initRes.json();
        if (!initRes.ok) throw new Error(initJson.error || 'Upload initialization failed.');

        const { uploadId, chunkSizeBytes, totalChunks } = initJson;
        for (let idx = 0; idx < totalChunks; idx++) {
          const start = idx * chunkSizeBytes;
          const end = Math.min(audioFile.size, start + chunkSizeBytes);
          const slice = audioFile.slice(start, end);
          setUploadProgress({
            percent: Math.round(((idx + 0.5) / totalChunks) * 80),
            chunkIndex: idx + 1,
            totalChunks,
            stageLabel: `Uploading chunk ${idx + 1} of ${totalChunks}...`,
          });
          await uploadChunkWithRetry(uploadId, idx, slice);
        }

        setUploadProgress({
          percent: 90,
          chunkIndex: totalChunks,
          totalChunks,
          stageLabel: 'Scanning & running FFmpeg (FLAC 16k + Opus 32k)...',
        });

        const completeRes = await authFetch(`/api/uploads/${uploadId}/complete`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contributionType,
            transcriptText: transcriptText.trim(),
            script,
            speakerCode: speakerCode.trim(),
            dialect: dialect.trim() || null,
            environment,
            recordingLanguage,
            ageRange: ageRange || null,
            recordingDate,
            durationSeconds,
            licenseCode,
            consent: {
              publicDictionaryDisplay,
              publicAudioPlayback,
              aiModelTraining,
              datasetExportRedistribution,
              voiceCloningExplicit,
            },
          }),
        });
        const completeJson = await completeRes.json();
        if (!completeRes.ok) throw new Error(completeJson.error || 'Upload assembly/pipeline failed.');

        setUploadProgress({ percent: 100, chunkIndex: totalChunks, totalChunks, stageLabel: 'Completed' });
        setPipelineResult({
          contributionId: completeJson.contribution.id,
          contributionCode: completeJson.contribution.contributionCode,
          isDuplicate: Boolean(completeJson.isDuplicate),
          job: completeJson.pipelineJob,
          variants: completeJson.variants || [],
        });
        setTranscriptText('');
        setAudioFile(null);
        setFileInfo(null);
        onToast(
          `Uploaded ${completeJson.contribution.contributionCode} and compressed into FLAC + Opus variants.`,
          'success'
        );
        onSubmitted();
      } else {
        // Metadata-only submission fallback when no file attached
        const res = await authFetch('/api/audio/contributions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contributionType,
            transcriptText: transcriptText.trim(),
            script,
            speakerCode: speakerCode.trim(),
            dialect: dialect.trim() || null,
            environment,
            recordingLanguage,
            ageRange: ageRange || null,
            recordingDate,
            mimeType: 'audio/wav',
            fileSizeBytes: Math.round(durationSeconds * 32000),
            durationSeconds,
            licenseCode,
            consent: {
              publicDictionaryDisplay,
              publicAudioPlayback,
              aiModelTraining,
              datasetExportRedistribution,
              voiceCloningExplicit,
            },
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Submission failed.');
        setTranscriptText('');
        setPipelineResult({
          contributionId: data.contribution.id,
          contributionCode: data.contribution.contributionCode,
          isDuplicate: false,
          job: null,
          variants: [],
        });
        onToast('Metadata contribution recorded with separate consent flags.', 'success');
        onSubmitted();
      }
    } catch (err: any) {
      onToast(err?.message || 'Failed to submit contribution.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-[#142333] dark:text-white">
          Community Audio Collection & Compression Pipeline
        </h2>
        <p className="text-xs text-[#4D657C] dark:text-[#8FB0CE]">
          Upload or record WAV, MP3, M4A, FLAC, OGG, or WebM speech with resumable chunking, SHA-256 verification, and CPU FFmpeg transcoding.
        </p>
      </div>

      {/* Live Chunked Upload Progress */}
      {uploadProgress && submitting && (
        <div className="rounded-3xl bg-white/95 dark:bg-[#142238] border border-[#CBE6F8] dark:border-[#243E5F] p-4 space-y-2 text-xs shadow-xs">
          <div className="flex items-center justify-between font-semibold text-[#1A73C7] dark:text-[#7ED0FF]">
            <span>{uploadProgress.stageLabel}</span>
            <span className="font-mono">{uploadProgress.percent}%</span>
          </div>
          <div className="h-2 w-full rounded-full bg-[#E6F4FE] dark:bg-[#1E314A] overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-[#5EC8FF] to-[#32A0F2] transition-all duration-300"
              style={{ width: `${uploadProgress.percent}%` }}
            />
          </div>
        </div>
      )}

      {/* Pipeline Result + Signed Playback Card */}
      {pipelineResult && (
        <div className="rounded-3xl bg-white/95 dark:bg-[#142238] border border-emerald-200 dark:border-emerald-800 p-5 space-y-3 text-xs shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 size={16} />
              <span>
                Saved {pipelineResult.contributionCode}
                {pipelineResult.isDuplicate ? ' (Duplicate checksum flagged)' : ''}
              </span>
            </div>
            {pipelineResult.variants.length > 0 && (
              <button
                type="button"
                onClick={() => handleFetchSignedPreview(pipelineResult.contributionId)}
                className="px-3.5 py-1.5 rounded-full bg-[#32A0F2] text-white font-semibold flex items-center gap-1.5"
              >
                <Play size={12} /> Stream via Signed URL
              </button>
            )}
          </div>

          {pipelineResult.variants.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {pipelineResult.variants.map((v: any) => (
                <div
                  key={v.variantType}
                  className="rounded-2xl bg-[#F4FAFF] dark:bg-[#0E1A2D] border border-[#D9ECF8] dark:border-[#213652] p-3"
                >
                  <div className="font-mono font-bold text-[#142333] dark:text-white">{v.variantType}</div>
                  <div className="text-[11px] text-[#5E7B96] dark:text-[#8FB0CE]">
                    {v.codec.toUpperCase()} · {v.sampleRateHz}Hz · {(v.fileSizeBytes / 1024).toFixed(1)} KB
                  </div>
                </div>
              ))}
            </div>
          )}

          {pipelineResult.job?.stageStatusJson && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {Object.entries(pipelineResult.job.stageStatusJson).map(([stage, info]: [string, any]) => (
                <span
                  key={stage}
                  className={`px-2.5 py-1 rounded-full text-[10px] font-semibold flex items-center gap-1 ${
                    info.status === 'completed'
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                      : 'bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300'
                  }`}
                >
                  <Cpu size={10} /> {stage.replace(/_/g, ' ')}: {info.status}
                </span>
              ))}
            </div>
          )}

          {pipelineResult.signedAudioUrl && (
            <div className="pt-1">
              <audio src={pipelineResult.signedAudioUrl} controls className="w-full h-9" />
            </div>
          )}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="rounded-3xl border border-[#D9ECF8] dark:border-[#213652] bg-white/95 dark:bg-[#142238] p-6 space-y-5 shadow-xs"
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <label className="space-y-1">
            <span className="font-semibold text-[#142333] dark:text-[#CFEAFF]">Contribution type</span>
            <select
              value={contributionType}
              onChange={e => setContributionType(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] text-[#142333] dark:text-white"
            >
              <option value="word">Individual word</option>
              <option value="phrase">Phrase</option>
              <option value="sentence">Sentence</option>
              <option value="conversation">Conversation</option>
              <option value="reading_passage">Reading passage</option>
              <option value="pronunciation">Pronunciation example</option>
            </select>
          </label>

          <label className="space-y-1">
            <span className="font-semibold text-[#142333] dark:text-[#CFEAFF]">Script</span>
            <select
              value={script}
              onChange={e => setScript(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] text-[#142333] dark:text-white"
            >
              <option value="romanized">Romanized Manipuri</option>
              <option value="meitei_mayek">Meitei Mayek</option>
              <option value="english">English</option>
            </select>
          </label>

          <label className="space-y-1">
            <span className="font-semibold text-[#142333] dark:text-[#CFEAFF]">Speaker ID (pseudonymous)</span>
            <input
              type="text"
              required
              value={speakerCode}
              onChange={e => setSpeakerCode(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-white dark:bg-[#0D192B] font-mono text-[#142333] dark:text-white"
            />
          </label>
        </div>

        <label className="block space-y-1 text-xs">
          <span className="font-semibold text-[#142333] dark:text-[#CFEAFF]">Exact transcript text</span>
          <textarea
            required
            rows={3}
            value={transcriptText}
            onChange={e => setTranscriptText(e.target.value)}
            placeholder="Enter the exact spoken Manipuri text..."
            className={`w-full p-3 rounded-2xl border border-[#D9ECF8] dark:border-[#213652] bg-white dark:bg-[#0D192B] text-sm text-[#142333] dark:text-white ${
              script === 'meitei_mayek' ? 'font-meetei text-lg' : ''
            }`}
          />
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <label className="space-y-1">
            <span className="font-semibold text-[#142333] dark:text-[#CFEAFF]">Dialect / variety</span>
            <input
              type="text"
              value={dialect}
              onChange={e => setDialect(e.target.value)}
              placeholder="Optional"
              className="w-full px-3 py-2 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-white dark:bg-[#0D192B] text-[#142333] dark:text-white"
            />
          </label>
          <label className="space-y-1">
            <span className="font-semibold text-[#142333] dark:text-[#CFEAFF]">Environment</span>
            <select
              value={environment}
              onChange={e => setEnvironment(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] text-[#142333] dark:text-white"
            >
              <option value="studio">Studio</option>
              <option value="quiet_indoor">Quiet indoor</option>
              <option value="mobile">Mobile</option>
              <option value="outdoor">Outdoor</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="font-semibold text-[#142333] dark:text-[#CFEAFF]">Age range (optional)</span>
            <select
              value={ageRange}
              onChange={e => setAgeRange(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] text-[#142333] dark:text-white"
            >
              <option value="">Prefer not to say</option>
              <option value="18-24">18–24</option>
              <option value="25-34">25–34</option>
              <option value="35-44">35–44</option>
              <option value="45-54">45–54</option>
              <option value="55+">55+</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="font-semibold text-[#142333] dark:text-[#CFEAFF]">Recording date</span>
            <input
              type="date"
              value={recordingDate}
              onChange={e => setRecordingDate(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-white dark:bg-[#0D192B] text-[#142333] dark:text-white"
            />
          </label>
        </div>

        {/* Audio File Picker + Live Microphone Recorder */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end text-xs">
          <label className="space-y-1">
            <span className="font-semibold text-[#142333] dark:text-[#CFEAFF]">Duration (seconds)</span>
            <input
              type="number"
              step={0.1}
              min={0.4}
              max={600}
              value={durationSeconds}
              onChange={e => setDurationSeconds(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-xl border border-[#D9ECF8] dark:border-[#213652] bg-white dark:bg-[#0D192B] font-mono tabular-nums text-[#142333] dark:text-white"
            />
          </label>

          <button
            type="button"
            onClick={toggleRecording}
            className={`px-3.5 py-2.5 rounded-full font-semibold flex items-center justify-center gap-2 transition-colors ${
              isRecording
                ? 'bg-rose-500 text-white'
                : 'bg-[#EAF6FF] dark:bg-[#1B3554] text-[#1A73C7] dark:text-[#7ED0FF] border border-[#CBE6F8] dark:border-[#243E5F]'
            }`}
          >
            {isRecording ? <Square size={13} fill="white" /> : <Mic size={14} />}
            <span>{isRecording ? `Stop (${recSec.toFixed(1)}s)` : 'Record microphone'}</span>
          </button>

          <label className="px-3.5 py-2.5 rounded-full border border-dashed border-[#6CC2FA] dark:border-[#2B537E] bg-[#F2FAFF] dark:bg-[#122238] cursor-pointer flex items-center justify-center gap-2 font-semibold text-[#1A73C7] dark:text-[#7ED0FF]">
            <Upload size={14} />
            <span className="truncate">
              {fileInfo ? `${fileInfo.name} (${(fileInfo.size / 1024).toFixed(0)} KB)` : 'Upload WAV/MP3/FLAC/M4A'}
            </span>
            <input type="file" accept="audio/*,.wav,.mp3,.m4a,.flac,.ogg,.webm" onChange={handleFilePick} className="hidden" />
          </label>
        </div>

        {/* 4 SEPARATE CONSENT SELECTIONS */}
        <div className="pt-4 border-t border-[#E6F2FA] dark:border-[#213652] space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold text-[#142333] dark:text-white">
            <ShieldCheck size={15} className="text-[#32A0F2]" />
            <span>Granular Speaker Consent Declarations</span>
          </div>
          <p className="text-[11px] text-[#5E7B96] dark:text-[#8FB0CE]">
            Each purpose below is independent. Recordings are stored privately and never exposed without explicit consent.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="flex items-start gap-2.5 p-3 rounded-2xl border border-[#D9ECF8] dark:border-[#213652] cursor-pointer">
              <input
                type="checkbox"
                checked={publicDictionaryDisplay}
                onChange={e => setPublicDictionaryDisplay(e.target.checked)}
                className="mt-0.5 accent-[#32A0F2]"
              />
              <span>
                <strong className="block text-[#142333] dark:text-white">1. Public dictionary display</strong>
                <span className="text-[#5E7B96] text-[11px]">Allow approved transcript text in the dictionary.</span>
              </span>
            </label>

            <label className="flex items-start gap-2.5 p-3 rounded-2xl border border-[#D9ECF8] dark:border-[#213652] cursor-pointer">
              <input
                type="checkbox"
                checked={publicAudioPlayback}
                onChange={e => setPublicAudioPlayback(e.target.checked)}
                className="mt-0.5 accent-[#32A0F2]"
              />
              <span>
                <strong className="block text-[#142333] dark:text-white">2. Public audio playback</strong>
                <span className="text-[#5E7B96] text-[11px]">Allow learners to stream via short-lived signed URLs.</span>
              </span>
            </label>

            <label className="flex items-start gap-2.5 p-3 rounded-2xl border border-[#D9ECF8] dark:border-[#213652] cursor-pointer">
              <input
                type="checkbox"
                checked={aiModelTraining}
                onChange={e => setAiModelTraining(e.target.checked)}
                className="mt-0.5 accent-[#32A0F2]"
              />
              <span>
                <strong className="block text-[#142333] dark:text-white">3. AI model training</strong>
                <span className="text-[#5E7B96] text-[11px]">Permit 16kHz mono FLAC training dataset inclusion.</span>
              </span>
            </label>

            <label className="flex items-start gap-2.5 p-3 rounded-2xl border border-[#D9ECF8] dark:border-[#213652] cursor-pointer">
              <input
                type="checkbox"
                checked={datasetExportRedistribution}
                onChange={e => setDatasetExportRedistribution(e.target.checked)}
                className="mt-0.5 accent-[#32A0F2]"
              />
              <span>
                <strong className="block text-[#142333] dark:text-white">4. Dataset export & redistribution</strong>
                <span className="text-[#5E7B96] text-[11px]">Allow licensed JSONL & audio archive export.</span>
              </span>
            </label>
          </div>

          <label className="flex items-start gap-2.5 p-3 rounded-2xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900 cursor-pointer text-xs">
            <input
              type="checkbox"
              checked={voiceCloningExplicit}
              onChange={e => setVoiceCloningExplicit(e.target.checked)}
              className="mt-0.5 accent-amber-600"
            />
            <span>
              <strong className="block text-amber-900 dark:text-amber-200 flex items-center gap-1">
                <AlertCircle size={13} /> Separate explicit voice cloning consent (optional)
              </strong>
              <span className="text-amber-800/80 dark:text-amber-300/80 text-[11px]">
                Community recordings are never used as a cloned voice unless explicitly opted in and approved.
              </span>
            </span>
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <div className="flex items-center gap-2 text-xs">
            <span className="text-[#5E7B96]">License:</span>
            <select
              value={licenseCode}
              onChange={e => setLicenseCode(e.target.value)}
              className="px-2.5 py-1 rounded-full border border-[#D9ECF8] dark:border-[#213652] bg-[#F7FBFF] dark:bg-[#0D192B] text-xs font-medium"
            >
              <option value="CC-BY-4.0">CC-BY-4.0</option>
              <option value="CC0-1.0">CC0-1.0 (Public Domain)</option>
              <option value="CC-BY-SA-4.0">CC-BY-SA-4.0</option>
            </select>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="px-6 py-2.5 rounded-full bg-gradient-to-r from-[#5EC8FF] to-[#32A0F2] hover:opacity-95 text-white text-xs font-semibold shadow-xs transition-all"
          >
            {submitting ? 'Uploading & Compressing...' : audioFile ? 'Chunked Upload & Compress' : 'Submit metadata entry'}
          </button>
        </div>
      </form>
    </div>
  );
};
