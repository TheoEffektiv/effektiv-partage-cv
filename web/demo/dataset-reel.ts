/**
 * Démonstration sur un instantané réel de Jarvi (fichier désigné par DEMO_SNAPSHOT, jamais versionné).
 * Aucun projet n'est partagé au départ : le consultant partage, invite un contact, puis passe dans l'espace client.
 * Emails et téléphones des candidats sont retirés à l'export.
 */
import snapshot from '@demo-snapshot';
import type { JarviField } from '../../server/src/jarvi';
import type { Contact, Dataset, Person, Stage, State } from './types';

interface Snapshot {
  exportedAt: string;
  consultant: { id: string; name: string };
  stages: Stage[];
  fields: JarviField[];
  defaultStageId: string;
  projects: { id: string; name: string; companyName: string; statusTitle: string; people: Person[] }[];
  contacts: Record<string, { profileId: string; name: string; email: string; jobTitle: string }[]>;
}
const snap = snapshot as unknown as Snapshot;

/** Contact ajouté aux projets sans contact rattaché dans Jarvi, pour pouvoir essayer l'espace client. */
const DEMO_CONTACT = { profileId: 'demo-contact', name: 'Contact client (démo)', email: 'contact.demo@client.exemple', jobTitle: 'Contact fictif : aucun contact rattaché au projet dans Jarvi' };

const exported = new Date(snap.exportedAt).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Europe/Paris' });

function initialState(): State {
  const contacts: Record<string, Contact[]> = {};
  for (const p of snap.projects) {
    const real = (snap.contacts[p.id] ?? []).filter((c) => c.email);
    contacts[p.id] = (real.length ? real : [DEMO_CONTACT]).map((c) => ({ ...c, invitedAt: null, lastSeenAt: null }));
  }
  return {
    projects: snap.projects.map((p) => ({ ...p, people: p.people.map((x) => ({ ...x, data: structuredClone(x.data) })) })),
    contacts,
    shares: new Map(),
    feedback: new Map(),
    comments: new Map(),
    activity: [],
    seq: 1,
  };
}

export const dataset: Dataset = {
  label: `Mon pipe Jarvi · instantané du ${exported} · page privée`,
  consultant: snap.consultant,
  stages: snap.stages,
  fields: snap.fields,
  defaultStageId: snap.defaultStageId,
  initialState,
};
