// Site & LPs (GA4): tipos e funções puras, seguras para o navegador.
// Nenhum nome, e-mail ou telefone trafega por aqui: só agregados e, em `leads`, origem e
// caminho de cada envio identificados por um trecho do lead_ref aleatório.
import type { Ga4Lead } from "./leads";

export const GA4_NO_TABLES_MESSAGE =
  "O GA4 ainda não tem tabelas no BigQuery. A exportação diária foi ligada em 15/12/2026; os números aparecem quando chegar a primeira tabela.";
export const GA4_NOT_CONFIGURED_MESSAGE = "Conexão com o BigQuery não configurada";
export const GA4_WINDOW_DAYS = 30;
/**
 * Versão do formato da resposta, enviada na URL do GET. Aumente sempre que mudar
 * campos de Ga4Data: a URL nova impede que caches devolvam o formato anterior.
 */
export const GA4_SCHEMA_VERSION = 3;
export const GA4_CACHE_MS = 15 * 60 * 1000;

export interface Ga4Totals {
  usuarios: number;
  sessoes: number;
  pageViews: number;
  leads: number;
}
export interface Ga4Day {
  dia: string;
  usuarios: number;
  sessoes: number;
  leads: number;
}
export interface Ga4Domain {
  dominio: string;
  usuarios: number;
  sessoes: number;
  pageViews: number;
  engajamentoMedioSeg: number | null;
  leads: number;
}
export interface Ga4Journey {
  primeiroDominio: string | null;
  tipoLead: string | null;
  leads: number;
  mediaDominios: number | null;
}
export interface Ga4Origin {
  canalPrimeiroContato: string;
  canalSessaoDoLead: string;
  campanha: string;
  leads: number;
}
export interface Ga4DwellDomain {
  dominio: string;
  sessoes: number;
  tempoMedioSeg: number | null;
  tempoMedianoSeg: number | null;
  paginasPorSessao: number | null;
  pctMenos10s: number | null;
  pctMais1min: number | null;
}
export interface Ga4DwellPage {
  dominio: string;
  pagina: string;
  sessoes: number;
  tempoMedioSeg: number | null;
  tempoMedianoSeg: number | null;
  pctMenos10s: number | null;
  pctMais1min: number | null;
}
export interface Ga4ScrollPage {
  dominio: string;
  pagina: string;
  sessoes: number;
  /** false = página sem os marcos de 25/50/75% (só o marco padrão de 90% do GA4). */
  medidoPorMarcos: boolean;
  pct25: number | null;
  pct50: number | null;
  pct75: number | null;
  pct90: number | null;
}
export interface Ga4SectionRow {
  dominio: string;
  pagina: string;
  secao: number;
  totalSecoes: number | null;
  nomeSecao: string | null;
  sessoesPagina: number;
  sessoesViram: number;
  pctViram: number | null;
}
/** Período realmente coberto pelas tabelas diárias lidas (o export pode ter menos de 30 dias). */
export interface Ga4Period {
  inicio: string | null;
  fim: string | null;
  dias: number;
  /** true quando a janela de 30 dias já está toda coberta por tabelas. */
  completo: boolean;
}
export interface Ga4Data {
  totals: Ga4Totals;
  period: Ga4Period;
  days: Ga4Day[];
  domains: Ga4Domain[];
  journey: Ga4Journey[];
  origins: Ga4Origin[];
  dwellDomains: Ga4DwellDomain[];
  dwellPages: Ga4DwellPage[];
  scrollPages: Ga4ScrollPage[];
  sections: Ga4SectionRow[];
  /** Um item por lead (lead_ref), com origem e caminho; ver src/lib/leads.ts. */
  leads: Ga4Lead[];
  readAt: string;
}
export type Ga4Result =
  | { status: "ok"; data: Ga4Data }
  | { status: "not_configured" }
  | { status: "no_tables" }
  | { status: "error"; message: string };

export interface BqResponse {
  jobComplete?: boolean;
  schema?: { fields?: { name: string }[] };
  rows?: { f: { v: unknown }[] }[];
}

/** Converte a resposta do jobs.query em objetos {coluna: valor}; null continua null. */
export function bqRows(response: BqResponse): Record<string, string | null>[] {
  const fields = response.schema?.fields ?? [];
  return (response.rows ?? []).map((row) => {
    const out: Record<string, string | null> = {};
    fields.forEach((field, index) => {
      const value = row.f[index]?.v;
      out[field.name] = value == null ? null : String(value);
    });
    return out;
  });
}

/** Número obrigatório: valor ausente ou inválido derruba a leitura em vez de virar zero. */
export function reqNum(value: string | null | undefined, column: string): number {
  const n = value == null || value === "" ? NaN : Number(value);
  if (!Number.isFinite(n))
    throw new Error(`Resposta do BigQuery sem valor numérico em "${column}".`);
  return n;
}
/** Booleano obrigatório do BigQuery ("true"/"false"); ausente derruba a leitura. */
export function reqBool(value: string | null | undefined, column: string): boolean {
  if (value === "true") return true;
  if (value === "false") return false;
  throw new Error(`Resposta do BigQuery sem valor verdadeiro/falso em "${column}".`);
}
export function optNum(value: string | null | undefined): number | null {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Dataset ou tabelas events_* ainda inexistentes (exportação recém-ligada). */
export function isMissingTablesError(httpStatus: number, message: string): boolean {
  return (
    httpStatus === 404 ||
    /not found: (dataset|table)|does not match any table|was not found in location/i.test(message)
  );
}

/** 403 que o BigQuery devolve tanto para falta de permissão quanto para tabela inexistente. */
export function isAmbiguousAccessError(httpStatus: number, message: string): boolean {
  return httpStatus === 403 && /or perhaps it does not exist/i.test(message);
}

/**
 * Desempata o 403 ambíguo com a conferência direta do conjunto de dados:
 * dataset inexistente (404) ou existente sem nenhuma tabela events_* = ainda sem tabelas.
 * Qualquer outra resposta (sem acesso, listagem incompleta, tabelas presentes) continua erro real.
 */
export function classifyDatasetCheck(
  datasetStatus: number,
  tableIds: string[] | null,
): "no_tables" | "error" {
  if (datasetStatus === 404) return "no_tables";
  if (datasetStatus === 200 && tableIds && !tableIds.some((id) => id.startsWith("events_")))
    return "no_tables";
  return "error";
}

/** Data de hoje (AAAA-MM-DD) no fuso de São Paulo. */
export function saoPauloToday(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/**
 * 30 dias terminando ontem (a exportação é diária); dia sem linha no GA4 = 0 no gráfico.
 * Com firstDay (primeira tabela exportada), os dias anteriores à exportação ficam de fora:
 * não há dado para eles, e mostrá-los como 0 sugeriria ausência de visitas.
 */
export function fillDays(rows: Ga4Day[], today: string, firstDay?: string | null): Ga4Day[] {
  const byDay = new Map(rows.map((row) => [row.dia, row]));
  const base = new Date(today + "T00:00:00Z").getTime();
  const out: Ga4Day[] = [];
  for (let back = GA4_WINDOW_DAYS; back >= 1; back--) {
    const dia = new Date(base - back * 86_400_000).toISOString().slice(0, 10);
    if (firstDay && dia < firstDay) continue;
    out.push(byDay.get(dia) ?? { dia, usuarios: 0, sessoes: 0, leads: 0 });
  }
  return out;
}

/** Converte os sufixos AAAAMMDD da primeira e da última tabela lidas no período coberto. */
export function ga4Period(
  firstSuffix: string | null | undefined,
  lastSuffix: string | null | undefined,
): Ga4Period {
  const iso = (s: string | null | undefined) =>
    s && /^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : null;
  const inicio = iso(firstSuffix);
  const fim = iso(lastSuffix);
  if (!inicio || !fim || fim < inicio) return { inicio: null, fim: null, dias: 0, completo: false };
  const dias =
    Math.round((Date.parse(fim + "T00:00:00Z") - Date.parse(inicio + "T00:00:00Z")) / 86_400_000) +
    1;
  return { inicio, fim, dias, completo: dias >= GA4_WINDOW_DAYS };
}

/** Listas ausentes numa resposta antiga viram vazias, em vez de derrubar a tela. */
export function normalizeGa4Data(data: Ga4Data): Ga4Data {
  const list = <T>(v: T[] | undefined | null): T[] => (Array.isArray(v) ? v : []);
  return {
    ...data,
    days: list(data.days),
    domains: list(data.domains),
    journey: list(data.journey),
    origins: list(data.origins),
    dwellDomains: list(data.dwellDomains),
    dwellPages: list(data.dwellPages),
    scrollPages: list(data.scrollPages),
    sections: list(data.sections),
    leads: list(data.leads),
  };
}

/**
 * Período da resposta; respostas antigas em cache (sem `period`) usam o primeiro e o último dia
 * com usuários. Também tira do gráfico os dias anteriores ao primeiro dia exportado.
 */
export function resolvePeriod(data: { period?: Ga4Period | null; days: Ga4Day[] }): {
  period: Ga4Period;
  days: Ga4Day[];
} {
  let period = data.period;
  if (!period || typeof period.completo !== "boolean") {
    const comDados = data.days.filter((d) => d.usuarios > 0).map((d) => d.dia.replace(/-/g, ""));
    period = ga4Period(comDados[0], comDados.at(-1));
  }
  const inicio = period.inicio;
  return { period, days: inicio ? data.days.filter((d) => d.dia >= inicio) : data.days };
}

const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Rótulo curto do período: "30 dias", "15/12 a 16/12" ou "16/12". */
export function periodShort(p: Ga4Period): string {
  if (p.completo) return `${GA4_WINDOW_DAYS} dias`;
  if (!p.inicio || !p.fim) return "sem dados";
  return p.inicio === p.fim ? ddmm(p.inicio) : `${ddmm(p.inicio)} a ${ddmm(p.fim)}`;
}

/** Abertura de frase: "Nos últimos 30 dias" ou "De 15/12 a 16/12 (2 dias)". */
export function periodPhrase(p: Ga4Period): string {
  if (p.completo) return `Nos últimos ${GA4_WINDOW_DAYS} dias`;
  if (!p.inicio || !p.fim) return "No período disponível";
  const n = `${p.dias} ${p.dias === 1 ? "dia" : "dias"}`;
  return p.inicio === p.fim ? `Em ${ddmm(p.inicio)} (1 dia)` : `De ${periodShort(p)} (${n})`;
}

/**
 * Data a partir da qual a janela de 30 dias aparece completa: o 30º dia exportado
 * (primeiro dia + 29) só chega ao BigQuery no dia seguinte, ou seja, primeiro dia + 30.
 */
export function windowCompleteOn(p: Ga4Period): string | null {
  if (!p.inicio) return null;
  const t = Date.parse(p.inicio + "T00:00:00Z") + GA4_WINDOW_DAYS * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

/** Leads por canal do primeiro contato, somando só as combinações devolvidas pela consulta. */
export function originByChannel(rows: Ga4Origin[]): { canal: string; leads: number }[] {
  const sums = new Map<string, number>();
  for (const row of rows)
    sums.set(row.canalPrimeiroContato, (sums.get(row.canalPrimeiroContato) ?? 0) + row.leads);
  return [...sums]
    .map(([canal, leads]) => ({ canal, leads }))
    .sort((a, b) => b.leads - a.leads || a.canal.localeCompare(b.canal, "pt-BR"));
}

/** utm_campaign vem codificada no link; se não der para decodificar, mostra como veio. */
export function campaignLabel(raw: string): string {
  try {
    return decodeURIComponent(raw.replace(/\+/g, " "));
  } catch {
    return raw;
  }
}

/** Segundos em "42 s" ou "1 min 25 s"; valor ausente não vira zero. */
export function fmtDuration(seconds: number | null): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return "Sem dados";
  const total = Math.round(seconds);
  if (total < 60) return `${total} s`;
  const rest = total % 60;
  return rest === 0 ? `${Math.floor(total / 60)} min` : `${Math.floor(total / 60)} min ${rest} s`;
}

export type DwellPageSort = "visitas" | "mediano";
/** Ordena as páginas por visitas ou por tempo mediano (sem dado vai para o fim). */
export function sortDwellPages(rows: Ga4DwellPage[], by: DwellPageSort): Ga4DwellPage[] {
  return [...rows].sort((a, b) =>
    by === "visitas"
      ? b.sessoes - a.sessoes
      : (b.tempoMedianoSeg ?? -1) - (a.tempoMedianoSeg ?? -1) || b.sessoes - a.sessoes,
  );
}

export interface Ga4SectionGroup {
  key: string;
  dominio: string;
  pagina: string;
  sessoesPagina: number;
  sections: Ga4SectionRow[];
}
/** Agrupa as seções por página (domínio + caminho): páginas com mais visitas primeiro, seções de cima para baixo. */
export function groupSections(rows: Ga4SectionRow[]): Ga4SectionGroup[] {
  const groups = new Map<string, Ga4SectionGroup>();
  for (const row of rows) {
    const key = `${row.dominio}${row.pagina}`;
    const group = groups.get(key);
    if (group) group.sections.push(row);
    else
      groups.set(key, {
        key,
        dominio: row.dominio,
        pagina: row.pagina,
        sessoesPagina: row.sessoesPagina,
        sections: [row],
      });
  }
  return [...groups.values()]
    .map((group) => ({ ...group, sections: [...group.sections].sort((a, b) => a.secao - b.secao) }))
    .sort((a, b) => b.sessoesPagina - a.sessoesPagina || a.key.localeCompare(b.key, "pt-BR"));
}

/** Número da primeira seção (de cima para baixo) vista por menos de 50% das visitas; sem dado não conta. */
export function firstSectionBelowHalf(sections: Ga4SectionRow[]): number | null {
  const hit = [...sections]
    .sort((a, b) => a.secao - b.secao)
    .find((section) => section.pctViram != null && section.pctViram < 50);
  return hit ? hit.secao : null;
}
