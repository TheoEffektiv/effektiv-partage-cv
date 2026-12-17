/**
 * Version de démonstration : un faux serveur, en mémoire dans le navigateur, qui répond comme la vraie plateforme.
 * Toutes les données sont fictives. Les écrans consultant et client sont ceux de la vraie application (web/src).
 * Le catalogue des informations visibles et la projection vers le client sont ceux du vrai serveur (server/src/fields.ts).
 */
import { defaultFields, fieldCatalog, fileAllowed, projectCandidate } from '../../server/src/fields';
import { pickCv } from '../../server/src/fields';
import { dataset } from '@demo-dataset';
import type { Person } from './types';

// ---------- Référentiel ----------

const { stages: STAGES, fields: FIELDS, consultant: CONSULTANT, defaultStageId: DEFAULT_STAGE_ID } = dataset;
export const demoLabel = dataset.label;
const stageTitle = (id: string) => STAGES.find((s) => s.id === id)?.title ?? '';
const following = (id: string) => {
  const i = STAGES.findIndex((s) => s.id === id);
  return i < 0 ? [] : STAGES.slice(i).filter((s) => s.group === STAGES[i].group).map((s) => s.id);
};
const CATALOG = fieldCatalog(FIELDS);

let db = dataset.initialState();

// ---------- Emails simulés et notifications de la démo ----------

export interface DemoMail { from: string; to: string; subject: string; body: string; at: string }
export const mails: DemoMail[] = [];
type Listener = () => void;
const listeners = new Set<Listener>();
export const onDemoChange = (l: Listener) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const changed = () => listeners.forEach((l) => l());

function mail(m: Omit<DemoMail, 'at'>) {
  mails.unshift({ ...m, at: new Date().toISOString() });
  changed();
}
const fromConsultant = `${CONSULTANT.name}, depuis sa boîte mail (envoi par Jarvi)`;

// ---------- Faux temps réel ----------

const sources = new Set<FakeEventSource>();
class FakeEventSource {
  onmessage: ((m: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() {
    sources.add(this);
  }
  close() {
    sources.delete(this);
  }
}
const publish = (type: string) => setTimeout(() => sources.forEach((s) => s.onmessage?.({ data: JSON.stringify({ channel: 'demo', type }) })), 30);

// ---------- Logique (équivalent du serveur) ----------

const project = (id: string) => db.projects.find((p) => p.id === id)!;
const contactName = (id: string) => Object.values(db.contacts).flat().find((c) => c.profileId === id)?.name ?? '';
const DECISIONS: Record<string, string> = { validated: 'Validé', meet: 'Souhaite le rencontrer', refused: 'Refusé' };

function visible(projectId: string) {
  const share = db.shares.get(projectId);
  if (!share || !share.enabled) return [];
  return project(projectId).people.filter((p) => share.stageIds.includes(p.stageId) && !share.hidden.has(p.id));
}

/** Équivalent de syncShare : numérote les nouveaux profils et prévient les contacts invités. */
function sync(projectId: string) {
  const share = db.shares.get(projectId);
  if (!share) return;
  const fresh = visible(projectId).filter((p) => !share.seen.has(p.id));
  for (const p of fresh) {
    share.seen.set(p.id, 100 + share.seen.size + 1);
    share.since.set(p.id, new Date().toISOString());
  }
  share.lastSyncedAt = new Date().toISOString();
  const invited = db.contacts[projectId].filter((c) => c.invitedAt);
  if (fresh.length && invited.length) {
    const prj = project(projectId);
    const names = fresh.map((p) => (share.anonymous ? `Candidat n° ${share.seen.get(p.id)}` : `${p.data.firstName} ${p.data.lastName}`));
    for (const c of invited) {
      mail({
        from: fromConsultant, to: `${c.name} <${c.email}>`,
        subject: fresh.length === 1 ? `Un nouveau profil pour le poste « ${prj.name} »` : `${fresh.length} nouveaux profils pour le poste « ${prj.name} »`,
        body: `${CONSULTANT.name} vous a partagé ${fresh.length === 1 ? 'un nouveau profil' : `${fresh.length} nouveaux profils`} : ${names.join(', ')}.`,
      });
    }
  }
  publish('candidates');
}

function row(projectId: string, p: Person) {
  const share = db.shares.get(projectId)!;
  return { jarvi_profile_id: p.id, stage_title: stageTitle(p.stageId), anon_number: share.seen.get(p.id) ?? 0, shared_since: share.since.get(p.id) ?? new Date().toISOString(), data: p.data };
}

function feedbackViews(profileId: string, viewer: string | null) {
  return (db.feedback.get(profileId) ?? [])
    .slice()
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((f) => ({ ...f, contactName: contactName(f.contactId), isMe: f.contactId === viewer, decisionLabel: f.decision ? DECISIONS[f.decision] : null }));
}

function shareSummary(projectId: string) {
  const s = db.shares.get(projectId);
  if (!s) return null;
  const vis = visible(projectId);
  return {
    id: s.id, enabled: s.enabled,
    invited: db.contacts[projectId].filter((c) => c.invitedAt).length,
    candidates: vis.length,
    waiting: vis.filter((p) => !(db.feedback.get(p.id) ?? []).some((f) => f.decision)).length,
  };
}

function projectSummary(p: (typeof db.projects)[number]) {
  return {
    id: p.id, name: p.name, companyName: p.companyName, ownerId: CONSULTANT.id, ownerName: CONSULTANT.name,
    assigneeIds: [CONSULTANT.id], assigneeNames: [CONSULTANT.name], statusTitle: p.statusTitle,
    isArchived: false, isClosed: false, updatedAt: new Date().toISOString(), share: shareSummary(p.id),
  };
}

function addActivity(projectId: string, profileId: string | null, actor: string, summary: string, kind: 'client' | 'consultant') {
  db.activity.unshift({ projectId, profileId: profileId ?? '', actor_name: actor, summary, created_at: new Date().toISOString(), kind });
  publish('activity');
}

/** Récapitulatif du matin, tel que le recevrait le consultant. */
export function digestPreview(): string {
  const items = db.activity.filter((a) => a.kind === 'client');
  if (!items.length) return 'Aucun retour client depuis le dernier récapitulatif : pas d’email ce matin.';
  const byProject = new Map<string, typeof items>();
  for (const a of items) byProject.set(a.projectId, [...(byProject.get(a.projectId) ?? []), a]);
  return [...byProject.entries()]
    .map(([pid, list]) => `${project(pid).name} · ${project(pid).companyName}\n${list.map((a) => `• ${a.actor_name} : ${a.summary}`).join('\n')}`)
    .join('\n\n');
}

/** Bouton de la démo : un candidat d'un projet partagé passe dans le premier statut partagé, dans Jarvi. */
export function simulateJarviMove(): string {
  const shares = [...db.shares.values()].filter((s) => s.enabled);
  if (!shares.length) return "Partagez d'abord un projet dans l'espace consultant.";
  for (const share of shares) {
    const next = project(share.projectId).people.find((p) => !share.stageIds.includes(p.stageId));
    if (!next) continue;
    const target = share.stageIds.includes(DEFAULT_STAGE_ID) ? DEFAULT_STAGE_ID : share.stageIds[0];
    next.stageId = target;
    sync(share.projectId);
    return `${next.data.firstName} ${next.data.lastName} est passé(e) en « ${stageTitle(target)} » dans Jarvi : le profil apparaît chez le client.`;
  }
  return 'Tous les candidats des projets partagés sont déjà dans un statut partagé.';
}

export function resetDemo() {
  db = dataset.initialState();
  mails.length = 0;
  changed();
  publish('reset');
}

// ---------- Routeur ----------

type Req = { method: string; path: string; body: any };
const routes: [string, RegExp, (m: string[], r: Req) => unknown][] = [];
const on = (method: string, pattern: string, fn: (m: string[], r: Req) => unknown) =>
  routes.push([method, new RegExp(`^${pattern.replace(/:\w+/g, '([^/?]+)')}(?:\\?.*)?$`), fn]);

on('POST', '/api/auth/logout', () => ({ ok: true }));
on('GET', '/api/auth/session', () => ({ kind: null }));

// Espace consultant
on('GET', '/api/c/me', () => CONSULTANT);
on('GET', '/api/c/meta', () => ({ stages: STAGES, fields: CATALOG }));
on('GET', '/api/c/projects', () => db.projects.map(projectSummary));
on('GET', '/api/c/projects/:id', ([id]) => {
  const p = project(id);
  const s = db.shares.get(id);
  return {
    project: projectSummary(p),
    share: s
      ? { id: s.id, enabled: s.enabled, anonymous: s.anonymous, stageIds: s.stageIds, fields: s.fields, projectClosed: false, ownerName: CONSULTANT.name, lastSyncedAt: s.lastSyncedAt }
      : { id: null, enabled: false, anonymous: false, stageIds: following(DEFAULT_STAGE_ID), fields: defaultFields(CATALOG), projectClosed: false, ownerName: null, lastSyncedAt: null },
    candidates: p.people.map((c) => ({
      profileId: c.id, name: `${c.data.firstName} ${c.data.lastName}`, headline: c.data.headline, stageId: c.stageId, stageTitle: stageTitle(c.stageId),
      hidden: s?.hidden.has(c.id) ?? false, feedback: feedbackViews(c.id, null), comments: (db.comments.get(c.id) ?? []).length,
    })),
    contacts: db.contacts[id],
    activity: db.activity.filter((a) => a.projectId === id).slice(0, 30),
  };
});
on('PUT', '/api/c/projects/:id/share', ([id], { body }) => {
  const prev = db.shares.get(id);
  const share = prev ?? { id: `sh-${id}`, projectId: id, seen: new Map(), since: new Map(), lastSyncedAt: '' } as any;
  Object.assign(share, { enabled: body.enabled, anonymous: body.anonymous, stageIds: body.stageIds, fields: body.fields, hidden: new Set(body.hiddenProfileIds) });
  db.shares.set(id, share);
  sync(id);
  return { id: share.id };
});
on('POST', '/api/c/projects/:id/contacts/:cid/invite', ([id, cid]) => {
  const c = db.contacts[id].find((x) => x.profileId === cid)!;
  c.invitedAt = new Date().toISOString();
  mail({ from: fromConsultant, to: `${c.name} <${c.email}>`, subject: `Vos candidats pour le poste « ${project(id).name} »`, body: `${CONSULTANT.name}, de chez Effektiv, vous invite à découvrir les profils sélectionnés. Lien personnel valable 7 jours.` });
  addActivity(id, null, CONSULTANT.name, `a invité ${c.name}`, 'consultant');
  return { ok: true };
});
on('POST', '/api/c/projects/:id/contacts/:cid/revoke', ([id, cid]) => {
  const c = db.contacts[id].find((x) => x.profileId === cid)!;
  c.invitedAt = null;
  addActivity(id, null, CONSULTANT.name, `a retiré l'accès de ${c.name}`, 'consultant');
  return { ok: true };
});
on('GET', '/api/c/projects/:id/candidates/:pid', ([id, pid]) => {
  const s = db.shares.get(id);
  const p = project(id).people.find((x) => x.id === pid)!;
  const shown = s && visible(id).includes(p);
  return {
    preview: shown ? projectCandidate(row(id, p), CATALOG, s.fields, s.anonymous) : null,
    feedback: feedbackViews(pid, null),
    comments: db.comments.get(pid) ?? [],
  };
});
on('POST', '/api/c/projects/:id/candidates/:pid/comments', ([id, pid], { body }) => {
  const list = db.comments.get(pid) ?? [];
  list.push({ id: `m${++db.seq}`, authorKind: 'consultant', authorName: `${CONSULTANT.name} (Effektiv)`, body: body.body, createdAt: new Date().toISOString() });
  db.comments.set(pid, list);
  const s = db.shares.get(id)!;
  const p = project(id).people.find((x) => x.id === pid)!;
  const name = s.anonymous ? `Candidat n° ${s.seen.get(pid)}` : `${p.data.firstName} ${p.data.lastName}`;
  addActivity(id, pid, CONSULTANT.name, `a répondu sur ${name}`, 'consultant');
  for (const c of db.contacts[id].filter((x) => x.invitedAt)) {
    mail({ from: fromConsultant, to: `${c.name} <${c.email}>`, subject: `Nouveau message d'Effektiv sur ${name}`, body: `${CONSULTANT.name} : ${body.body}` });
  }
  publish('comment');
  return { ok: true };
});
on('GET', '/api/c/feed', () =>
  db.activity.slice(0, 50).map((a) => ({ actor_name: a.actor_name, summary: a.summary, created_at: a.created_at, project_name: project(a.projectId).name, jarvi_project_id: a.projectId })),
);

// Espace client : le contact client simulé. Données fictives : Claire Dupont ; instantané réel : le premier contact invité.
type Me = { contactId: string; name: string; email: string };
const NOBODY: Me = { contactId: '', name: 'Aucun contact invité', email: '' };
function currentMe(): Me {
  const all = [...db.shares.values()].filter((s) => s.enabled).flatMap((s) => db.contacts[s.projectId] ?? []).filter((c) => c.invitedAt);
  const c = (dataset.clientEmail && all.find((x) => x.email === dataset.clientEmail)) || all.sort((a, b) => String(a.invitedAt).localeCompare(String(b.invitedAt)))[0];
  return c ? { contactId: c.profileId, name: c.name, email: c.email } : NOBODY;
}
/** Nom affiché dans l'onglet « Espace client » de la démo. */
export const clientName = () => currentMe().name;
let ME: Me = NOBODY;
const clientShares = () => {
  ME = currentMe();
  return [...db.shares.values()].filter((s) => s.enabled && (db.contacts[s.projectId] ?? []).some((c) => c.email === ME.email && c.invitedAt));
};
on('GET', '/api/x/me', () => {
  const shares = clientShares();
  return {
  name: ME.name, email: ME.email,
  shares: shares.map((s) => {
    const vis = visible(s.projectId);
    return {
      id: s.id, projectName: project(s.projectId).name, companyName: project(s.projectId).companyName, consultantName: CONSULTANT.name,
      waiting: vis.filter((p) => !(db.feedback.get(p.id) ?? []).some((f) => f.decision)).length, total: vis.length,
    };
  }),
};
});
const byShareId = (sid: string) => {
  const s = clientShares().find((x) => x.id === sid);
  if (!s) throw Object.assign(new Error("Ce recrutement n'est plus accessible"), { status: 404 });
  return s;
};
on('GET', '/api/x/shares/:sid', ([sid]) => {
  const s = byShareId(sid);
  const prj = project(s.projectId);
  const rows = visible(s.projectId).map((p) => row(s.projectId, p)).sort((a, b) => String(b.shared_since).localeCompare(String(a.shared_since)));
  return {
    share: { id: s.id, projectName: prj.name, companyName: prj.companyName, consultantName: CONSULTANT.name, anonymous: s.anonymous },
    me: { contactId: ME.contactId, name: ME.name },
    colleagues: db.contacts[s.projectId].filter((c) => c.invitedAt && c.profileId !== ME.contactId).map((c) => c.name),
    candidates: rows.map((r) => {
      const { stage: _internal, ...c } = projectCandidate(r, CATALOG, s.fields, s.anonymous);
      return { ...c, feedback: feedbackViews(r.jarvi_profile_id, ME.contactId), comments: db.comments.get(r.jarvi_profile_id) ?? [] };
    }),
  };
});
on('PUT', '/api/x/shares/:sid/candidates/:pid/feedback', ([sid, pid], { body }) => {
  const s = byShareId(sid);
  const list = db.feedback.get(pid) ?? [];
  const before = list.find((f) => f.contactId === ME.contactId);
  const next = {
    contactId: ME.contactId, rating: body.rating, decision: body.decision,
    refusalReason: body.decision === 'refused' ? body.refusalReason : null,
    meetingDate: body.decision === 'meet' ? body.meetingDate : null,
    availability: body.decision === 'meet' ? body.availability : null,
    updatedAt: new Date().toISOString(),
  };
  db.feedback.set(pid, [...list.filter((f) => f.contactId !== ME.contactId), next]);
  const lines: string[] = [];
  if (next.decision !== (before?.decision ?? null)) lines.push(`Décision : ${next.decision ? DECISIONS[next.decision] : 'retirée'}`);
  if (next.refusalReason && next.refusalReason !== before?.refusalReason) lines.push(`Motif du refus : ${next.refusalReason}`);
  if (next.availability && next.availability !== before?.availability) lines.push(`Disponibilités : ${next.availability}`);
  if (next.rating !== (before?.rating ?? null)) lines.push(`Note : ${next.rating ? `${next.rating}/5` : 'retirée'}`);
  if (lines.length) {
    const p = project(s.projectId).people.find((x) => x.id === pid)!;
    addActivity(s.projectId, pid, ME.name, `${lines.join(' · ')} — ${p.data.firstName} ${p.data.lastName}`, 'client');
  }
  return { ok: true };
});
on('POST', '/api/x/shares/:sid/candidates/:pid/comments', ([sid, pid], { body }) => {
  const s = byShareId(sid);
  const list = db.comments.get(pid) ?? [];
  list.push({ id: `m${++db.seq}`, authorKind: 'client', authorName: ME.name, body: body.body, createdAt: new Date().toISOString() });
  db.comments.set(pid, list);
  const p = project(s.projectId).people.find((x) => x.id === pid)!;
  addActivity(s.projectId, pid, ME.name, `a commenté ${p.data.firstName} ${p.data.lastName} : « ${String(body.body).slice(0, 140)} »`, 'client');
  publish('comment');
  return { comments: list };
});

// Vérification du droit d'ouvrir un fichier (même règle que le serveur), utilisée par l'interception des liens.
export function canOpenFile(path: string): boolean {
  const m = /candidates\/([^/]+)\/files\/([^/?]+)/.exec(path);
  if (!m) return false;
  for (const [pid, s] of db.shares) {
    const p = project(pid).people.find((x) => x.id === m[1]);
    if (p) return fileAllowed(p.data, m[2] === 'cv' ? pickCv(p.data.files)?.id ?? '' : m[2], CATALOG, s.fields, s.anonymous);
  }
  return false;
}

// ---------- Branchement ----------

const realFetch = window.fetch.bind(window);
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname + input.search : input.url;
  if (!url.startsWith('/api/')) return realFetch(input, init);
  const method = (init?.method ?? 'GET').toUpperCase();
  const body = init?.body ? JSON.parse(String(init.body)) : undefined;
  await new Promise((r) => setTimeout(r, 120)); // petit délai, comme un vrai serveur
  for (const [m, re, fn] of routes) {
    const match = m === method ? re.exec(url) : null;
    if (!match) continue;
    try {
      const data = fn(match.slice(1), { method, path: url, body });
      return new Response(JSON.stringify(data ?? {}), { status: 200, headers: { 'content-type': 'application/json' } });
    } catch (e) {
      return new Response(JSON.stringify({ error: (e as Error).message }), { status: (e as { status?: number }).status ?? 500 });
    }
  }
  return new Response(JSON.stringify({ error: 'Indisponible dans la démonstration' }), { status: 404 });
};
(window as unknown as { EventSource: unknown }).EventSource = FakeEventSource;
