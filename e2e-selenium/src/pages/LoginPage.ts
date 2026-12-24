import { By } from 'selenium-webdriver';
import { BASE_URL, testId, type Ui } from '../driver.js';

const PASSWORD = 'Wms@dev2026'; // senha do database/seed.sql
const passwordInput = By.css('input[type="password"]');

export class LoginPage {
  constructor(private ui: Ui) {}

  async open() {
    await this.ui.driver.get(BASE_URL);
    await this.ui.visible(passwordInput);
  }

  async loginAs(user: 'admin' | 'gerente' | 'conferente' | 'operador') {
    await this.ui.type(By.css('input:not([type="password"])'), `${user}@wms.local`);
    await this.ui.type(passwordInput, PASSWORD);
    await this.ui.click(By.css('button:not([type="button"])'));
    await this.ui.visible(testId('nav-sair'));
  }

  async switchTo(user: 'gerente' | 'conferente' | 'operador') {
    await this.ui.click(testId('nav-sair'));
    await this.ui.visible(passwordInput);
    await this.loginAs(user);
  }

  go(view: string) {
    return this.ui.click(testId(`nav-${view}`));
  }

  async navIds(): Promise<string[]> {
    const buttons = await this.ui.driver.findElements(By.css('[data-testid^="nav-"]'));
    return Promise.all(buttons.map(async (b) => (await b.getAttribute('data-testid')) ?? ''));
  }
}
