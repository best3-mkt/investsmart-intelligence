import { describe, expect, it } from "vitest";
import {
  GA4_CACHE_MS,
  GA4_SCHEMA_VERSION,
  normalizeGa4Data,
  bqRows,
  classifyDatasetCheck,
  isAmbiguousAccessError,
  campaignLabel,
  originByChannel,
  fillDays,
  ga4Period,
  periodPhrase,
  periodShort,
  resolvePeriod,
  windowCompleteOn,
  firstSectionBelowHalf,
  fmtDuration,
  groupSections,
  reqBool,
  sortDwellPages,
  isMissingTablesError,
  optNum,
  reqNum,
  saoPauloToday,
} from "@/lib/ga4";
import {
  Q_DWELL_DOMAINS,
  Q_DWELL_PAGES,
  Q_ORIGIN,
  Q_SCROLL_PAGES,
  Q_SECTIONS,
  readGa4,
} from "@/lib/ga4.server";

describe("GA4 / BigQuery", () => {
  it("sem segredo configurado devolve 'não configurada', sem números", async () => {
    expect(await readGa4(undefined)).toEqual({ status: "not_configured" });
    expect(await readGa4("  ")).toEqual({ status: "not_configured" });
  });

  it("segredo inválido vira erro, nunca dados", async () => {
    expect((await readGa4("não é json")).status).toBe("error");
    expect((await readGa4('{"client_email":"a@b"}')).status).toBe("error");
  });

  it("reconhece dataset ou tabelas ainda inexistentes", () => {
    expect(isMissingTablesError(404, "Not found: Dataset x:analytics_352116736")).toBe(true);
    expect(isMissingTablesError(400, "x.events_* does not match any table.")).toBe(true);
    expect(isMissingTablesError(403, "Access Denied: permission bigquery.jobs.create")).toBe(false);
  });

  it("403 ambíguo só vira 'sem tabelas' depois de conferir o conjunto de dados", () => {
    const ambiguous =
      "Access Denied: Table investsmart-intelligence:analytics_352116736.events_*: User does not have permission to query table investsmart-intelligence:analytics_352116736.events_*, or perhaps it does not exist.";
    expect(isAmbiguousAccessError(403, ambiguous)).toBe(true);
    expect(isMissingTablesError(403, ambiguous)).toBe(false);
    expect(
      isAmbiguousAccessError(403, "User does not have bigquery.jobs.create permission in project"),
    ).toBe(false);
    // conjunto de dados inexistente, ou existente sem events_*: aviso de exportação pendente
    expect(classifyDatasetCheck(404, null)).toBe("no_tables");
    expect(classifyDatasetCheck(200, [])).toBe("no_tables");
    expect(classifyDatasetCheck(200, ["pseudonymous_users_20261215"])).toBe("no_tables");
    // tabelas existem, ou a conferência não foi possível: erro real
    expect(classifyDatasetCheck(200, ["events_20261215"])).toBe("error");
    expect(classifyDatasetCheck(200, ["events_intraday_20261215"])).toBe("error");
    expect(classifyDatasetCheck(403, null)).toBe("error");
    expect(classifyDatasetCheck(200, null)).toBe("error");
  });

  it("valor ausente não vira zero", () => {
    expect(() => reqNum(null, "usuarios")).toThrow();
    expect(optNum(null)).toBeNull();
    expect(optNum("12.5")).toBe(12.5);
    const rows = bqRows({
      schema: { fields: [{ name: "dominio" }, { name: "eng" }] },
      rows: [{ f: [{ v: "investsmart.com.br" }, { v: null }] }],
    });
    expect(rows).toEqual([{ dominio: "investsmart.com.br", eng: null }]);
  });

  it("gráfico cobre 30 dias até ontem, com 0 nos dias sem linha", () => {
    const days = fillDays([{ dia: "2026-12-14", usuarios: 7, sessoes: 9, leads: 1 }], "2026-12-15");
    expect(days).toHaveLength(30);
    expect(days[0]?.dia).toBe("2026-11-15");
    expect(days.at(-1)).toEqual({ dia: "2026-12-14", usuarios: 7, sessoes: 9, leads: 1 });
    expect(days[5]?.usuarios).toBe(0);
  });

  it("gráfico não mostra como 0 os dias anteriores à exportação", () => {
    const days = fillDays(
      [{ dia: "2026-12-15", usuarios: 50, sessoes: 60, leads: 2 }],
      "2026-12-17",
      "2026-12-15",
    );
    expect(days.map((d) => d.dia)).toEqual(["2026-12-15", "2026-12-16"]);
    expect(days[1]?.usuarios).toBe(0);
  });

  it("período real: parcial enquanto a exportação tem menos de 30 dias", () => {
    const p = ga4Period("20261215", "20261216");
    expect(p).toEqual({ inicio: "2026-12-15", fim: "2026-12-16", dias: 2, completo: false });
    expect(periodShort(p)).toBe("15/12 a 16/12");
    expect(periodPhrase(p)).toBe("De 15/12 a 16/12 (2 dias)");
    expect(windowCompleteOn(p)).toBe("2027-01-14");

    const one = ga4Period("20261215", "20261215");
    expect(periodShort(one)).toBe("15/12");
    expect(periodPhrase(one)).toBe("Em 15/12 (1 dia)");

    const full = ga4Period("20261201", "20261231");
    expect(full.completo).toBe(true);
    expect(periodShort(full)).toBe("30 dias");
    expect(periodPhrase(full)).toBe("Nos últimos 30 dias");
  });

  it("resposta em cache sem `period` não quebra a tela: período vem dos dias com dados", () => {
    const days = fillDays(
      [
        { dia: "2026-12-15", usuarios: 102, sessoes: 120, leads: 3 },
        { dia: "2026-12-16", usuarios: 60, sessoes: 80, leads: 3 },
      ],
      "2026-12-17",
    );
    const resolved = resolvePeriod({ days });
    expect(resolved.period).toEqual({
      inicio: "2026-12-15",
      fim: "2026-12-16",
      dias: 2,
      completo: false,
    });
    expect(resolved.days.map((d) => d.dia)).toEqual(["2026-12-15", "2026-12-16"]);
    const own = ga4Period("20261215", "20261216");
    expect(resolvePeriod({ period: own, days }).period).toBe(own);
  });

  it("resposta antiga sem listas novas vira listas vazias, sem quebrar a tela", () => {
    const old = {
      totals: { usuarios: 1, sessoes: 1, pageViews: 1, leads: 0 },
      days: [],
      domains: [],
      journey: [],
      origins: [],
      dwellDomains: [],
      dwellPages: [],
      readAt: "2026-12-17T10:00:00Z",
    } as unknown as Parameters<typeof normalizeGa4Data>[0];
    const fixed = normalizeGa4Data(old);
    expect(fixed.scrollPages).toEqual([]);
    expect(fixed.sections).toEqual([]);
    expect(GA4_SCHEMA_VERSION).toBeGreaterThanOrEqual(2);
  });

  it("período sem tabelas ou com sufixo inválido não inventa datas", () => {
    for (const p of [ga4Period(null, null), ga4Period("intraday_1", "20261216")]) {
      expect(p).toEqual({ inicio: null, fim: null, dias: 0, completo: false });
      expect(periodShort(p)).toBe("sem dados");
    }
  });

  it("origem dos leads: soma por canal do primeiro contato, do maior para o menor", () => {
    const rows = [
      { canalPrimeiroContato: "Meta Ads", canalSessaoDoLead: "Meta Ads", campanha: "a", leads: 4 },
      {
        canalPrimeiroContato: "Google Ads",
        canalSessaoDoLead: "Direto / sem origem",
        campanha: "b",
        leads: 9,
      },
      {
        canalPrimeiroContato: "Meta Ads",
        canalSessaoDoLead: "Busca orgânica",
        campanha: "c",
        leads: 3,
      },
    ];
    expect(originByChannel(rows)).toEqual([
      { canal: "Google Ads", leads: 9 },
      { canal: "Meta Ads", leads: 7 },
    ]);
    expect(originByChannel([])).toEqual([]);
    expect(campaignLabel("black%20friday+2026")).toBe("black friday 2026");
    expect(campaignLabel("100%")).toBe("100%");
  });

  it("consulta de origem não pede dado de plataforma de anúncio nem devolve identificador", () => {
    expect(Q_ORIGIN).toContain(String.raw`r'(^|\.)(google|bing|yahoo|duckduckgo)\.'`);
    expect(Q_ORIGIN).toContain("`investsmart-intelligence.analytics_352116736.events_*`");
    expect(Q_ORIGIN).not.toMatch(/spend|impression|clicks|cpc|cpl|cost/i);
    const finalSelect = Q_ORIGIN.slice(Q_ORIGIN.lastIndexOf("\nSELECT"));
    expect(finalSelect).not.toContain("user_pseudo_id");
    expect(Q_ORIGIN.trimStart().startsWith("WITH")).toBe(true);
  });

  it("tempo de permanência: formata segundos e ordena páginas", () => {
    expect(fmtDuration(42)).toBe("42 s");
    expect(fmtDuration(85)).toBe("1 min 25 s");
    expect(fmtDuration(120)).toBe("2 min");
    expect(fmtDuration(59.6)).toBe("1 min");
    expect(fmtDuration(0)).toBe("0 s");
    expect(fmtDuration(null)).toBe("Sem dados");
    const page = (pagina: string, sessoes: number, tempoMedianoSeg: number | null) => ({
      dominio: "investsmart.com.br",
      pagina,
      sessoes,
      tempoMedioSeg: null,
      tempoMedianoSeg,
      pctMenos10s: null,
      pctMais1min: null,
    });
    const rows = [page("/a", 10, 5), page("/b", 30, null), page("/c", 20, 90)];
    expect(sortDwellPages(rows, "visitas").map((r) => r.pagina)).toEqual(["/b", "/c", "/a"]);
    expect(sortDwellPages(rows, "mediano").map((r) => r.pagina)).toEqual(["/c", "/a", "/b"]);
  });

  it("consultas de permanência chegam intactas e só devolvem agregados", () => {
    expect(Q_DWELL_PAGES).toContain(
      String.raw`REGEXP_REPLACE(REGEXP_EXTRACT(url, r'^https?://[^/?#]+(/[^?#]*)?'), r'/+$', '')`,
    );
    expect(Q_DWELL_PAGES).toContain("HAVING sessoes >= 5");
    for (const query of [Q_DWELL_DOMAINS, Q_DWELL_PAGES]) {
      expect(query).toContain("`investsmart-intelligence.analytics_352116736.events_*`");
      expect(query.trimStart().startsWith("WITH")).toBe(true);
      expect(query.slice(query.lastIndexOf("\nSELECT"))).not.toContain("user_pseudo_id");
      expect(query).not.toMatch(/spend|impression|clicks|cpc|cpl|cost/i);
    }
  });

  it("rolagem: agrupa seções por página e acha a primeira vista por menos da metade", () => {
    const row = (
      pagina: string,
      secao: number,
      sessoesPagina: number,
      pctViram: number | null,
    ) => ({
      dominio: "investsmart.com.br",
      pagina,
      secao,
      totalSecoes: 4,
      nomeSecao: `s${secao}`,
      sessoesPagina,
      sessoesViram: 1,
      pctViram,
    });
    const groups = groupSections([
      row("/sobre", 2, 20, 40),
      row("/", 3, 80, 49.9),
      row("/", 1, 80, 100),
      row("/sobre", 1, 20, 90),
      row("/", 2, 80, 50),
      row("/", 4, 80, 30),
    ]);
    expect(groups.map((g) => [g.key, g.sessoesPagina])).toEqual([
      ["investsmart.com.br/", 80],
      ["investsmart.com.br/sobre", 20],
    ]);
    expect(groups[0]?.sections.map((s) => s.secao)).toEqual([1, 2, 3, 4]);
    // exatamente 50% ainda não é "abaixo de 50%"; a primeira abaixo é a seção 3
    expect(firstSectionBelowHalf(groups[0]?.sections ?? [])).toBe(3);
    expect(firstSectionBelowHalf(groups[1]?.sections ?? [])).toBe(2);
    // sem queda, ou sem dado, não há destaque
    expect(firstSectionBelowHalf([row("/", 1, 10, 80), row("/", 2, 10, null)])).toBeNull();
    expect(groupSections([])).toEqual([]);
    expect(reqBool("true", "medido_por_marcos")).toBe(true);
    expect(reqBool("false", "medido_por_marcos")).toBe(false);
    expect(() => reqBool(null, "medido_por_marcos")).toThrow();
  });

  it("consultas de rolagem e seções chegam intactas e só devolvem agregados", () => {
    const window30 =
      "_TABLE_SUFFIX BETWEEN FORMAT_DATE('%Y%m%d', DATE_SUB(CURRENT_DATE('America/Sao_Paulo'), INTERVAL 30 DAY)) AND FORMAT_DATE('%Y%m%d', CURRENT_DATE('America/Sao_Paulo'))";
    expect(Q_DWELL_PAGES).toContain(window30);
    expect(Q_SCROLL_PAGES).toContain("AND event_name IN ('page_view', 'scroll', 'scroll_depth')");
    expect(Q_SCROLL_PAGES).toContain("COUNTIF(marcos > 0) > 0 AS medido_por_marcos");
    expect(Q_SECTIONS).toContain("AND event_name IN ('page_view', 'section_view')");
    expect(Q_SECTIONS).toContain("APPROX_TOP_COUNT(nome, 1)[OFFSET(0)].value AS nome_secao");
    for (const query of [Q_SCROLL_PAGES, Q_SECTIONS]) {
      expect(query).toContain(
        String.raw`REGEXP_REPLACE(REGEXP_EXTRACT(url, r'^https?://[^/?#]+(/[^?#]*)?'), r'/+$', '')`,
      );
      expect(query).toContain(window30);
      expect(query).toContain("`investsmart-intelligence.analytics_352116736.events_*`");
      expect(query).not.toContain("${");
      expect(query.trimStart().startsWith("WITH")).toBe(true);
      expect(query.slice(query.lastIndexOf("\nSELECT"))).not.toContain("user_pseudo_id");
      expect(query).not.toMatch(/spend|impression|clicks|cpc|cpl|cost/i);
    }
  });

  it("usa o dia de São Paulo e cache de 15 minutos", () => {
    expect(saoPauloToday(new Date("2026-12-16T01:30:00Z"))).toBe("2026-12-15");
    expect(GA4_CACHE_MS).toBe(900_000);
  });
});
