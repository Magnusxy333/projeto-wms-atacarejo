import { describe, expect, it } from 'vitest';
import { useBrowser } from '../src/hooks.js';
import { ArmazenagemPage } from '../src/pages/ArmazenagemPage.js';
import { LoginPage } from '../src/pages/LoginPage.js';

const LOT = 'E2E-DET-STG'; // químico em CD1-QUI-STG

describe('armazenagem', () => {
  const ui = useBrowser();

  it('recusa químico em zona de alimento', async () => {
    const login = new LoginPage(ui());
    const page = new ArmazenagemPage(ui());
    await login.open();
    await login.loginAs('operador');

    const screen = await page.tryPutaway(LOT, 'CD1-SEC-01-01-1');
    expect(screen).not.toContain('Mercadoria armazenada');
    expect(await page.itemText(LOT)).toContain('48 UN');
  });

  it('armazena na zona de químicos', async () => {
    // troca de aba para remontar a tela e limpar a mensagem e a seleção anteriores
    const login = new LoginPage(ui());
    await login.go('estoque');
    await login.go('armazenagem');
    await new ArmazenagemPage(ui()).putaway(LOT, 'CD1-QUI-01-01-1');
  });
});
