import { useState } from 'react';
import { api } from '../api';

/** Page d'arrivée du lien magique : un clic est demandé, pour que les antivirus de messagerie ne consomment pas le lien. */
export function Verify() {
  const token = new URLSearchParams(window.location.search).get('t') ?? '';
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function go() {
    setBusy(true);
    try {
      const r = await api<{ kind: string }>('/api/auth/verify', { method: 'POST', body: { token } });
      window.location.replace(r.kind === 'consultant' ? '/consultant' : '/client');
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="center-page">
      <div className="card login-card">
        <img src={`${import.meta.env.BASE_URL}logo-effektiv.png`} alt="Effektiv" width={64} height={64} />
        <h1 className="display">Bienvenue</h1>
        {error ? (
          <>
            <p className="error">{error}</p>
            <a className="btn" href="/">
              Demander un nouveau lien
            </a>
          </>
        ) : (
          <button className="btn primary" onClick={go} disabled={busy || !token}>
            {busy ? 'Connexion…' : 'Accéder à la plateforme'}
          </button>
        )}
      </div>
    </div>
  );
}
