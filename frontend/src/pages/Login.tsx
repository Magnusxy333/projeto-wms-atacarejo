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
    <div className="flex min-h-screen items-center justify-center p-4">
  <div
    className="flex w-full max-w-sm flex-col gap-3 rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
    onKeyDown={(e) => e.key === 'Enter' && submit()}
  >
    <h1 className="mb-2 text-center text-2xl font-bold leading-tight text-balance text-slate-900">
      Sistema de Armazenagem e Distribuição
    </h1>
    <input
      data-testid="login-email"
      type="email"
      placeholder="E-mail"
      value={email}
      onChange={(e) => setEmail(e.target.value)}
      className=''
    />
    <input
      data-testid="login-password"
      type="password"
      placeholder="Senha"
      value={password}
      onChange={(e) => setPassword(e.target.value)}
    />
    <button data-testid="login-submit" onClick={submit}>
      Entrar
    </button>
    {error && (
      <p role="alert" className="text-center text-sm text-red-700">
        {error}
      </p>
    )}
  </div>
</div>
  );
}