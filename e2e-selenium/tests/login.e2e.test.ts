import { describe, expect, it } from 'vitest';
import { useBrowser } from '../src/hooks.js';
import { LoginPage } from '../src/pages/LoginPage.js';

describe('login', () => {
  const ui = useBrowser();

  it('ADMIN vê as 8 abas individuais', async () => {
    const login = new LoginPage(ui());
    await login.open();
    await login.loginAs('admin');
    expect(await login.navIds()).toEqual([
      'nav-conferencia', 'nav-armazenagem', 'nav-ressuprimento', 'nav-divergencias',
      'nav-estoque', 'nav-kardex', 'nav-dashboard', 'nav-copiloto', 'nav-sair',
    ]);
  });
});
