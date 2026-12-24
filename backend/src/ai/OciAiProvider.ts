import { createRequire } from 'node:module';
import { SYSTEM_PROMPT, userPrompt } from '../modules/copilot/prompt.js';
import type { Snapshot } from '../modules/copilot/snapshot.js';
import type { AiCopilotProvider } from './AiProvider.js';

// o SDK é carregado só quando usado: mock, CI e testes não dependem dele em execução
const load = createRequire(import.meta.url);

export interface OciConfig {
  auth: 'config_file' | 'instance_principal';
  configFile?: string;
  profile?: string;
  compartmentId: string;
  endpoint: string;
  modelId: string;
}

/** Extrai o JSON do texto. Se não der, devolve o texto para o validador recusar. */
export function parseModelText(text: string): unknown {
  const clean = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    return JSON.parse(clean);
  } catch {
    return text;
  }
}

/** Modelos no formato GENERIC da API de chat. Modelos Cohere usam outro formato. */
export class OciGenAiProvider implements AiCopilotProvider {
  readonly name = 'oci' as const;
  readonly modelId: string;

  constructor(private readonly config: OciConfig) {
    this.modelId = config.modelId;
  }

  private async client() {
    const common = load('oci-common') as typeof import('oci-common');
    const genai = load('oci-generativeaiinference') as typeof import('oci-generativeaiinference');
    const authenticationDetailsProvider = this.config.auth === 'instance_principal'
      ? await new common.InstancePrincipalsAuthenticationDetailsProviderBuilder().build()
      : new common.ConfigFileAuthenticationDetailsProvider(this.config.configFile, this.config.profile);
    const client = new genai.GenerativeAiInferenceClient({ authenticationDetailsProvider });
    client.endpoint = this.config.endpoint;
    return client;
  }

  async generatePlan(snapshot: Snapshot): Promise<unknown> {
    const client = await this.client();
    const servingMode = this.modelId.startsWith('ocid1.generativeaiendpoint')
      ? { servingType: 'DEDICATED', endpointId: this.modelId }
      : { servingType: 'ON_DEMAND', modelId: this.modelId };
    const text = (value: string) => [{ type: 'TEXT', text: value }];
    const response: unknown = await client.chat({
      chatDetails: {
        compartmentId: this.config.compartmentId,
        servingMode,
        chatRequest: {
          apiFormat: 'GENERIC',
          messages: [
            { role: 'SYSTEM', content: text(SYSTEM_PROMPT) },
            { role: 'USER', content: text(userPrompt(snapshot)) },
          ],
          maxTokens: 4000,
          temperature: 0,
        },
      },
    } as Parameters<typeof client.chat>[0]);

    const content = (response as {
      chatResult?: { chatResponse?: { choices?: { message?: { content?: { text?: string }[] } }[] } };
    }).chatResult?.chatResponse?.choices?.[0]?.message?.content;
    const answer = content?.map((c) => c.text ?? '').join('');
    if (!answer) throw new Error('Resposta do OCI Generative AI sem texto');
    return parseModelText(answer);
  }
}
