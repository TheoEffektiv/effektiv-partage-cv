import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fieldCatalog, fileAllowed, projectCandidate } from '../src/fields.ts';
import { experienceYears, type CandidateData } from '../src/jarvi.ts';

const catalog = fieldCatalog([
  { id: 'f-salary', name: 'Salaire', type: 'multiplechoice', order: 1 },
  { id: 'f-notes', name: 'Notes', type: 'richtext', order: 2 },
  { id: 'f-tags', name: 'TAGS', type: 'multiplechoice', order: 3 },
  { id: 'f-dispo', name: "A l'écoute à partir du :", type: 'date', order: 4 },
  { id: 'f-rapport', name: 'Notes rapport de Mission', type: 'text', order: 5 },
]);

const data: CandidateData = {
  firstName: 'Camille', lastName: 'Martin', headline: 'Développeuse',
  linkedinUrl: 'https://www.linkedin.com/in/camille', location: 'Lyon',
  emails: ['camille@example.com'], phones: ['0600000000'], skills: ['PHP'],
  experienceYears: 7, educations: [],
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

test('réglages par défaut : compétences, TAGS et coordonnées décochés ; « Notes » jamais proposé', () => {
  const byKey = new Map(catalog.map((f) => [f.key, f]));
  assert.equal(byKey.has('cf:f-notes'), false);
  assert.equal(byKey.get('skills')?.defaultOn, false);
  assert.equal(byKey.get('cf:f-tags')?.defaultOn, false);
  assert.equal(byKey.get('contact')?.defaultOn, false);
  assert.equal(byKey.get('experience')?.defaultOn, true);
  assert.equal(byKey.get('cf:f-rapport')?.defaultOn, true);
  assert.equal(byKey.get('cf:f-dispo')?.label, 'Disponibilité');
});

test('« Notes » reste invisible même si un ancien partage l’avait coché', () => {
  const out = projectCandidate(row, catalog, ['cf:f-notes'], false);
  assert.equal(out.fields.length, 0);
});

test("années d'expérience : périodes cumulées, chevauchements comptés une fois", () => {
  const now = Date.parse('2026-12-15');
  assert.equal(experienceYears([], now), null);
  assert.equal(experienceYears([{ startDate: '2016-01-01', endDate: '2019-01-01' }, { startDate: '2018-01-01', endDate: '2021-01-01' }], now), 5);
  assert.equal(experienceYears([{ startDate: '2016-01-01', endDate: '2018-01-01' }, { startDate: '2020-01-01', endDate: null }], now), 8);
  assert.equal(experienceYears([{ startDate: '2026-06-01', endDate: null }], now), 0);
});

test('seule une validation (ou une demande de rencontre) déclenche « Présentation Client »', async () => {
  const { isValidation } = await import('../src/routes/client.ts');
  assert.equal(isValidation('validated', null), true);
  assert.equal(isValidation('meet', null), true);
  assert.equal(isValidation('meet', 'refused'), true);
  assert.equal(isValidation('refused', null), false);
  assert.equal(isValidation('refused', 'validated'), false);
  assert.equal(isValidation('meet', 'validated'), false); // déjà validé : pas de seconde présentation
  assert.equal(isValidation(null, null), false);          // simple note
});

test('statuts suivants, heure de Paris et expéditeur au nom du consultant', async () => {
  const { stageWithFollowing } = await import('../src/meta.ts');
  const stages = [
    { id: 'a', title: 'Contacté', group: 'En process' },
    { id: 'x', title: 'Relancé', group: 'En sourcing' },
    { id: 'b', title: 'Envoyé au client', group: 'En process' },
    { id: 'c', title: 'Présentation', group: 'En process' },
    { id: 'r', title: 'Refusé', group: 'Autres' },
    { id: 'd', title: 'Recruté', group: 'En process' },
  ];
  assert.deepEqual(stageWithFollowing(stages, 'b'), ['b', 'c', 'd']);

  const { parisNow } = await import('../src/notify.ts');
  assert.deepEqual(parisNow(new Date('2026-12-15T07:30:00Z')), { date: '2026-12-15', hour: 8 });
  assert.deepEqual(parisNow(new Date('2026-07-01T22:30:00Z')), { date: '2026-07-02', hour: 0 });

  const { consultantSender } = await import('../src/mailer.ts');
  assert.deepEqual(consultantSender('Théo Lemardeley', 'theo@effektiv.fr'), {
    from: '"Théo Lemardeley – Effektiv" <recrutement@effektiv.fr>',
    replyTo: 'theo@effektiv.fr',
  });
});
