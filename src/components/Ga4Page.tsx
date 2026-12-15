import { Button } from "@/components/ui/button";
import {
  type Ga4Data,
  type Ga4Result,
  GA4_NOT_CONFIGURED_MESSAGE,
  GA4_NO_TABLES_MESSAGE,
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
  return <Ga4Content data={result.data} rereadFailed={Boolean(st.error)} />;
}

function Ga4Content({ data, rereadFailed }: { data: Ga4Data; rereadFailed: boolean }) {
  const { totals, days, domains, journey } = data;
  const max = Math.max(1, ...days.map((d) => d.usuarios));
  const cards: [string, number][] = [
    ["Usuários", totals.usuarios],
    ["Sessões", totals.sessoes],
    ["Páginas vistas", totals.pageViews],
    ["Leads (formulário enviado)", totals.leads],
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
      <p className="ga4-lead">
        Nos últimos 30 dias, o site e as landing pages tiveram{" "}
        <strong>{nf.format(totals.usuarios)}</strong> usuários e{" "}
        <strong>{nf.format(totals.leads)}</strong> leads registrados no GA4.
      </p>
      <div className="kpis">
        {cards.map(([label, value]) => (
          <div className="kpi" key={label}>
            <div className="kpi-label">{label}</div>
            <div className="kpi-value">{nf.format(value)}</div>
            <div className="kpi-caption">· 30 dias</div>
          </div>
        ))}
      </div>

      <article className="card ads-block">
        <div className="card-head">
          <div>
            <div className="card-title">Usuários por dia</div>
            <div className="card-sub">
              Passe o cursor ou toque em uma barra para ver sessões e leads do dia.
            </div>
          </div>
          <span className="tag">30 DIAS</span>
        </div>
        <div className="ga4-chart" role="list" aria-label="Usuários por dia nos últimos 30 dias">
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
            <div className="card-title">Comportamento por domínio e landing page</div>
            <div className="card-sub">Até 25 domínios com mais usuários no período.</div>
          </div>
          <span className="tag">{domains.length} DOMÍNIOS</span>
        </div>
        <div className="table-container ads-scroll">
          <table>
            <thead>
              <tr>
                <th>Domínio</th>
                <th>Usuários</th>
                <th>Sessões</th>
                <th>Páginas vistas</th>
                <th>Engajamento médio por usuário</th>
                <th>Leads</th>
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
                  <td data-label="Engajamento médio">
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
            <div className="card-title">Jornada dos leads: por onde entraram</div>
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
                <th>Primeiro domínio</th>
                <th>Tipo de lead</th>
                <th>Leads</th>
                <th>Média de domínios visitados</th>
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
                  <td data-label="Média de domínios">
                    {j.mediaDominios == null ? "Sem dados" : nf1.format(j.mediaDominios)}
                  </td>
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
          <li>Uma LP Lovable só aparece aqui se carregar a tag G-L6M2P9XZVW.</li>
          <li>São exibidos somente números agregados, sem dados individuais de visitantes.</li>
        </ul>
      </details>
    </>
  );
}
