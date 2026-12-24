import { useEffect, useState } from 'react';
import { api, hasToken, setToken } from './api/client';
import Armazenagem from './pages/coletor/Armazenagem';
import Conferencia from './pages/coletor/Conferencia';
import Ressuprimento from './pages/coletor/Ressuprimento';
import Copiloto from './pages/gestao/Copiloto';
import Dashboard from './pages/gestao/Dashboard';
import Divergencias from './pages/gestao/Divergencias';
import Estoque from './pages/gestao/Estoque';
import Kardex from './pages/gestao/Kardex';
import Login from './pages/Login';

const VIEWS = {
  conferencia: { label: 'Conferência', roles: ['CONFERENTE'] },
  armazenagem: { label: 'Armazenagem', roles: ['OPERADOR'] },
  ressuprimento: { label: 'Ressuprimento', roles: ['OPERADOR', 'GERENTE'] },
  divergencias: { label: 'Divergências', roles: ['GERENTE'] },
  estoque: { label: 'Estoque', roles: ['GERENTE', 'OPERADOR'] },
  kardex: { label: 'Kardex', roles: ['GERENTE'] },
  dashboard: { label: 'Dashboard', roles: ['GERENTE'] },
  copiloto: { label: 'Copiloto', roles: ['GERENTE'] },
};
type View = keyof typeof VIEWS;

const allowed = (role: string): View[] =>
  (Object.keys(VIEWS) as View[]).filter((v) => role === 'ADMIN' || VIEWS[v].roles.includes(role));

export default function App() {
  const [logged, setLogged] = useState(hasToken());
  const [role, setRole] = useState<string | null>(null);
  const [view, setView] = useState<View>('conferencia');

  const logout = () => { setToken(null); setLogged(false); setRole(null); };

  useEffect(() => {
    if (!logged) return;
    api<{ role?: string; user?: { role: string } }>('/auth/me')
      .then((me) => {
        const value = me.role ?? me.user?.role ?? '';
        setRole(value);
        // o gerente continua a abrir em Divergências, como no módulo 2
        setView(value === 'GERENTE' ? 'divergencias' : allowed(value)[0] ?? 'conferencia');
      })
      .catch(logout);
  }, [logged]);

  if (!logged) return <Login onLogin={() => setLogged(true)} />;
  if (role === null) return <p className="p-4">A carregar…</p>;

  return (
    <main className="mx-auto max-w-5xl p-4">
      <nav className="mb-4 flex flex-wrap gap-2">
        {allowed(role).map((v) => (
          <button key={v} data-testid={`nav-${v}`} aria-current={view === v ? 'page' : undefined}
            className={`rounded border px-3 py-2 ${view === v ? 'bg-slate-800 text-white' : ''}`}
            onClick={() => setView(v)}>
            {VIEWS[v].label}
          </button>
        ))}
        <button data-testid="nav-sair" className="ml-auto px-3 py-2" onClick={logout}>Sair</button>
      </nav>
      {view === 'conferencia' && <Conferencia />}
      {view === 'armazenagem' && <Armazenagem />}
      {view === 'ressuprimento' && <Ressuprimento role={role} />}
      {view === 'divergencias' && <Divergencias />}
      {view === 'estoque' && <Estoque role={role} />}
      {view === 'kardex' && <Kardex />}
      {view === 'dashboard' && <Dashboard />}
      {view === 'copiloto' && <Copiloto />}
    </main>
  );
}
