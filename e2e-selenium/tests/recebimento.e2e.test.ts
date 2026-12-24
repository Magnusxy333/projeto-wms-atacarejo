import { describe, expect, it } from 'vitest';
import { useBrowser } from '../src/hooks.js';
import { ArmazenagemPage } from '../src/pages/ArmazenagemPage.js';
import { ConferenciaPage } from '../src/pages/ConferenciaPage.js';
import { DivergenciasPage } from '../src/pages/DivergenciasPage.js';
import { LoginPage } from '../src/pages/LoginPage.js';

// dados de database/seed-e2e.sql: nota com 10 caixas (60 UN) de arroz
const INVOICE = 'E2E-1001';
const LOT = 'E2E-ARZ-R';

describe('recebimento cego', () => {
  const ui = useBrowser();

  it('conferente conta sem ver os dados da nota', async () => {
    const login = new LoginPage(ui());
    const conferencia = new ConferenciaPage(ui());
    await login.open();
    await login.loginAs('conferente');
    await conferencia.openFirstReceipt();

    const screen = await conferencia.pageText();
    for (const secret of [INVOICE, LOT, 'Fornecedor E2E']) expect(screen).not.toContain(secret);

    // uma caixa a menos que a nota
    await conferencia.count({
      code: 'ARZ-5KG', uom: 'CAIXA_MASTER', quantity: 9, lot: LOT, expiry: '2030-06-30',
    });
    await conferencia.finish();
  });

  it('gerente aceita a falta e aprova', async () => {
    const login = new LoginPage(ui());
    const divergencias = new DivergenciasPage(ui());
    await login.switchTo('gerente');
    await divergencias.open(INVOICE, 'COM_DIVERGENCIA');

    const text = await divergencias.divergenceText();
    expect(text).toContain('FALTA');
    expect(text).toContain('Esperado 60');
    expect(text).toContain('Contado 54');

    await divergencias.acceptAll();
    await divergencias.approve(INVOICE);
  });

  it('a quantidade contada entra no staging', async () => {
    await new LoginPage(ui()).switchTo('operador');
    expect(await new ArmazenagemPage(ui()).itemText(LOT)).toContain('54 UN');
  });
});
