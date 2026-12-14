import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { Login } from './pages/Login';
import { Verify } from './pages/Verify';
import { ConsultantApp } from './pages/Consultant';
import { ClientApp } from './pages/Client';

function Router() {
  const path = window.location.pathname;
  if (path.startsWith('/connexion')) return <Verify />;
  if (path.startsWith('/consultant')) return <ConsultantApp />;
  if (path.startsWith('/client')) return <ClientApp />;
  return <Login />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Router />
  </StrictMode>,
);
