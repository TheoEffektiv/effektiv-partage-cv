import { useEffect, useState } from 'react';
import { api } from '../api';

export function Login() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ kind: string | null }>('/api/auth/session').then((s) => {
      if (s.kind === 'consultant') window.location.replace('/consultant');
      if (s.kind === 'client') window.location.replace('/client');
    });
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/api/auth/request', { method: 'POST', body: { email } });
      setSent(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="center-page">
      <div className="card login-card">
        <img src={`${import.meta.env.BASE_URL}logo-effektiv.png`} alt="Effektiv" width={64} height={64} />
        <h1 className="display">Partage de profils</h1>
        {sent ? (
          <p>
            Si cette adresse a accès à la plateforme, vous allez recevoir un email avec un lien de connexion. Pensez à regarder dans vos
            courriers indésirables.
          </p>
        ) : (
          <form onSubmit={submit} className="stack">
            <p className="muted">Entrez votre adresse email : nous vous envoyons un lien de connexion, sans mot de passe.</p>
            <label className="field">
              Adresse email
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
            </label>
            <button className="btn primary" disabled={busy}>
              {busy ? 'Envoi…' : 'Recevoir mon lien de connexion'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
