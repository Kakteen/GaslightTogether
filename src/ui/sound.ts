const STORAGE_KEY = 'gaslighttogether-volume';
const MUTED_KEY = 'gaslighttogether-muted';
let context: AudioContext | null = null;

export function getSoundVolume(): number {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw === null) return 0.35;
  const saved = Number(raw);
  return Number.isFinite(saved) ? Math.min(1, Math.max(0, saved)) : 0.35;
}

export function setSoundVolume(volume: number): void {
  const safe = Math.min(1, Math.max(0, volume));
  localStorage.setItem(STORAGE_KEY, String(safe));
}

export function getSoundMuted(): boolean {
  return localStorage.getItem(MUTED_KEY) === 'true';
}

export function setSoundMuted(muted: boolean): void {
  localStorage.setItem(MUTED_KEY, muted ? 'true' : 'false');
}

function createTone(freq: number, startOffset: number, duration: number, type: OscillatorType, gainPeak: number): void {
  if (getSoundMuted()) return;
  const volume = getSoundVolume();
  if (volume === 0 || !('AudioContext' in window)) return;
  context ??= new AudioContext();
  if (context.state === 'suspended') void context.resume();
  const startAt = context.currentTime + startOffset;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(freq, startAt);
  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume * gainPeak), startAt + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start(startAt);
  oscillator.stop(startAt + duration + 0.02);
}

export function playUiTone(frequency = 520, duration = 0.11): void {
  createTone(frequency, 0, duration, 'sine', 0.08);
}

export function playRevealSting(isImpostor: boolean): void {
  if (isImpostor) {
    createTone(130, 0.02, 0.45, 'sawtooth', 0.12);
    createTone(195, 0.12, 0.52, 'triangle', 0.11);
    createTone(110, 0.32, 0.65, 'sawtooth', 0.1);
  } else {
    createTone(330, 0.02, 0.25, 'triangle', 0.09);
    createTone(440, 0.14, 0.3, 'triangle', 0.1);
    createTone(660, 0.28, 0.45, 'sine', 0.1);
  }
}

export function playKillSting(): void {
  createTone(92, 0, 0.34, 'sawtooth', 0.16);
  createTone(640, 0.04, 0.14, 'square', 0.11);
  createTone(68, 0.16, 0.42, 'triangle', 0.14);
}

export function playEndSting(didWin: boolean): void {
  if (didWin) {
    createTone(392, 0, 0.18, 'triangle', 0.1);
    createTone(494, 0.14, 0.18, 'triangle', 0.1);
    createTone(587, 0.28, 0.35, 'triangle', 0.11);
    createTone(784, 0.44, 0.55, 'sine', 0.1);
  } else {
    createTone(260, 0, 0.25, 'sawtooth', 0.09);
    createTone(210, 0.2, 0.3, 'sawtooth', 0.09);
    createTone(145, 0.42, 0.55, 'triangle', 0.11);
  }
}
