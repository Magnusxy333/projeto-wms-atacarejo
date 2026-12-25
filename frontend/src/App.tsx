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
  if (role === null) return <p className="card mx-auto mt-6 max-w-xl text-center">A carregar…</p>;

  const narrow = ['conferencia', 'armazenagem', 'ressuprimento'].includes(view);

  return (
    <>
      <header className="w-full bg-wms-primary text-white shadow-sm">
        <div className="bg-[#7542a8]">
          <div className="mx-auto flex max-w-7xl items-center px-4 py-1.5">
            <span className="text-4xl mb-4 font-semibold tracking-wide text-white/90">
              Sistema de Armazenagem e Distribuição
            </span>
          </div>
        </div>

        <div className="mx-auto flex max-w-7xl items-stretch">
          <nav
            aria-label="Navegação principal"
            className="flex min-w-0 flex-1 flex-nowrap items-stretch overflow-x-auto divide-x divide-white/25 border-x border-white/25"
          >
            {allowed(role).map((v) => {
              const active = view === v;
              return (
                <button
                  key={v}
                  type="button"
                  data-testid={`nav-${v}`}
                  aria-current={active ? 'page' : undefined}
                  className={`shrink-0 whitespace-nowrap rounded-none px-4 py-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/80 ${
                    active
                      ? 'bg-wms-primary-deep text-white hover:bg-wms-primary-deep'
                      : 'bg-transparent text-white/90 hover:bg-wms-primary-hover hover:text-white'
                  }`}
                  onClick={() => setView(v)}
                >
                  {VIEWS[v].label}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            data-testid="nav-sair"
            className="shrink-0 whitespace-nowrap rounded-none border-r border-white/25 bg-transparent px-5 py-3 text-sm font-medium text-white/90 transition-colors hover:bg-red-800/80 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/80"
            onClick={logout}
          >
            Sair
          </button>
        </div>
      </header>

      <main className={`mx-auto p-4 sm:p-6 ${narrow ? 'max-w-3xl' : 'max-w-7xl'}`}>
        {view === 'conferencia' && <Conferencia />}
        {view === 'armazenagem' && <Armazenagem />}
        {view === 'ressuprimento' && <Ressuprimento role={role} />}
        {view === 'divergencias' && <Divergencias />}
        {view === 'estoque' && <Estoque role={role} />}
        {view === 'kardex' && <Kardex />}
        {view === 'dashboard' && <Dashboard />}
        {view === 'copiloto' && <Copiloto />}
      </main>
    </>
  );
}
