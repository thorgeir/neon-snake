import crypto from 'node:crypto';
import { sql } from '@vercel/postgres';

const INVITE_SECRET = process.env.INVITE_SIGNING_SECRET;

if (!INVITE_SECRET) {
  console.warn('Missing INVITE_SIGNING_SECRET environment variable');
}

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

export function hashToken(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function randomToken(bytes = 24): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function signInvite(groupId: string, secret: string): string {
  if (!INVITE_SECRET) throw new Error('Server is missing INVITE_SIGNING_SECRET');
  const payload = `${groupId}.${secret}`;
  const mac = crypto.createHmac('sha256', INVITE_SECRET).update(payload).digest('base64url');
  return `${groupId}.${secret}.${mac}`;
}

export function verifyInviteToken(token: string): { groupId: string; secret: string } | null {
  if (!INVITE_SECRET) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [groupId, secret, mac] = parts;
  const expected = crypto.createHmac('sha256', INVITE_SECRET).update(`${groupId}.${secret}`).digest('base64url');
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return { groupId, secret };
}

export async function getGroupByInviteToken(token: string) {
  const parsed = verifyInviteToken(token);
  if (!parsed) return null;
  const secretHash = hashToken(parsed.secret);
  const result = await sql<{
    id: string;
    name: string;
    created_at: string;
  }>`select id, name, created_at from groups where id = ${parsed.groupId} and invite_secret_hash = ${secretHash} limit 1`;
  return result.rows[0] ?? null;
}

export function getClientIp(req: Request): string | null {
  return req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null;
}
