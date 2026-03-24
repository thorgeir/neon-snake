import { sql } from '@vercel/postgres';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getClientIp, getGroupByInviteToken, hashToken, randomToken, sendJson } from './_lib.js';

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed.' });
    const inviteToken = typeof req.body?.inviteToken === 'string' ? req.body.inviteToken.trim() : '';
    if (!inviteToken) return sendJson(res, 400, { error: 'Missing inviteToken.' });
    const group = await getGroupByInviteToken(inviteToken);
    if (!group) return sendJson(res, 404, { error: 'Group not found.' });

    const runToken = randomToken(24);
    const expiresAt = new Date(Date.now() + 1000 * 60 * 60).toISOString();
    await sql`
      insert into runs (group_id, run_token_hash, expires_at, client_ip)
      values (${group.id}, ${hashToken(runToken)}, ${expiresAt}, ${getClientIp(req.headers)})
    `;
    return sendJson(res, 200, { runToken, group: { id: group.id, name: group.name } });
  } catch (error) {
    console.error(error);
    return sendJson(res, 500, { error: 'Internal server error.' });
  }
}
