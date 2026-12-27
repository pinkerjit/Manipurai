import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Database,
  FileText,
  Mic,
  Play,
  PlusCircle,
  Square,
  Trash2,
  Upload,
  Volume2,
  AlertCircle,
} from 'lucide-react';
import { romanToMeiteiMayek, meiteiMayekToRoman } from '../utils/linguistics';
import {
  formatBytes,
  parseBulkUploadInput,
  validateAudioUpload,
  validateSentenceUpload,
  validateWordUpload,
} from '../utils/adminUploadUtils';
import { audioSynthesizer } from '../utils/audioSynthesizer';
import { useAdminAudioPlayer } from '../utils/adminAudioPlayer';

interface AdminUploadHubProps {
  defaultSpeakerName: string;
  onUploaded?: () => void;
}

interface ContentSummary {
  counts: { words: number; sentences: number; audioRecordings: number };
  words: any[];
  sentences: any[];
  audioRecordings: any[];
}

export const AdminUploadHub: React.FC<AdminUploadHubProps> = ({
  defaultSpeakerName,
  onUploaded,
}) => {
  const [subTab, setSubTab] = useState<'word' | 'sentence' | 'audio' | 'bulk'>('word');
  const [statusMsg, setStatusMsg] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [summary, setSummary] = useState<ContentSummary | null>(null);
  const { playingId, togglePlay } = useAdminAudioPlayer();

  // Word Upload State
  const [wordForm, setWordForm] = useState({
    wordEnglish: '',
    wordRomanized: '',
    wordMeitei: '',
    meaning: '',
    partOfSpeech: 'noun',
    category: 'General',
    dialect: 'Imphal Central Standard',
    exampleEnglish: '',
    audioDataUrl: '',
    audioFileName: '',
  });
  const [autoMayekWord, setAutoMayekWord] = useState(true);

  // Sentence Upload State
  const [sentenceForm, setSentenceForm] = useState({
    english: '',
    romanized: '',
    meiteiMayek: '',
    category: 'General',
    dialect: 'Imphal Central Standard',
    audioDataUrl: '',
    audioFileName: '',
  });
  const [autoMayekSentence, setAutoMayekSentence] = useState(true);

  // Audio Recording Upload State
  const [audioForm, setAudioForm] = useState({
    title: '',
    transcript: '',
    meiteiMayek: '',
    dialect: 'Imphal Central Standard',
    speakerName: defaultSpeakerName || 'Admin',
    audioDataUrl: '',
    audioUrl: '',
    durationSeconds: 3.0,
    mimeType: 'audio/wav',
    fileName: '',
    fileSize: 0,
  });

  // Live microphone recording for Audio tab
  const [isRecording, setIsRecording] = useState(false);
  const [recSec, setRecSec] = useState(0);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const recTimerRef = useRef<number | null>(null);
  const recChunksRef = useRef<Blob[]>([]);

  // Bulk Upload State
  const [bulkType, setBulkType] = useState<'word' | 'sentence'>('word');
  const [bulkText, setBulkText] = useState('');
  const [bulkFileName, setBulkFileName] = useState('');
  const bulkPreview = useMemo(
    () => (bulkText.trim() ? parseBulkUploadInput(bulkText, bulkType) : null),
    [bulkText, bulkType]
  );

  const loadContentSummary = async () => {
    try {
      const res = await fetch('/api/admin/content/summary');
      if (res.ok) {
        const data = await res.json();
        setSummary(data);
      }
    } catch {
      // ignore transient network errors
    }
  };

  useEffect(() => {
    loadContentSummary();
    return () => {
      if (recTimerRef.current) window.clearInterval(recTimerRef.current);
    };
  }, []);

  const readFileAsDataUrl = (file: File): Promise<{ dataUrl: string; duration: number }> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || '');
        const objUrl = URL.createObjectURL(file);
        const probe = new Audio(objUrl);
        probe.onloadedmetadata = () => {
          const dur = Number.isFinite(probe.duration) && probe.duration > 0 ? Number(probe.duration.toFixed(1)) : 3.0;
          URL.revokeObjectURL(objUrl);
          resolve({ dataUrl, duration: dur });
        };
        probe.onerror = () => {
          URL.revokeObjectURL(objUrl);
          resolve({ dataUrl, duration: 3.0 });
        };
      };
      reader.onerror = () => reject(new Error('Could not read audio file.'));
      reader.readAsDataURL(file);
    });

  const handleWordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateWordUpload(wordForm);
    if (!check.valid) {
      setStatusMsg({ text: check.error || 'Please fill required word fields.', type: 'error' });
      return;
    }

    setSubmitting(true);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/admin/upload/word', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...wordForm,
          definition: wordForm.meaning,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setStatusMsg({ text: data.error || 'Failed to upload word.', type: 'error' });
        return;
      }
      setStatusMsg({ text: `Word "${data.entry.wordEnglish}" (${data.entry.wordRomanized}) published!`, type: 'success' });
      setWordForm({
        wordEnglish: '',
        wordRomanized: '',
        wordMeitei: '',
        meaning: '',
        partOfSpeech: 'noun',
        category: 'General',
        dialect: 'Imphal Central Standard',
        exampleEnglish: '',
        audioDataUrl: '',
        audioFileName: '',
      });
      await loadContentSummary();
      onUploaded?.();
    } catch (err: any) {
      setStatusMsg({ text: err?.message || 'Error uploading word.', type: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSentenceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateSentenceUpload(sentenceForm);
    if (!check.valid) {
      setStatusMsg({ text: check.error || 'Please fill required sentence fields.', type: 'error' });
      return;
    }

    setSubmitting(true);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/admin/upload/sentence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sentenceForm),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setStatusMsg({ text: data.error || 'Failed to upload sentence.', type: 'error' });
        return;
      }
      setStatusMsg({ text: `Sentence "${data.entry.english}" published!`, type: 'success' });
      setSentenceForm({
        english: '',
        romanized: '',
        meiteiMayek: '',
        category: 'General',
        dialect: 'Imphal Central Standard',
        audioDataUrl: '',
        audioFileName: '',
      });
      await loadContentSummary();
      onUploaded?.();
    } catch (err: any) {
      setStatusMsg({ text: err?.message || 'Error uploading sentence.', type: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleMicRecord = async () => {
    if (isRecording) {
      if (recTimerRef.current) window.clearInterval(recTimerRef.current);
      mediaRecRef.current?.stop();
      setIsRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      mediaRecRef.current = rec;
      recChunksRef.current = [];
      rec.ondataavailable = ev => {
        if (ev.data.size > 0) recChunksRef.current.push(ev.data);
      };
      rec.onstop = async () => {
        const mime = rec.mimeType || 'audio/webm';
        const blob = new Blob(recChunksRef.current, { type: mime });
        const file = new File([blob], `admin_rec_${Date.now()}.webm`, { type: mime });
        const { dataUrl, duration } = await readFileAsDataUrl(file);
        setAudioForm(prev => ({
          ...prev,
          audioDataUrl: dataUrl,
          audioUrl: '',
          durationSeconds: Math.max(duration, recSec || 1.5),
          mimeType: mime,
          fileName: file.name,
          fileSize: file.size,
        }));
        stream.getTracks().forEach(t => t.stop());
      };
      rec.start();
      setRecSec(0);
      setIsRecording(true);
      recTimerRef.current = window.setInterval(() => {
        setRecSec(s => Number((s + 0.1).toFixed(1)));
      }, 100);
    } catch {
      // Headless/container fallback: synthesize clean WAV sample
      const wavDataUrl = audioSynthesizer.generateWaveBlobUri(2.4);
      setAudioForm(prev => ({
        ...prev,
        audioDataUrl: wavDataUrl,
        durationSeconds: 2.4,
        mimeType: 'audio/wav',
        fileName: 'mic_capture_sample.wav',
        fileSize: wavDataUrl.length,
      }));
      setStatusMsg({
        text: 'Microphone unavailable in browser; captured synthesized audio sample for preview/upload.',
        type: 'success',
      });
    }
  };

  const handleAudioSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const effectiveSource = audioForm.audioDataUrl || audioForm.audioUrl;
    const check = validateAudioUpload({ ...audioForm, audioDataUrl: effectiveSource });
    if (!check.valid) {
      setStatusMsg({ text: check.error || 'Please attach an audio recording and transcript.', type: 'error' });
      return;
    }

    setSubmitting(true);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/admin/upload/audio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(audioForm),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setStatusMsg({ text: data.error || 'Failed to upload audio recording.', type: 'error' });
        return;
      }
      setStatusMsg({ text: `Audio recording "${data.submission.title}" uploaded and published!`, type: 'success' });
      setAudioForm({
        title: '',
        transcript: '',
        meiteiMayek: '',
        dialect: 'Imphal Central Standard',
        speakerName: defaultSpeakerName || 'Admin',
        audioDataUrl: '',
        audioUrl: '',
        durationSeconds: 3.0,
        mimeType: 'audio/wav',
        fileName: '',
        fileSize: 0,
      });
      await loadContentSummary();
      onUploaded?.();
    } catch (err: any) {
      setStatusMsg({ text: err?.message || 'Error uploading audio recording.', type: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleBulkSubmit = async () => {
    const parsed = parseBulkUploadInput(bulkText, bulkType);
    if (!parsed.ok) {
      setStatusMsg({ text: parsed.error, type: 'error' });
      return;
    }

    setSubmitting(true);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/admin/upload/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: bulkType, items: parsed.items }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setStatusMsg({ text: data.error || 'Bulk upload failed.', type: 'error' });
        return;
      }
      const dbInfo =
        typeof data.dbPersistedCount === 'number'
          ? ` (${data.dbPersistedCount} saved to database`
          : '';
      const skipInfo =
        typeof data.skipped === 'number' && data.skipped > 0
          ? `${dbInfo ? ', ' : ' ('}${data.skipped} skipped)`
          : dbInfo
            ? ')'
            : '';
      setStatusMsg({
        text: data.message || `Successfully imported ${data.count} ${bulkType}(s)${dbInfo}${skipInfo}!`,
        type: 'success',
      });
      setBulkText('');
      setBulkFileName('');
      await loadContentSummary();
      onUploaded?.();
    } catch (err: any) {
      setStatusMsg({ text: err?.message || 'Bulk upload error.', type: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteContent = async (type: 'word' | 'sentence' | 'audio', id: string) => {
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/admin/content/${type}/${id}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatusMsg({ text: data.error || `Failed to delete ${type}.`, type: 'error' });
        return;
      }
      setStatusMsg({ text: `Deleted ${type} successfully.`, type: 'success' });
      await loadContentSummary();
      onUploaded?.();
    } catch (err: any) {
      setStatusMsg({ text: err?.message || `Error deleting ${type}.`, type: 'error' });
    }
  };

  return (
    <div className="space-y-6">
      <div className="glass-panel p-6 md:p-8 rounded-3xl border border-[#D4EAF8] dark:border-[#213652] space-y-6">
        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-extrabold text-[#142333] dark:text-[#F0F8FF] flex items-center gap-2">
              <Upload size={20} className="text-[#3BB273]" />
              Admin Content Upload Hub
            </h2>
            <p className="text-xs text-[#4D657C] dark:text-[#8FB0CE] mt-0.5">
              Directly upload and publish Words, Sentences, and Audio Recordings into the Manipuri corpus.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Admin upload types"
            className="flex flex-wrap items-center gap-1.5 bg-[#EBF6FE] dark:bg-[#0F1B2E] p-1.5 rounded-2xl border border-[#D4EAF8] dark:border-[#213652]"
          >
            {[
              { id: 'word', label: 'Upload Words', icon: BookOpen, count: summary?.counts.words },
              { id: 'sentence', label: 'Upload Sentences', icon: FileText, count: summary?.counts.sentences },
              { id: 'audio', label: 'Upload Audio Recordings', icon: Mic, count: summary?.counts.audioRecordings },
              { id: 'bulk', label: 'Bulk CSV / JSON', icon: Database },
            ].map(tab => {
              const Icon = tab.icon;
              const active = subTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setSubTab(tab.id as any);
                    setStatusMsg(null);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all ${
                    active
                      ? 'bg-white dark:bg-[#142238] text-[#142333] dark:text-[#F0F8FF] shadow-xs'
                      : 'text-[#4D657C] dark:text-[#8FB0CE] hover:bg-[#DCF0FD]/60'
                  }`}
                >
                  <Icon size={14} />
                  <span>{tab.label}</span>
                  {typeof tab.count === 'number' && (
                    <span className="px-1.5 py-0.5 rounded-full bg-[#DDF2FF] dark:bg-[#1B314E] text-[10px] font-mono">
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {statusMsg && (
          <div
            role="status"
            className={`p-3.5 rounded-2xl text-xs font-bold flex items-center gap-2 border ${
              statusMsg.type === 'success'
                ? 'bg-[#3BB273]/15 border-[#3BB273]/40 text-[#227e4c] dark:text-[#6fd99f]'
                : 'bg-[#E25D5D]/15 border-[#E25D5D]/40 text-[#b83737] dark:text-[#f28b8b]'
            }`}
          >
            {statusMsg.type === 'success' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
            <span>{statusMsg.text}</span>
          </div>
        )}

        {/* 1. UPLOAD WORDS */}
        {subTab === 'word' && (
          <form onSubmit={handleWordSubmit} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div>
                <label htmlFor="admin-word-english" className="font-semibold block mb-1">
                  English Word *
                </label>
                <input
                  id="admin-word-english"
                  type="text"
                  required
                  value={wordForm.wordEnglish}
                  onChange={e => setWordForm({ ...wordForm, wordEnglish: e.target.value })}
                  placeholder="e.g. River"
                  className="w-full p-2.5 rounded-xl border border-[#D4EAF8] dark:border-[#213652] bg-white dark:bg-[#0F1B2E]"
                />
              </div>
              <div>
                <label htmlFor="admin-word-romanized" className="font-semibold block mb-1">
                  Romanized Manipuri *
                </label>
                <input
                  id="admin-word-romanized"
                  type="text"
                  required
                  value={wordForm.wordRomanized}
                  onChange={e => {
                    const rom = e.target.value;
                    setWordForm(prev => ({
                      ...prev,
                      wordRomanized: rom,
                      wordMeitei: autoMayekWord ? romanToMeiteiMayek(rom) : prev.wordMeitei,
                    }));
                  }}
                  placeholder="e.g. Turel"
                  className="w-full p-2.5 rounded-xl border border-[#D4EAF8] dark:border-[#213652] bg-white dark:bg-[#0F1B2E]"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="admin-word-mayek" className="font-semibold">
                    Meitei Mayek Script
                  </label>
                  <label className="inline-flex items-center gap-1 text-[10px] text-[#4D657C] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoMayekWord}
                      onChange={e => setAutoMayekWord(e.target.checked)}
                    />
                    Auto-fill
                  </label>
                </div>
                <input
                  id="admin-word-mayek"
                  type="text"
                  value={wordForm.wordMeitei}
                  onChange={e => {
                    setAutoMayekWord(false);
                    const mayek = e.target.value;
                    setWordForm(prev => ({
                      ...prev,
                      wordMeitei: mayek,
                      wordRomanized: prev.wordRomanized || meiteiMayekToRoman(mayek),
                    }));
                  }}
                  placeholder="e.g. ꯇꯨꯔꯦꯜ"
                  className="w-full p-2.5 rounded-xl border border-[#D4EAF8] dark:border-[#213652] bg-white dark:bg-[#0F1B2E] font-meetei text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div>
                <label htmlFor="admin-word-pos" className="font-semibold block mb-1">
                  Part of Speech
                </label>
                <select
                  id="admin-word-pos"
                  value={wordForm.partOfSpeech}
                  onChange={e => setWordForm({ ...wordForm, partOfSpeech: e.target.value })}
                  className="w-full p-2.5 rounded-xl border border-[#D4EAF8] dark:border-[#213652] bg-white dark:bg-[#0F1B2E]"
                >
                  <option value="noun">Noun</option>
                  <option value="verb">Verb</option>
                  <option value="adjective">Adjective</option>
                  <option value="adverb">Adverb</option>
                  <option value="pronoun">Pronoun</option>
                  <option value="preposition">Preposition</option>
                  <option value="conjunction">Conjunction</option>
                  <option value="interjection">Interjection</option>
                  <option value="idiom">Idiom</option>
                  <option value="particle">Particle</option>
                </select>
              </div>
              <div>
                <label htmlFor="admin-word-category" className="font-semibold block mb-1">
                  Category
                </label>
                <input
                  id="admin-word-category"
                  type="text"
                  value={wordForm.category}
                  onChange={e => setWordForm({ ...wordForm, category: e.target.value })}
                  placeholder="e.g. Nature, Daily Life, Culture"
                  className="w-full p-2.5 rounded-xl border border-[#D4EAF8] dark:border-[#213652] bg-white dark:bg-[#0F1B2E]"
                />
              </div>
              <div>
                <label htmlFor="admin-word-dialect" className="font-semibold block mb-1">
                  Dialect
                </label>
                <select
                  id="admin-word-dialect"
                  value={wordForm.dialect}
                  onChange={e => setWordForm({ ...wordForm, dialect: e.target.value })}
                  className="w-full p-2.5 rounded-xl border border-[#D4EAF8] dark:border-[#213652] bg-white dark:bg-[#0F1B2E]"
                >
                  <option value="Imphal Central Standard">Imphal Central Standard</option>
                  <option value="Bishnupur & Loktak">Bishnupur & Loktak</option>
                  <option value="Thoubal & Kakching">Thoubal & Kakching</option>
                  <option value="Barak Valley (Assam)">Barak Valley (Assam)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div>
                <label htmlFor="admin-word-meaning" className="font-semibold block mb-1">
                  Meaning / Definition
                </label>
                <textarea
                  id="admin-word-meaning"
                  rows={2}
                  value={wordForm.meaning}
                  onChange={e => setWordForm({ ...wordForm, meaning: e.target.value })}
                  placeholder="Clear definition of the word..."
                  className="w-full p-2.5 rounded-xl border border-[#D4EAF8] dark:border-[#213652] bg-white dark:bg-[#0F1B2E]"
                />
              </div>
              <div>
                <label htmlFor="admin-word-example" className="font-semibold block mb-1">
                  Example Usage (Optional)
                </label>
                <textarea
                  id="admin-word-example"
                  rows={2}
                  value={wordForm.exampleEnglish}
                  onChange={e => setWordForm({ ...wordForm, exampleEnglish: e.target.value })}
                  placeholder="Example sentence using this word..."
                  className="w-full p-2.5 rounded-xl border border-[#D4EAF8] dark:border-[#213652] bg-white dark:bg-[#0F1B2E]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
              <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-dashed border-[#49B5FF] bg-[#F2FAFF] dark:bg-[#0F1B2E] cursor-pointer">
                <Volume2 size={14} className="text-[#4F8EF7]" />
                <span>
                  {wordForm.audioFileName
                    ? `Attached: ${wordForm.audioFileName}`
                    : 'Attach Pronunciation Audio (Optional)'}
                </span>
                <input
                  type="file"
                  accept="audio/*"
                  className="hidden"
                  onChange={async e => {
                    const file = e.target.files?.[0];
                    if (file) {
                      const { dataUrl } = await readFileAsDataUrl(file);
                      setWordForm(prev => ({
                        ...prev,
                        audioDataUrl: dataUrl,
                        audioFileName: file.name,
                      }));
                    }
                  }}
                />
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="px-6 py-2.5 rounded-xl bg-[#3BB273] text-white font-bold text-xs hover:bg-[#349e66] disabled:opacity-60 transition-transform active:scale-95 shadow-xs flex items-center gap-2"
              >
                <PlusCircle size={16} />
                <span>{submitting ? 'Publishing...' : 'Upload & Publish Word'}</span>
              </button>
            </div>
          </form>
        )}

        {/* 2. UPLOAD SENTENCES */}
        {subTab === 'sentence' && (
          <form onSubmit={handleSentenceSubmit} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div>
                <label htmlFor="admin-sent-english" className="font-semibold block mb-1">
                  English Sentence *
                </label>
                <input
                  id="admin-sent-english"
                  type="text"
                  required
                  value={sentenceForm.english}
                  onChange={e => setSentenceForm({ ...sentenceForm, english: e.target.value })}
                  placeholder="e.g. I am going home"
                  className="w-full p-2.5 rounded-xl border border-[#D4EAF8] dark:border-[#213652] bg-white dark:bg-[#0F1B2E]"
                />
              </div>
              <div>
                <label htmlFor="admin-sent-romanized" className="font-semibold block mb-1">
                  Romanized Manipuri *
                </label>
                <input
                  id="admin-sent-romanized"
                  type="text"
                  required
                  value={sentenceForm.romanized}
                  onChange={e => {
                    const rom = e.target.value;
                    setSentenceForm(prev => ({
                      ...prev,
                      romanized: rom,
                      meiteiMayek: autoMayekSentence ? romanToMeiteiMayek(rom) : prev.meiteiMayek,
                    }));
                  }}
                  placeholder="e.g. Ei yumda chatli"
                  className="w-full p-2.5 rounded-xl border border-[#D4EAF8] dark:border-[#213652] bg-white dark:bg-[#0F1B2E]"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="admin-sent-mayek" className="font-semibold">
                    Meitei Mayek Script
                  </label>
                  <label className="inline-flex items-center gap-1 text-[10px] text-[#4D657C] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoMayekSentence}
                      onChange={e => setAutoMayekSentence(e.target.checked)}
                    />
                    Auto-fill
                  </label>
                </div>
                <input
                  id="admin-sent-mayek"
                  type="text"
                  value={sentenceForm.meiteiMayek}
                  onChange={e => {
                    setAutoMayekSentence(false);
                    setSentenceForm({ ...sentenceForm, meiteiMayek: e.target.value });
                  }}
                  placeholder="e.g. ꯑꯩ ꯌꯨꯝꯗ ꯆꯠꯂꯤ"
                  className="w-full p-2.5 rounded-xl border border-[#D4EAF8] dark:border-[#213652] bg-white dark:bg-[#0F1B2E] font-meetei text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div>
                <label htmlFor="admin-sent-category" className="font-semibold block mb-1">
                  Category
                </label>
                <input
                  id="admin-sent-category"
                  type="text"
                  value={sentenceForm.category}
                  onChange={e => setSentenceForm({ ...sentenceForm, category: e.target.value })}
                  placeholder="e.g. Conversation, Greetings, Folklore"
                  className="w-full p-2.5 rounded-xl border border-[#D4EAF8] dark:border-[#213652] bg-white dark:bg-[#0F1B2E]"
                />
              </div>
              <div>
                <label htmlFor="admin-sent-dialect" className="font-semibold block mb-1">
                  Dialect
                </label>
                <select
                  id="admin-sent-dialect"
                  value={sentenceForm.dialect}
                  onChange={e => setSentenceForm({ ...sentenceForm, dialect: e.target.value })}
                  className="w-full p-2.5 rounded-xl border border-[#D4EAF8] dark:border-[#213652] bg-white dark:bg-[#0F1B2E]"
                >
                  <option value="Imphal Central Standard">Imphal Central Standard</option>
                  <option value="Bishnupur & Loktak">Bishnupur & Loktak</option>
                  <option value="Thoubal & Kakching">Thoubal & Kakching</option>
                  <option value="Barak Valley (Assam)">Barak Valley (Assam)</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
              <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-dashed border-[#49B5FF] bg-[#F2FAFF] dark:bg-[#0F1B2E] cursor-pointer">
                <Volume2 size={14} className="text-[#4F8EF7]" />
                <span>
                  {sentenceForm.audioFileName
                    ? `Attached: ${sentenceForm.audioFileName}`
                    : 'Attach Sentence Audio (Optional)'}
                </span>
                <input
                  type="file"
                  accept="audio/*"
                  className="hidden"
                  onChange={async e => {
                    const file = e.target.files?.[0];
                    if (file) {
                      const { dataUrl } = await readFileAsDataUrl(file);
                      setSentenceForm(prev => ({
                        ...prev,
                        audioDataUrl: dataUrl,
                        audioFileName: file.name,
                      }));
                    }
                  }}
                />
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="px-6 py-2.5 rounded-xl bg-[#3BB273] text-white font-bold text-xs hover:bg-[#349e66] disabled:opacity-60 transition-transform active:scale-95 shadow-xs flex items-center gap-2"
              >
                <PlusCircle size={16} />
                <span>{submitting ? 'Publishing...' : 'Upload & Publish Sentence'}</span>
              </button>
            </div>
          </form>
        )}

        {/* 3. UPLOAD AUDIO RECORDINGS */}
        {subTab === 'audio' && (
          <form onSubmit={handleAudioSubmit} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div>
                <label htmlFor="admin-audio-title" className="font-semibold block mb-1">
                  Recording Title
                </label>
                <input
                  id="admin-audio-title"
                  type="text"
                  value={audioForm.title}
                  onChange={e => setAudioForm({ ...audioForm, title: e.target.value })}
                  placeholder="e.g. Native greeting pronunciation"
                  className="w-full p-2.5 rounded-xl border border-[#D4EAF8] dark:border-[#213652] bg-white dark:bg-[#0F1B2E]"
                />
              </div>
              <div>
                <label htmlFor="admin-audio-speaker" className="font-semibold block mb-1">
                  Speaker Name
                </label>
                <input
                  id="admin-audio-speaker"
                  type="text"
                  required
                  value={audioForm.speakerName}
                  onChange={e => setAudioForm({ ...audioForm, speakerName: e.target.value })}
                  className="w-full p-2.5 rounded-xl border border-[#D4EAF8] dark:border-[#213652] bg-white dark:bg-[#0F1B2E]"
                />
              </div>
              <div>
                <label htmlFor="admin-audio-dialect" className="font-semibold block mb-1">
                  Dialect
                </label>
                <select
                  id="admin-audio-dialect"
                  value={audioForm.dialect}
                  onChange={e => setAudioForm({ ...audioForm, dialect: e.target.value })}
                  className="w-full p-2.5 rounded-xl border border-[#D4EAF8] dark:border-[#213652] bg-white dark:bg-[#0F1B2E]"
                >
                  <option value="Imphal Central Standard">Imphal Central Standard</option>
                  <option value="Bishnupur & Loktak">Bishnupur & Loktak</option>
                  <option value="Thoubal & Kakching">Thoubal & Kakching</option>
                  <option value="Barak Valley (Assam)">Barak Valley (Assam)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div>
                <label htmlFor="admin-audio-transcript" className="font-semibold block mb-1">
                  Spoken Transcript (Romanized Manipuri) *
                </label>
                <textarea
                  id="admin-audio-transcript"
                  rows={2}
                  required
                  value={audioForm.transcript}
                  onChange={e => {
                    const t = e.target.value;
                    setAudioForm(prev => ({
                      ...prev,
                      transcript: t,
                      meiteiMayek: romanToMeiteiMayek(t),
                    }));
                  }}
                  placeholder="Exact spoken words, e.g. Khurumjari"
                  className="w-full p-2.5 rounded-xl border border-[#D4EAF8] dark:border-[#213652] bg-white dark:bg-[#0F1B2E]"
                />
              </div>
              <div>
                <label htmlFor="admin-audio-mayek" className="font-semibold block mb-1">
                  Meitei Mayek Transcript
                </label>
                <textarea
                  id="admin-audio-mayek"
                  rows={2}
                  value={audioForm.meiteiMayek}
                  onChange={e => setAudioForm({ ...audioForm, meiteiMayek: e.target.value })}
                  placeholder="ꯈꯨꯔꯨꯝꯖꯔꯤ"
                  className="w-full p-2.5 rounded-xl border border-[#D4EAF8] dark:border-[#213652] bg-white dark:bg-[#0F1B2E] font-meetei text-sm"
                />
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-[#EBF6FE] dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652] space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-[#142333] dark:text-[#F0F8FF] flex items-center gap-2">
                  <Mic size={16} className="text-[#4F8EF7]" />
                  <span>Upload Audio File or Record Microphone</span>
                </span>
                <button
                  type="button"
                  onClick={handleToggleMicRecord}
                  className={`px-3.5 py-1.5 rounded-xl font-bold flex items-center gap-1.5 transition-colors ${
                    isRecording
                      ? 'bg-[#E25D5D] text-white'
                      : 'bg-white dark:bg-[#142238] border border-[#D4EAF8] dark:border-[#213652] text-[#142333] dark:text-[#F0F8FF]'
                  }`}
                >
                  {isRecording ? <Square size={12} fill="white" /> : <Mic size={13} />}
                  <span>{isRecording ? `Stop Recording (${recSec.toFixed(1)}s)` : 'Record Mic'}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-center">
                <label className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-dashed border-[#49B5FF] bg-white dark:bg-[#142238] cursor-pointer font-semibold text-[#1A73C7] dark:text-[#7ED0FF]">
                  <Upload size={15} />
                  <span className="truncate">
                    {audioForm.fileName
                      ? `${audioForm.fileName} (${formatBytes(audioForm.fileSize)})`
                      : 'Choose Audio File (WAV, MP3, FLAC, WebM)'}
                  </span>
                  <input
                    aria-label="Upload audio recording file"
                    type="file"
                    accept="audio/*,.wav,.mp3,.m4a,.flac,.ogg,.webm"
                    className="hidden"
                    onChange={async e => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const { dataUrl, duration } = await readFileAsDataUrl(file);
                      setAudioForm(prev => ({
                        ...prev,
                        title: prev.title || file.name.replace(/\.[^.]+$/, ''),
                        audioDataUrl: dataUrl,
                        audioUrl: '',
                        durationSeconds: duration,
                        mimeType: file.type || 'audio/wav',
                        fileName: file.name,
                        fileSize: file.size,
                      }));
                    }}
                  />
                </label>

                <div>
                  <label htmlFor="admin-audio-url" className="block text-[11px] font-semibold text-[#4D657C] mb-1">
                    Or External Audio URL
                  </label>
                  <input
                    id="admin-audio-url"
                    type="url"
                    value={audioForm.audioUrl}
                    onChange={e =>
                      setAudioForm({ ...audioForm, audioUrl: e.target.value, audioDataUrl: '', fileName: '' })
                    }
                    placeholder="https://example.com/sample.wav"
                    className="w-full p-2 rounded-xl border border-[#D4EAF8] dark:border-[#213652] bg-white dark:bg-[#142238]"
                  />
                </div>
              </div>

              {(audioForm.audioDataUrl || audioForm.audioUrl) && (
                <div className="pt-2 space-y-1">
                  <div className="text-[11px] font-semibold text-[#3BB273]">
                    Preview Ready ({audioForm.durationSeconds.toFixed(1)}s · {audioForm.mimeType})
                  </div>
                  <audio controls src={audioForm.audioDataUrl || audioForm.audioUrl} className="w-full h-9" />
                </div>
              )}
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={submitting}
                className="px-6 py-2.5 rounded-xl bg-[#3BB273] text-white font-bold text-xs hover:bg-[#349e66] disabled:opacity-60 transition-transform active:scale-95 shadow-xs flex items-center gap-2"
              >
                <PlusCircle size={16} />
                <span>{submitting ? 'Uploading...' : 'Upload Audio Recording'}</span>
              </button>
            </div>
          </form>
        )}

        {/* 4. BULK CSV / JSON IMPORT */}
        {subTab === 'bulk' && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <label htmlFor="admin-bulk-type" className="font-semibold">
                  Import Target:
                </label>
                <select
                  id="admin-bulk-type"
                  value={bulkType}
                  onChange={e => setBulkType(e.target.value as 'word' | 'sentence')}
                  className="p-2 rounded-xl border border-[#D4EAF8] dark:border-[#213652] bg-white dark:bg-[#0F1B2E]"
                >
                  <option value="word">Words (Dictionary Entries)</option>
                  <option value="sentence">Sentences (Corpus)</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="px-3 py-1.5 rounded-xl bg-[#EBF6FE] dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652] font-semibold cursor-pointer hover:bg-[#DCF0FD]">
                  Load .CSV / .JSON File
                  <input
                    type="file"
                    accept=".csv,.tsv,.json,.txt"
                    className="hidden"
                    onChange={e => {
                      const input = e.target;
                      const file = input.files?.[0];
                      if (!file) return;
                      const reader = new FileReader();
                      reader.onload = () => {
                        setBulkText(String(reader.result || ''));
                        setBulkFileName(file.name);
                        setStatusMsg(null);
                      };
                      reader.onerror = () => {
                        setStatusMsg({ text: `Could not read file "${file.name}".`, type: 'error' });
                      };
                      reader.readAsText(file, 'utf-8');
                      input.value = '';
                    }}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setBulkFileName('sample.csv');
                    setStatusMsg(null);
                    setBulkText(
                      bulkType === 'word'
                        ? 'wordEnglish,wordRomanized,meaning,partOfSpeech,category\nSky,Atiya,"The upper atmosphere or heavens",noun,Nature\nFlower,Lei,"A blossom of a plant",noun,Flora'
                        : 'english,romanized,category\nGood morning,Ayukki khurumjari,Greetings\nThank you very much,Yamna thagatchari,Politeness'
                    );
                  }}
                  className="px-3 py-1.5 rounded-xl border border-[#D4EAF8] dark:border-[#213652] font-semibold hover:bg-[#EBF6FE]"
                >
                  Insert Sample CSV
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBulkFileName('sample.json');
                    setStatusMsg(null);
                    setBulkText(
                      bulkType === 'word'
                        ? JSON.stringify(
                            [
                              {
                                wordEnglish: 'Sky',
                                wordRomanized: 'Atiya',
                                meaning: 'The upper atmosphere or heavens',
                                partOfSpeech: 'noun',
                                category: 'Nature',
                              },
                              {
                                wordEnglish: 'Flower',
                                wordRomanized: 'Lei',
                                meaning: 'A blossom of a plant',
                                partOfSpeech: 'noun',
                                category: 'Flora',
                              },
                            ],
                            null,
                            2
                          )
                        : JSON.stringify(
                            [
                              {
                                english: 'Good morning',
                                romanized: 'Ayukki khurumjari',
                                category: 'Greetings',
                              },
                              {
                                english: 'Thank you very much',
                                romanized: 'Yamna thagatchari',
                                category: 'Politeness',
                              },
                            ],
                            null,
                            2
                          )
                    );
                  }}
                  className="px-3 py-1.5 rounded-xl border border-[#D4EAF8] dark:border-[#213652] font-semibold hover:bg-[#EBF6FE]"
                >
                  Insert Sample JSON
                </button>
                {bulkText && (
                  <button
                    type="button"
                    onClick={() => {
                      setBulkText('');
                      setBulkFileName('');
                      setStatusMsg(null);
                    }}
                    className="px-3 py-1.5 rounded-xl border border-[#E25D5D]/40 text-[#E25D5D] font-semibold hover:bg-[#E25D5D]/10"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            {bulkFileName && (
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#EBF6FE] dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652] text-[11px] font-semibold text-[#142333] dark:text-[#F0F8FF]">
                <FileText size={13} className="text-[#4F8EF7]" />
                <span>Loaded: {bulkFileName}</span>
              </div>
            )}

            <div>
              <label htmlFor="admin-bulk-textarea" className="font-semibold block mb-1">
                Paste CSV rows or JSON array
              </label>
              <textarea
                id="admin-bulk-textarea"
                rows={6}
                value={bulkText}
                onChange={e => {
                  setBulkText(e.target.value);
                  if (!e.target.value.trim()) setBulkFileName('');
                }}
                placeholder={
                  bulkType === 'word'
                    ? 'wordEnglish,wordRomanized,meaning,partOfSpeech,category\nWater,Ishing,Clear liquid H2O,noun,Nature'
                    : 'english,romanized,category\nWelcome to Manipur,Manipurda taramna okchari,Greetings'
                }
                className="w-full p-3 rounded-xl border border-[#D4EAF8] dark:border-[#213652] bg-white dark:bg-[#0F1B2E] font-mono text-[11px]"
              />
            </div>

            {/* Live Parsed Row Preview */}
            {bulkPreview && (
              <div
                className={`p-3.5 rounded-2xl border space-y-2 ${
                  bulkPreview.ok
                    ? 'bg-[#F2FAFF] dark:bg-[#0F1B2E] border-[#D4EAF8] dark:border-[#213652]'
                    : 'bg-[#E25D5D]/10 border-[#E25D5D]/40 text-[#b83737] dark:text-[#f28b8b]'
                }`}
              >
                {!bulkPreview.ok ? (
                  <div className="flex items-center gap-2 font-bold">
                    <AlertCircle size={15} />
                    <span>{bulkPreview.error}</span>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-[#227e4c] dark:text-[#6fd99f] flex items-center gap-1.5">
                        <CheckCircle2 size={14} />
                        <span>
                          Ready to import {bulkPreview.items.length} {bulkType}
                          {bulkPreview.items.length === 1 ? '' : 's'}
                        </span>
                      </span>
                      {bulkPreview.items.length > 8 && (
                        <span className="text-[10px] text-[#768EA4]">Showing first 8 rows</span>
                      )}
                    </div>
                    <div className="overflow-x-auto rounded-xl border border-[#E1F1FC] dark:border-[#213652] bg-white dark:bg-[#142238]">
                      <table className="w-full text-left text-[11px]">
                        <thead className="bg-[#EBF6FE] dark:bg-[#0F1B2E] text-[#4D657C] dark:text-[#8FB0CE]">
                          {bulkType === 'word' ? (
                            <tr>
                              <th className="px-3 py-1.5 font-bold">English</th>
                              <th className="px-3 py-1.5 font-bold">Romanized</th>
                              <th className="px-3 py-1.5 font-bold">Meitei Mayek</th>
                              <th className="px-3 py-1.5 font-bold">POS</th>
                              <th className="px-3 py-1.5 font-bold">Category</th>
                            </tr>
                          ) : (
                            <tr>
                              <th className="px-3 py-1.5 font-bold">English</th>
                              <th className="px-3 py-1.5 font-bold">Romanized</th>
                              <th className="px-3 py-1.5 font-bold">Meitei Mayek</th>
                              <th className="px-3 py-1.5 font-bold">Category</th>
                            </tr>
                          )}
                        </thead>
                        <tbody className="divide-y divide-[#E6F3FC] dark:divide-[#213652]">
                          {bulkPreview.items.slice(0, 8).map((row, i) =>
                            bulkType === 'word' ? (
                              <tr key={i}>
                                <td className="px-3 py-1.5 font-semibold">{row.wordEnglish || '—'}</td>
                                <td className="px-3 py-1.5">{row.wordRomanized || '—'}</td>
                                <td className="px-3 py-1.5 font-meetei">{row.wordMeitei || '—'}</td>
                                <td className="px-3 py-1.5">{row.partOfSpeech || 'noun'}</td>
                                <td className="px-3 py-1.5">{row.category || 'General'}</td>
                              </tr>
                            ) : (
                              <tr key={i}>
                                <td className="px-3 py-1.5 font-semibold">{row.english || '—'}</td>
                                <td className="px-3 py-1.5">{row.romanized || '—'}</td>
                                <td className="px-3 py-1.5 font-meetei">{row.meiteiMayek || '—'}</td>
                                <td className="px-3 py-1.5">{row.category || 'General'}</td>
                              </tr>
                            )
                          )}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                disabled={submitting || !bulkPreview?.ok}
                onClick={handleBulkSubmit}
                className="px-6 py-2.5 rounded-xl bg-[#4F8EF7] text-white font-bold text-xs hover:bg-[#3d7be0] disabled:opacity-50 transition-transform active:scale-95 shadow-xs flex items-center gap-2"
              >
                <Upload size={16} />
                <span>
                  {submitting
                    ? 'Importing...'
                    : bulkPreview?.ok
                      ? `Execute Bulk Import (${bulkPreview.items.length})`
                      : 'Execute Bulk Import'}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Live Uploaded Content Preview List */}
      {summary && (
        <div className="glass-panel p-6 rounded-3xl border border-[#D4EAF8] dark:border-[#213652] space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#142333] dark:text-[#F0F8FF]">
              {subTab === 'sentence' || (subTab === 'bulk' && bulkType === 'sentence')
                ? `Published Sentences (${summary.counts.sentences})`
                : subTab === 'audio'
                  ? `Uploaded Audio Recordings (${summary.counts.audioRecordings})`
                  : `Published Dictionary Words (${summary.counts.words})`}
            </h3>
          </div>

          {subTab === 'audio' ? (
            <div className="space-y-2.5">
              {summary.audioRecordings.slice(0, 10).map(rec => (
                <div
                  key={rec.id}
                  className="p-3.5 rounded-2xl bg-white dark:bg-[#0F1B2E] border border-[#E1F1FC] dark:border-[#213652] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-bold text-[#142333] dark:text-[#F0F8FF] truncate">{rec.title}</div>
                    <div className="text-[#4D657C] dark:text-[#8FB0CE] truncate">
                      {rec.transcript} {rec.meiteiMayek ? `· ${rec.meiteiMayek}` : ''}
                    </div>
                    <div className="text-[10px] text-[#768EA4]">
                      Speaker: {rec.speakerName} · {rec.dialect} · {Number(rec.audioDuration || 0).toFixed(1)}s
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      aria-label={playingId === rec.id ? `Stop ${rec.title}` : `Play ${rec.title}`}
                      onClick={() => togglePlay(rec.id, rec.audioUrl, rec.transcript || rec.title)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1 transition-colors ${
                        playingId === rec.id
                          ? 'bg-[#3BB273] text-white'
                          : 'bg-[#DDF2FF] hover:bg-[#CBEAFF] text-[#142333]'
                      }`}
                    >
                      {playingId === rec.id ? <Square size={11} fill="currentColor" /> : <Play size={11} fill="currentColor" />}
                      <span>{playingId === rec.id ? 'Stop' : 'Play'}</span>
                    </button>
                    {rec.audioUrl && <audio controls src={rec.audioUrl} className="h-8 w-44" />}
                    <button
                      type="button"
                      aria-label={`Delete audio ${rec.title}`}
                      onClick={() => handleDeleteContent('audio', rec.id)}
                      className="p-2 rounded-xl text-[#E25D5D] hover:bg-[#E25D5D]/10"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : subTab === 'sentence' || (subTab === 'bulk' && bulkType === 'sentence') ? (
            <div className="space-y-2">
              {summary.sentences.slice(0, 10).map(sent => (
                <div
                  key={sent.id}
                  className="p-3.5 rounded-2xl bg-white dark:bg-[#0F1B2E] border border-[#E1F1FC] dark:border-[#213652] flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-[#142333] dark:text-[#F0F8FF]">{sent.english}</div>
                    <div className="text-[#4D657C] dark:text-[#8FB0CE]">
                      {sent.romanized} · <span className="font-meetei">{sent.meiteiMayek}</span>
                    </div>
                    <div className="text-[10px] text-[#768EA4]">
                      {sent.category} · {sent.dialect}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={`Delete sentence ${sent.english}`}
                    onClick={() => handleDeleteContent('sentence', sent.id)}
                    className="p-2 rounded-xl text-[#E25D5D] hover:bg-[#E25D5D]/10 shrink-0"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-2">
              {summary.words.slice(0, 10).map(w => (
                <div
                  key={w.id}
                  className="p-3.5 rounded-2xl bg-white dark:bg-[#0F1B2E] border border-[#E1F1FC] dark:border-[#213652] flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-[#142333] dark:text-[#F0F8FF]">
                      {w.wordEnglish} — {w.wordRomanized}{' '}
                      <span className="font-meetei text-sm ml-1">{w.wordMeitei}</span>
                    </div>
                    <div className="text-[#4D657C] dark:text-[#8FB0CE] truncate">{w.meaning}</div>
                    <div className="text-[10px] text-[#768EA4]">
                      {w.partOfSpeech} · {w.category} · {w.dialect}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={`Delete word ${w.wordEnglish}`}
                    onClick={() => handleDeleteContent('word', w.id)}
                    className="p-2 rounded-xl text-[#E25D5D] hover:bg-[#E25D5D]/10 shrink-0"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
