/**
 * SAYOL AI – Browser-Side Opus Evaluation & Client Pre-Compression Helper
 *
 * Evaluates browser compatibility for:
 *  1. openclaw/libopus-wasm hook (when loaded in compatible environments)
 *  2. WebCodecs AudioEncoder (opus)
 *  3. MediaRecorder native Opus containers (audio/ogg;codecs=opus, audio/webm;codecs=opus)
 *
 * Automatically falls back to server-side Xiph libopus compression whenever
 * browser-side Opus capture/encoding is unsupported or fails.
 */

export interface BrowserOpusCapability {
  mediaRecorderOpusOgg: boolean;
  mediaRecorderOpusWebm: boolean;
  webCodecsOpus: boolean;
  libopusWasmAvailable: boolean;
  preferredCaptureMimeType: string;
  modeLabel: string;
}

export async function evaluateBrowserOpusSupport(): Promise<BrowserOpusCapability> {
  const hasMediaRecorder = typeof window !== 'undefined' && typeof MediaRecorder !== 'undefined';
  const mediaRecorderOpusOgg =
    hasMediaRecorder && MediaRecorder.isTypeSupported('audio/ogg;codecs=opus');
  const mediaRecorderOpusWebm =
    hasMediaRecorder && MediaRecorder.isTypeSupported('audio/webm;codecs=opus');

  let webCodecsOpus = false;
  if (typeof window !== 'undefined' && typeof (window as any).AudioEncoder === 'function') {
    try {
      const check = await (window as any).AudioEncoder.isConfigSupported({
        codec: 'opus',
        sampleRate: 48000,
        numberOfChannels: 1,
        bitrate: 24000,
      });
      webCodecsOpus = Boolean(check?.supported);
    } catch {
      webCodecsOpus = false;
    }
  }

  const libopusWasmAvailable = Boolean(
    typeof window !== 'undefined' && (window as any).__SAYOL_LIBOPUS_WASM__
  );

  const preferredCaptureMimeType = mediaRecorderOpusOgg
    ? 'audio/ogg;codecs=opus'
    : mediaRecorderOpusWebm
    ? 'audio/webm;codecs=opus'
    : '';

  const modeLabel = libopusWasmAvailable
    ? 'libopus-wasm (client) + server fallback'
    : mediaRecorderOpusOgg || mediaRecorderOpusWebm
    ? 'Browser Opus capture + server verification'
    : 'Server-side Xiph Opus compression';

  return {
    mediaRecorderOpusOgg,
    mediaRecorderOpusWebm,
    webCodecsOpus,
    libopusWasmAvailable,
    preferredCaptureMimeType,
    modeLabel,
  };
}

export interface PreparedBrowserAudio {
  blob: Blob;
  mimeType: string;
  filename: string;
  clientSideOpusApplied: boolean;
  clientMethod: string;
  originalClientSizeBytes: number;
  preparedSizeBytes: number;
}

export async function prepareBrowserAudioForUpload(
  blob: Blob,
  filename = ''
): Promise<PreparedBrowserAudio> {
  const origSize = blob.size;
  const mime = (blob.type || 'audio/wav').toLowerCase();

  // If browser recorded directly into an Opus container (ogg/webm opus), flag it cleanly
  if (mime.includes('opus') || mime.includes('ogg') || filename.toLowerCase().endsWith('.opus')) {
    return {
      blob,
      mimeType: mime || 'audio/ogg',
      filename: filename || 'recording.ogg',
      clientSideOpusApplied: true,
      clientMethod: 'browser_media_recorder_opus',
      originalClientSizeBytes: origSize,
      preparedSizeBytes: origSize,
    };
  }

  // Optional libopus-wasm runtime hook if embedded in bundle
  const wasmHook =
    typeof window !== 'undefined' ? (window as any).__SAYOL_LIBOPUS_WASM__ : null;
  if (wasmHook && typeof wasmHook.encodeBlobToOpus === 'function') {
    try {
      const encodedBlob: Blob = await wasmHook.encodeBlobToOpus(blob, {
        bitrate: 24000,
        sampleRate: 16000,
        channels: 1,
      });
      if (encodedBlob && encodedBlob.size > 0 && encodedBlob.size < origSize) {
        return {
          blob: encodedBlob,
          mimeType: 'audio/ogg',
          filename: filename ? filename.replace(/\.[^.]+$/, '.opus') : 'recording.opus',
          clientSideOpusApplied: true,
          clientMethod: 'libopus_wasm',
          originalClientSizeBytes: origSize,
          preparedSizeBytes: encodedBlob.size,
        };
      }
    } catch {
      // Fall back cleanly to server-side Xiph libopus compression
    }
  }

  return {
    blob,
    mimeType: mime || 'audio/wav',
    filename: filename || 'recording.wav',
    clientSideOpusApplied: false,
    clientMethod: 'server_xiph_libopus_fallback',
    originalClientSizeBytes: origSize,
    preparedSizeBytes: origSize,
  };
}

export function formatBytesCompact(bytes: number): string {
  const b = Math.max(0, Number(bytes || 0));
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}
