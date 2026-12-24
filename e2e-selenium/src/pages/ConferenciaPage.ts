import { By } from 'selenium-webdriver';
import { testId, type Ui } from '../driver.js';

export interface CountInput {
  code: string; uom: string; quantity: number; lot: string; expiry: string;
}

export class ConferenciaPage {
  constructor(private ui: Ui) {}

  async openFirstReceipt() {
    await this.ui.click(By.css('button[data-testid^="receipt-"]'));
    await this.ui.visible(testId('count-code'));
  }

  pageText() {
    return this.ui.text(By.css('body'));
  }

  async count(input: CountInput) {
    await this.ui.type(testId('count-code'), input.code);
    await this.ui.click(By.xpath(`//select[@data-testid='count-uom']/option[.='${input.uom}']`));
    await this.ui.type(testId('count-quantity'), String(input.quantity));
    await this.ui.type(testId('count-lot'), input.lot);
    await this.ui.setDate(testId('count-expiry'), input.expiry);
    await this.ui.click(testId('count-save'));
    await this.ui.waitText(testId('conf-message'), 'Contagem registada');
  }

  async finish() {
    await this.ui.click(testId('count-finish'));
    await this.ui.acceptConfirm();
    await this.ui.waitText(testId('conf-message'), 'Conferência finalizada');
  }
}
