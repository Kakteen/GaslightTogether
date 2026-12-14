import { describe, expect, it } from 'vitest';
import { DEFAULT_TOUCH_CONFIG, normalizeTouchConfig } from './themes';

describe('normalizeTouchConfig', () => {
  it('returns defaults when input is missing', () => {
    expect(normalizeTouchConfig(undefined)).toEqual(DEFAULT_TOUCH_CONFIG);
  });

  it('migrates legacy touchPadMode when touch.mode is absent', () => {
    expect(normalizeTouchConfig(undefined, 'always').mode).toBe('always');
    expect(normalizeTouchConfig(undefined, 'off').mode).toBe('off');
  });

  it('clamps out-of-range numeric customization values', () => {
    const normalized = normalizeTouchConfig({
      mode: 'always',
      style: 'dpad',
      handedness: 'right-stick',
      stickScale: 4,
      buttonScale: 0.1,
      opacity: 2,
      deadzone: 99,
      haptics: false,
    });
    expect(normalized).toEqual({
      mode: 'always',
      style: 'dpad',
      handedness: 'right-stick',
      stickScale: 1.35,
      buttonScale: 0.75,
      opacity: 1,
      deadzone: 20,
      haptics: false,
    });
  });

  it('falls back safely on invalid style or handedness strings', () => {
    const normalized = normalizeTouchConfig({
      style: 'invalid' as unknown as 'dynamic',
      handedness: 'center' as unknown as 'left-stick',
      stickScale: Number.NaN,
    });
    expect(normalized.style).toBe('dynamic');
    expect(normalized.handedness).toBe('left-stick');
    expect(normalized.stickScale).toBe(1);
  });
});
