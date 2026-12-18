// Envios de formulário lidos do próprio site (WordPress/CFDB7), desde o primeiro envio.
// O site entrega só campos de perfil e derivados: nunca nome, e-mail, telefone ou mensagem.
// Funções puras: rodam no servidor (normalização) e no navegador (filtros e gráficos).
import { faixaCanonica, FAIXA_ORDEM, filialOf, temContaXp } from "./leads";

export const SITE_SCHEMA_VERSION = 2;
export const SITE_CACHE_MS = 15 * 60 * 1000;

/** Formulários de lead do site, na ordem de exibição. */
export const SITE_FORMS: { id: number; nome: string; curto: string }[] = [
  { id: 115735, nome: "Fale com o escritório (LPs de filial)", curto: "Filiais" },
  { id: 115090, nome: "Abra um escritório (expansão)", curto: "Expansão" },
  { id: 114639, nome: "Contato", curto: "Contato" },
  { id: 115089, nome: "Assessores", curto: "Assessores" },
  { id: 115412, nome: "Newsletter / conteúdo", curto: "Newsletter" },
];
export const siteFormName = (id: number) =>
  SITE_FORMS.find((f) => f.id === id)?.nome ?? `Formulário ${id}`;
export const siteFormShort = (id: number) =>
  SITE_FORMS.find((f) => f.id === id)?.curto ?? `Form. ${id}`;

export type Motivo = "duplicado" | "suspeito" | "teste";
export const MOTIVO_LABEL: Record<Motivo, string> = {
  duplicado: "Duplicado (mesmo e-mail em menos de 24h)",
  suspeito: "Suspeito (robô: e-mail, nome ou telefone inválido)",
  teste: "Teste",
};

export interface SiteLead {
  /** Número do envio no WordPress (Contato › Formulários de Contato). */
  id: number;
  form: number;
  quando: string;
  /** AAAA-MM-DD no horário de Brasília. */
  dia: string;
  faixa: string | null;
  conta: "sim" | "nao" | null;
  pl: string | null;
  ancord: "Sim" | "Não" | null;
  cidade: string | null;
  /** UF do campo do formulário ou, sem ele, do DDD do telefone. */
  uf: string | null;
  ufOrigem: "formulario" | "ddd" | null;
  cliente: "sim" | "nao" | null;
  assunto: string | null;
  email: "pessoal" | "corporativo" | null;
  marketing: boolean | null;
  pagina: string | null;
  filial: string | null;
  /** Início do lead_ref: liga o envio ao GA4 (origem, caminho) desde 15/12/2026. */
  ref: string | null;
  /** Contato do lead (só leads válidos), lido do WordPress no servidor. */
  nome: string | null;
  contatoEmail: string | null;
  /** Só dígitos, com DDD (10 ou 11). */
  telefone: string | null;
}

export interface SiteRuido {
  form: number;
  dia: string;
  motivo: Motivo;
  n: number;
}

export interface SiteData {
  geradoEm: string;
  leads: SiteLead[];
  ruido: SiteRuido[];
}

export type SiteResult =
  | { status: "ok"; data: SiteData }
  | { status: "not_configured" }
  | { status: "error"; message: string };

// ---------- Normalização (servidor) ----------

const ENTIDADES: Record<string, string> = {
  amp: "&",
  quot: '"',
  apos: "'",
  lt: "<",
  gt: ">",
  nbsp: " ",
};
export function decodeHtml(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n: string) => ENTIDADES[n.toLowerCase()] ?? m);
}
const semAcento = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

export const UF_NOMES: Record<string, string> = {
  AC: "Acre",
  AL: "Alagoas",
  AP: "Amapá",
  AM: "Amazonas",
  BA: "Bahia",
  CE: "Ceará",
  DF: "Distrito Federal",
  ES: "Espírito Santo",
  GO: "Goiás",
  MA: "Maranhão",
  MT: "Mato Grosso",
  MS: "Mato Grosso do Sul",
  MG: "Minas Gerais",
  PA: "Pará",
  PB: "Paraíba",
  PR: "Paraná",
  PE: "Pernambuco",
  PI: "Piauí",
  RJ: "Rio de Janeiro",
  RN: "Rio Grande do Norte",
  RS: "Rio Grande do Sul",
  RO: "Rondônia",
  RR: "Roraima",
  SC: "Santa Catarina",
  SP: "São Paulo",
  SE: "Sergipe",
  TO: "Tocantins",
};
const UF_POR_NOME = new Map(
  Object.entries(UF_NOMES).map(([sigla, nome]) => [semAcento(nome), sigla]),
);

/** "sp", "São Paulo", "SAO PAULO" → "SP"; qualquer outra coisa → null. */
export function normalizeUf(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = semAcento(decodeHtml(raw))
    .replace(/[^a-z ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (s.length === 2 && UF_NOMES[s.toUpperCase()]) return s.toUpperCase();
  return UF_POR_NOME.get(s) ?? null;
}

const DDD_UF: [number[], string][] = [
  [[11, 12, 13, 14, 15, 16, 17, 18, 19], "SP"],
  [[21, 22, 24], "RJ"],
  [[27, 28], "ES"],
  [[31, 32, 33, 34, 35, 37, 38], "MG"],
  [[41, 42, 43, 44, 45, 46], "PR"],
  [[47, 48, 49], "SC"],
  [[51, 53, 54, 55], "RS"],
  [[61], "DF"],
  [[62, 64], "GO"],
  [[63], "TO"],
  [[65, 66], "MT"],
  [[67], "MS"],
  [[68], "AC"],
  [[69], "RO"],
  [[71, 73, 74, 75, 77], "BA"],
  [[79], "SE"],
  [[81, 87], "PE"],
  [[82], "AL"],
  [[83], "PB"],
  [[84], "RN"],
  [[85, 88], "CE"],
  [[86, 89], "PI"],
  [[91, 93, 94], "PA"],
  [[92, 97], "AM"],
  [[95], "RR"],
  [[96], "AP"],
  [[98, 99], "MA"],
];
const UF_DO_DDD = new Map(
  DDD_UF.flatMap(([ddds, uf]) => ddds.map((d) => [String(d), uf] as const)),
);
export const ufDoDdd = (ddd: string | null | undefined) =>
  ddd ? (UF_DO_DDD.get(ddd) ?? null) : null;

/** Cidade em texto livre: só letras, espaços, hífen e apóstrofo; capitalizada. Lixo → null. */
export function normalizeCidade(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = decodeHtml(raw).replace(/\s+/g, " ").trim();
  if (s.length < 2 || s.length > 40 || !/^[\p{L} '\-.]+$/u.test(s)) return null;
  const minusc = new Set(["de", "da", "do", "das", "dos", "e"]);
  return s
    .toLowerCase()
    .split(" ")
    .map((w, i) => (i > 0 && minusc.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}

export const PL_ORDEM = [
  "Não possuo",
  "Abaixo de 40MM",
  "Entre 41MM - 80MM",
  "Entre 81MM - 150MM",
  "Entre 151MM - 300MM",
  "Acima de 300MM",
] as const;
export function normalizePl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = semAcento(decodeHtml(raw));
  return PL_ORDEM.find((o) => semAcento(o) === s) ?? null;
}

export const ASSUNTOS = [
  "Dúvidas, Sugestões e Elogios",
  "Parceiros / Fornecedores",
  "Envio de currículo",
  "Outros Assuntos",
] as const;
export function normalizeAssunto(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = semAcento(decodeHtml(raw));
  return ASSUNTOS.find((a) => semAcento(a) === s) ?? null;
}
export function normalizeCliente(raw: string | null | undefined): "sim" | "nao" | null {
  if (!raw) return null;
  const s = semAcento(decodeHtml(raw));
  if (s.startsWith("ja sou cliente")) return "sim";
  if (s.startsWith("nao sou cliente")) return "nao";
  return null;
}
export function normalizeAncord(raw: string | null | undefined): "Sim" | "Não" | null {
  const s = raw ? semAcento(decodeHtml(raw)) : "";
  return s === "sim" ? "Sim" : s === "nao" ? "Não" : null;
}

export const saoPauloDay = (ms: number) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ms));

interface RawLead {
  i?: unknown;
  f?: unknown;
  t?: unknown;
  q?: unknown;
  d?: unknown;
  e?: unknown;
  m?: unknown;
  r?: unknown;
  c?: Record<string, unknown>;
}

/** Converte a resposta do site no formato do painel; itens inválidos são descartados. */
export function normalizeSite(payload: unknown): SiteData {
  const p = (payload ?? {}) as {
    geradoEm?: unknown;
    dicionario?: Record<string, unknown>;
    leads?: unknown;
    ruido?: unknown;
  };
  if (!Array.isArray(p.leads) || !Array.isArray(p.ruido))
    throw new Error("Resposta do site sem leads.");
  const dic = (p.dicionario ?? {}) as Record<string, unknown>;
  const valor = (campo: string, c: Record<string, unknown> | undefined): string | null => {
    const idx = c?.[campo];
    const lista = dic[campo];
    if (typeof idx !== "number" || !Array.isArray(lista)) return null;
    const v = lista[idx];
    return typeof v === "string" && v !== "Array" ? v : null;
  };
  const leads: SiteLead[] = [];
  for (const raw of p.leads as RawLead[]) {
    const t = Number(raw.t);
    const form = Number(raw.f);
    if (!Number.isFinite(t) || !Number.isFinite(form)) continue;
    const c = raw.c;
    const ufForm = normalizeUf(valor("uf", c));
    const ddd = typeof raw.d === "string" ? raw.d : null;
    const ufDdd = ufDoDdd(ddd);
    const pagina = valor("pagina_envio", c);
    const paginaLimpa = pagina && /^\/[\w\-/]*$/.test(pagina) ? pagina : null;
    const conta = temContaXp(valor("account", c));
    leads.push({
      id: Number(raw.i) || 0,
      form,
      quando: new Date(t * 1000).toISOString(),
      dia: saoPauloDay(t * 1000),
      faixa: faixaCanonica(valor("faixa", c)),
      conta: conta == null ? null : conta ? "sim" : "nao",
      pl: normalizePl(valor("pl", c)),
      ancord: normalizeAncord(valor("ancord", c)),
      cidade: normalizeCidade(valor("cidade", c)),
      uf: ufForm ?? ufDdd,
      ufOrigem: ufForm ? "formulario" : ufDdd ? "ddd" : null,
      cliente: normalizeCliente(valor("cliente", c)),
      assunto: normalizeAssunto(valor("assunto", c)),
      email: raw.e === "p" ? "pessoal" : raw.e === "c" ? "corporativo" : null,
      marketing: raw.m === 1 ? true : raw.m === 0 ? false : null,
      pagina: paginaLimpa,
      filial: filialOf(paginaLimpa),
      ref:
        typeof raw.r === "string" && /^[a-f0-9-]{4,8}$/i.test(raw.r) ? raw.r.toLowerCase() : null,
      nome: null,
      contatoEmail: null,
      telefone: null,
    });
  }
  const ruido: SiteRuido[] = [];
  for (const raw of p.ruido as { f?: unknown; d?: unknown; q?: unknown; n?: unknown }[]) {
    const motivo = raw.q;
    if (
      (motivo === "duplicado" || motivo === "suspeito" || motivo === "teste") &&
      typeof raw.d === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(raw.d)
    ) {
      ruido.push({ form: Number(raw.f), dia: raw.d, motivo, n: Number(raw.n) || 0 });
    }
  }
  leads.sort((a, b) => b.quando.localeCompare(a.quando));
  return {
    geradoEm: typeof p.geradoEm === "string" ? p.geradoEm : new Date().toISOString(),
    leads,
    ruido,
  };
}

// ---------- Filtros e agregações (navegador) ----------

export type Periodo = "tudo" | "12m" | "90d" | "30d" | "mes" | "custom";

export function periodoRange(
  periodo: Periodo,
  hoje: string,
  custom: { de: string; ate: string } = { de: "", ate: "" },
): { de: string; ate: string } {
  const menos = (n: number) =>
    new Date(Date.parse(hoje + "T00:00:00Z") - n * 86_400_000).toISOString().slice(0, 10);
  switch (periodo) {
    case "12m":
      return { de: menos(364), ate: hoje };
    case "90d":
      return { de: menos(89), ate: hoje };
    case "30d":
      return { de: menos(29), ate: hoje };
    case "mes":
      return { de: hoje.slice(0, 8) + "01", ate: hoje };
    case "custom":
      return custom;
    default:
      return { de: "", ate: "" };
  }
}

export interface SiteFiltro {
  de?: string;
  ate?: string;
  form?: number | null;
  filial?: string;
}
const noPeriodo = (dia: string, f: SiteFiltro) =>
  (!f.de || dia >= f.de) && (!f.ate || dia <= f.ate);

export function filtrarLeads(
  leads: SiteLead[],
  f: SiteFiltro,
  filialDe: (l: SiteLead) => string | null,
) {
  return leads.filter(
    (l) =>
      noPeriodo(l.dia, f) &&
      (!f.form || l.form === f.form) &&
      (!f.filial || filialDe(l) === f.filial),
  );
}
export function filtrarRuido(ruido: SiteRuido[], f: SiteFiltro) {
  // Ruído não tem filial: com filtro de filial, fica de fora.
  if (f.filial) return [];
  return ruido.filter((r) => noPeriodo(r.dia, f) && (!f.form || r.form === f.form));
}

export interface Barra {
  label: string;
  n: number;
}

/** Conta por chave; null vira "Não informado". Ordem fixa quando informada, senão do maior ao menor. */
export function contar<T>(
  itens: T[],
  chave: (x: T) => string | null,
  ordem?: readonly string[],
  vazio = "Não informado",
): Barra[] {
  const m = new Map<string, number>();
  for (const x of itens) {
    const k = chave(x) ?? vazio;
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  const rows = [...m].map(([label, n]) => ({ label, n }));
  if (ordem) {
    const pos = (s: string) =>
      ordem.includes(s) ? ordem.indexOf(s) : ordem.length + (s === vazio ? 1 : 0);
    return rows.sort((a, b) => pos(a.label) - pos(b.label) || b.n - a.n);
  }
  return rows.sort((a, b) =>
    a.label === vazio
      ? 1
      : b.label === vazio
        ? -1
        : b.n - a.n || a.label.localeCompare(b.label, "pt-BR"),
  );
}

/** Série temporal: por dia até 62 dias, senão por mês. Períodos sem lead = 0. */
export function serieTemporal(
  dias: { dia: string; n: number }[],
  de?: string,
  ate?: string,
): { granularidade: "dia" | "mes"; pontos: Barra[] } {
  const ordenados = dias.map((d) => d.dia).sort();
  const ini = de || ordenados[0];
  const fim = ate || ordenados.at(-1);
  if (!ini || !fim || fim < ini) return { granularidade: "dia", pontos: [] };
  const span = (Date.parse(fim) - Date.parse(ini)) / 86_400_000 + 1;
  const porDia = span <= 62;
  const chave = (d: string) => (porDia ? d : d.slice(0, 7));
  const soma = new Map<string, number>();
  for (const d of dias) soma.set(chave(d.dia), (soma.get(chave(d.dia)) ?? 0) + d.n);
  const pontos: Barra[] = [];
  if (porDia) {
    for (
      let t = Date.parse(ini + "T00:00:00Z");
      t <= Date.parse(fim + "T00:00:00Z");
      t += 86_400_000
    ) {
      const d = new Date(t).toISOString().slice(0, 10);
      pontos.push({ label: d, n: soma.get(d) ?? 0 });
    }
  } else {
    let [y, m] = ini.slice(0, 7).split("-").map(Number) as [number, number];
    const fimMes = fim.slice(0, 7);
    for (let guard = 0; guard < 240; guard++) {
      const k = `${y}-${String(m).padStart(2, "0")}`;
      pontos.push({ label: k, n: soma.get(k) ?? 0 });
      if (k === fimMes) break;
      m++;
      if (m > 12) {
        m = 1;
        y++;
      }
    }
  }
  return { granularidade: porDia ? "dia" : "mes", pontos };
}

/** Patrimônio estimado pelo ponto médio da faixa ("sem capital" fica fora). */
const FAIXA_VALOR: Record<string, number> = {
  "Até R$50 mil": 25_000,
  "De R$50 mil a R$100 mil": 75_000,
  "De R$100 mil a R$300 mil": 200_000,
  "De R$300 mil a R$1 milhão": 650_000,
  "Acima de R$1 milhão": 1_000_000,
};
export function patrimonioMedio(leads: SiteLead[]): { valor: number | null; n: number } {
  const v = leads
    .map((l) => (l.faixa ? FAIXA_VALOR[l.faixa] : undefined))
    .filter((x): x is number => x != null);
  return {
    valor: v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null,
    n: v.length,
  };
}
export { FAIXA_ORDEM };

// ---------- Planilha ----------

function cell(v: string | number | boolean | null | undefined): string {
  if (v == null) return "";
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export function siteLeadsCsv(
  leads: SiteLead[],
  extra: (l: SiteLead) => { filial: string | null; canal: string | null; campanha: string | null },
): string {
  const head = [
    "Data",
    "Formulário",
    "Filial",
    "Página do envio",
    "Faixa de patrimônio",
    "Conta XP",
    "PL (expansão)",
    "ANCORD",
    "Cidade",
    "UF",
    "UF de onde",
    "Já é cliente",
    "Assunto",
    "Tipo de e-mail (pessoal/corporativo)",
    "Aceitou marketing",
    "Origem (GA4)",
    "Campanha (GA4)",
    "Nº do envio no WordPress",
    "Nome",
    "E-mail",
    "Telefone",
  ];
  const linhas = leads.map((l) => {
    const x = extra(l);
    return [
      l.dia.split("-").reverse().join("/"),
      siteFormName(l.form),
      x.filial,
      l.pagina,
      l.faixa,
      l.conta === "sim" ? "Tem conta" : l.conta === "nao" ? "Não tem" : null,
      l.pl,
      l.ancord,
      l.cidade,
      l.uf,
      l.ufOrigem === "ddd" ? "DDD do telefone" : l.ufOrigem === "formulario" ? "Formulário" : null,
      l.cliente === "sim" ? "Sim" : l.cliente === "nao" ? "Não" : null,
      l.assunto,
      l.email,
      l.marketing == null ? null : l.marketing ? "Sim" : "Não",
      x.canal,
      x.campanha,
      l.id,
      l.nome,
      l.contatoEmail,
      fmtTelefone(l.telefone),
    ]
      .map(cell)
      .join(";");
  });
  return "\uFEFF" + [head.map(cell).join(";"), ...linhas].join("\r\n") + "\r\n";
}

// ---------- Contatos (nome, e-mail, telefone) ----------

/** "11987654321" → "(11) 98765-4321". */
export function fmtTelefone(tel: string | null | undefined): string | null {
  if (!tel) return null;
  const d = tel.replace(/\D/g, "");
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return d || null;
}
/** Link do WhatsApp para celulares (11 dígitos com DDD). */
export const whatsappUrl = (tel: string | null) =>
  tel && /^\d{11}$/.test(tel) ? `https://wa.me/55${tel}` : null;

/** Junta nome, e-mail e telefone (resposta /contatos) aos leads pelo nº do envio. */
export function anexarContatos(data: SiteData, payload: unknown): SiteData {
  const lista = (payload as { contatos?: unknown } | null)?.contatos;
  if (!Array.isArray(lista)) return data;
  const porId = new Map<number, { nome?: unknown; email?: unknown; tel?: unknown }>();
  for (const c of lista as { i?: unknown }[])
    if (typeof c?.i === "number") porId.set(c.i, c as never);
  const txt = (v: unknown, max: number) =>
    typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;
  return {
    ...data,
    leads: data.leads.map((l) => {
      const c = porId.get(l.id);
      if (!c) return l;
      const tel = typeof c.tel === "string" ? c.tel.replace(/\D/g, "") : "";
      return {
        ...l,
        nome: txt(c.nome, 80),
        contatoEmail: txt(c.email, 120)?.toLowerCase() ?? null,
        telefone: tel.length >= 10 && tel.length <= 11 ? tel : null,
      };
    }),
  };
}

/** Busca por nome, e-mail ou telefone (dígitos), sem acento e sem maiúsculas. */
export function buscarLeads(leads: SiteLead[], termo: string): SiteLead[] {
  const q = termo
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
  if (!q) return leads;
  const dig = q.replace(/\D/g, "");
  return leads.filter((l) => {
    const nome = (l.nome ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
    return (
      nome.includes(q) ||
      (l.contatoEmail ?? "").includes(q) ||
      (dig.length >= 4 && (l.telefone ?? "").includes(dig)) ||
      String(l.id) === q
    );
  });
}
