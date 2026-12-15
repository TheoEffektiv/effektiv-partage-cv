import { createHash, randomBytes } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { config, isProd, publicUrl } from './config.js';
import { one, query } from './db.js';
import { button, escapeHtml, sendMail } from './mailer.js';
import * as meta from './meta.js';

export type Kind = 'consultant' | 'client';
export interface Session { kind: Kind; subject: string; displayName: string }

const COOKIE = 'epcv_session';
const SESSION_DAYS = 30;
const LOGIN_LINK_MINUTES = 30;
export const INVITE_LINK_DAYS = 7;

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export async function createMagicLink(kind: Kind, subject: string, ttlMinutes: number): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await query(`INSERT INTO magic_links (token_hash, kind, subject, expires_at) VALUES ($1, $2, $3, now() + ($4 || ' minutes')::interval)`, [
    hash(token), kind, subject, String(ttlMinutes),
  ]);
  // La page /connexion demande un clic avant d'utiliser le jeton : les antivirus de messagerie qui
  // ouvrent les liens automatiquement ne peuvent donc pas le consommer à la place du destinataire.
  return `${publicUrl}/connexion?t=${token}`;
}

/** Demande de lien de connexion. Répond toujours la même chose, pour ne pas révéler quels emails existent. */
export async function requestLoginLink(rawEmail: string): Promise<void> {
  const email = rawEmail.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return;

  if (email.endsWith(`@${config.CONSULTANT_EMAIL_DOMAIN}`)) {
    const user = (await meta.users()).find((u) => u.email === email);
    if (user) {
      const link = await createMagicLink('consultant', user.id, LOGIN_LINK_MINUTES);
      await sendMail({
        to: email,
        subject: 'Votre lien de connexion – Espace consultant',
        title: `Bonjour ${user.displayName.split(' ')[0] || ''},`,
        html: `<p>Voici votre lien pour accéder à l'espace consultant de la plateforme de partage de profils. Il est valable ${LOGIN_LINK_MINUTES} minutes.</p>${button(link, 'Me connecter')}`,
      });
      return;
    }
  }

  const contact = await one(
    `SELECT sc.name, sc.jarvi_profile_id FROM share_contacts sc JOIN shares s ON s.id = sc.share_id
     WHERE sc.email = $1 AND sc.attached AND sc.invited_at IS NOT NULL AND s.enabled AND NOT s.project_closed LIMIT 1`,
    [email],
  );
  if (contact) {
    const link = await createMagicLink('client', email, LOGIN_LINK_MINUTES);
    await sendMail({
      to: email,
      subject: 'Votre lien pour accéder à vos candidats',
      title: `Bonjour ${escapeHtml(contact.name.split(' ')[0] || '')},`,
      jarvi: { profileId: contact.jarvi_profile_id },
      html: `<p>Voici votre lien pour retrouver les profils que nous vous avons présentés. Il est valable ${LOGIN_LINK_MINUTES} minutes.</p>${button(link, 'Voir mes candidats')}`,
    });
  }
}

export async function consumeMagicLink(token: string, reply: FastifyReply): Promise<Session | null> {
  const row = await one<{ kind: Kind; subject: string }>(
    `UPDATE magic_links SET used_at = now() WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() RETURNING kind, subject`,
    [hash(token)],
  );
  if (!row) return null;
  let displayName = row.subject;
  if (row.kind === 'consultant') {
    const user = (await meta.users()).find((u) => u.id === row.subject);
    if (!user) return null;
    displayName = user.displayName;
  } else {
    const c = await one<{ name: string }>(`SELECT name FROM share_contacts WHERE email = $1 AND attached ORDER BY invited_at DESC NULLS LAST LIMIT 1`, [row.subject]);
    if (!c) return null;
    displayName = c.name || row.subject;
  }
  const sessionToken = randomBytes(32).toString('base64url');
  await query(`INSERT INTO sessions (token_hash, kind, subject, display_name, expires_at) VALUES ($1, $2, $3, $4, now() + interval '${SESSION_DAYS} days')`, [
    hash(sessionToken), row.kind, row.subject, displayName,
  ]);
  reply.setCookie(COOKIE, sessionToken, {
    path: '/',
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    maxAge: SESSION_DAYS * 24 * 3600,
  });
  return { kind: row.kind, subject: row.subject, displayName };
}

export async function getSession(req: FastifyRequest): Promise<Session | null> {
  const token = req.cookies[COOKIE];
  if (!token) return null;
  const row = await one<{ kind: Kind; subject: string; display_name: string }>(
    `SELECT kind, subject, display_name FROM sessions WHERE token_hash = $1 AND expires_at > now()`,
    [hash(token)],
  );
  return row ? { kind: row.kind, subject: row.subject, displayName: row.display_name } : null;
}

export async function logout(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const token = req.cookies[COOKIE];
  if (token) await query('DELETE FROM sessions WHERE token_hash = $1', [hash(token)]);
  reply.clearCookie(COOKIE, { path: '/' });
}

export function requireKind(kind: Kind) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    const session = await getSession(req);
    if (!session || session.kind !== kind) {
      reply.code(401).send({ error: 'Non connecté' });
      return;
    }
    (req as any).session = session;
  };
}

export const sessionOf = (req: FastifyRequest): Session => (req as any).session;
