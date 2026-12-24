import { describe, expect, it } from 'vitest';
import { useBrowser } from '../src/hooks.js';
import { CopilotoPage } from '../src/pages/CopilotoPage.js';
import { LoginPage } from '../src/pages/LoginPage.js';

describe('copiloto', () => {
  const ui = useBrowser();

  it('dashboard mostra lote a vencer e ruptura', async () => {
    const login = new LoginPage(ui());
    const page = new CopilotoPage(ui());
    await login.open();
    await login.loginAs('gerente');
    await login.go('dashboard');
    await page.waitDashboard('dash-expiring', 'E2E-IOG-A');
    // o frango não é ressuprido por nenhum teste: a ruptura não depende da ordem dos arquivos
    await page.waitDashboard('dash-ruptures', 'Frango congelado 1kg');
  });

  it('gera plano com o provider mock e guarda no histórico', async () => {
    const page = new CopilotoPage(ui());
    await new LoginPage(ui()).go('copiloto');
    expect(await page.generatePlan()).toContain('mock');
    await page.waitHistory();
    expect(await page.hasError()).toBe(false);
  });
});
