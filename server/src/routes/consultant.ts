import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { publicUrl } from '../config.js';
import { createMagicLink, INVITE_LINK_DAYS, requireKind, sessionOf } from '../auth.js';
import { one, query, tx } from '../db.js';
import { publish } from '../events.js';
import { defaultFields, fieldCatalog, fileAllowed, projectCandidate } from '../fields.js';
import * as jarvi from '../jarvi.js';
import { button, consultantSender, escapeHtml, sendMail } from '../mailer.js';
import * as meta from '../meta.js';
import { syncContactsOf, syncShare } from '../sync.js';
import { addActivity, listComments, listFeedback } from '../service.js';

let projectsCache: { at: number; value: jarvi.JarviProjectSummary[] } | null = null;
async function openProjects(force = false) {
  if (force || !projectsCache || Date.now() - projectsCache.at > 120_000) {
    projectsCache = { at: Date.now(), value: await jarvi.fetchOpenProjects() };
  }
  return projectsCache.value;
}

async function catalog() {
  return fieldCatalog(await meta.profileFields());
}

/** Statuts proposés par défaut lors d'un premier partage : « Envoyé au client » et tous les statuts qui le suivent. */
async function defaultStageIds(): Promise<string[]> {
  const { shareable } = await meta.stages();
  const first = shareable.find((s) => s.title.toLowerCase() === 'envoyé au client');
  return first ? meta.stageWithFollowing(shareable, first.id) : [];
}

const uuid = z.string().uuid();

export async function consultantRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireKind('consultant'));

  app.get('/api/c/me', async (req) => {
    const s = sessionOf(req);
    return { id: s.subject, name: s.displayName };
  });

  app.get('/api/c/meta', async () => {
    const { shareable } = await meta.stages();
    return { stages: shareable, fields: await catalog() };
  });

  app.get('/api/c/projects', async (req) => {
    const force = (req.query as any)?.refresh === '1';
    const projects = await openProjects(force);
    const shares = await query<{ jarvi_project_id: string; id: string; enabled: boolean; invited: number; candidates: number; waiting: number }>(`
      SELECT s.jarvi_project_id, s.id, s.enabled,
        (SELECT count(*)::int FROM share_contacts c WHERE c.share_id = s.id AND c.invited_at IS NOT NULL AND c.attached) AS invited,
        (SELECT count(*)::int FROM candidates k WHERE k.share_id = s.id) AS candidates,
        (SELECT count(*)::int FROM candidates k WHERE k.share_id = s.id
           AND NOT EXISTS (SELECT 1 FROM feedback f WHERE f.share_id = s.id AND f.jarvi_profile_id = k.jarvi_profile_id AND f.decision IS NOT NULL)) AS waiting
      FROM shares s`);
    const byProject = new Map(shares.map((s) => [s.jarvi_project_id, s]));
    return projects.map((p) => {
      const s = byProject.get(p.id);
      return { ...p, share: s ? { id: s.id, enabled: s.enabled, invited: s.invited, candidates: s.candidates, waiting: s.waiting } : null };
    });
  });

  app.get('/api/c/projects/:projectId', async (req, reply) => {
    const projectId = uuid.parse((req.params as any).projectId);
    const [project] = await jarvi.fetchProjects([projectId]);
    if (!project) return reply.code(404).send({ error: 'Projet introuvable' });
    const share = await one(`SELECT * FROM shares WHERE jarvi_project_id = $1`, [projectId]);
    const cat = await catalog();

    const all = await jarvi.fetchProjectCandidates(projectId);
    const stageTitles = (await meta.stages()).all;
    const hidden = share
      ? new Set((await query('SELECT jarvi_profile_id FROM share_hidden_profiles WHERE share_id = $1', [share.id])).map((r) => r.jarvi_profile_id))
      : new Set<string>();
    const feedback = share ? await listFeedback(share.id, null) : new Map();
    const commentCounts = share
      ? new Map((await query('SELECT jarvi_profile_id, count(*)::int AS n FROM comments WHERE share_id = $1 GROUP BY 1', [share.id])).map((r) => [r.jarvi_profile_id, r.n]))
      : new Map();

    let contacts: { profileId: string; name: string; email: string | null; jobTitle: string; invitedAt: string | null; lastSeenAt: string | null }[];
    if (share) {
      contacts = (await query(`SELECT * FROM share_contacts WHERE share_id = $1 AND attached ORDER BY name`, [share.id])).map((c) => ({
        profileId: c.jarvi_profile_id, name: c.name, email: c.email, jobTitle: c.job_title, invitedAt: c.invited_at, lastSeenAt: c.last_seen_at,
      }));
    } else {
      contacts = ((await jarvi.fetchProjectContacts([projectId])).get(projectId) ?? []).map((c) => ({ ...c, invitedAt: null, lastSeenAt: null }));
    }

    const activity = share
      ? await query(`SELECT actor_name, summary, created_at, jarvi_profile_id FROM activity WHERE share_id = $1 ORDER BY created_at DESC LIMIT 30`, [share.id])
      : [];

    return {
      project,
      share: share
        ? { id: share.id, enabled: share.enabled, anonymous: share.anonymous, stageIds: share.stage_ids, fields: share.fields, projectClosed: share.project_closed, ownerName: share.owner_name, lastSyncedAt: share.last_synced_at }
        : { id: null, enabled: false, anonymous: false, stageIds: await defaultStageIds(), fields: defaultFields(cat), projectClosed: project.isClosed, ownerName: null, lastSyncedAt: null },
      candidates: all.map((c) => ({
        ...c,
        stageTitle: stageTitles.get(c.stageId) ?? '',
        hidden: hidden.has(c.profileId),
        feedback: feedback.get(c.profileId) ?? [],
        comments: commentCounts.get(c.profileId) ?? 0,
      })),
      contacts,
      activity,
    };
  });

  const shareBody = z.object({
    enabled: z.boolean(),
    anonymous: z.boolean(),
    stageIds: z.array(uuid).max(50),
    fields: z.array(z.string().max(80)).max(100),
    hiddenProfileIds: z.array(uuid).max(2000),
  });

  app.put('/api/c/projects/:projectId/share', async (req, reply) => {
    const projectId = uuid.parse((req.params as any).projectId);
    const body = shareBody.parse(req.body);
    const s = sessionOf(req);
    const [project] = await jarvi.fetchProjects([projectId]);
    if (!project) return reply.code(404).send({ error: 'Projet introuvable' });
    const user = (await meta.users()).find((u) => u.id === s.subject);

    const shareId = await tx(async (db) => {
      const res = await db.query(
        `INSERT INTO shares (jarvi_project_id, project_name, company_name, owner_user_id, owner_name, owner_email, enabled, anonymous, stage_ids, fields, project_closed)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (jarvi_project_id) DO UPDATE SET
           project_name = EXCLUDED.project_name, company_name = EXCLUDED.company_name, enabled = EXCLUDED.enabled,
           anonymous = EXCLUDED.anonymous, stage_ids = EXCLUDED.stage_ids, fields = EXCLUDED.fields,
           project_closed = EXCLUDED.project_closed, updated_at = now()
         RETURNING id`,
        [projectId, project.name, project.companyName, s.subject, s.displayName, user?.email ?? '', body.enabled, body.anonymous, body.stageIds, body.fields, project.isClosed || project.deleted],
      );
      const id = res.rows[0].id as string;
      await db.query('DELETE FROM share_hidden_profiles WHERE share_id = $1', [id]);
      if (body.hiddenProfileIds.length) {
        await db.query('INSERT INTO share_hidden_profiles (share_id, jarvi_profile_id) SELECT $1, unnest($2::uuid[])', [id, body.hiddenProfileIds]);
      }
      return id;
    });
    await syncContactsOf(shareId);
    await syncShare(shareId);
    publish(`share:${shareId}`, { type: 'share' });
    return { id: shareId };
  });

  async function shareOf(projectId: string) {
    return one(`SELECT * FROM shares WHERE jarvi_project_id = $1`, [projectId]);
  }

  app.post('/api/c/projects/:projectId/contacts/:contactId/invite', async (req, reply) => {
    const projectId = uuid.parse((req.params as any).projectId);
    const contactId = uuid.parse((req.params as any).contactId);
    const share = await shareOf(projectId);
    if (!share) return reply.code(400).send({ error: "Enregistrez d'abord le partage du projet" });
    if (!share.enabled || share.project_closed) return reply.code(400).send({ error: 'Le partage est en pause ou le projet est fermé' });
    await syncContactsOf(share.id);
    const contact = await one(`SELECT * FROM share_contacts WHERE share_id = $1 AND jarvi_profile_id = $2 AND attached`, [share.id, contactId]);
    if (!contact) return reply.code(404).send({ error: "Ce contact n'est plus rattaché au projet dans Jarvi" });
    const s = sessionOf(req);
    const link = await createMagicLink('client', contact.email, INVITE_LINK_DAYS * 24 * 60);
    const firstName = (contact.name || '').split(' ')[0];
    await sendMail({
      to: contact.email,
      ...consultantSender(s.displayName, (await meta.users()).find((u) => u.id === s.subject)?.email ?? share.owner_email),
      jarvi: { senderUserId: s.subject, profileId: contact.jarvi_profile_id, projectId: share.jarvi_project_id },
      subject: `Vos candidats pour le poste « ${share.project_name} »`,
      title: `Bonjour ${escapeHtml(firstName)},`,
      html: `<p>${escapeHtml(s.displayName)}, de chez Effektiv, vous invite à découvrir les profils sélectionnés pour le poste <strong>${escapeHtml(share.project_name)}</strong>.</p>
<p>Vous pourrez consulter chaque profil, le noter, le commenter, nous dire si vous souhaitez le rencontrer, et voir les avis de vos collègues.</p>
${button(link, 'Voir les candidats')}
<p style="font-size:13px;color:#5C5A56">Ce lien personnel est valable ${INVITE_LINK_DAYS} jours. Ensuite, demandez un nouveau lien depuis la page de connexion avec votre adresse email.</p>`,
    });
    await query(`UPDATE share_contacts SET invited_at = now() WHERE id = $1`, [contact.id]);
    await addActivity(share, null, s.displayName, `a invité ${contact.name || contact.email}`, 'consultant');
    return { ok: true };
  });

  app.post('/api/c/projects/:projectId/contacts/:contactId/revoke', async (req, reply) => {
    const projectId = uuid.parse((req.params as any).projectId);
    const contactId = uuid.parse((req.params as any).contactId);
    const share = await shareOf(projectId);
    if (!share) return reply.code(404).send({ error: 'Partage introuvable' });
    const contact = await one(`UPDATE share_contacts SET invited_at = NULL WHERE share_id = $1 AND jarvi_profile_id = $2 RETURNING name, email`, [share.id, contactId]);
    if (contact) await addActivity(share, null, sessionOf(req).displayName, `a retiré l'accès de ${contact.name || contact.email}`, 'consultant');
    publish(`share:${share.id}`, { type: 'share' });
    return { ok: true };
  });

  /** Détail d'un candidat : aperçu exact de ce que voit le client, avis et échanges. */
  app.get('/api/c/projects/:projectId/candidates/:profileId', async (req, reply) => {
    const projectId = uuid.parse((req.params as any).projectId);
    const profileId = uuid.parse((req.params as any).profileId);
    const share = await shareOf(projectId);
    if (!share) return reply.code(404).send({ error: 'Projet non partagé' });
    const row = await one(`SELECT * FROM candidates WHERE share_id = $1 AND jarvi_profile_id = $2`, [share.id, profileId]);
    const cat = await catalog();
    return {
      preview: row ? projectCandidate(row, cat, share.fields, share.anonymous) : null,
      feedback: (await listFeedback(share.id, null)).get(profileId) ?? [],
      comments: await listComments(share.id, profileId),
    };
  });

  app.get('/api/c/projects/:projectId/candidates/:profileId/files/:fileId', async (req, reply) => {
    const { projectId, profileId, fileId } = z.object({ projectId: uuid, profileId: uuid, fileId: uuid }).parse(req.params);
    const share = await shareOf(projectId);
    const row = share && (await one(`SELECT data FROM candidates WHERE share_id = $1 AND jarvi_profile_id = $2`, [share.id, profileId]));
    if (!share || !row || !fileAllowed(row.data, fileId, await catalog(), share.fields, share.anonymous)) return reply.code(404).send({ error: 'Fichier non partagé' });
    return reply.redirect(await jarvi.fileDownloadUrl(fileId));
  });

  app.post('/api/c/projects/:projectId/candidates/:profileId/comments', async (req, reply) => {
    const projectId = uuid.parse((req.params as any).projectId);
    const profileId = uuid.parse((req.params as any).profileId);
    const { body } = z.object({ body: z.string().trim().min(1).max(4000) }).parse(req.body);
    const share = await shareOf(projectId);
    if (!share) return reply.code(404).send({ error: 'Projet non partagé' });
    const cand = await one(`SELECT data, anon_number FROM candidates WHERE share_id = $1 AND jarvi_profile_id = $2`, [share.id, profileId]);
    if (!cand) return reply.code(404).send({ error: "Ce candidat n'est pas visible chez le client" });
    const s = sessionOf(req);
    await query(`INSERT INTO comments (share_id, jarvi_profile_id, author_kind, author_id, author_name, body) VALUES ($1, $2, 'consultant', $3, $4, $5)`, [
      share.id, profileId, s.subject, `${s.displayName} (Effektiv)`, body,
    ]);
    const candidateName = share.anonymous ? `Candidat n° ${cand.anon_number}` : `${cand.data.firstName} ${cand.data.lastName}`;
    await addActivity(share, profileId, s.displayName, `a répondu sur ${candidateName}`, 'consultant');
    const contacts = await query(`SELECT email, jarvi_profile_id FROM share_contacts WHERE share_id = $1 AND attached AND invited_at IS NOT NULL`, [share.id]);
    const senderEmail = (await meta.users()).find((u) => u.id === s.subject)?.email ?? share.owner_email;
    for (const c of contacts) {
      await sendMail({
        to: c.email,
        ...consultantSender(s.displayName, senderEmail),
        jarvi: { senderUserId: s.subject, profileId: c.jarvi_profile_id, projectId: share.jarvi_project_id },
        subject: `Nouveau message d'Effektiv sur ${candidateName}`,
        title: `Nouveau message sur ${escapeHtml(candidateName)}`,
        html: `<p><strong>${escapeHtml(s.displayName)}</strong> : ${escapeHtml(body)}</p>${button(`${publicUrl}/client`, 'Voir la discussion')}`,
      }).catch((e) => console.error('[mail]', e.message));
    }
    return { ok: true };
  });

  /** Fil « retours clients en direct » de tous les partages du consultant. */
  app.get('/api/c/feed', async (req) => {
    const s = sessionOf(req);
    return query(
      `SELECT a.actor_name, a.summary, a.created_at, s.project_name, s.jarvi_project_id
       FROM activity a JOIN shares s ON s.id = a.share_id
       WHERE s.owner_user_id = $1 ORDER BY a.created_at DESC LIMIT 50`,
      [s.subject],
    );
  });

}
