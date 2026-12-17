// Leads & conversões: funções puras (servidor e navegador).
// O servidor recebe as URLs do GA4 e entrega ao navegador só o que interessa: canal,
// UTMs, landing page e caminho (host + caminho, sem parâmetros como gclid/fbclid).
// Nenhum nome, e-mail ou telefone existe nestes dados.

export type CanalGrupo = "pago" | "campanha" | "organico" | "direto";

export interface LeadTouch {
  canal: string;
  grupo: CanalGrupo;
  source: string | null;
  medium: string | null;
  campaign: string | null;
  content: string | null;
  term: string | null;
  /** host + caminho da página de entrada (sem parâmetros). */
  landing: string | null;
  /** Domínio de quem indicou a visita (google.com, instagram.com…), quando houver. */
  referencia: string | null;
}

export interface Ga4Lead {
  /** Primeiros 8 caracteres do lead_ref: confere com o registro do formulário no site. */
  id: string;
  quando: string;
  formId: string;
  leadType: string | null;
  /** host + caminho da página onde o formulário foi enviado. */
  pagina: string;
  filial: string | null;
  faixa: string | null;
  patrimonioEstimado: number | null;
  /** "Tenho conta na XP…" / "Ainda não tenho conta…", quando o formulário tem o campo. */
  contaXp: string | null;
  /** true = aceitou cookies; só então há primeiro contato e caminho completos. */
  comCookies: boolean;
  primeiroContato: LeadTouch | null;
  sessaoConversao: LeadTouch;
  caminho: string[];
  sessoes: number | null;
  diasAteConverter: number | null;
}

export const FORM_NAMES: Record<string, string> = {
  "115735": "Fale com o escritório (LP de filial)",
  "115090": "Abra um escritório (expansão)",
  "114639": "Contato",
};
export const formName = (id: string) => FORM_NAMES[id] ?? `Formulário ${id}`;

const PALAVRAS_MINUSCULAS = new Set(["de", "da", "do", "das", "dos", "e"]);

/** /escritorio/rio-de-janeiro/ → "Rio de Janeiro"; outras páginas → null. */
export function filialOf(pagina: string | null | undefined): string | null {
  const m = /\/escritorio\/([^/?#]+)/i.exec(pagina ?? "");
  if (!m?.[1]) return null;
  return decodeURIComponent(m[1])
    .split("-")
    .filter(Boolean)
    .map((w, i) =>
      i > 0 && PALAVRAS_MINUSCULAS.has(w.toLowerCase())
        ? w.toLowerCase()
        : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase(),
    )
    .join(" ");
}

/** "https://a.com/x/?utm=1" → "a.com/x" (sem parâmetros nem barra final). */
export function pagePath(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = /^https?:\/\/([^?#]*)/i.exec(url);
  if (!m?.[1]) return null;
  const p = m[1].replace(/\/+$/, "");
  return p.includes("/") ? p : p + "/";
}

function param(url: string | null | undefined, key: string): string | null {
  if (!url) return null;
  const m = new RegExp(`[?&]${key}=([^&#]*)`, "i").exec(url);
  if (!m?.[1]) return null;
  try {
    return decodeURIComponent(m[1].replace(/\+/g, " ")).trim() || null;
  } catch {
    return m[1];
  }
}

function hostOf(url: string | null | undefined): string | null {
  const m = /^https?:\/\/([^/?#:]+)/i.exec(url ?? "");
  return m?.[1] ? m[1].toLowerCase().replace(/^www\./, "") : null;
}

const BUSCA = /(^|\.)(google|bing|yahoo|duckduckgo|ecosia|yandex|baidu)\./;
const SOCIAL =
  /(^|\.)(facebook|instagram|linkedin|lnkd|t|x|twitter|youtube|tiktok|whatsapp|wa)\.(com|me|co|in)$/;
const INTERNO = /(^|\.)(investsmart\.com\.br|lovable\.app)$/;
const META_SOURCES = new Set(["facebook", "instagram", "meta", "fb", "ig"]);

/** Canal da visita a partir da URL de entrada (UTM, gclid, fbclid) e da referência. */
export function classifyTouch(
  url: string | null | undefined,
  ref: string | null | undefined,
): LeadTouch {
  const source = param(url, "utm_source");
  const base = {
    source,
    medium: param(url, "utm_medium"),
    campaign: param(url, "utm_campaign"),
    content: param(url, "utm_content"),
    term: param(url, "utm_term"),
    landing: pagePath(url),
  };
  const refHost = hostOf(ref);
  const referencia = refHost && !INTERNO.test(refHost) ? refHost : null;
  const out = (canal: string, grupo: CanalGrupo): LeadTouch => ({
    ...base,
    canal,
    grupo,
    referencia,
  });
  if (/[?&](gclid|gbraid|wbraid)=/i.test(url ?? "")) return out("Google Ads", "pago");
  if (/[?&]fbclid=/i.test(url ?? "") || (source && META_SOURCES.has(source.toLowerCase())))
    return out("Meta Ads", "pago");
  if (source) return out("Campanha (UTM)", "campanha");
  if (refHost && BUSCA.test(refHost)) return out("Busca orgânica", "organico");
  if (refHost && SOCIAL.test(refHost)) return out("Redes sociais (orgânico)", "organico");
  if (referencia) return out("Outro site (indicação)", "organico");
  return out("Direto / sem origem", "direto");
}

export const GRUPO_LABEL: Record<CanalGrupo, string> = {
  pago: "Mídia paga",
  campanha: "Campanha (UTM)",
  organico: "Orgânico",
  direto: "Direto",
};

/** "utm_source / utm_medium · utm_campaign" para exibição; null sem UTM. */
export function utmLabel(t: LeadTouch | null): string | null {
  if (!t) return null;
  const sm = [t.source, t.medium].filter(Boolean).join(" / ");
  const parts = [sm, t.campaign].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

/**
 * Faixas do campo "faixa" dos formulários. Valor estimado = ponto médio da faixa;
 * "Acima de R$1 milhão" usa R$1 milhão (piso). "Não tenho capital" fica fora da média.
 */
const FAIXAS: [RegExp, number | null][] = [
  [/n[aã]o tenho capital/i, null],
  [/at[eé]\s*r?\$?\s*50\s*mil/i, 25_000],
  [/50\s*mil\s*a\s*r?\$?\s*100\s*mil/i, 75_000],
  [/100\s*mil\s*a\s*r?\$?\s*300\s*mil/i, 200_000],
  [/300\s*mil\s*a\s*r?\$?\s*1\s*milh/i, 650_000],
  [/acima\s*de\s*r?\$?\s*1\s*milh/i, 1_000_000],
];
export function patrimonioEstimado(faixa: string | null | undefined): number | null {
  if (!faixa) return null;
  for (const [re, valor] of FAIXAS) if (re.test(faixa)) return valor;
  return null;
}

/** Remove páginas repetidas em sequência (recarregar, voltar). */
export function compressPath(pages: (string | null | undefined)[]): string[] {
  const out: string[] = [];
  for (const p of pages) if (p && out.at(-1) !== p) out.push(p);
  return out;
}

export interface FormSummary {
  formId: string;
  formName: string;
  pagina: string;
  filial: string | null;
  leads: number;
  ultima: string;
  /** Média estimada só entre os leads que informaram faixa com valor. */
  patrimonioMedio: number | null;
  comPatrimonio: number;
  canalPrincipal: string;
  porGrupo: Record<CanalGrupo, number>;
}

/** Origem atribuída ao lead: primeiro contato quando houver (cookies), senão a visita da conversão. */
export const leadOrigin = (l: Ga4Lead): LeadTouch => l.primeiroContato ?? l.sessaoConversao;

/** Formulário × landing page, das que mais converteram para as que menos. */
export function summarizeForms(leads: Ga4Lead[]): FormSummary[] {
  const map = new Map<string, Ga4Lead[]>();
  for (const l of leads) {
    const key = `${l.formId}|${l.pagina}`;
    map.set(key, [...(map.get(key) ?? []), l]);
  }
  return [...map.values()]
    .map((ls) => {
      const first = ls[0] as Ga4Lead;
      const valores = ls.map((l) => l.patrimonioEstimado).filter((v): v is number => v != null);
      const canais = new Map<string, number>();
      const porGrupo: Record<CanalGrupo, number> = { pago: 0, campanha: 0, organico: 0, direto: 0 };
      for (const l of ls) {
        const o = leadOrigin(l);
        canais.set(o.canal, (canais.get(o.canal) ?? 0) + 1);
        porGrupo[o.grupo]++;
      }
      const canalPrincipal =
        [...canais.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ??
        "—";
      return {
        formId: first.formId,
        formName: formName(first.formId),
        pagina: first.pagina,
        filial: first.filial,
        leads: ls.length,
        ultima:
          ls
            .map((l) => l.quando)
            .sort()
            .at(-1) ?? first.quando,
        patrimonioMedio: valores.length
          ? Math.round(valores.reduce((a, b) => a + b, 0) / valores.length)
          : null,
        comPatrimonio: valores.length,
        canalPrincipal,
        porGrupo,
      };
    })
    .sort((a, b) => b.leads - a.leads || b.ultima.localeCompare(a.ultima));
}

/** Leads por canal de origem, do maior para o menor. */
export function leadsByChannel(
  leads: Ga4Lead[],
): { canal: string; grupo: CanalGrupo; leads: number }[] {
  const map = new Map<string, { canal: string; grupo: CanalGrupo; leads: number }>();
  for (const l of leads) {
    const o = leadOrigin(l);
    const cur = map.get(o.canal) ?? { canal: o.canal, grupo: o.grupo, leads: 0 };
    cur.leads++;
    map.set(o.canal, cur);
  }
  return [...map.values()].sort((a, b) => b.leads - a.leads || a.canal.localeCompare(b.canal));
}

/** Monta o lead a partir de uma linha da consulta (todas as colunas como texto, null = ausente). */
export function leadFromRow(row: Record<string, string | null>): Ga4Lead | null {
  const quando = row["quando"];
  const formId = row["form_id"];
  const urlLead = row["url_lead"];
  if (!quando || !formId || !urlLead) return null;
  const pagina = pagePath(urlLead) ?? urlLead;
  const comCookies = row["com_cookies"] === "true";
  const sessUrl = row["sessao_url"] ?? urlLead;
  const sessRef = row["sessao_url"] ? row["sessao_ref"] : row["ref_lead"];
  const primeiroTs = Number(row["primeiro_ts"]);
  const leadTs = Date.parse(quando);
  const faixa = row["faixa"] || null;
  return {
    id: (row["lead_key"] ?? "").slice(0, 8),
    quando,
    formId,
    leadType: row["lead_type"] ?? null,
    pagina,
    filial: filialOf(pagina),
    faixa,
    patrimonioEstimado: patrimonioEstimado(faixa),
    contaXp: row["conta_xp"] || null,
    comCookies,
    primeiroContato:
      comCookies && row["primeiro_url"]
        ? classifyTouch(row["primeiro_url"], row["primeiro_ref"])
        : null,
    sessaoConversao: classifyTouch(sessUrl, sessRef),
    caminho: comCookies
      ? compressPath((row["caminho"] ?? "").split(" | ").map((p) => pagePath("https://" + p)))
      : [pagina],
    sessoes: comCookies ? Number(row["sessoes"]) || null : null,
    diasAteConverter:
      comCookies && Number.isFinite(primeiroTs) && primeiroTs > 0 && Number.isFinite(leadTs)
        ? Math.max(0, Math.floor((leadTs - primeiroTs / 1000) / 86_400_000))
        : null,
  };
}

/** Faixas na ordem do formulário, para a distribuição por filial. */
export const FAIXA_ORDEM = [
  "Até R$50 mil",
  "De R$50 mil a R$100 mil",
  "De R$100 mil a R$300 mil",
  "De R$300 mil a R$1 milhão",
  "Acima de R$1 milhão",
  "Não tenho capital para investir",
] as const;

/** Nome canônico da faixa (tolerante a acentos e espaços); null se não reconhecida. */
export function faixaCanonica(faixa: string | null | undefined): string | null {
  if (!faixa) return null;
  const idx = FAIXAS.findIndex(([re]) => re.test(faixa));
  // FAIXAS começa por "Não tenho capital"; FAIXA_ORDEM termina com ela.
  if (idx < 0) return null;
  return idx === 0 ? FAIXA_ORDEM[5] : (FAIXA_ORDEM[idx - 1] ?? null);
}

export const temContaXp = (conta: string | null) =>
  conta == null ? null : !/ainda n[aã]o|n[aã]o tenho/i.test(conta);

export interface FilialSummary {
  filial: string;
  pagina: string;
  leads: number;
  ultima: string;
  patrimonioMedio: number | null;
  /** Leads que informaram faixa (qualquer uma, inclusive "sem capital"). */
  comFaixa: number;
  /** Contagem por faixa canônica, na ordem de FAIXA_ORDEM. */
  faixas: Record<string, number>;
  comConta: number;
  semConta: number;
  canalPrincipal: string;
}

/** Conversões das LPs de filial (/escritorio/…), da que mais converteu para a que menos. */
export function summarizeFiliais(leads: Ga4Lead[]): FilialSummary[] {
  const map = new Map<string, Ga4Lead[]>();
  for (const l of leads) if (l.filial) map.set(l.filial, [...(map.get(l.filial) ?? []), l]);
  return [...map.entries()]
    .map(([filial, ls]) => {
      const faixas: Record<string, number> = Object.fromEntries(FAIXA_ORDEM.map((f) => [f, 0]));
      let comFaixa = 0;
      for (const l of ls) {
        const f = faixaCanonica(l.faixa);
        if (f) {
          faixas[f] = (faixas[f] ?? 0) + 1;
          comFaixa++;
        }
      }
      const valores = ls.map((l) => l.patrimonioEstimado).filter((v): v is number => v != null);
      const contas = ls.map((l) => temContaXp(l.contaXp));
      const resumo = summarizeForms(ls)[0];
      return {
        filial,
        pagina: (ls[0] as Ga4Lead).pagina,
        leads: ls.length,
        ultima:
          ls
            .map((l) => l.quando)
            .sort()
            .at(-1) ?? "",
        patrimonioMedio: valores.length
          ? Math.round(valores.reduce((a, b) => a + b, 0) / valores.length)
          : null,
        comFaixa,
        faixas,
        comConta: contas.filter((c) => c === true).length,
        semConta: contas.filter((c) => c === false).length,
        canalPrincipal: resumo?.canalPrincipal ?? "—",
      };
    })
    .sort((a, b) => b.leads - a.leads || b.ultima.localeCompare(a.ultima));
}

// ---------- Filtros por data e por dados da conversão ----------

/** Data (AAAA-MM-DD) do envio no fuso de São Paulo. */
export function leadDay(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}

export type PeriodoPreset = "tudo" | "hoje" | "ontem" | "7d" | "30d" | "custom";

/** Intervalo [de, ate] (AAAA-MM-DD, inclusivo) de um atalho, contado a partir de hoje em SP. */
export function presetRange(
  preset: PeriodoPreset,
  hoje: string,
  custom: { de: string; ate: string } = { de: "", ate: "" },
): { de: string; ate: string } {
  const menos = (n: number) =>
    new Date(Date.parse(hoje + "T00:00:00Z") - n * 86_400_000).toISOString().slice(0, 10);
  switch (preset) {
    case "hoje":
      return { de: hoje, ate: hoje };
    case "ontem":
      return { de: menos(1), ate: menos(1) };
    case "7d":
      return { de: menos(6), ate: hoje };
    case "30d":
      return { de: menos(29), ate: hoje };
    case "custom":
      return custom;
    default:
      return { de: "", ate: "" };
  }
}

export interface LeadFilters {
  de?: string;
  ate?: string;
  form?: string;
  filial?: string;
  /** Faixa canônica, "sem-faixa" para leads sem faixa informada. */
  faixa?: string;
  /** "sim" | "nao" | "sem-info" */
  conta?: string;
  grupo?: CanalGrupo | "";
  canal?: string;
  /** utm_campaign do primeiro contato ou da visita da conversão; "sem-campanha" = sem utm_campaign. */
  campanha?: string;
  soFiliais?: boolean;
}

export const campanhasDoLead = (l: Ga4Lead): string[] => [
  ...new Set(
    [l.primeiroContato?.campaign, l.sessaoConversao.campaign].filter((c): c is string => !!c),
  ),
];

export function filterLeads(leads: Ga4Lead[], f: LeadFilters): Ga4Lead[] {
  return leads.filter((l) => {
    const dia = leadDay(l.quando);
    if (f.de && dia < f.de) return false;
    if (f.ate && dia > f.ate) return false;
    if (f.form && l.formId !== f.form) return false;
    if (f.soFiliais && !l.filial) return false;
    if (f.filial && l.filial !== f.filial) return false;
    if (f.faixa) {
      const fx = faixaCanonica(l.faixa);
      if (f.faixa === "sem-faixa" ? fx != null : fx !== f.faixa) return false;
    }
    if (f.conta) {
      const c = temContaXp(l.contaXp);
      if ((f.conta === "sim" && c !== true) || (f.conta === "nao" && c !== false)) return false;
      if (f.conta === "sem-info" && c != null) return false;
    }
    const origem = leadOrigin(l);
    if (f.grupo && origem.grupo !== f.grupo) return false;
    if (f.canal && origem.canal !== f.canal) return false;
    if (f.campanha) {
      const cs = campanhasDoLead(l);
      if (f.campanha === "sem-campanha" ? cs.length > 0 : !cs.includes(f.campanha)) return false;
    }
    return true;
  });
}

// ---------- Planilha (CSV para Excel) ----------

/** Aspas e proteção contra fórmula (valores vindos de UTM são controlados por terceiros). */
export function csvCell(v: string | number | boolean | null | undefined): string {
  if (v == null) return "";
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const horaSP = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
const diaBR = (iso: string) => leadDay(iso).split("-").reverse().join("/");

export const CSV_COLUNAS = [
  "Data",
  "Hora",
  "Formulário",
  "Página do envio",
  "Filial",
  "Faixa de patrimônio",
  "Patrimônio estimado (R$)",
  "Conta XP",
  "Origem (grupo)",
  "Origem (canal)",
  "1º contato: canal",
  "1º contato: utm_source",
  "1º contato: utm_medium",
  "1º contato: utm_campaign",
  "1º contato: utm_content",
  "1º contato: utm_term",
  "1º contato: página de entrada",
  "1º contato: referência",
  "Conversão: canal",
  "Conversão: utm_source",
  "Conversão: utm_medium",
  "Conversão: utm_campaign",
  "Conversão: utm_content",
  "Conversão: utm_term",
  "Conversão: página de entrada",
  "Conversão: referência",
  "Caminho até o envio",
  "Visitas",
  "Dias até converter",
  "Aceitou cookies",
  "Código do envio",
] as const;

const touchCols = (t: LeadTouch | null) => [
  t?.canal,
  t?.source,
  t?.medium,
  t?.campaign,
  t?.content,
  t?.term,
  t?.landing,
  t?.referencia,
];

/** CSV separado por ";" com BOM, que o Excel em português abre com acentos certos. */
export function leadsToCsv(leads: Ga4Lead[]): string {
  const linhas = [...leads]
    .sort((a, b) => b.quando.localeCompare(a.quando))
    .map((l) => {
      const o = leadOrigin(l);
      const conta = temContaXp(l.contaXp);
      return [
        diaBR(l.quando),
        horaSP(l.quando),
        formName(l.formId),
        l.pagina,
        l.filial,
        l.faixa ?? "Não coletado",
        l.patrimonioEstimado,
        conta == null ? "" : conta ? "Tem conta" : "Não tem conta",
        GRUPO_LABEL[o.grupo],
        o.canal,
        ...touchCols(l.primeiroContato),
        ...touchCols(l.sessaoConversao),
        l.caminho.join(" > "),
        l.sessoes,
        l.diasAteConverter,
        l.comCookies ? "Sim" : "Não",
        l.id,
      ]
        .map(csvCell)
        .join(";");
    });
  return "\uFEFF" + [CSV_COLUNAS.map(csvCell).join(";"), ...linhas].join("\r\n") + "\r\n";
}

// ---------- Agregações para os gráficos da tela ----------

export interface Contagem {
  label: string;
  leads: number;
}

/** Conta leads por uma chave; ordem: maior primeiro, ou a ordem fixa informada. */
export function countBy(
  leads: Ga4Lead[],
  key: (l: Ga4Lead) => string,
  ordem?: readonly string[],
): Contagem[] {
  const map = new Map<string, number>();
  for (const l of leads) map.set(key(l), (map.get(key(l)) ?? 0) + 1);
  const rows = [...map.entries()].map(([label, leads]) => ({ label, leads }));
  if (ordem) {
    const pos = (s: string) => (ordem.indexOf(s) < 0 ? ordem.length : ordem.indexOf(s));
    return rows.sort((a, b) => pos(a.label) - pos(b.label) || a.label.localeCompare(b.label));
  }
  return rows.sort((a, b) => b.leads - a.leads || a.label.localeCompare(b.label, "pt-BR"));
}

export const SEM_FAIXA = "Não informada";
export const ORDEM_FAIXAS = [...FAIXA_ORDEM, SEM_FAIXA] as const;
export const faixaDoLead = (l: Ga4Lead) => faixaCanonica(l.faixa) ?? SEM_FAIXA;
export const contaDoLead = (l: Ga4Lead) => {
  const c = temContaXp(l.contaXp);
  return c == null ? "Sem informação" : c ? "Já tem conta XP" : "Ainda não tem conta";
};
export const filialOuPagina = (l: Ga4Lead) =>
  l.filial ? `Filial ${l.filial}` : l.pagina.replace(/^investsmart\.com\.br/, "") || "/";
export const campanhaDoLead = (l: Ga4Lead) => campanhasDoLead(l)[0] ?? "Sem utm_campaign";

/**
 * Leads por dia (São Paulo), um ponto por dia de `de` até `ate`; dias sem envio = 0.
 * Sem intervalo, vai do primeiro ao último dia com lead.
 */
export function leadsPerDay(leads: Ga4Lead[], de?: string, ate?: string): Contagem[] {
  const dias = leads.map((l) => leadDay(l.quando)).sort();
  const ini = de || dias[0];
  const fim = ate || dias.at(-1);
  if (!ini || !fim || fim < ini) return [];
  const porDia = new Map<string, number>();
  for (const d of dias) porDia.set(d, (porDia.get(d) ?? 0) + 1);
  const out: Contagem[] = [];
  for (
    let t = Date.parse(ini + "T00:00:00Z");
    t <= Date.parse(fim + "T00:00:00Z");
    t += 86_400_000
  ) {
    const d = new Date(t).toISOString().slice(0, 10);
    out.push({ label: d, leads: porDia.get(d) ?? 0 });
    if (out.length > 400) break;
  }
  return out;
}
