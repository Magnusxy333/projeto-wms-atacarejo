# Copiloto com OCI Generative AI

O padrão é `AI_PROVIDER=mock`, que não usa credencial nem rede. Siga este guia só para usar a OCI.

## 1. Pré-requisitos
- Tenancy inscrita em uma região com o serviço Generative AI e com o modelo escolhido.
- Um modelo de chat no formato **GENERIC** (por exemplo, da família Meta Llama).
  Modelos Cohere usam outro formato e não são suportados por este adaptador.
- Policy para o usuário ou grupo dinâmico, no compartimento:
  `Allow group <grupo> to use generative-ai-family in compartment <compartimento>`
  (com instance principal: `Allow dynamic-group <grupo> to ...`).

## 2. Variáveis no `.env`
```
AI_PROVIDER=oci
OCI_AUTH=config_file
OCI_CONFIG_PROFILE=DEFAULT
OCI_COMPARTMENT_ID=ocid1.compartment.oc1..xxxx
OCI_GENAI_ENDPOINT=https://inference.generativeai.<regiao>.oci.oraclecloud.com
OCI_GENAI_MODEL_ID=<OCID ou nome do modelo>
AI_TIMEOUT_MS=30000
OCI_CONFIG_DIR=C:/Users/<voce>/.oci
```
Um `OCI_GENAI_MODEL_ID` iniciado por `ocid1.generativeaiendpoint` é tratado como endpoint dedicado.

## 3. Autenticação

**Arquivo de configuração (desenvolvimento).** No `config`, o `key_file` deve apontar para o caminho
**dentro do container**, por exemplo `/home/node/.oci/oci_api_key.pem`. Se preferir não alterar o seu
`~/.oci`, copie a pasta e aponte `OCI_CONFIG_DIR` para a cópia. Suba com:
```
docker compose -f docker-compose.yml -f docker-compose.web.yml -f docker-compose.oci.yml up -d --build
```

**Instance principal (VM na OCI).** Use `OCI_AUTH=instance_principal`, sem o `docker-compose.oci.yml`.

Credenciais nunca entram no repositório nem na imagem.

## 4. Conferência
Gere um plano na aba Copiloto. Se vier o erro de plano inválido, o motivo fica no banco:
```sql
SELECT id, model_id, latency_ms, error_message
  FROM copilot_reports WHERE status = 'ERRO' ORDER BY id DESC LIMIT 5;
```

## 5. O que é enviado à OCI
O snapshot: SKU, nome de produto, lote, validade, quantidade, endereço e nome de fornecedor.
Nenhum dado de usuário é enviado.
