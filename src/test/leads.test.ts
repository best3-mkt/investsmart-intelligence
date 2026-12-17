import { describe, expect, it } from "vitest";
import {
  classifyTouch,
  compressPath,
  filialOf,
  formName,
  FAIXA_ORDEM,
  faixaCanonica,
  leadFromRow,
  leadsByChannel,
  pagePath,
  patrimonioEstimado,
  summarizeFiliais,
  summarizeForms,
  temContaXp,
  utmLabel,
  csvCell,
  filterLeads,
  leadDay,
  leadsToCsv,
  presetRange,
  ORDEM_FAIXAS,
  campanhaDoLead,
  contaDoLead,
  countBy,
  faixaDoLead,
  filialOuPagina,
  leadsPerDay,
} from "@/lib/leads";
import { Q_LEADS } from "@/lib/ga4.server";

const row = (over: Record<string, string | null> = {}): Record<string, string | null> => ({
  lead_key: "558b160b-0910-4440-95d3-9cf4ef95658d",
  quando: "2026-12-16T17:21:53Z",
  form_id: "115735",
  lead_type: "escritorio",
  url_lead: "https://investsmart.com.br/escritorio/rio-de-janeiro/?utm_source=x",
  ref_lead: "https://www.google.com/",
  faixa: null,
  conta_xp: null,
  com_cookies: "false",
  primeiro_url: null,
  primeiro_ref: null,
  sessao_url: null,
  sessao_ref: null,
  caminho: null,
  sessoes: "0",
  primeiro_ts: null,
  ...over,
});

describe("leads: origem e trajetória", () => {
  it("classifica canal pela URL de entrada e pela referência", () => {
    expect(classifyTouch("https://a.com/?gclid=1", null).canal).toBe("Google Ads");
    expect(classifyTouch("https://a.com/?fbclid=1", null).grupo).toBe("pago");
    const meta = classifyTouch(
      "https://a.com/lp?utm_source=instagram&utm_medium=cpc&utm_campaign=Filial%20RJ",
      null,
    );
    expect(meta.canal).toBe("Meta Ads");
    expect(meta.campaign).toBe("Filial RJ");
    expect(utmLabel(meta)).toBe("instagram / cpc · Filial RJ");
    expect(classifyTouch("https://a.com/?utm_source=newsletter", null).canal).toBe(
      "Campanha (UTM)",
    );
    expect(classifyTouch("https://a.com/", "https://www.google.com/").canal).toBe("Busca orgânica");
    expect(classifyTouch("https://a.com/", "https://l.instagram.com/").grupo).toBe("organico");
    expect(classifyTouch("https://a.com/", "https://www.instagram.com/").canal).toBe(
      "Redes sociais (orgânico)",
    );
    expect(classifyTouch("https://a.com/", "https://blog.exemplo.com/post").referencia).toBe(
      "blog.exemplo.com",
    );
    expect(classifyTouch("https://investsmart.com.br/x", "https://investsmart.com.br/").canal).toBe(
      "Direto / sem origem",
    );
  });

  it("não expõe gclid/fbclid: landing é só host e caminho", () => {
    expect(pagePath("https://investsmart.com.br/escritorio/atibaia/?gclid=abc#f")).toBe(
      "investsmart.com.br/escritorio/atibaia",
    );
    expect(pagePath("https://investsmart.com.br/")).toBe("investsmart.com.br/");
  });

  it("nome da filial vem do endereço da LP", () => {
    expect(filialOf("investsmart.com.br/escritorio/rio-de-janeiro")).toBe("Rio de Janeiro");
    expect(filialOf("investsmart.com.br/escritorio/sao-jose-dos-campos/")).toBe(
      "Sao Jose dos Campos",
    );
    expect(filialOf("investsmart.com.br/abra-um-escritorio")).toBeNull();
    expect(formName("115735")).toMatch(/filial/);
    expect(formName("999")).toBe("Formulário 999");
  });

  it("patrimônio: ponto médio da faixa, 'sem capital' fora da média", () => {
    expect(patrimonioEstimado("Até R$50 mil")).toBe(25_000);
    expect(patrimonioEstimado("De R$100 mil a R$300 mil")).toBe(200_000);
    expect(patrimonioEstimado("De R$300 mil a R$1 milhão")).toBe(650_000);
    expect(patrimonioEstimado("Acima de R$1 milhão")).toBe(1_000_000);
    expect(patrimonioEstimado("Não tenho capital para investir")).toBeNull();
    expect(patrimonioEstimado(null)).toBeNull();
  });

  it("caminho sem repetições seguidas", () => {
    expect(compressPath(["a", "a", "b", null, "b", "a"])).toEqual(["a", "b", "a"]);
  });

  it("lead sem cookies: só a visita do envio, sem primeiro contato", () => {
    const l = leadFromRow(row());
    expect(l?.comCookies).toBe(false);
    expect(l?.primeiroContato).toBeNull();
    expect(l?.sessaoConversao.canal).toBe("Campanha (UTM)");
    expect(l?.filial).toBe("Rio de Janeiro");
    expect(l?.caminho).toEqual(["investsmart.com.br/escritorio/rio-de-janeiro"]);
    expect(l?.id).toBe("558b160b");
    expect(leadFromRow(row({ form_id: null }))).toBeNull();
  });

  it("lead com cookies: primeiro contato, caminho e dias até converter", () => {
    const l = leadFromRow(
      row({
        com_cookies: "true",
        faixa: "De R$100 mil a R$300 mil",
        primeiro_url: "https://investsmart.com.br/?utm_source=google&utm_medium=cpc&gclid=z",
        primeiro_ref: null,
        sessao_url: "https://investsmart.com.br/onde-estamos-3/",
        sessao_ref: "https://www.google.com/",
        caminho:
          "investsmart.com.br/ | investsmart.com.br/ | investsmart.com.br/escritorio/rio-de-janeiro/",
        sessoes: "2",
        primeiro_ts: String(Date.parse("2026-12-14T17:21:53Z") * 1000),
      }),
    );
    expect(l?.primeiroContato?.canal).toBe("Google Ads");
    expect(l?.primeiroContato?.landing).toBe("investsmart.com.br/");
    expect(l?.sessaoConversao.canal).toBe("Busca orgânica");
    expect(l?.caminho).toEqual([
      "investsmart.com.br/",
      "investsmart.com.br/escritorio/rio-de-janeiro",
    ]);
    expect(l?.diasAteConverter).toBe(2);
    expect(l?.patrimonioEstimado).toBe(200_000);
  });

  it("resumo por formulário e página: mais conversões, última data e patrimônio médio", () => {
    const a = leadFromRow(row({ faixa: "Até R$50 mil", quando: "2026-12-15T10:00:00Z" }))!;
    const b = leadFromRow(row({ faixa: "Acima de R$1 milhão", quando: "2026-12-16T10:00:00Z" }))!;
    const c = leadFromRow(
      row({ form_id: "115090", url_lead: "https://investsmart.com.br/abra-um-escritorio/" }),
    )!;
    const [top, second] = summarizeForms([c, a, b]);
    expect(top?.leads).toBe(2);
    expect(top?.filial).toBe("Rio de Janeiro");
    expect(top?.ultima).toBe("2026-12-16T10:00:00Z");
    expect(top?.patrimonioMedio).toBe(512_500);
    expect(top?.porGrupo.campanha).toBe(2);
    expect(second?.patrimonioMedio).toBeNull();
    expect(leadsByChannel([a, b, c])[0]).toEqual({
      canal: "Campanha (UTM)",
      grupo: "campanha",
      leads: 2,
    });
  });

  it("consulta de leads conta cada envio uma vez e ignora testes", () => {
    expect(Q_LEADS).toMatch(/GROUP BY lead_key/);
    expect(Q_LEADS).toMatch(/!= 'teste'/);
    expect(Q_LEADS).not.toMatch(/user_id|email|nome|telefone/i);
  });
});

describe("filiais: conversões e faixa de patrimônio", () => {
  it("normaliza faixas e conta XP", () => {
    expect(faixaCanonica("De R$100 mil a R$300 mil")).toBe("De R$100 mil a R$300 mil");
    expect(faixaCanonica("Acima de R$1 milhão")).toBe("Acima de R$1 milhão");
    expect(faixaCanonica("Não tenho capital para investir")).toBe(
      "Não tenho capital para investir",
    );
    expect(faixaCanonica("outra coisa")).toBeNull();
    expect(temContaXp("Tenho conta na XP Investimentos")).toBe(true);
    expect(temContaXp("Ainda não tenho conta na XP Investimentos")).toBe(false);
    expect(temContaXp(null)).toBeNull();
  });

  it("agrupa só LPs de filial, conta faixas e conta XP", () => {
    const rj = (faixa: string | null, conta: string | null, quando: string) =>
      leadFromRow(row({ faixa, conta_xp: conta, quando }))!;
    const atibaia = leadFromRow(
      row({ url_lead: "https://investsmart.com.br/escritorio/atibaia/", faixa: "Até R$50 mil" }),
    )!;
    const expansao = leadFromRow(
      row({ url_lead: "https://investsmart.com.br/abra-um-escritorio/" }),
    )!;
    const [first, second, third] = summarizeFiliais([
      rj("De R$100 mil a R$300 mil", "Tenho conta na XP Investimentos", "2026-12-18T10:00:00Z"),
      rj(
        "Acima de R$1 milhão",
        "Ainda não tenho conta na XP Investimentos",
        "2026-12-19T10:00:00Z",
      ),
      rj(null, null, "2026-12-17T10:00:00Z"),
      atibaia,
      expansao,
    ]);
    expect(third).toBeUndefined();
    expect(first?.filial).toBe("Rio de Janeiro");
    expect(first?.leads).toBe(3);
    expect(first?.comFaixa).toBe(2);
    expect(first?.faixas["De R$100 mil a R$300 mil"]).toBe(1);
    expect(first?.faixas["Acima de R$1 milhão"]).toBe(1);
    expect(first?.patrimonioMedio).toBe(600_000);
    expect([first?.comConta, first?.semConta]).toEqual([1, 1]);
    expect(first?.ultima).toBe("2026-12-19T10:00:00Z");
    expect(second?.filial).toBe("Atibaia");
    expect(FAIXA_ORDEM).toHaveLength(6);
  });

  it("consulta lê faixa e conta XP do envio", () => {
    expect(Q_LEADS).toMatch(/'patrimonio_faixa'/);
    expect(Q_LEADS).toMatch(/'conta_xp'/);
  });
});

describe("filtros por data e dados da conversão, e planilha", () => {
  const mk = (over: Record<string, string | null>) => leadFromRow(row(over))!;
  const a = mk({
    quando: "2026-12-18T02:30:00Z",
    faixa: "Até R$50 mil",
    conta_xp: "Tenho conta na XP Investimentos",
  });
  const b = mk({
    quando: "2026-12-19T15:00:00Z",
    faixa: "Acima de R$1 milhão",
    url_lead:
      "https://investsmart.com.br/escritorio/atibaia/?utm_source=google&utm_medium=cpc&utm_campaign=atibaia-dez",
  });
  const c = mk({
    quando: "2026-12-20T12:00:00Z",
    form_id: "115090",
    url_lead: "https://investsmart.com.br/abra-um-escritorio/",
    ref_lead: "https://www.google.com/",
  });

  it("dia do envio no fuso de São Paulo", () => {
    expect(leadDay("2026-12-18T02:30:00Z")).toBe("2026-12-17");
  });

  it("atalhos de período a partir de hoje", () => {
    expect(presetRange("hoje", "2026-12-20")).toEqual({ de: "2026-12-20", ate: "2026-12-20" });
    expect(presetRange("ontem", "2026-12-20")).toEqual({ de: "2026-12-19", ate: "2026-12-19" });
    expect(presetRange("7d", "2026-12-20")).toEqual({ de: "2026-12-14", ate: "2026-12-20" });
    expect(presetRange("tudo", "2026-12-20")).toEqual({ de: "", ate: "" });
    expect(presetRange("custom", "2026-12-20", { de: "2026-12-01", ate: "" })).toEqual({
      de: "2026-12-01",
      ate: "",
    });
  });

  it("filtra por data, filial, faixa, conta, canal e campanha", () => {
    const all = [a, b, c];
    expect(filterLeads(all, { de: "2026-12-18", ate: "2026-12-19" })).toEqual([b]);
    expect(filterLeads(all, { de: "2026-12-17", ate: "2026-12-17" })).toEqual([a]);
    expect(filterLeads(all, { filial: "Atibaia" })).toEqual([b]);
    expect(filterLeads(all, { faixa: "Até R$50 mil" })).toEqual([a]);
    expect(filterLeads(all, { faixa: "sem-faixa" })).toEqual([c]);
    expect(filterLeads(all, { conta: "sim" })).toEqual([a]);
    expect(filterLeads(all, { conta: "sem-info" })).toEqual([b, c]);
    expect(filterLeads(all, { canal: "Busca orgânica" })).toEqual([c]);
    expect(filterLeads(all, { campanha: "atibaia-dez" })).toEqual([b]);
    expect(filterLeads(all, { campanha: "sem-campanha" })).toEqual([a, c]);
    expect(filterLeads(all, {})).toHaveLength(3);
  });

  it("planilha: cabeçalho, uma linha por lead, sem dados pessoais e protegida contra fórmulas", () => {
    const csv = leadsToCsv([a, b]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const linhas = csv.trim().split("\r\n");
    expect(linhas).toHaveLength(3);
    expect(linhas[0]).toContain("Faixa de patrimônio");
    expect(linhas[1]).toContain("Atibaia");
    expect(linhas[1]).toContain("atibaia-dez");
    expect(linhas[2]).toContain("17/12/2026");
    expect(csv).not.toMatch(/e-?mail:|telefone:/i);
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell('a;b"c')).toBe('"a;b""c"');
    expect(csvCell(null)).toBe("");
  });
});

describe("gráficos da aba", () => {
  const mk = (over: Record<string, string | null>) => leadFromRow(row(over))!;
  const a = mk({
    quando: "2026-12-18T15:00:00Z",
    faixa: "Até R$50 mil",
    conta_xp: "Tenho conta na XP Investimentos",
  });
  const b = mk({ quando: "2026-12-18T16:00:00Z", faixa: "Acima de R$1 milhão" });
  const c = mk({
    quando: "2026-12-20T12:00:00Z",
    form_id: "115090",
    url_lead: "https://investsmart.com.br/abra-um-escritorio/",
  });

  it("leads por dia preenche os dias sem envio com zero", () => {
    expect(leadsPerDay([a, b, c])).toEqual([
      { label: "2026-12-18", leads: 2 },
      { label: "2026-12-19", leads: 0 },
      { label: "2026-12-20", leads: 1 },
    ]);
    expect(leadsPerDay([a], "2026-12-17", "2026-12-18")).toHaveLength(2);
    expect(leadsPerDay([])).toEqual([]);
  });

  it("faixa na ordem do formulário e contagens por filial/página e conta", () => {
    expect(countBy([b, a, c], faixaDoLead, ORDEM_FAIXAS).map((r) => r.label)).toEqual([
      "Até R$50 mil",
      "Acima de R$1 milhão",
      "Não informada",
    ]);
    expect(countBy([a, b, c], filialOuPagina)).toEqual([
      { label: "Filial Rio de Janeiro", leads: 2 },
      { label: "/abra-um-escritorio", leads: 1 },
    ]);
    expect(countBy([a, b, c], contaDoLead)[0]).toEqual({ label: "Sem informação", leads: 2 });
    expect(campanhaDoLead(c)).toBe("Sem utm_campaign");
  });
});
