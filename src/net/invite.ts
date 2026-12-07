export const CANONICAL_GAME_URL = 'https://kakteen.github.io/GaslightTogether';

const CODE_PATTERN = /^[A-Z0-9]{5}$/;

export function normalizeRoomCode(raw: string | null | undefined): string {
  const cleaned = (raw ?? '').trim().toUpperCase();
  return CODE_PATTERN.test(cleaned) ? cleaned : '';
}

export function buildInviteUrl(roomCode: string): string {
  const code = normalizeRoomCode(roomCode);
  return code ? `${CANONICAL_GAME_URL}/#/join/${code}` : `${CANONICAL_GAME_URL}/`;
}

export function buildInviteShareData(
  roomCode: string,
  hostName?: string,
): { title: string; text: string; url: string } {
  const code = normalizeRoomCode(roomCode);
  const url = buildInviteUrl(code);
  const pilot = hostName?.trim();
  return {
    title: code ? `Join GaslightTogether · Room ${code}` : 'GaslightTogether',
    text: code
      ? pilot
        ? `${pilot} invited you to GaslightTogether (Room ${code})`
        : `Join my GaslightTogether mission (Room ${code})`
      : 'Join GaslightTogether',
    url,
  };
}

export function extractInviteCode(
  source: string | { hash?: string; search?: string } | null | undefined,
): string {
  if (!source) return '';

  if (typeof source === 'string') {
    const trimmed = source.trim();
    if (!trimmed) return '';

    const direct = normalizeRoomCode(trimmed);
    if (direct) return direct;

    const hashOrPathMatch = trimmed.match(/(?:^|[#/?])join[=/]([A-Z0-9]{5})(?:[/?#&]|$)/i);
    if (hashOrPathMatch?.[1]) return hashOrPathMatch[1].toUpperCase();

    try {
      const parsed = new URL(trimmed, CANONICAL_GAME_URL);
      return extractInviteCode({ hash: parsed.hash, search: parsed.search });
    } catch {
      return '';
    }
  }

  const hash = source.hash ?? '';
  const search = source.search ?? '';

  const hashMatch = hash.match(/(?:^|[#/?])join[=/]([A-Z0-9]{5})(?:[/?#&]|$)/i);
  if (hashMatch?.[1]) return hashMatch[1].toUpperCase();

  if (search) {
    const params = new URLSearchParams(search);
    const paramCode =
      params.get('join') ?? params.get('room') ?? params.get('code');
    const normalized = normalizeRoomCode(paramCode);
    if (normalized) return normalized;
  }

  return '';
}
