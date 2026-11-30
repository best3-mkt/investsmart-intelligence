import { useEffect, useMemo, useState } from "react";
import { BrazilMap, type MapCell } from "./BrazilMap";
import { UFS, UF_NAMES } from "@/lib/intelligence";
import {
  EXPLORE_POLL_MS,
  fetchExploreFeed,
  fmtGrowth,
  isExploreStale,
  periodLabel,
  rankComparison,
  type ExploreFeed,
} from "@/lib/explore-trends";
import { fmtDateTime } from "@/lib/trends-feed";

/** Índice a partir do qual a UF é destacada no mapa para o termo selecionado. */
const HIGH_INDEX = 75;

export function ExploreTrendsPage({
  focusUF,
  setFocusUF,
  refreshVersion = 0,
}: {
  focusUF: string;
  setFocusUF: (next: string) => void;
  refreshVersion?: number;
}) {
  const [feed, setFeed] = useState<ExploreFeed | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [onlyCore, setOnlyCore] = useState(false);
  const [termKey, setTermKey] = useState("");

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      if (!active) return;
      setLoading(true);
      try {
        const fresh = await fetchExploreFeed();
        if (active) {
          setFeed(fresh);
          setError(null);
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : String(cause));
      } finally {
        if (active) setLoading(false);
      }
    };
    void refresh();
    const interval = window.setInterval(() => void refresh(), EXPLORE_POLL_MS);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [refreshVersion]);

  const state = feed?.states.find((s) => s.uf === focusUF);
  const top = useMemo(
    () => (state?.top ?? []).filter((t) => !onlyCore || t.core),
    [state, onlyCore],
  );
  const rising = useMemo(
    () => (state?.rising ?? []).filter((t) => !onlyCore || t.core),
    [state, onlyCore],
  );
  const comparison =
    feed?.comparisons.find((c) => c.key === termKey) ?? feed?.comparisons[0] ?? null;
  const ranked = useMemo(() => (comparison ? rankComparison(comparison) : []), [comparison]);
  const comparableKeys = useMemo(
    () => new Set((feed?.comparisons ?? []).map((c) => c.key)),
    [feed],
  );
  const cells = useMemo<MapCell[]>(
    () =>
      ranked
        .filter((r) => r.index != null)
        .map((r) => ({
          uf: r.uf,
          count: r.index ?? 0,
          peak: r.index,
          hot: (r.index ?? 0) >= HIGH_INDEX,
          title: `${UF_NAMES[r.uf]} · "${comparison?.term}": índice ${r.index}/100`,
        })),
    [ranked, comparison],
  );
  const distinctTerms = useMemo(
    () => new Set((feed?.states ?? []).flatMap((s) => s.top.map((t) => t.key))).size,
    [feed],
  );

  if (!feed) {
    return (
      <section className={"system-state " + (error ? "error" : "loading")} role="status">
        <div className="system-state-icon" aria-hidden="true">
          {loading ? "↻" : "!"}
        </div>
        <div>
          <strong>{loading ? "Carregando termos por estado" : "Feed Explore indisponível"}</strong>
          <p>
            {error
              ? "Não foi possível ler os termos mais buscados por UF. Nenhum dado é estimado ou simulado em substituição."
              : "Lendo os termos mais buscados e em alta na categoria Finanças das 27 UFs."}
          </p>
        </div>
      </section>
    );
  }

  const stale = isExploreStale(feed);
  const breakouts = (state?.rising ?? []).filter((t) => t.breakout).length;
  const maxTop = Math.max(1, ...top.map((t) => t.index ?? 0));

  return (
    <>
      <div className={"notice " + (stale || error ? "stale" : "real")} role="status">
        <span>
          <strong>TERMOS MAIS BUSCADOS EM FINANÇAS, POR ESTADO</strong>
          {" · "}Google Trends Explore · categoria Finanças · {periodLabel(feed.period)}
          {" · "}Última coleta: {fmtDateTime(feed.generatedAt)}
          {error && <> · Última leitura falhou; exibindo a coleta anterior</>}
        </span>
        <span className="flag">{stale ? "COLETA ATRASADA" : `${feed.responded}/27 UFs`}</span>
      </div>
      <div className="notice">
        <span>
          <strong>Como ler:</strong> os termos vêm da própria categoria Finanças do Google em cada
          UF, sem lista prévia. <em>Mais buscados</em> usa índice 0–100 dentro da UF (100 = termo
          mais buscado). <em>Em alta</em> mostra o crescimento frente ao período anterior. Nenhum
          número é volume absoluto de buscas.
        </span>
      </div>

      <div className="filters">
        <div className="filter">
          <label htmlFor="explore-state">Estado</label>
          <select
            className="field"
            id="explore-state"
            value={focusUF}
            onChange={(e) => setFocusUF(e.target.value)}
          >
            {UFS.map((uf) => (
              <option key={uf} value={uf}>
                {uf} · {UF_NAMES[uf]}
              </option>
            ))}
          </select>
        </div>
        <div className="filter big">
          <label htmlFor="explore-term">Comparar termo entre estados</label>
          <select
            className="field"
            id="explore-term"
            value={comparison?.key ?? ""}
            onChange={(e) => setTermKey(e.target.value)}
            disabled={!feed.comparisons.length}
          >
            {feed.comparisons.map((c) => (
              <option key={c.key} value={c.key}>
                {c.term} · presente em {c.ufsPresent} UFs
              </option>
            ))}
          </select>
        </div>
        <label className="toggle">
          <input
            type="checkbox"
            checked={onlyCore}
            onChange={(e) => setOnlyCore(e.target.checked)}
          />
          Só mercado financeiro e investimentos
        </label>
      </div>

      <div className="kpis" aria-live="polite">
        {(
          [
            ["UFs consultadas", `${feed.responded}/27`, "Consulta Explore por código BR-UF"],
            ["Termos distintos", distinctTerms, "Entre os mais buscados das 27 UFs"],
            [`Aumentos repentinos · ${focusUF}`, breakouts, "Crescimento acima de 5.000%"],
            ["Termos comparados", feed.comparisons.length, "Com índice por estado"],
          ] as [string, string | number, string][]
        ).map(([label, value, caption]) => (
          <div className="kpi" key={label}>
            <div className="kpi-label">{label}</div>
            <div className="kpi-value">{value}</div>
            <div className="kpi-caption">{caption}</div>
          </div>
        ))}
      </div>

      <div className="radar-grid">
        <article className="card map-card">
          <div className="card-head">
            <div>
              <div className="card-title">Onde “{comparison?.term ?? "—"}” é mais buscado</div>
              <div className="card-sub">
                Índice por UF: 100 = estado com maior proporção de buscas do termo. Clique para ver
                os termos do estado.
              </div>
            </div>
            <span className="tag dark">{cells.length} UFs COM DADO</span>
          </div>
          <BrazilMap
            cells={cells}
            uf=""
            focusUF={focusUF}
            onSelect={setFocusUF}
            hint="Sem dado do Google não significa zero buscas: a fonte omite regiões com baixo volume."
            hotLabel={`Índice ≥ ${HIGH_INDEX}`}
            coldLabel={`Índice abaixo de ${HIGH_INDEX}`}
          />
        </article>

        <aside className="card detail" aria-live="polite">
          <div className="detail-eyebrow">CATEGORIA FINANÇAS · BR-{focusUF}</div>
          <h2>{UF_NAMES[focusUF] ?? focusUF}</h2>
          {state?.status === "falha_consulta" ? (
            <div className="empty">
              A consulta desta UF falhou na última coleta. Não há dados comprovados para exibir.
            </div>
          ) : (
            <>
              <div className="detail-section">Mais buscados</div>
              {top.length ? (
                <div className="explore-list">
                  {top.map((t) => (
                    <button
                      type="button"
                      key={t.key}
                      className={"explore-bar" + (comparableKeys.has(t.key) ? " comparable" : "")}
                      disabled={!comparableKeys.has(t.key)}
                      title={
                        comparableKeys.has(t.key)
                          ? "Ver este termo no mapa entre estados"
                          : "Termo sem comparação entre estados nesta coleta"
                      }
                      onClick={() => setTermKey(t.key)}
                    >
                      <span className="explore-bar-name">
                        <b>{t.position}</b> {t.term}
                      </span>
                      <span className="bar-track">
                        <span
                          className="bar-fill"
                          style={{ width: `${((t.index ?? 0) / maxTop) * 100}%` }}
                        />
                      </span>
                      <span className="bar-num">{t.index ?? "—"}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="empty">Nenhum termo neste recorte.</div>
              )}

              <div className="detail-section">Em alta</div>
              {rising.length ? (
                <div className="explore-list">
                  {rising.map((t) => (
                    <div className="explore-rising" key={t.key}>
                      <span>{t.term}</span>
                      <span className={"heat-pill " + (t.breakout ? "hot" : "warm")}>
                        {fmtGrowth(t)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="empty">Nenhum termo em alta neste recorte.</div>
              )}
            </>
          )}
          {loading && <div className="note">Verificando nova coleta…</div>}
        </aside>
      </div>

      {comparison && (
        <article className="card compare-summary">
          <div className="card-title">Ranking dos estados · “{comparison.term}”</div>
          <div className="card-sub">
            Interesse por sub-região no Google Trends ({periodLabel(feed.period)}). Clique em um
            estado para ver seus termos.
          </div>
          <div className="explore-ranking">
            {ranked.map((r, i) => (
              <button
                type="button"
                key={r.uf}
                className={"bar-row" + (r.uf === focusUF ? " selected-row" : "")}
                onClick={() => setFocusUF(r.uf)}
              >
                <span className="bar-name">
                  {r.index != null ? `${i + 1}. ` : ""}
                  {UF_NAMES[r.uf]}
                </span>
                <span className="bar-track">
                  <span className="bar-fill" style={{ width: `${r.index ?? 0}%` }} />
                </span>
                <span className="bar-num">{r.index != null ? `${r.index}/100` : "Sem dado"}</span>
              </button>
            ))}
          </div>
        </article>
      )}
    </>
  );
}
