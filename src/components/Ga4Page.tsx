import { type ReactNode, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  type Ga4Data,
  type Ga4Result,
  GA4_NOT_CONFIGURED_MESSAGE,
  GA4_NO_TABLES_MESSAGE,
  type DwellPageSort,
  type Ga4ScrollPage,
  type Ga4SectionRow,
  campaignLabel,
  firstSectionBelowHalf,
  fmtDuration,
  groupSections,
  sortDwellPages,
  normalizeGa4Data,
  originByChannel,
  periodPhrase,
  periodShort,
  resolvePeriod,
  windowCompleteOn,
} from "@/lib/ga4";
import { fmtDateTime } from "@/lib/trends-feed";

export interface Ga4State {
  result: Ga4Result | null;
  error: string | null;
  loading: boolean;
}

const nf = new Intl.NumberFormat("pt-BR");
const nf1 = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fmtDay = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

const TIP = {
  usuarios:
    "Pessoas diferentes (navegadores) que visitaram o site ou as LPs no período mostrado. Só conta quem aceitou cookies.",
  sessoes:
    "Visitas. Uma pessoa pode fazer várias visitas; cada visita termina após 30 min sem atividade.",
  paginas: "Total de páginas abertas em todas as visitas.",
  leads:
    "Formulários do site aceitos (evento generate_lead). Testes ficam de fora. A contagem oficial continua sendo o CRM.",
  porDia:
    "Quantas pessoas visitaram em cada dia. Passe o mouse numa barra para ver sessões e leads do dia.",
  tabelaDominios:
    "Números de cada endereço no período mostrado, do que teve mais usuários para o que teve menos. Vêm do GA4.",
  dominio: "Endereço onde a visita aconteceu: site principal, LP em subdomínio ou LP na Lovable.",
  engajamento: "Tempo médio, em segundos, com a página aberta e em primeiro plano por pessoa.",
  jornada: "Primeiro endereço que a pessoa visitou no período, antes de enviar o formulário.",
  tipoLead: "Tipo de formulário informado pelo site no envio (parâmetro lead_type do GA4).",
  leadsPessoas: "Pessoas que enviaram formulário nessa combinação. Cada pessoa conta uma vez.",
  dominiosMedia: "Em quantos endereços diferentes (LP, site) a pessoa passou antes de virar lead.",
  origem:
    "Origem identificada pelos parâmetros do link (gclid, fbclid, UTM) gravados pelo GA4. Não usa dados das plataformas de anúncio. Só inclui quem aceitou cookies; links sem UTM aparecem como direto ou outro site.",
  canalPrimeiro:
    "Como a pessoa chegou pela primeira vez no período, antes de virar lead (ex.: anúncio do Meta, anúncio do Google, busca, direto).",
  canalConverteu: "Como a pessoa chegou na visita em que enviou o formulário.",
  campanha: "Nome da campanha na UTM do link (utm_campaign), quando existe.",
  permanencia:
    "Tempo com a página aberta e em primeiro plano (aba ativa), medido pelo GA4. Aba em segundo plano não conta. Só inclui quem aceitou cookies.",
  visitas: "Sessões que passaram por esse endereço ou página.",
  tempoMedio:
    "Média de tempo ativo por visita. Poucas visitas muito longas puxam a média para cima.",
  tempoMediano:
    "Metade das visitas ficou menos que isso e metade ficou mais. É o número mais confiável para comparar páginas.",
  paginasVisita: "Quantas páginas, em média, a pessoa abriu nesse endereço durante a visita.",
  menos10s:
    "Percentual de visitas que saíram quase imediatamente: sinal de página que não prendeu a atenção.",
  mais1min: "Percentual de visitas com pelo menos 1 minuto de atenção: sinal de leitura real.",
  pagina:
    "Caminho da página, sem os parâmetros do link (UTM, gclid, fbclid). Só aparecem páginas com 5 ou mais visitas.",
  rolagem:
    "Percentual de visitas que rolaram até cada ponto da página. 25/50/75% e seções vêm da medição instalada no site em 15/12/2026; 90% vem do GA4 padrão. Só inclui quem aceitou cookies.",
  naoMedido: "Esta página ainda não tem a medição por marcos; só o GA4 padrão mede 90%.",
  secao:
    "Uma seção conta como vista quando aparece de verdade na tela (40% dela, ou metade da tela se for muito alta).",
  nomeSecao: "Nome curto tirado do título da seção ou das primeiras palavras do texto.",
} as const;
const tipMarco = (marco: number) =>
  `Percentual de visitas a esta página que rolaram até pelo menos ${marco}% da altura.`;

/** Ícone de explicação: abre ao passar o mouse, ao receber foco e ao tocar. */
export function Info({ label, text }: { label: string; text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Tooltip open={open} onOpenChange={setOpen}>
      <TooltipTrigger asChild>
        <button
          type="button"
          className="ga4-info"
          aria-label={`O que significa: ${label}`}
          onClick={(event) => {
            event.stopPropagation();
            setOpen(true);
          }}
        >
          i
        </button>
      </TooltipTrigger>
      <TooltipContent className="ga4-tooltip" collisionPadding={8}>
        {text}
      </TooltipContent>
    </Tooltip>
  );
}

export function Th({ label, tip }: { label: string; tip: string }) {
  return (
    <th>
      <span className="ga4-th">
        {label}
        <Info label={label} text={tip} />
      </span>
    </th>
  );
}

const clampPct = (value: number) => Math.min(100, Math.max(0, value));

function PctCell({
  label,
  value,
  measured = true,
}: {
  label: string;
  value: number | null;
  measured?: boolean;
}) {
  return (
    <td data-label={label}>
      {!measured ? (
        <span className="ga4-th ga4-unmeasured">
          Não medido
          <Info label={`${label}: não medido`} text={TIP.naoMedido} />
        </span>
      ) : value == null ? (
        "Sem dados"
      ) : (
        <span className="ga4-pct">
          <span>{nf1.format(value)}%</span>
          <span className="ga4-pct-track" aria-hidden="true">
            <i style={{ width: `${clampPct(value)}%` }} />
          </span>
        </span>
      )}
    </td>
  );
}

function ScrollSection({
  scrollPages,
  sections,
}: {
  scrollPages: Ga4ScrollPage[];
  sections: Ga4SectionRow[];
}) {
  const pages = [...scrollPages].sort((a, b) => b.sessoes - a.sessoes);
  const groups = groupSections(sections);
  const [pageKey, setPageKey] = useState<string | null>(null);
  const selectId = useId();
  const group = groups.find((g) => g.key === pageKey) ?? groups[0];
  const dropAt = group ? firstSectionBelowHalf(group.sections) : null;
  return (
    <article className="card ads-block">
      <div className="card-head">
        <div>
          <div className="card-title ga4-th">
            Até onde as pessoas rolam
            <Info label="Até onde as pessoas rolam" text={TIP.rolagem} />
          </div>
          <div className="card-sub">
            Quantas visitas chegam a cada ponto da página e quais seções são vistas.
          </div>
        </div>
        <span className="tag">DESDE 15/12</span>
      </div>
      <div className="table-container ads-scroll">
        <table>
          <thead>
            <tr>
              <Th label="Domínio" tip={TIP.dominio} />
              <Th label="Página" tip={TIP.pagina} />
              <Th label="Visitas" tip={TIP.visitas} />
              <Th label="Chegaram a 25%" tip={tipMarco(25)} />
              <Th label="Chegaram a 50%" tip={tipMarco(50)} />
              <Th label="Chegaram a 75%" tip={tipMarco(75)} />
              <Th label="Chegaram a 90%" tip={tipMarco(90)} />
            </tr>
          </thead>
          <tbody>
            {pages.length === 0 && (
              <tr>
                <td className="empty" colSpan={7}>
                  Nenhuma página com 5 ou mais visitas no período.
                </td>
              </tr>
            )}
            {pages.map((p) => (
              <tr key={`${p.dominio}|${p.pagina}`}>
                <td data-label="Domínio">
                  <strong>{p.dominio}</strong>
                </td>
                <td data-label="Página" className="ga4-path">
                  {p.pagina}
                </td>
                <td data-label="Visitas">{nf.format(p.sessoes)}</td>
                <PctCell label="Chegaram a 25%" value={p.pct25} measured={p.medidoPorMarcos} />
                <PctCell label="Chegaram a 50%" value={p.pct50} measured={p.medidoPorMarcos} />
                <PctCell label="Chegaram a 75%" value={p.pct75} measured={p.medidoPorMarcos} />
                <PctCell label="Chegaram a 90%" value={p.pct90} />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="ga4-subhead">
        <div className="ga4-hbars-title ga4-th">
          Seções da página
          <Info label="Seções da página" text={TIP.secao} />
        </div>
        {group && (
          <div className="ga4-select">
            <label htmlFor={selectId}>Página</label>
            <select
              id={selectId}
              value={group.key}
              onChange={(event) => setPageKey(event.target.value)}
            >
              {groups.map((g) => (
                <option key={g.key} value={g.key}>
                  {g.key}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      {!group ? (
        <p className="ga4-sections-empty">
          Ainda sem dados de seções: a medição começou em 15/12/2026 e aparece após a próxima
          exportação diária.
        </p>
      ) : (
        <div className="ga4-sections">
          <div className="ga4-sections-legend ga4-th">
            {nf.format(group.sessoesPagina)} visitas à página · posição e nome da seção
            <Info label="Nome da seção" text={TIP.nomeSecao} />
          </div>
          <div role="list" aria-label={`Seções vistas em ${group.key}, de cima para baixo`}>
            {group.sections.map((s) => {
              const title =
                s.totalSecoes == null ? `Seção ${s.secao}` : `Seção ${s.secao} de ${s.totalSecoes}`;
              return (
                <div
                  className={"ga4-section" + (s.secao === dropAt ? " alert" : "")}
                  role="listitem"
                  key={s.secao}
                >
                  <div className="ga4-section-head">
                    <span className="ga4-th ga4-section-name">
                      <span>
                        {title}
                        {s.nomeSecao ? (
                          <>
                            {" · "}
                            <b>{s.nomeSecao}</b>
                          </>
                        ) : null}
                      </span>
                      <Info
                        label={title}
                        text={`${nf.format(s.sessoesViram)} de ${nf.format(s.sessoesPagina)} visitas à página viram esta seção.`}
                      />
                    </span>
                    <strong>
                      {s.pctViram == null ? "Sem dados" : `${nf1.format(s.pctViram)}%`}
                    </strong>
                  </div>
                  <span className="ga4-hbar-track" aria-hidden="true">
                    {s.pctViram != null && <i style={{ width: `${clampPct(s.pctViram)}%` }} />}
                  </span>
                  {s.secao === dropAt && (
                    <span className="ga4-section-flag">Metade das visitas para antes daqui</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </article>
  );
}

function StateBox({
  tone,
  title,
  text,
  onRetry,
}: {
  tone: "loading" | "error";
  title: string;
  text: string;
  onRetry?: () => void;
}) {
  return (
    <section className={"system-state " + tone} aria-live="polite">
      <div className="system-state-icon" aria-hidden="true">
        {tone === "error" ? "!" : "↻"}
      </div>
      <div>
        <strong>{title}</strong>
        <p>{text}</p>
      </div>
      {onRetry && (
        <Button type="button" className="btn" onClick={onRetry}>
          Tentar novamente
        </Button>
      )}
    </section>
  );
}

export function Ga4Page({ st, onRetry }: { st: Ga4State; onRetry: () => void }) {
  return (
    <Ga4Shell
      st={st}
      onRetry={onRetry}
      render={(data, rereadFailed) => <Ga4Content data={data} rereadFailed={rereadFailed} />}
    />
  );
}

/** Estados de carregamento/erro comuns às telas que leem o GA4 pelo servidor. */
export function Ga4Shell({
  st,
  onRetry,
  render,
}: {
  st: Ga4State;
  onRetry: () => void;
  render: (data: Ga4Data, rereadFailed: boolean) => ReactNode;
}) {
  const result = st.result;
  if (!result) {
    return st.loading || !st.error ? (
      <StateBox
        tone="loading"
        title="Carregando dados do GA4"
        text="Consultando os números agregados do site e das landing pages no BigQuery."
      />
    ) : (
      <StateBox
        tone="error"
        title="Não foi possível ler o GA4"
        text="Nenhum número simulado é exibido em substituição. Tente novamente em instantes."
        onRetry={onRetry}
      />
    );
  }
  if (result.status === "not_configured")
    return (
      <StateBox
        tone="error"
        title={GA4_NOT_CONFIGURED_MESSAGE}
        text="A credencial de leitura do BigQuery ainda não foi cadastrada. Nenhum número é exibido até a conexão existir."
        onRetry={onRetry}
      />
    );
  if (result.status === "no_tables")
    return (
      <StateBox
        tone="loading"
        title="Aguardando a primeira tabela do GA4"
        text={GA4_NO_TABLES_MESSAGE}
        onRetry={onRetry}
      />
    );
  if (result.status === "error")
    return (
      <StateBox
        tone="error"
        title="Não foi possível ler o GA4"
        text={`${result.message} Nenhum número simulado é exibido em substituição.`}
        onRetry={onRetry}
      />
    );
  return (
    <TooltipProvider delayDuration={120}>
      {render(normalizeGa4Data(result.data), Boolean(st.error))}
    </TooltipProvider>
  );
}

function Ga4Content({ data, rereadFailed }: { data: Ga4Data; rereadFailed: boolean }) {
  const { totals, domains, journey, origins, dwellDomains, dwellPages } = data;
  const { scrollPages, sections } = data;
  // Tolerante a respostas em cache anteriores ao campo `period`.
  const { period, days } = resolvePeriod(data);
  const short = periodShort(period);
  const completeOn = windowCompleteOn(period);
  const [pageSort, setPageSort] = useState<DwellPageSort>("visitas");
  const sortedPages = sortDwellPages(dwellPages, pageSort);
  const medians = dwellDomains.filter((d) => d.tempoMedianoSeg != null);
  const maxMedian = Math.max(1, ...medians.map((d) => d.tempoMedianoSeg ?? 0));
  const pct = (n: number | null) => (n == null ? "Sem dados" : `${nf1.format(n)}%`);
  const channels = originByChannel(origins);
  const maxChannel = Math.max(1, ...channels.map((c) => c.leads));
  const max = Math.max(1, ...days.map((d) => d.usuarios));
  const cards: [string, number, string][] = [
    ["Usuários", totals.usuarios, TIP.usuarios],
    ["Sessões", totals.sessoes, TIP.sessoes],
    ["Páginas vistas", totals.pageViews, TIP.paginas],
    ["Leads (formulário enviado)", totals.leads, TIP.leads],
  ];
  return (
    <>
      {rereadFailed && (
        <div className="notice">
          <span>
            <strong>Falha na releitura:</strong> exibindo a última leitura real, de{" "}
            {fmtDateTime(data.readAt)}.
          </span>
          <span className="flag">ÚLTIMA LEITURA</span>
        </div>
      )}
      {!period.completo && period.inicio && (
        <div className="notice stale" role="status">
          <span>
            <strong>Período parcial:</strong> a exportação do GA4 para o BigQuery começou em{" "}
            {fmtDay(period.inicio)}. Os números abaixo cobrem só {short} ({period.dias}{" "}
            {period.dias === 1 ? "dia" : "dias"} com dados), não 30 dias.
            {completeOn && (
              <> A janela de 30 dias aparece completa a partir de {fmtDay(completeOn)}.</>
            )}
          </span>
          <span className="flag">{short.toUpperCase()}</span>
        </div>
      )}
      <p className="ga4-lead">
        {periodPhrase(period)}, o site e as landing pages tiveram{" "}
        <strong>{nf.format(totals.usuarios)}</strong> usuários e{" "}
        <strong>{nf.format(totals.leads)}</strong> leads registrados no GA4.
      </p>
      <div className="kpis">
        {cards.map(([label, value, tip]) => (
          <div className="kpi" key={label}>
            <div className="kpi-label ga4-th">
              {label}
              <Info label={label} text={tip} />
            </div>
            <div className="kpi-value">{nf.format(value)}</div>
            <div className="kpi-caption">· {short}</div>
          </div>
        ))}
      </div>

      <article className="card ads-block">
        <div className="card-head">
          <div>
            <div className="card-title ga4-th">
              Tempo de permanência
              <Info label="Tempo de permanência" text={TIP.permanencia} />
            </div>
            <div className="card-sub">
              Quanto tempo as pessoas ficam, por visita, no site e em cada landing page.
            </div>
          </div>
          <span className="tag">{short.toUpperCase()}</span>
        </div>
        {medians.length > 0 && (
          <div className="ga4-hbars">
            <div className="ga4-hbars-title ga4-th">
              Tempo mediano por visita
              <Info label="Tempo mediano por visita" text={TIP.tempoMediano} />
            </div>
            {medians.map((d) => (
              <div className="ga4-hbar" key={d.dominio}>
                <span className="ga4-hbar-name" title={d.dominio}>
                  {d.dominio}
                </span>
                <span className="ga4-hbar-track" aria-hidden="true">
                  <i style={{ width: `${((d.tempoMedianoSeg ?? 0) / maxMedian) * 100}%` }} />
                </span>
                <strong>{fmtDuration(d.tempoMedianoSeg)}</strong>
              </div>
            ))}
          </div>
        )}
        <div className="table-container ads-scroll">
          <table>
            <thead>
              <tr>
                <Th label="Domínio" tip={TIP.dominio} />
                <Th label="Visitas" tip={TIP.visitas} />
                <Th label="Tempo médio" tip={TIP.tempoMedio} />
                <Th label="Tempo mediano" tip={TIP.tempoMediano} />
                <Th label="Páginas por visita" tip={TIP.paginasVisita} />
                <Th label="Saíram em menos de 10 s (%)" tip={TIP.menos10s} />
                <Th label="Ficaram 1 min ou mais (%)" tip={TIP.mais1min} />
              </tr>
            </thead>
            <tbody>
              {dwellDomains.length === 0 && (
                <tr>
                  <td className="empty" colSpan={7}>
                    Sem visitas registradas no período.
                  </td>
                </tr>
              )}
              {dwellDomains.map((d) => (
                <tr key={d.dominio}>
                  <td data-label="Domínio">
                    <strong>{d.dominio}</strong>
                  </td>
                  <td data-label="Visitas">{nf.format(d.sessoes)}</td>
                  <td data-label="Tempo médio">{fmtDuration(d.tempoMedioSeg)}</td>
                  <td data-label="Tempo mediano">{fmtDuration(d.tempoMedianoSeg)}</td>
                  <td data-label="Páginas por visita">
                    {d.paginasPorSessao == null ? "Sem dados" : nf1.format(d.paginasPorSessao)}
                  </td>
                  <td data-label="Menos de 10 s (%)">{pct(d.pctMenos10s)}</td>
                  <td data-label="1 min ou mais (%)">{pct(d.pctMais1min)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="ga4-subhead">
          <div className="ga4-hbars-title ga4-th">
            Por página
            <Info label="Por página" text={TIP.pagina} />
          </div>
          <div className="ga4-sort" role="group" aria-label="Ordenar páginas por">
            <span>Ordenar por</span>
            <button
              type="button"
              aria-pressed={pageSort === "visitas"}
              onClick={() => setPageSort("visitas")}
            >
              Visitas
            </button>
            <button
              type="button"
              aria-pressed={pageSort === "mediano"}
              onClick={() => setPageSort("mediano")}
            >
              Tempo mediano
            </button>
          </div>
        </div>
        <div className="table-container ads-scroll">
          <table>
            <thead>
              <tr>
                <Th label="Domínio" tip={TIP.dominio} />
                <Th label="Página" tip={TIP.pagina} />
                <Th label="Visitas" tip={TIP.visitas} />
                <Th label="Tempo médio" tip={TIP.tempoMedio} />
                <Th label="Tempo mediano" tip={TIP.tempoMediano} />
                <Th label="Menos de 10 s (%)" tip={TIP.menos10s} />
                <Th label="1 min ou mais (%)" tip={TIP.mais1min} />
              </tr>
            </thead>
            <tbody>
              {sortedPages.length === 0 && (
                <tr>
                  <td className="empty" colSpan={7}>
                    Nenhuma página com 5 ou mais visitas no período.
                  </td>
                </tr>
              )}
              {sortedPages.map((p) => (
                <tr key={`${p.dominio}|${p.pagina}`}>
                  <td data-label="Domínio">
                    <strong>{p.dominio}</strong>
                  </td>
                  <td data-label="Página" className="ga4-path">
                    {p.pagina}
                  </td>
                  <td data-label="Visitas">{nf.format(p.sessoes)}</td>
                  <td data-label="Tempo médio">{fmtDuration(p.tempoMedioSeg)}</td>
                  <td data-label="Tempo mediano">{fmtDuration(p.tempoMedianoSeg)}</td>
                  <td data-label="Menos de 10 s (%)">{pct(p.pctMenos10s)}</td>
                  <td data-label="1 min ou mais (%)">{pct(p.pctMais1min)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </article>

      <ScrollSection scrollPages={scrollPages} sections={sections} />

      <article className="card ads-block">
        <div className="card-head">
          <div>
            <div className="card-title ga4-th">
              Usuários por dia
              <Info label="Usuários por dia" text={TIP.porDia} />
            </div>
            <div className="card-sub">
              Passe o cursor ou toque em uma barra para ver sessões e leads do dia.
            </div>
          </div>
          <span className="tag">{short.toUpperCase()}</span>
        </div>
        <div className="ga4-chart" role="list" aria-label={`Usuários por dia (${short})`}>
          {days.map((d) => (
            <div
              className="ga4-bar"
              role="listitem"
              tabIndex={0}
              key={d.dia}
              aria-label={`${fmtDay(d.dia)}: ${nf.format(d.usuarios)} usuários, ${nf.format(d.sessoes)} sessões, ${nf.format(d.leads)} leads`}
            >
              <i style={{ height: `${(d.usuarios / max) * 100}%` }} />
              <span className="ga4-tip" aria-hidden="true">
                <b>{fmtDay(d.dia)}</b>
                {nf.format(d.usuarios)} usuários
                <br />
                {nf.format(d.sessoes)} sessões
                <br />
                {nf.format(d.leads)} leads
              </span>
            </div>
          ))}
        </div>
        <div className="ga4-axis" aria-hidden="true">
          <span>{days[0] ? fmtDay(days[0].dia) : ""}</span>
          <span>pico: {nf.format(max === 1 && totals.usuarios === 0 ? 0 : max)} usuários</span>
          <span>{days.at(-1) ? fmtDay(days.at(-1)?.dia ?? "") : ""}</span>
        </div>
      </article>

      <article className="card ads-block">
        <div className="card-head">
          <div>
            <div className="card-title ga4-th">
              Comportamento por domínio e landing page
              <Info label="Comportamento por domínio e landing page" text={TIP.tabelaDominios} />
            </div>
            <div className="card-sub">Até 25 domínios com mais usuários no período.</div>
          </div>
          <span className="tag">{domains.length} DOMÍNIOS</span>
        </div>
        <div className="table-container ads-scroll">
          <table>
            <thead>
              <tr>
                <Th label="Domínio" tip={TIP.dominio} />
                <Th label="Usuários" tip={TIP.usuarios} />
                <Th label="Sessões" tip={TIP.sessoes} />
                <Th label="Páginas vistas" tip={TIP.paginas} />
                <Th label="Engajamento (s)" tip={TIP.engajamento} />
                <Th label="Leads" tip={TIP.leads} />
              </tr>
            </thead>
            <tbody>
              {domains.length === 0 && (
                <tr>
                  <td className="empty" colSpan={6}>
                    Sem dados de domínio no período.
                  </td>
                </tr>
              )}
              {domains.map((d) => (
                <tr key={d.dominio}>
                  <td data-label="Domínio">
                    <strong>{d.dominio}</strong>
                  </td>
                  <td data-label="Usuários">{nf.format(d.usuarios)}</td>
                  <td data-label="Sessões">{nf.format(d.sessoes)}</td>
                  <td data-label="Páginas vistas">{nf.format(d.pageViews)}</td>
                  <td data-label="Engajamento (s)">
                    {d.engajamentoMedioSeg == null
                      ? "Sem dados"
                      : `${nf1.format(d.engajamentoMedioSeg)} s`}
                  </td>
                  <td data-label="Leads">{nf.format(d.leads)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </article>

      <article className="card ads-block">
        <div className="card-head">
          <div>
            <div className="card-title ga4-th">
              Jornada dos leads: por onde entraram
              <Info label="Jornada dos leads" text={TIP.jornada} />
            </div>
            <div className="card-sub">
              Primeiro domínio visitado por quem enviou formulário e quantos domínios viu até o
              primeiro envio. Cada pessoa conta uma vez.
            </div>
          </div>
          <span className="tag">{journey.length} COMBINAÇÕES</span>
        </div>
        <div className="table-container ads-scroll">
          <table>
            <thead>
              <tr>
                <Th label="Primeiro domínio" tip={TIP.jornada} />
                <Th label="Tipo de lead" tip={TIP.tipoLead} />
                <Th label="Leads" tip={TIP.leadsPessoas} />
                <Th label="Domínios visitados (média)" tip={TIP.dominiosMedia} />
              </tr>
            </thead>
            <tbody>
              {journey.length === 0 && (
                <tr>
                  <td className="empty" colSpan={4}>
                    Nenhum lead registrado no GA4 no período.
                  </td>
                </tr>
              )}
              {journey.map((j) => (
                <tr key={`${j.primeiroDominio}|${j.tipoLead}`}>
                  <td data-label="Primeiro domínio">
                    <strong>{j.primeiroDominio ?? "Não identificado"}</strong>
                  </td>
                  <td data-label="Tipo de lead">{j.tipoLead ?? "Não informado"}</td>
                  <td data-label="Leads">{nf.format(j.leads)}</td>
                  <td data-label="Domínios visitados (média)">
                    {j.mediaDominios == null ? "Sem dados" : nf1.format(j.mediaDominios)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </article>

      <article className="card ads-block">
        <div className="card-head">
          <div>
            <div className="card-title ga4-th">
              Origem dos leads (jornada completa)
              <Info label="Origem dos leads" text={TIP.origem} />
            </div>
            <div className="card-sub">
              De onde vieram as pessoas que enviaram formulário, segundo o link registrado pelo GA4.
              Sem gasto, impressões ou cliques das plataformas de anúncio.
            </div>
          </div>
          <span className="tag">{origins.length} COMBINAÇÕES</span>
        </div>
        {channels.length > 0 && (
          <div className="ga4-hbars">
            <div className="ga4-hbars-title ga4-th">
              Leads por canal do primeiro contato
              <Info label="Leads por canal do primeiro contato" text={TIP.canalPrimeiro} />
            </div>
            {channels.map((c) => (
              <div className="ga4-hbar" key={c.canal}>
                <span className="ga4-hbar-name">{c.canal}</span>
                <span className="ga4-hbar-track" aria-hidden="true">
                  <i style={{ width: `${(c.leads / maxChannel) * 100}%` }} />
                </span>
                <strong>{nf.format(c.leads)}</strong>
              </div>
            ))}
            {origins.length >= 50 && (
              <p className="ads-small">Soma das 50 combinações com mais leads.</p>
            )}
          </div>
        )}
        <div className="table-container ads-scroll">
          <table>
            <thead>
              <tr>
                <Th label="Canal do primeiro contato" tip={TIP.canalPrimeiro} />
                <Th label="Canal da visita que converteu" tip={TIP.canalConverteu} />
                <Th label="Campanha (utm_campaign)" tip={TIP.campanha} />
                <Th label="Leads" tip={TIP.leadsPessoas} />
              </tr>
            </thead>
            <tbody>
              {origins.length === 0 && (
                <tr>
                  <td className="empty" colSpan={4}>
                    Nenhum lead registrado no GA4 no período.
                  </td>
                </tr>
              )}
              {origins.map((o) => (
                <tr key={`${o.canalPrimeiroContato}|${o.canalSessaoDoLead}|${o.campanha}`}>
                  <td data-label="Canal do primeiro contato">
                    <strong>{o.canalPrimeiroContato}</strong>
                  </td>
                  <td data-label="Canal da visita que converteu">{o.canalSessaoDoLead}</td>
                  <td data-label="Campanha (utm_campaign)">{campaignLabel(o.campanha)}</td>
                  <td data-label="Leads">{nf.format(o.leads)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </article>

      <p className="ads-small ga4-read">Última leitura: {fmtDateTime(data.readAt)}</p>
      <details className="card ga4-how">
        <summary>Como ler estes números</summary>
        <ul className="ads-limits">
          <li>Os dados vão até ontem: a exportação do GA4 para o BigQuery é diária.</li>
          <li>
            Desde 15/12/2026 o GA4 só registra quem aceita cookies. Períodos antes e depois dessa
            data não são comparáveis, e a contagem oficial de leads é a do CRM.
          </li>
          <li>Envios de teste ficam de fora da contagem de leads.</li>
          <li>
            Tempo de permanência é o tempo ativo (aba em primeiro plano) medido pelo GA4; a última
            página de uma visita pode registrar menos tempo que o real.
          </li>
          <li>
            Rolagem e seções só são medidas em investsmart.com.br desde 15/12/2026; nas landing
            pages de outros endereços só existe o marco de 90%.
          </li>
          <li>Uma LP Lovable só aparece aqui se carregar a tag G-L6M2P9XZVW.</li>
          <li>São exibidos somente números agregados, sem dados individuais de visitantes.</li>
        </ul>
      </details>
    </>
  );
}
