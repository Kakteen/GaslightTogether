export interface CustomTurnConfig {
  urls: string;
  username: string;
  credential: string;
}

export interface NetworkSettings {
  customRelays: string[];
  customTurn: CustomTurnConfig | null;
  preferRelay: boolean;
}

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem?: (key: string) => void;
}

export const NETWORK_SETTINGS_KEY = 'gaslighttogether-net-v1';

export const DEFAULT_NETWORK_SETTINGS: NetworkSettings = {
  customRelays: [],
  customTurn: null,
  preferRelay: false,
};

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function isValidRelayUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'wss:';
  } catch {
    return false;
  }
}

export function isMqttRelayUrl(url: string): boolean {
  const trimmed = url.trim().toLowerCase();
  if (!trimmed) return false;
  if (trimmed.startsWith('mqtt://') || trimmed.startsWith('mqtts://')) return true;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.pathname.toLowerCase().includes('mqtt') ||
      parsed.port === '8081' ||
      parsed.port === '8084' ||
      parsed.port === '8884' ||
      parsed.hostname.startsWith('broker.')
    );
  } catch {
    return false;
  }
}

export function normalizeRelayList(entries: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of entries) {
    const trimmed = entry.trim();
    if (!isValidRelayUrl(trimmed) || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out.slice(0, 12);
}

export function isValidIceUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  return /^(stuns?|turns?):[^\s]+$/i.test(trimmed);
}

export function loadNetworkSettings(storage = defaultStorage()): NetworkSettings {
  if (!storage) return { ...DEFAULT_NETWORK_SETTINGS };
  try {
    const raw = storage.getItem(NETWORK_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_NETWORK_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<NetworkSettings>;
    const customRelays = Array.isArray(parsed.customRelays)
      ? normalizeRelayList(parsed.customRelays.filter((item): item is string => typeof item === 'string'))
      : [];
    let customTurn: CustomTurnConfig | null = null;
    if (parsed.customTurn && typeof parsed.customTurn === 'object') {
      const urls = typeof parsed.customTurn.urls === 'string' ? parsed.customTurn.urls.trim() : '';
      if (isValidIceUrl(urls)) {
        customTurn = {
          urls,
          username: typeof parsed.customTurn.username === 'string' ? parsed.customTurn.username.trim() : '',
          credential:
            typeof parsed.customTurn.credential === 'string' ? parsed.customTurn.credential : '',
        };
      }
    }
    return {
      customRelays,
      customTurn,
      preferRelay: Boolean(parsed.preferRelay),
    };
  } catch {
    return { ...DEFAULT_NETWORK_SETTINGS };
  }
}

export function saveNetworkSettings(
  next: NetworkSettings,
  storage = defaultStorage(),
): NetworkSettings {
  const sanitized: NetworkSettings = {
    customRelays: normalizeRelayList(next.customRelays),
    customTurn:
      next.customTurn && isValidIceUrl(next.customTurn.urls)
        ? {
            urls: next.customTurn.urls.trim(),
            username: next.customTurn.username.trim(),
            credential: next.customTurn.credential,
          }
        : null,
    preferRelay: Boolean(next.preferRelay),
  };
  try {
    storage?.setItem(NETWORK_SETTINGS_KEY, JSON.stringify(sanitized));
  } catch {
    // ignore storage quota errors
  }
  return sanitized;
}

export function resetNetworkSettings(storage = defaultStorage()): NetworkSettings {
  try {
    storage?.removeItem?.(NETWORK_SETTINGS_KEY);
    storage?.setItem(NETWORK_SETTINGS_KEY, JSON.stringify(DEFAULT_NETWORK_SETTINGS));
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_NETWORK_SETTINGS };
}
