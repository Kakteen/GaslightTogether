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

export function playUiTone(frequency = 520, duration = 0.11): void {
  if (getSoundMuted()) return;
  const volume = getSoundVolume();
  if (volume === 0 || !('AudioContext' in window)) return;
  context ??= new AudioContext();
  if (context.state === 'suspended') void context.resume();
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = 'sine';
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(0.0001, context.currentTime);
  gain.gain.exponentialRampToValueAtTime(volume * 0.08, context.currentTime + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + duration);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start();
  oscillator.stop(context.currentTime + duration + 0.01);
}
