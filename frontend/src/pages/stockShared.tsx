import { useRef, useState } from 'react';
import { newKey } from '../api/client';

export interface Balance {
  location_id: number; location_code: string; warehouse_id: number; location_role: string;
  level_type: string; sku: string; product_name: string; base_uom: string;
  lot_id: number; lot_code: string; expiry_date: string | null;
  lot_status: 'LIBERADO' | 'BLOQUEADO'; quantity_base: number;
}

export const inputClass = 'rounded border border-slate-300 bg-white p-3 text-base font-normal text-slate-900';
export const buttonClass = 'rounded border border-slate-300 bg-slate-100 px-4 py-3 font-medium text-slate-800 hover:not-disabled:bg-slate-200 disabled:opacity-50';
export const primaryClass = 'rounded bg-slate-800 px-4 py-3 font-medium text-white hover:not-disabled:bg-slate-700 disabled:opacity-50';

export const formatDate = (value: string | null) =>
  value ? value.split('-').reverse().join('/') : 'sem validade';

/** Reenviar o mesmo pedido reaproveita a chave; mudar o pedido gera outra. */
export function useIdempotencyKey() {
  const last = useRef<{ request: string; key: string } | null>(null);
  return {
    keyFor(request: unknown) {
      const text = JSON.stringify(request);
      if (last.current?.request !== text) last.current = { request: text, key: newKey() };
      return last.current.key;
    },
    done() { last.current = null; },
  };
}

/** Uma ação de cada vez, com mensagem de sucesso ou erro. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  async function run(work: () => Promise<string | void>) {
    setBusy(true);
    setMessage(null);
    try {
      const text = await work();
      if (text) setMessage({ ok: true, text });
    } catch (error) {
      setMessage({ ok: false, text: (error as Error).message });
    } finally {
      setBusy(false);
    }
  }
  return { busy, message, run };
}

export function Message({ testId, value }: { testId: string; value: { ok: boolean; text: string } | null }) {
  if (!value) return null;
  return (
    <p role={value.ok ? 'status' : 'alert'} data-testid={`${testId}-${value.ok ? 'sucesso' : 'erro'}`}
      className={`my-3 ${value.ok ? 'alert-success' : 'alert-error'}`}>
      {value.text}
    </p>
  );
}
