import { describe, expect, it } from "vitest";
import {
  GA4_CACHE_MS,
  bqRows,
  fillDays,
  isMissingTablesError,
  optNum,
  reqNum,
  saoPauloToday,
} from "@/lib/ga4";
import { readGa4 } from "@/lib/ga4.server";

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

  it("usa o dia de São Paulo e cache de 15 minutos", () => {
    expect(saoPauloToday(new Date("2026-12-16T01:30:00Z"))).toBe("2026-12-15");
    expect(GA4_CACHE_MS).toBe(900_000);
  });
});
