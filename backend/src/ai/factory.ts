import type { Env } from '../config/env.js';
import type { AiCopilotProvider } from './AiProvider.js';
import { MockAiProvider } from './MockAiProvider.js';
import { OciGenAiProvider } from './OciAiProvider.js';

export function createAiProvider(env: Env): AiCopilotProvider {
  if (env.AI_PROVIDER !== 'oci') return new MockAiProvider();
  // env.ts já garante as três variáveis quando AI_PROVIDER=oci
  return new OciGenAiProvider({
    auth: env.OCI_AUTH ?? 'config_file',
    configFile: env.OCI_CONFIG_FILE,
    profile: env.OCI_CONFIG_PROFILE,
    compartmentId: env.OCI_COMPARTMENT_ID!,
    endpoint: env.OCI_GENAI_ENDPOINT!,
    modelId: env.OCI_GENAI_MODEL_ID!,
  });
}
