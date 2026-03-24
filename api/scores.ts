import { sql } from '@vercel/postgres';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getGroupByInviteToken, hashToken, sendJson } from './_lib.js';

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    if (req.method === 'GET') {
      const inviteToken = typeof req.query.inviteToken === 'string' ? req.query.inviteToken.trim() : '';
      if (!inviteToken) return sendJson(res, 400, { error: 'Missing inviteToken.' });
      const group = await getGroupByInviteToken(inviteToken);
      if (!group) return sendJson(res, 404, { error: 'Group not found.' });

      const scores = await sql<{ player_name: string; score: number; created_at: string }>`
        select player_name, score, created_at
        from scores
        where group_id = ${group.id}
        order by score desc, created_at asc
        limit 20
      `;
      return sendJson(res, 200, { group: { id: group.id, name: group.name }, scores: scores.rows });
    }

    if (req.method === 'POST') {
      const inviteToken = typeof req.body?.inviteToken === 'string' ? req.body.inviteToken.trim() : '';
      const runToken = typeof req.body?.runToken === 'string' ? req.body.runToken.trim() : '';
      const playerName = typeof req.body?.playerName === 'string' ? req.body.playerName.trim() : '';
      const score = req.body?.score;
      const durationMs = req.body?.durationMs;

      if (!inviteToken || !runToken || !playerName) return sendJson(res, 400, { error: 'Missing required fields.' });
      if (playerName.length < 1 || playerName.length > 24) return sendJson(res, 400, { error: 'Name must be 1-24 characters.' });
      if (!Number.isFinite(score) || !Number.isInteger(score) || score < 0 || score > 1000000) return sendJson(res, 400, { error: 'Invalid score.' });
      if (!Number.isFinite(durationMs) || !Number.isInteger(durationMs) || durationMs < 0 || durationMs > 36000000) return sendJson(res, 400, { error: 'Invalid duration.' });

      const group = await getGroupByInviteToken(inviteToken);
      if (!group) return sendJson(res, 404, { error: 'Group not found.' });

      const runLookup = await sql<{ id: string; group_id: string; consumed_at: string | null; expires_at: string }>`
        select id, group_id, consumed_at, expires_at
        from runs
        where run_token_hash = ${hashToken(runToken)}
        limit 1
      `;

      const run = runLookup.rows[0];
      if (!run || run.group_id !== group.id) return sendJson(res, 400, { error: 'Invalid run token.' });
      if (run.consumed_at) return sendJson(res, 409, { error: 'Run token already used.' });
      if (new Date(run.expires_at).getTime() < Date.now()) return sendJson(res, 400, { error: 'Run token expired.' });

      const minimumPlausibleDuration = Math.max(1500, Math.floor(score / 10) * 55);
      if (durationMs < minimumPlausibleDuration) return sendJson(res, 400, { error: 'Score run looks implausible.' });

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
      return sendJson(res, 200, { ok: true, scores: scores.rows });
    }

    return sendJson(res, 405, { error: 'Method not allowed.' });
  } catch (error) {
    console.error(error);
    return sendJson(res, 500, { error: 'Internal server error.' });
  }
}
