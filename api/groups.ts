import { sql } from '@vercel/postgres';
import { getGroupByInviteToken, hashToken, json, randomToken, signInvite } from './_lib';

export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'POST') {
    const body = await req.json().catch(() => null) as { name?: string } | null;
    const name = body?.name?.trim();
    if (!name || name.length > 60) return json(400, { error: 'Group name must be 1-60 characters.' });

    const inviteSecret = randomToken(18);
    const created = await sql<{ id: string; name: string }>`
      insert into groups (name, invite_secret_hash)
      values (${name}, ${hashToken(inviteSecret)})
      returning id, name
    `;
    const group = created.rows[0];
    const inviteToken = signInvite(group.id, inviteSecret);
    return json(200, { groupId: group.id, name: group.name, inviteToken });
  }

  if (req.method === 'GET') {
    const url = new URL(req.url);
    const inviteToken = url.searchParams.get('inviteToken')?.trim();
    if (!inviteToken) return json(400, { error: 'Missing inviteToken.' });
    const group = await getGroupByInviteToken(inviteToken);
    if (!group) return json(404, { error: 'Group not found.' });
    return json(200, { groupId: group.id, name: group.name, inviteToken });
  }

  return json(405, { error: 'Method not allowed.' });
}
