import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import type { SiteResult } from "./site-leads";
import { readSiteLeads } from "./site-leads.server";

/**
 * Envios de formulário do site (WordPress) para a aba Leads & conversões.
 * A chave WP_LEADS_TOKEN fica só no servidor. A resposta inclui nome, e-mail e telefone dos leads válidos.
 * A versão do formato vai na URL para que nenhum cache entregue um formato antigo.
 */
export const getSiteLeads = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => ({
    v: Number((data as { v?: unknown } | null | undefined)?.v) || 0,
  }))
  .handler(async (): Promise<SiteResult> => {
    const result = await readSiteLeads(process.env["WP_LEADS_TOKEN"]);
    // Tem nome, e-mail e telefone: nunca em cache compartilhado.
    setResponseHeader("Cache-Control", "private, no-store");
    return result;
  });
