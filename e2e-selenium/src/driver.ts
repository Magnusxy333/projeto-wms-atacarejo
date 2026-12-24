import { mkdir, writeFile } from 'node:fs/promises';
import { Builder, By, error, Key, until, type WebDriver, type WebElement } from 'selenium-webdriver';
import chrome from 'selenium-webdriver/chrome.js';

export const BASE_URL = process.env.E2E_BASE_URL ?? 'http://localhost:8080';
const SELENIUM_URL = process.env.SELENIUM_URL ?? 'http://localhost:4444/wd/hub';
const TIMEOUT = 20_000;

export const testId = (id: string) => By.css(`[data-testid="${id}"]`);

const TRANSIENT = [
  error.StaleElementReferenceError,
  error.NoSuchElementError,
  error.ElementClickInterceptedError,
  error.ElementNotInteractableError,
];

/** Ações com espera explícita. Repete quando o React troca o elemento no meio da ação. */
export class Ui {
  constructor(readonly driver: WebDriver) {}

  static async open(): Promise<Ui> {
    const options = new chrome.Options();
    options.addArguments('--window-size=1280,1000', '--lang=pt-BR');
    // evita o aviso de senha vazada do Chrome, que cobre a página
    options.setUserPreferences({
      credentials_enable_service: false,
      'profile.password_manager_enabled': false,
      'profile.password_manager_leak_detection': false,
    });
    const driver = await new Builder()
      .usingServer(SELENIUM_URL).forBrowser('chrome').setChromeOptions(options).build();
    return new Ui(driver);
  }

  async until(what: string, check: () => Promise<boolean>): Promise<void> {
    await this.driver.wait(async () => {
      try {
        return await check();
      } catch (e) {
        if (TRANSIENT.some((type) => e instanceof type)) return false;
        throw e;
      }
    }, TIMEOUT, `Tempo esgotado: ${what}`);
  }

  private async act(by: By, what: string, action: (el: WebElement) => Promise<void>) {
    await this.until(`${what} ${by}`, async () => {
      const [el] = await this.driver.findElements(by);
      if (!el || !(await el.isDisplayed()) || !(await el.isEnabled())) return false;
      await action(el);
      return true;
    });
  }

  click(by: By) {
    return this.act(by, 'clicar em', (el) => el.click());
  }

  type(by: By, value: string) {
    return this.act(by, 'escrever em', async (el) => {
      await el.sendKeys(Key.chord(Key.CONTROL, 'a'), Key.BACK_SPACE);
      await el.sendKeys(value);
    });
  }

  /** input[type=date] depende do locale ao digitar: define o valor e avisa o React. */
  setDate(by: By, isoDate: string) {
    return this.act(by, 'preencher a data em', async (el) => {
      await this.driver.executeScript(
        `const [input, value] = arguments;
         Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
         input.dispatchEvent(new Event('input', { bubbles: true }));`,
        el, isoDate);
    });
  }

  visible(by: By) {
    return this.act(by, 'ver', async () => {});
  }

  async text(by: By): Promise<string> {
    let value = '';
    await this.until(`ler ${by}`, async () => {
      const [el] = await this.driver.findElements(by);
      if (!el) return false;
      value = await el.getText();
      return true;
    });
    return value;
  }

  waitText(by: By, expected: string) {
    return this.until(`texto "${expected}" em ${by}`, async () => {
      const [el] = await this.driver.findElements(by);
      return !!el && (await el.getText()).includes(expected);
    });
  }

  waitGone(by: By) {
    return this.until(`sumir ${by}`, async () => (await this.driver.findElements(by)).length === 0);
  }

  async acceptConfirm() {
    await this.driver.wait(until.alertIsPresent(), TIMEOUT);
    await this.driver.switchTo().alert().accept();
  }

  async evidence(name: string) {
    const file = name.normalize('NFD').replace(/[^a-zA-Z0-9]+/g, '-').slice(0, 100);
    await mkdir('artifacts', { recursive: true });
    await writeFile(`artifacts/${file}.png`, await this.driver.takeScreenshot(), 'base64');
    await writeFile(`artifacts/${file}.html`, await this.driver.getPageSource());
  }

  quit() {
    return this.driver.quit();
  }
}
