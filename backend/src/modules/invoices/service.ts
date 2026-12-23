import type pg from 'pg';
import { tx } from '../../http/context.js';
import { AppError } from '../../http/errors.js';
import * as repo from './repository.js';

export interface InvoiceInput {
  supplier_cnpj: string; access_key: string; number: string; series: string; issued_at: string;
  items: { line_number: number; sku: string; uom: string; quantity: number; lot_code?: string; expiry_date?: string }[];
}

const invalid = (message: string) => new AppError(422, 'INVALID_MASTER_DATA', message);

/** Aritmética inteira com 4 casas decimais, sem erro de ponto flutuante. */
function toBase(quantity: number, factor: number): number {
  const fixed = quantity.toFixed(4);
  if (Number(fixed) !== quantity) throw invalid('Quantidade com mais de 4 casas decimais');
  const scaled = BigInt(fixed.replace('.', '')) * BigInt(factor);
  if (scaled % 10000n !== 0n) throw invalid('Quantidade não resulta em unidade base inteira');
  const base = scaled / 10000n;
  if (base > BigInt(Number.MAX_SAFE_INTEGER)) throw invalid('Quantidade acima do limite');
  return Number(base);
}

export function importInvoice(pool: pg.Pool, input: InvoiceInput) {
  return tx(pool, async (client) => {
    const supplierId = await repo.findSupplierId(client, input.supplier_cnpj);
    if (!supplierId) throw invalid('Fornecedor não cadastrado ou inativo');
    const id = await repo.insertInvoice(client, {
      supplierId, accessKey: input.access_key, number: input.number,
      series: input.series, issuedAt: input.issued_at,
    });
    for (const item of input.items) {
      const product = await repo.findProduct(client, item.sku, item.uom);
      if (!product) throw invalid(`Produto ${item.sku} não cadastrado ou inativo`);
      const factor = item.uom === product.base_uom ? 1 : Number(product.factor ?? 0);
      if (!factor) throw invalid(`Produto ${item.sku} sem conversão para ${item.uom}`);
      await repo.insertItem(client, [
        id, item.line_number, Number(product.id), item.uom, item.quantity.toFixed(4), factor,
        toBase(item.quantity, factor), item.lot_code ?? null, item.expiry_date ?? null,
      ]);
    }
    return { id };
  });
}