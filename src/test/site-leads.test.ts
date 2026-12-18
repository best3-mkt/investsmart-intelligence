import { describe, expect, it } from "vitest";
import {
  contar,
  decodeHtml,
  filtrarLeads,
  filtrarRuido,
  normalizeCidade,
  normalizeSite,
  normalizeUf,
  patrimonioMedio,
  periodoRange,
  serieTemporal,
  siteLeadsCsv,
  ufDoDdd,
  anexarContatos,
  buscarLeads,
  fmtTelefone,
  whatsappUrl,
} from "@/lib/site-leads";
import { readSiteLeads } from "@/lib/site-leads.server";

const payload = {
  geradoEm: "2026-12-17T20:00:00-03:00",
  dicionario: {
    faixa: ["De R$100 mil a R$300 mil", "Acima de R$1 milhão", "Array"],
    account: ["Tenho conta na XP Investimentos", "Ainda não tenho conta na XP Investimentos"],
    pl: ["Entre 41MM - 80MM", "Não possuo"],
    ancord: ["Sim"],
    uf: ["sp", "response.write(9490611*9606084)", "Rio de Janeiro"],
    cidade: ["são josé dos campos", "http://x.zzz", "Atibaia"],
    cliente: ["Ja sou cliente InvestSmart", "Sugestao"],
    assunto: ["Parceiros &#047; Fornecedores"],
    pagina_envio: ["/escritorio/rio-de-janeiro/", "javascript:alert(1)"],
  },
  leads: [
    { i: 10, f: 115735, t: 1701287967, q: "ok", d: "11", e: "p", c: { faixa: 0, account: 0 } },
    {
      i: 11,
      f: 115735,
      t: 1797540000,
      q: "ok",
      d: "21",
      e: "c",
      r: "558b160b",
      c: { faixa: 1, account: 1, pagina_envio: 0 },
    },
    {
      i: 12,
      f: 115090,
      t: 1797450000,
      q: "ok",
      d: "47",
      c: { pl: 0, ancord: 0, uf: 1, cidade: 1 },
    },
    { i: 13, f: 115090, t: 1797450000, q: "ok", c: { pl: 1, uf: 2, cidade: 0 } },
    {
      i: 14,
      f: 114639,
      t: 1797450000,
      q: "ok",
      m: 1,
      c: { cliente: 0, assunto: 0, pagina_envio: 1 },
    },
    { i: 15, f: 114639, t: 1797450000, q: "ok", c: { cliente: 1, faixa: 2 } },
    { f: "x", t: "y" },
  ],
  ruido: [
    { f: 115735, d: "2024-03-01", q: "duplicado", n: 900 },
    { f: 115735, d: "2026-12-16", q: "suspeito", n: 5 },
    { f: 115735, d: "2026-12-16", q: "outro", n: 5 },
  ],
};

describe("formulários do site: normalização", () => {
  const data = normalizeSite(payload);
  const byId = (id: number) => data.leads.find((l) => l.id === id)!;

  it("descarta itens inválidos e ordena do mais recente", () => {
    expect(data.leads).toHaveLength(6);
    expect(data.leads[0]?.id).toBe(11);
    expect(data.ruido).toHaveLength(2);
  });

  it("campos de perfil normalizados; lixo e ataques viram null", () => {
    expect(byId(10).faixa).toBe("De R$100 mil a R$300 mil");
    expect(byId(10).conta).toBe("sim");
    expect(byId(10).uf).toBe("SP");
    expect(byId(10).ufOrigem).toBe("ddd");
    expect(byId(11).filial).toBe("Rio de Janeiro");
    expect(byId(11).ref).toBe("558b160b");
    expect(byId(12).uf).toBe("SC");
    expect(byId(12).ufOrigem).toBe("ddd");
    expect(byId(12).cidade).toBeNull();
    expect(byId(12).ancord).toBe("Sim");
    expect(byId(13).uf).toBe("RJ");
    expect(byId(13).ufOrigem).toBe("formulario");
    expect(byId(13).cidade).toBe("São José dos Campos");
    expect(byId(13).pl).toBe("Não possuo");
    expect(byId(14).cliente).toBe("sim");
    expect(byId(14).assunto).toBe("Parceiros / Fornecedores");
    expect(byId(14).pagina).toBeNull();
    expect(byId(14).marketing).toBe(true);
    expect(byId(15).cliente).toBeNull();
    expect(byId(15).faixa).toBeNull();
  });

  it("utilitários", () => {
    expect(decodeHtml("a &#047; b &amp; c")).toBe("a / b & c");
    expect(normalizeUf("Sao paulo")).toBe("SP");
    expect(normalizeUf("Solteiro(a)")).toBeNull();
    expect(ufDoDdd("61")).toBe("DF");
    expect(ufDoDdd("20")).toBeNull();
    expect(normalizeCidade("RIO DE JANEIRO")).toBe("Rio de Janeiro");
    expect(normalizeCidade("1yrphmg.jpg")).toBeNull();
  });
});

describe("formulários do site: filtros e gráficos", () => {
  const data = normalizeSite(payload);
  const semFilial = () => null;

  it("período e formulário; ruído some com filtro de filial", () => {
    expect(filtrarLeads(data.leads, { de: "2026-01-01" }, semFilial)).toHaveLength(5);
    expect(filtrarLeads(data.leads, { form: 115090 }, semFilial)).toHaveLength(2);
    expect(filtrarLeads(data.leads, { filial: "Rio de Janeiro" }, (l) => l.filial)).toHaveLength(1);
    expect(filtrarRuido(data.ruido, { de: "2026-01-01" })).toHaveLength(1);
    expect(filtrarRuido(data.ruido, { filial: "x" })).toHaveLength(0);
    expect(periodoRange("mes", "2026-12-17")).toEqual({ de: "2026-12-01", ate: "2026-12-17" });
    expect(periodoRange("30d", "2026-12-17").de).toBe("2026-11-18");
  });

  it("série: por dia até 62 dias, senão por mês, com zeros", () => {
    const d = serieTemporal([
      { dia: "2026-12-01", n: 2 },
      { dia: "2026-12-03", n: 1 },
    ]);
    expect(d.granularidade).toBe("dia");
    expect(d.pontos.map((p) => p.n)).toEqual([2, 0, 1]);
    const m = serieTemporal([
      { dia: "2023-11-29", n: 1 },
      { dia: "2024-02-10", n: 3 },
    ]);
    expect(m.granularidade).toBe("mes");
    expect(m.pontos.map((p) => p.label)).toEqual(["2023-11", "2023-12", "2024-01", "2024-02"]);
  });

  it("contagens com ordem fixa e 'Não informado' por último; patrimônio médio", () => {
    const f = data.leads.filter((l) => l.form === 115735);
    expect(
      contar(f, (l) => l.faixa, ["Acima de R$1 milhão", "De R$100 mil a R$300 mil"]).map(
        (b) => b.label,
      ),
    ).toEqual(["Acima de R$1 milhão", "De R$100 mil a R$300 mil"]);
    expect(contar(data.leads, (l) => l.cidade).at(-1)?.label).toBe("Não informado");
    expect(patrimonioMedio(f)).toEqual({ valor: 600_000, n: 2 });
  });

  it("planilha sem contato e protegida contra fórmulas", () => {
    const csv = siteLeadsCsv(data.leads, () => ({ filial: null, canal: "=cmd", campanha: null }));
    expect(csv.split("\r\n")[0]).toContain("Faixa de patrimônio");
    expect(csv).toContain("'=cmd");
    // Nenhum endereço de e-mail nem número de telefone (8+ dígitos seguidos).
    expect(csv).not.toMatch(/@|\d{8,}/);
  });
});

describe("leitura do site no servidor", () => {
  it("sem chave: não configurado; chave recusada: mensagem clara", async () => {
    expect(await readSiteLeads(undefined)).toEqual({ status: "not_configured" });
    const r = await readSiteLeads(
      "x",
      (async () => new Response("{}", { status: 401 })) as typeof fetch,
    );
    expect(r.status).toBe("error");
  });

  it("chave aceita: dados normalizados", async () => {
    const r = await readSiteLeads("ok", (async () => Response.json(payload)) as typeof fetch);
    expect(r.status).toBe("ok");
    if (r.status === "ok") expect(r.data.leads).toHaveLength(6);
  });
});

describe("contatos dos leads", () => {
  const data = anexarContatos(normalizeSite(payload), {
    contatos: [
      { i: 11, nome: "  Maria Antônia ", email: "Maria@Exemplo.com", tel: "21987654321" },
      { i: 12, nome: "João", email: "joao@empresa.com.br", tel: "4733221100" },
      { i: 99, nome: "Fora", email: "x@x.com", tel: "1" },
    ],
  });
  const byId = (id: number) => data.leads.find((l) => l.id === id)!;

  it("anexa pelo nº do envio, normaliza e ignora quem não existe", () => {
    expect(byId(11)).toMatchObject({
      nome: "Maria Antônia",
      contatoEmail: "maria@exemplo.com",
      telefone: "21987654321",
    });
    expect(byId(12).telefone).toBe("4733221100");
    expect(byId(10).nome).toBeNull();
    expect(anexarContatos(normalizeSite(payload), null).leads[0]?.nome).toBeNull();
  });

  it("formata telefone e gera WhatsApp só para celular", () => {
    expect(fmtTelefone("21987654321")).toBe("(21) 98765-4321");
    expect(fmtTelefone("4733221100")).toBe("(47) 3322-1100");
    expect(whatsappUrl("21987654321")).toBe("https://wa.me/5521987654321");
    expect(whatsappUrl("4733221100")).toBeNull();
  });

  it("busca por nome sem acento, e-mail, telefone e nº do envio", () => {
    expect(buscarLeads(data.leads, "antonia").map((l) => l.id)).toEqual([11]);
    expect(buscarLeads(data.leads, "empresa.com").map((l) => l.id)).toEqual([12]);
    expect(buscarLeads(data.leads, "98765").map((l) => l.id)).toEqual([11]);
    expect(buscarLeads(data.leads, "12").map((l) => l.id)).toEqual([12]);
    expect(buscarLeads(data.leads, "")).toHaveLength(data.leads.length);
  });
});
