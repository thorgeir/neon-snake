import { sql } from '@vercel/postgres';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getGroupByInviteToken, hashToken, randomToken, sendJson, signInvite } from './_lib.js';

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    if (req.method === 'POST') {
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      if (!name || name.length > 60) return sendJson(res, 400, { error: 'Group name must be 1-60 characters.' });

      const inviteSecret = randomToken(18);
      const created = await sql<{ id: string; name: string }>`
        insert into groups (name, invite_secret_hash)
        values (${name}, ${hashToken(inviteSecret)})
        returning id, name
      `;
      const group = created.rows[0];
      const inviteToken = signInvite(group.id, inviteSecret);
      return sendJson(res, 200, { groupId: group.id, name: group.name, inviteToken });
    }

    if (req.method === 'GET') {
      const inviteToken = typeof req.query.inviteToken === 'string' ? req.query.inviteToken.trim() : '';
      if (!inviteToken) return sendJson(res, 400, { error: 'Missing inviteToken.' });
      const group = await getGroupByInviteToken(inviteToken);
      if (!group) return sendJson(res, 404, { error: 'Group not found.' });
      return sendJson(res, 200, { groupId: group.id, name: group.name, inviteToken });
    }

    return sendJson(res, 405, { error: 'Method not allowed.' });
  } catch (error) {
    console.error(error);
    return sendJson(res, 500, { error: 'Internal server error.' });
  }
}
