import { describe, expect, it } from "vitest";
import {
  isAdsFeedStale,
  ofertaLabel,
  parseCompetitorAdsFeed,
} from "@/lib/competitor-ads-feed";

const status = { status: "ok", fonte: "meta_ad_library", versaoDados: "v1" };
const feed = {
  status: "ok",
  fonte: "meta_ad_library",
  versaoDados: "v1",
  dataColeta: "2026-12-07T17:25:00Z",
  coletaAnterior: null,
  concorrentes: [
    {
      id: "xp",
      nome: "XP",
      coletado: true,
      ativosEstimados: 576,
      variacaoAtivos: null,
      novos7d: 50,
      novos7dParcial: true,
      maisAntigoDias: null,
      temas: { educacao: 25 },
    },
  ],
  anuncios: [{ id: "1", concorrente: "xp", titulo: null, inicio: "2026-12-07" }],
};

describe("competitor ads feed parser", () => {
  it("rejects feed and status with different versaoDados", () => {
    expect(() => parseCompetitorAdsFeed(feed, { ...status, versaoDados: "v2" })).toThrow();
  });
  it("rejects a non meta_ad_library source and non-ok status", () => {
    expect(() => parseCompetitorAdsFeed({ ...feed, fonte: "x" }, status)).toThrow();
    expect(() => parseCompetitorAdsFeed(feed, { ...status, status: "error" })).toThrow();
  });
  it("keeps null as null, never zero", () => {
    const parsed = parseCompetitorAdsFeed(feed, status);
    const xp = parsed.concorrentes[0];
    expect(xp?.variacaoAtivos).toBeNull();
    expect(xp?.maisAntigoDias).toBeNull();
    expect(xp?.novos7dParcial).toBe(true);
    expect(parsed.coletaAnterior).toBeNull();
    expect(parsed.anuncios[0]?.titulo).toBeNull();
  });
  it("marks collection older than 9 days as stale", () => {
    const parsed = parseCompetitorAdsFeed(feed, status);
    expect(isAdsFeedStale(parsed, new Date("2026-12-15T00:00:00Z"))).toBe(false);
    expect(isAdsFeedStale(parsed, new Date("2026-12-18T00:00:00Z"))).toBe(true);
  });
});

describe("oferta labels", () => {
  it("labels the conteudo offer code and keeps institucional", () => {
    expect(ofertaLabel("conteudo")).toBe("Conteúdo/argumento");
    expect(ofertaLabel("institucional")).toBe("Institucional");
  });
});
