import { By } from 'selenium-webdriver';
import { testId, type Ui } from '../driver.js';

export class CopilotoPage {
  constructor(private ui: Ui) {}

  waitDashboard(section: 'dash-expiring' | 'dash-ruptures', text: string) {
    return this.ui.waitText(testId(section), text);
  }

  async generatePlan() {
    await this.ui.click(testId('copilot-generate'));
    await this.ui.visible(testId('copilot-plan'));
    await this.ui.visible(testId('copilot-action'));
    return this.ui.text(testId('copilot-plan'));
  }

  waitHistory() {
    return this.ui.visible(By.css('[data-testid^="copilot-report-"]'));
  }

  async hasError() {
    return (await this.ui.driver.findElements(testId('copilot-error'))).length > 0;
  }
}
