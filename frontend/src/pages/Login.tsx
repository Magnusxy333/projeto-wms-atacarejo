import { useState } from 'react';
import { api, setToken } from '../api/client';

export default function Login({ onLogin }: { onLogin: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  async function submit() {
    try {
      const data = await api<{ token?: string; access_token?: string }>('/auth/login', { email, password });
      const token = data.token ?? data.access_token;
      if (!token) throw new Error('Resposta de login sem token');
      setToken(token);
      onLogin();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="mx-auto mt-16 flex max-w-sm flex-col gap-3 p-4" onKeyDown={(e) => e.key === 'Enter' && submit()}>
      <h1 className="text-xl font-bold">WMS Atacarejo</h1>
      <input data-testid="login-email" type="email" placeholder="E-mail" value={email} onChange={(e) => setEmail(e.target.value)} />
      <input data-testid="login-password" type="password" placeholder="Senha" value={password} onChange={(e) => setPassword(e.target.value)} />
      <button data-testid="login-submit" onClick={submit}>Entrar</button>
      {error && <p role="alert" className="text-red-700">{error}</p>}
    </div>
  );
}