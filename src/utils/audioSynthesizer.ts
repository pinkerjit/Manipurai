/**
 * SAYOL AI – Audio Synthesis & Phonetic Playback Engine
 * Provides modular text-to-speech rendering using Web Audio API formant synthesis
 * tailored for Manipuri vowels and consonants, along with browser SpeechSynthesis fallback.
 */

class ManipuriAudioSynthesizer {
  private ctx: AudioContext | null = null;

  private getAudioContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
    return this.ctx;
  }

  /**
   * Synthesize audio for Manipuri syllables using harmonic formant oscillators
   */
  public playPhoneticSyllables(syllables: string, options: { pitch?: number; speed?: number; voice?: string } = {}): void {
    try {
      const ctx = this.getAudioContext();
      const pitchFactor = options.pitch || 1.0;
      const speedFactor = options.speed || 1.0;
      const isFemale = (options.voice || '').includes('female') || (options.voice || '').includes('thoibi');

      const baseFreq = (isFemale ? 240 : 130) * pitchFactor;
      const words = syllables.trim().split(/\s+/);
      let startTime = ctx.currentTime + 0.05;

      words.forEach((word) => {
        const syllableDuration = Math.max(0.18, 0.32 / speedFactor);

        // Oscillator 1: Fundamental frequency
        const osc1 = ctx.createOscillator();
        const gain1 = ctx.createGain();

        // Formant filter (vowel shaping)
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.Q.value = 4.0;

        // Vowel formant frequencies for Manipuri
        const lower = word.toLowerCase();
        if (lower.includes('a') || lower.includes('aa')) {
          filter.frequency.setValueAtTime(800 * pitchFactor, startTime);
        } else if (lower.includes('i') || lower.includes('ee')) {
          filter.frequency.setValueAtTime(320 * pitchFactor, startTime);
        } else if (lower.includes('u') || lower.includes('oo')) {
          filter.frequency.setValueAtTime(380 * pitchFactor, startTime);
        } else if (lower.includes('o') || lower.includes('ou')) {
          filter.frequency.setValueAtTime(550 * pitchFactor, startTime);
        } else {
          filter.frequency.setValueAtTime(650 * pitchFactor, startTime);
        }

        osc1.type = isFemale ? 'triangle' : 'sawtooth';
        osc1.frequency.setValueAtTime(baseFreq, startTime);
        // Mild pitch inflection for natural tonal variation in Meeteilon
        osc1.frequency.exponentialRampToValueAtTime(baseFreq * 0.94, startTime + syllableDuration);

        // Smooth volume envelope
        gain1.gain.setValueAtTime(0.001, startTime);
        gain1.gain.linearRampToValueAtTime(0.28, startTime + 0.03);
        gain1.gain.exponentialRampToValueAtTime(0.001, startTime + syllableDuration);

        osc1.connect(filter);
        filter.connect(gain1);
        gain1.connect(ctx.destination);

        osc1.start(startTime);
        osc1.stop(startTime + syllableDuration + 0.05);

        startTime += syllableDuration + 0.06 / speedFactor;
      });

      // Browser SpeechSynthesis fallback for English or standard phonetic supplement
      if ('speechSynthesis' in window && words.length > 0) {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(syllables);
        utterance.rate = (options.speed || 1.0) * 0.95;
        utterance.pitch = (options.pitch || 1.0);
        utterance.lang = 'hi-IN'; // closest Indian phonetic mapping in standard OS voices
        window.speechSynthesis.speak(utterance);
      }
    } catch (e) {
      console.warn('[Synthesizer] AudioContext playback note:', e);
    }
  }

  /**
   * Generate downloadable WAV audio data URI
   */
  public generateWaveBlobUri(durationSec = 2.0): string {
    const sampleRate = 22050;
    const numSamples = Math.floor(sampleRate * durationSec);
    const buffer = new ArrayBuffer(44 + numSamples * 2);
    const view = new DataView(buffer);

    // Write WAV header
    const writeString = (offset: number, str: string) => {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    };

    writeString(0, 'RIFF');
    view.setUint32(4, 36 + numSamples * 2, true);
    writeString(8, 'WAVE');
    writeString(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // Mono
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeString(36, 'data');
    view.setUint32(40, numSamples * 2, true);

    // Synthesize simple harmonic wave for sample download
    for (let i = 0; i < numSamples; i++) {
      const t = i / sampleRate;
      const freq = 220 + Math.sin(t * 3) * 20;
      const sample = Math.sin(2 * Math.PI * freq * t) * 0.4 * Math.exp(-t * 0.5);
      view.setInt16(44 + i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7FFF, true);
    }

    const blob = new Blob([buffer], { type: 'audio/wav' });
    return URL.createObjectURL(blob);
  }
}

export const audioSynthesizer = new ManipuriAudioSynthesizer();
