// Conector somente leitura do feed público de anúncios de concorrentes (Meta Ad Library).
// Sem credenciais: apenas leitura de dois JSON públicos, nas mesmas origens do feed Trends.
import { FEED_ORIGINS, FEED_TIMEOUT_MS } from "./trends-feed";

export const ADS_STALE_DAYS = 9;
export const ADS_FILES = {
  feed: "competitor-ads.json",
  status: "competitor-ads-status.json",
} as const;

export const TEMA_LABELS: Record<string, string> = {
  previdencia: "Previdência",
  internacional: "Internacional/dólar",
  educacao: "Educação/cursos",
  renda_variavel: "Renda variável",
  renda_fixa: "Renda fixa",
  imposto: "Imposto",
  sucessao_holding: "Sucessão/holding",
  consorcio_credito: "Consórcio/crédito",
  seguros: "Seguros",
  banco_cartao: "Banco/cartão",
  planejamento_patrimonial: "Planejamento patrimonial",
  institucional: "Institucional",
  outros: "Outros",
  sem_texto: "Sem texto",
};
export const OFERTA_LABELS: Record<string, string> = {
  isca_digital: "Isca digital (guia, e-book, simulador)",
  contato_direto: "Contato direto",
  produto_conta: "Produto/abertura de conta",
  conteudo: "Conteúdo/argumento",
  institucional: "Institucional",
  sem_texto: "Sem texto",
};
export const temaLabel = (code: string | null) => (code ? (TEMA_LABELS[code] ?? code) : "—");
export const ofertaLabel = (code: string | null) => (code ? (OFERTA_LABELS[code] ?? code) : "—");

export interface AdPage {
  pageId: string;
  nome: string;
  ativosEstimados: number | null;
  amostra: number | null;
  bibliotecaUrl: string | null;
}
export interface Creative {
  titulo: string | null;
  variacoes: number | null;
  maisAntigo: string | null;
  diasNoAr: number | null;
  tema: string | null;
  oferta: string | null;
  exemplo: string | null;
}
export interface Competitor {
  id: string;
  nome: string;
  grupo: string;
  coletado: boolean;
  ativosEstimados: number | null;
  variacaoAtivos: number | null;
  amostra: number | null;
  amostraCompleta: boolean | null;
  novos7d: number | null;
  novos7dParcial: boolean;
  idadeMedianaDias: number | null;
  maisAntigoDias: number | null;
  temas: Record<string, number>;
  ofertas: Record<string, number>;
  criativos: Creative[];
  paginas: AdPage[];
  serie: { data: string; ativosEstimados: number }[];
}
export interface Ad {
  id: string;
  concorrente: string;
  pagina: string;
  titulo: string | null;
  inicio: string | null;
  diasNoAr: number | null;
  tema: string | null;
  oferta: string | null;
  primeiraColeta: string | null;
  snapshotUrl: string | null;
}
export interface CompetitorAdsFeed {
  versaoDados: string;
  dataColeta: string;
  coletaAnterior: string | null;
  coletas: string[];
  janelaNovosDias: number | null;
  limitePorPagina: number | null;
  limitacoes: string[];
  concorrentes: Competitor[];
  anuncios: Ad[];
  origin?: string;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);
const url = (v: unknown): string | null => {
  const s = str(v);
  return s && /^https:\/\//.test(s) ? s : null;
};
const counts = (v: unknown): Record<string, number> => {
  const out: Record<string, number> = {};
  if (!isObj(v)) return out;
  for (const [k, n] of Object.entries(v)) {
    const value = num(n);
    if (value != null && value > 0) out[k] = value;
  }
  return out;
};
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export function parseCompetitorAdsFeed(feed: unknown, status: unknown): CompetitorAdsFeed {
  if (!isObj(feed) || !isObj(status)) throw new Error("Feed de anúncios inválido");
  if (status["status"] !== "ok" || feed["status"] !== "ok")
    throw new Error("Feed de anúncios sem status ok");
  if (feed["fonte"] !== "meta_ad_library" || status["fonte"] !== "meta_ad_library")
    throw new Error("Feed de anúncios com fonte não verificada");
  const versao = str(feed["versaoDados"]);
  if (!versao || versao !== str(status["versaoDados"]))
    throw new Error("Versões do feed e do status de anúncios são diferentes");
  const dataColeta = str(feed["dataColeta"]);
  if (!dataColeta || !Number.isFinite(Date.parse(dataColeta)))
    throw new Error("Feed de anúncios sem data de coleta");

  const concorrentes: Competitor[] = arr(feed["concorrentes"]).flatMap((raw) => {
    if (!isObj(raw)) return [];
    const id = str(raw["id"]);
    const nome = str(raw["nome"]);
    if (!id || !nome) return [];
    return [
      {
        id,
        nome,
        grupo: str(raw["grupo"]) ?? "",
        coletado: raw["coletado"] === true,
        ativosEstimados: num(raw["ativosEstimados"]),
        variacaoAtivos: num(raw["variacaoAtivos"]),
        amostra: num(raw["amostra"]),
        amostraCompleta:
          typeof raw["amostraCompleta"] === "boolean" ? raw["amostraCompleta"] : null,
        novos7d: num(raw["novos7d"]),
        novos7dParcial: raw["novos7dParcial"] === true,
        idadeMedianaDias: num(raw["idadeMedianaDias"]),
        maisAntigoDias: num(raw["maisAntigoDias"]),
        temas: counts(raw["temas"]),
        ofertas: counts(raw["ofertas"]),
        criativos: arr(raw["criativos"])
          .filter(isObj)
          .map((c) => ({
            titulo: str(c["titulo"]),
            variacoes: num(c["variacoes"]),
            maisAntigo: str(c["maisAntigo"]),
            diasNoAr: num(c["diasNoAr"]),
            tema: str(c["tema"]),
            oferta: str(c["oferta"]),
            exemplo: url(c["exemplo"]),
          })),
        paginas: arr(raw["paginas"])
          .filter(isObj)
          .map((p) => ({
            pageId: str(p["pageId"]) ?? "",
            nome: str(p["nome"]) ?? "—",
            ativosEstimados: num(p["ativosEstimados"]),
            amostra: num(p["amostra"]),
            bibliotecaUrl: url(p["bibliotecaUrl"]),
          })),
        serie: arr(raw["serie"]).flatMap((s) => {
          if (!isObj(s)) return [];
          const data = str(s["data"]);
          const v = num(s["ativosEstimados"]);
          return data && v != null ? [{ data, ativosEstimados: v }] : [];
        }),
      },
    ];
  });

  const anuncios: Ad[] = arr(feed["anuncios"]).flatMap((raw) => {
    if (!isObj(raw)) return [];
    const id = str(raw["id"]);
    const concorrente = str(raw["concorrente"]);
    if (!id || !concorrente) return [];
    return [
      {
        id,
        concorrente,
        pagina: str(raw["pagina"]) ?? "—",
        titulo: str(raw["titulo"]),
        inicio: str(raw["inicio"]),
        diasNoAr: num(raw["diasNoAr"]),
        tema: str(raw["tema"]),
        oferta: str(raw["oferta"]),
        primeiraColeta: str(raw["primeiraColeta"]),
        snapshotUrl: url(raw["snapshotUrl"]),
      },
    ];
  });

  return {
    versaoDados: versao,
    dataColeta,
    coletaAnterior: str(feed["coletaAnterior"]),
    coletas: arr(feed["coletas"]).flatMap((d) => (str(d) ? [d as string] : [])),
    janelaNovosDias: num(feed["janelaNovosDias"]),
    limitePorPagina: num(feed["limitePorPagina"]),
    limitacoes: arr(feed["limitacoes"]).flatMap((d) => (str(d) ? [d as string] : [])),
    concorrentes,
    anuncios,
  };
}

export function adsFeedAgeDays(feed: CompetitorAdsFeed, now = new Date()): number | null {
  const age = now.getTime() - Date.parse(feed.dataColeta);
  return Number.isFinite(age) ? Math.max(0, Math.floor(age / 86400000)) : null;
}
export function isAdsFeedStale(feed: CompetitorAdsFeed, now = new Date()): boolean {
  const age = adsFeedAgeDays(feed, now);
  return age == null || age > ADS_STALE_DAYS;
}

/** Maior valor de um mapa de contagens; null quando vazio. */
export function topKey(map: Record<string, number>): string | null {
  let best: string | null = null;
  let max = 0;
  for (const [k, v] of Object.entries(map)) if (v > max) [best, max] = [k, v];
  return best;
}

export async function fetchCompetitorAdsFeed(): Promise<CompetitorAdsFeed> {
  const revision = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const failures: string[] = [];
  for (const origin of FEED_ORIGINS) {
    const get = async (file: string) => {
      const u = new URL(`${origin.base}/${file}`);
      u.searchParams.set("revalidate", revision);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), FEED_TIMEOUT_MS);
      try {
        const res = await fetch(u, {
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
      const [feed, status] = await Promise.all([get(ADS_FILES.feed), get(ADS_FILES.status)]);
      return { ...parseCompetitorAdsFeed(feed, status), origin: origin.name };
    } catch (error) {
      failures.push(`${origin.name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  throw new Error(`Feed de anúncios indisponível em todas as origens. ${failures.join(" | ")}`);
}
