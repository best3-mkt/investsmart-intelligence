import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  type Competitor,
  type CompetitorAdsFeed,
  adsFeedAgeDays,
  isAdsFeedStale,
  ofertaLabel,
  temaLabel,
  topKey,
  TEMA_LABELS,
} from "@/lib/competitor-ads-feed";
import { fmtDate, fmtDateTime } from "@/lib/trends-feed";

export interface AdsFeedState {
  feed: CompetitorAdsFeed | null;
  error: string | null;
  loading: boolean;
}

const nf = new Intl.NumberFormat("pt-BR");
const fmtN = (n: number | null) => (n == null ? "Sem dados" : nf.format(n));
const fmtNovos = (c: Competitor) =>
  c.novos7d == null
    ? "Sem dados"
    : c.novos7dParcial
      ? `≥ ${nf.format(c.novos7d)}`
      : nf.format(c.novos7d);
const fmtVar = (n: number | null) =>
  n == null ? "Sem comparação" : `${n > 0 ? "+" : ""}${nf.format(n)}`;
const PAGE = 25;

export function CompetitorAdsPage({ st, onRetry }: { st: AdsFeedState; onRetry: () => void }) {
  const feed = st.feed;
  if (!feed) {
    const failed = !st.loading && Boolean(st.error);
    return (
      <section className={"system-state " + (failed ? "error" : "loading")} aria-live="polite">
        <div className="system-state-icon" aria-hidden="true">
          {failed ? "!" : "↻"}
        </div>
        <div>
          <strong>
            {failed
              ? "Não foi possível carregar os anúncios"
              : "Carregando anúncios de concorrentes"}
          </strong>
          <p>
            {failed
              ? "Nenhum dado simulado é exibido em substituição. Tente novamente; a leitura possui origem redundante."
              : "Validando o feed público da Biblioteca de Anúncios da Meta."}
          </p>
        </div>
        {failed && (
          <Button type="button" className="btn" onClick={onRetry}>
            Tentar novamente
          </Button>
        )}
      </section>
    );
  }
  return <AdsContent feed={feed} error={st.error} />;
}

function AdsContent({ feed, error }: { feed: CompetitorAdsFeed; error: string | null }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const collected = feed.concorrentes.filter((c) => c.coletado);
  const ranking = [...feed.concorrentes].sort(
    (a, b) => (b.ativosEstimados ?? -1) - (a.ativosEstimados ?? -1),
  );
  const withActive = collected.filter((c) => c.ativosEstimados != null);
  const total = withActive.length
    ? withActive.reduce((s, c) => s + (c.ativosEstimados ?? 0), 0)
    : null;
  const leader = withActive.length
    ? ranking.find((c) => c.coletado && c.ativosEstimados != null)
    : undefined;
  const withNew = collected.filter((c) => c.novos7d != null);
  const novos = withNew.length ? withNew.reduce((s, c) => s + (c.novos7d ?? 0), 0) : null;
  const novosParcial = withNew.some((c) => c.novos7dParcial);
  const maxActive = Math.max(1, ...ranking.map((c) => c.ativosEstimados ?? 0));
  const open = feed.concorrentes.find((c) => c.id === openId) ?? null;
  const stale = isAdsFeedStale(feed);

  return (
    <>
      {(stale || error) && (
        <div className="notice">
          <span>
            {stale && (
              <>
                <strong>Dados desatualizados:</strong> coleta de {fmtDate(feed.dataColeta)} (
                {adsFeedAgeDays(feed) ?? "?"} dias).{" "}
              </>
            )}
            {error && (
              <>
                <strong>Falha na releitura:</strong> exibindo a última leitura real.{" "}
              </>
            )}
          </span>
          <span className="flag">{stale ? "DESATUALIZADO" : "ÚLTIMA LEITURA"}</span>
        </div>
      )}
      <div className="kpis">
        <div className="kpi">
          <div className="kpi-label">Anúncios ativos estimados</div>
          <div className="kpi-value">{fmtN(total)}</div>
          <div className="kpi-caption">
            {collected.length} de {feed.concorrentes.length} concorrentes coletados
          </div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Mais anúncios ativos</div>
          <div className="kpi-value ads-kpi-name">{leader?.nome ?? "Sem dados"}</div>
          <div className="kpi-caption">
            {leader ? `${fmtN(leader.ativosEstimados)} ativos estimados` : "—"}
          </div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Novos em {feed.janelaNovosDias ?? 7} dias</div>
          <div className="kpi-value">
            {novos == null ? "Sem dados" : `${novosParcial ? "≥ " : ""}${nf.format(novos)}`}
          </div>
          <div className="kpi-caption">
            {novosParcial ? "Piso: há amostras parciais" : "Soma dos concorrentes"}
          </div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Data da coleta</div>
          <div className="kpi-value">{fmtDate(feed.dataColeta)}</div>
          <div className="kpi-caption">
            Anterior: {feed.coletaAnterior ? fmtDate(feed.coletaAnterior) : "primeira coleta"}
          </div>
        </div>
      </div>

      <article className="card ads-block">
        <div className="card-head">
          <div>
            <div className="card-title">Ranking dos concorrentes</div>
            <div className="card-sub">
              Clique em um concorrente para ver páginas, temas, ofertas e criativos.
            </div>
          </div>
          <span className="tag">{ranking.length} CONCORRENTES</span>
        </div>
        <div className="table-container">
          <table>
            <thead>
              <tr>
                <th>Concorrente</th>
                <th>Ativos estimados</th>
                <th>Variação vs semana anterior</th>
                <th>Novos 7d</th>
                <th>Idade mediana</th>
                <th>Tema principal</th>
                <th>Oferta principal</th>
                <th>Biblioteca</th>
              </tr>
            </thead>
            <tbody>
              {ranking.map((c) => {
                const lib = c.paginas[0]?.bibliotecaUrl;
                return (
                  <tr
                    key={c.id}
                    tabIndex={0}
                    className={openId === c.id ? "selected-row" : ""}
                    onClick={() => setOpenId(c.id)}
                    onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && setOpenId(c.id)}
                  >
                    <td>
                      <strong>{c.nome}</strong>
                      <div className="ads-small">
                        {c.grupo}
                        {!c.coletado && " · não coletado"}
                      </div>
                    </td>
                    <td>
                      {fmtN(c.ativosEstimados)}
                      {c.ativosEstimados != null && (
                        <div className="ads-cellbar">
                          <i style={{ width: `${(c.ativosEstimados / maxActive) * 100}%` }} />
                        </div>
                      )}
                    </td>
                    <td>{fmtVar(c.variacaoAtivos)}</td>
                    <td>{fmtNovos(c)}</td>
                    <td>
                      {c.idadeMedianaDias == null ? "Sem dados" : `${c.idadeMedianaDias} dias`}
                    </td>
                    <td>{temaLabel(topKey(c.temas))}</td>
                    <td>{ofertaLabel(topKey(c.ofertas))}</td>
                    <td>
                      {lib ? (
                        <a
                          href={lib}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                        >
                          Ver na biblioteca
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </article>

      {open && <CompetitorDrawer c={open} onClose={() => setOpenId(null)} />}

      <ThemeMatrix feed={feed} />
      <AdsList feed={feed} />

      <article className="card method ads-block">
        <span className="method-ic">MA</span>
        <h3>Metodologia e limitações</h3>
        <p>
          A Meta não divulga investimento nem impressões de anúncios comerciais no Brasil. Os
          números mostram volume e comportamento, não verba.
        </p>
        <ul className="ads-limits">
          {feed.limitacoes.map((l) => (
            <li key={l}>{l}</li>
          ))}
          {feed.limitePorPagina != null && (
            <li>Amostra limitada a {feed.limitePorPagina} anúncios mais recentes por página.</li>
          )}
        </ul>
        <p className="ads-small">
          Versão {feed.versaoDados} · origem {feed.origin ?? "não identificada"} · coleta{" "}
          {fmtDateTime(feed.dataColeta)}
        </p>
      </article>
    </>
  );
}

function Bars({ map, label }: { map: Record<string, number>; label: (k: string) => string }) {
  const entries = Object.entries(map).sort((a, b) => b[1] - a[1]);
  if (!entries.length) return <p className="ads-small">Sem dados na amostra.</p>;
  const max = entries[0]?.[1] ?? 1;
  return (
    <div>
      {entries.map(([k, v]) => (
        <div className="bar-row" key={k}>
          <span className="bar-name">{label(k)}</span>
          <span className="bar-track">
            <span className="bar-fill" style={{ width: `${(v / max) * 100}%` }} />
          </span>
          <span className="bar-num">{v}</span>
        </div>
      ))}
    </div>
  );
}

function CompetitorDrawer({ c, onClose }: { c: Competitor; onClose: () => void }) {
  const note =
    c.amostraCompleta === false && c.amostra != null
      ? `Amostra de ${c.amostra} anúncios mais recentes.`
      : null;
  return (
    <article className="card ads-block ads-drawer" aria-label={`Detalhes de ${c.nome}`}>
      <div className="card-head">
        <div>
          <div className="card-title">{c.nome}</div>
          <div className="card-sub">{c.grupo}</div>
        </div>
        <Button type="button" variant="ghost" className="btn" onClick={onClose}>
          Fechar
        </Button>
      </div>
      <div className="ads-drawer-grid">
        <section>
          <h4>Páginas acompanhadas</h4>
          <ul className="ads-pages">
            {c.paginas.map((p) => (
              <li key={p.pageId || p.nome}>
                <strong>{p.nome}</strong> · {fmtN(p.ativosEstimados)} ativos
                {p.bibliotecaUrl && (
                  <>
                    {" "}
                    ·{" "}
                    <a href={p.bibliotecaUrl} target="_blank" rel="noopener noreferrer">
                      Ver na biblioteca
                    </a>
                  </>
                )}
              </li>
            ))}
            {!c.paginas.length && <li>Sem páginas informadas.</li>}
          </ul>
          <h4>Ativos estimados por coleta</h4>
          <Series serie={c.serie} />
        </section>
        <section>
          <h4>Temas</h4>
          {note && <p className="ads-small">{note}</p>}
          <Bars map={c.temas} label={temaLabel} />
          <h4>Ofertas</h4>
          <Bars map={c.ofertas} label={ofertaLabel} />
        </section>
      </div>
      <div className="table-container ads-scroll">
        <table>
          <thead>
            <tr>
              <th>Criativo</th>
              <th>Variações</th>
              <th>Dias no ar</th>
              <th>Tema</th>
              <th>Anúncio</th>
            </tr>
          </thead>
          <tbody>
            {c.criativos.slice(0, 10).map((cr, i) => (
              <tr key={i}>
                <td>{cr.titulo ?? "Sem texto"}</td>
                <td>{fmtN(cr.variacoes)}</td>
                <td>{cr.diasNoAr == null ? "Sem dados" : cr.diasNoAr}</td>
                <td>{temaLabel(cr.tema)}</td>
                <td>
                  {cr.exemplo ? (
                    <a href={cr.exemplo} target="_blank" rel="noopener noreferrer">
                      Ver anúncio
                    </a>
                  ) : (
                    "—"
                  )}
                </td>
              </tr>
            ))}
            {!c.criativos.length && (
              <tr>
                <td colSpan={5}>Sem criativos na amostra.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </article>
  );
}

function Series({ serie }: { serie: { data: string; ativosEstimados: number }[] }) {
  if (!serie.length) return <p className="ads-small">Sem histórico.</p>;
  if (serie.length === 1)
    return (
      <p className="ads-small">
        <strong>{nf.format(serie[0]?.ativosEstimados ?? 0)}</strong> em{" "}
        {fmtDate(serie[0]?.data ?? null)} · histórico a partir da próxima coleta
      </p>
    );
  const vals = serie.map((s) => s.ativosEstimados);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const pts = serie
    .map(
      (s, i) =>
        `${(i / (serie.length - 1)) * 200},${50 - ((s.ativosEstimados - min) / (max - min || 1)) * 44 - 3}`,
    )
    .join(" ");
  return (
    <svg
      className="ads-spark"
      viewBox="0 0 200 50"
      role="img"
      aria-label="Série de ativos estimados"
    >
      <polyline points={pts} fill="none" stroke="#9966ff" strokeWidth="2" />
    </svg>
  );
}

function ThemeMatrix({ feed }: { feed: CompetitorAdsFeed }) {
  const comps = feed.concorrentes.filter((c) => c.coletado);
  const temas = Object.keys(TEMA_LABELS).filter((t) => comps.some((c) => (c.temas[t] ?? 0) > 0));
  const max = Math.max(1, ...comps.flatMap((c) => Object.values(c.temas)));
  return (
    <article className="card ads-block">
      <div className="card-head">
        <div>
          <div className="card-title">Temas × Concorrentes</div>
          <div className="card-sub">
            Anúncios da amostra por tema. Célula vazia = nenhum anúncio na amostra.
          </div>
        </div>
      </div>
      <div className="table-container">
        <table className="ads-matrix">
          <thead>
            <tr>
              <th>Tema</th>
              {comps.map((c) => (
                <th key={c.id}>{c.nome}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {temas.map((t) => (
              <tr key={t}>
                <td>
                  <strong>{temaLabel(t)}</strong>
                </td>
                {comps.map((c) => {
                  const v = c.temas[t];
                  return (
                    <td
                      key={c.id}
                      className="ads-heat"
                      style={
                        v
                          ? { background: `rgba(153,102,255,${0.1 + (v / max) * 0.75})` }
                          : undefined
                      }
                    >
                      {v ?? ""}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </article>
  );
}

function AdsList({ feed }: { feed: CompetitorAdsFeed }) {
  const [comp, setComp] = useState("");
  const [tema, setTema] = useState("");
  const [oferta, setOferta] = useState("");
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const names = useMemo(() => new Map(feed.concorrentes.map((c) => [c.id, c.nome])), [feed]);
  const temas = [
    ...new Set(feed.anuncios.map((a) => a.tema).filter((v): v is string => Boolean(v))),
  ];
  const ofertas = [
    ...new Set(feed.anuncios.map((a) => a.oferta).filter((v): v is string => Boolean(v))),
  ];
  const rows = useMemo(() => {
    const term = q.trim().toLocaleLowerCase("pt-BR");
    return feed.anuncios
      .filter(
        (a) =>
          (!comp || a.concorrente === comp) &&
          (!tema || a.tema === tema) &&
          (!oferta || a.oferta === oferta),
      )
      .filter((a) => !term || (a.titulo ?? "").toLocaleLowerCase("pt-BR").includes(term))
      .sort((a, b) => (b.inicio ?? "").localeCompare(a.inicio ?? ""));
  }, [feed, comp, tema, oferta, q]);
  const reset = () => setLimit(PAGE);
  return (
    <article className="card ads-block">
      <div className="card-head">
        <div>
          <div className="card-title">Anúncios coletados</div>
          <div className="card-sub">Ordenados pela data de início, do mais recente.</div>
        </div>
        <span className="tag">
          {rows.length} DE {feed.anuncios.length}
        </span>
      </div>
      <div className="filters ads-filters">
        <div className="filter">
          <label htmlFor="ads-comp">Concorrente</label>
          <select
            id="ads-comp"
            className="field"
            value={comp}
            onChange={(e) => {
              setComp(e.target.value);
              reset();
            }}
          >
            <option value="">Todos</option>
            {feed.concorrentes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome}
              </option>
            ))}
          </select>
        </div>
        <div className="filter">
          <label htmlFor="ads-tema">Tema</label>
          <select
            id="ads-tema"
            className="field"
            value={tema}
            onChange={(e) => {
              setTema(e.target.value);
              reset();
            }}
          >
            <option value="">Todos</option>
            {temas.map((t) => (
              <option key={t} value={t}>
                {temaLabel(t)}
              </option>
            ))}
          </select>
        </div>
        <div className="filter">
          <label htmlFor="ads-oferta">Oferta</label>
          <select
            id="ads-oferta"
            className="field"
            value={oferta}
            onChange={(e) => {
              setOferta(e.target.value);
              reset();
            }}
          >
            <option value="">Todas</option>
            {ofertas.map((o) => (
              <option key={o} value={o}>
                {ofertaLabel(o)}
              </option>
            ))}
          </select>
        </div>
        <div className="filter big">
          <label htmlFor="ads-q">Buscar no título</label>
          <input
            id="ads-q"
            className="field"
            type="search"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              reset();
            }}
            placeholder="Ex.: previdência"
          />
        </div>
      </div>
      <div className="table-container ads-scroll">
        <table>
          <thead>
            <tr>
              <th>Concorrente</th>
              <th>Título</th>
              <th>Início</th>
              <th>Dias no ar</th>
              <th>Tema</th>
              <th>Oferta</th>
              <th>Anúncio</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, limit).map((a) => (
              <tr key={a.id}>
                <td>
                  {names.get(a.concorrente) ?? a.concorrente}
                  <div className="ads-small">{a.pagina}</div>
                </td>
                <td>{a.titulo ?? "Sem texto"}</td>
                <td>{a.inicio ? fmtDate(a.inicio) : "—"}</td>
                <td>{a.diasNoAr ?? "Sem dados"}</td>
                <td>{temaLabel(a.tema)}</td>
                <td>{ofertaLabel(a.oferta)}</td>
                <td>
                  {a.snapshotUrl ? (
                    <a href={a.snapshotUrl} target="_blank" rel="noopener noreferrer">
                      Ver anúncio
                    </a>
                  ) : (
                    "—"
                  )}
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={7}>Nenhum anúncio com esses filtros.</td>
              </tr>
            )}
          </tbody>
        </table>
        {rows.length > limit && (
          <div className="ads-more">
            <Button
              type="button"
              variant="ghost"
              className="btn"
              onClick={() => setLimit((l) => l + PAGE)}
            >
              Mostrar mais ({rows.length - limit} restantes)
            </Button>
          </div>
        )}
      </div>
    </article>
  );
}
