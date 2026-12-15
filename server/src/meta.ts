import * as jarvi from './jarvi.js';

/** Données de référence Jarvi (statuts, champs, utilisateurs), gardées en mémoire 10 minutes. */

const STATUS_LABELS: Record<string, string> = {
  'jarvis.statusesGroups.sourcing': 'En sourcing',
  'jarvis.statusesGroups.inprocess': 'En process',
  'jarvis.statuses.detecting': 'Détection',
  'jarvis.statuses.notContacted': 'Non contacté',
  'jarvis.statuses.contacted': 'Contacté',
  'jarvis.statuses.reminder1': 'Relancé 1',
  'jarvis.statuses.reminderMore': 'Relancé 2+',
  'jarvis.statuses.replied': 'Répondu',
  'jarvis.statuses.applicants': 'Nouvelle candidature',
  'jarvis.statuses.meeting': 'Entretien',
  'jarvis.statuses.hired': 'Recruté',
  'jarvis.statuses.rejected': 'Refusé (Jarvi)',
  'jarvis.statuses.snoozed': 'En pause',
};

export function statusLabel(title: string): string {
  if (STATUS_LABELS[title]) return STATUS_LABELS[title];
  if (title.startsWith('jarvis.')) {
    const last = title.split('.').pop() ?? title;
    return last.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());
  }
  return title;
}

export interface Stage {
  id: string;
  title: string;
  group: string;
}

interface Cache<T> { at: number; value: T }
const TTL = 10 * 60 * 1000;
let stagesCache: Cache<{ all: Map<string, string>; shareable: Stage[] }> | null = null;
let fieldsCache: Cache<jarvi.JarviField[]> | null = null;
let usersCache: Cache<jarvi.JarviUser[]> | null = null;
let subtypeCache: Cache<{ id: string; name: string }[]> | null = null;

const fresh = <T>(c: Cache<T> | null): c is Cache<T> => c !== null && Date.now() - c.at < TTL;

export async function stages() {
  if (!fresh(stagesCache)) {
    const list = await jarvi.fetchStatuses();
    const byId = new Map(list.map((s) => [s.id, s]));
    const all = new Map(list.map((s) => [s.id, statusLabel(s.title)]));
    const shareable = list
      .filter((s) => s.isMadeForRecruitment && !s.title.startsWith('jarvis.statusesGroups.'))
      .map((s) => ({ id: s.id, title: statusLabel(s.title), group: s.parentId ? statusLabel(byId.get(s.parentId)?.title ?? '') : 'Autres' }));
    stagesCache = { at: Date.now(), value: { all, shareable } };
  }
  return stagesCache.value;
}

/** Le statut donné et tous ceux qui le suivent dans le même groupe (ex. Envoyé au client → Présentation → Proposition → Recruté). */
export function stageWithFollowing(list: Stage[], id: string): string[] {
  const start = list.findIndex((s) => s.id === id);
  if (start < 0) return [];
  const group = list[start].group;
  return list.slice(start).filter((s) => s.group === group).map((s) => s.id);
}

export async function stageTitle(id: string): Promise<string> {
  return (await stages()).all.get(id) ?? '';
}

export async function profileFields(): Promise<jarvi.JarviField[]> {
  if (!fresh(fieldsCache)) fieldsCache = { at: Date.now(), value: await jarvi.fetchProfileFields() };
  return fieldsCache.value;
}

export async function users(): Promise<jarvi.JarviUser[]> {
  if (!fresh(usersCache)) usersCache = { at: Date.now(), value: await jarvi.fetchUsers() };
  return usersCache.value;
}

export async function historySubtypeId(name: string): Promise<string | null> {
  if (!fresh(subtypeCache)) subtypeCache = { at: Date.now(), value: await jarvi.fetchHistorySubtypes() };
  const wanted = name.trim().toLowerCase();
  return subtypeCache.value.find((t) => t.name.trim().toLowerCase() === wanted)?.id ?? null;
}
