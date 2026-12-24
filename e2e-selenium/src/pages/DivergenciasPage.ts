import { By } from 'selenium-webdriver';
import { testId, type Ui } from '../driver.js';

const receipt = (invoice: string, status: string) =>
  By.xpath(`//button[starts-with(@data-testid,'receipt-') and contains(.,'NF ${invoice}') and contains(.,'${status}')]`);
const divergence = By.css('[data-testid^="divergence-"]');

export class DivergenciasPage {
  constructor(private ui: Ui) {}

  open(invoice: string, status: string) {
    return this.ui.click(receipt(invoice, status));
  }

  async divergenceText() {
    await this.ui.visible(divergence);
    return this.ui.text(divergence);
  }

  async acceptAll() {
    await this.ui.click(By.css('[data-testid^="accept-"]'));
    await this.ui.waitText(divergence, 'ACEITA');
  }

  async approve(invoice: string) {
    await this.ui.click(testId('receipt-approve'));
    await this.ui.visible(receipt(invoice, 'APROVADO'));
  }
}
