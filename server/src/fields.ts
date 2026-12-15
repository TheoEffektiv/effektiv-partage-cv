import { isExcludedField, normalizeFieldName, type CandidateData, type JarviField } from './jarvi.js';

/**
 * Catalogue des informations qu'un consultant peut choisir de montrer au client,
 * et projection d'une fiche candidat en ne gardant QUE ce qui est autorisé.
 * Rien d'autre que le résultat de projectCandidate() ne doit être envoyé à un client.
 */

export interface FieldOption {
  key: string;
  label: string;
  defaultOn: boolean;
  hiddenWhenAnonymous: boolean;
}

const STANDARD: FieldOption[] = [
  { key: 'headline', label: 'Titre du profil', defaultOn: true, hiddenWhenAnonymous: false },
  { key: 'cv', label: "CV d'origine (fichier)", defaultOn: true, hiddenWhenAnonymous: true },
  { key: 'documents', label: 'Autres documents du profil', defaultOn: false, hiddenWhenAnonymous: true },
  { key: 'linkedin', label: 'Lien LinkedIn', defaultOn: true, hiddenWhenAnonymous: true },
  { key: 'location', label: 'Localisation', defaultOn: true, hiddenWhenAnonymous: false },
  { key: 'contact', label: 'Email et téléphone', defaultOn: false, hiddenWhenAnonymous: true },
  { key: 'skills', label: 'Compétences', defaultOn: false, hiddenWhenAnonymous: false },
  { key: 'experience', label: "Années d'expérience", defaultOn: true, hiddenWhenAnonymous: false },
  { key: 'educations', label: 'Formations', defaultOn: true, hiddenWhenAnonymous: false },
];

/** Nom affiché pour certains champs Jarvi (clé : nom Jarvi en minuscules, sans « : » final). */
const FIELD_LABELS: Record<string, string> = {
  "a l'écoute à partir du": 'Disponibilité',
};
/** Champs Jarvi décochés par défaut lors d'un nouveau partage. */
const DEFAULT_OFF = ['tags'];

export function fieldCatalog(customFields: JarviField[]): FieldOption[] {
  return [
    ...STANDARD,
    ...customFields
      .filter((f) => !isExcludedField(f.name))
      .map((f) => {
        const norm = normalizeFieldName(f.name);
        return {
          key: `cf:${f.id}`,
          label: FIELD_LABELS[norm] ?? f.name.replace(/\s*:\s*$/, ''),
          // Les textes libres peuvent contenir des informations internes : décochés par défaut.
          defaultOn: f.type !== 'richtext' && !DEFAULT_OFF.includes(norm),
          hiddenWhenAnonymous: false,
        };
      }),
  ];
}

export function defaultFields(catalog: FieldOption[]): string[] {
  return catalog.filter((f) => f.defaultOn).map((f) => f.key);
}

export function effectiveFields(catalog: FieldOption[], selected: string[], anonymous: boolean): Set<string> {
  const known = new Map(catalog.map((f) => [f.key, f]));
  return new Set(selected.filter((k) => known.has(k) && !(anonymous && known.get(k)!.hiddenWhenAnonymous)));
}

const CV_MIME = /pdf|msword|officedocument\.wordprocessing|opendocument\.text/i;

export function pickCv(files: CandidateData['files']): CandidateData['files'][number] | null {
  return files.find((f) => CV_MIME.test(f.mimeType) || /\.(pdf|docx?|odt)$/i.test(f.name)) ?? null;
}

export interface ProjectedCandidate {
  profileId: string;
  displayName: string;
  stage: string;
  sharedSince: string;
  headline?: string;
  location?: string | null;
  linkedinUrl?: string | null;
  emails?: string[];
  phones?: string[];
  skills?: string[];
  experienceYears?: number | null;
  educations?: CandidateData['educations'];
  hasCv: boolean;
  documents?: { id: string; name: string }[];
  fields: { key: string; label: string; type: string; values: string[]; numeric: number | null }[];
}

export function projectCandidate(
  row: { jarvi_profile_id: string; stage_title: string; anon_number: number; shared_since: string | Date; data: CandidateData },
  catalog: FieldOption[],
  selected: string[],
  anonymous: boolean,
): ProjectedCandidate {
  const allowed = effectiveFields(catalog, selected, anonymous);
  const d = row.data;
  const out: ProjectedCandidate = {
    profileId: row.jarvi_profile_id,
    displayName: anonymous ? `Candidat n° ${row.anon_number}` : `${d.firstName} ${d.lastName}`.trim(),
    stage: row.stage_title,
    sharedSince: new Date(row.shared_since).toISOString(),
    hasCv: allowed.has('cv') && pickCv(d.files) !== null,
    fields: [],
  };
  if (allowed.has('headline')) out.headline = d.headline;
  if (allowed.has('location')) out.location = d.location;
  if (allowed.has('linkedin')) out.linkedinUrl = d.linkedinUrl;
  if (allowed.has('contact')) {
    out.emails = d.emails;
    out.phones = d.phones;
  }
  if (allowed.has('skills')) out.skills = d.skills;
  if (allowed.has('experience')) out.experienceYears = d.experienceYears;
  if (allowed.has('educations')) out.educations = d.educations;
  if (allowed.has('documents')) {
    const cv = pickCv(d.files);
    out.documents = d.files.filter((f) => f.id !== cv?.id).map((f) => ({ id: f.id, name: f.name }));
  }
  for (const opt of catalog) {
    if (!opt.key.startsWith('cf:') || !allowed.has(opt.key)) continue;
    const v = d.customFields[opt.key.slice(3)];
    if (!v || (v.values.length === 0 && v.numeric === null)) continue;
    out.fields.push({ key: opt.key, label: opt.label, type: v.type, values: v.values, numeric: v.numeric });
  }
  return out;
}

/** Le client peut-il télécharger ce fichier ? */
export function fileAllowed(data: CandidateData, fileId: string, catalog: FieldOption[], selected: string[], anonymous: boolean): boolean {
  const allowed = effectiveFields(catalog, selected, anonymous);
  const cv = pickCv(data.files);
  if (cv?.id === fileId) return allowed.has('cv');
  return allowed.has('documents') && data.files.some((f) => f.id === fileId);
}
