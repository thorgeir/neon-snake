import { sql } from '@vercel/postgres';
import { getClientIp, getGroupByInviteToken, hashToken, json, randomToken } from './_lib';

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed.' });
  const body = await req.json().catch(() => null) as { inviteToken?: string } | null;
  const inviteToken = body?.inviteToken?.trim();
  if (!inviteToken) return json(400, { error: 'Missing inviteToken.' });
  const group = await getGroupByInviteToken(inviteToken);
  if (!group) return json(404, { error: 'Group not found.' });

  const runToken = randomToken(24);
  const expiresAt = new Date(Date.now() + 1000 * 60 * 60).toISOString();
  await sql`
    insert into runs (group_id, run_token_hash, expires_at, client_ip)
    values (${group.id}, ${hashToken(runToken)}, ${expiresAt}, ${getClientIp(req)})
  `;
  return json(200, { runToken, group: { id: group.id, name: group.name } });
}
