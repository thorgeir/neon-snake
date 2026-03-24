export type GroupInfo = {
  inviteToken: string;
  groupId: string;
  name: string;
};

export type LeaderboardScore = {
  player_name: string;
  score: number;
  created_at: string;
};

const GROUP_STORAGE_KEY = 'neon-snake-group';
const NAME_STORAGE_KEY = 'neon-snake-player-name';

async function parseJson<T>(response: Response): Promise<T> {
  const text = await response.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(text || 'Server returned invalid JSON.');
  }
}

export function loadSavedGroup(): GroupInfo | null {
  const raw = localStorage.getItem(GROUP_STORAGE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as GroupInfo;
  } catch {
    localStorage.removeItem(GROUP_STORAGE_KEY);
    return null;
  }
}

export function saveGroup(group: GroupInfo | null): void {
  if (!group) localStorage.removeItem(GROUP_STORAGE_KEY);
  else localStorage.setItem(GROUP_STORAGE_KEY, JSON.stringify(group));
}

export function loadSavedName(): string {
  return localStorage.getItem(NAME_STORAGE_KEY)?.trim() ?? '';
}

export function saveName(name: string): void {
  localStorage.setItem(NAME_STORAGE_KEY, name.trim());
}

export async function createGroup(name: string): Promise<GroupInfo> {
  const response = await fetch('/api/groups', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  const data = await parseJson<{ error?: string; inviteToken: string; groupId: string; name: string }>(response);
  if (!response.ok) throw new Error(data.error ?? 'Failed to create group.');
  return { inviteToken: data.inviteToken, groupId: data.groupId, name: data.name };
}

export async function resolveInvite(inviteToken: string): Promise<GroupInfo> {
  const response = await fetch(`/api/groups?inviteToken=${encodeURIComponent(inviteToken)}`);
  const data = await parseJson<{ error?: string; groupId: string; name: string }>(response);
  if (!response.ok) throw new Error(data.error ?? 'Invite is invalid.');
  return { inviteToken, groupId: data.groupId, name: data.name };
}

export async function startRun(inviteToken: string): Promise<{ runToken: string; group: { id: string; name: string } }> {
  const response = await fetch('/api/runs', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ inviteToken }),
  });
  const data = await parseJson<{ error?: string; runToken: string; group: { id: string; name: string } }>(response);
  if (!response.ok) throw new Error(data.error ?? 'Failed to start run.');
  return data;
}

export async function fetchLeaderboard(inviteToken: string): Promise<{ group: { id: string; name: string }; scores: LeaderboardScore[] }> {
  const response = await fetch(`/api/scores?inviteToken=${encodeURIComponent(inviteToken)}`);
  const data = await parseJson<{ error?: string; group: { id: string; name: string }; scores: LeaderboardScore[] }>(response);
  if (!response.ok) throw new Error(data.error ?? 'Failed to load leaderboard.');
  return data;
}

export async function submitScore(input: {
  inviteToken: string;
  runToken: string;
  playerName: string;
  score: number;
  durationMs: number;
}): Promise<{ scores: LeaderboardScore[] }> {
  const response = await fetch('/api/scores', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await parseJson<{ error?: string; scores: LeaderboardScore[] }>(response);
  if (!response.ok) throw new Error(data.error ?? 'Failed to submit score.');
  return data;
}

export function getInviteFromUrl(): string | null {
  return new URL(window.location.href).searchParams.get('invite');
}

export function makeInviteUrl(inviteToken: string): string {
  const url = new URL(window.location.href);
  url.searchParams.set('invite', inviteToken);
  return url.toString();
}

export function applyInviteToUrl(inviteToken: string | null): void {
  const url = new URL(window.location.href);
  if (inviteToken) url.searchParams.set('invite', inviteToken);
  else url.searchParams.delete('invite');
  history.replaceState({}, '', url);
}
