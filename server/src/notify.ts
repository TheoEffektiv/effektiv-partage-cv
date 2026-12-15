import { createMagicLink, INVITE_LINK_DAYS } from './auth.js';
import { config, publicUrl } from './config.js';
import { one, query } from './db.js';
import { fieldCatalog, projectCandidate } from './fields.js';
import { button, consultantSender, escapeHtml, sendMail } from './mailer.js';
import * as meta from './meta.js';

/**
 * Emails automatiques :
 *  - au client, quand un ou plusieurs nouveaux profils lui sont partagés (un seul email groupé par passage) ;
 *  - au consultant, un récapitulatif quotidien des retours de ses clients (à DIGEST_HOUR, heure de Paris).
 */

const shorten = (t: string, max: number) => (t.length > max ? `${t.slice(0, max).replace(/\s+\S*$/, '')}…` : t);

/** Prévient les contacts invités d'un partage que de nouveaux profils sont visibles. */
export async function notifyNewProfiles(shareId: string, profileIds: string[]): Promise<void> {
  if (!profileIds.length) return;
  const share = await one(`SELECT * FROM shares WHERE id = $1 AND enabled AND NOT project_closed`, [shareId]);
  if (!share) return;
  const contacts = await query<{ email: string; name: string; jarvi_profile_id: string }>(
    `SELECT email, name, jarvi_profile_id FROM share_contacts WHERE share_id = $1 AND attached AND invited_at IS NOT NULL`,
    [shareId],
  );
  if (!contacts.length) return;

  // Même projection que l'espace client : nom masqué en mode anonyme, titre seulement s'il est coché.
  const catalog = fieldCatalog(await meta.profileFields());
  const rows = await query(
    `SELECT c.* FROM candidates c WHERE c.share_id = $1 AND c.jarvi_profile_id = ANY($2::uuid[]) ORDER BY c.anon_number`,
    [shareId, profileIds],
  );
  if (!rows.length) return;
  const items = rows.map((r) => projectCandidate(r, catalog, share.fields, share.anonymous));
  const list = items
    .map((c) => `<li><strong>${escapeHtml(c.displayName)}</strong>${c.headline ? ` – ${escapeHtml(shorten(c.headline, 110))}` : ''}</li>`)
    .join('');
  const n = items.length;
  const owner = (await meta.users()).find((u) => u.id === share.owner_user_id);
  const consultantName = owner?.displayName || share.owner_name || 'Votre consultant';

  for (const c of contacts) {
    const link = await createMagicLink('client', c.email, INVITE_LINK_DAYS * 24 * 60);
    const firstName = (c.name || '').split(' ')[0];
    await sendMail({
      to: c.email,
      ...consultantSender(consultantName, owner?.email ?? share.owner_email),
      jarvi: { senderUserId: share.owner_user_id, profileId: c.jarvi_profile_id, projectId: share.jarvi_project_id },
      subject: n === 1 ? `Un nouveau profil pour le poste « ${share.project_name} »` : `${n} nouveaux profils pour le poste « ${share.project_name} »`,
      title: `Bonjour ${escapeHtml(firstName)},`,
      html: `<p>${escapeHtml(consultantName)} vous a partagé ${n === 1 ? 'un nouveau profil' : `${n} nouveaux profils`} pour le poste <strong>${escapeHtml(share.project_name)}</strong> :</p>
<ul>${list}</ul>
${button(link, n === 1 ? 'Voir le profil' : 'Voir les profils')}
<p style="font-size:13px;color:#5C5A56">Ce lien personnel est valable ${INVITE_LINK_DAYS} jours.</p>`,
    }).catch((e) => console.error('[mail]', (e as Error).message));
  }
}

/** Date (AAAA-MM-JJ) et heure à Paris. */
export function parisNow(d = new Date()): { date: string; hour: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

/** Une fois par jour, à partir de DIGEST_HOUR : récapitulatif des retours clients depuis le précédent, par consultant. */
export async function sendDailyDigests(now = new Date()): Promise<void> {
  const { date, hour } = parisNow(now);
  if (hour < config.DIGEST_HOUR) return;
  const last = (await one<{ value: string }>(`SELECT value FROM sync_state WHERE key = 'digest_date'`))?.value;
  if (last === date) return;
  const since = (await one<{ value: string }>(`SELECT value FROM sync_state WHERE key = 'digest_since'`))?.value ?? new Date(now.getTime() - 24 * 3600_000).toISOString();
  const until = now.toISOString();
  // Marqué avant l'envoi : en cas de panne au milieu, mieux vaut un récapitulatif manqué qu'envoyé deux fois.
  await query(
    `INSERT INTO sync_state (key, value) VALUES ('digest_date', $1), ('digest_since', $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [date, until],
  );

  const rows = await query<{ owner_user_id: string; owner_email: string; owner_name: string; project_name: string; company_name: string; jarvi_project_id: string; actor_name: string; summary: string; created_at: string }>(
    `SELECT s.owner_user_id, s.owner_email, s.owner_name, s.project_name, s.company_name, s.jarvi_project_id, a.actor_name, a.summary, a.created_at
     FROM activity a JOIN shares s ON s.id = a.share_id
     WHERE a.actor_kind = 'client' AND a.created_at > $1 AND a.created_at <= $2
     ORDER BY s.owner_user_id, s.project_name, a.created_at`,
    [since, until],
  );
  const byOwner = new Map<string, typeof rows>();
  for (const r of rows) byOwner.set(r.owner_user_id, [...(byOwner.get(r.owner_user_id) ?? []), r]);
  const users = await meta.users();

  for (const [ownerId, items] of byOwner) {
    const email = users.find((u) => u.id === ownerId)?.email || items[0].owner_email;
    if (!email) continue;
    const byProject = new Map<string, typeof items>();
    for (const it of items) byProject.set(it.jarvi_project_id, [...(byProject.get(it.jarvi_project_id) ?? []), it]);
    const sections = [...byProject.entries()]
      .map(([projectId, list]) => {
        const lines = list
          .map((it) => `<li><strong>${escapeHtml(it.actor_name)}</strong> : ${escapeHtml(it.summary)}</li>`)
          .join('');
        return `<h2 style="font-size:16px;margin:20px 0 6px">${escapeHtml(list[0].project_name)}${list[0].company_name ? ` · ${escapeHtml(list[0].company_name)}` : ''}</h2>
<ul style="margin:0;padding-left:20px">${lines}</ul>
<p style="margin:8px 0 0"><a href="${escapeHtml(`${publicUrl}/consultant?projet=${projectId}`)}" style="color:#B3121E">Ouvrir le projet</a></p>`;
      })
      .join('');
    const firstName = (users.find((u) => u.id === ownerId)?.displayName || items[0].owner_name || '').split(' ')[0];
    await sendMail({
      to: email,
      subject: `Retours de vos clients – ${items.length} nouveauté${items.length > 1 ? 's' : ''}`,
      title: `Bonjour ${escapeHtml(firstName)},`,
      html: `<p>Voici les retours de vos clients depuis le dernier récapitulatif.</p>${sections}${button(`${publicUrl}/consultant`, 'Ouvrir mon espace')}`,
    }).catch((e) => console.error('[mail]', (e as Error).message));
  }
}
