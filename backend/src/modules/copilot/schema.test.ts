import { describe, expect, it } from 'vitest';
import { MockAiProvider } from '../../ai/MockAiProvider.js';
import { validatePlan, type Plan } from './schema.js';
import { requestPlan } from './service.js';
import { assembleSnapshot } from './snapshot.js';

const lot = {
  sku: 'IOG-170', product: 'Iogurte 170g', lot: 'L2311', lot_status: 'LIBERADO' as const,
  expiry_date: '2026-12-26', days_to_expiry: 5, quantity_base: 480, base_uom: 'UN',
  location: 'CD1-RES-01-02-3', level_type: 'AEREO_PULMAO' as const,
};
const snapshot = assembleSnapshot(1, 15, {
  generatedAt: '2026-12-21T12:00:00-03:00',
  expiring: { total: 42, items: [lot, { ...lot, lot: 'L0001', days_to_expiry: -1 }] },
  ruptures: { total: 1, items: [{
    sku: 'ARZ-5KG', product: 'Arroz 5kg', location: 'CD1-SEC-01-01-0', floor_qty: 0, min_qty: 40,
    aerial_qty: 600, base_uom: 'UN', next_expiry: '2027-03-10',
  }] },
  divergences: { total: 1, items: [
    { supplier: 'Fornecedor X', type: 'FALTA', receipts_affected: 3, window_days: 90 },
  ] },
});
const mock = () => new MockAiProvider().generatePlan(snapshot);

const changed = async (change: (plan: Plan) => void) => {
  const plan = await mock();
  change(plan);
  return validatePlan(plan, snapshot);
};

describe('snapshot', () => {
  it('numera as referências e informa o total omitido', () => {
    expect(snapshot.expiring_lots.map((l) => l.ref)).toEqual(['EXP-1', 'EXP-2']);
    expect(snapshot.omitted.expiring_lots).toBe(12);
  });
});

describe('MockAiProvider', () => {
  it('é determinístico e passa na própria validação', async () => {
    const plan = await mock();
    expect(plan).toEqual(await mock());
    expect(validatePlan(plan, snapshot)).toMatchObject({ ok: true });
  });

  it('manda descartar o lote vencido e ressuprir o piso zerado', async () => {
    const actions = (await mock()).acoes;
    expect(actions.find((a) => a.evidencias[0] === 'EXP-2')?.tipo).toBe('DESCARTE');
    expect(actions.find((a) => a.evidencias[0] === 'RUP-1')?.prioridade).toBe('CRITICA');
  });
});

describe('validatePlan', () => {
  it('recusa campo extra, prazo fora do limite e texto que não é JSON', async () => {
    expect((await changed((p) => Object.assign(p, { extra: 1 }))).ok).toBe(false);
    expect((await changed((p) => { p.acoes[0]!.prazo_horas = 361; })).ok).toBe(false);
    expect(validatePlan('não é json', snapshot).ok).toBe(false);
  });

  it.each(['EXP-99', 'RUP-7', 'SUP-2'])('recusa a evidência inexistente %s', async (ref) => {
    expect(await changed((p) => { p.acoes[0]!.evidencias = [ref]; }))
      .toMatchObject({ ok: false, error: expect.stringContaining(ref) });
  });

  it.each([
    ['lote', 'Bloquear o lote L9999', 'L9999'],
    ['lote parecido', 'Bloquear o lote L23110', 'L23110'],
    ['produto (SKU)', 'Conferir o SKU XYZ-1', 'XYZ-1'],
    ['endereço', 'Ir até CD1-SEC-09-09-9', 'CD1-SEC-09-09-9'],
    ['alerta', 'Ver o alerta EXP-50', 'EXP-50'],
  ])('recusa %s inventado no texto', async (_name, step, code) => {
    expect(await changed((p) => { p.acoes[0]!.passos = [step]; }))
      .toMatchObject({ ok: false, error: expect.stringContaining(code) });
  });

  it('aceita referências reais citadas no texto', async () => {
    const result = await changed((p) => {
      p.resumo = 'Lote L2311 (SKU IOG-170) em CD1-RES-01-02-3 vence em 2026-12-26.';
    });
    expect(result.ok).toBe(true);
  });
});

describe('requestPlan', () => {
  const provider = (answers: unknown[]) => {
    let calls = 0;
    return {
      name: 'mock' as const, modelId: 'fake',
      generatePlan: async () => answers[Math.min(calls++, answers.length - 1)],
      calls: () => calls,
    };
  };

  it('tenta de novo uma vez quando a resposta é inválida', async () => {
    const fake = provider(['lixo', await mock()]);
    expect((await requestPlan(fake, snapshot, 1000)).plan).not.toBeNull();
    expect(fake.calls()).toBe(2);
  });

  it('desiste depois de duas respostas inválidas', async () => {
    const fake = provider(['lixo']);
    expect(await requestPlan(fake, snapshot, 1000)).toMatchObject({ plan: null });
    expect(fake.calls()).toBe(2);
  });

  it('interrompe um provedor que não responde', async () => {
    const stuck = { name: 'mock' as const, modelId: 'fake', generatePlan: () => new Promise(() => {}) };
    expect((await requestPlan(stuck, snapshot, 20)).error).toContain('não respondeu');
  });
});
