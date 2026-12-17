import { useMemo, useState } from "react";
import { Ga4Shell, Info, Th, type Ga4State } from "@/components/Ga4Page";
import { type Ga4Data, periodPhrase, periodShort, resolvePeriod } from "@/lib/ga4";
import {
  type CanalGrupo,
  type Ga4Lead,
  type LeadTouch,
  GRUPO_LABEL,
  formName,
  leadOrigin,
  summarizeFiliais,
  summarizeForms,
  utmLabel,
  FAIXA_ORDEM,
  type LeadFilters,
  type PeriodoPreset,
  campanhasDoLead,
  filterLeads,
  leadDay,
  leadsToCsv,
  presetRange,
  type Contagem,
  ORDEM_FAIXAS,
  campanhaDoLead,
  contaDoLead,
  countBy,
  faixaDoLead,
  filialOuPagina,
  leadsPerDay,
} from "@/lib/leads";

const nf = new Intl.NumberFormat("pt-BR");
const brl = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  maximumFractionDigits: 0,
});
const fmtDate = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeZone: "America/Sao_Paulo",
  }).format(new Date(iso));

const TIP = {
  filiais:
    "Só envios feitos nas páginas /escritorio/<cidade>. A faixa e a conta XP são as escolhidas no formulário, coletadas desde 17/12/2026; cada coluna de faixa mostra quantos leads a escolheram.",
  conta: "Quantos leads disseram já ter conta na XP · quantos ainda não têm.",
  leads:
    "Formulários enviados e aceitos pelo site (evento generate_lead), contados uma vez por envio. Testes ficam de fora. A contagem oficial continua sendo o CRM.",
  formulario: "Formulário do site que recebeu o envio.",
  pagina:
    "Página onde o formulário foi enviado. Nas LPs de filial (/escritorio/…), o nome da filial vem do endereço.",
  ultima: "Data do envio mais recente nesta combinação de formulário e página.",
  patrimonio:
    "Média estimada pelo ponto médio da faixa escolhida no formulário (ex.: 'De R$100 mil a R$300 mil' = R$200 mil; 'Acima de R$1 milhão' conta como R$1 milhão). 'Não tenho capital' fica fora da média.",
  origemPrincipal:
    "Canal mais comum entre os leads: primeiro contato para quem aceitou cookies, ou a visita em que enviou o formulário.",
  mix: "Quantos leads vieram de mídia paga (Google/Meta Ads), de campanha com UTM, de orgânico (busca, redes, indicação) ou direto.",
  primeiro:
    "Primeira visita registrada da pessoa no período: canal e UTMs do link de entrada. Só existe para quem aceitou cookies.",
  conversao:
    "Visita em que o formulário foi enviado: canal, UTMs e página de entrada dessa visita.",
  caminho:
    "Páginas vistas até o envio, em ordem (sem repetições seguidas). Para quem recusou cookies, só a página do envio.",
  sessoes: "Quantas visitas a pessoa fez até enviar o formulário.",
  dias: "Dias entre a primeira visita registrada e o envio.",
  id: "Início do código do envio (lead_ref). Permite achar o mesmo envio no registro de formulários do site.",
  cookies:
    "Quem recusa cookies é medido sem identificador: o envio é contado, mas não há primeiro contato nem caminho.",
};

const GRUPO_CLASS: Record<CanalGrupo, string> = {
  pago: "hot",
  campanha: "warm",
  organico: "cold",
  direto: "unknown",
};

type Ordem = "leads" | "recente";

function TouchCell({ t, vazio }: { t: LeadTouch | null; vazio: string }) {
  if (!t) return <span className="ads-small">{vazio}</span>;
  const utm = utmLabel(t);
  return (
    <span className="lead-touch">
      <span className={"heat-pill " + GRUPO_CLASS[t.grupo]}>{t.canal}</span>
      {utm && <code className="lead-utm">{utm}</code>}
      {t.content && <small>conteúdo: {t.content}</small>}
      {t.term && <small>termo: {t.term}</small>}
      {t.referencia && !utm && <small>via {t.referencia}</small>}
      {t.landing && <small>entrada: {t.landing}</small>}
    </span>
  );
}

function Caminho({ pages }: { pages: string[] }) {
  const max = 8;
  const shown = pages.length > max ? [...pages.slice(0, 3), "…", ...pages.slice(-4)] : pages;
  return (
    <ol className="lead-path">
      {shown.map((p, i) => (
        <li key={`${i}-${p}`} className={p === "…" ? "gap" : undefined}>
          {p === "…" ? `+${pages.length - 7}` : p.replace(/^investsmart\.com\.br/, "")}
        </li>
      ))}
    </ol>
  );
}

const FAIXA_CURTA: Record<string, string> = {
  "Até R$50 mil": "até 50 mil",
  "De R$50 mil a R$100 mil": "50–100 mil",
  "De R$100 mil a R$300 mil": "100–300 mil",
  "De R$300 mil a R$1 milhão": "300 mil–1 mi",
  "Acima de R$1 milhão": "+1 mi",
  "Não tenho capital para investir": "sem capital",
};

const pct = (n: number, total: number) =>
  total ? `${Math.round((n / total) * 100).toLocaleString("pt-BR")}%` : "0%";

/** Barras horizontais de uma série: rótulo, barra proporcional, número e % do total. */
function HBarChart({
  title,
  tip,
  rows,
  total,
  vazio = "Nenhum lead com estes filtros.",
}: {
  title: string;
  tip: string;
  rows: Contagem[];
  total: number;
  vazio?: string;
}) {
  const max = Math.max(1, ...rows.map((r) => r.leads));
  return (
    <article className="card ads-block lead-chart">
      <div className="card-head">
        <div className="card-title ga4-th">
          {title}
          <Info label={title} text={tip} />
        </div>
        <span className="tag">{rows.length}</span>
      </div>
      <div className="ga4-hbars" role="list" aria-label={title}>
        {rows.length === 0 && <p className="ads-small">{vazio}</p>}
        {rows.map((r) => (
          <div
            className="ga4-hbar lead-hbar"
            key={r.label}
            role="listitem"
            tabIndex={0}
            title={`${r.label}: ${nf.format(r.leads)} ${r.leads === 1 ? "lead" : "leads"} (${pct(r.leads, total)})`}
          >
            <span className="ga4-hbar-name">{r.label}</span>
            <span className="ga4-hbar-track" aria-hidden="true">
              <i style={{ width: `${(r.leads / max) * 100}%` }} />
            </span>
            <strong>
              {nf.format(r.leads)} <small className="ads-small">{pct(r.leads, total)}</small>
            </strong>
          </div>
        ))}
      </div>
    </article>
  );
}

/** Leads por dia, em colunas, com detalhe ao passar o mouse. */
function DayChart({ dias }: { dias: Contagem[] }) {
  const max = Math.max(1, ...dias.map((d) => d.leads));
  const fmt = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  const total = dias.reduce((s, d) => s + d.leads, 0);
  return (
    <article className="card ads-block lead-chart lead-chart-wide">
      <div className="card-head">
        <div>
          <div className="card-title ga4-th">
            Leads por dia
            <Info
              label="Leads por dia"
              text="Envios de formulário por dia (horário de Brasília) no período filtrado. Passe o mouse numa coluna para ver o dia."
            />
          </div>
          <div className="card-sub">
            {nf.format(total)} {total === 1 ? "lead" : "leads"} em {nf.format(dias.length)}{" "}
            {dias.length === 1 ? "dia" : "dias"}
          </div>
        </div>
        <span className="tag">
          PICO: {nf.format(dias.length ? Math.max(...dias.map((d) => d.leads)) : 0)}
        </span>
      </div>
      {dias.length === 0 ? (
        <p className="empty">Nenhum lead com estes filtros.</p>
      ) : (
        <>
          <div className="ga4-chart lead-day-chart" role="list" aria-label="Leads por dia">
            {dias.map((d) => (
              <div
                className="ga4-bar"
                role="listitem"
                tabIndex={0}
                key={d.label}
                aria-label={`${fmt(d.label)}: ${nf.format(d.leads)} leads`}
              >
                <i style={{ height: d.leads ? `${Math.max(6, (d.leads / max) * 100)}%` : "0" }} />
                <span className="ga4-tip" aria-hidden="true">
                  <b>{fmt(d.label)}</b>
                  {nf.format(d.leads)} {d.leads === 1 ? "lead" : "leads"}
                </span>
              </div>
            ))}
          </div>
          <div className="ga4-axis" aria-hidden="true">
            <span>{fmt(dias[0]?.label ?? "")}</span>
            <span>{fmt(dias.at(-1)?.label ?? "")}</span>
          </div>
        </>
      )}
    </article>
  );
}

/** Painel gráfico: tudo responde aos filtros de data e de conversão. */
function GraficosLeads({ leads, de, ate }: { leads: Ga4Lead[]; de: string; ate: string }) {
  const total = leads.length;
  return (
    <div className="lead-charts">
      <DayChart dias={leadsPerDay(leads, de, ate)} />
      <HBarChart
        title="Por filial / landing page"
        tip="Onde o formulário foi enviado. LPs /escritorio/<cidade> aparecem como filial."
        rows={countBy(leads, filialOuPagina)}
        total={total}
      />
      <HBarChart
        title="Por faixa de patrimônio"
        tip="Faixa escolhida no formulário, na ordem das opções. Coletada desde 17/12/2026; antes disso aparece como 'Não informada'."
        rows={countBy(leads, faixaDoLead, ORDEM_FAIXAS)}
        total={total}
      />
      <HBarChart
        title="Conta na XP"
        tip="Resposta do formulário: se a pessoa já tem conta na XP Investimentos."
        rows={countBy(leads, contaDoLead, [
          "Já tem conta XP",
          "Ainda não tem conta",
          "Sem informação",
        ])}
        total={total}
      />
      <HBarChart
        title="Por canal de origem"
        tip={TIP.origemPrincipal}
        rows={countBy(leads, (l) => leadOrigin(l).canal)}
        total={total}
      />
      <HBarChart
        title="Por campanha (utm_campaign)"
        tip="Campanha da UTM no primeiro contato ou na visita da conversão. Sem UTM de campanha aparece como 'Sem utm_campaign'."
        rows={countBy(leads, campanhaDoLead)}
        total={total}
      />
      <HBarChart
        title="Por formulário"
        tip={TIP.formulario}
        rows={countBy(leads, (l) => formName(l.formId))}
        total={total}
      />
    </div>
  );
}

/** Conversões das LPs de filial com a distribuição da faixa de patrimônio. */
function FiliaisCard({ leads }: { leads: Ga4Lead[] }) {
  const filiais = summarizeFiliais(leads);
  const total = filiais.reduce((s, f) => s + f.leads, 0);
  const totaisFaixa = FAIXA_ORDEM.map((fx) => filiais.reduce((s, f) => s + (f.faixas[fx] ?? 0), 0));
  const maxFaixa = Math.max(
    1,
    ...filiais.flatMap((f) => FAIXA_ORDEM.map((fx) => f.faixas[fx] ?? 0)),
  );
  return (
    <article className="card ads-block">
      <div className="card-head">
        <div>
          <div className="card-title ga4-th">
            Filiais: conversões e faixa de patrimônio
            <Info label="Filiais" text={TIP.filiais} />
          </div>
          <div className="card-sub">
            Formulários enviados nas LPs de filial (/escritorio/…), da que mais converteu para a que
            menos, com a faixa de patrimônio e a conta XP informadas.
          </div>
        </div>
        <span className="tag">
          {filiais.length} FILIAIS · {total} LEADS
        </span>
      </div>
      {filiais.length === 0 ? (
        <p className="empty">
          Nenhuma LP de filial converteu no período (com os filtros atuais). Os envios aparecem aqui
          no dia seguinte ao envio.
        </p>
      ) : (
        <div className="table-container ads-scroll">
          <table className="lead-table">
            <thead>
              <tr>
                <th>#</th>
                <Th label="Filial" tip={TIP.pagina} />
                <Th label="Leads" tip={TIP.leads} />
                <Th label="Última conversão" tip={TIP.ultima} />
                <Th label="Patrimônio médio" tip={TIP.patrimonio} />
                {FAIXA_ORDEM.map((fx) => (
                  <th key={fx} className="lead-faixa-th" title={fx}>
                    {FAIXA_CURTA[fx]}
                  </th>
                ))}
                <Th label="Conta XP (tem · não tem)" tip={TIP.conta} />
                <Th label="Origem principal" tip={TIP.origemPrincipal} />
              </tr>
            </thead>
            <tbody>
              {filiais.map((f, i) => (
                <tr key={f.filial}>
                  <td data-label="#">{i + 1}</td>
                  <td data-label="Filial">
                    <strong>{f.filial}</strong>
                    <br />
                    <small className="lead-page">{f.pagina}</small>
                  </td>
                  <td data-label="Leads">
                    <strong>{nf.format(f.leads)}</strong>
                    {f.comFaixa < f.leads && (
                      <small className="ads-small"> ({f.leads - f.comFaixa} sem faixa)</small>
                    )}
                  </td>
                  <td data-label="Última conversão">{f.ultima ? fmtDate(f.ultima) : "—"}</td>
                  <td data-label="Patrimônio médio">
                    {f.patrimonioMedio != null ? (
                      brl.format(f.patrimonioMedio)
                    ) : (
                      <span className="ads-small">Não coletado</span>
                    )}
                  </td>
                  {FAIXA_ORDEM.map((fx) => {
                    const n = f.faixas[fx] ?? 0;
                    return (
                      <td key={fx} data-label={fx} className="lead-faixa">
                        {n > 0 ? (
                          <span
                            className="lead-faixa-cell"
                            style={{ opacity: 0.35 + 0.65 * (n / maxFaixa) }}
                          >
                            {n}
                          </span>
                        ) : (
                          <span className="ads-small">·</span>
                        )}
                      </td>
                    );
                  })}
                  <td data-label="Conta XP (tem · não tem)">
                    {f.comConta} · {f.semConta}
                  </td>
                  <td data-label="Origem principal">{f.canalPrincipal}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td />
                <td>
                  <strong>Total das filiais</strong>
                </td>
                <td>
                  <strong>{nf.format(total)}</strong>
                </td>
                <td />
                <td />
                {totaisFaixa.map((n, i) => (
                  <td key={FAIXA_ORDEM[i]} className="lead-faixa">
                    <strong>{n || "·"}</strong>
                  </td>
                ))}
                <td />
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </article>
  );
}

function LeadsContent({ data, rereadFailed }: { data: Ga4Data; rereadFailed: boolean }) {
  const { period } = resolvePeriod(data);
  const all = data.leads;
  const [form, setForm] = useState("");
  const [soFiliais, setSoFiliais] = useState(false);
  const [grupo, setGrupo] = useState<CanalGrupo | "">("");
  const [ordem, setOrdem] = useState<Ordem>("leads");
  const [preset, setPreset] = useState<PeriodoPreset>("tudo");
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const [filial, setFilial] = useState("");
  const [faixa, setFaixa] = useState("");
  const [conta, setConta] = useState("");
  const [canal, setCanal] = useState("");
  const [campanha, setCampanha] = useState("");

  const hoje = leadDay(new Date().toISOString());
  const range = presetRange(preset, hoje, { de, ate });
  const filtros: LeadFilters = {
    de: range.de,
    ate: range.ate,
    form,
    filial,
    faixa,
    conta,
    grupo,
    canal,
    campanha,
    soFiliais,
  };
  const forms = useMemo(() => [...new Set(all.map((l) => l.formId))].sort(), [all]);
  const filiaisOpc = useMemo(
    () =>
      [...new Set(all.map((l) => l.filial).filter((f): f is string => !!f))].sort((a, b) =>
        a.localeCompare(b, "pt-BR"),
      ),
    [all],
  );
  const canaisOpc = useMemo(() => [...new Set(all.map((l) => leadOrigin(l).canal))].sort(), [all]);
  const campanhasOpc = useMemo(
    () => [...new Set(all.flatMap(campanhasDoLead))].sort((a, b) => a.localeCompare(b, "pt-BR")),
    [all],
  );
  // Até 500 leads: filtrar a cada render é barato e mantém tudo em sincronia.
  const leads = filterLeads(all, filtros);
  const filtrosAtivos = [
    range.de || range.ate,
    form,
    filial,
    faixa,
    conta,
    grupo,
    canal,
    campanha,
    soFiliais,
  ].filter(Boolean).length;
  const limpar = () => {
    setPreset("tudo");
    setDe("");
    setAte("");
    setForm("");
    setFilial("");
    setFaixa("");
    setConta("");
    setGrupo("");
    setCanal("");
    setCampanha("");
    setSoFiliais(false);
  };
  const baixar = () => {
    const blob = new Blob([leadsToCsv(leads)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const sufixo = range.de || range.ate ? `_${range.de || "inicio"}_a_${range.ate || hoje}` : "";
    a.href = url;
    a.download = `leads-investsmart${sufixo}_${hoje}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const resumo = useMemo(() => {
    const rows = summarizeForms(leads);
    return ordem === "recente" ? [...rows].sort((a, b) => b.ultima.localeCompare(a.ultima)) : rows;
  }, [leads, ordem]);
  const maxLeads = Math.max(1, ...resumo.map((r) => r.leads));

  const ultima = leads
    .map((l) => l.quando)
    .sort()
    .at(-1);
  const comCookies = leads.filter((l) => l.comCookies).length;
  const valores = leads.map((l) => l.patrimonioEstimado).filter((v): v is number => v != null);
  const patrimonioMedio = valores.length
    ? Math.round(valores.reduce((a, b) => a + b, 0) / valores.length)
    : null;
  const semFaixa = all.every((l) => !l.faixa);
  const short = periodShort(period);

  const cards: [string, string, string, string][] = [
    ["Leads", nf.format(leads.length), short, TIP.leads],
    [
      "Formulários / LPs com conversão",
      nf.format(resumo.length),
      `${nf.format(new Set(leads.map((l) => l.formId)).size)} formulários`,
      TIP.pagina,
    ],
    ["Última conversão", ultima ? fmtDate(ultima) : "—", "envio mais recente", TIP.ultima],
    [
      "Patrimônio médio informado",
      patrimonioMedio != null ? brl.format(patrimonioMedio) : "Não coletado",
      patrimonioMedio != null
        ? `estimado em ${nf.format(valores.length)} leads`
        : "coletado desde 17/12",
      TIP.patrimonio,
    ],
    [
      "Leads com trajetória completa",
      `${nf.format(comCookies)} de ${nf.format(leads.length)}`,
      "aceitaram cookies",
      TIP.cookies,
    ],
  ];

  return (
    <>
      {rereadFailed && (
        <div className="notice">
          <span>
            <strong>Falha na releitura:</strong> exibindo a última leitura real.
          </span>
          <span className="flag">ÚLTIMA LEITURA</span>
        </div>
      )}
      {!period.completo && period.inicio && (
        <div className="notice stale" role="status">
          <span>
            <strong>Período parcial:</strong> a exportação do GA4 começou em{" "}
            {period.inicio.slice(8, 10)}/{period.inicio.slice(5, 7)}. Os leads abaixo cobrem só{" "}
            {short}; envios anteriores estão apenas no registro de formulários do site.
          </span>
          <span className="flag">{short.toUpperCase()}</span>
        </div>
      )}
      {semFaixa && (
        <div className="notice">
          <span>
            <strong>Faixa de patrimônio:</strong> o site passou a enviar a faixa e a conta XP de
            cada formulário em 17/12/2026. A exportação do GA4 para o BigQuery é diária, então os
            envios aparecem aqui no dia seguinte. Leads anteriores ficam como &quot;Não
            coletado&quot;.
          </span>
          <span className="flag">COLETA DESDE 17/12</span>
        </div>
      )}

      <p className="ga4-lead">
        {periodPhrase(period)}, foram <strong>{nf.format(all.length)}</strong> leads em{" "}
        <strong>{nf.format(summarizeForms(all).length)}</strong> combinações de formulário e página.
      </p>

      <div className="filters lead-filters">
        <div className="filter">
          <label htmlFor="lead-periodo">Data da conversão</label>
          <select
            className="field"
            id="lead-periodo"
            value={preset}
            onChange={(e) => setPreset(e.target.value as PeriodoPreset)}
          >
            <option value="tudo">Todo o período</option>
            <option value="hoje">Hoje</option>
            <option value="ontem">Ontem</option>
            <option value="7d">Últimos 7 dias</option>
            <option value="30d">Últimos 30 dias</option>
            <option value="custom">Escolher datas…</option>
          </select>
        </div>
        {preset === "custom" && (
          <>
            <div className="filter">
              <label htmlFor="lead-de">De</label>
              <input
                className="field"
                id="lead-de"
                type="date"
                value={de}
                max={ate || hoje}
                onChange={(e) => setDe(e.target.value)}
              />
            </div>
            <div className="filter">
              <label htmlFor="lead-ate">Até</label>
              <input
                className="field"
                id="lead-ate"
                type="date"
                value={ate}
                min={de || undefined}
                max={hoje}
                onChange={(e) => setAte(e.target.value)}
              />
            </div>
          </>
        )}
        <div className="filter">
          <label htmlFor="lead-filial">Filial</label>
          <select
            className="field"
            id="lead-filial"
            value={filial}
            onChange={(e) => setFilial(e.target.value)}
          >
            <option value="">Todas as filiais e páginas</option>
            {filiaisOpc.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </div>
        <div className="filter">
          <label htmlFor="lead-faixa">Faixa de patrimônio</label>
          <select
            className="field"
            id="lead-faixa"
            value={faixa}
            onChange={(e) => setFaixa(e.target.value)}
          >
            <option value="">Todas as faixas</option>
            {FAIXA_ORDEM.map((fx) => (
              <option key={fx} value={fx}>
                {fx}
              </option>
            ))}
            <option value="sem-faixa">Sem faixa informada</option>
          </select>
        </div>
        <div className="filter">
          <label htmlFor="lead-conta">Conta XP</label>
          <select
            className="field"
            id="lead-conta"
            value={conta}
            onChange={(e) => setConta(e.target.value)}
          >
            <option value="">Todos</option>
            <option value="sim">Já tem conta XP</option>
            <option value="nao">Ainda não tem conta</option>
            <option value="sem-info">Sem informação</option>
          </select>
        </div>
        <div className="filter">
          <label htmlFor="lead-canal">Canal</label>
          <select
            className="field"
            id="lead-canal"
            value={canal}
            onChange={(e) => setCanal(e.target.value)}
          >
            <option value="">Todos os canais</option>
            {canaisOpc.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div className="filter">
          <label htmlFor="lead-campanha">Campanha (utm_campaign)</label>
          <select
            className="field"
            id="lead-campanha"
            value={campanha}
            onChange={(e) => setCampanha(e.target.value)}
          >
            <option value="">Todas</option>
            {campanhasOpc.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
            <option value="sem-campanha">Sem utm_campaign</option>
          </select>
        </div>
        <div className="filter">
          <label htmlFor="lead-form">Formulário</label>
          <select
            className="field"
            id="lead-form"
            value={form}
            onChange={(e) => setForm(e.target.value)}
          >
            <option value="">Todos os formulários</option>
            {forms.map((f) => (
              <option key={f} value={f}>
                {formName(f)}
              </option>
            ))}
          </select>
        </div>
        <div className="filter">
          <label htmlFor="lead-grupo">Origem</label>
          <select
            className="field"
            id="lead-grupo"
            value={grupo}
            onChange={(e) => setGrupo(e.target.value as CanalGrupo | "")}
          >
            <option value="">Todas as origens</option>
            {(Object.keys(GRUPO_LABEL) as CanalGrupo[]).map((g) => (
              <option key={g} value={g}>
                {GRUPO_LABEL[g]}
              </option>
            ))}
          </select>
        </div>
        <div className="filter">
          <label htmlFor="lead-ordem">Ordenar</label>
          <select
            className="field"
            id="lead-ordem"
            value={ordem}
            onChange={(e) => setOrdem(e.target.value as Ordem)}
          >
            <option value="leads">Mais conversões</option>
            <option value="recente">Conversão mais recente</option>
          </select>
        </div>
        <label className="toggle">
          <input
            type="checkbox"
            checked={soFiliais}
            onChange={(e) => setSoFiliais(e.target.checked)}
          />
          Só LPs de filiais
        </label>
      </div>

      <div className="lead-actions">
        <span className="ads-small">
          {filtrosAtivos > 0
            ? `${nf.format(leads.length)} de ${nf.format(all.length)} leads com ${filtrosAtivos} ${filtrosAtivos === 1 ? "filtro" : "filtros"}`
            : `${nf.format(all.length)} leads, sem filtros`}
          {(range.de || range.ate) &&
            ` · ${range.de ? range.de.split("-").reverse().join("/") : "início"} a ${(range.ate || hoje).split("-").reverse().join("/")}`}
        </span>
        {filtrosAtivos > 0 && (
          <button type="button" className="btn" onClick={limpar}>
            Limpar filtros
          </button>
        )}
        <button
          type="button"
          className="btn lead-download"
          onClick={baixar}
          disabled={leads.length === 0}
          title="Planilha com os leads que aparecem com os filtros atuais. Sem nome, e-mail ou telefone: use o código do envio para achar o lead no WordPress."
        >
          ⬇ Baixar leads (planilha)
        </button>
      </div>

      <div className="kpis lead-kpis">
        {cards.map(([label, value, caption, tip]) => (
          <div className="kpi" key={label}>
            <div className="kpi-label ga4-th">
              {label}
              <Info label={label} text={tip} />
            </div>
            <div className="kpi-value">{value}</div>
            <div className="kpi-caption">{caption}</div>
          </div>
        ))}
      </div>

      <GraficosLeads leads={leads} de={range.de} ate={range.ate || (range.de ? hoje : "")} />

      <FiliaisCard leads={leads} />

      <article className="card ads-block">
        <div className="card-head">
          <div>
            <div className="card-title">Formulários e landing pages que mais converteram</div>
            <div className="card-sub">
              Cada linha é um formulário numa página. Nas LPs de filial, o nome da filial vem do
              endereço.
            </div>
          </div>
          <span className="tag">{resumo.length} COMBINAÇÕES</span>
        </div>
        <div className="table-container ads-scroll">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <Th label="Formulário" tip={TIP.formulario} />
                <Th label="Landing page / filial" tip={TIP.pagina} />
                <Th label="Leads" tip={TIP.leads} />
                <Th label="Última conversão" tip={TIP.ultima} />
                <Th label="Patrimônio médio" tip={TIP.patrimonio} />
                <Th label="Origem principal" tip={TIP.origemPrincipal} />
                <Th label="Pago · UTM · Orgânico · Direto" tip={TIP.mix} />
              </tr>
            </thead>
            <tbody>
              {resumo.length === 0 && (
                <tr>
                  <td className="empty" colSpan={8}>
                    Nenhum lead com estes filtros no período.
                  </td>
                </tr>
              )}
              {resumo.map((r, i) => (
                <tr key={`${r.formId}|${r.pagina}`}>
                  <td data-label="#">{i + 1}</td>
                  <td data-label="Formulário">
                    <strong>{r.formName}</strong>
                  </td>
                  <td data-label="Landing page / filial">
                    {r.filial && <span className="mini-pill hot">Filial {r.filial}</span>}{" "}
                    <small className="lead-page">{r.pagina}</small>
                  </td>
                  <td data-label="Leads">
                    <span className="lead-bar">
                      <i style={{ width: `${(r.leads / maxLeads) * 100}%` }} />
                      <strong>{nf.format(r.leads)}</strong>
                    </span>
                  </td>
                  <td data-label="Última conversão">{fmtDate(r.ultima)}</td>
                  <td data-label="Patrimônio médio">
                    {r.patrimonioMedio != null ? (
                      <>
                        {brl.format(r.patrimonioMedio)}
                        <small className="ads-small"> ({r.comPatrimonio} com faixa)</small>
                      </>
                    ) : (
                      <span className="ads-small">Não coletado</span>
                    )}
                  </td>
                  <td data-label="Origem principal">{r.canalPrincipal}</td>
                  <td data-label="Pago · UTM · Orgânico · Direto">
                    {r.porGrupo.pago} · {r.porGrupo.campanha} · {r.porGrupo.organico} ·{" "}
                    {r.porGrupo.direto}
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
            <div className="card-title">Dados de cada lead</div>
            <div className="card-sub">
              Trajetória de cada lead, do primeiro contato ao envio: canal, campanha (UTM), página
              de entrada e páginas vistas. Sem nome, e-mail ou telefone. A planilha traz estas
              mesmas linhas, para consulta fora do painel.
            </div>
          </div>
          <span className="tag">{leads.length} LEADS</span>
        </div>
        <div className="table-container ads-scroll">
          <table className="lead-table">
            <thead>
              <tr>
                <Th label="Data" tip={TIP.ultima} />
                <Th label="Formulário / página" tip={TIP.pagina} />
                <Th label="Patrimônio / conta XP" tip={TIP.patrimonio} />
                <Th label="Primeiro contato" tip={TIP.primeiro} />
                <Th label="Visita da conversão" tip={TIP.conversao} />
                <Th label="Caminho até o envio" tip={TIP.caminho} />
                <Th label="Visitas" tip={TIP.sessoes} />
                <Th label="Dias" tip={TIP.dias} />
                <Th label="Código" tip={TIP.id} />
              </tr>
            </thead>
            <tbody>
              {leads.length === 0 && (
                <tr>
                  <td className="empty" colSpan={9}>
                    Nenhum lead com estes filtros no período.
                  </td>
                </tr>
              )}
              {[...leads]
                .sort((a, b) => b.quando.localeCompare(a.quando))
                .map((l: Ga4Lead) => (
                  <tr key={l.id + l.quando}>
                    <td data-label="Data">{fmtDate(l.quando)}</td>
                    <td data-label="Formulário / página">
                      <strong>{formName(l.formId)}</strong>
                      {l.filial && (
                        <>
                          <br />
                          <span className="mini-pill hot">Filial {l.filial}</span>
                        </>
                      )}
                      <br />
                      <small className="lead-page">{l.pagina}</small>
                    </td>
                    <td data-label="Patrimônio">
                      {l.faixa ?? <span className="ads-small">Não coletado</span>}
                      {l.contaXp && (
                        <>
                          <br />
                          <small className="ads-small">{l.contaXp}</small>
                        </>
                      )}
                    </td>
                    <td data-label="Primeiro contato">
                      <TouchCell t={l.primeiroContato} vazio="Sem cookies: não registrado" />
                    </td>
                    <td data-label="Visita da conversão">
                      <TouchCell t={l.sessaoConversao} vazio="—" />
                    </td>
                    <td data-label="Caminho até o envio">
                      <Caminho pages={l.caminho} />
                    </td>
                    <td data-label="Visitas">{l.sessoes ?? "—"}</td>
                    <td data-label="Dias">{l.diasAteConverter ?? "—"}</td>
                    <td data-label="Código">
                      <code>{l.id}</code>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </article>
    </>
  );
}

export function LeadsPage({ st, onRetry }: { st: Ga4State; onRetry: () => void }) {
  return (
    <Ga4Shell
      st={st}
      onRetry={onRetry}
      render={(data, rereadFailed) => <LeadsContent data={data} rereadFailed={rereadFailed} />}
    />
  );
}
