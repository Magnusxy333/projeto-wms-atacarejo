import { z } from 'zod';

// o docker compose entrega variáveis não definidas como texto vazio
const emptyToUndefined = (v: unknown) => (v === '' ? undefined : v);
const optionalText = z.preprocess(emptyToUndefined, z.string().optional());

const schema = z.object({
  DATABASE_URL: z.string().url(),
  JWT_SECRET: z.string().min(32),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z.enum(['silent', 'error', 'warn', 'info', 'debug']).default('info'),
  AI_PROVIDER: z.enum(['mock', 'oci']).default('mock'),
  AI_TIMEOUT_MS: z.preprocess(emptyToUndefined, z.coerce.number().int().positive().optional()),
  OCI_AUTH: z.preprocess(emptyToUndefined, z.enum(['config_file', 'instance_principal']).optional()),
  OCI_CONFIG_FILE: optionalText,
  OCI_CONFIG_PROFILE: optionalText,
  OCI_COMPARTMENT_ID: optionalText,
  OCI_GENAI_ENDPOINT: optionalText,
  OCI_GENAI_MODEL_ID: optionalText,
}).superRefine((env, ctx) => {
  if (env.AI_PROVIDER !== 'oci') return;
  for (const key of ['OCI_COMPARTMENT_ID', 'OCI_GENAI_ENDPOINT', 'OCI_GENAI_MODEL_ID'] as const) {
    if (!env[key]) ctx.addIssue({ code: 'custom', path: [key], message: 'Obrigatória com AI_PROVIDER=oci' });
  }
});

export type Env = z.infer<typeof schema>;
export const loadEnv = (source: NodeJS.ProcessEnv = process.env): Env => schema.parse(source);
