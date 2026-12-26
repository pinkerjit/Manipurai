/**
 * SAYOL AI – Phase 5 Shared API Helper & Types
 * Attaches Firebase ID token when signed in plus a stable guest session key
 * for scoped PostgreSQL persistence without cross-user leakage.
 */

import { auth } from '../../lib/firebase';

const SESSION_KEY_STORAGE = 'sayol_p5_session_key';

export function getPhase5SessionKey(): string {
  if (typeof window === 'undefined') return 'server_session';
  let existing = window.localStorage.getItem(SESSION_KEY_STORAGE);
  if (!existing || !/^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
    existing = `sess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(SESSION_KEY_STORAGE, existing);
  }
  return existing;
}

export async function p5Fetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers || {});
  headers.set('x-sayol-session', getPhase5SessionKey());
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const user = auth?.currentUser;
  if (user) {
    try {
      const token = await user.getIdToken();
      headers.set('Authorization', `Bearer ${token}`);
    } catch {
      // Proceed without bearer token if unavailable
    }
  }
  return fetch(path, { ...init, headers });
}

/**
 * Generates local browser TTS formant preview audio via /api/tts/generate
 * using only real supported styles ('natural', 'calm', 'serious').
 */
export async function playPreviewTts(text: string, style: 'natural' | 'calm' | 'serious' = 'natural', speed = 1.0): Promise<void> {
  const res = await fetch('/api/tts/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text,
      style,
      speed,
      modelId: 'sayol_phonetic_preview',
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'TTS preview unavailable.' }));
    throw new Error(err.error || 'TTS preview unavailable.');
  }
  const data = await res.json();
  if (data.audioDataUrl) {
    const audio = new Audio(data.audioDataUrl);
    await audio.play();
  }
}

export interface FeedbackTarget {
  sourceModule: 'chat' | 'translation' | 'dictionary' | 'voice' | 'learning';
  entityId: string;
  originalText: string;
  dialect?: string;
}

export interface Phase5AdapterStatus {
  aiChat: { configured: boolean; adapter: string; status: string; label: string };
  stt: { configured: boolean; status: string; label: string };
  tts: { configured: boolean; status: string; label: string };
  pronunciationAligner: { configured: boolean; phonemeScoringSupported: boolean; status: string; label: string };
}
