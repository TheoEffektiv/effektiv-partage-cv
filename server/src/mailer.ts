import nodemailer from 'nodemailer';
import { config } from './config.js';
import * as jarvi from './jarvi.js';
import * as meta from './meta.js';

const transport = config.SMTP_HOST
  ? nodemailer.createTransport({
      host: config.SMTP_HOST,
      port: config.SMTP_PORT,
      secure: config.SMTP_PORT === 465,
      auth: config.SMTP_USER ? { user: config.SMTP_USER, pass: config.SMTP_PASSWORD } : undefined,
    })
  : null;

export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function layout(title: string, bodyHtml: string): string {
  return `<!doctype html><html lang="fr"><body style="margin:0;background:#F6F5F3;font-family:Arial,Helvetica,sans-serif;color:#161616">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FFFFFF;border-radius:10px;border-top:6px solid #D71F2B">
<tr><td style="padding:28px 32px">
<div style="font-weight:bold;font-size:20px;letter-spacing:1px;color:#D71F2B;margin-bottom:20px">EFFEKTIV.</div>
<h1 style="font-size:20px;margin:0 0 16px">${escapeHtml(title)}</h1>
${bodyHtml}
</td></tr></table>
<p style="font-size:12px;color:#5C5A56;margin-top:16px">Effektiv – cabinet de recrutement</p>
</td></tr></table></body></html>`;
}

export function button(url: string, label: string): string {
  return `<p style="margin:24px 0"><a href="${escapeHtml(url)}" style="display:inline-block;background:#D71F2B;color:#FFFFFF;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:8px">${escapeHtml(label)}</a></p>`;
}

/**
 * Expéditeur des emails adressés aux clients au nom d'un consultant.
 * MAIL_SEND_AS_CONSULTANT=true : depuis l'adresse du consultant (le service d'envoi doit être autorisé pour le domaine).
 * Sinon : depuis MAIL_FROM, affiché au nom du consultant, et les réponses arrivent chez le consultant.
 */
export function consultantSender(name: string, email: string | null | undefined): { from?: string; replyTo?: string } {
  if (!email) return {};
  const cleanName = name.replace(/["<>]/g, '').trim();
  if (config.MAIL_SEND_AS_CONSULTANT) return { from: `"${cleanName}" <${email}>`, replyTo: email };
  const address = /<([^>]+)>/.exec(config.MAIL_FROM)?.[1] ?? config.MAIL_FROM;
  return { from: `"${cleanName} – Effektiv" <${address}>`, replyTo: email };
}

export interface MailOptions {
  to: string;
  subject: string;
  title: string;
  html: string;
  replyTo?: string;
  from?: string;
  /** Envoi par Jarvi : utilisateur expéditeur (sinon recrutement@), fiche destinataire (sinon cherchée par email), projet. */
  jarvi?: { senderUserId?: string | null; profileId?: string | null; projectId?: string | null };
}

function logMail(opts: MailOptions, why: string) {
  const links = [...opts.html.matchAll(/href="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&'));
  console.log(`[mail] (${why}) De : ${opts.from ?? config.MAIL_FROM} — À : ${opts.to} — ${opts.subject}\n${opts.html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()}\nLiens : ${links.join(' ')}`);
}

/** Dans une boîte mail Outlook, un email simple passe mieux qu'une page entière : titre, texte, bouton, puis la signature du consultant. */
const jarviBody = (title: string, html: string) => `<p><strong>${title}</strong></p>${html}`;

async function sendViaJarvi(opts: MailOptions): Promise<boolean> {
  const users = await meta.users();
  const generic = users.find((u) => u.email === config.JARVI_GENERIC_SENDER_EMAIL.toLowerCase())?.id;
  const senderUserId = opts.jarvi?.senderUserId || generic;
  const profileId = opts.jarvi?.profileId || (await jarvi.findProfileIdByEmail(opts.to));
  if (!senderUserId || !profileId) {
    console.warn(`[mail] envoi par Jarvi impossible vers ${opts.to} : ${!profileId ? 'aucune fiche Jarvi avec cette adresse' : 'expéditeur introuvable dans Jarvi'}`);
    return false;
  }
  await jarvi.sendEmail({
    senderUserId,
    profileId,
    emailAddress: opts.to,
    subject: opts.subject,
    html: jarviBody(opts.title, opts.html),
    projectId: opts.jarvi?.projectId,
    withSignature: senderUserId !== generic,
  });
  return true;
}

export async function sendMail(opts: MailOptions): Promise<void> {
  if (config.MAIL_TRANSPORT === 'jarvi' && config.JARVI_API_KEY) {
    if (!config.JARVI_WRITE_ENABLED) return logMail(opts, 'envoi par Jarvi désactivé');
    if (await sendViaJarvi(opts)) return;
  }
  if (!transport) return logMail(opts, 'aucun service d\'envoi configuré');
  await transport.sendMail({ from: opts.from ?? config.MAIL_FROM, to: opts.to, subject: opts.subject, html: layout(opts.title, opts.html), replyTo: opts.replyTo });
}
