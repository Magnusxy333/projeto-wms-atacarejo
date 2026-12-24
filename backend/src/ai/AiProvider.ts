import type { Snapshot } from '../modules/copilot/snapshot.js';

export interface AiCopilotProvider {
  readonly name: 'mock' | 'oci';
  readonly modelId: string;
  /** Devolve a saída bruta do modelo. Quem valida é o service. */
  generatePlan(snapshot: Snapshot): Promise<unknown>;
}
