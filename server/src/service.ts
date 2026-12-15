import { query } from './db.js';
import { publish } from './events.js';

export const DECISION_LABELS: Record<string, string> = {
  validated: 'Validé',
  meet: 'Souhaite le rencontrer',
  refused: 'Refusé',
};

export async function addActivity(
  share: { id: string; owner_user_id: string },
  profileId: string | null,
  actorName: string,
  summary: string,
  actorKind: 'client' | 'consultant' = 'client',
): Promise<void> {
  await query(`INSERT INTO activity (share_id, jarvi_profile_id, actor_name, summary, actor_kind) VALUES ($1, $2, $3, $4, $5)`, [
    share.id, profileId, actorName, summary, actorKind,
  ]);
  publish(`share:${share.id}`, { type: 'activity' });
  publish(`consultant:${share.owner_user_id}`, { type: 'activity' });
}

export interface FeedbackView {
  contactId: string;
  contactName: string;
  isMe: boolean;
  rating: number | null;
  decision: string | null;
  decisionLabel: string | null;
  refusalReason: string | null;
  meetingDate: string | null;
  availability: string | null;
  updatedAt: string;
}

/** Avis de tous les contacts d'un partage, regroupés par candidat. */
export async function listFeedback(shareId: string, viewerContactId: string | null): Promise<Map<string, FeedbackView[]>> {
  const rows = await query(
    `SELECT f.*, to_char(f.meeting_date, 'YYYY-MM-DD') AS meeting_day, c.name AS contact_name, c.email AS contact_email
     FROM feedback f JOIN share_contacts c ON c.id = f.contact_id
     WHERE f.share_id = $1 ORDER BY f.updated_at DESC`,
    [shareId],
  );
  const map = new Map<string, FeedbackView[]>();
  for (const r of rows) {
    const list = map.get(r.jarvi_profile_id) ?? [];
    list.push({
      contactId: r.contact_id,
      contactName: r.contact_name || r.contact_email,
      isMe: r.contact_id === viewerContactId,
      rating: r.rating,
      decision: r.decision,
      decisionLabel: r.decision ? DECISION_LABELS[r.decision] : null,
      refusalReason: r.refusal_reason,
      meetingDate: r.meeting_day,
      availability: r.availability,
      updatedAt: r.updated_at,
    });
    map.set(r.jarvi_profile_id, list);
  }
  return map;
}

export async function listComments(shareId: string, profileId: string) {
  return query(
    `SELECT id, author_kind AS "authorKind", author_name AS "authorName", body, created_at AS "createdAt"
     FROM comments WHERE share_id = $1 AND jarvi_profile_id = $2 ORDER BY created_at`,
    [shareId, profileId],
  );
}
