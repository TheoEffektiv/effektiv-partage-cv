import { config } from './config.js';
import { one, query, tx } from './db.js';
import { publish } from './events.js';
import * as jarvi from './jarvi.js';
import * as meta from './meta.js';
import { flushOutbox } from './history.js';
import { notifyNewProfiles, sendDailyDigests } from './notify.js';

/**
 * Synchronisation avec Jarvi, toutes les SYNC_INTERVAL_SECONDS (2 minutes par défaut) :
 *  1. état des projets partagés (archivé / stand-by → le client perd l'accès) et contacts rattachés ;
 *  2. pour les projets où un candidat a bougé depuis le dernier passage, rechargement des candidats visibles ;
 *  3. envoi vers Jarvi des retours clients en attente.
 * Le webhook Jarvi ne signale pas les changements de statut dans un projet : d'où cette vérification régulière,
 * légère (une seule requête quand rien n'a bougé).
 */

interface ShareRow {
  id: string;
  jarvi_project_id: string;
  stage_ids: string[];
  enabled: boolean;
  project_closed: boolean;
  last_synced_at: Date | null;
}

let running = false;

const isStale = (last: Date | null) => !last || Date.now() - new Date(last).getTime() > config.FULL_REFRESH_MINUTES * 60_000;

export async function syncShare(shareId: string): Promise<void> {
  const share = await one<ShareRow>('SELECT id, jarvi_project_id, stage_ids, enabled, project_closed, last_synced_at FROM shares WHERE id = $1', [shareId]);
  if (!share) return;
  const fetched = share.enabled && !share.project_closed ? await jarvi.fetchSharedCandidates(share.jarvi_project_id, share.stage_ids) : [];
  const hidden = new Set(
    (await query<{ jarvi_profile_id: string }>('SELECT jarvi_profile_id FROM share_hidden_profiles WHERE share_id = $1', [shareId])).map((r) => r.jarvi_profile_id),
  );
  const visible = fetched.filter((c) => !hidden.has(c.profileId));
  const titles = await Promise.all(visible.map((c) => meta.stageTitle(c.stageId)));
  // Profils jamais montrés à ce client : un profil qui sort puis revient n'est pas « nouveau ».
  const seen = new Set(
    (await query<{ jarvi_profile_id: string }>('SELECT jarvi_profile_id FROM anon_numbers WHERE share_id = $1', [shareId])).map((r) => r.jarvi_profile_id),
  );
  const newIds = visible.filter((c) => !seen.has(c.profileId)).map((c) => c.profileId);

  await tx(async (db) => {
    const ids = visible.map((c) => c.profileId);
    await db.query('DELETE FROM candidates WHERE share_id = $1 AND NOT (jarvi_profile_id = ANY($2::uuid[]))', [shareId, ids]);
    for (const [i, c] of visible.entries()) {
      const num = await db.query(
        `INSERT INTO anon_numbers (share_id, jarvi_profile_id, anon_number)
         VALUES ($1, $2, 100 + (SELECT count(*) + 1 FROM anon_numbers WHERE share_id = $1))
         ON CONFLICT (share_id, jarvi_profile_id) DO UPDATE SET anon_number = anon_numbers.anon_number
         RETURNING anon_number`,
        [shareId, c.profileId],
      );
      await db.query(
        `INSERT INTO candidates (share_id, jarvi_profile_id, stage_id, stage_title, anon_number, data)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (share_id, jarvi_profile_id) DO UPDATE
           SET stage_id = EXCLUDED.stage_id, stage_title = EXCLUDED.stage_title, data = EXCLUDED.data, synced_at = now()`,
        [shareId, c.profileId, c.stageId, titles[i], num.rows[0].anon_number, JSON.stringify(c.data)],
      );
    }
    await db.query('UPDATE shares SET last_synced_at = now() WHERE id = $1', [shareId]);
  });
  publish(`share:${shareId}`, { type: 'candidates' });
  await notifyNewProfiles(shareId, newIds).catch((e) => console.error('[notify]', (e as Error).message));
}

async function syncContacts(shares: { id: string; jarvi_project_id: string }[]): Promise<void> {
  const byProject = await jarvi.fetchProjectContacts(shares.map((s) => s.jarvi_project_id));
  for (const share of shares) {
    const contacts = (byProject.get(share.jarvi_project_id) ?? []).filter((c) => c.email);
    await tx(async (db) => {
      for (const c of contacts) {
        await db.query(
          `INSERT INTO share_contacts (share_id, jarvi_profile_id, email, name, job_title, attached)
           VALUES ($1, $2, $3, $4, $5, true)
           ON CONFLICT (share_id, jarvi_profile_id) DO UPDATE
             SET email = EXCLUDED.email, name = EXCLUDED.name, job_title = EXCLUDED.job_title, attached = true`,
          [share.id, c.profileId, c.email, c.name, c.jobTitle],
        );
      }
      // Un contact retiré du projet dans Jarvi perd l'accès.
      await db.query('UPDATE share_contacts SET attached = false WHERE share_id = $1 AND NOT (jarvi_profile_id = ANY($2::uuid[]))', [
        share.id, contacts.map((c) => c.profileId),
      ]);
    });
  }
}

export async function syncContactsOf(shareId: string): Promise<void> {
  const share = await one<{ id: string; jarvi_project_id: string }>('SELECT id, jarvi_project_id FROM shares WHERE id = $1', [shareId]);
  if (share) await syncContacts([share]);
}

export async function runSync(): Promise<void> {
  if (running || !config.JARVI_API_KEY) return;
  running = true;
  const startedAt = new Date().toISOString();
  try {
    const shares = await query<ShareRow>('SELECT id, jarvi_project_id, stage_ids, enabled, project_closed, last_synced_at FROM shares WHERE enabled');
    if (shares.length) {
      // 1. État des projets
      const projects = new Map((await jarvi.fetchProjects(shares.map((s) => s.jarvi_project_id))).map((p) => [p.id, p]));
      const reopened: string[] = [];
      for (const s of shares) {
        const p = projects.get(s.jarvi_project_id);
        const closed = !p || p.deleted || p.isClosed;
        if (closed !== s.project_closed) {
          await query('UPDATE shares SET project_closed = $2, updated_at = now() WHERE id = $1', [s.id, closed]);
          if (!closed) reopened.push(s.id);
          s.project_closed = closed;
          publish(`share:${s.id}`, { type: 'share' });
        }
        if (p) await query('UPDATE shares SET project_name = $2, company_name = $3 WHERE id = $1', [s.id, p.name, p.companyName]);
      }
      const open = shares.filter((s) => !s.project_closed);
      await syncContacts(open);

      // 2. Candidats
      const since = (await one<{ value: string }>(`SELECT value FROM sync_state WHERE key = 'candidates_since'`))?.value;
      const changed = since
        ? await jarvi.fetchChangedProjects(open.map((s) => s.jarvi_project_id), since)
        : new Set(open.map((s) => s.jarvi_project_id));
      for (const s of shares) {
        if (s.project_closed) {
          await query('DELETE FROM candidates WHERE share_id = $1', [s.id]);
        } else if (changed.has(s.jarvi_project_id) || reopened.includes(s.id) || isStale(s.last_synced_at)) {
          // isStale : relecture complète régulière, pour les fiches modifiées sans changement de statut (CV, rapport, salaire…).
          await syncShare(s.id);
        }
      }
    }
    await query(
      `INSERT INTO sync_state (key, value) VALUES ('candidates_since', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [startedAt],
    );
    // 3. Retours clients à écrire dans Jarvi
    await flushOutbox();
    // 4. Récapitulatif quotidien des consultants
    await sendDailyDigests().catch((e) => console.error('[digest]', (e as Error).message));
  } catch (err) {
    console.error('[sync] échec :', (err as Error).message);
  } finally {
    running = false;
  }
}

export function startSyncLoop(): void {
  const every = config.SYNC_INTERVAL_SECONDS * 1000;
  setTimeout(runSync, 5_000);
  setInterval(runSync, every).unref();
  console.log(`[sync] vérification de Jarvi toutes les ${config.SYNC_INTERVAL_SECONDS} secondes`);
}
