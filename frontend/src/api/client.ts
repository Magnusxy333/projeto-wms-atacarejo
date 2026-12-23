let token = sessionStorage.getItem('token');

export function setToken(value: string | null) {
  token = value;
  if (value) sessionStorage.setItem('token', value);
  else sessionStorage.removeItem('token');
}
export const hasToken = () => token !== null;

/** crypto.randomUUID não existe em HTTP fora de localhost (coletor na rede local). */
export const newKey = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

export async function api<T>(
  path: string, body?: object, key?: string, method: 'GET' | 'POST' | 'PATCH' = body ? 'POST' : 'GET',
): Promise<T> {
  const response = await fetch(`/api/v1${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(key ? { 'Idempotency-Key': key } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error?.message ?? `Erro ${response.status}`);
  return data as T;
}
