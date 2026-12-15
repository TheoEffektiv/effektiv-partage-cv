import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, debounce, nav, stars, useLiveEvents } from '../api';
import { CandidateView, teamDecision, type Candidate, type Feedback } from '../components/CandidateView';

interface Me { name: string; email: string; shares: { id: string; projectName: string; companyName: string; consultantName: string; waiting: number; total: number }[] }
interface ShareData {
  share: { id: string; projectName: string; companyName: string; consultantName: string; anonymous: boolean };
  me: { contactId: string; name: string };
  colleagues: string[];
  candidates: Candidate[];
}

const REFUSAL_REASONS = ['Salaire trop élevé', 'Compétences insuffisantes', 'Expérience insuffisante', 'Localisation', 'Disponibilité trop tardive', 'Profil déjà connu', 'Autre'];

export function ClientApp() {
  const [me, setMe] = useState<Me | null>(null);
  const [shareId, setShareId] = useState<string | null>(null);
  const [data, setData] = useState<ShareData | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [filter, setFilter] = useState('Tous');
  const [error, setError] = useState('');

  const loadMe = useCallback(() => api<Me>('/api/x/me').then((m) => {
    setMe(m);
    setShareId((cur) => (cur && m.shares.some((s) => s.id === cur) ? cur : m.shares[0]?.id ?? null));
  }), []);

  const loadShare = useCallback(async () => {
    if (!shareId) return;
    try {
      const d = await api<ShareData>(`/api/x/shares/${shareId}`);
      setData(d);
      setError('');
      setSelected((cur) => (cur && d.candidates.some((c) => c.profileId === cur) ? cur : d.candidates[0]?.profileId ?? null));
    } catch (e) {
      setError((e as Error).message);
      setData(null);
    }
  }, [shareId]);

  useEffect(() => {
    loadMe();
  }, [loadMe]);
  useEffect(() => {
    loadShare();
  }, [loadShare]);

  const live = useMemo(() => debounce(() => {
    loadMe();
    loadShare();
  }), [loadMe, loadShare]);
  useLiveEvents(live);

  async function logout() {
    await api('/api/auth/logout', { method: 'POST' });
    nav.home();
  }

  const myFeedback = (c: Candidate) => c.feedback.find((f) => f.isMe);
  // Filtres selon la décision commune du client (les statuts Jarvi d'Effektiv ne le concernent pas).
  const filters: { label: string; test: (c: Candidate) => boolean }[] = [
    { label: 'Tous', test: () => true },
    { label: 'À évaluer', test: (c) => !teamDecision(c) },
    { label: 'Validés', test: (c) => teamDecision(c)?.decision === 'validated' },
    { label: 'À rencontrer', test: (c) => teamDecision(c)?.decision === 'meet' },
    { label: 'Refusés', test: (c) => teamDecision(c)?.decision === 'refused' },
  ];
  const activeFilter = filters.find((f) => f.label === filter) ?? filters[0];
  const list = (data?.candidates ?? []).filter(activeFilter.test);
  const current = data?.candidates.find((c) => c.profileId === selected) ?? null;
  const waiting = (data?.candidates ?? []).filter((c) => !teamDecision(c)).length;

  return (
    <>
      <header className="topbar">
        <img src={`${import.meta.env.BASE_URL}logo-effektiv.png`} alt="Effektiv" width={40} height={40} />
        <div>
          <div className="brand">VOS CANDIDATS</div>
          <div className="small muted">Proposés par Effektiv{data ? ` · votre consultant : ${data.share.consultantName}` : ''}</div>
        </div>
        <div className="grow" />
        <span className="small muted">{me?.name}</span>
        <button className="btn small" onClick={logout}>
          Se déconnecter
        </button>
      </header>

      <div className="client-wrap">
        {me && me.shares.length > 1 && (
          <div className="row" style={{ marginBottom: 16 }} role="group" aria-label="Vos recrutements">
            {me.shares.map((s) => (
              <button key={s.id} className={`chip dark ${s.id === shareId ? 'on' : ''}`} onClick={() => { setShareId(s.id); setFilter('Tous'); }}>
                {s.projectName} {s.waiting > 0 ? `(${s.waiting} à voir)` : ''}
              </button>
            ))}
          </div>
        )}

        {me && me.shares.length === 0 && (
          <div className="card">
            <h2>Aucun recrutement ouvert</h2>
            <p className="muted">Vous n'avez actuellement aucun recrutement en cours avec Effektiv sur cette plateforme.</p>
          </div>
        )}
        {error && <div className="notice">{error}</div>}

        {data && (
          <>
            <h1 className="display" style={{ fontSize: 38 }}>
              {data.share.projectName}
            </h1>
            <p className="muted small" style={{ margin: '6px 0 16px' }}>
              {waiting} profil(s) attendent votre avis
              {data.colleagues.length ? ` · ${data.colleagues.join(', ')} ${data.colleagues.length > 1 ? 'suivent' : 'suit'} aussi ce recrutement` : ''}
            </p>
            <div className="row" style={{ marginBottom: 18 }} role="group" aria-label="Filtrer">
              {filters.map((f) => (
                <button key={f.label} className={`chip dark ${f.label === activeFilter.label ? 'on' : ''}`} onClick={() => setFilter(f.label)}>
                  {f.label} ({(data.candidates ?? []).filter(f.test).length})
                </button>
              ))}
            </div>

            {data.candidates.length === 0 ? (
              <div className="card muted">Aucun profil ne vous a encore été présenté sur ce recrutement. Vous serez prévenu par email.</div>
            ) : (
              <div className="client-cols">
                <div className="cand-list">
                  {list.map((c) => {
                    const f = myFeedback(c);
                    const team = teamDecision(c);
                    return (
                      <button key={c.profileId} className={`cand-card ${c.profileId === selected ? 'active' : ''}`} onClick={() => setSelected(c.profileId)}>
                        <span className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
                          <strong>{c.displayName}</strong>
                          {team ? (
                            <span className={`badge ${team.decision}`} title={team.isMe ? 'Votre décision' : `Décision de ${team.contactName}`}>
                              {team.decisionLabel}
                              {!team.isMe && ` · ${team.contactName.split(' ')[0]}`}
                            </span>
                          ) : (
                            <span className="badge waiting">À évaluer</span>
                          )}
                        </span>
                        {c.headline && <span className="small muted clamp2" style={{ marginTop: 4 }}>{c.headline}</span>}
                        <span className="small muted" style={{ display: 'block', marginTop: 6 }}>
                          {[c.location, f?.rating ? stars(f.rating) : null].filter(Boolean).join(' · ')}
                        </span>
                      </button>
                    );
                  })}
                  {!list.length && <p className="small muted">Aucun profil dans ce filtre.</p>}
                </div>
                <article className="cand-detail card">
                  {current && (
                    <CandidateView key={current.profileId} candidate={current} fileUrl={(id) => `/api/x/shares/${data.share.id}/candidates/${current.profileId}/files/${id}`}>
                      <FeedbackForm shareId={data.share.id} candidate={current} mine={myFeedback(current)} onSaved={loadShare} />
                    </CandidateView>
                  )}
                  {current && <CommentBox shareId={data.share.id} profileId={current.profileId} onSent={loadShare} />}
                </article>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}

function FeedbackForm({ shareId, candidate, mine, onSaved }: { shareId: string; candidate: Candidate; mine?: Feedback; onSaved: () => void }) {
  const [rating, setRating] = useState<number | null>(mine?.rating ?? null);
  // La décision affichée est celle de l'équipe (la plus récente, quel que soit le collègue). `picked` : un choix en cours de confirmation.
  const team = teamDecision(candidate);
  const [picked, setPicked] = useState<Feedback['decision'] | undefined>(undefined);
  useEffect(() => setPicked(undefined), [team?.updatedAt, team?.contactId]);
  const decision = picked !== undefined ? picked : team?.decision ?? null;
  const [reason, setReason] = useState(mine?.refusalReason ?? '');
  const [meetingDate, setMeetingDate] = useState(mine?.meetingDate ?? '');
  const [availability, setAvailability] = useState(mine?.availability ?? '');
  const [status, setStatus] = useState('');

  async function save(patch: Partial<{ rating: number | null; decision: Feedback['decision'] }> = {}) {
    // Une simple note ne touche pas à la décision : on renvoie la sienne, pas celle d'un collègue.
    const next = { rating, decision: picked !== undefined ? picked : mine?.decision ?? null, ...patch };
    setStatus('Enregistrement…');
    try {
      await api(`/api/x/shares/${shareId}/candidates/${candidate.profileId}/feedback`, {
        method: 'PUT',
        body: { rating: next.rating, decision: next.decision, refusalReason: reason || null, meetingDate: meetingDate || null, availability: availability || null },
      });
      setStatus('Enregistré · transmis à votre consultant');
      onSaved();
    } catch (e) {
      setStatus((e as Error).message);
    }
  }

  const decisions: { value: NonNullable<Feedback['decision']>; label: string }[] = [
    { value: 'validated', label: 'Valider' },
    { value: 'meet', label: 'Je veux le rencontrer' },
    { value: 'refused', label: 'Refuser' },
  ];

  return (
    <div className="divider stack">
      <div className="row">
        <span style={{ fontWeight: 600, minWidth: 90 }}>Votre note</span>
        <div className="row" style={{ gap: 0 }} role="group" aria-label="Votre note sur 5">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              className={`star-btn ${rating && n <= rating ? 'on' : ''}`}
              aria-label={`${n} sur 5`}
              aria-pressed={rating === n}
              onClick={() => {
                const r = rating === n ? null : n;
                setRating(r);
                save({ rating: r });
              }}
            >
              ★
            </button>
          ))}
        </div>
      </div>
      <div className="row" style={{ gap: 8 }}>
        {decisions.map((d) => (
          <button
            key={d.value}
            className={`btn decision-btn ${d.value} ${decision === d.value ? 'on' : ''}`}
            aria-pressed={decision === d.value}
            onClick={() => {
              // Re-cliquer retire la décision seulement si elle est la vôtre ; celle d'un collègue se remplace par un autre choix.
              if (decision === d.value && picked === undefined && team && !team.isMe) return;
              const v = decision === d.value ? null : d.value;
              setPicked(v);
              // Le refus et la rencontre se confirment avec leurs précisions ; la validation s'enregistre tout de suite.
              if (v === 'validated' || v === null) save({ decision: v });
            }}
          >
            {decision === d.value ? '✓ ' : ''}
            {d.label}
          </button>
        ))}
      </div>
      {team && !team.isMe && picked === undefined && (
        <p className={`small badge-line ${team.decision}`}>
          Décision de l'équipe : <strong>{team.decisionLabel}</strong> par {team.contactName}
          {team.refusalReason ? ` · motif : ${team.refusalReason}` : ''}. Elle vaut pour tous ; choisissez une autre décision pour la remplacer.
        </p>
      )}
      {decision === 'meet' && (picked !== undefined || team?.isMe) && (
        <div className="panel-blue row" style={{ alignItems: 'flex-end' }}>
          <label className="field">
            Date de l'entretien (si déjà fixée)
            <input type="date" value={meetingDate} onChange={(e) => setMeetingDate(e.target.value)} />
          </label>
          <label className="field grow">
            Vos disponibilités pour le rencontrer
            <input type="text" placeholder="Ex. jeudi ou vendredi matin" value={availability} onChange={(e) => setAvailability(e.target.value)} />
          </label>
          <button className="btn primary" onClick={() => save()}>
            Confirmer
          </button>
        </div>
      )}
      {decision === 'refused' && (picked !== undefined || team?.isMe) && (
        <div className="panel-red row" style={{ alignItems: 'flex-end' }}>
          <label className="field grow">
            Motif du refus
            <select value={REFUSAL_REASONS.includes(reason) || !reason ? reason : 'Autre'} onChange={(e) => setReason(e.target.value)}>
              <option value="">Choisir un motif</option>
              {REFUSAL_REASONS.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </label>
          <button className="btn primary" onClick={() => save()}>
            Confirmer le refus
          </button>
        </div>
      )}
      {status && <span className="small muted" role="status">{status}</span>}
    </div>
  );
}

function CommentBox({ shareId, profileId, onSent }: { shareId: string; profileId: string; onSent: () => void }) {
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  async function send() {
    if (!body.trim()) return;
    setBusy(true);
    try {
      await api(`/api/x/shares/${shareId}/candidates/${profileId}/comments`, { method: 'POST', body: { body } });
      setBody('');
      onSent();
    } finally {
      setBusy(false);
    }
  }
  return (
    <div style={{ marginTop: 8 }}>
      <label className="field">
        Ajouter un commentaire (visible par vos collègues et par Effektiv)
        <textarea rows={2} value={body} onChange={(e) => setBody(e.target.value)} />
      </label>
      <div style={{ marginTop: 8 }}>
        <button className="btn primary" onClick={send} disabled={busy || !body.trim()}>
          Envoyer
        </button>
      </div>
    </div>
  );
}
