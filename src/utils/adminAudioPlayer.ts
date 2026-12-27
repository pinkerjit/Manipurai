import { useCallback, useEffect, useRef, useState } from 'react';
import { audioSynthesizer } from './audioSynthesizer';

export function isPlayableAudioUrl(url?: string | null): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed || trimmed.startsWith('/audio/samples/')) return null;
  if (
    trimmed.startsWith('/api/') ||
    trimmed.startsWith('/uploads/') ||
    trimmed.startsWith('data:audio/') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://')
  ) {
    return trimmed;
  }
  return null;
}

export function useAdminAudioPlayer() {
  const [playingId, setPlayingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const timerRef = useRef<number | null>(null);

  const stopAudio = useCallback(() => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (audioRef.current) {
      try {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      } catch {
        // ignore audio reset error
      }
      audioRef.current = null;
    }
    setPlayingId(null);
  }, []);

  useEffect(() => {
    return () => {
      stopAudio();
    };
  }, [stopAudio]);

  const togglePlay = useCallback(
    (id: string, rawUrl?: string | null, fallbackSpeechText?: string) => {
      if (playingId === id) {
        stopAudio();
        return;
      }
      stopAudio();

      const playable = isPlayableAudioUrl(rawUrl);
      const speechText = (fallbackSpeechText || 'Khurumjari').trim();

      const playPhoneticFallback = () => {
        setPlayingId(id);
        audioSynthesizer.playPhoneticSyllables(speechText);
        timerRef.current = window.setTimeout(() => {
          setPlayingId(prev => (prev === id ? null : prev));
        }, 1800);
      };

      if (!playable) {
        playPhoneticFallback();
        return;
      }

      try {
        const audio = new Audio(playable);
        audioRef.current = audio;
        setPlayingId(id);

        audio.onended = () => {
          setPlayingId(prev => (prev === id ? null : prev));
          if (audioRef.current === audio) audioRef.current = null;
        };
        audio.onerror = () => {
          if (audioRef.current === audio) audioRef.current = null;
          playPhoneticFallback();
        };

        const p = audio.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {
            if (audioRef.current === audio) audioRef.current = null;
            playPhoneticFallback();
          });
        }
      } catch {
        playPhoneticFallback();
      }
    },
    [playingId, stopAudio]
  );

  return { playingId, togglePlay, stopAudio };
}
