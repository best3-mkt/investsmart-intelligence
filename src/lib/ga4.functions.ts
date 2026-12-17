import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import type { Ga4Result } from "./ga4";
import { readGa4 } from "./ga4.server";

/**
 * Site & LPs (GA4) — leitura agregada do BigQuery, somente no servidor.
 * A credencial (GCP_SERVICE_ACCOUNT_JSON) nunca chega ao navegador; a resposta
 * traz apenas totais, sem identificadores individuais.
 */
// A versão do formato vai na URL do GET: quando o formato muda, a URL muda e nenhuma
// resposta antiga em cache (navegador ou CDN, até 15 min) é entregue à tela nova.
export const getGa4Overview = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => ({
    v: Number((data as { v?: unknown } | null | undefined)?.v) || 0,
  }))
  .handler(async (): Promise<Ga4Result> => {
    const result = await readGa4(process.env["GCP_SERVICE_ACCOUNT_JSON"]);
    // Só leituras bem-sucedidas são reaproveitadas por 15 minutos; avisos e falhas não.
    setResponseHeader("Cache-Control", result.status === "ok" ? "public, max-age=900" : "no-store");
    return result;
  });
