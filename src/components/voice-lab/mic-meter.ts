/** Rough echo check: how loud the open mic gets while the on-device voice plays. */
const SAMPLE_EVERY_MS = 50;

export interface MicMeter {
  /** Loudness readings (RMS, 0 to 1) collected since the previous take. */
  take(): number[];
  close(): void;
}

export async function openMicMeter(context: AudioContext): Promise<MicMeter> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  const source = context.createMediaStreamSource(stream);
  const analyser = context.createAnalyser();
  source.connect(analyser);
  const frame = new Float32Array(analyser.fftSize);
  let readings: number[] = [];
  const timer = window.setInterval(() => {
    analyser.getFloatTimeDomainData(frame);
    readings.push(Math.sqrt(frame.reduce((sum, v) => sum + v * v, 0) / frame.length));
  }, SAMPLE_EVERY_MS);
  return {
    take: () => {
      const taken = readings;
      readings = [];
      return taken;
    },
    close: () => {
      window.clearInterval(timer);
      source.disconnect();
      stream.getTracks().forEach((track) => track.stop());
    },
  };
}

/** The level 95% of readings stay under, so one stray click does not decide the result. */
export function loudLevel(readings: readonly number[]): number {
  if (readings.length === 0) return 0;
  const sorted = [...readings].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) * 0.95)];
}
