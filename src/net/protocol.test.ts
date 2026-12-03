import { describe, expect, it } from 'vitest';
import { createRoomCode } from './lobby';
import { isClientMessage, isServerMessage } from './protocol';

describe('room codes', () => {
  it('creates five uppercase characters from the room-code alphabet', () => {
    const code = createRoomCode();
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{5}$/);
  });
});

describe('network message guards', () => {
  it('accepts valid client messages including color selection and rejects invalid payloads', () => {
    expect(
      isClientMessage({ type: 'hello', version: '0.1.0', name: 'Pilot', color: '#ffffff' }),
    ).toBe(true);
    expect(isClientMessage({ type: 'color', color: '#4cc9a5' })).toBe(true);
    expect(isClientMessage({ type: 'color', color: 'not-a-color' })).toBe(false);
    expect(isClientMessage({ type: 'input', x: Number.NaN, y: 1, seq: 2 })).toBe(false);
    expect(isClientMessage({ type: 'chat', text: 'x'.repeat(241) })).toBe(false);
    expect(isClientMessage({ type: 'surprise' })).toBe(false);
  });

  it('recognizes known server message tags and chat channels', () => {
    expect(isServerMessage({ type: 'welcome', id: 'p1', hostId: 'p1', code: 'ABCDE' })).toBe(true);
    expect(
      isServerMessage({
        type: 'chat',
        id: 'p1',
        name: 'Pilot',
        color: '#f06b55',
        text: 'Check medbay',
        at: 1000,
        channel: 'ghost',
      }),
    ).toBe(true);
    expect(isServerMessage({ type: 'unknown' })).toBe(false);
    expect(isServerMessage(null)).toBe(false);
  });
});
