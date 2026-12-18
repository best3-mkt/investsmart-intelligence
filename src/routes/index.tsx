import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  BarChart3,
  Compass,
  ListFilter,
  MapPinned,
  TrendingUp,
  Megaphone,
  Target,
} from "lucide-react";
import { Ga4Page, type Ga4State } from "@/components/Ga4Page";
import { SiteLeadsPage, type SiteState } from "@/components/SiteLeadsPage";
import { getSiteLeads } from "@/lib/site-leads.functions";
import { SITE_SCHEMA_VERSION } from "@/lib/site-leads";
import { getGa4Overview } from "@/lib/ga4.functions";
import { GA4_SCHEMA_VERSION } from "@/lib/ga4";
import { CompetitorAdsPage, type AdsFeedState } from "@/components/CompetitorAdsPage";
import { fetchCompetitorAdsFeed, isAdsFeedStale } from "@/lib/competitor-ads-feed";
import { ExploreTrendsPage } from "@/components/ExploreTrendsPage";
import { AppSplash } from "@/components/AppSplash";
import { StateRadar } from "@/components/StateRadar";
import logo from "@/assets/investsmart-logo.png.asset.json";
import { Button } from "@/components/ui/button";
import type { FeedState } from "@/components/RealTrends";
import { FinancialTermsPage } from "@/components/FinancialTermsPage";
import { CompareStatesPage } from "@/components/CompareStatesPage";
import "@/styles/finance-pages.css";
import { POLL_MS, fetchFeed, isStale } from "@/lib/trends-feed";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "InvestSmart — Inteligência Regional Google Trends" },
      {
        name: "description",
        content:
          "Assuntos financeiros reais encontrados em consultas específicas por UF no Google Trends, com exploração e comparação entre estados.",
      },
      { property: "og:title", content: "InvestSmart — Inteligência Regional Google Trends" },
      {
        property: "og:description",
        content:
          "Explore termos financeiros presentes nos destaques regionais do Google Trends e compare estados sem dados simulados.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: App,
});

type View = "explore" | "radar" | "ranking" | "compare" | "ads" | "ga4" | "leads";
const NAV: [View, string][] = [
  ["explore", "Mais buscados por UF"],
  ["radar", "Tendências por UF"],
  ["ranking", "Termos financeiros"],
  ["compare", "Comparar Estados"],
  ["ads", "Anúncios de concorrentes"],
  ["ga4", "Site & LPs (GA4)"],
  ["leads", "Leads & conversões"],
];

const MOBILE_NAV = [
  { value: "explore" as View, label: "Buscas", Icon: TrendingUp },
  { value: "radar" as View, label: "Radar", Icon: Compass },
  { value: "ranking" as View, label: "Termos", Icon: ListFilter },
  { value: "compare" as View, label: "Estados", Icon: MapPinned },
  { value: "ads" as View, label: "Anúncios", Icon: Megaphone },
  { value: "ga4" as View, label: "GA4", Icon: BarChart3 },
  { value: "leads" as View, label: "Leads", Icon: Target },
];

function App() {
  const [view, setView] = useState<View>("explore");
  const [exploreRefreshVersion, setExploreRefreshVersion] = useState(0);
  const [uf, setUf] = useState("");
  const [focusUF, setFocusUF] = useState("SP");
  const [toast, setToast] = useState<string | null>(null);
  const [stateRefreshVersion, setStateRefreshVersion] = useState(0);
  const [crossViewTerm, setCrossViewTerm] = useState("");
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const inFlight = useRef(false);
  const [feedSt, setFeedSt] = useState<FeedState>({
    feed: null,
    error: null,
    readAt: null,
    loading: true,
  });
  const showToast = useCallback((text: string) => {
    setToast(text);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3800);
  }, []);
  // O feed nacional continua lido só para o indicador de saúde do cabeçalho.
  const loadFeed = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setFeedSt((previous) => ({ ...previous, loading: true }));
    try {
      const feed = await fetchFeed();
      const readAt = new Intl.DateTimeFormat("pt-BR", {
        dateStyle: "short",
        timeStyle: "short",
      }).format(new Date());
      setFeedSt({ feed, error: null, readAt, loading: false });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      // A failed reread can retain only the last successfully fetched real feed.
      setFeedSt((previous) => ({ ...previous, error: message, loading: false }));
    } finally {
      inFlight.current = false;
    }
  }, []);
  const [adsSt, setAdsSt] = useState<AdsFeedState>({ feed: null, error: null, loading: true });
  const adsInFlight = useRef(false);
  const loadAds = useCallback(
    async (manual = false) => {
      if (adsInFlight.current) return;
      adsInFlight.current = true;
      setAdsSt((p) => ({ ...p, loading: true }));
      try {
        const feed = await fetchCompetitorAdsFeed();
        setAdsSt({ feed, error: null, loading: false });
        if (manual)
          showToast(
            `Feed de anúncios relido: ${feed.anuncios.length} anúncios${isAdsFeedStale(feed) ? " · dados desatualizados" : ""}. Nenhuma nova coleta foi feita.`,
          );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        setAdsSt((p) => ({ ...p, error: message, loading: false }));
        if (manual) showToast("Falha ao reler o feed de anúncios: " + message);
      } finally {
        adsInFlight.current = false;
      }
    },
    [showToast],
  );
  const [ga4St, setGa4St] = useState<Ga4State>({ result: null, error: null, loading: false });
  const ga4InFlight = useRef(false);
  const ga4Requested = useRef(false);
  const fetchGa4 = useServerFn(getGa4Overview);
  const loadGa4 = useCallback(
    async (manual = false) => {
      if (ga4InFlight.current) return;
      ga4InFlight.current = true;
      setGa4St((p) => ({ ...p, loading: true }));
      try {
        const result = await fetchGa4({ data: { v: GA4_SCHEMA_VERSION } });
        setGa4St((p) =>
          // Uma releitura com falha mantém somente a última leitura real já exibida.
          result.status === "error" && p.result?.status === "ok"
            ? { ...p, error: result.message, loading: false }
            : { result, error: null, loading: false },
        );
        if (manual)
          showToast(
            result.status === "ok"
              ? "GA4 relido. O servidor reaproveita a mesma consulta por 15 minutos."
              : "Leitura do GA4 conferida: ainda sem números para exibir.",
          );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        setGa4St((p) => ({ ...p, error: message, loading: false }));
        if (manual) showToast("Falha ao ler o GA4.");
      } finally {
        ga4InFlight.current = false;
      }
    },
    [fetchGa4, showToast],
  );
  useEffect(() => {
    // Consulta o BigQuery só quando a aba é aberta pela primeira vez.
    if ((view !== "ga4" && view !== "leads") || ga4Requested.current) return;
    ga4Requested.current = true;
    void loadGa4();
  }, [view, loadGa4]);
  const [siteSt, setSiteSt] = useState<SiteState>({ result: null, error: null, loading: false });
  const siteInFlight = useRef(false);
  const siteRequested = useRef(false);
  const fetchSite = useServerFn(getSiteLeads);
  const loadSite = useCallback(
    async (manual = false) => {
      if (siteInFlight.current) return;
      siteInFlight.current = true;
      setSiteSt((p) => ({ ...p, loading: true }));
      try {
        const result = await fetchSite({ data: { v: SITE_SCHEMA_VERSION } });
        setSiteSt((p) =>
          result.status === "error" && p.result?.status === "ok"
            ? { ...p, error: result.message, loading: false }
            : { result, error: null, loading: false },
        );
        if (manual)
          showToast(
            result.status === "ok"
              ? "Formulários do site relidos. O servidor reaproveita a leitura por até 15 minutos."
              : "Leitura dos formulários conferida: ainda sem números para exibir.",
          );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        setSiteSt((p) => ({ ...p, error: message, loading: false }));
        if (manual) showToast("Falha ao ler os formulários do site.");
      } finally {
        siteInFlight.current = false;
      }
    },
    [fetchSite, showToast],
  );
  useEffect(() => {
    if (view !== "leads" || siteRequested.current) return;
    siteRequested.current = true;
    void loadSite();
  }, [view, loadSite]);
  useEffect(() => {
    void loadAds();
    const interval = setInterval(() => void loadAds(), POLL_MS);
    return () => clearInterval(interval);
  }, [loadAds]);
  useEffect(() => {
    void loadFeed();
    const interval = setInterval(() => void loadFeed(), POLL_MS);
    return () => {
      clearInterval(interval);
      clearTimeout(toastTimer.current);
    };
  }, [loadFeed]);
  const openCompareTerm = (term: string) => {
    setCrossViewTerm(term);
    setView("compare");
  };
  const openTermDetails = (term: string) => {
    setCrossViewTerm(term);
    setView("ranking");
  };
  const titles: Record<View, [string, string, string, string]> = {
    explore: [
      "InvestSmart · Google Trends Explore",
      "MAIS BUSCADOS",
      "POR ESTADO",
      "Termos mais buscados e em alta na categoria Finanças de cada UF, com comparação entre estados.",
    ],
    radar: [
      "InvestSmart · Inteligência geográfica",
      "TENDÊNCIAS",
      "POR ESTADO",
      "Assuntos financeiros descobertos diretamente no Google Trends de cada UF.",
    ],
    ranking: [
      "Pesquisa financeira · Estados brasileiros",
      "TERMOS",
      "FINANCEIROS",
      "Explore expressões reais encontradas nas tendências de cada UF, com fonte e data.",
    ],
    compare: [
      "Análise comparativa · Consultas estaduais",
      "COMPARAR",
      "ESTADOS",
      "Descubra quais assuntos aparecem em duas ou três UFs, sem estimar demanda.",
    ],
    ads: [
      "Biblioteca de Anúncios da Meta · Brasil",
      "ANÚNCIOS DE",
      "CONCORRENTES",
      "Anúncios ativos de XP, BTG, escritórios XP (Avel, Blue3, SVN), EQI, Porto e Ademicon, coletados semanalmente.",
    ],
    ga4: [
      "Google Analytics 4 · BigQuery",
      "SITE &",
      "LPs (GA4)",
      "Números agregados do site investsmart.com.br e das landing pages: últimos 30 dias, ou o período já exportado do GA4, se for menor.",
    ],
    leads: [
      "Google Analytics 4 · BigQuery",
      "LEADS &",
      "CONVERSÕES",
      "Todos os envios de formulário do site desde o primeiro: volume, qualidade, filiais, expansão, contato, perfil e origem de cada lead.",
    ],
  };
  const title = titles[view];
  const health = !feedSt.feed
    ? feedSt.loading
      ? "loading"
      : "error"
    : isStale(feedSt.feed)
      ? "stale"
      : "ok";
  const adsHealth = !adsSt.feed
    ? adsSt.loading
      ? "loading"
      : "error"
    : isAdsFeedStale(adsSt.feed)
      ? "stale"
      : "ok";
  const adsLabel = adsSt.feed
    ? `META AD LIBRARY · COLETA ${new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "UTC" }).format(new Date(adsSt.feed.dataColeta))}`
    : adsSt.loading
      ? "META AD LIBRARY · VERIFICANDO"
      : "META AD LIBRARY · INDISPONÍVEL";
  const ga4Health = !ga4St.result
    ? ga4St.error
      ? "error"
      : "loading"
    : ga4St.result.status === "ok"
      ? "ok"
      : ga4St.result.status === "no_tables"
        ? "stale"
        : "error";
  const siteHealth = !siteSt.result
    ? siteSt.error
      ? "error"
      : "loading"
    : siteSt.result.status === "ok"
      ? "ok"
      : "error";
  const siteLabel =
    siteHealth === "ok"
      ? "FORMULÁRIOS DO SITE · LIDO"
      : siteHealth === "loading"
        ? "FORMULÁRIOS DO SITE · VERIFICANDO"
        : "FORMULÁRIOS DO SITE · INDISPONÍVEL";
  const ga4Label =
    ga4Health === "ok"
      ? "GA4 · BIGQUERY · LIDO"
      : ga4Health === "stale"
        ? "GA4 · AGUARDANDO TABELAS"
        : ga4Health === "loading"
          ? "GA4 · VERIFICANDO"
          : "GA4 · INDISPONÍVEL";

  return (
    <>
      <AppSplash />
      <a className="skip-link" href="#conteudo-principal">
        Pular para o conteúdo
      </a>
      <header className="top">
        <div className="brand">
          <img alt="InvestSmart" src={logo.url} />
          <span className="brand-sep" />
          <strong>Central de Inteligência de Buscas</strong>
        </div>
        <div className="top-meta">
          <span
            className={
              "env " +
              (view === "leads"
                ? siteHealth
                : view === "ga4"
                  ? ga4Health
                  : view === "ads"
                    ? adsHealth
                    : health)
            }
          >
            <i className="dot" aria-hidden="true" />
            {view === "leads"
              ? siteLabel
              : view === "ga4"
                ? ga4Label
                : view === "ads"
                  ? adsLabel
                  : "GOOGLE TRENDS · CONSULTA POR UF"}
          </span>
          <div className="user-badge" aria-hidden="true">
            IS
          </div>
        </div>
      </header>
      <div className="shell">
        <aside className="sidebar">
          <div className="side-label">INTELIGÊNCIA DE BUSCAS</div>
          <nav className="side-nav" aria-label="Módulos">
            {NAV.map(([value, label], index) => (
              <Button
                variant="ghost"
                key={value}
                type="button"
                aria-label={label}
                aria-pressed={view === value}
                className={"nav-btn" + (view === value ? " active" : "")}
                onClick={() => setView(value)}
              >
                <span className="nav-icon" aria-hidden="true">
                  0{index + 1}
                </span>
                <span className="nav-label">{label}</span>
                {(() => {
                  const curto = MOBILE_NAV.find((m) => m.value === value);
                  if (!curto) return null;
                  const { Icon } = curto;
                  return (
                    <span className="nav-short" aria-hidden="true">
                      <Icon size={18} />
                      {curto.label}
                    </span>
                  );
                })()}
              </Button>
            ))}
          </nav>
          <div className="side-foot">
            <strong>Inteligência regional</strong>
            <br />
            Tendências financeiras consultadas por UF no Google Trends.
          </div>
        </aside>
        <main className="main" id="conteudo-principal" tabIndex={-1}>
          <section>
            <div className="pagehead">
              <div>
                <div className="eyebrow">{title[0]}</div>
                <h1>
                  {title[1]} <strong>{title[2]}</strong>
                </h1>
                <p className="subtitle">{title[3]}</p>
              </div>
              <div className="head-tools">
                {view === "ads" && <VerifyBtn st={adsSt} onClick={() => void loadAds(true)} />}
                {view === "ga4" && <VerifyBtn st={ga4St} onClick={() => void loadGa4(true)} />}
                {view === "leads" && (
                  <VerifyBtn
                    st={siteSt}
                    onClick={() => {
                      void loadSite(true);
                      void loadGa4();
                    }}
                  />
                )}
                {(view === "explore" || view === "radar") && (
                  <VerifyBtn
                    st={{ loading: false, error: null }}
                    onClick={() => {
                      if (view === "explore") {
                        setExploreRefreshVersion((value) => value + 1);
                        showToast("Relendo o feed Explore publicado.");
                      } else {
                        setStateRefreshVersion((value) => value + 1);
                        showToast("Reconsultando o feed estadual publicado.");
                      }
                    }}
                  />
                )}
              </div>
            </div>
            {view === "explore" && (
              <ExploreTrendsPage
                focusUF={focusUF}
                setFocusUF={setFocusUF}
                refreshVersion={exploreRefreshVersion}
              />
            )}
            {view === "radar" && (
              <StateRadar
                uf={uf}
                setUf={setUf}
                focusUF={focusUF}
                setFocusUF={setFocusUF}
                refreshVersion={stateRefreshVersion}
              />
            )}
            {view === "ranking" && (
              <FinancialTermsPage focusTerm={crossViewTerm} onCompare={openCompareTerm} />
            )}
            {view === "compare" && (
              <CompareStatesPage focusTerm={crossViewTerm} onExploreTerm={openTermDetails} />
            )}
            {view === "ads" && <CompetitorAdsPage st={adsSt} onRetry={() => void loadAds(true)} />}
            {view === "ga4" && <Ga4Page st={ga4St} onRetry={() => void loadGa4(true)} />}
            {view === "leads" && (
              <SiteLeadsPage
                st={siteSt}
                ga4Leads={ga4St.result?.status === "ok" ? (ga4St.result.data.leads ?? []) : []}
                onRetry={() => void loadSite(true)}
              />
            )}
          </section>
          <footer className="footer">
            <span>INVESTSMART · INTELIGÊNCIA DE BUSCAS</span>
            <span>Google Trends · termos reais por UF · sem estimativas de volume de mercado</span>
          </footer>
        </main>
      </div>
      <nav className="mobile-tabbar" aria-label="Navegação principal do aplicativo">
        {MOBILE_NAV.map(({ value, label, Icon }) => (
          <button
            key={value}
            className={"mobile-tab" + (view === value ? " selected" : "")}
            type="button"
            aria-current={view === value ? "page" : undefined}
            onClick={() => setView(value)}
          >
            <Icon size={21} strokeWidth={view === value ? 2.3 : 1.8} aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
      </nav>
      <div className={"toast" + (toast ? " show" : "")} role="status">
        {toast}
      </div>
    </>
  );
}

function VerifyBtn({
  st,
  onClick,
}: {
  st: { loading: boolean; error: string | null };
  onClick: () => void;
}) {
  return (
    <Button
      variant="ghost"
      type="button"
      className={"btn" + (st.loading ? " loading" : "")}
      disabled={st.loading}
      aria-busy={st.loading}
      onClick={onClick}
    >
      <span className="spinner" aria-hidden="true">
        ↻
      </span>
      {st.error ? "Tentar novamente" : st.loading ? "Verificando..." : "Verificar atualizações"}
    </Button>
  );
}
