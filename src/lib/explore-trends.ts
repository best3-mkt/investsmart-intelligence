// Feed Google Trends Explore (categoria Finanças) por UF, publicado pelo
// repositório investsmart-trends-feed. Somente leitura de JSON público.
// Integridade do arquivo é exigida (versão, origem, 27 UFs); itens isolados
// inválidos são descartados sem derrubar o feed inteiro.
import { UF_NAMES } from "./intelligence";
import { FEED_ORIGINS, FEED_TIMEOUT_MS, POLL_MS } from "./trends-feed";

export const EXPLORE_POLL_MS = POLL_MS;
/** O coletor roda a cada 12h; acima de 18h a coleta é sinalizada como atrasada. */
export const EXPLORE_STALE_HOURS = 18;
const EXTRACTION = "google_trends_explore_categoria";

export interface ExploreTopTerm {
  position: number;
  term: string;
  key: string;
  /** 0–100 relativo ao termo mais buscado da UF. */
  index: number | null;
  core: boolean;
}

export interface ExploreRisingTerm {
  position: number;
  term: string;
  key: string;
  growthPct: number | null;
  breakout: boolean;
  core: boolean;
}

export type ExploreUFStatus = "com_dados" | "sem_dados_no_recorte" | "falha_consulta";

export interface ExploreState {
  uf: string;
  status: ExploreUFStatus;
  checkedAt: string | null;
  top: ExploreTopTerm[];
  rising: ExploreRisingTerm[];
}

export interface ExploreComparison {
  term: string;
  key: string;
  ufsPresent: number;
  /** As 27 UFs; index null = Google sem dado (nunca zero). */
  byUF: { uf: string; index: number | null }[];
}

export interface ExploreFeed {
  generatedAt: string;
  /** Coleta em lotes: consulta mais antiga e mais recente entre as UFs publicadas. */
  collectedFrom: string | null;
  collectedTo: string | null;
  period: string;
  status: "ok" | "parcial";
  responded: number;
  national: { top: ExploreTopTerm[]; rising: ExploreRisingTerm[] };
  states: ExploreState[];
  comparisons: ExploreComparison[];
  origin: string | null;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const index100 = (v: unknown): number | null => {
  const n = num(v);
  return n != null && n >= 0 && n <= 100 ? n : null;
};
const date = (v: unknown): string | null =>
  typeof v === "string" && Number.isFinite(Date.parse(v)) ? v : null;
const cleanTerm = (v: unknown): string | null => {
  const t = typeof v === "string" ? v.trim() : "";
  return t && t.length <= 150 ? t : null;
};
const keyOf = (term: string, given: unknown) =>
  typeof given === "string" && given
    ? given
    : term.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

function parseTop(list: unknown): ExploreTopTerm[] {
  if (!Array.isArray(list)) return [];
  const out: ExploreTopTerm[] = [];
  for (const raw of list) {
    if (!isObj(raw)) continue;
    const term = cleanTerm(raw["termo"]);
    if (!term) continue;
    out.push({
      position: out.length + 1,
      term,
      key: keyOf(term, raw["chave"]),
      index: index100(raw["indice"]),
      core: raw["nucleoInvestimentos"] === true,
    });
  }
  return out;
}

function parseRising(list: unknown): ExploreRisingTerm[] {
  if (!Array.isArray(list)) return [];
  const out: ExploreRisingTerm[] = [];
  for (const raw of list) {
    if (!isObj(raw)) continue;
    const term = cleanTerm(raw["termo"]);
    if (!term) continue;
    out.push({
      position: out.length + 1,
      term,
      key: keyOf(term, raw["chave"]),
      growthPct: num(raw["crescimentoPct"]),
      breakout: raw["aumentoRepentino"] === true,
      core: raw["nucleoInvestimentos"] === true,
    });
  }
  return out;
}

export function parseExploreFeed(payload: unknown, status: unknown): ExploreFeed {
  if (!isObj(payload)) throw new Error("Feed Explore inválido");
  const s = isObj(status) ? status : {};
  if (payload["origemExtracao"] !== EXTRACTION)
    throw new Error("Origem do feed Explore não verificada");
  if (!["ok", "parcial"].includes(String(payload["status"]))) {
    throw new Error(`Feed Explore reporta status "${String(payload["status"])}"`);
  }
  if (typeof payload["versaoDados"] !== "string" || payload["versaoDados"] !== s["versaoDados"]) {
    throw new Error("Arquivos Explore não pertencem à mesma versão");
  }
  const category = payload["categoria"];
  if (!isObj(category) || category["id"] !== 7)
    throw new Error("Feed Explore fora da categoria Finanças");
  const generatedAt = date(payload["geradoEm"]);
  if (!generatedAt) throw new Error("Data de geração do feed Explore inválida");
  if (!Array.isArray(payload["estados"])) throw new Error("Feed Explore sem estados");

  const states: ExploreState[] = [];
  const seen = new Set<string>();
  for (const raw of payload["estados"] as unknown[]) {
    if (!isObj(raw)) continue;
    const uf = String(raw["uf"] ?? "");
    if (!UF_NAMES[uf] || seen.has(uf)) continue;
    seen.add(uf);
    const st = String(raw["status"]);
    const statusUF: ExploreUFStatus =
      st === "com_dados" || st === "sem_dados_no_recorte" ? st : "falha_consulta";
    states.push({
      uf,
      status: statusUF,
      checkedAt: date(raw["consultadoEm"]),
      top: statusUF === "falha_consulta" ? [] : parseTop(raw["top"]),
      rising: statusUF === "falha_consulta" ? [] : parseRising(raw["emAlta"]),
    });
  }
  if (seen.size !== 27) throw new Error("Feed Explore não informa a situação das 27 UFs");

  const comparisons: ExploreComparison[] = [];
  for (const raw of Array.isArray(payload["comparacaoEstados"])
    ? payload["comparacaoEstados"]
    : []) {
    if (!isObj(raw) || raw["status"] !== "ok" || !Array.isArray(raw["porUF"])) continue;
    const term = cleanTerm(raw["termo"]);
    if (!term) continue;
    const values = new Map<string, number | null>();
    for (const p of raw["porUF"] as unknown[]) {
      if (isObj(p) && UF_NAMES[String(p["uf"])]) values.set(String(p["uf"]), index100(p["indice"]));
    }
    if (values.size !== 27) continue;
    comparisons.push({
      term,
      key: keyOf(term, raw["chave"]),
      ufsPresent: num(raw["ufsComPresenca"]) ?? 0,
      byUF: [...values].map(([uf, index]) => ({ uf, index })),
    });
  }

  const national = isObj(payload["nacional"]) ? payload["nacional"] : {};
  return {
    generatedAt,
    collectedFrom: isObj(payload["coleta"]) ? date(payload["coleta"]["coletaMaisAntiga"]) : null,
    collectedTo: isObj(payload["coleta"]) ? date(payload["coleta"]["coletaMaisRecente"]) : null,
    period: typeof payload["periodo"] === "string" ? payload["periodo"] : "",
    status: payload["status"] as "ok" | "parcial",
    responded: states.filter((x) => x.status !== "falha_consulta").length,
    national: { top: parseTop(national["top"]), rising: parseRising(national["emAlta"]) },
    states,
    comparisons,
    origin: null,
  };
}

export const periodLabel = (period: string) =>
  ({ "now 7-d": "últimos 7 dias", "today 1-m": "últimos 30 dias", "today 3-m": "últimos 90 dias" })[
    period
  ] ?? period;

/** Data real da coleta mais recente (no modo em lotes, a junção pode ser posterior). */
export const lastCollectedAt = (feed: ExploreFeed) => feed.collectedTo ?? feed.generatedAt;

export const isExploreStale = (feed: ExploreFeed, now = Date.now()) => {
  const age = (now - Date.parse(lastCollectedAt(feed))) / 3600000;
  return !Number.isFinite(age) || age > EXPLORE_STALE_HOURS;
};

export interface AggregatedTop {
  term: string;
  key: string;
  /** UFs em que o termo aparece entre os mais buscados. */
  ufs: string[];
  /** Média do índice 0–100 nas UFs em que aparece. */
  avgIndex: number | null;
  core: boolean;
}

export interface AggregatedRising {
  term: string;
  key: string;
  ufs: string[];
  breakoutUFs: number;
  maxGrowthPct: number | null;
  core: boolean;
}

const usable = (states: ExploreState[]) => states.filter((s) => s.status !== "falha_consulta");

/** Visão de todos os estados: termos ordenados pela presença entre UFs e, depois, pelo índice médio. */
export function aggregateTop(states: ExploreState[], onlyCore = false): AggregatedTop[] {
  const map = new Map<
    string,
    { term: string; ufs: string[]; sum: number; n: number; core: boolean }
  >();
  for (const s of usable(states)) {
    for (const t of s.top) {
      if (onlyCore && !t.core) continue;
      const a = map.get(t.key) ?? { term: t.term, ufs: [], sum: 0, n: 0, core: t.core };
      a.ufs.push(s.uf);
      if (t.index != null) {
        a.sum += t.index;
        a.n++;
      }
      map.set(t.key, a);
    }
  }
  return [...map.entries()]
    .map(([key, a]) => ({
      term: a.term,
      key,
      ufs: a.ufs.sort(),
      avgIndex: a.n ? Math.round(a.sum / a.n) : null,
      core: a.core,
    }))
    .sort(
      (x, y) =>
        y.ufs.length - x.ufs.length ||
        (y.avgIndex ?? -1) - (x.avgIndex ?? -1) ||
        x.term.localeCompare(y.term, "pt-BR"),
    );
}

/** Termos em alta ordenados por quantas UFs os trazem, com aumentos repentinos como desempate. */
export function aggregateRising(states: ExploreState[], onlyCore = false): AggregatedRising[] {
  const map = new Map<
    string,
    { term: string; ufs: string[]; breakout: number; max: number | null; core: boolean }
  >();
  for (const s of usable(states)) {
    for (const t of s.rising) {
      if (onlyCore && !t.core) continue;
      const a = map.get(t.key) ?? { term: t.term, ufs: [], breakout: 0, max: null, core: t.core };
      a.ufs.push(s.uf);
      if (t.breakout) a.breakout++;
      if (t.growthPct != null) a.max = Math.max(a.max ?? 0, t.growthPct);
      map.set(t.key, a);
    }
  }
  return [...map.entries()]
    .map(([key, a]) => ({
      term: a.term,
      key,
      ufs: a.ufs.sort(),
      breakoutUFs: a.breakout,
      maxGrowthPct: a.max,
      core: a.core,
    }))
    .sort(
      (x, y) =>
        y.ufs.length - x.ufs.length ||
        y.breakoutUFs - x.breakoutUFs ||
        (y.maxGrowthPct ?? -1) - (x.maxGrowthPct ?? -1) ||
        x.term.localeCompare(y.term, "pt-BR"),
    );
}

export const fmtGrowth = (t: ExploreRisingTerm) =>
  t.breakout
    ? "Aumento repentino"
    : t.growthPct != null
      ? `+${t.growthPct.toLocaleString("pt-BR")}%`
      : "Em alta";

/** UFs ordenadas pelo índice do termo; sem dado vai ao fim, nunca tratado como zero. */
export function rankComparison(c: ExploreComparison) {
  return [...c.byUF].sort((a, b) => (b.index ?? -1) - (a.index ?? -1) || a.uf.localeCompare(b.uf));
}

export async function fetchExploreFeed(): Promise<ExploreFeed> {
  const revision = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const failures: string[] = [];
  for (const origin of FEED_ORIGINS) {
    const get = async (file: "explore-trends.json" | "explore-status.json") => {
      const url = new URL(`${origin.base}/${file}`);
      url.searchParams.set("revalidate", revision);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), FEED_TIMEOUT_MS);
      try {
        const res = await fetch(url, {
          cache: "no-store",
          signal: controller.signal,
          headers: { Accept: "application/json" },
        });
        if (!res.ok) throw new Error(`HTTP ${res.status} em ${file}`);
        return (await res.json()) as unknown;
      } finally {
        clearTimeout(timeout);
      }
    };
    try {
      const [feed, status] = await Promise.all([
        get("explore-trends.json"),
        get("explore-status.json"),
      ]);
      return { ...parseExploreFeed(feed, status), origin: origin.name };
    } catch (error) {
      failures.push(`${origin.name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  throw new Error(`Feed Explore indisponível. ${failures.join(" | ")}`);
}
