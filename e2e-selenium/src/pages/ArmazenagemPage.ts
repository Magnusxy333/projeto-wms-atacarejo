import { By } from 'selenium-webdriver';
import { testId, type Ui } from '../driver.js';

const item = (lot: string) =>
  By.xpath(`//button[starts-with(@data-testid,'armazenagem-item-') and contains(.,'${lot}')]`);
const section = testId('armazenagem');

export class ArmazenagemPage {
  constructor(private ui: Ui) {}

  async itemText(lot: string) {
    await this.ui.visible(item(lot));
    return this.ui.text(item(lot));
  }

  private async submit(lot: string, destination: string) {
    await this.ui.click(item(lot));
    await this.ui.type(testId('armazenagem-destino'), destination);
    await this.ui.click(testId('armazenagem-confirmar'));
  }

  async putaway(lot: string, destination: string) {
    await this.submit(lot, destination);
    await this.ui.waitText(section, 'Mercadoria armazenada');
    await this.ui.waitGone(item(lot));
  }

  /** Espera a resposta de erro aparecer na tela e devolve o texto da seção. */
  async tryPutaway(lot: string, destination: string) {
    await this.ui.click(item(lot));
    await this.ui.type(testId('armazenagem-destino'), destination);
    const before = await this.ui.text(section);
    await this.ui.click(testId('armazenagem-confirmar'));
    await this.ui.until('mensagem de recusa', async () => (await this.ui.text(section)) !== before);
    return this.ui.text(section);
  }
}
