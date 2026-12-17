/**
 * Videos über der Grenze werden vor dem Hochladen direkt im Browser verkleinert (Nick 17.12.).
 * Läuft mit WebCodecs (mediabunny), also auf der Grafikkarte des eigenen PCs, nicht auf dem Server.
 * mediabunny wird erst geladen, wenn wirklich ein zu großes Video kommt.
 */

/** Zielgröße mit etwas Luft unter der Grenze. */
const TARGET_SHARE = 0.88;
const AUDIO_BPS = 128_000;

export async function compressVideo(file: File, maxBytes: number, onProgress: (p: number) => void): Promise<Blob> {
  const mb = await import('mediabunny');
  const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });
  const duration = await input.computeDuration();
  if (!duration || !isFinite(duration)) throw new Error('Die Länge des Videos ließ sich nicht lesen.');
  const track = await input.getPrimaryVideoTrack();
  if (!track) throw new Error('In der Datei ist kein Video.');

  // MP4 (H.264 + AAC), wo der Browser das kann, sonst WebM (VP9 + Opus)
  const mp4 = (await mb.canEncodeVideo('avc')) && (await mb.canEncodeAudio('aac'));
  const videoCodec = mp4 ? 'avc' : 'vp9';
  const audioCodec = mp4 ? 'aac' : 'opus';

  let share = TARGET_SHARE;
  for (let attempt = 0; attempt < 3; attempt++) {
    const videoBps = Math.max(250_000, Math.min(8_000_000, Math.floor((maxBytes * share * 8) / duration - AUDIO_BPS)));
    // Bei wenig Bitrate auf 720p runter, sonst wird es matschig; kleiner als 720p nie (Nick 17.12.)
    const landscape = track.displayWidth >= track.displayHeight;
    const maxW = landscape ? (videoBps < 2_500_000 ? 1280 : 1920) : videoBps < 2_500_000 ? 720 : 1080;
    const width = Math.min(track.displayWidth, maxW);
    const output = new mb.Output({
      format: mp4 ? new mb.Mp4OutputFormat({ fastStart: 'in-memory' }) : new mb.WebMOutputFormat(),
      target: new mb.BufferTarget(),
    });
    const conv = await mb.Conversion.init({
      input,
      output,
      tracks: 'primary',
      video: { codec: videoCodec, bitrate: videoBps, width: width % 2 ? width - 1 : width, forceTranscode: true },
      audio: { codec: audioCodec, bitrate: AUDIO_BPS, forceTranscode: true },
      showWarnings: false,
    });
    if (!conv.isValid) throw new Error('Dieses Video kann dein Browser nicht umwandeln. Probier es in Chrome oder Edge.');
    conv.onProgress = (p) => onProgress((attempt + p) / (attempt + 1));
    await conv.execute();
    const buf = (output.target as InstanceType<typeof mb.BufferTarget>).buffer!;
    if (buf.byteLength <= maxBytes) return new Blob([buf], { type: mp4 ? 'video/mp4' : 'video/webm' });
    share *= (maxBytes / buf.byteLength) * 0.9;
  }
  throw new Error('Das Video ließ sich nicht klein genug machen. Kürz es bitte etwas.');
}
