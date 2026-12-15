import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { publicUrl } from '../config.js';
import { requireKind, sessionOf } from '../auth.js';
import { one, query } from '../db.js';
import { publish } from '../events.js';
import { fieldCatalog, fileAllowed, pickCv, projectCandidate } from '../fields.js';
import { enqueueHistory } from '../history.js';
import * as jarvi from '../jarvi.js';
import { button, escapeHtml, sendMail } from '../mailer.js';
import * as meta from '../meta.js';
import { addActivity, DECISION_LABELS, listComments, listFeedback } from '../service.js';

const uuid = z.string().uuid();

function withoutStage<T extends { stage?: string }>(c: T): Omit<T, 'stage'> {
  const { stage: _internal, ...rest } = c;
  return rest;
}

/** Le client vient-il de valider le profil ? « Je veux le rencontrer » compte comme une validation.
 *  Passer de « Validé » à « Je veux le rencontrer » n'en refait pas une seconde. */
export function isValidation(decision: string | null, previous: string | null): boolean {
  const positive = (d: string | null) => d === 'validated' || d === 'meet';
  return positive(decision) && !positive(previous);
}

/** Partages auxquels un email client a accès : contact rattaché, invité, partage actif, projet ouvert. */
const ACCESS_SQL = `
  SELECT s.*, c.id AS contact_id, c.name AS contact_name
  FROM shares s JOIN share_contacts c ON c.share_id = s.id
  WHERE c.email = $1 AND c.attached AND c.invited_at IS NOT NULL AND s.enabled AND NOT s.project_closed`;

async function accessibleShare(email: string, shareId: string) {
  return one(`${ACCESS_SQL} AND s.id = $2`, [email, shareId]);
}

export async function clientShareIds(email: string): Promise<string[]> {
  return (await query(ACCESS_SQL, [email])).map((r) => r.id);
}

const notFound = (reply: FastifyReply) => reply.code(404).send({ error: "Ce recrutement n'est plus accessible" });

const fmtDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

export async function clientRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireKind('client'));

  app.get('/api/x/me', async (req) => {
    const s = sessionOf(req);
    const shares = await query(
      `${ACCESS_SQL.replace('SELECT s.*,', `SELECT s.*, (SELECT count(*)::int FROM candidates k WHERE k.share_id = s.id
          AND NOT EXISTS (SELECT 1 FROM feedback f WHERE f.share_id = s.id AND f.jarvi_profile_id = k.jarvi_profile_id AND f.contact_id = c.id AND f.decision IS NOT NULL)) AS waiting,
          (SELECT count(*)::int FROM candidates k WHERE k.share_id = s.id) AS total,`)}
       ORDER BY s.updated_at DESC`,
      [s.subject],
    );
    return {
      name: s.displayName,
      email: s.subject,
      shares: shares.map((r) => ({ id: r.id, projectName: r.project_name, companyName: r.company_name, consultantName: r.owner_name, waiting: r.waiting, total: r.total })),
    };
  });

  app.get('/api/x/shares/:shareId', async (req, reply) => {
    const shareId = uuid.parse((req.params as any).shareId);
    const s = sessionOf(req);
    const share = await accessibleShare(s.subject, shareId);
    if (!share) return notFound(reply);
    await query('UPDATE share_contacts SET last_seen_at = now() WHERE id = $1', [share.contact_id]);

    const cat = fieldCatalog(await meta.profileFields());
    const rows = await query(`SELECT * FROM candidates WHERE share_id = $1 ORDER BY shared_since DESC`, [shareId]);
    const feedback = await listFeedback(shareId, share.contact_id);
    const comments = await query(
      `SELECT jarvi_profile_id, id, author_kind AS "authorKind", author_name AS "authorName", body, created_at AS "createdAt"
       FROM comments WHERE share_id = $1 ORDER BY created_at`,
      [shareId],
    );
    const colleagues = await query(
      `SELECT name FROM share_contacts WHERE share_id = $1 AND attached AND invited_at IS NOT NULL AND id <> $2 ORDER BY name`,
      [shareId, share.contact_id],
    );
    return {
      share: { id: share.id, projectName: share.project_name, companyName: share.company_name, consultantName: share.owner_name, anonymous: share.anonymous },
      me: { contactId: share.contact_id, name: share.contact_name },
      colleagues: colleagues.map((c) => c.name),
      candidates: rows.map((r) => ({
        // Le statut Jarvi est interne à Effektiv : il n'est jamais envoyé au client.
        ...withoutStage(projectCandidate(r, cat, share.fields, share.anonymous)),
        feedback: feedback.get(r.jarvi_profile_id) ?? [],
        comments: comments.filter((c) => c.jarvi_profile_id === r.jarvi_profile_id).map(({ jarvi_profile_id, ...c }) => c),
      })),
    };
  });

  app.get('/api/x/shares/:shareId/candidates/:profileId/files/:fileId', async (req, reply) => {
    const { shareId, profileId, fileId } = z.object({ shareId: uuid, profileId: uuid, fileId: z.union([uuid, z.literal('cv')]) }).parse(req.params);
    const s = sessionOf(req);
    const share = await accessibleShare(s.subject, shareId);
    if (!share) return notFound(reply);
    const row = await one(`SELECT data FROM candidates WHERE share_id = $1 AND jarvi_profile_id = $2`, [shareId, profileId]);
    if (!row) return notFound(reply);
    const cat = fieldCatalog(await meta.profileFields());
    const id = fileId === 'cv' ? pickCv(row.data.files)?.id : fileId;
    if (!id || !fileAllowed(row.data, id, cat, share.fields, share.anonymous)) return reply.code(403).send({ error: 'Document non partagé' });
    return reply.redirect(await jarvi.fileDownloadUrl(id));
  });

  const feedbackBody = z.object({
    rating: z.number().int().min(1).max(5).nullable(),
    decision: z.enum(['validated', 'meet', 'refused']).nullable(),
    refusalReason: z.string().trim().max(500).nullable(),
    meetingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    availability: z.string().trim().max(500).nullable(),
  });

  app.put('/api/x/shares/:shareId/candidates/:profileId/feedback', async (req, reply) => {
    const shareId = uuid.parse((req.params as any).shareId);
    const profileId = uuid.parse((req.params as any).profileId);
    const body = feedbackBody.parse(req.body);
    const s = sessionOf(req);
    const share = await accessibleShare(s.subject, shareId);
    if (!share) return notFound(reply);
    const cand = await one(`SELECT data, anon_number FROM candidates WHERE share_id = $1 AND jarvi_profile_id = $2`, [shareId, profileId]);
    if (!cand) return notFound(reply);

    const before = await one(`SELECT rating, decision, refusal_reason, to_char(meeting_date, 'YYYY-MM-DD') AS meeting_date, availability FROM feedback WHERE share_id = $1 AND jarvi_profile_id = $2 AND contact_id = $3`, [
      shareId, profileId, share.contact_id,
    ]);
    const refusalReason = body.decision === 'refused' ? body.refusalReason || null : null;
    const meetingDate = body.decision === 'meet' ? body.meetingDate : null;
    const availability = body.decision === 'meet' ? body.availability || null : null;
    await query(
      `INSERT INTO feedback (share_id, jarvi_profile_id, contact_id, rating, decision, refusal_reason, meeting_date, availability)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (share_id, jarvi_profile_id, contact_id) DO UPDATE SET
         rating = EXCLUDED.rating, decision = EXCLUDED.decision, refusal_reason = EXCLUDED.refusal_reason,
         meeting_date = EXCLUDED.meeting_date, availability = EXCLUDED.availability, updated_at = now()`,
      [shareId, profileId, share.contact_id, body.rating, body.decision, refusalReason, meetingDate, availability],
    );

    // Ce qui a changé, en clair
    const lines: string[] = [];
    if (body.decision !== (before?.decision ?? null)) lines.push(`Décision : ${body.decision ? DECISION_LABELS[body.decision] : 'retirée'}`);
    if (refusalReason && refusalReason !== before?.refusal_reason) lines.push(`Motif du refus : ${refusalReason}`);
    if (meetingDate && meetingDate !== before?.meeting_date) lines.push(`Date de l'entretien : ${fmtDate(meetingDate)}`);
    if (availability && availability !== before?.availability) lines.push(`Disponibilités : ${availability}`);
    if (body.rating !== (before?.rating ?? null)) lines.push(`Note : ${body.rating ? `${body.rating}/5` : 'retirée'}`);
    if (!lines.length) return { ok: true };

    const candidateName = share.anonymous ? `Candidat n° ${cand.anon_number}` : `${cand.data.firstName} ${cand.data.lastName}`.trim();
    const realName = `${cand.data.firstName} ${cand.data.lastName}`.trim();
    await addActivity(share, profileId, share.contact_name || s.subject, `${lines.join(' · ')} — ${candidateName}`);
    await enqueueHistory({
      profileId,
      projectId: share.jarvi_project_id,
      projectName: share.project_name,
      userId: share.owner_user_id,
      authorName: share.contact_name || s.subject,
      companyName: share.company_name,
      lines,
      kind: isValidation(body.decision, before?.decision ?? null) ? 'validated' : 'other',
      occurredAt: new Date().toISOString(),
    });
    // Le consultant est prévenu par email des décisions (pas des simples changements de note).
    const important = lines.some((l) => !l.startsWith('Note :'));
    if (important && share.owner_email) {
      await sendMail({
        to: share.owner_email,
        subject: `${share.contact_name || 'Votre client'} – ${realName} : ${lines[0]}`,
        title: `Retour client sur ${escapeHtml(realName)}`,
        html: `<p><strong>${escapeHtml(share.contact_name || s.subject)}</strong> (${escapeHtml(share.company_name)}) · projet ${escapeHtml(share.project_name)}</p>
<ul>${lines.map((l) => `<li>${escapeHtml(l)}</li>`).join('')}</ul>${button(`${publicUrl}/consultant?projet=${share.jarvi_project_id}`, 'Ouvrir le projet')}`,
      }).catch((e) => console.error('[mail]', e.message));
    }
    return { ok: true };
  });

  app.post('/api/x/shares/:shareId/candidates/:profileId/comments', async (req, reply) => {
    const shareId = uuid.parse((req.params as any).shareId);
    const profileId = uuid.parse((req.params as any).profileId);
    const { body } = z.object({ body: z.string().trim().min(1).max(4000) }).parse(req.body);
    const s = sessionOf(req);
    const share = await accessibleShare(s.subject, shareId);
    if (!share) return notFound(reply);
    const cand = await one(`SELECT data, anon_number FROM candidates WHERE share_id = $1 AND jarvi_profile_id = $2`, [shareId, profileId]);
    if (!cand) return notFound(reply);
    const author = share.contact_name || s.subject;
    await query(`INSERT INTO comments (share_id, jarvi_profile_id, author_kind, author_id, author_name, body) VALUES ($1, $2, 'client', $3, $4, $5)`, [
      shareId, profileId, share.contact_id, author, body,
    ]);
    const candidateName = share.anonymous ? `Candidat n° ${cand.anon_number}` : `${cand.data.firstName} ${cand.data.lastName}`.trim();
    const realName = `${cand.data.firstName} ${cand.data.lastName}`.trim();
    await addActivity(share, profileId, author, `a commenté ${candidateName} : « ${body.slice(0, 140)} »`);
    await enqueueHistory({
      profileId,
      projectId: share.jarvi_project_id,
      projectName: share.project_name,
      userId: share.owner_user_id,
      authorName: author,
      companyName: share.company_name,
      lines: [`Commentaire : ${body}`],
      occurredAt: new Date().toISOString(),
    });
    if (share.owner_email) {
      await sendMail({
        to: share.owner_email,
        subject: `${author} a commenté ${realName}`,
        title: `Nouveau commentaire sur ${escapeHtml(realName)}`,
        html: `<p><strong>${escapeHtml(author)}</strong> (${escapeHtml(share.company_name)}) : ${escapeHtml(body)}</p>${button(`${publicUrl}/consultant?projet=${share.jarvi_project_id}`, 'Répondre')}`,
      }).catch((e) => console.error('[mail]', e.message));
    }
    publish(`share:${shareId}`, { type: 'comment', profileId });
    return { comments: await listComments(shareId, profileId) };
  });
}
