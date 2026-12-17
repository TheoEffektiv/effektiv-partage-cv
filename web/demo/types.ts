import type { CandidateData, JarviField } from '../../server/src/jarvi';

/** Données d'une démonstration : fictives (dataset-fictif.ts) ou instantané de Jarvi (dataset-reel.ts, jamais versionné). */
export type Stage = { id: string; title: string; group: string };
export type Person = { id: string; stageId: string; data: CandidateData };
export type Contact = { profileId: string; name: string; email: string; jobTitle: string; invitedAt: string | null; lastSeenAt: string | null };
export type Project = { id: string; name: string; companyName: string; statusTitle: string; people: Person[] };
export type Share = {
  id: string; projectId: string; enabled: boolean; anonymous: boolean; stageIds: string[]; fields: string[];
  hidden: Set<string>; seen: Map<string, number>; since: Map<string, string>; lastSyncedAt: string;
};
export type Fb = { contactId: string; rating: number | null; decision: 'validated' | 'meet' | 'refused' | null; refusalReason: string | null; meetingDate: string | null; availability: string | null; updatedAt: string };
export type Comment = { id: string; authorKind: 'consultant' | 'client'; authorName: string; body: string; createdAt: string };
export type Activity = { projectId: string; profileId: string; actor_name: string; summary: string; created_at: string; kind: string };
export type State = {
  projects: Project[];
  contacts: Record<string, Contact[]>;
  shares: Map<string, Share>;
  feedback: Map<string, Fb[]>;
  comments: Map<string, Comment[]>;
  activity: Activity[];
  seq: number;
};
export interface Dataset {
  /** Bandeau de la démonstration. */
  label: string;
  consultant: { id: string; name: string };
  stages: Stage[];
  fields: JarviField[];
  /** Premier statut partagé par défaut (« Envoyé au client »). */
  defaultStageId: string;
  /** Contact client simulé ; à défaut, le premier contact invité. */
  clientEmail?: string;
  initialState: () => State;
}
