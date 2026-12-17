// Leitura do GA4 no BigQuery — roda somente no servidor. Apenas SELECT, apenas agregados.
import {
  type BqResponse,
  type Ga4Data,
  type Ga4Result,
  GA4_CACHE_MS,
  bqRows,
  classifyDatasetCheck,
  fillDays,
  ga4Period,
  isAmbiguousAccessError,
  isMissingTablesError,
  optNum,
  reqBool,
  reqNum,
  saoPauloToday,
} from "./ga4";
import { leadFromRow } from "./leads";

const PROJECT = "investsmart-intelligence";
const DATASET = "analytics_352116736";
const LOCATION = "southamerica-east1";
const SCOPE = "https://www.googleapis.com/auth/bigquery.readonly";
// Trava de custo nativa do BigQuery: a consulta falha antes de rodar se passar de 1 GB.
const MAX_BYTES_BILLED = "1073741824";

const BASE = `
WITH base AS (
  SELECT
    user_pseudo_id, event_name, event_timestamp, _TABLE_SUFFIX AS sufixo,
    (SELECT value.int_value FROM UNNEST(event_params) WHERE key = 'ga_session_id' LIMIT 1) AS sid,
    NET.HOST((SELECT value.string_value FROM UNNEST(event_params) WHERE key = 'page_location' LIMIT 1)) AS dominio,
    (SELECT value.int_value FROM UNNEST(event_params) WHERE key = 'engagement_time_msec' LIMIT 1) AS eng,
    (SELECT COALESCE(value.string_value, CAST(value.int_value AS STRING)) FROM UNNEST(event_params) WHERE key = 'form_id' LIMIT 1) AS form_id,
    (SELECT value.string_value FROM UNNEST(event_params) WHERE key = 'lead_type' LIMIT 1) AS lead_type,
    (SELECT value.string_value FROM UNNEST(event_params) WHERE key = 'lead_ref' LIMIT 1) AS lead_ref
  FROM \`${PROJECT}.${DATASET}.events_*\`
  WHERE _TABLE_SUFFIX BETWEEN FORMAT_DATE('%Y%m%d', DATE_SUB(CURRENT_DATE('America/Sao_Paulo'), INTERVAL 30 DAY))
    AND FORMAT_DATE('%Y%m%d', CURRENT_DATE('America/Sao_Paulo'))
),
e AS (
  SELECT *,
    (event_name = 'generate_lead' AND IFNULL(form_id, '') != '' AND IFNULL(lead_type, '') != 'teste') AS is_lead,
    -- O mesmo envio chega duas vezes ao GA4: conta-se o lead_ref, não o evento.
    COALESCE(lead_ref, CONCAT(IFNULL(user_pseudo_id, 'sem-cookie'), '.', CAST(event_timestamp AS STRING))) AS lead_key,
    CONCAT(user_pseudo_id, '.', CAST(sid AS STRING)) AS sess
  FROM base
)`;
const LEADS_DISTINTOS = "COUNT(DISTINCT IF(is_lead, lead_key, NULL))";

const Q_TOTALS = `${BASE}
SELECT COUNT(DISTINCT user_pseudo_id) AS usuarios, COUNT(DISTINCT sess) AS sessoes,
  COUNTIF(event_name = 'page_view') AS page_views, ${LEADS_DISTINTOS} AS leads,
  MIN(sufixo) AS primeira_tabela, MAX(sufixo) AS ultima_tabela
FROM e`;

const Q_DAYS = `${BASE}
SELECT FORMAT_DATE('%Y-%m-%d', DATE(TIMESTAMP_MICROS(event_timestamp), 'America/Sao_Paulo')) AS dia,
  COUNT(DISTINCT user_pseudo_id) AS usuarios, COUNT(DISTINCT sess) AS sessoes, ${LEADS_DISTINTOS} AS leads
FROM e GROUP BY dia ORDER BY dia`;

const Q_DOMAINS = `${BASE}
SELECT dominio, COUNT(DISTINCT user_pseudo_id) AS usuarios, COUNT(DISTINCT sess) AS sessoes,
  COUNTIF(event_name = 'page_view') AS page_views,
  ROUND(SAFE_DIVIDE(SUM(eng), COUNT(DISTINCT user_pseudo_id)) / 1000, 1) AS engajamento_seg,
  ${LEADS_DISTINTOS} AS leads
FROM e WHERE dominio IS NOT NULL AND dominio != ''
GROUP BY dominio ORDER BY usuarios DESC LIMIT 25`;

const Q_JOURNEY = `${BASE},
lead_users AS (
  SELECT user_pseudo_id, MIN(event_timestamp) AS first_lead_ts,
    ARRAY_AGG(lead_type ORDER BY event_timestamp LIMIT 1)[SAFE_OFFSET(0)] AS tipo
  FROM e WHERE is_lead GROUP BY user_pseudo_id
),
j AS (
  SELECT l.user_pseudo_id, l.tipo,
    ARRAY_AGG(e.dominio IGNORE NULLS ORDER BY e.event_timestamp LIMIT 1)[SAFE_OFFSET(0)] AS primeiro_dominio,
    COUNT(DISTINCT e.dominio) AS n_dominios
  FROM lead_users l JOIN e ON e.user_pseudo_id = l.user_pseudo_id AND e.event_timestamp <= l.first_lead_ts
  GROUP BY l.user_pseudo_id, l.tipo
)
SELECT primeiro_dominio, tipo AS tipo_lead, COUNT(*) AS leads, ROUND(AVG(n_dominios), 1) AS media_dominios
FROM j GROUP BY primeiro_dominio, tipo_lead ORDER BY leads DESC LIMIT 50`;

// Origem dos leads: só parâmetros do link gravados pelo GA4 (gclid, fbclid, UTM) e o referenciador.
// Nenhum dado de plataforma de anúncios (gasto, impressões, cliques, CPC, CPL) é consultado.
// String.raw preserva as barras das expressões regulares do SQL.
const EVENTS = "`" + `${PROJECT}.${DATASET}.events_*` + "`";
export const Q_ORIGIN = String.raw`
WITH ev AS (
  SELECT user_pseudo_id, event_timestamp, event_name,
    (SELECT value.int_value FROM UNNEST(event_params) WHERE key = 'ga_session_id') AS sessao,
    (SELECT value.string_value FROM UNNEST(event_params) WHERE key = 'page_location') AS url,
    (SELECT value.string_value FROM UNNEST(event_params) WHERE key = 'page_referrer') AS ref,
    (SELECT COALESCE(value.string_value, CAST(value.int_value AS STRING)) FROM UNNEST(event_params) WHERE key = 'form_id') AS form_id,
    (SELECT value.string_value FROM UNNEST(event_params) WHERE key = 'lead_type') AS lead_type
  FROM ${EVENTS}
  WHERE _TABLE_SUFFIX BETWEEN FORMAT_DATE('%Y%m%d', DATE_SUB(CURRENT_DATE('America/Sao_Paulo'), INTERVAL 30 DAY)) AND FORMAT_DATE('%Y%m%d', CURRENT_DATE('America/Sao_Paulo'))
),
toque AS (
  SELECT user_pseudo_id, sessao, event_timestamp,
    CASE
      WHEN REGEXP_CONTAINS(url, r'[?&](gclid|gbraid|wbraid)=') THEN 'Google Ads'
      WHEN REGEXP_CONTAINS(url, r'[?&]fbclid=') OR LOWER(REGEXP_EXTRACT(url, r'[?&]utm_source=([^&#]*)')) IN ('facebook', 'instagram', 'meta', 'fb', 'ig') THEN 'Meta Ads'
      WHEN REGEXP_EXTRACT(url, r'[?&]utm_source=([^&#]*)') IS NOT NULL THEN 'Outra campanha (UTM)'
      WHEN REGEXP_CONTAINS(NET.HOST(ref), r'(^|\.)(google|bing|yahoo|duckduckgo)\.') THEN 'Busca orgânica'
      WHEN ref IS NOT NULL AND NOT REGEXP_CONTAINS(NET.HOST(ref), r'investsmart|lovable\.app') THEN 'Outro site'
      ELSE 'Direto / sem origem'
    END AS canal,
    REGEXP_EXTRACT(url, r'[?&]utm_campaign=([^&#]*)') AS campanha
  FROM ev
  WHERE event_name IN ('session_start', 'page_view')
),
leads AS (
  SELECT user_pseudo_id, MIN(event_timestamp) AS ts,
    ARRAY_AGG(sessao IGNORE NULLS ORDER BY event_timestamp LIMIT 1)[SAFE_OFFSET(0)] AS sessao_lead
  FROM ev
  WHERE event_name = 'generate_lead' AND IFNULL(form_id, '') != '' AND IFNULL(lead_type, '') != 'teste'
  GROUP BY user_pseudo_id
),
por_lead AS (
  SELECT l.user_pseudo_id,
    ARRAY_AGG(STRUCT(t.canal, t.campanha) ORDER BY t.event_timestamp LIMIT 1)[SAFE_OFFSET(0)] AS primeiro,
    ARRAY_AGG(IF(t.sessao = l.sessao_lead, STRUCT(t.canal, t.campanha), NULL) IGNORE NULLS ORDER BY t.event_timestamp LIMIT 1)[SAFE_OFFSET(0)] AS ultimo
  FROM leads l LEFT JOIN toque t ON t.user_pseudo_id = l.user_pseudo_id AND t.event_timestamp <= l.ts
  GROUP BY l.user_pseudo_id
)
SELECT IFNULL(primeiro.canal, 'Direto / sem origem') AS canal_primeiro_contato,
  IFNULL(ultimo.canal, 'Direto / sem origem') AS canal_sessao_do_lead,
  IFNULL(COALESCE(ultimo.campanha, primeiro.campanha), '(sem campanha)') AS campanha,
  COUNT(*) AS leads
FROM por_lead
GROUP BY 1, 2, 3
ORDER BY leads DESC
LIMIT 50`;

// Tempo de permanência: tempo ativo (engagement_time_msec) por visita, por domínio e por página.
const DWELL_EV = String.raw`
WITH ev AS (
  SELECT user_pseudo_id, event_name,
    (SELECT value.int_value FROM UNNEST(event_params) WHERE key = 'ga_session_id') AS sessao,
    (SELECT value.string_value FROM UNNEST(event_params) WHERE key = 'page_location') AS url,
    (SELECT value.int_value FROM UNNEST(event_params) WHERE key = 'engagement_time_msec') AS eng
  FROM ${EVENTS}
  WHERE _TABLE_SUFFIX BETWEEN FORMAT_DATE('%Y%m%d', DATE_SUB(CURRENT_DATE('America/Sao_Paulo'), INTERVAL 30 DAY)) AND FORMAT_DATE('%Y%m%d', CURRENT_DATE('America/Sao_Paulo'))
),`;
export const Q_DWELL_DOMAINS = String.raw`${DWELL_EV}
dominio_sessao AS (
  SELECT NET.HOST(url) AS dominio,
    CONCAT(user_pseudo_id, '.', CAST(sessao AS STRING)) AS sess,
    SUM(IFNULL(eng, 0)) / 1000 AS seg,
    COUNTIF(event_name = 'page_view') AS paginas
  FROM ev
  WHERE url IS NOT NULL AND sessao IS NOT NULL
  GROUP BY 1, 2
)
SELECT dominio,
  COUNT(*) AS sessoes,
  ROUND(AVG(seg), 1) AS tempo_medio_seg,
  ROUND(APPROX_QUANTILES(seg, 100)[OFFSET(50)], 1) AS tempo_mediano_seg,
  ROUND(AVG(paginas), 1) AS paginas_por_sessao,
  ROUND(100 * COUNTIF(seg < 10) / COUNT(*), 1) AS pct_menos_10s,
  ROUND(100 * COUNTIF(seg >= 60) / COUNT(*), 1) AS pct_mais_1min
FROM dominio_sessao
WHERE dominio IS NOT NULL
GROUP BY dominio
ORDER BY sessoes DESC
LIMIT 25`;
export const Q_DWELL_PAGES = String.raw`${DWELL_EV}
pagina_sessao AS (
  SELECT NET.HOST(url) AS dominio,
    IFNULL(NULLIF(REGEXP_REPLACE(REGEXP_EXTRACT(url, r'^https?://[^/?#]+(/[^?#]*)?'), r'/+$', ''), ''), '/') AS pagina,
    CONCAT(user_pseudo_id, '.', CAST(sessao AS STRING)) AS sess,
    SUM(IFNULL(eng, 0)) / 1000 AS seg
  FROM ev
  WHERE url IS NOT NULL AND sessao IS NOT NULL
  GROUP BY 1, 2, 3
)
SELECT dominio, pagina,
  COUNT(*) AS sessoes,
  ROUND(AVG(seg), 1) AS tempo_medio_seg,
  ROUND(APPROX_QUANTILES(seg, 100)[OFFSET(50)], 1) AS tempo_mediano_seg,
  ROUND(100 * COUNTIF(seg < 10) / COUNT(*), 1) AS pct_menos_10s,
  ROUND(100 * COUNTIF(seg >= 60) / COUNT(*), 1) AS pct_mais_1min
FROM pagina_sessao
WHERE dominio IS NOT NULL
GROUP BY dominio, pagina
HAVING sessoes >= 5
ORDER BY sessoes DESC
LIMIT 50`;

// Rolagem e seções: marcos de 25/50/75% (scroll_depth) e seções vistas (section_view) só existem
// em investsmart.com.br desde 15/12/2026; o marco de 90% vem do evento padrão scroll do GA4.
const WINDOW = String.raw`_TABLE_SUFFIX BETWEEN FORMAT_DATE('%Y%m%d', DATE_SUB(CURRENT_DATE('America/Sao_Paulo'), INTERVAL 30 DAY)) AND FORMAT_DATE('%Y%m%d', CURRENT_DATE('America/Sao_Paulo'))`;
export const Q_SCROLL_PAGES = String.raw`
WITH ev AS (
  SELECT user_pseudo_id, event_name,
    (SELECT value.int_value FROM UNNEST(event_params) WHERE key = 'ga_session_id') AS sessao,
    (SELECT value.string_value FROM UNNEST(event_params) WHERE key = 'page_location') AS url,
    (SELECT COALESCE(value.int_value, SAFE_CAST(value.double_value AS INT64), SAFE_CAST(value.string_value AS INT64)) FROM UNNEST(event_params) WHERE key = 'percent_scrolled') AS pct
  FROM ${EVENTS}
  WHERE ${WINDOW}
    AND event_name IN ('page_view', 'scroll', 'scroll_depth')
),
pagina_sessao AS (
  SELECT NET.HOST(url) AS dominio,
    IFNULL(NULLIF(REGEXP_REPLACE(REGEXP_EXTRACT(url, r'^https?://[^/?#]+(/[^?#]*)?'), r'/+$', ''), ''), '/') AS pagina,
    CONCAT(user_pseudo_id, '.', CAST(sessao AS STRING)) AS sess,
    COUNTIF(event_name = 'page_view') AS views,
    COUNTIF(event_name = 'scroll_depth') AS marcos,
    GREATEST(
      IFNULL(MAX(IF(event_name = 'scroll_depth', pct, NULL)), 0),
      IF(COUNTIF(event_name = 'scroll') > 0, 90, 0)
    ) AS profundidade
  FROM ev
  WHERE url IS NOT NULL AND sessao IS NOT NULL
  GROUP BY 1, 2, 3
)
SELECT dominio, pagina,
  COUNT(*) AS sessoes,
  COUNTIF(marcos > 0) > 0 AS medido_por_marcos,
  ROUND(100 * COUNTIF(profundidade >= 25) / COUNT(*), 1) AS pct_25,
  ROUND(100 * COUNTIF(profundidade >= 50) / COUNT(*), 1) AS pct_50,
  ROUND(100 * COUNTIF(profundidade >= 75) / COUNT(*), 1) AS pct_75,
  ROUND(100 * COUNTIF(profundidade >= 90) / COUNT(*), 1) AS pct_90
FROM pagina_sessao
WHERE dominio IS NOT NULL AND views > 0
GROUP BY dominio, pagina
HAVING sessoes >= 5
ORDER BY sessoes DESC
LIMIT 50`;
export const Q_SECTIONS = String.raw`
WITH ev AS (
  SELECT user_pseudo_id, event_name,
    (SELECT value.int_value FROM UNNEST(event_params) WHERE key = 'ga_session_id') AS sessao,
    (SELECT value.string_value FROM UNNEST(event_params) WHERE key = 'page_location') AS url,
    (SELECT COALESCE(value.int_value, SAFE_CAST(value.double_value AS INT64), SAFE_CAST(value.string_value AS INT64)) FROM UNNEST(event_params) WHERE key = 'section_index') AS idx,
    (SELECT COALESCE(value.int_value, SAFE_CAST(value.double_value AS INT64), SAFE_CAST(value.string_value AS INT64)) FROM UNNEST(event_params) WHERE key = 'section_total') AS total,
    (SELECT value.string_value FROM UNNEST(event_params) WHERE key = 'section_name') AS nome
  FROM ${EVENTS}
  WHERE ${WINDOW}
    AND event_name IN ('page_view', 'section_view')
),
base AS (
  SELECT NET.HOST(url) AS dominio,
    IFNULL(NULLIF(REGEXP_REPLACE(REGEXP_EXTRACT(url, r'^https?://[^/?#]+(/[^?#]*)?'), r'/+$', ''), ''), '/') AS pagina,
    CONCAT(user_pseudo_id, '.', CAST(sessao AS STRING)) AS sess,
    event_name, idx, total, nome
  FROM ev
  WHERE url IS NOT NULL AND sessao IS NOT NULL
),
paginas AS (
  SELECT dominio, pagina, COUNT(DISTINCT sess) AS sessoes_pagina
  FROM base WHERE event_name = 'page_view' AND dominio IS NOT NULL
  GROUP BY 1, 2
  HAVING sessoes_pagina >= 5
),
secoes AS (
  SELECT dominio, pagina, idx,
    MAX(total) AS total_secoes,
    APPROX_TOP_COUNT(nome, 1)[OFFSET(0)].value AS nome_secao,
    COUNT(DISTINCT sess) AS sessoes_viram
  FROM base
  WHERE event_name = 'section_view' AND idx IS NOT NULL
  GROUP BY 1, 2, 3
)
SELECT s.dominio, s.pagina, s.idx AS secao, s.total_secoes, s.nome_secao,
  p.sessoes_pagina, s.sessoes_viram,
  ROUND(LEAST(100, 100 * s.sessoes_viram / p.sessoes_pagina), 1) AS pct_viram
FROM secoes s
JOIN paginas p USING (dominio, pagina)
ORDER BY p.sessoes_pagina DESC, s.dominio, s.pagina, s.idx
LIMIT 300`;

// Leads & conversões: uma linha por lead (lead_ref), com a visita da conversão, o primeiro
// contato e o caminho de páginas até o envio. Sem cookies (user_pseudo_id nulo) só há o
// próprio evento do envio. patrimonio_faixa e conta_xp vêm do envio do formulário (desde 17/12/2026).
export const Q_LEADS = String.raw`
WITH ev AS (
  SELECT user_pseudo_id, event_name, event_timestamp,
    (SELECT value.int_value FROM UNNEST(event_params) WHERE key = 'ga_session_id') AS sessao,
    (SELECT value.string_value FROM UNNEST(event_params) WHERE key = 'page_location') AS url,
    (SELECT value.string_value FROM UNNEST(event_params) WHERE key = 'page_referrer') AS ref,
    (SELECT COALESCE(value.string_value, CAST(value.int_value AS STRING)) FROM UNNEST(event_params) WHERE key = 'form_id') AS form_id,
    (SELECT value.string_value FROM UNNEST(event_params) WHERE key = 'lead_type') AS lead_type,
    (SELECT value.string_value FROM UNNEST(event_params) WHERE key = 'lead_ref') AS lead_ref,
    (SELECT value.string_value FROM UNNEST(event_params) WHERE key = 'patrimonio_faixa') AS faixa,
    (SELECT value.string_value FROM UNNEST(event_params) WHERE key = 'conta_xp') AS conta_xp
  FROM ${EVENTS}
  WHERE ${WINDOW}
),
leads AS (
  SELECT
    COALESCE(lead_ref, CONCAT(IFNULL(user_pseudo_id, 'sem-cookie'), '.', CAST(event_timestamp AS STRING))) AS lead_key,
    ARRAY_AGG(STRUCT(user_pseudo_id, sessao, event_timestamp AS ts, url, ref, form_id, lead_type, faixa, conta_xp)
      ORDER BY user_pseudo_id IS NULL, event_timestamp LIMIT 1)[OFFSET(0)] AS l
  FROM ev
  WHERE event_name = 'generate_lead' AND IFNULL(form_id, '') != '' AND IFNULL(lead_type, '') != 'teste'
  GROUP BY lead_key
),
toques AS (
  SELECT user_pseudo_id, sessao, event_timestamp AS ts, event_name, url, ref
  FROM ev
  WHERE user_pseudo_id IS NOT NULL AND event_name IN ('session_start', 'page_view') AND url IS NOT NULL
),
j AS (
  SELECT
    ld.lead_key,
    FORMAT_TIMESTAMP('%Y-%m-%dT%H:%M:%SZ', TIMESTAMP_MICROS(ld.l.ts)) AS quando,
    ld.l.form_id, ld.l.lead_type, ld.l.url AS url_lead, ld.l.ref AS ref_lead, ld.l.faixa, ld.l.conta_xp,
    ld.l.user_pseudo_id IS NOT NULL AS com_cookies,
    ARRAY_AGG(STRUCT(t.url, t.ref) ORDER BY t.ts LIMIT 1)[SAFE_OFFSET(0)] AS primeiro,
    ARRAY_AGG(IF(t.sessao = ld.l.sessao, STRUCT(t.url, t.ref), NULL) IGNORE NULLS ORDER BY t.ts LIMIT 1)[SAFE_OFFSET(0)] AS sessao_lead,
    STRING_AGG(IF(t.event_name = 'page_view', REGEXP_EXTRACT(t.url, r'^https?://([^?#]*)'), NULL), ' | ' ORDER BY t.ts LIMIT 40) AS caminho,
    COUNT(DISTINCT t.sessao) AS sessoes,
    MIN(t.ts) AS primeiro_ts
  FROM leads ld
  LEFT JOIN toques t ON t.user_pseudo_id = ld.l.user_pseudo_id AND t.ts <= ld.l.ts
  GROUP BY 1, 2, 3, 4, 5, 6, 7, 8, 9
)
SELECT lead_key, quando, form_id, lead_type, url_lead, ref_lead, faixa, conta_xp, com_cookies,
  primeiro.url AS primeiro_url, primeiro.ref AS primeiro_ref,
  sessao_lead.url AS sessao_url, sessao_lead.ref AS sessao_ref,
  caminho, sessoes, primeiro_ts
FROM j
ORDER BY quando DESC
LIMIT 500`;

class MissingTables extends Error {}
class AmbiguousAccess extends Error {}

/** Confere, com o mesmo token, se o conjunto de dados existe e se já tem tabelas events_*. */
async function checkDataset(token: string): Promise<"no_tables" | "error"> {
  const base = `https://bigquery.googleapis.com/bigquery/v2/projects/${PROJECT}/datasets/${DATASET}`;
  const headers = { authorization: "Bearer " + token };
  const dataset = await fetch(base, { headers, signal: AbortSignal.timeout(12_000) });
  if (dataset.status !== 200) return classifyDatasetCheck(dataset.status, null);
  const list = await fetch(base + "/tables?maxResults=1000", {
    headers,
    signal: AbortSignal.timeout(12_000),
  });
  if (!list.ok) return "error";
  const body = (await list.json()) as {
    nextPageToken?: string;
    tables?: { tableReference?: { tableId?: string } }[];
  };
  const ids = (body.tables ?? []).flatMap((t) =>
    t.tableReference?.tableId ? [t.tableReference.tableId] : [],
  );
  // Listagem incompleta não prova ausência: sem events_* e com mais páginas, mantém erro.
  if (body.nextPageToken && !ids.some((id) => id.startsWith("events_"))) return "error";
  return classifyDatasetCheck(200, ids);
}

const b64url = (input: ArrayBuffer | string) => {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : new Uint8Array(input);
  let bin = "";
  for (const byte of bytes) bin += String.fromCharCode(byte);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

async function accessToken(clientEmail: string, privateKeyPem: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const unsigned =
    b64url(JSON.stringify({ alg: "RS256", typ: "JWT" })) +
    "." +
    b64url(
      JSON.stringify({
        iss: clientEmail,
        scope: SCOPE,
        aud: "https://oauth2.googleapis.com/token",
        iat: now,
        exp: now + 3600,
      }),
    );
  const der = Uint8Array.from(
    atob(privateKeyPem.replace(/-----[A-Z ]+-----/g, "").replace(/\s+/g, "")),
    (ch) => ch.charCodeAt(0),
  );
  const key = await crypto.subtle.importKey(
    "pkcs8",
    der,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(unsigned),
  );
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: unsigned + "." + b64url(signature),
    }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) {
    console.error(`GA4/BigQuery OAuth falhou [${response.status}]: ${await response.text()}`);
    throw new Error(`A conta de serviço não foi aceita pelo Google (HTTP ${response.status}).`);
  }
  const body = (await response.json()) as { access_token?: unknown };
  if (typeof body.access_token !== "string") throw new Error("O Google não devolveu um token.");
  return body.access_token;
}

async function runQuery(
  token: string,
  query: string,
  maxResults = 100,
): Promise<Record<string, string | null>[]> {
  const response = await fetch(
    `https://bigquery.googleapis.com/bigquery/v2/projects/${PROJECT}/queries`,
    {
      method: "POST",
      headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      body: JSON.stringify({
        query,
        useLegacySql: false,
        location: LOCATION,
        maximumBytesBilled: MAX_BYTES_BILLED,
        timeoutMs: 30_000,
        maxResults,
      }),
      signal: AbortSignal.timeout(40_000),
    },
  );
  if (!response.ok) {
    const text = await response.text();
    let message = text;
    try {
      message = (JSON.parse(text) as { error?: { message?: string } }).error?.message ?? text;
    } catch {
      // corpo não é JSON; usa o texto bruto
    }
    if (isMissingTablesError(response.status, message)) throw new MissingTables(message);
    if (isAmbiguousAccessError(response.status, message)) throw new AmbiguousAccess(message);
    console.error(`GA4/BigQuery consulta falhou [${response.status}]: ${text}`);
    throw new Error(`O BigQuery recusou a consulta (HTTP ${response.status}).`);
  }
  const body = (await response.json()) as BqResponse;
  if (body.jobComplete === false) throw new Error("A consulta ao BigQuery não terminou a tempo.");
  return bqRows(body);
}

// Uma única entrada pequena de agregados, reaproveitada por 15 minutos na mesma instância.
let cached: { at: number; data: Ga4Data } | null = null;

export async function readGa4(rawSecret: string | undefined): Promise<Ga4Result> {
  if (!rawSecret?.trim()) return { status: "not_configured" };
  if (cached && Date.now() - cached.at < GA4_CACHE_MS) return { status: "ok", data: cached.data };
  let clientEmail: string;
  let privateKey: string;
  try {
    const parsed = JSON.parse(rawSecret) as { client_email?: unknown; private_key?: unknown };
    if (typeof parsed.client_email !== "string" || typeof parsed.private_key !== "string")
      throw new Error("campos ausentes");
    clientEmail = parsed.client_email;
    privateKey = parsed.private_key;
  } catch {
    return {
      status: "error",
      message: "O segredo GCP_SERVICE_ACCOUNT_JSON não é um JSON de conta de serviço válido.",
    };
  }
  let token: string | null = null;
  try {
    token = await accessToken(clientEmail, privateKey);
    const bearer = token;
    // Três lotes (4 + 3 + 2): o servidor aceita no máximo 6 chamadas externas simultâneas.
    const [totals, days, domains, journey] = await Promise.all([
      runQuery(bearer, Q_TOTALS),
      runQuery(bearer, Q_DAYS),
      runQuery(bearer, Q_DOMAINS),
      runQuery(bearer, Q_JOURNEY),
    ]);
    const [origins, dwellDomains, dwellPages] = await Promise.all([
      runQuery(bearer, Q_ORIGIN),
      runQuery(bearer, Q_DWELL_DOMAINS),
      runQuery(bearer, Q_DWELL_PAGES),
    ]);
    const [scrollPages, sections, leadRows] = await Promise.all([
      runQuery(bearer, Q_SCROLL_PAGES),
      runQuery(bearer, Q_SECTIONS),
      runQuery(bearer, Q_LEADS, 500),
    ]);
    const t = totals[0];
    if (!t) throw new Error("O BigQuery não devolveu os totais.");
    const now = new Date();
    const period = ga4Period(t["primeira_tabela"], t["ultima_tabela"]);
    const data: Ga4Data = {
      totals: {
        usuarios: reqNum(t["usuarios"], "usuarios"),
        sessoes: reqNum(t["sessoes"], "sessoes"),
        pageViews: reqNum(t["page_views"], "page_views"),
        leads: reqNum(t["leads"], "leads"),
      },
      period,
      days: fillDays(
        days.flatMap((row) =>
          row["dia"]
            ? [
                {
                  dia: row["dia"],
                  usuarios: reqNum(row["usuarios"], "usuarios"),
                  sessoes: reqNum(row["sessoes"], "sessoes"),
                  leads: reqNum(row["leads"], "leads"),
                },
              ]
            : [],
        ),
        saoPauloToday(now),
        period.inicio,
      ),
      domains: domains.flatMap((row) =>
        row["dominio"]
          ? [
              {
                dominio: row["dominio"],
                usuarios: reqNum(row["usuarios"], "usuarios"),
                sessoes: reqNum(row["sessoes"], "sessoes"),
                pageViews: reqNum(row["page_views"], "page_views"),
                engajamentoMedioSeg: optNum(row["engajamento_seg"]),
                leads: reqNum(row["leads"], "leads"),
              },
            ]
          : [],
      ),
      journey: journey.map((row) => ({
        primeiroDominio: row["primeiro_dominio"] ?? null,
        tipoLead: row["tipo_lead"] ?? null,
        leads: reqNum(row["leads"], "leads"),
        mediaDominios: optNum(row["media_dominios"]),
      })),
      origins: origins.map((row) => {
        const primeiro = row["canal_primeiro_contato"];
        const sessao = row["canal_sessao_do_lead"];
        const campanha = row["campanha"];
        if (!primeiro || !sessao || !campanha)
          throw new Error("Resposta do BigQuery sem canal ou campanha na origem dos leads.");
        return {
          canalPrimeiroContato: primeiro,
          canalSessaoDoLead: sessao,
          campanha,
          leads: reqNum(row["leads"], "leads"),
        };
      }),
      dwellDomains: dwellDomains.flatMap((row) =>
        row["dominio"]
          ? [
              {
                dominio: row["dominio"],
                sessoes: reqNum(row["sessoes"], "sessoes"),
                tempoMedioSeg: optNum(row["tempo_medio_seg"]),
                tempoMedianoSeg: optNum(row["tempo_mediano_seg"]),
                paginasPorSessao: optNum(row["paginas_por_sessao"]),
                pctMenos10s: optNum(row["pct_menos_10s"]),
                pctMais1min: optNum(row["pct_mais_1min"]),
              },
            ]
          : [],
      ),
      dwellPages: dwellPages.flatMap((row) =>
        row["dominio"] && row["pagina"]
          ? [
              {
                dominio: row["dominio"],
                pagina: row["pagina"],
                sessoes: reqNum(row["sessoes"], "sessoes"),
                tempoMedioSeg: optNum(row["tempo_medio_seg"]),
                tempoMedianoSeg: optNum(row["tempo_mediano_seg"]),
                pctMenos10s: optNum(row["pct_menos_10s"]),
                pctMais1min: optNum(row["pct_mais_1min"]),
              },
            ]
          : [],
      ),
      scrollPages: scrollPages.flatMap((row) =>
        row["dominio"] && row["pagina"]
          ? [
              {
                dominio: row["dominio"],
                pagina: row["pagina"],
                sessoes: reqNum(row["sessoes"], "sessoes"),
                medidoPorMarcos: reqBool(row["medido_por_marcos"], "medido_por_marcos"),
                pct25: optNum(row["pct_25"]),
                pct50: optNum(row["pct_50"]),
                pct75: optNum(row["pct_75"]),
                pct90: optNum(row["pct_90"]),
              },
            ]
          : [],
      ),
      sections: sections.flatMap((row) =>
        row["dominio"] && row["pagina"]
          ? [
              {
                dominio: row["dominio"],
                pagina: row["pagina"],
                secao: reqNum(row["secao"], "secao"),
                totalSecoes: optNum(row["total_secoes"]),
                nomeSecao: row["nome_secao"] || null,
                sessoesPagina: reqNum(row["sessoes_pagina"], "sessoes_pagina"),
                sessoesViram: reqNum(row["sessoes_viram"], "sessoes_viram"),
                pctViram: optNum(row["pct_viram"]),
              },
            ]
          : [],
      ),
      leads: leadRows.flatMap((row) => {
        const lead = leadFromRow(row);
        return lead ? [lead] : [];
      }),
      readAt: now.toISOString(),
    };
    cached = { at: Date.now(), data };
    return { status: "ok", data };
  } catch (error) {
    if (error instanceof MissingTables) return { status: "no_tables" };
    if (error instanceof AmbiguousAccess) {
      let verdict: "no_tables" | "error" = "error";
      try {
        if (token) verdict = await checkDataset(token);
      } catch (checkError) {
        console.error(checkError);
      }
      if (verdict === "no_tables") return { status: "no_tables" };
      console.error(`GA4/BigQuery consulta falhou [403]: ${error.message}`);
      return { status: "error", message: "O BigQuery recusou a consulta (HTTP 403)." };
    }
    console.error(error);
    return {
      status: "error",
      message: error instanceof Error ? error.message : "Falha na leitura do BigQuery.",
    };
  }
}
