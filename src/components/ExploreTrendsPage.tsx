import { useEffect, useMemo, useState, type ReactNode } from "react";
import { BrazilMap, type MapCell } from "./BrazilMap";
import { UFS, UF_NAMES } from "@/lib/intelligence";
import {
  EXPLORE_POLL_MS,
  aggregateRising,
  aggregateTop,
  fetchExploreFeed,
  fmtGrowth,
  isExploreStale,
  lastCollectedAt,
  periodLabel,
  rankComparison,
  type ExploreFeed,
} from "@/lib/explore-trends";
import { fmtDateTime } from "@/lib/trends-feed";

/** Índice a partir do qual a UF é destacada no mapa para o termo selecionado. */
const HIGH_INDEX = 75;
/** Valor do seletor para a visão de todos os estados. */
const ALL = "";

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
  // "" = todos os estados. Clicar de novo no estado selecionado volta para essa visão.
  // A página abre na visão de todos os estados.
  const [selectedUF, setSelectedUF] = useState(ALL);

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

  const toggleUF = (uf: string) => {
    if (uf === selectedUF) {
      setSelectedUF(ALL);
      return;
    }
    setSelectedUF(uf);
    setFocusUF(uf);
  };
  const chooseUF = (uf: string) => {
    setSelectedUF(uf);
    if (uf) setFocusUF(uf);
  };

  const allStates = selectedUF === ALL;
  const state = feed?.states.find((s) => s.uf === selectedUF);
  const top = useMemo(
    () => (state?.top ?? []).filter((t) => !onlyCore || t.core),
    [state, onlyCore],
  );
  const rising = useMemo(
    () => (state?.rising ?? []).filter((t) => !onlyCore || t.core),
    [state, onlyCore],
  );
  const aggTop = useMemo(() => (feed ? aggregateTop(feed.states, onlyCore) : []), [feed, onlyCore]);
  const aggRising = useMemo(
    () => (feed ? aggregateRising(feed.states, onlyCore) : []),
    [feed, onlyCore],
  );
  const comparison =
    feed?.comparisons.find((c) => c.key === termKey) ?? feed?.comparisons[0] ?? null;
  const ranked = useMemo(() => (comparison ? rankComparison(comparison) : []), [comparison]);
  const comparableKeys = useMemo(
    () => new Set((feed?.comparisons ?? []).map((c) => c.key)),
    [feed],
  );
  const hasComparison = Boolean(comparison);
  const cells = useMemo<MapCell[]>(() => {
    if (comparison) {
      return ranked
        .filter((r) => r.index != null)
        .map((r) => ({
          uf: r.uf,
          count: r.index ?? 0,
          peak: r.index,
          hot: (r.index ?? 0) >= HIGH_INDEX,
          title: `${UF_NAMES[r.uf]} · "${comparison.term}": índice ${r.index}/100`,
        }));
    }
    // Sem comparação publicada: o mapa mostra a cobertura da coleta por UF.
    return (feed?.states ?? [])
      .filter((s) => s.status !== "falha_consulta" && s.top.length > 0)
      .map((s) => ({
        uf: s.uf,
        count: s.top.length,
        peak: s.rising.filter((t) => t.breakout).length,
        hot: true,
        title: `${UF_NAMES[s.uf]} · mais buscado: ${s.top[0]?.term ?? "—"}`,
      }));
  }, [ranked, comparison, feed]);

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
  const usableStates = feed.states.filter((s) => s.status !== "falha_consulta");
  const breakouts = allStates
    ? usableStates.reduce((sum, s) => sum + s.rising.filter((t) => t.breakout).length, 0)
    : (state?.rising ?? []).filter((t) => t.breakout).length;
  const maxTop = Math.max(1, ...top.map((t) => t.index ?? 0));
  const collectedRange =
    feed.collectedFrom && feed.collectedTo && feed.collectedFrom !== feed.collectedTo
      ? ` · UFs coletadas entre ${fmtDateTime(feed.collectedFrom)} e ${fmtDateTime(feed.collectedTo)}`
      : "";

  const termButton = (key: string, label: ReactNode, extra: string, width: number, num: string) => (
    <button
      type="button"
      key={key}
      className={"explore-bar" + (comparableKeys.has(key) ? " comparable" : "")}
      disabled={!comparableKeys.has(key)}
      title={
        comparableKeys.has(key)
          ? "Ver este termo no mapa entre estados"
          : "Termo sem comparação entre estados nesta coleta"
      }
      onClick={() => setTermKey(key)}
    >
      <span className="explore-bar-name">{label}</span>
      <span className="bar-track" title={extra}>
        <span className="bar-fill" style={{ width: `${width}%` }} />
      </span>
      <span className="bar-num">{num}</span>
    </button>
  );

  return (
    <>
      <div className={"notice " + (stale || error ? "stale" : "real")} role="status">
        <span>
          <strong>TERMOS MAIS BUSCADOS EM FINANÇAS, POR ESTADO</strong>
          {" · "}Google Trends Explore · categoria Finanças · {periodLabel(feed.period)}
          {" · "}Última coleta: {fmtDateTime(lastCollectedAt(feed))}
          {collectedRange}
          {error && <> · Última leitura falhou; exibindo a coleta anterior</>}
        </span>
        <span className="flag">{stale ? "COLETA ATRASADA" : `${feed.responded}/27 UFs`}</span>
      </div>
      <div className="notice">
        <span>
          <strong>Como ler:</strong> os termos vêm da própria categoria Finanças do Google em cada
          UF, sem lista prévia. <em>Mais buscados</em> usa índice 0–100 dentro da UF (100 = termo
          mais buscado). <em>Em alta</em> mostra o crescimento frente ao período anterior. Nenhum
          número é volume absoluto de buscas. Clique de novo no estado selecionado para ver todos os
          estados.
        </span>
      </div>

      <div className="filters">
        <div className="filter">
          <label htmlFor="explore-state">Estado</label>
          <select
            className="field"
            id="explore-state"
            value={selectedUF}
            onChange={(e) => chooseUF(e.target.value)}
          >
            <option value={ALL}>Todos os estados</option>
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
            {!feed.comparisons.length && (
              <option value="">Comparação entre estados aguardando a próxima coleta</option>
            )}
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
            [
              "Termos distintos",
              aggregateTop(feed.states).length,
              "Entre os mais buscados das UFs",
            ],
            [
              `Aumentos repentinos · ${allStates ? "Todas as UFs" : selectedUF}`,
              breakouts,
              allStates ? "Soma das ocorrências por UF" : "Crescimento acima de 5.000%",
            ],
            [
              "Termos comparados",
              feed.comparisons.length,
              feed.comparisons.length ? "Com índice por estado" : "Aguardando a próxima coleta",
            ],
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
              <div className="card-title">
                {hasComparison
                  ? `Onde “${comparison?.term}” é mais buscado`
                  : "Estados com termos financeiros coletados"}
              </div>
              <div className="card-sub">
                {hasComparison
                  ? "Índice por UF: 100 = estado com maior proporção de buscas do termo."
                  : "A comparação de um termo entre estados volta na próxima coleta; o Google limitou temporariamente essas consultas."}{" "}
                Clique em um estado para ver seus termos; clique de novo para ver todos.
              </div>
            </div>
            <span className="tag dark">{cells.length} UFs COM DADO</span>
          </div>
          <BrazilMap
            cells={cells}
            uf=""
            focusUF={selectedUF}
            onSelect={toggleUF}
            hint={
              hasComparison
                ? "Sem dado do Google não significa zero buscas: a fonte omite regiões com baixo volume."
                : "Roxo = estado com termos coletados. Passe o mouse para ver o termo mais buscado."
            }
            hotLabel={hasComparison ? `Índice ≥ ${HIGH_INDEX}` : "UF com termos coletados"}
            coldLabel={hasComparison ? `Índice abaixo de ${HIGH_INDEX}` : "Sem coleta válida"}
          />
        </article>

        <aside className="card detail" aria-live="polite">
          {allStates ? (
            <>
              <div className="detail-eyebrow">CATEGORIA FINANÇAS · {usableStates.length} UFs</div>
              <h2>Todos os estados</h2>
              <div className="detail-section">Mais buscados em mais estados</div>
              {aggTop.length ? (
                <div className="explore-list">
                  {aggTop.map((t, i) =>
                    termButton(
                      t.key,
                      <>
                        <b>{i + 1}</b> {t.term}
                      </>,
                      `Índice médio ${t.avgIndex ?? "—"} nas UFs em que aparece`,
                      (t.ufs.length / Math.max(1, usableStates.length)) * 100,
                      `${t.ufs.length} UFs`,
                    ),
                  )}
                </div>
              ) : (
                <div className="empty">Nenhum termo neste recorte.</div>
              )}
              <div className="detail-section">Em alta em mais estados</div>
              {aggRising.length ? (
                <div className="explore-list">
                  {aggRising.map((t) => (
                    <div className="explore-rising" key={t.key} title={t.ufs.join(", ")}>
                      <span>{t.term}</span>
                      <span className={"heat-pill " + (t.breakoutUFs ? "hot" : "warm")}>
                        {t.ufs.length} UF{t.ufs.length > 1 ? "s" : ""}
                        {t.breakoutUFs ? ` · ${t.breakoutUFs} repentino` : ""}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="empty">Nenhum termo em alta neste recorte.</div>
              )}
            </>
          ) : (
            <>
              <div className="detail-eyebrow">CATEGORIA FINANÇAS · BR-{selectedUF}</div>
              <h2>{UF_NAMES[selectedUF] ?? selectedUF}</h2>
              {state?.status === "falha_consulta" ? (
                <div className="empty">
                  A consulta desta UF falhou na última coleta. Não há dados comprovados para exibir.
                </div>
              ) : (
                <>
                  <div className="detail-section">Mais buscados</div>
                  {top.length ? (
                    <div className="explore-list">
                      {top.map((t) =>
                        termButton(
                          t.key,
                          <>
                            <b>{t.position}</b> {t.term}
                          </>,
                          `Índice ${t.index ?? "—"}`,
                          ((t.index ?? 0) / maxTop) * 100,
                          String(t.index ?? "—"),
                        ),
                      )}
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
              <button type="button" className="btn explore-all-btn" onClick={() => chooseUF(ALL)}>
                Ver todos os estados
              </button>
            </>
          )}
          {loading && <div className="note">Verificando nova coleta…</div>}
        </aside>
      </div>

      {allStates && (
        <article className="card compare-summary">
          <div className="card-title">Todos os estados · termos por UF</div>
          <div className="card-sub">
            Os 5 termos mais buscados e os 3 em alta de cada estado. Clique em um estado para abrir
            o detalhe.
          </div>
          <div className="explore-states-grid">
            {feed.states
              .slice()
              .sort((a, b) => (UF_NAMES[a.uf] ?? "").localeCompare(UF_NAMES[b.uf] ?? "", "pt-BR"))
              .map((s) => {
                const sTop = s.top.filter((t) => !onlyCore || t.core).slice(0, 5);
                const sRising = s.rising.filter((t) => !onlyCore || t.core).slice(0, 3);
                return (
                  <button
                    type="button"
                    key={s.uf}
                    className="explore-state-card"
                    onClick={() => toggleUF(s.uf)}
                  >
                    <span className="explore-state-head">
                      <strong>{UF_NAMES[s.uf]}</strong>
                      <small>{s.uf}</small>
                    </span>
                    {s.status === "falha_consulta" ? (
                      <span className="explore-state-empty">Sem coleta válida</span>
                    ) : (
                      <>
                        <ol>
                          {sTop.map((t) => (
                            <li key={t.key}>
                              <span>{t.term}</span>
                              <em>{t.index ?? "—"}</em>
                            </li>
                          ))}
                        </ol>
                        {sRising.length > 0 && (
                          <span className="explore-state-rising">
                            Em alta: {sRising.map((t) => t.term).join(" · ")}
                          </span>
                        )}
                      </>
                    )}
                  </button>
                );
              })}
          </div>
        </article>
      )}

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
                className={"bar-row" + (r.uf === selectedUF ? " selected-row" : "")}
                onClick={() => toggleUF(r.uf)}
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
