import { config } from './config.js';

/**
 * Accès à l'API Jarvi (REST + GraphQL), clé privée dans l'en-tête X-API-KEY.
 * Le quota Jarvi est compté en temps d'exécution (5 min par heure glissante en semaine, 8 h – 19 h) :
 * on regroupe les lectures et on respecte Retry-After en cas de 429.
 */

export class JarviError extends Error {
  constructor(message: string, readonly status?: number, readonly retryAfterSeconds?: number) {
    super(message);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function request(path: string, init: RequestInit & { redirect?: RequestRedirect } = {}, attempt = 0): Promise<Response> {
  const res = await fetch(`${config.JARVI_API_URL}${path}`, {
    ...init,
    headers: { 'X-API-KEY': config.JARVI_API_KEY, 'content-type': 'application/json', ...(init.headers ?? {}) },
  });
  if (res.status === 429) {
    const retry = Number(res.headers.get('retry-after') ?? '60');
    if (attempt === 0 && retry <= 10) {
      await sleep(retry * 1000);
      return request(path, init, 1);
    }
    throw new JarviError('Quota Jarvi atteint', 429, retry);
  }
  if (res.status >= 500 && attempt < 2) {
    await sleep(1000 * (attempt + 1));
    return request(path, init, attempt + 1);
  }
  return res;
}

export async function gql<T = any>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const res = await request('/graphql', { method: 'POST', body: JSON.stringify({ query, variables }) });
  const body = (await res.json().catch(() => ({}))) as { data?: T; errors?: { message: string }[]; message?: string };
  if (!res.ok || body.errors?.length || !body.data) {
    const msg = body.errors?.map((e) => e.message).join(' ; ') || body.message || `HTTP ${res.status}`;
    throw new JarviError(`Jarvi : ${msg}`, res.status);
  }
  return body.data;
}

/** Renvoie l'adresse de téléchargement temporaire d'un fichier Jarvi. */
export async function fileDownloadUrl(fileId: string): Promise<string> {
  const res = await request(`/rest/v2/files?id=${encodeURIComponent(fileId)}`, { method: 'GET', redirect: 'manual' });
  const location = res.headers.get('location');
  if (res.status >= 300 && res.status < 400 && location) return location;
  throw new JarviError(`Fichier introuvable (HTTP ${res.status})`, res.status);
}

// ---------- Types normalisés ----------

export interface JarviStatus {
  id: string;
  title: string;
  parentId: string | null;
  isArchived: boolean;
  isRoot: boolean;
  isLeaf: boolean;
  order: number;
  isMadeForRecruitment: boolean;
}

export interface JarviUser {
  id: string;
  displayName: string;
  email: string;
}

export interface JarviProjectSummary {
  id: string;
  name: string;
  companyName: string;
  ownerId: string | null;
  ownerName: string;
  assigneeIds: string[];
  assigneeNames: string[];
  statusTitle: string;
  isArchived: boolean;
  /** Projet fermé pour le client : archivé, ou en stand-by si STANDBY_CLOSES_SHARE. */
  isClosed: boolean;
  updatedAt: string;
}

export interface JarviField {
  id: string;
  name: string;
  type: string;
  order: number;
}

export interface JarviContact {
  profileId: string;
  name: string;
  email: string | null;
  jobTitle: string;
}

export interface JarviAssociation {
  profileId: string;
  stageId: string;
  updatedAt: string;
}

/** Données d'un candidat telles que stockées localement ; la projection vers le client se fait dans fields.ts. */
export interface CandidateData {
  firstName: string;
  lastName: string;
  headline: string;
  linkedinUrl: string | null;
  location: string | null;
  emails: string[];
  phones: string[];
  skills: string[];
  /** Années d'expérience professionnelle, calculées à partir du parcours (périodes qui se chevauchent comptées une fois). */
  experienceYears: number | null;
  educations: { school: string; degree: string; start: string | null; end: string | null }[];
  files: { id: string; name: string; mimeType: string }[];
  customFields: Record<string, { name: string; type: string; values: string[]; numeric: number | null }>;
}

// ---------- Lectures ----------

export async function fetchStatuses(): Promise<JarviStatus[]> {
  const data = await gql<{ statuses: any[] }>(`query statuses {
    statuses(where: { targetedEntity: { _eq: profiles }, deletedAt: { _is_null: true }, isHidden: { _eq: false } }, order_by: { order: asc }) {
      id title parentId isArchived isRoot isLeaf order isMadeForRecruitment
    }
  }`);
  return data.statuses.map((s) => ({ ...s, order: Number(s.order ?? 0) }));
}

export async function fetchProjectStatusArchived(): Promise<Set<string>> {
  const data = await gql<{ statuses: { id: string }[] }>(`query projectStatuses {
    statuses(where: { targetedEntity: { _eq: projects }, isArchived: { _eq: true } }) { id }
  }`);
  return new Set(data.statuses.map((s) => s.id));
}

export async function fetchUsers(): Promise<JarviUser[]> {
  const data = await gql<{ users: any[] }>(`query users { users(where: { disabled: { _eq: false } }) { id displayName email } }`);
  return data.users.map((u) => ({ id: u.id, displayName: (u.displayName ?? '').trim(), email: String(u.email ?? '').toLowerCase() }));
}

export async function fetchProfileFields(): Promise<JarviField[]> {
  const data = await gql<{ fields: any[] }>(`query fields {
    fields(where: { targetedEntity: { _eq: profiles }, deletedAt: { _is_null: true }, isHidden: { _eq: false } }, order_by: { order: asc }) { id name type order }
  }`);
  return data.fields.map((f) => ({ id: f.id, name: f.name, type: f.type, order: Number(f.order ?? 0) }));
}

const PROJECT_SUMMARY = `id name updatedAt userId statusId
  status { title isArchived }
  company { name }
  user { displayName }
  users { user { id displayName } }`;

export const isStandbyTitle = (title: string) => /stand\s*-?\s*by/i.test(title);

function toProjectSummary(p: any): JarviProjectSummary {
  return {
    id: p.id,
    name: p.name ?? '',
    companyName: p.company?.name ?? '',
    ownerId: p.userId ?? null,
    ownerName: (p.user?.displayName ?? '').trim(),
    assigneeIds: (p.users ?? []).map((u: any) => u.user?.id).filter(Boolean),
    assigneeNames: (p.users ?? []).map((u: any) => (u.user?.displayName ?? '').trim()).filter(Boolean),
    statusTitle: p.status?.title ?? '',
    isArchived: Boolean(p.status?.isArchived),
    isClosed: Boolean(p.status?.isArchived) && !(isStandbyTitle(p.status?.title ?? '') && !config.STANDBY_CLOSES_SHARE),
    updatedAt: p.updatedAt,
  };
}

/** Projets de recrutement ouverts (non archivés ; les projets en stand-by en font partie sauf si STANDBY_CLOSES_SHARE). */
export async function fetchOpenProjects(): Promise<JarviProjectSummary[]> {
  const standby = config.STANDBY_CLOSES_SHARE ? '' : `, { status: { title: { _ilike: "%stand%by%" } } }`;
  const data = await gql<{ projects: any[] }>(`query openProjects {
    projects(
      where: { deletedAt: { _is_null: true }, isMadeForRecruitment: { _eq: true }, _or: [{ statusId: { _is_null: true } }, { status: { isArchived: { _eq: false } } }${standby}] }
      order_by: { updatedAt: desc }
      limit: 1500
    ) { ${PROJECT_SUMMARY} }
  }`);
  return data.projects.map(toProjectSummary);
}

export async function fetchProjects(ids: string[]): Promise<(JarviProjectSummary & { deleted: boolean })[]> {
  if (!ids.length) return [];
  const data = await gql<{ projects: any[] }>(
    `query projects($ids: [uuid!]!) { projects(where: { id: { _in: $ids } }) { ${PROJECT_SUMMARY} deletedAt } }`,
    { ids },
  );
  return data.projects.map((p) => ({ ...toProjectSummary(p), deleted: p.deletedAt != null }));
}

/** Candidats d'un projet (tous statuts) : sert à l'écran consultant. */
export async function fetchProjectCandidates(projectId: string): Promise<{ profileId: string; name: string; headline: string; stageId: string }[]> {
  const data = await gql<{ profiles_associations: any[] }>(
    `query projectCandidates($projectId: uuid!) {
      profiles_associations(
        where: { projectId: { _eq: $projectId }, associationType: { _eq: PROJECT_PROFILE }, deletedAt: { _is_null: true }, profile: { deletedAt: { _is_null: true } } }
        order_by: { updatedStatusAt: desc_nulls_last }
        limit: 1000
      ) { profileId statusId profile { firstName lastName headline } }
    }`,
    { projectId },
  );
  return data.profiles_associations.map((a) => ({
    profileId: a.profileId,
    name: `${a.profile?.firstName ?? ''} ${a.profile?.lastName ?? ''}`.trim(),
    headline: a.profile?.headline ?? '',
    stageId: a.statusId,
  }));
}

/** Contacts clients rattachés à des projets. */
export async function fetchProjectContacts(projectIds: string[]): Promise<Map<string, JarviContact[]>> {
  const result = new Map<string, JarviContact[]>();
  if (!projectIds.length) return result;
  const data = await gql<{ profiles_associations: any[] }>(
    `query projectContacts($ids: [uuid!]!) {
      profiles_associations(where: { projectId: { _in: $ids }, associationType: { _eq: PROJECT_CONTACT }, deletedAt: { _is_null: true }, profile: { deletedAt: { _is_null: true } } }) {
        projectId profileId
        profile { firstName lastName headline emailAddresses(where: { deletedAt: { _is_null: true } }) { email } lastPosition { title } }
      }
    }`,
    { ids: projectIds },
  );
  for (const a of data.profiles_associations) {
    const list = result.get(a.projectId) ?? [];
    list.push({
      profileId: a.profileId,
      name: `${a.profile?.firstName ?? ''} ${a.profile?.lastName ?? ''}`.trim(),
      email: a.profile?.emailAddresses?.[0]?.email?.toLowerCase() ?? null,
      jobTitle: a.profile?.lastPosition?.title ?? a.profile?.headline ?? '',
    });
    result.set(a.projectId, list);
  }
  return result;
}

/** Associations candidat ↔ projet modifiées depuis une date, pour savoir quels partages resynchroniser. */
export async function fetchChangedProjects(projectIds: string[], since: string): Promise<Set<string>> {
  if (!projectIds.length) return new Set();
  const data = await gql<{ a: { projectId: string }[]; p: { projectId: string }[] }>(
    `query changed($ids: [uuid!]!, $since: timestamptz!) {
      a: profiles_associations(where: { projectId: { _in: $ids }, updatedAt: { _gt: $since } }, distinct_on: projectId) { projectId }
      p: profiles_associations(where: { projectId: { _in: $ids }, associationType: { _eq: PROJECT_PROFILE }, deletedAt: { _is_null: true }, profile: { updatedAt: { _gt: $since } } }, distinct_on: projectId) { projectId }
    }`,
    { ids: projectIds, since },
  );
  return new Set([...data.a, ...data.p].map((r) => r.projectId));
}

const PROFILE_DETAILS = `
  id firstName lastName headline profileUrl publicIdentifier
  locations(where: { deletedAt: { _is_null: true } }, limit: 1) { location { formattedAddress } }
  emailAddresses(where: { deletedAt: { _is_null: true } }) { email }
  phoneNumbers(where: { deletedAt: { _is_null: true } }) { number }
  skills { name }
  positions(limit: 100) { startDate endDate }
  educations(order_by: { startDate: desc_nulls_last }, limit: 10) { schoolName degreeName fieldOfStudy startDate endDate }
  files(where: { deletedAt: { _is_null: true } }, order_by: { createdAt: desc }) { file { id name mimeType } }
  fieldsValues(where: { deletedAt: { _is_null: true } }) { fieldId value valueNumeric field { name type } fieldValue { name } location { formattedAddress } }
`;

function linkedinUrl(p: any): string | null {
  if (p.profileUrl && /linkedin\.com/i.test(p.profileUrl)) return p.profileUrl;
  if (p.publicIdentifier) return `https://www.linkedin.com/in/${p.publicIdentifier}`;
  return null;
}

/** Champs Jarvi qui ne doivent jamais pouvoir être montrés au client (notes internes d'entretien). */
const EXCLUDED_FIELD_NAMES = ['notes'];
export const normalizeFieldName = (name: string) => name.trim().replace(/\s*:\s*$/, '').toLowerCase();
export const isExcludedField = (name: string) => EXCLUDED_FIELD_NAMES.includes(normalizeFieldName(name));

/** Durée cumulée des expériences, en années entières ; un poste sans date de fin compte jusqu'à aujourd'hui. */
export function experienceYears(positions: { startDate?: string | null; endDate?: string | null }[], now = Date.now()): number | null {
  const ranges = positions
    .filter((x) => x.startDate)
    .map((x) => [new Date(x.startDate!).getTime(), Math.min(x.endDate ? new Date(x.endDate).getTime() : now, now)] as [number, number])
    .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a)
    .sort((x, y) => x[0] - y[0]);
  if (!ranges.length) return null;
  let total = 0;
  let [curStart, curEnd] = ranges[0];
  for (const [a, b] of ranges.slice(1)) {
    if (a <= curEnd) curEnd = Math.max(curEnd, b);
    else {
      total += curEnd - curStart;
      [curStart, curEnd] = [a, b];
    }
  }
  total += curEnd - curStart;
  return Math.floor(total / (365.25 * 24 * 3600 * 1000));
}

export function normalizeProfile(p: any): CandidateData {
  const customFields: CandidateData['customFields'] = {};
  for (const fv of p.fieldsValues ?? []) {
    // Champs internes jamais partagés : on ne les copie même pas dans la plateforme.
    if (isExcludedField(fv.field?.name ?? '')) continue;
    const entry = (customFields[fv.fieldId] ??= { name: fv.field?.name ?? '', type: fv.field?.type ?? '', values: [], numeric: null });
    const v = fv.fieldValue?.name ?? fv.location?.formattedAddress ?? fv.value;
    if (v != null && v !== '') entry.values.push(String(v));
    if (fv.valueNumeric != null) entry.numeric = Number(fv.valueNumeric);
  }
  const unique = (xs: string[]) => [...new Set(xs.filter(Boolean))];
  return {
    firstName: p.firstName ?? '',
    lastName: p.lastName ?? '',
    headline: p.headline ?? '',
    linkedinUrl: linkedinUrl(p),
    location: p.locations?.[0]?.location?.formattedAddress ?? null,
    emails: unique((p.emailAddresses ?? []).map((e: any) => String(e.email ?? '').toLowerCase())),
    phones: unique((p.phoneNumbers ?? []).map((n: any) => n.number)),
    skills: unique((p.skills ?? []).map((s: any) => s.name)),
    experienceYears: experienceYears(p.positions ?? []),
    educations: (p.educations ?? []).map((x: any) => ({
      school: x.schoolName ?? '',
      degree: [x.degreeName, x.fieldOfStudy].filter(Boolean).join(' – '),
      start: x.startDate,
      end: x.endDate,
    })),
    files: (p.files ?? []).map((f: any) => f.file).filter(Boolean).map((f: any) => ({ id: f.id, name: f.name ?? 'document', mimeType: f.mimeType ?? '' })),
    customFields,
  };
}

/** Candidats d'un projet dans les statuts donnés, avec le détail complet de leur fiche. */
export async function fetchSharedCandidates(projectId: string, stageIds: string[]): Promise<{ profileId: string; stageId: string; data: CandidateData }[]> {
  if (!stageIds.length) return [];
  const data = await gql<{ profiles_associations: any[] }>(
    `query sharedCandidates($projectId: uuid!, $stageIds: [uuid!]!) {
      profiles_associations(
        where: { projectId: { _eq: $projectId }, associationType: { _eq: PROJECT_PROFILE }, deletedAt: { _is_null: true }, statusId: { _in: $stageIds }, profile: { deletedAt: { _is_null: true } } }
        limit: 500
      ) { profileId statusId profile { ${PROFILE_DETAILS} } }
    }`,
    { projectId, stageIds },
  );
  return data.profiles_associations
    .filter((a) => a.profile)
    .map((a) => ({ profileId: a.profileId, stageId: a.statusId, data: normalizeProfile(a.profile) }));
}

// ---------- Écritures ----------

export async function fetchHistorySubtypes(): Promise<{ id: string; name: string }[]> {
  const data = await gql<{ historyentries_subtypes: { id: string; name: string }[] }>(
    `query subtypes { historyentries_subtypes(where: { deletedAt: { _is_null: true } }) { id name } }`,
  );
  return data.historyentries_subtypes;
}

export interface HistoryEntryInput {
  profileId: string;
  projectId: string;
  userId: string;
  subTypeId: string | null;
  html: string;
  occurredAt: string;
}

/** Ajoute une interaction dans l'historique du candidat, au nom du consultant propriétaire du partage. */
export async function createHistoryEntry(input: HistoryEntryInput): Promise<string> {
  const data = await gql<{ insert_historyentries_one: { id: string } }>(
    `mutation addEntry($object: historyentries_insert_input!) { insert_historyentries_one(object: $object) { id } }`,
    {
      object: {
        type: 'OTHER',
        subTypeId: input.subTypeId,
        profileId: input.profileId,
        projectId: input.projectId,
        senderUserId: input.userId,
        message: input.html,
        createdAt: input.occurredAt,
        isManuallyCreated: true,
      },
    },
  );
  return data.insert_historyentries_one.id;
}

// ---------- Envoi d'emails par Jarvi ----------

/** Fiche Jarvi (non supprimée) qui porte cette adresse email : Jarvi n'envoie un email qu'à une fiche. */
export async function findProfileIdByEmail(email: string): Promise<string | null> {
  const data = await gql<{ email_addresses: { profileId: string }[] }>(
    `query profileByEmail($e: String!) {
      email_addresses(where: { email: { _ilike: $e }, deletedAt: { _is_null: true }, profile: { deletedAt: { _is_null: true } } }, limit: 1) { profileId }
    }`,
    { e: email.replace(/[%_\\]/g, (c) => `\\${c}`) },
  );
  return data.email_addresses[0]?.profileId ?? null;
}

/**
 * Programme un email immédiat dans Jarvi : il part de la boîte mail que l'utilisateur Jarvi `senderUserId` a connectée
 * (Outlook), et apparaît dans l'historique de la fiche destinataire, comme un email envoyé depuis Jarvi.
 */
export async function sendEmail(input: {
  senderUserId: string;
  profileId: string;
  emailAddress: string;
  subject: string;
  html: string;
  projectId?: string | null;
  withSignature: boolean;
}): Promise<string> {
  const data = await gql<{ insert_messages_scheduled_one: { id: string } }>(
    `mutation sendEmail($object: messages_scheduled_insert_input!) { insert_messages_scheduled_one(object: $object) { id } }`,
    {
      object: {
        type: 'SEND_EMAIL',
        senderId: input.senderUserId,
        profileId: input.profileId,
        emailAddress: input.emailAddress,
        subject: input.subject,
        htmlMessage: input.html,
        projectId: input.projectId ?? null,
        withSignature: input.withSignature,
        isDraft: false,
        scheduledAt: new Date().toISOString(),
      },
    },
  );
  return data.insert_messages_scheduled_one.id;
}
