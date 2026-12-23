import type pg from 'pg';

export async function findSupplierId(client: pg.PoolClient, cnpj: string): Promise<number | null> {
  const { rows } = await client.query<{ id: string }>('SELECT id FROM suppliers WHERE cnpj = $1 AND active', [cnpj]);
  return rows[0] ? Number(rows[0].id) : null;
}

export interface ProductRow { id: string; base_uom: string; controls_expiry: boolean; factor: string | null }

export async function findProduct(client: pg.PoolClient, sku: string, uom: string): Promise<ProductRow | null> {
  const { rows } = await client.query<ProductRow>(
    `SELECT p.id, p.base_uom, p.controls_expiry, u.factor_to_base AS factor
       FROM products p LEFT JOIN product_uoms u ON u.product_id = p.id AND u.uom::text = $2
      WHERE p.sku = $1 AND p.active`, [sku, uom]);
  return rows[0] ?? null;
}

export async function insertInvoice(
  client: pg.PoolClient,
  h: { supplierId: number; accessKey: string; number: string; series: string; issuedAt: string },
): Promise<number> {
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO inbound_invoices (supplier_id, access_key, number, series, issued_at)
     VALUES ($1,$2,$3,$4,$5) RETURNING id`,
    [h.supplierId, h.accessKey, h.number, h.series, h.issuedAt]);
  return Number(rows[0]?.id);
}

export async function insertItem(client: pg.PoolClient, values: unknown[]) {
  await client.query(
    `INSERT INTO inbound_invoice_items (invoice_id, line_number, product_id, original_uom,
       original_qty, factor_to_base, quantity_base, lot_code, expiry_date)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, values);
}