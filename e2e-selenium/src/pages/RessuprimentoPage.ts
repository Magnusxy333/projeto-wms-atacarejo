import { By } from 'selenium-webdriver';
import { testId, type Ui } from '../driver.js';

const card = (lot: string) =>
  `//li[starts-with(@data-testid,'ressuprimento-tarefa-') and contains(.,'${lot}')]`;
const section = testId('ressuprimento');

export class RessuprimentoPage {
  constructor(private ui: Ui) {}

  async generate() {
    await this.ui.click(testId('ressuprimento-gerar'));
    await this.ui.waitText(section, 'Tarefas criadas');
  }

  async taskText(lot: string) {
    await this.ui.visible(By.xpath(card(lot)));
    return this.ui.text(By.xpath(card(lot)));
  }

  async hasTask(lot: string) {
    return (await this.ui.driver.findElements(By.xpath(card(lot)))).length > 0;
  }

  async execute(lot: string) {
    await this.ui.click(By.xpath(`${card(lot)}//button[starts-with(@data-testid,'ressuprimento-executar-')]`));
    await this.ui.waitText(section, 'Ressuprimento confirmado');
    await this.ui.waitGone(By.xpath(card(lot)));
  }

  /** Confere o saldo na tela de Estoque (a aba já deve estar aberta). */
  async waitBalance(sku: string, lot: string, location: string) {
    // o total só aparece depois da primeira carga; antes disso o botão Buscar está desabilitado
    await this.ui.visible(testId('estoque-total'));
    await this.ui.type(testId('estoque-filtro-sku'), sku);
    await this.ui.click(testId('estoque-buscar'));
    await this.ui.visible(By.xpath(
      `//tr[starts-with(@data-testid,'estoque-linha-') and contains(.,'${lot}') and contains(.,'${location}')]`));
  }
}
