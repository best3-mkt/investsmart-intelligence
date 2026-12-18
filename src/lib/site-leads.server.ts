// Leitura dos envios do site (WordPress/CFDB7) — somente no servidor; a chave nunca vai ao navegador.
import {
  type SiteData,
  type SiteResult,
  SITE_CACHE_MS,
  anexarContatos,
  normalizeSite,
} from "./site-leads";

export const SITE_ENDPOINT = "https://investsmart.com.br/wp-json/investsmart/v1/leads";
export const SITE_CONTATOS = "https://investsmart.com.br/wp-json/investsmart/v1/contatos";

let cached: { at: number; data: SiteData } | null = null;

export async function readSiteLeads(
  token: string | undefined,
  fetchImpl: typeof fetch = fetch,
): Promise<SiteResult> {
  if (!token?.trim()) return { status: "not_configured" };
  if (cached && Date.now() - cached.at < SITE_CACHE_MS) return { status: "ok", data: cached.data };
  try {
    const res = await fetchImpl(SITE_ENDPOINT, {
      headers: { "X-InvestSmart-Token": token.trim(), accept: "application/json" },
      signal: AbortSignal.timeout(60_000),
    });
    if (res.status === 401 || res.status === 403) {
      return {
        status: "error",
        message:
          "O site recusou a chave (WP_LEADS_TOKEN). Confira se é a mesma de Ferramentas › Painel InvestSmart.",
      };
    }
    if (!res.ok) return { status: "error", message: `O site respondeu HTTP ${res.status}.` };
    let data = normalizeSite(await res.json());
    // Contatos: se falhar, o painel segue com os dados de perfil.
    try {
      const rc = await fetchImpl(SITE_CONTATOS, {
        headers: { "X-InvestSmart-Token": token.trim(), accept: "application/json" },
        signal: AbortSignal.timeout(60_000),
      });
      if (rc.ok) data = anexarContatos(data, await rc.json());
    } catch (error) {
      console.error("Leitura dos contatos falhou:", error);
    }
    cached = { at: Date.now(), data };
    return { status: "ok", data };
  } catch (error) {
    console.error("Leitura dos envios do site falhou:", error);
    // Uma releitura com falha ainda entrega a última leitura válida.
    if (cached) return { status: "ok", data: cached.data };
    return {
      status: "error",
      message: error instanceof Error ? error.message : "Falha ao ler os envios do site.",
    };
  }
}
