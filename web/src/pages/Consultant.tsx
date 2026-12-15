import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, debounce, nav, relative, stars, useLiveEvents } from '../api';
import { CandidateView, type Candidate, type Comment, type Feedback } from '../components/CandidateView';

interface Project {
  id: string;
  name: string;
  companyName: string;
  ownerId: string | null;
  ownerName: string;
  assigneeIds: string[];
  assigneeNames: string[];
  statusTitle: string;
  share: { id: string; enabled: boolean; invited: number; candidates: number; waiting: number } | null;
}
interface Stage { id: string; title: string; group: string }
interface FieldOption { key: string; label: string; hiddenWhenAnonymous: boolean }
interface ShareConfig { id: string | null; enabled: boolean; anonymous: boolean; stageIds: string[]; fields: string[]; projectClosed: boolean; ownerName: string | null; lastSyncedAt: string | null }
interface ProjectCandidate { profileId: string; name: string; headline: string; stageId: string; stageTitle: string; hidden: boolean; feedback: Feedback[]; comments: number }
interface Contact { profileId: string; name: string; email: string | null; jobTitle: string; invitedAt: string | null; lastSeenAt: string | null }
interface Detail {
  project: Project & { isArchived: boolean };
  share: ShareConfig;
  candidates: ProjectCandidate[];
  contacts: Contact[];
  activity: { actor_name: string; summary: string; created_at: string }[];
}

export function ConsultantApp() {
  const [me, setMe] = useState<{ id: string; name: string } | null>(null);
  const [meta, setMeta] = useState<{ stages: Stage[]; fields: FieldOption[] } | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [filter, setFilter] = useState<'mine' | 'shared' | 'all'>('mine');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>(new URLSearchParams(window.location.search).get('projet'));

  const loadProjects = useCallback((refresh = false) => api<Project[]>(`/api/c/projects${refresh ? '?refresh=1' : ''}`).then(setProjects), []);

  useEffect(() => {
    api('/api/c/me').then(setMe);
    api('/api/c/meta').then(setMeta);
    loadProjects();
  }, [loadProjects]);

  const reloadProjects = useMemo(() => debounce(() => loadProjects()), [loadProjects]);
  useLiveEvents(reloadProjects);

  const visible = projects.filter((p) => {
    if (filter === 'mine' && me && p.ownerId !== me.id && !p.assigneeIds.includes(me.id)) return false;
    if (filter === 'shared' && !p.share) return false;
    const q = search.trim().toLowerCase();
    return !q || `${p.name} ${p.companyName}`.toLowerCase().includes(q);
  });

  function select(id: string) {
    setSelected(id);
    window.history.replaceState(null, '', `/consultant?projet=${id}`);
  }

  async function logout() {
    await api('/api/auth/logout', { method: 'POST' });
    nav.home();
  }

  return (
    <>
      <header className="topbar">
        <img src={`${import.meta.env.BASE_URL}logo-effektiv.png`} alt="Effektiv" width={40} height={40} />
        <div className="brand">ESPACE CONSULTANT</div>
        <div className="grow" />
        <span className="small muted">{me?.name}</span>
        <button className="btn small" onClick={logout}>
          Se déconnecter
        </button>
      </header>
      <div className="layout">
        <nav className="sidebar" aria-label="Projets">
          <input className="input" placeholder="Rechercher un projet ou un client" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Rechercher" />
          <div className="row" role="group" aria-label="Filtrer les projets">
            {(
              [
                ['mine', 'Mes projets'],
                ['shared', 'Partagés'],
                ['all', 'Tous'],
              ] as const
            ).map(([k, label]) => (
              <button key={k} className={`chip dark ${filter === k ? 'on' : ''}`} onClick={() => setFilter(k)}>
                {label}
              </button>
            ))}
          </div>
          <div className="project-list">
            {visible.map((p) => (
              <button key={p.id} className={`project-btn ${selected === p.id ? 'active' : ''}`} onClick={() => select(p.id)}>
                <span className="name">{p.name}</span>
                <span className="meta">
                  {p.companyName || 'Sans client'} · {p.share ? (p.share.enabled ? `partagé · ${p.share.candidates} profil(s)` : 'partage en pause') : 'non partagé'}
                  {p.share && p.share.waiting > 0 ? ` · ${p.share.waiting} sans avis` : ''}
                </span>
              </button>
            ))}
            {!visible.length && <p className="small muted">Aucun projet ouvert ne correspond.</p>}
          </div>
          <button className="btn small" onClick={() => loadProjects(true)}>
            Actualiser depuis Jarvi
          </button>
        </nav>
        <main className="main">
          {selected && meta ? (
            <ProjectPanel key={selected} projectId={selected} meta={meta} onSaved={() => loadProjects()} />
          ) : (
            <div className="card">
              <h2>Choisissez un projet</h2>
              <p className="muted">Sélectionnez à gauche le projet de recrutement à partager avec votre client.</p>
            </div>
          )}
          <Feed />
        </main>
      </div>
    </>
  );
}

function ProjectPanel({ projectId, meta, onSaved }: { projectId: string; meta: { stages: Stage[]; fields: FieldOption[] }; onSaved: () => void }) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [draft, setDraft] = useState<{ enabled: boolean; anonymous: boolean; stageIds: string[]; fields: string[]; hidden: string[] } | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await api<Detail>(`/api/c/projects/${projectId}`);
      setDetail(d);
      setError('');
      return d;
    } catch (e) {
      setError((e as Error).message);
      return null;
    }
  }, [projectId]);

  useEffect(() => {
    load().then((d) => {
      if (d) setDraft({ enabled: d.share.id ? d.share.enabled : true, anonymous: d.share.anonymous, stageIds: d.share.stageIds, fields: d.share.fields, hidden: d.candidates.filter((c) => c.hidden).map((c) => c.profileId) });
    });
  }, [load]);

  const liveReload = useMemo(() => debounce(() => load()), [load]);
  useLiveEvents(liveReload);

  if (error && !detail) return <div className="card error">{error}</div>;
  if (!detail || !draft) return <div className="card muted">Chargement du projet depuis Jarvi…</div>;

  const update = (patch: Partial<typeof draft>) => {
    setDraft({ ...draft, ...patch });
    setDirty(true);
    setMessage('');
  };
  const toggleIn = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  async function save() {
    setBusy(true);
    setError('');
    try {
      await api(`/api/c/projects/${projectId}/share`, {
        method: 'PUT',
        body: { enabled: draft!.enabled, anonymous: draft!.anonymous, stageIds: draft!.stageIds, fields: draft!.fields, hiddenProfileIds: draft!.hidden },
      });
      setDirty(false);
      setMessage('Partage enregistré : le client voit maintenant cette sélection.');
      await load();
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function contactAction(c: Contact, action: 'invite' | 'revoke') {
    setError('');
    try {
      await api(`/api/c/projects/${projectId}/contacts/${c.profileId}/${action}`, { method: 'POST' });
      setMessage(action === 'invite' ? `Invitation envoyée à ${c.name || c.email}.` : `Accès retiré pour ${c.name || c.email}.`);
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const groups = [...new Set(meta.stages.map((s) => s.group))];
  const countByStage = new Map<string, number>();
  for (const c of detail.candidates) countByStage.set(c.stageId, (countByStage.get(c.stageId) ?? 0) + 1);
  const sharedCandidates = detail.candidates.filter((c) => draft.stageIds.includes(c.stageId));
  const otherCandidates = detail.candidates.filter((c) => !draft.stageIds.includes(c.stageId));
  const visibleCount = sharedCandidates.filter((c) => !draft.hidden.includes(c.profileId)).length;
  const saved = Boolean(detail.share.id);

  return (
    <>
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <div className="grow">
          <div className="small muted">
            Client : <strong>{detail.project.companyName || '—'}</strong> · Statut Jarvi du projet : {detail.project.statusTitle || '—'}
            {detail.share.lastSyncedAt ? ` · synchronisé ${relative(detail.share.lastSyncedAt)}` : ''}
          </div>
          <h1 className="display" style={{ fontSize: 38, lineHeight: 1.05, marginTop: 4 }}>
            {detail.project.name}
          </h1>
        </div>
        <button className={`btn ${draft.enabled ? 'dark' : ''}`} onClick={() => update({ enabled: !draft.enabled })} aria-pressed={draft.enabled}>
          {draft.enabled ? '● Partage actif' : '○ Partage en pause'}
        </button>
      </div>

      {detail.share.projectClosed && <div className="notice">Ce projet est archivé ou en stand-by dans Jarvi : le client ne voit plus aucun profil.</div>}
      {error && <div className="notice error">{error}</div>}

      <div className="grid2">
        <section className="card">
          <h2>1. Statuts Jarvi partagés</h2>
          <p className="small muted" style={{ margin: '0 0 12px' }}>
            Les candidats qui arrivent dans ces statuts apparaissent automatiquement chez le client. Cocher un statut coche aussi ceux qui le suivent, pour qu’un candidat qui avance reste visible ; vous pouvez ensuite en décocher.
          </p>
          {groups.map((g) => (
            <div key={g} style={{ marginBottom: 10 }}>
              <div className="small muted" style={{ marginBottom: 6 }}>
                {g}
              </div>
              <div className="row" style={{ gap: 8 }}>
                {meta.stages
                  .filter((s) => s.group === g)
                  .map((s) => {
                    const on = draft.stageIds.includes(s.id);
                    return (
                      <button key={s.id} className={`chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => update({ stageIds: toggleStage(meta.stages, draft.stageIds, s.id) })}>
                        {on ? '✓' : '+'} {s.title} <span style={{ opacity: 0.75 }}>({countByStage.get(s.id) ?? 0})</span>
                      </button>
                    );
                  })}
              </div>
            </div>
          ))}
        </section>

        <section className="card">
          <h2>2. Informations visibles</h2>
          <p className="small muted" style={{ margin: '0 0 10px' }}>
            Choisissez ce que le client voit sur chaque fiche.
          </p>
          <label className="check" style={{ background: 'var(--red-soft)', padding: '10px 12px', borderRadius: 8, fontWeight: 600, marginBottom: 10 }}>
            <input type="checkbox" checked={draft.anonymous} onChange={() => update({ anonymous: !draft.anonymous })} />
            Mode anonyme : nom remplacé par un numéro, CV d'origine, LinkedIn et coordonnées masqués
          </label>
          <div className="fields-grid">
            {meta.fields.map((f) => {
              const locked = draft.anonymous && f.hiddenWhenAnonymous;
              return (
                <label key={f.key} className="check" style={locked ? { color: '#8a8782' } : undefined}>
                  <input type="checkbox" disabled={locked} checked={!locked && draft.fields.includes(f.key)} onChange={() => update({ fields: toggleIn(draft.fields, f.key) })} />
                  {f.label}
                </label>
              );
            })}
          </div>
          {draft.anonymous && <p className="small muted">Pensez à vérifier que vos notes ne contiennent pas le nom du candidat.</p>}
        </section>
      </div>

      <section className="card">
        <div className="row" style={{ marginBottom: 10 }}>
          <h2 style={{ margin: 0 }}>3. Profils partagés</h2>
          <span className="small muted">
            {visibleCount} profil(s) visible(s) chez le client · décochez un profil pour le masquer
          </span>
        </div>
        <div className="table-wrap">
          <table className="list">
            <thead>
              <tr>
                <th>Visible</th>
                <th>Candidat</th>
                <th>Statut Jarvi</th>
                <th>Avis du client</th>
                <th>Échanges</th>
              </tr>
            </thead>
            <tbody>
              {sharedCandidates.map((c) => (
                <CandidateRow key={c.profileId} c={c} shared hidden={draft.hidden.includes(c.profileId)} onToggle={() => update({ hidden: toggleIn(draft.hidden, c.profileId) })} onOpen={() => setOpen(c.profileId)} canOpen={saved} />
              ))}
              {!sharedCandidates.length && (
                <tr>
                  <td colSpan={5} className="muted">
                    Aucun candidat dans les statuts partagés pour l'instant.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {otherCandidates.length > 0 && (
          <details style={{ marginTop: 12 }}>
            <summary className="small muted" style={{ cursor: 'pointer' }}>
              {otherCandidates.length} autre(s) candidat(s) du projet dans des statuts non partagés (non visibles chez le client)
            </summary>
            <div className="table-wrap">
              <table className="list">
                <tbody>
                  {otherCandidates.map((c) => (
                    <CandidateRow key={c.profileId} c={c} shared={false} hidden onToggle={() => undefined} onOpen={() => undefined} canOpen={false} />
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}
      </section>

      <div className="grid2">
        <section className="card">
          <h2>4. Clients invités</h2>
          <p className="small muted" style={{ margin: '0 0 10px' }}>
            Contacts rattachés au projet dans Jarvi. L'invitation part à votre nom, avec un lien de connexion personnel ; les réponses arrivent dans votre boîte. Ensuite, chaque nouveau profil partagé leur est signalé par email.
          </p>
          {detail.contacts.map((c) => (
            <div key={c.profileId} className="row" style={{ padding: '10px 0', borderBottom: '1px solid var(--line-soft)' }}>
              <div className="grow">
                <strong>{c.name || c.email}</strong>
                <div className="small muted">
                  {[c.jobTitle, c.email ?? 'pas d’email dans Jarvi'].filter(Boolean).join(' · ')}
                  {c.invitedAt ? ` · invité ${relative(c.invitedAt)}` : ''}
                  {c.lastSeenAt ? ` · dernière visite ${relative(c.lastSeenAt)}` : ''}
                </div>
              </div>
              {c.invitedAt ? (
                <>
                  <button className="btn small" onClick={() => contactAction(c, 'invite')} disabled={!saved || dirty}>
                    Renvoyer le lien
                  </button>
                  <button className="btn small" onClick={() => contactAction(c, 'revoke')}>
                    Retirer l'accès
                  </button>
                </>
              ) : (
                <button className="btn small primary" onClick={() => contactAction(c, 'invite')} disabled={!saved || dirty || !c.email || !draft.enabled}>
                  Inviter par email
                </button>
              )}
            </div>
          ))}
          {!detail.contacts.length && (
            <p className="notice">
              Aucun contact client n'est rattaché à ce projet dans Jarvi. Ajoutez le ou les contacts au projet dans Jarvi : ils apparaîtront ici au
              prochain rafraîchissement.
            </p>
          )}
          {(!saved || dirty) && detail.contacts.length > 0 && <p className="small muted">Enregistrez le partage avant d'inviter vos contacts.</p>}
        </section>

        <section className="card">
          <h2>Activité sur ce projet</h2>
          {detail.activity.map((a, i) => (
            <div key={i} className="feed-item">
              <span className="dot" />
              <div>
                <strong>{a.actor_name}</strong> {a.summary}
                <div className="small muted">{relative(a.created_at)}</div>
              </div>
            </div>
          ))}
          {!detail.activity.length && <p className="small muted">Aucune activité pour l'instant.</p>}
        </section>
      </div>

      {(dirty || message) && (
        <div className="save-bar">
          <span className="grow">{dirty ? 'Modifications non enregistrées' : message}</span>
          {dirty && (
            <button className="btn primary" onClick={save} disabled={busy}>
              {busy ? 'Enregistrement…' : saved ? 'Enregistrer' : 'Enregistrer et activer le partage'}
            </button>
          )}
        </div>
      )}
      {!dirty && !saved && (
        <div className="save-bar">
          <span className="grow">Ce projet n'est pas encore partagé.</span>
          <button className="btn primary" onClick={save} disabled={busy}>
            {busy ? 'Enregistrement…' : 'Activer le partage avec ces réglages'}
          </button>
        </div>
      )}

      {open && <CandidateDrawer projectId={projectId} profileId={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function feedbackSummary(feedback: Feedback[]) {
  if (!feedback.length) return <span className="badge waiting">En attente</span>;
  return (
    <div className="stack" style={{ gap: 4 }}>
      {feedback.map((f) => (
        <div key={f.contactId} className="small">
          {f.decision ? <span className={`badge ${f.decision}`}>{f.decisionLabel}</span> : <span className="badge">Sans décision</span>}{' '}
          <span style={{ color: 'var(--red)' }}>{stars(f.rating)}</span> <span className="muted">{f.contactName}</span>
        </div>
      ))}
    </div>
  );
}

function CandidateRow({ c, shared, hidden, onToggle, onOpen, canOpen }: { c: ProjectCandidate; shared: boolean; hidden: boolean; onToggle: () => void; onOpen: () => void; canOpen: boolean }) {
  return (
    <tr className={shared && !hidden ? '' : 'off'}>
      <td>
        <input type="checkbox" className="check" aria-label={`Visible chez le client : ${c.name}`} disabled={!shared} checked={shared && !hidden} onChange={onToggle} style={{ width: 18, height: 18, accentColor: 'var(--red)' }} />
      </td>
      <td>
        {canOpen && !hidden ? (
          <button className="linkish" onClick={onOpen}>
            {c.name}
          </button>
        ) : (
          <strong>{c.name}</strong>
        )}
        <div className="small muted clamp2">{c.headline}</div>
      </td>
      <td>{c.stageTitle}</td>
      <td>{shared ? feedbackSummary(c.feedback) : '—'}</td>
      <td className="muted">{c.comments ? `${c.comments} message(s)` : '—'}</td>
    </tr>
  );
}

function CandidateDrawer({ projectId, profileId, onClose }: { projectId: string; profileId: string; onClose: () => void }) {
  const [data, setData] = useState<{ preview: Candidate | null; feedback: Feedback[]; comments: Comment[] } | null>(null);
  const [reply, setReply] = useState('');
  const load = useCallback(() => api(`/api/c/projects/${projectId}/candidates/${profileId}`).then(setData), [projectId, profileId]);
  useEffect(() => {
    load();
  }, [load]);
  const live = useMemo(() => debounce(load), [load]);
  useLiveEvents(live);

  async function send() {
    if (!reply.trim()) return;
    await api(`/api/c/projects/${projectId}/candidates/${profileId}/comments`, { method: 'POST', body: { body: reply } });
    setReply('');
    load();
  }

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <div className="drawer" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Détail du candidat">
        <div className="row">
          <strong className="grow">Aperçu de ce que voit le client</strong>
          <button className="btn small" onClick={onClose}>
            Fermer
          </button>
        </div>
        {!data ? (
          <p className="muted">Chargement…</p>
        ) : data.preview ? (
          <div className="card">
            <CandidateView candidate={{ ...data.preview, feedback: data.feedback, comments: data.comments }} fileUrl={(id) => `/api/c/projects/${projectId}/candidates/${profileId}/files/${id}`} />
            <div className="divider">
              <label className="field">
                Répondre au client (visible par tous les contacts invités)
                <textarea rows={2} value={reply} onChange={(e) => setReply(e.target.value)} />
              </label>
              <div style={{ marginTop: 8 }}>
                <button className="btn primary" onClick={send} disabled={!reply.trim()}>
                  Envoyer
                </button>
              </div>
            </div>
          </div>
        ) : (
          <p className="notice">Ce profil n'est pas visible chez le client (enregistrez le partage ou vérifiez son statut).</p>
        )}
      </div>
    </div>
  );
}

function Feed() {
  const [items, setItems] = useState<{ actor_name: string; summary: string; created_at: string; project_name: string; jarvi_project_id: string }[]>([]);
  const load = useCallback(() => api('/api/c/feed').then(setItems), []);
  useEffect(() => {
    load();
  }, [load]);
  const live = useMemo(() => debounce(load), [load]);
  useLiveEvents(live);
  return (
    <section className="card">
      <h2>Retours clients en direct – tous mes partages</h2>
      {items.map((a, i) => (
        <div key={i} className="feed-item">
          <span className="dot" />
          <div>
            <strong>{a.actor_name}</strong> {a.summary}
            <div className="small muted">
              <a href={`/consultant?projet=${a.jarvi_project_id}`}>{a.project_name}</a> · {relative(a.created_at)}
            </div>
          </div>
        </div>
      ))}
      {!items.length && <p className="small muted">Les avis et commentaires de vos clients apparaîtront ici en temps réel.</p>}
    </section>
  );
}

/**
 * Cocher un statut qui devient le premier coché de son groupe coche aussi tous les statuts suivants du groupe
 * (un candidat qui avance reste visible chez le client). Le consultant peut ensuite en décocher.
 */
export function toggleStage(stages: Stage[], selected: string[], id: string): string[] {
  if (selected.includes(id)) return selected.filter((x) => x !== id);
  const start = stages.findIndex((s) => s.id === id);
  if (start < 0) return [...selected, id];
  const group = stages[start].group;
  const sameGroup = stages.filter((s) => s.group === group);
  const pos = sameGroup.findIndex((s) => s.id === id);
  const earlierSelected = sameGroup.slice(0, pos).some((s) => selected.includes(s.id));
  const add = earlierSelected ? [id] : sameGroup.slice(pos).map((s) => s.id);
  return [...new Set([...selected, ...add])];
}
