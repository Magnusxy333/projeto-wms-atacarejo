import { describe, expect, it } from 'vitest';
import { useBrowser } from '../src/hooks.js';
import { LoginPage } from '../src/pages/LoginPage.js';
import { RessuprimentoPage } from '../src/pages/RessuprimentoPage.js';

const FIRST = 'E2E-IOG-A'; // vence em 5 dias
const LATER = 'E2E-IOG-B'; // vence em 40 dias

describe('ressuprimento', () => {
  const ui = useBrowser();

  it('gerente gera a tarefa com o lote que vence primeiro', async () => {
    const login = new LoginPage(ui());
    const page = new RessuprimentoPage(ui());
    await login.open();
    await login.loginAs('gerente');
    await login.go('ressuprimento');
    await page.generate();

    const task = await page.taskText(FIRST);
    expect(task).toContain('CD1-RES-01-01-1');
    expect(task).toContain('CD1-RES-01-01-0');
    expect(await page.hasTask(LATER)).toBe(false);
  });

  it('operador confirma e o saldo chega ao piso', async () => {
    const login = new LoginPage(ui());
    const page = new RessuprimentoPage(ui());
    await login.switchTo('operador');
    await login.go('ressuprimento');
    await page.execute(FIRST);
    await login.go('estoque');
    await page.waitBalance('IOG-170', FIRST, 'CD1-RES-01-01-0');
  });
});
