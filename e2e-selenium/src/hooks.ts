import { afterAll, afterEach, beforeAll } from 'vitest';
import { Ui } from './driver.js';

/** Um navegador por arquivo e uma captura de tela ao fim de cada teste. */
export function useBrowser(): () => Ui {
  let ui: Ui | undefined;
  beforeAll(async () => { ui = await Ui.open(); });
  afterEach(async ({ task }) => {
    const prefix = task.result?.state === 'fail' ? 'falha' : 'ok';
    await ui?.evidence(`${prefix}-${task.name}`);
  });
  afterAll(async () => { await ui?.quit(); });
  return () => ui!;
}
