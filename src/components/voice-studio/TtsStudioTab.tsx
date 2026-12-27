/**
 * TTS Studio – Text-to-Speech Workspace
 * Strictly displays only expressive styles supported by the selected model adapter,
 * integrates dictionary pronunciation lookup, and provides speed/pitch/volume controls,
 * pause/resume playback, WAV preview download, and generation history.
 */

import React, { useState } from 'react';
import {
  Play,
  Pause,
  Download,
  BookOpen,
  Volume2,
  AlertCircle,
  RefreshCw,
  ArrowRightLeft,
  ShieldCheck,
} from 'lucide-react';
import { audioSynthesizer } from '../../utils/audioSynthesizer';
import { romanToMeiteiMayek, meiteiMayekToRoman, detectScript } from '../../utils/linguistics';
import type { TtsAdapterView } from './StudioTypes';

interface TtsHistoryItem {
  id: string;
  text: string;
  romanized: string;
  meiteiMayek: string;
  ipa: string;
  style: string;
  adapterName: string;
  createdAt: string;
}

interface TtsStudioTabProps {
  adapters: TtsAdapterView[];
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const ALL_STYLES_LABELS: Record<string, string> = {
  natural: 'Natural',
  happy: 'Happy',
  sad: 'Sad',
  excited: 'Excited',
  calm: 'Calm',
  serious: 'Serious',
  whispering: 'Whispering',
  laughing: 'Laughing',
  storytelling: 'Storytelling',
};

function generatePreviewWavBlob(romanized: string, speed: number, pitch: number): Blob {
  const sampleRate = 16000;
  const syllables = Math.max(2, Math.min(18, romanized.trim().split(/\s+/).length * 2));
  const durationSec = Math.min(6, Math.max(0.8, (syllables * 0.24) / speed));
  const numSamples = Math.floor(sampleRate * durationSec);
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  const baseFreq = 190 * pitch;
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const sylPhase = (t * speed * 4.1) % 1;
    const env = Math.sin(Math.min(Math.PI, sylPhase * Math.PI)) * 0.28;
    const f = baseFreq + Math.sin(t * 7) * 18;
    const sample =
      env *
      (Math.sin(2 * Math.PI * f * t) + 0.35 * Math.sin(2 * Math.PI * f * 2 * t));
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, sample)) * 32767, true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

export const TtsStudioTab: React.FC<TtsStudioTabProps> = ({ adapters, onToast }) => {
  const [selectedAdapterId, setSelectedAdapterId] = useState<string>(
    adapters[0]?.id || 'sayol_phonetic_preview'
  );
  const [inputText, setInputText] = useState('Khurumjari, eikhoi Manipurda leijei.');
  const [scriptMode, setScriptMode] = useState<'romanized' | 'meitei_mayek' | 'english'>('romanized');
  const [style, setStyle] = useState<string>('natural');
  const [speed, setSpeed] = useState<number>(1.0);
  const [pitch, setPitch] = useState<number>(1.0);
  const [volume, setVolume] = useState<number>(1.0);
  const [loading, setLoading] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [pronLookup, setPronLookup] = useState<any>(null);
  const [history, setHistory] = useState<TtsHistoryItem[]>([]);

  const activeAdapter =
    adapters.find(a => a.id === selectedAdapterId) || adapters[0] || {
      id: 'sayol_phonetic_preview',
      name: 'SAYOL Formant Preview',
      providerType: 'local_preview',
      status: 'ready' as const,
      supportedScripts: ['romanized', 'meitei_mayek'],
      supportedStyles: ['natural', 'calm', 'serious'],
      supportsVoiceCloning: false,
      setupHint: '',
    };

  const handleAdapterChange = (nextId: string) => {
    setSelectedAdapterId(nextId);
    const nextAdapter = adapters.find(a => a.id === nextId);
    if (nextAdapter && !nextAdapter.supportedStyles.includes(style)) {
      setStyle(nextAdapter.supportedStyles[0] || 'natural');
    }
  };

  const handleConvertScript = () => {
    const detected = detectScript(inputText);
    if (detected === 'meitei_mayek') {
      setInputText(meiteiMayekToRoman(inputText));
      setScriptMode('romanized');
    } else {
      setInputText(romanToMeiteiMayek(inputText));
      setScriptMode('meitei_mayek');
    }
  };

  const handleLookupPronunciation = async () => {
    if (!inputText.trim()) return;
    try {
      const res = await fetch(`/api/dictionary/pronunciation?q=${encodeURIComponent(inputText.trim())}`);
      const data = await res.json();
      setPronLookup(data);
      onToast('Loaded verified dictionary pronunciation reference.', 'info');
    } catch {
      onToast('Failed to query pronunciation record.', 'error');
    }
  };

  const handleGenerate = async () => {
    if (!inputText.trim()) {
      onToast('Enter Manipuri text before generating audio.', 'error');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/tts/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: inputText,
          script: scriptMode,
          adapterId: activeAdapter.id,
          style,
          speed,
          pitch,
          volume,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setResult(data);
        onToast(data.error || 'Selected TTS provider requires setup.', 'error');
        return;
      }
      setResult(data);
      setHistory(prev => [
        {
          id: data.requestId,
          text: data.inputText,
          romanized: data.romanizedManipuri,
          meiteiMayek: data.meiteiMayek,
          ipa: data.ipa,
          style: data.style,
          adapterName: data.adapterName,
          createdAt: new Date().toLocaleTimeString(),
        },
        ...prev.slice(0, 7),
      ]);
      onToast('Synthesis preview prepared using approved dictionary IPA.', 'success');
    } catch {
      onToast('TTS request failed.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handlePlayPreview = () => {
    const roman = result?.romanizedManipuri || inputText;
    if (isPlaying && !isPaused) {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.pause();
      }
      setIsPaused(true);
      return;
    }
    if (isPlaying && isPaused) {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.resume();
      }
      setIsPaused(false);
      return;
    }
    setIsPlaying(true);
    setIsPaused(false);
    audioSynthesizer.playPhoneticSyllables(roman);
    setTimeout(() => {
      setIsPlaying(false);
      setIsPaused(false);
    }, 1800);
  };

  const handleDownloadWav = () => {
    if (result?.mode === 'external_tts_audio' && typeof result?.audioUrl === 'string' && result.audioUrl.startsWith('data:')) {
      const a = document.createElement('a');
      a.href = result.audioUrl;
      a.download = `sayol-tts-external-${Date.now()}.wav`;
      a.click();
      onToast('Downloaded synthesized external TTS audio.', 'success');
      return;
    }
    const roman = result?.romanizedManipuri || inputText;
    const blob = generatePreviewWavBlob(roman, speed, pitch);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sayol-tts-preview-${Date.now()}.wav`;
    a.click();
    URL.revokeObjectURL(url);
    onToast('Downloaded preview WAV file.', 'success');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            Text-to-Speech Studio
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Generate Manipuri speech previews anchored in verified dictionary IPA. Voice cloning requires separate explicit speaker consent.
          </p>
        </div>
        <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
          <ShieldCheck size={14} className="text-indigo-600 dark:text-indigo-400" />
          <span>Cloning disabled by default</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Input & Controls */}
        <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
          {/* Model Adapter Selector */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              TTS Model Adapter
            </label>
            <select
              value={selectedAdapterId}
              onChange={e => handleAdapterChange(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium text-slate-900 dark:text-slate-100"
            >
              {adapters.map(a => (
                <option key={a.id} value={a.id}>
                  {a.name} — {a.status === 'ready' ? 'Ready' : 'Setup required'}
                </option>
              ))}
            </select>
            {activeAdapter.status !== 'ready' && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
                <AlertCircle size={14} className="shrink-0 mt-0.5" />
                <span>{activeAdapter.setupHint}</span>
              </div>
            )}
          </div>

          {/* Script Selector */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
              {[
                { id: 'romanized', label: 'Romanized' },
                { id: 'meitei_mayek', label: 'Meitei Mayek' },
                { id: 'english', label: 'English' },
              ].map(opt => (
                <button
                  key={opt.id}
                  onClick={() => setScriptMode(opt.id as any)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    scriptMode === opt.id
                      ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={handleConvertScript}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap"
              >
                <ArrowRightLeft size={13} />
                <span>Convert script</span>
              </button>
              <button
                onClick={handleLookupPronunciation}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap"
              >
                <BookOpen size={13} />
                <span>Pronunciation lookup</span>
              </button>
            </div>
          </div>

          {/* Input Text Area */}
          <div>
            <textarea
              rows={4}
              value={inputText}
              onChange={e => setInputText(e.target.value)}
              placeholder="Enter Manipuri words, sentences, or paragraphs..."
              className={`w-full p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-indigo-500 ${
                scriptMode === 'meitei_mayek' ? 'font-meetei text-lg' : ''
              }`}
            />
            <div className="flex justify-between text-[11px] text-slate-500 mt-1 tabular-nums">
              <span>Romanized and Meitei Mayek are preserved as dual scripts of Manipuri.</span>
              <span>{inputText.length} / 1500</span>
            </div>
          </div>

          {/* Expressive Styles (STRICTLY only supported styles for active model) */}
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Expressive style ({activeAdapter.supportedStyles.length} supported by selected model)
            </div>
            <div className="flex flex-wrap gap-1.5">
              {activeAdapter.supportedStyles.map(s => (
                <button
                  key={s}
                  onClick={() => setStyle(s)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                    style === s
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                  }`}
                >
                  {ALL_STYLES_LABELS[s] || s}
                </button>
              ))}
            </div>
          </div>

          {/* Voice Parameters */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
            <label className="space-y-1 text-xs">
              <span className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>Speed</span>
                <span className="font-mono tabular-nums">{speed.toFixed(2)}x</span>
              </span>
              <input
                type="range"
                min={0.5}
                max={2.0}
                step={0.05}
                value={speed}
                onChange={e => setSpeed(Number(e.target.value))}
                className="w-full accent-indigo-600"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>Pitch</span>
                <span className="font-mono tabular-nums">{pitch.toFixed(2)}</span>
              </span>
              <input
                type="range"
                min={0.6}
                max={1.6}
                step={0.05}
                value={pitch}
                onChange={e => setPitch(Number(e.target.value))}
                className="w-full accent-violet-600"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>Volume</span>
                <span className="font-mono tabular-nums">{Math.round(volume * 100)}%</span>
              </span>
              <input
                type="range"
                min={0.2}
                max={1.4}
                step={0.05}
                value={volume}
                onChange={e => setVolume(Number(e.target.value))}
                className="w-full accent-blue-600"
              />
            </label>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              onClick={handleGenerate}
              disabled={loading || activeAdapter.status !== 'ready'}
              className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap"
            >
              {loading ? <RefreshCw size={14} className="animate-spin" /> : <Volume2 size={14} />}
              <span>{loading ? 'Preparing...' : 'Generate speech'}</span>
            </button>
            <button
              onClick={handlePlayPreview}
              className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
            >
              {isPlaying && !isPaused ? <Pause size={14} /> : <Play size={14} />}
              <span>{isPlaying && !isPaused ? 'Pause' : isPaused ? 'Resume' : 'Preview'}</span>
            </button>
            <button
              onClick={handleDownloadWav}
              className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download size={14} />
              <span>Download WAV</span>
            </button>
          </div>
        </div>

        {/* Right: Output, Pronunciation Lookup & History */}
        <div className="lg:col-span-5 space-y-5">
          {result && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span className="font-semibold text-slate-900 dark:text-white">Latest synthesis output</span>
                <span className="font-mono">{result.style || 'setup_required'}</span>
              </div>
              {result.meiteiMayek && (
                <div className="text-xl font-meetei font-bold text-indigo-700 dark:text-indigo-300">
                  {result.meiteiMayek}
                </div>
              )}
              {result.ipa && (
                <div className="text-xs font-mono text-slate-600 dark:text-slate-400">
                  IPA: {result.ipa}
                </div>
              )}
              {result.audioUrl && (
                <audio src={result.audioUrl} controls className="w-full h-9" />
              )}
              {result.dictionaryGrounding && (
                <div className="text-[11px] text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1">
                  <div>
                    Entry ID: <span className="font-mono">{result.dictionaryGrounding.entryId || 'None (unverified)'}</span> ·{' '}
                    {result.dictionaryGrounding.dictionaryVersion}
                  </div>
                  <div>Tier: {result.dictionaryGrounding.retrievalTier.replace(/_/g, ' ')}</div>
                </div>
              )}
              {result.note && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">{result.note}</p>
              )}
            </div>
          )}

          {pronLookup && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2 text-xs">
              <div className="font-semibold text-slate-900 dark:text-white">Dictionary Pronunciation Reference</div>
              <div className="text-slate-600 dark:text-slate-300">
                <span className="font-meetei text-base mr-2">{pronLookup.meiteiMayek}</span>
                <span>({pronLookup.romanizedManipuri})</span>
              </div>
              <div className="font-mono text-indigo-600 dark:text-indigo-400">IPA: {pronLookup.ipa}</div>
              <div className="text-slate-500">
                Dialect: {pronLookup.dialect} · Entry: {pronLookup.entryId || 'Unverified suggestion'}
              </div>
            </div>
          )}

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <div className="text-xs font-semibold text-slate-900 dark:text-white">Generation history</div>
            {history.length === 0 ? (
              <p className="text-xs text-slate-500">Generate a preview to record it in your session history.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {history.map(item => (
                  <div key={item.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 dark:text-slate-100 truncate">{item.text}</div>
                      <div className="text-[11px] text-slate-500">{item.style} · {item.createdAt}</div>
                    </div>
                    <button
                      onClick={() => audioSynthesizer.playPhoneticSyllables(item.romanized)}
                      className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-indigo-600 dark:text-indigo-400"
                      aria-label="Replay preview"
                    >
                      <Play size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
