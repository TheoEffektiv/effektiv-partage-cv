import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fieldCatalog, fileAllowed, projectCandidate } from '../src/fields.ts';
import type { CandidateData } from '../src/jarvi.ts';

const catalog = fieldCatalog([
  { id: 'f-salary', name: 'Salaire', type: 'multiplechoice', order: 1 },
  { id: 'f-notes', name: 'Notes', type: 'richtext', order: 2 },
]);

const data: CandidateData = {
  firstName: 'Camille', lastName: 'Martin', headline: 'Développeuse',
  linkedinUrl: 'https://www.linkedin.com/in/camille', location: 'Lyon',
  emails: ['camille@example.com'], phones: ['0600000000'], skills: ['PHP'],
  positions: [], educations: [],
  files: [{ id: 'cv1', name: 'cv.pdf', mimeType: 'application/pdf' }, { id: 'doc2', name: 'synthese.docx', mimeType: 'application/msword' }],
  customFields: {
    'f-salary': { name: 'Salaire', type: 'multiplechoice', values: ['45/50'], numeric: null },
    'f-notes': { name: 'Notes', type: 'richtext', values: ['Note interne'], numeric: null },
  },
};
const row = { jarvi_profile_id: 'p1', stage_title: 'Envoyé au client', anon_number: 101, shared_since: '2026-12-14T10:00:00Z', data };
const all = catalog.map((f) => f.key);

test('ne renvoie que les champs cochés', () => {
  const out = projectCandidate(row, catalog, ['headline', 'cf:f-salary'], false);
  assert.equal(out.displayName, 'Camille Martin');
  assert.equal(out.headline, 'Développeuse');
  assert.deepEqual(out.fields.map((f) => f.label), ['Salaire']);
  assert.equal(out.location, undefined);
  assert.equal(out.emails, undefined);
  assert.equal(out.linkedinUrl, undefined);
  assert.equal(out.hasCv, false);
  assert.ok(!JSON.stringify(out).includes('Note interne'));
});

test('le mode anonyme masque nom, coordonnées, LinkedIn et documents même s’ils sont cochés', () => {
  const out = projectCandidate(row, catalog, all, true);
  const json = JSON.stringify(out);
  assert.equal(out.displayName, 'Candidat n° 101');
  for (const secret of ['Camille', 'Martin', 'camille@example.com', '0600000000', 'linkedin', 'cv.pdf']) assert.ok(!json.includes(secret), secret);
  assert.equal(out.hasCv, false);
  assert.equal(fileAllowed(data, 'cv1', catalog, all, true), false);
});

test('téléchargement : seul le CV coché est autorisé, les autres documents seulement si cochés', () => {
  assert.equal(fileAllowed(data, 'cv1', catalog, ['cv'], false), true);
  assert.equal(fileAllowed(data, 'doc2', catalog, ['cv'], false), false);
  assert.equal(fileAllowed(data, 'doc2', catalog, ['documents'], false), true);
  assert.equal(fileAllowed(data, 'inconnu', catalog, all, false), false);
});

test('les notes libres sont décochées par défaut', () => {
  assert.equal(catalog.find((f) => f.key === 'cf:f-notes')?.defaultOn, false);
  assert.equal(catalog.find((f) => f.key === 'contact')?.defaultOn, false);
});
