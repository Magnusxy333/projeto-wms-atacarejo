import { useEffect, useState } from 'react';
import { api, hasToken, setToken } from './api/client';
import Conferencia from './pages/coletor/Conferencia';
import Divergencias from './pages/gestao/Divergencias';
import Login from './pages/Login';

export default function App() {
  const [logged, setLogged] = useState(hasToken());
  const [role, setRole] = useState<string | null>(null);
  const [view, setView] = useState<'coletor' | 'gestao'>('coletor');

  const logout = () => { setToken(null); setLogged(false); setRole(null); };

  useEffect(() => {
    if (!logged) return;
    api<{ role?: string; user?: { role: string } }>('/auth/me')
      .then((me) => {
        const value = me.role ?? me.user?.role ?? '';
        setRole(value);
        setView(value === 'GERENTE' ? 'gestao' : 'coletor');
      })
      .catch(logout);
  }, [logged]);

  if (!logged) return <Login onLogin={() => setLogged(true)} />;
  if (role === null) return <p className="p-4">A carregar…</p>;

  return (
    <main className="mx-auto max-w-3xl p-4">
      <nav className="mb-4 flex gap-2">
        {role === 'ADMIN' && (
          <>
            <button onClick={() => setView('coletor')}>Coletor</button>
            <button onClick={() => setView('gestao')}>Gestão</button>
          </>
        )}
        <button className="ml-auto" onClick={logout}>Sair</button>
      </nav>
      {role === 'OPERADOR' ? <p>Sem telas para este perfil neste módulo.</p>
        : view === 'gestao' ? <Divergencias /> : <Conferencia />}
    </main>
  );
}