import { sql } from '@vercel/postgres';
import { getGroupByInviteToken, hashToken, json } from './_lib';

export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'GET') {
    const url = new URL(req.url);
    const inviteToken = url.searchParams.get('inviteToken')?.trim();
    if (!inviteToken) return json(400, { error: 'Missing inviteToken.' });
    const group = await getGroupByInviteToken(inviteToken);
    if (!group) return json(404, { error: 'Group not found.' });

    const scores = await sql<{ player_name: string; score: number; created_at: string }>`
      select player_name, score, created_at
      from scores
      where group_id = ${group.id}
      order by score desc, created_at asc
      limit 20
    `;
    return json(200, { group: { id: group.id, name: group.name }, scores: scores.rows });
  }

  if (req.method === 'POST') {
    const body = await req.json().catch(() => null) as {
      inviteToken?: string;
      runToken?: string;
      playerName?: string;
      score?: number;
      durationMs?: number;
    } | null;

    const inviteToken = body?.inviteToken?.trim();
    const runToken = body?.runToken?.trim();
    const playerName = body?.playerName?.trim();
    const score = body?.score;
    const durationMs = body?.durationMs;

    if (!inviteToken || !runToken || !playerName) return json(400, { error: 'Missing required fields.' });
    if (playerName.length < 1 || playerName.length > 24) return json(400, { error: 'Name must be 1-24 characters.' });
    if (!Number.isFinite(score) || !Number.isInteger(score) || score < 0 || score > 1000000) return json(400, { error: 'Invalid score.' });
    if (!Number.isFinite(durationMs) || !Number.isInteger(durationMs) || durationMs < 0 || durationMs > 36000000) return json(400, { error: 'Invalid duration.' });

    const group = await getGroupByInviteToken(inviteToken);
    if (!group) return json(404, { error: 'Group not found.' });

    const runLookup = await sql<{ id: string; group_id: string; consumed_at: string | null; expires_at: string }>`
      select id, group_id, consumed_at, expires_at
      from runs
      where run_token_hash = ${hashToken(runToken)}
      limit 1
    `;

    const run = runLookup.rows[0];
    if (!run || run.group_id !== group.id) return json(400, { error: 'Invalid run token.' });
    if (run.consumed_at) return json(409, { error: 'Run token already used.' });
    if (new Date(run.expires_at).getTime() < Date.now()) return json(400, { error: 'Run token expired.' });

    const minimumPlausibleDuration = Math.max(1500, Math.floor(score / 10) * 55);
    if (durationMs < minimumPlausibleDuration) return json(400, { error: 'Score run looks implausible.' });

    await sql`update runs set consumed_at = now() where id = ${run.id}`;
    await sql`
      insert into scores (group_id, player_name, score, duration_ms)
      values (${group.id}, ${playerName}, ${score}, ${durationMs})
    `;

    const scores = await sql<{ player_name: string; score: number; created_at: string }>`
      select player_name, score, created_at
      from scores
      where group_id = ${group.id}
      order by score desc, created_at asc
      limit 20
    `;
    return json(200, { ok: true, scores: scores.rows });
  }

  return json(405, { error: 'Method not allowed.' });
}
