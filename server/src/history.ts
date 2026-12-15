import { config } from './config.js';
import { query } from './db.js';
import { escapeHtml } from './mailer.js';
import * as jarvi from './jarvi.js';
import * as meta from './meta.js';

/**
 * Écriture des retours clients dans l'historique Jarvi du candidat.
 * Chaque retour passe par une file d'attente en base : s'il échoue (quota, panne), il est rejoué au passage suivant.
 */

export interface HistoryPayload {
  profileId: string;
  projectId: string;
  projectName: string;
  userId: string;          // consultant au nom duquel l'interaction est créée
  authorName: string;      // contact client
  companyName: string;
  lines: string[];         // texte brut, une ligne par élément
  /** 'validated' : le client vient de valider ou de demander à rencontrer → interaction « Présentation Client ». */
  kind?: 'validated' | 'other';
  occurredAt: string;
}

export async function enqueueHistory(payload: HistoryPayload): Promise<void> {
  await query('INSERT INTO jarvi_outbox (payload) VALUES ($1)', [JSON.stringify(payload)]);
  flushOutbox().catch(() => undefined);
}

function toHtml(p: HistoryPayload): string {
  const head = `<p><strong>Retour client – ${escapeHtml(p.authorName)}${p.companyName ? ` (${escapeHtml(p.companyName)})` : ''}</strong> · projet ${escapeHtml(p.projectName)}</p>`;
  return head + p.lines.map((l) => `<p>${escapeHtml(l)}</p>`).join('') + '<p><em>Via la plateforme de partage de profils Effektiv</em></p>';
}

/** Type d'interaction Jarvi selon le retour. Un ancien retour sans type précisé est classé « autre » (ne déclenche rien). */
export async function historySubtype(kind: 'validated' | 'other'): Promise<string | null> {
  return meta.historySubtypeId(kind === 'validated' ? config.JARVI_HISTORY_SUBTYPE_VALIDATED : config.JARVI_HISTORY_SUBTYPE_OTHER);
}

let flushing = false;

export async function flushOutbox(): Promise<void> {
  if (flushing || !config.JARVI_API_KEY || !config.JARVI_WRITE_ENABLED) return;
  flushing = true;
  try {
    const rows = await query<{ id: number; payload: HistoryPayload; attempts: number }>(
      `SELECT id, payload, attempts FROM jarvi_outbox WHERE done_at IS NULL AND attempts < 20 ORDER BY id LIMIT 50`,
    );
    if (!rows.length) return;
    for (const row of rows) {
      try {
        const subTypeId = await historySubtype(row.payload.kind ?? 'other');
        await jarvi.createHistoryEntry({
          profileId: row.payload.profileId,
          projectId: row.payload.projectId,
          userId: row.payload.userId,
          subTypeId,
          html: toHtml(row.payload),
          occurredAt: row.payload.occurredAt,
        });
        await query('UPDATE jarvi_outbox SET done_at = now(), attempts = attempts + 1, last_error = NULL WHERE id = $1', [row.id]);
      } catch (err) {
        await query('UPDATE jarvi_outbox SET attempts = attempts + 1, last_error = $2 WHERE id = $1', [row.id, (err as Error).message]);
        if (err instanceof jarvi.JarviError && err.status === 429) break;
      }
    }
  } finally {
    flushing = false;
  }
}
