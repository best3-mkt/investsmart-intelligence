import { describe, expect, it } from "vitest";
import { UFS } from "@/lib/intelligence";
import {
  aggregateRising,
  aggregateTop,
  fmtGrowth,
  isExploreStale,
  lastCollectedAt,
  parseExploreFeed,
  rankComparison,
} from "@/lib/explore-trends";

const fixture = () => ({
  schemaVersion: 1,
  status: "parcial",
  versaoDados: "abc123",
  geradoEm: "2026-11-27T19:37:16.726Z",
  origemExtracao: "google_trends_explore_categoria",
  categoria: { id: 7, nome: "Finanças" },
  periodo: "now 7-d",
  nacional: { top: [{ termo: "dolar", chave: "dolar", indice: 100 }], emAlta: [] },
  estados: UFS.map((uf) => ({
    uf,
    status: uf === "AC" ? "falha_consulta" : "com_dados",
    consultadoEm: "2026-11-27T19:30:00Z",
    top: [
      { termo: "dolar", chave: "dolar", indice: 100, nucleoInvestimentos: true },
      { termo: "inss", chave: "inss", indice: 13, nucleoInvestimentos: false },
      { termo: "", indice: 5 },
      { termo: "fora da escala", indice: 300 },
    ],
    emAlta: [
      { termo: "trabuco bradesco", crescimentoPct: null, aumentoRepentino: true },
      { termo: "restituição", crescimentoPct: 120, aumentoRepentino: false },
    ],
  })),
  comparacaoEstados: [
    {
      termo: "dolar",
      chave: "dolar",
      ufsComPresenca: 26,
      status: "ok",
      porUF: UFS.map((uf) => ({ uf, indice: uf === "SC" ? 100 : uf === "RR" ? null : 50 })),
    },
    { termo: "falhou", chave: "falhou", status: "falha_consulta", porUF: [] },
  ],
});
const status = { versaoDados: "abc123" };

describe("feed Explore por UF", () => {
  it("lê UFs, descarta itens inválidos e preserva ausência como null", () => {
    const feed = parseExploreFeed(fixture(), status);
    expect(feed.states).toHaveLength(27);
    expect(feed.responded).toBe(26);
    const sp = feed.states.find((s) => s.uf === "SP")!;
    expect(sp.top.map((t) => t.term)).toEqual(["dolar", "inss", "fora da escala"]);
    expect(sp.top[2]!.index).toBeNull();
    expect(sp.top[0]!.core).toBe(true);
    expect(feed.states.find((s) => s.uf === "AC")!.top).toEqual([]);
    expect(feed.comparisons).toHaveLength(1);
    expect(feed.comparisons[0]!.byUF.find((p) => p.uf === "RR")!.index).toBeNull();
  });

  it("ordena o ranking com sem dado no fim, nunca como zero", () => {
    const [comparison] = parseExploreFeed(fixture(), status).comparisons;
    const ranked = rankComparison(comparison!);
    expect(ranked[0]).toEqual({ uf: "SC", index: 100 });
    expect(ranked.at(-1)).toEqual({ uf: "RR", index: null });
  });

  it("formata crescimento e aumento repentino", () => {
    const sp = parseExploreFeed(fixture(), status).states.find((s) => s.uf === "SP")!;
    expect(fmtGrowth(sp.rising[0]!)).toBe("Aumento repentino");
    expect(fmtGrowth(sp.rising[1]!)).toBe("+120%");
  });

  it("recusa versões divergentes, origem errada ou cobertura incompleta", () => {
    expect(() => parseExploreFeed(fixture(), { versaoDados: "outra" })).toThrow(/mesma versão/);
    expect(() => parseExploreFeed({ ...fixture(), origemExtracao: "simulado" }, status)).toThrow(
      /Origem/,
    );
    const partial = fixture();
    partial.estados = partial.estados.slice(0, 20);
    expect(() => parseExploreFeed(partial, status)).toThrow(/27 UFs/);
  });

  it("sinaliza coleta atrasada após 18 horas", () => {
    const feed = parseExploreFeed(fixture(), status);
    const generated = Date.parse(feed.generatedAt);
    expect(isExploreStale(feed, generated + 10 * 3600000)).toBe(false);
    expect(isExploreStale(feed, generated + 19 * 3600000)).toBe(true);
  });

  it("no modo em lotes, usa a data real da coleta mais recente", () => {
    const batched = {
      ...fixture(),
      geradoEm: "2026-11-30T20:00:00Z",
      coleta: {
        modo: "lotes",
        coletaMaisAntiga: "2026-11-30T13:37:00Z",
        coletaMaisRecente: "2026-11-30T17:40:00Z",
      },
    };
    const feed = parseExploreFeed(batched, status);
    expect(feed.collectedFrom).toBe("2026-11-30T13:37:00Z");
    expect(lastCollectedAt(feed)).toBe("2026-11-30T17:40:00Z");
    // Feed sem lotes: a data de geração é a própria coleta.
    expect(lastCollectedAt(parseExploreFeed(fixture(), status))).toBe("2026-11-27T19:37:16.726Z");
  });
});

describe("visão de todos os estados", () => {
  const feed = parseExploreFeed(fixture(), status);

  it("agrega os mais buscados por presença entre UFs, ignorando UF com falha", () => {
    const top = aggregateTop(feed.states);
    expect(top[0]!.term).toBe("dolar");
    expect(top[0]!.ufs).toHaveLength(26);
    expect(top[0]!.ufs).not.toContain("AC");
    expect(top[0]!.avgIndex).toBe(100);
    expect(top.find((t) => t.term === "fora da escala")!.avgIndex).toBeNull();
    expect(aggregateTop(feed.states, true).map((t) => t.term)).toEqual(["dolar"]);
  });

  it("agrega os termos em alta contando aumentos repentinos", () => {
    const rising = aggregateRising(feed.states);
    expect(rising[0]!.term).toBe("trabuco bradesco");
    expect(rising[0]!.breakoutUFs).toBe(26);
    expect(rising.find((t) => t.term === "restituição")!.maxGrowthPct).toBe(120);
  });
});
