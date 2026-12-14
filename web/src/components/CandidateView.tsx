import { formatDate, relative, stars, yearRange } from '../api';

export interface Feedback {
  contactId: string;
  contactName: string;
  isMe: boolean;
  rating: number | null;
  decision: 'validated' | 'meet' | 'refused' | null;
  decisionLabel: string | null;
  refusalReason: string | null;
  meetingDate: string | null;
  availability: string | null;
  updatedAt: string;
}
export interface Comment { id: string; authorKind: 'consultant' | 'client'; authorName: string; body: string; createdAt: string }
export interface Candidate {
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
  positions?: { title: string; company: string; start: string | null; end: string | null; description: string }[];
  educations?: { school: string; degree: string; start: string | null; end: string | null }[];
  hasCv: boolean;
  documents?: { id: string; name: string }[];
  fields: { key: string; label: string; type: string; values: string[]; numeric: number | null }[];
  feedback: Feedback[];
  comments: Comment[];
}

const initials = (n: string) => n.split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

function fieldValue(f: Candidate['fields'][number]): string {
  if (f.type === 'rating') return stars(Math.round(f.numeric ?? Number(f.values[0] ?? 0))) || '—';
  if (f.type === 'date') return f.values.map((v) => formatDate(v.slice(0, 10))).join(', ');
  return f.values.join(', ');
}

const LONG_TYPES = new Set(['text', 'richtext']);
const stripHtml = (s: string) => {
  const doc = new DOMParser().parseFromString(s, 'text/html');
  doc.querySelectorAll('p, br, li, div').forEach((el) => el.append('\n'));
  return (doc.body.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim();
};

/** Fiche candidat telle que la voit le client (utilisée aussi pour l'aperçu consultant). */
export function CandidateView({ candidate: c, fileUrl, children }: { candidate: Candidate; fileUrl: (fileId: string) => string; children?: React.ReactNode }) {
  const shortFields = c.fields.filter((f) => !LONG_TYPES.has(f.type) && f.type !== 'multiplechoice');
  const chipFields = c.fields.filter((f) => f.type === 'multiplechoice');
  const longFields = c.fields.filter((f) => LONG_TYPES.has(f.type));
  const others = c.feedback.filter((f) => !f.isMe);

  return (
    <div>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div className="grow">
          <div className="small muted" style={{ textTransform: 'uppercase', letterSpacing: 0.6 }}>
            {c.stage} · présenté le {formatDate(c.sharedSince)}
          </div>
          <h2 className="display" style={{ fontSize: 32, margin: '4px 0 2px' }}>
            {c.displayName}
          </h2>
          {c.headline && <div>{c.headline}</div>}
        </div>
        <div className="row" style={{ gap: 8 }}>
          {c.hasCv && (
            <a className="btn small" href={fileUrl('cv')} target="_blank" rel="noopener">
              Voir le CV
            </a>
          )}
          {c.linkedinUrl && (
            <a className="btn small" href={c.linkedinUrl} target="_blank" rel="noopener noreferrer">
              LinkedIn
            </a>
          )}
        </div>
      </div>

      <div className="facts" style={{ margin: '18px 0' }}>
        {c.location && <Fact label="Localisation" value={c.location} />}
        {shortFields.map((f) => (
          <Fact key={f.key} label={f.label} value={fieldValue(f)} />
        ))}
        {c.emails && c.emails.length > 0 && <Fact label="Email" value={c.emails.join('\n')} />}
        {c.phones && c.phones.length > 0 && <Fact label="Téléphone" value={c.phones[c.phones.length - 1]} />}
      </div>

      {chipFields.map((f) => (
        <div key={f.key} style={{ marginBottom: 12 }}>
          <div className="small muted" style={{ marginBottom: 6 }}>
            {f.label}
          </div>
          <div className="tags">
            {f.values.map((v) => (
              <span key={v} className="tag">
                {v}
              </span>
            ))}
          </div>
        </div>
      ))}

      {c.skills && c.skills.length > 0 && (
        <div style={{ marginBottom: 14 }}>
          <div className="small muted" style={{ marginBottom: 6 }}>
            Compétences
          </div>
          <div className="tags">
            {c.skills.slice(0, 30).map((s) => (
              <span key={s} className="tag">
                {s}
              </span>
            ))}
          </div>
        </div>
      )}

      {longFields.map((f) => (
        <div key={f.key} style={{ marginBottom: 14 }}>
          <div className="small muted" style={{ marginBottom: 6, fontWeight: 600 }}>
            {f.label}
          </div>
          <div className="note-box">{f.values.map(stripHtml).join('\n\n')}</div>
        </div>
      ))}

      {c.positions && c.positions.length > 0 && (
        <details style={{ marginBottom: 10 }}>
          <summary className="section-title" style={{ cursor: 'pointer' }}>
            Expériences ({c.positions.length})
          </summary>
          {c.positions.map((p, i) => (
            <div key={i} className="timeline-item">
              <strong>{p.title}</strong> {p.company && <>· {p.company}</>} <span className="muted small">{yearRange(p.start, p.end)}</span>
              {p.description && <div className="small muted">{p.description}</div>}
            </div>
          ))}
        </details>
      )}
      {c.educations && c.educations.length > 0 && (
        <details style={{ marginBottom: 10 }}>
          <summary className="section-title" style={{ cursor: 'pointer' }}>
            Formations ({c.educations.length})
          </summary>
          {c.educations.map((e, i) => (
            <div key={i} className="timeline-item">
              <strong>{e.school}</strong> {e.degree && <>· {e.degree}</>} <span className="muted small">{yearRange(e.start, e.end)}</span>
            </div>
          ))}
        </details>
      )}
      {c.documents && c.documents.length > 0 && (
        <div className="row" style={{ gap: 8, marginBottom: 10 }}>
          {c.documents.map((d) => (
            <a key={d.id} className="btn small" href={fileUrl(d.id)} target="_blank" rel="noopener">
              {d.name}
            </a>
          ))}
        </div>
      )}

      {children}

      {others.length > 0 && (
        <div className="divider">
          <h3 className="section-title">Avis de vos collègues</h3>
          {others.map((f) => (
            <div key={f.contactId} className="small" style={{ marginBottom: 8 }}>
              <strong>{f.contactName}</strong> {f.decision && <span className={`badge ${f.decision}`}>{f.decisionLabel}</span>}{' '}
              <span style={{ color: 'var(--red)' }}>{stars(f.rating)}</span>
              {f.refusalReason && <span className="muted"> · motif : {f.refusalReason}</span>}
              {f.meetingDate && <span className="muted"> · entretien le {formatDate(f.meetingDate)}</span>}
              {f.availability && <span className="muted"> · disponibilités : {f.availability}</span>}
            </div>
          ))}
        </div>
      )}

      <div className="divider">
        <h3 className="section-title">Échanges sur ce candidat</h3>
        {c.comments.map((m) => (
          <div key={m.id} className="msg">
            <div className={`avatar ${m.authorKind === 'consultant' ? 'effektiv' : ''}`}>{initials(m.authorName)}</div>
            <div>
              <div className="small">
                <strong>{m.authorName}</strong> <span className="muted">· {relative(m.createdAt)}</span>
              </div>
              <div style={{ whiteSpace: 'pre-line' }}>{m.body}</div>
            </div>
          </div>
        ))}
        {!c.comments.length && <p className="small muted">Pas encore d'échange.</p>}
      </div>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="fact">
      <div className="label">{label}</div>
      <div className="value">{value || '—'}</div>
    </div>
  );
}
