/**
 * Version de démonstration : un faux serveur, en mémoire dans le navigateur, qui répond comme la vraie plateforme.
 * Toutes les données sont fictives. Les écrans consultant et client sont ceux de la vraie application (web/src).
 * Le catalogue des informations visibles et la projection vers le client sont ceux du vrai serveur (server/src/fields.ts).
 */
import { defaultFields, fieldCatalog, fileAllowed, projectCandidate } from '../../server/src/fields';
import type { CandidateData, JarviField } from '../../server/src/jarvi';

// ---------- Référentiel ----------

const STAGES = [
  { id: 's-nc', title: 'Non contacté', group: 'En sourcing' },
  { id: 's-cand', title: 'Nouvelle candidature', group: 'En process' },
  { id: 's-sel', title: 'Selectionné', group: 'En process' },
  { id: 's-cont', title: 'Contacté', group: 'En process' },
  { id: 's-preq', title: 'Prequalif Tel/Mail', group: 'En process' },
  { id: 's-ent', title: 'Entretien', group: 'En process' },
  { id: 's-env', title: 'Envoyé au client', group: 'En process' },
  { id: 's-pres', title: 'Présentation', group: 'En process' },
  { id: 's-prop', title: 'Proposition', group: 'En process' },
  { id: 's-rec', title: 'Recruté', group: 'En process' },
  { id: 's-ref', title: 'Refusé', group: 'Autres' },
  { id: 's-ram', title: 'RAM', group: 'Autres' },
];
const stageTitle = (id: string) => STAGES.find((s) => s.id === id)?.title ?? '';
const following = (id: string) => {
  const i = STAGES.findIndex((s) => s.id === id);
  return STAGES.slice(i).filter((s) => s.group === STAGES[i].group).map((s) => s.id);
};

const FIELDS: JarviField[] = [
  { id: 'eval', name: 'Evaluation', type: 'rating', order: 1 },
  { id: 'tags', name: 'TAGS', type: 'multiplechoice', order: 2 },
  { id: 'sal', name: 'Salaire', type: 'multiplechoice', order: 3 },
  { id: 'lang', name: 'Langues', type: 'multiplechoice', order: 4 },
  { id: 'mob', name: 'Mobilité / Zone de recherche', type: 'multiplechoice', order: 5 },
  { id: 'notes', name: 'Notes', type: 'richtext', order: 6 },
  { id: 'dispo', name: "A l'écoute à partir du :", type: 'date', order: 7 },
  { id: 'rapport', name: 'Notes rapport de Mission', type: 'text', order: 8 },
];
const CATALOG = fieldCatalog(FIELDS);

const CONSULTANT = { id: 'u-consultant', name: 'Théo L.' };
const CLIENT_EMAIL = 'claire.dupont@client-exemple.fr';

// ---------- Candidats fictifs ----------

type Person = { id: string; stageId: string; data: CandidateData };
const iso = (daysAgo: number) => new Date(Date.now() - daysAgo * 86400_000).toISOString();
const inDays = (d: number) => new Date(Date.now() + d * 86400_000).toISOString().slice(0, 10);

function person(
  id: string, stageId: string, firstName: string, lastName: string, headline: string, location: string, years: number,
  extra: { tags: string[]; salary: string; langs: string[]; mob: string[]; dispo: string | null; rating: number; rapport: string; skills: string[]; school: string; degree: string },
): Person {
  return {
    id, stageId,
    data: {
      firstName, lastName, headline, location, experienceYears: years,
      linkedinUrl: `https://www.linkedin.com/in/${firstName}-${lastName}-exemple`.toLowerCase(),
      emails: [`${firstName}.${lastName}@exemple.fr`.toLowerCase()], phones: ['06 00 00 00 00'],
      skills: extra.skills,
      educations: [{ school: extra.school, degree: extra.degree, start: '2010-09-01', end: '2015-06-30' }],
      files: [{ id: `cv-${id}`, name: `CV ${firstName} ${lastName}.pdf`, mimeType: 'application/pdf' }],
      customFields: {
        eval: { name: 'Evaluation', type: 'rating', values: [String(extra.rating)], numeric: extra.rating },
        tags: { name: 'TAGS', type: 'multiplechoice', values: extra.tags, numeric: null },
        sal: { name: 'Salaire', type: 'multiplechoice', values: [extra.salary], numeric: null },
        lang: { name: 'Langues', type: 'multiplechoice', values: extra.langs, numeric: null },
        mob: { name: 'Mobilité / Zone de recherche', type: 'multiplechoice', values: extra.mob, numeric: null },
        ...(extra.dispo ? { dispo: { name: "A l'écoute à partir du :", type: 'date', values: [extra.dispo], numeric: null } } : {}),
        rapport: { name: 'Notes rapport de Mission', type: 'text', values: [extra.rapport], numeric: null },
      },
    },
  };
}

function initialState() {
  const dev: Person[] = [
    person('p1', 's-env', 'Camille', 'Martin', 'Développeuse Fullstack PHP / Symfony', 'Lyon', 9, {
      tags: ['DÉVELOPPEUR FULLSTACK'], salary: '45/50', langs: ['Anglais courant (B1/B2)'], mob: ['LYON', 'Télétravail partiel'], dispo: inDays(10), rating: 4,
      rapport: "Profil autonome et rigoureux, 9 ans d'expérience.\nTrès bonne culture qualité (tests, revues de code), intérêt marqué pour le DevOps.",
      skills: ['PHP', 'Symfony', 'Docker', 'GitLab CI'], school: 'INSA Lyon', degree: "Diplôme d'ingénieur informatique",
    }),
    person('p2', 's-pres', 'Hugo', 'Lefèvre', 'Lead développeur Node.js', 'Saint-Étienne', 12, {
      tags: ['LEAD DEV'], salary: '55/60', langs: ['Anglais bilingue'], mob: ['LYON 2 j/semaine'], dispo: inDays(60), rating: 5,
      rapport: 'Excellent entretien, encadre déjà une équipe de 4 développeurs.\nCherche un projet produit sur le long terme.',
      skills: ['Node.js', 'TypeScript', 'AWS', 'Kubernetes'], school: 'Université Jean Monnet', degree: 'Master informatique',
    }),
    person('p3', 's-env', 'Sarah', 'Benali', 'Développeuse React / DevOps', 'Grenoble', 7, {
      tags: ['DÉVELOPPEUR FRONT'], salary: '60/65', langs: ['Anglais courant (B1/B2)'], mob: ['FULL REMOTE'], dispo: null, rating: 3,
      rapport: 'Bonne technicienne, prétentions au-dessus de la fourchette.',
      skills: ['React', 'Terraform', 'Azure'], school: 'Grenoble INP', degree: "Diplôme d'ingénieur",
    }),
    person('p4', 's-env', 'Julien', 'Roux', 'Développeur backend Python', 'Lyon', 5, {
      tags: ['DÉVELOPPEUR BACKEND'], salary: '45/50', langs: ['Anglais courant (B1/B2)'], mob: ['LYON'], dispo: inDays(0), rating: 4,
      rapport: 'Solide sur le back, curieux, envie de monter en compétence sur le front.',
      skills: ['Python', 'Django', 'PostgreSQL'], school: 'Université Lyon 1', degree: 'Master MIAGE',
    }),
    person('p5', 's-ent', 'Inès', 'Moreau', 'Développeuse Fullstack Vue.js', 'Villeurbanne', 6, {
      tags: ['DÉVELOPPEUR FULLSTACK'], salary: '50/55', langs: ['Espagnol bilingue'], mob: ['LYON'], dispo: inDays(90), rating: 4,
      rapport: 'Parcours varié en agence puis en produit, très bonne communication.',
      skills: ['Vue.js', 'Laravel', 'MySQL'], school: 'Epitech Lyon', degree: 'Expert en technologies de l’information',
    }),
    person('p6', 's-preq', 'Mathieu', 'Garnier', 'Développeur Java / Spring', 'Lyon', 4, {
      tags: ['DÉVELOPPEUR BACKEND'], salary: '42/45', langs: ['Anglais scolaire'], mob: ['LYON'], dispo: inDays(30), rating: 3,
      rapport: 'Bon potentiel, à confirmer en entretien.',
      skills: ['Java', 'Spring Boot'], school: 'IUT Lyon 1', degree: 'Licence professionnelle',
    }),
  ];
  const compta: Person[] = [
    person('p7', 's-env', 'Nadia', 'Fontaine', 'Comptable confirmée en cabinet', 'Lyon', 8, {
      tags: ['COMPTABLE'], salary: '38/42', langs: ['Anglais scolaire'], mob: ['LYON', 'VILLEURBANNE'], dispo: inDays(45), rating: 4,
      rapport: 'Gère un portefeuille de 60 dossiers, autonome jusqu’au bilan.',
      skills: ['Bilans', 'Liasses fiscales', 'Sage'], school: 'IAE Lyon', degree: 'DSCG',
    }),
    person('p8', 's-cont', 'Antoine', 'Perrin', 'Comptable unique PME', 'Bourgoin-Jallieu', 6, {
      tags: ['COMPTABLE'], salary: '36/40', langs: ['Anglais courant (B1/B2)'], mob: ['NORD-ISÈRE'], dispo: null, rating: 3,
      rapport: 'Polyvalent, à l’aise avec la paie.', skills: ['Paie', 'Cegid'], school: 'Lycée La Martinière', degree: 'DCG',
    }),
  ];
  const projects = [
    { id: 'prj-dev', name: 'Développeur Fullstack Senior', companyName: 'Client Exemple A', statusTitle: 'En cours', people: dev },
    { id: 'prj-compta', name: 'Comptable confirmé(e)', companyName: 'Client Exemple B', statusTitle: 'En cours', people: compta },
    { id: 'prj-support', name: 'Chargé(e) de support technique', companyName: 'Client Exemple C', statusTitle: 'Standby ❓', people: [] as Person[] },
  ];
  const contacts: Record<string, { profileId: string; name: string; email: string; jobTitle: string; invitedAt: string | null; lastSeenAt: string | null }[]> = {
    'prj-dev': [
      { profileId: 'k1', name: 'Claire Dupont', email: CLIENT_EMAIL, jobTitle: 'Directrice technique', invitedAt: iso(3), lastSeenAt: iso(0.05) },
      { profileId: 'k2', name: 'Marc Lambert', email: 'marc.lambert@client-exemple.fr', jobTitle: 'Lead développeur', invitedAt: iso(3), lastSeenAt: iso(1) },
    ],
    'prj-compta': [{ profileId: 'k3', name: 'Sophie Arnaud', email: 'sophie.arnaud@client-exemple-b.fr', jobTitle: 'DAF', invitedAt: null, lastSeenAt: null }],
    'prj-support': [],
  };
  type Share = { id: string; projectId: string; enabled: boolean; anonymous: boolean; stageIds: string[]; fields: string[]; hidden: Set<string>; seen: Map<string, number>; since: Map<string, string>; lastSyncedAt: string };
  const shares = new Map<string, Share>();
  shares.set('prj-dev', {
    id: 'sh-dev', projectId: 'prj-dev', enabled: true, anonymous: false, stageIds: following('s-env'), fields: defaultFields(CATALOG),
    hidden: new Set(), seen: new Map([['p1', 101], ['p2', 102], ['p3', 103], ['p4', 104]]),
    since: new Map([['p1', iso(3)], ['p2', iso(3)], ['p3', iso(2)], ['p4', iso(1)]]), lastSyncedAt: iso(0.01),
  });
  type Fb = { contactId: string; rating: number | null; decision: 'validated' | 'meet' | 'refused' | null; refusalReason: string | null; meetingDate: string | null; availability: string | null; updatedAt: string };
  const feedback = new Map<string, Fb[]>([
    ['p1', [{ contactId: 'k2', rating: 4, decision: 'meet', refusalReason: null, meetingDate: null, availability: 'Jeudi ou vendredi matin', updatedAt: iso(1) }]],
    ['p2', [{ contactId: 'k1', rating: 5, decision: 'validated', refusalReason: null, meetingDate: null, availability: null, updatedAt: iso(0.2) },
            { contactId: 'k2', rating: 5, decision: 'validated', refusalReason: null, meetingDate: null, availability: null, updatedAt: iso(0.1) }]],
    ['p3', [{ contactId: 'k2', rating: 2, decision: 'refused', refusalReason: 'Salaire trop élevé', meetingDate: null, availability: null, updatedAt: iso(1.5) }]],
  ]);
  const comments = new Map<string, { id: string; authorKind: 'consultant' | 'client'; authorName: string; body: string; createdAt: string }[]>([
    ['p1', [
      { id: 'm1', authorKind: 'client', authorName: 'Marc Lambert', body: 'Bon niveau technique sur le CV, à rencontrer.', createdAt: iso(1) },
      { id: 'm2', authorKind: 'consultant', authorName: `${CONSULTANT.name} (Effektiv)`, body: 'Elle est disponible jeudi ou vendredi matin.', createdAt: iso(0.9) },
    ]],
  ]);
  const activity = [
    { projectId: 'prj-dev', profileId: 'p2', actor_name: 'Marc Lambert', summary: 'Décision : Validé · Note : 5/5 — Hugo Lefèvre', created_at: iso(0.1), kind: 'client' },
    { projectId: 'prj-dev', profileId: 'p2', actor_name: 'Claire Dupont', summary: 'Décision : Validé · Note : 5/5 — Hugo Lefèvre', created_at: iso(0.2), kind: 'client' },
    { projectId: 'prj-dev', profileId: 'p1', actor_name: 'Marc Lambert', summary: 'Décision : Souhaite le rencontrer · Disponibilités : Jeudi ou vendredi matin · Note : 4/5 — Camille Martin', created_at: iso(1), kind: 'client' },
  ];
  return { projects, contacts, shares, feedback, comments, activity, seq: 200 };
}

let db = initialState();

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
const fromConsultant = `"${CONSULTANT.name} – Effektiv" <recrutement@effektiv.fr>`;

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

/** Bouton de la démo : un candidat passe en « Envoyé au client » dans Jarvi. */
export function simulateJarviMove(): string {
  const prj = project('prj-dev');
  const share = db.shares.get('prj-dev')!;
  const next = prj.people.find((p) => !share.stageIds.includes(p.stageId));
  if (!next) return 'Tous les candidats du projet sont déjà dans un statut partagé.';
  next.stageId = 's-env';
  sync('prj-dev');
  return `${next.data.firstName} ${next.data.lastName} est passé(e) en « Envoyé au client » dans Jarvi : le profil apparaît chez le client.`;
}

export function resetDemo() {
  db = initialState();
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
      : { id: null, enabled: false, anonymous: false, stageIds: following('s-env'), fields: defaultFields(CATALOG), projectClosed: false, ownerName: null, lastSyncedAt: null },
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

// Espace client : Claire Dupont, contact du projet « Développeur Fullstack Senior »
const ME = { contactId: 'k1', name: 'Claire Dupont' };
const clientShares = () => [...db.shares.values()].filter((s) => s.enabled && db.contacts[s.projectId].some((c) => c.email === CLIENT_EMAIL && c.invitedAt));
on('GET', '/api/x/me', () => ({
  name: ME.name, email: CLIENT_EMAIL,
  shares: clientShares().map((s) => {
    const vis = visible(s.projectId);
    return {
      id: s.id, projectName: project(s.projectId).name, companyName: project(s.projectId).companyName, consultantName: CONSULTANT.name,
      waiting: vis.filter((p) => !(db.feedback.get(p.id) ?? []).some((f) => f.contactId === ME.contactId && f.decision)).length, total: vis.length,
    };
  }),
}));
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
    me: ME,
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
    if (p) return fileAllowed(p.data, m[2] === 'cv' ? `cv-${p.id}` : m[2], CATALOG, s.fields, s.anonymous);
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
