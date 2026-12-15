import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  type Ga4Data,
  type Ga4Result,
  GA4_NOT_CONFIGURED_MESSAGE,
  GA4_NO_TABLES_MESSAGE,
  campaignLabel,
  originByChannel,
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
    "Pessoas diferentes (navegadores) que visitaram o site ou as LPs nos últimos 30 dias. Só conta quem aceitou cookies.",
  sessoes:
    "Visitas. Uma pessoa pode fazer várias visitas; cada visita termina após 30 min sem atividade.",
  paginas: "Total de páginas abertas em todas as visitas.",
  leads:
    "Formulários do site aceitos (evento generate_lead). Testes ficam de fora. A contagem oficial continua sendo o CRM.",
  porDia:
    "Quantas pessoas visitaram em cada dia. Passe o mouse numa barra para ver sessões e leads do dia.",
  tabelaDominios:
    "Números de cada endereço nos últimos 30 dias, do que teve mais usuários para o que teve menos. Vêm do GA4.",
  dominio: "Endereço onde a visita aconteceu: site principal, LP em subdomínio ou LP na Lovable.",
  engajamento: "Tempo médio, em segundos, com a página aberta e em primeiro plano por pessoa.",
  jornada: "Primeiro endereço que a pessoa visitou nos 30 dias antes de enviar o formulário.",
  tipoLead: "Tipo de formulário informado pelo site no envio (parâmetro lead_type do GA4).",
  leadsPessoas: "Pessoas que enviaram formulário nessa combinação. Cada pessoa conta uma vez.",
  dominiosMedia: "Em quantos endereços diferentes (LP, site) a pessoa passou antes de virar lead.",
  origem:
    "Origem identificada pelos parâmetros do link (gclid, fbclid, UTM) gravados pelo GA4. Não usa dados das plataformas de anúncio. Só inclui quem aceitou cookies; links sem UTM aparecem como direto ou outro site.",
  canalPrimeiro:
    "Como a pessoa chegou pela primeira vez nos 30 dias antes de virar lead (ex.: anúncio do Meta, anúncio do Google, busca, direto).",
  canalConverteu: "Como a pessoa chegou na visita em que enviou o formulário.",
  campanha: "Nome da campanha na UTM do link (utm_campaign), quando existe.",
} as const;

/** Ícone de explicação: abre ao passar o mouse, ao receber foco e ao tocar. */
function Info({ label, text }: { label: string; text: string }) {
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

function Th({ label, tip }: { label: string; tip: string }) {
  return (
    <th>
      <span className="ga4-th">
        {label}
        <Info label={label} text={tip} />
      </span>
    </th>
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
      <Ga4Content data={result.data} rereadFailed={Boolean(st.error)} />
    </TooltipProvider>
  );
}

function Ga4Content({ data, rereadFailed }: { data: Ga4Data; rereadFailed: boolean }) {
  const { totals, days, domains, journey, origins } = data;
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
      <p className="ga4-lead">
        Nos últimos 30 dias, o site e as landing pages tiveram{" "}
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
            <div className="kpi-caption">· 30 dias</div>
          </div>
        ))}
      </div>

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
          <li>Uma LP Lovable só aparece aqui se carregar a tag G-L6M2P9XZVW.</li>
          <li>São exibidos somente números agregados, sem dados individuais de visitantes.</li>
        </ul>
      </details>
    </>
  );
}
