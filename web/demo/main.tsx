import './mock';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/styles.css';
import './demo.css';
import { nav } from '../src/api';
import { ConsultantApp } from '../src/pages/Consultant';
import { ClientApp } from '../src/pages/Client';
import { canOpenFile, digestPreview, mails, onDemoChange, resetDemo, simulateJarviMove } from './mock';

type View = 'consultant' | 'client';

function Demo() {
  const [view, setView] = useState<View>(location.hash === '#client' ? 'client' : 'consultant');
  const [toast, setToast] = useState('');
  const [panel, setPanel] = useState<'mails' | 'digest' | null>(null);
  const [, force] = useState(0);
  const [key, setKey] = useState(0);

  useEffect(() => onDemoChange(() => force((n) => n + 1)), []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 5000);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    nav.home = () => setToast('La déconnexion est désactivée dans la démonstration.');
    // Liens vers les fichiers ou d'autres pages : sans objet ici, on explique ce qui se passerait.
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest('a');
      const href = a?.getAttribute('href') ?? '';
      if (!a || !href.startsWith('/')) return;
      e.preventDefault();
      if (href.includes('/files/')) {
        setToast(canOpenFile(href) ? 'Dans la vraie plateforme, le CV s’ouvre ici (fichier venant de Jarvi).' : 'Ce fichier n’est pas partagé avec le client.');
      } else setToast('Lien désactivé dans la démonstration.');
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);

  const go = (v: View) => {
    setView(v);
    history.replaceState(null, '', v === 'client' ? '#client' : '#consultant');
  };
  const lastMail = mails[0];

  return (
    <>
      <div className="demo-bar">
        <strong>Démonstration · données fictives</strong>
        <div className="demo-tabs" role="tablist">
          <button role="tab" aria-selected={view === 'consultant'} className={view === 'consultant' ? 'on' : ''} onClick={() => go('consultant')}>
            Espace consultant
          </button>
          <button role="tab" aria-selected={view === 'client'} className={view === 'client' ? 'on' : ''} onClick={() => go('client')}>
            Espace client · Claire Dupont
          </button>
        </div>
        <div className="demo-actions">
          <button onClick={() => setToast(simulateJarviMove())}>Simuler : un candidat avance dans Jarvi</button>
          <button onClick={() => setPanel(panel === 'mails' ? null : 'mails')}>Emails envoyés ({mails.length})</button>
          <button onClick={() => setPanel(panel === 'digest' ? null : 'digest')}>Récapitulatif du matin</button>
          <button onClick={() => { resetDemo(); setKey((k) => k + 1); setToast('Démonstration remise à zéro.'); }}>Remettre à zéro</button>
        </div>
      </div>

      {panel && (
        <aside className="demo-panel" aria-label={panel === 'mails' ? 'Emails envoyés' : 'Récapitulatif du matin'}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h2 style={{ margin: 0 }}>{panel === 'mails' ? 'Emails qui seraient partis' : 'Récapitulatif envoyé au consultant chaque matin'}</h2>
            <button className="btn small" onClick={() => setPanel(null)}>Fermer</button>
          </div>
          {panel === 'mails' &&
            (mails.length ? (
              mails.map((m, i) => (
                <div key={i} className="demo-mail">
                  <div className="small muted">De : {m.from}<br />À : {m.to}</div>
                  <strong>{m.subject}</strong>
                  <div>{m.body}</div>
                </div>
              ))
            ) : (
              <p className="muted">Aucun email pour l’instant. Invitez un contact, répondez à un commentaire ou simulez l’arrivée d’un candidat.</p>
            ))}
          {panel === 'digest' && (
            <>
              <p className="small muted">De : Effektiv Recrutement &lt;recrutement@effektiv.fr&gt; · à 8 h, seulement s’il y a eu des retours.</p>
              <pre className="demo-digest">{digestPreview()}</pre>
            </>
          )}
        </aside>
      )}

      {toast && <div className="demo-toast" role="status">{toast}</div>}
      {!toast && lastMail && Date.now() - new Date(lastMail.at).getTime() < 4000 && (
        <div className="demo-toast" role="status">Email envoyé à {lastMail.to} : « {lastMail.subject} »</div>
      )}

      <div key={`${view}-${key}`}>{view === 'consultant' ? <ConsultantApp /> : <ClientApp />}</div>
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Demo />
  </StrictMode>,
);
