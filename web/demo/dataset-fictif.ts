/** Données fictives de la démonstration partageable. */
import { defaultFields, fieldCatalog } from '../../server/src/fields';
import type { JarviField } from '../../server/src/jarvi';
import type { Dataset, Fb, Person, Share, State } from './types';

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

function initialState(): State {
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
  const shares = new Map<string, Share>();
  shares.set('prj-dev', {
    id: 'sh-dev', projectId: 'prj-dev', enabled: true, anonymous: false, stageIds: following('s-env'), fields: defaultFields(CATALOG),
    hidden: new Set(), seen: new Map([['p1', 101], ['p2', 102], ['p3', 103], ['p4', 104]]),
    since: new Map([['p1', iso(3)], ['p2', iso(3)], ['p3', iso(2)], ['p4', iso(1)]]), lastSyncedAt: iso(0.01),
  });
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

export const dataset: Dataset = {
  label: 'Démonstration · données fictives',
  consultant: CONSULTANT,
  stages: STAGES,
  fields: FIELDS,
  defaultStageId: 's-env',
  clientEmail: CLIENT_EMAIL,
  initialState,
};
