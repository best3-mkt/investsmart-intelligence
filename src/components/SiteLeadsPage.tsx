import { type ReactNode, useMemo, useState } from "react";
import { Info, Th } from "@/components/Ga4Page";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { type Ga4Lead, leadOrigin } from "@/lib/leads";
import {
  ASSUNTOS,
  type Barra,
  FAIXA_ORDEM,
  MOTIVO_LABEL,
  PL_ORDEM,
  type Periodo,
  type SiteData,
  type SiteLead,
  type SiteResult,
  SITE_FORMS,
  UF_NOMES,
  contar,
  filtrarLeads,
  filtrarRuido,
  patrimonioMedio,
  periodoRange,
  saoPauloDay,
  serieTemporal,
  siteFormName,
  siteFormShort,
  siteLeadsCsv,
  buscarLeads,
  fmtTelefone,
  whatsappUrl,
} from "@/lib/site-leads";
import { fmtDateTime } from "@/lib/trends-feed";

export interface SiteState {
  result: SiteResult | null;
  error: string | null;
  loading: boolean;
}

const nf = new Intl.NumberFormat("pt-BR");
const brl = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  maximumFractionDigits: 0,
});
const pct = (n: number, total: number) => (total ? `${Math.round((n / total) * 100)}%` : "0%");
const br = (iso: string) => iso.split("-").reverse().join("/");
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const rotuloPonto = (label: string) =>
  label.length === 7
    ? `${MESES[Number(label.slice(5, 7)) - 1]}/${label.slice(2, 4)}`
    : br(label).slice(0, 5);

const FILIAIS = 115735;
const EXPANSAO = 115090;
const CONTATO = 114639;

function StateBox({
  tone,
  title,
  text,
  onRetry,
}: {
  tone: string;
  title: string;
  text: string;
  onRetry?: () => void;
}) {
  return (
    <section className={"system-state " + tone} role="status">
      <div className="system-state-icon" aria-hidden="true">
        {tone === "loading" ? "↻" : "!"}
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

/** Barras horizontais de uma série: rótulo, barra, número e % do total. */
function HBar({
  title,
  tip,
  rows,
  total,
  sub,
  limite,
}: {
  title: string;
  tip: string;
  rows: Barra[];
  total?: number;
  sub?: string;
  limite?: number;
}) {
  const soma = total ?? rows.reduce((s, r) => s + r.n, 0);
  const visiveis = limite ? rows.slice(0, limite) : rows;
  const max = Math.max(1, ...visiveis.map((r) => r.n));
  return (
    <article className="card ads-block lead-chart">
      <div className="card-head">
        <div>
          <div className="card-title ga4-th">
            {title}
            <Info label={title} text={tip} />
          </div>
          {sub && <div className="card-sub">{sub}</div>}
        </div>
        <span className="tag">{nf.format(soma)}</span>
      </div>
      <div className="ga4-hbars" role="list" aria-label={title}>
        {visiveis.length === 0 && <p className="ads-small">Sem leads neste recorte.</p>}
        {visiveis.map((r) => (
          <div
            className="ga4-hbar lead-hbar"
            key={r.label}
            role="listitem"
            tabIndex={0}
            title={`${r.label}: ${nf.format(r.n)} (${pct(r.n, soma)})`}
          >
            <span className="ga4-hbar-name">{r.label}</span>
            <span className="ga4-hbar-track" aria-hidden="true">
              <i style={{ width: `${(r.n / max) * 100}%` }} />
            </span>
            <strong>
              {nf.format(r.n)} <small className="ads-small">{pct(r.n, soma)}</small>
            </strong>
          </div>
        ))}
        {limite && rows.length > limite && (
          <p className="ads-small">+ {rows.length - limite} outros com menos leads.</p>
        )}
      </div>
    </article>
  );
}

/** Colunas ao longo do tempo, com detalhe por formulário ao passar o mouse. */
function TimeChart({
  title,
  tip,
  pontos,
  granularidade,
  detalhe,
  compacto,
}: {
  title: string;
  tip: string;
  pontos: Barra[];
  granularidade: "dia" | "mes";
  detalhe?: (label: string) => string;
  compacto?: boolean;
}) {
  const max = Math.max(1, ...pontos.map((p) => p.n));
  const total = pontos.reduce((s, p) => s + p.n, 0);
  const pico = pontos.reduce<Barra | null>((m, p) => (!m || p.n > m.n ? p : m), null);
  return (
    <article className={"card ads-block lead-chart" + (compacto ? "" : " lead-chart-wide")}>
      <div className="card-head">
        <div>
          <div className="card-title ga4-th">
            {title}
            <Info label={title} text={tip} />
          </div>
          <div className="card-sub">
            {nf.format(total)} leads · por {granularidade === "dia" ? "dia" : "mês"}
            {pico && pico.n > 0 && ` · pico ${nf.format(pico.n)} em ${rotuloPonto(pico.label)}`}
          </div>
        </div>
      </div>
      {pontos.length === 0 ? (
        <p className="empty">Sem leads neste recorte.</p>
      ) : (
        <>
          <div
            className={"ga4-chart lead-day-chart" + (compacto ? " lead-mini-chart" : "")}
            role="list"
            aria-label={title}
          >
            {pontos.map((p) => (
              <div
                className="ga4-bar"
                role="listitem"
                tabIndex={0}
                key={p.label}
                aria-label={`${rotuloPonto(p.label)}: ${nf.format(p.n)} leads`}
              >
                <i style={{ height: p.n ? `${Math.max(4, (p.n / max) * 100)}%` : "0" }} />
                <span className="ga4-tip" aria-hidden="true">
                  <b>{rotuloPonto(p.label)}</b>
                  {nf.format(p.n)} {p.n === 1 ? "lead" : "leads"}
                  {detalhe && p.n > 0 && (
                    <>
                      <br />
                      {detalhe(p.label)}
                    </>
                  )}
                </span>
              </div>
            ))}
          </div>
          <div className="ga4-axis" aria-hidden="true">
            <span>{rotuloPonto(pontos[0]?.label ?? "")}</span>
            <span>{rotuloPonto(pontos.at(-1)?.label ?? "")}</span>
          </div>
        </>
      )}
    </article>
  );
}

function Secao({ titulo, sub, children }: { titulo: string; sub: string; children: ReactNode }) {
  return (
    <section className="lead-secao">
      <div className="lead-secao-head">
        <h2>{titulo}</h2>
        <p>{sub}</p>
      </div>
      <div className="lead-charts">{children}</div>
    </section>
  );
}

function SiteLeadsContent({ data, ga4Leads }: { data: SiteData; ga4Leads: Ga4Lead[] }) {
  const hoje = saoPauloDay(Date.now());
  const [periodo, setPeriodo] = useState<Periodo>("tudo");
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const [form, setForm] = useState<number | null>(null);
  const [filial, setFilial] = useState("");
  const [linhas, setLinhas] = useState(100);
  const [busca, setBusca] = useState("");

  // Liga o envio do site ao GA4 pelo início do lead_ref (desde 15/12/2026).
  const ga4PorRef = useMemo(
    () => new Map(ga4Leads.map((g) => [g.id.toLowerCase(), g])),
    [ga4Leads],
  );
  const ga4De = (l: SiteLead) => (l.ref ? ga4PorRef.get(l.ref) : undefined);
  const filialDe = (l: SiteLead) => l.filial ?? ga4De(l)?.filial ?? null;

  const range = periodoRange(periodo, hoje, { de, ate });
  const filtro = { de: range.de, ate: range.ate, form, filial };
  const leads = filtrarLeads(data.leads, filtro, filialDe);
  const tabela = buscarLeads(leads, busca);
  const ruido = filtrarRuido(data.ruido, filtro);
  const ruidoTotal = ruido.reduce((s, r) => s + r.n, 0);
  const recebidos = leads.length + ruidoTotal;

  const primeiro = data.leads.at(-1)?.dia ?? hoje;
  const filiaisOpc = useMemo(
    () =>
      [...new Set(data.leads.map((l) => filialDe(l)).filter((x): x is string => !!x))].sort(
        (a, b) => a.localeCompare(b, "pt-BR"),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.leads, ga4PorRef],
  );

  const porDia = new Map<string, number>();
  for (const l of leads) porDia.set(l.dia, (porDia.get(l.dia) ?? 0) + 1);
  const serie = serieTemporal(
    [...porDia].map(([dia, n]) => ({ dia, n })),
    range.de || undefined,
    range.ate || (range.de ? hoje : undefined),
  );
  const detalhePonto = (label: string) => {
    const doPonto = leads.filter((l) => l.dia.startsWith(label));
    return contar(doPonto, (l) => siteFormShort(l.form))
      .map((b) => `${b.label}: ${b.n}`)
      .join(" · ");
  };

  const ultimo = leads[0];
  const doForm = (id: number) => leads.filter((l) => l.form === id);
  const filiaisLeads = doForm(FILIAIS);
  const expansao = doForm(EXPANSAO);
  const contato = doForm(CONTATO);
  const pm = patrimonioMedio(filiaisLeads);
  const ufs = new Set(leads.map((l) => l.uf).filter(Boolean)).size;
  const mostra = (id: number) => form === id || (!form && doForm(id).length > 0);

  const desde15 = leads.filter((l) => l.dia >= "2026-12-15");
  const comOrigem = desde15.filter((l) => ga4De(l));
  const origemDe = (l: SiteLead) => {
    const g = ga4De(l);
    return g ? leadOrigin(g) : null;
  };

  const baixar = () => {
    const csv = siteLeadsCsv(leads, (l) => {
      const o = origemDe(l);
      return { filial: filialDe(l), canal: o?.canal ?? null, campanha: o?.campaign ?? null };
    });
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `leads-investsmart_${range.de || primeiro}_a_${range.ate || hoje}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const kpis: [string, string, string, string][] = [
    [
      "Leads válidos",
      nf.format(leads.length),
      range.de ? `${br(range.de)} a ${br(range.ate || hoje)}` : `desde ${br(primeiro)}`,
      "Envios de formulário aceitos depois de tirar duplicados (mesmo e-mail em 24h), robôs e testes.",
    ],
    [
      "Envios recebidos",
      nf.format(recebidos),
      `${pct(leads.length, recebidos)} válidos`,
      "Tudo o que chegou pelos formulários, inclusive robôs e reenvios. Ruído sem filial fica de fora quando há filtro de filial.",
    ],
    [
      "Último lead",
      ultimo ? br(ultimo.dia) : "—",
      ultimo ? siteFormShort(ultimo.form) : "sem leads",
      "Data do envio válido mais recente no recorte.",
    ],
    [
      "Patrimônio médio (filiais)",
      pm.valor != null ? brl.format(pm.valor) : "—",
      `estimado em ${nf.format(pm.n)} leads`,
      "Média pelo ponto médio da faixa escolhida no formulário das LPs de filial. 'Sem capital' fica fora.",
    ],
    [
      "Estados com leads",
      nf.format(ufs),
      "UF do formulário ou do DDD",
      "Estado informado no formulário (expansão) ou, sem ele, o do DDD do telefone.",
    ],
  ];

  const qualidade: Barra[] = [
    { label: "Válidos", n: leads.length },
    ...(["duplicado", "suspeito", "teste"] as const).map((m) => ({
      label: MOTIVO_LABEL[m],
      n: ruido.filter((r) => r.motivo === m).reduce((s, r) => s + r.n, 0),
    })),
  ];

  return (
    <>
      <div className="notice real" role="status">
        <span>
          <strong>Fonte: formulários do site (WordPress)</strong>, desde o 1º envio em{" "}
          {br(primeiro)} · leitura das {fmtDateTime(data.geradoEm)}. Origem e caminho de cada lead
          vêm do GA4 e existem desde 15/12/2026. Inclui nome, e-mail e telefone de cada lead.
        </span>
        <span className="flag">DADOS REAIS</span>
      </div>

      <div className="filters lead-filters">
        <div className="filter">
          <label htmlFor="sl-periodo">Período</label>
          <select
            className="field"
            id="sl-periodo"
            value={periodo}
            onChange={(e) => setPeriodo(e.target.value as Periodo)}
          >
            <option value="tudo">Desde o 1º envio</option>
            <option value="12m">Últimos 12 meses</option>
            <option value="90d">Últimos 90 dias</option>
            <option value="30d">Últimos 30 dias</option>
            <option value="mes">Este mês</option>
            <option value="custom">Escolher datas…</option>
          </select>
        </div>
        {periodo === "custom" && (
          <>
            <div className="filter">
              <label htmlFor="sl-de">De</label>
              <input
                className="field"
                id="sl-de"
                type="date"
                value={de}
                min={primeiro}
                max={ate || hoje}
                onChange={(e) => setDe(e.target.value)}
              />
            </div>
            <div className="filter">
              <label htmlFor="sl-ate">Até</label>
              <input
                className="field"
                id="sl-ate"
                type="date"
                value={ate}
                min={de || primeiro}
                max={hoje}
                onChange={(e) => setAte(e.target.value)}
              />
            </div>
          </>
        )}
        <div className="filter">
          <label htmlFor="sl-form">Formulário</label>
          <select
            className="field"
            id="sl-form"
            value={form ?? ""}
            onChange={(e) => setForm(e.target.value ? Number(e.target.value) : null)}
          >
            <option value="">Todos os formulários</option>
            {SITE_FORMS.map((f) => (
              <option key={f.id} value={f.id}>
                {f.nome}
              </option>
            ))}
          </select>
        </div>
        <div className="filter">
          <label htmlFor="sl-filial">Filial</label>
          <select
            className="field"
            id="sl-filial"
            value={filial}
            onChange={(e) => setFilial(e.target.value)}
          >
            <option value="">Todas</option>
            {filiaisOpc.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </div>
        <div className="filter lead-filter-acao">
          <button
            type="button"
            className="btn lead-download"
            onClick={baixar}
            disabled={!leads.length}
          >
            ⬇ Planilha ({nf.format(leads.length)})
          </button>
        </div>
      </div>

      <div className="kpis lead-kpis">
        {kpis.map(([label, valor, legenda, tip]) => (
          <div className="kpi" key={label}>
            <div className="kpi-label ga4-th">
              {label}
              <Info label={label} text={tip} />
            </div>
            <div className="kpi-value">{valor}</div>
            <div className="kpi-caption">{legenda}</div>
          </div>
        ))}
      </div>

      <Secao
        titulo="Volume e qualidade"
        sub="Quantos leads reais chegam, de qual formulário, e quanto do que chega é descartado."
      >
        <TimeChart
          title="Leads válidos ao longo do tempo"
          tip="Envios válidos por dia (recortes de até 62 dias) ou por mês. Passe o mouse para ver a divisão por formulário."
          pontos={serie.pontos}
          granularidade={serie.granularidade}
          detalhe={detalhePonto}
        />
        <HBar
          title="Leads válidos por formulário"
          tip="Formulário do site que recebeu o envio."
          rows={contar(leads, (l) => siteFormName(l.form))}
        />
        <HBar
          title="Qualidade dos envios recebidos"
          tip="Válidos ficam no painel; duplicados (mesmo e-mail e formulário em menos de 24h), suspeitos (e-mail, nome ou telefone de robô) e testes são descartados."
          rows={qualidade}
          sub={`${nf.format(recebidos)} envios recebidos no recorte`}
        />
      </Secao>

      {mostra(FILIAIS) && (
        <Secao
          titulo="Filiais · Fale com o escritório"
          sub="Formulário das 90 LPs /escritorio/<cidade>: faixa de patrimônio, conta XP e de onde são."
        >
          <HBar
            title="Faixa de patrimônio"
            tip="Faixa escolhida no formulário, na ordem das opções."
            rows={contar(filiaisLeads, (l) => l.faixa, FAIXA_ORDEM)}
          />
          <HBar
            title="Conta na XP"
            tip="Se a pessoa já tem conta na XP Investimentos."
            rows={contar(
              filiaisLeads,
              (l) =>
                l.conta === "sim"
                  ? "Já tem conta XP"
                  : l.conta === "nao"
                    ? "Ainda não tem conta"
                    : null,
              ["Já tem conta XP", "Ainda não tem conta"],
            )}
          />
          <HBar
            title="Por filial"
            tip="Filial da LP onde o formulário foi enviado. O site só passou a registrar a página em 17/12/2026 (antes, desde 15/12, ela vem do GA4); envios anteriores aparecem como 'Não registrada'."
            rows={contar(filiaisLeads, (l) => filialDe(l), undefined, "Não registrada")}
            limite={12}
          />
          <HBar
            title="Estado (pelo DDD)"
            tip="Estado do DDD do telefone informado."
            rows={contar(filiaisLeads, (l) => (l.uf ? `${UF_NOMES[l.uf]} (${l.uf})` : null))}
            limite={10}
          />
        </Secao>
      )}

      {mostra(EXPANSAO) && (
        <Secao
          titulo="Expansão · Abra um escritório"
          sub="Quem quer abrir um escritório: carteira (PL), certificação ANCORD e local."
        >
          <HBar
            title="PL (carteira sob gestão)"
            tip="Faixa de PL informada no formulário, na ordem das opções."
            rows={contar(expansao, (l) => l.pl, PL_ORDEM)}
          />
          <HBar
            title="Certificação ANCORD"
            tip="Resposta do formulário sobre a certificação ANCORD."
            rows={contar(expansao, (l) => l.ancord, ["Sim", "Não"])}
          />
          <HBar
            title="Estado"
            tip="UF digitada no formulário (normalizada); sem ela, a do DDD."
            rows={contar(expansao, (l) => (l.uf ? `${UF_NOMES[l.uf]} (${l.uf})` : null))}
            limite={10}
          />
          <HBar
            title="Cidade"
            tip="Cidade digitada no formulário; textos inválidos ficam como 'Não informado'."
            rows={contar(expansao, (l) => l.cidade)}
            limite={10}
          />
        </Secao>
      )}

      {mostra(CONTATO) && (
        <Secao titulo="Contato" sub="Quem escreve pelo formulário de contato e por quê.">
          <HBar
            title="Já é cliente?"
            tip="Resposta do formulário de contato."
            rows={contar(
              contato,
              (l) =>
                l.cliente === "sim" ? "Já é cliente" : l.cliente === "nao" ? "Não é cliente" : null,
              ["Já é cliente", "Não é cliente"],
            )}
          />
          <HBar
            title="Assunto"
            tip="Assunto escolhido no formulário."
            rows={contar(contato, (l) => l.assunto, ASSUNTOS)}
          />
          <HBar
            title="Aceitou receber marketing"
            tip="Caixa de consentimento de marketing do formulário de contato."
            rows={contar(
              contato,
              (l) => (l.marketing == null ? null : l.marketing ? "Sim" : "Não"),
              ["Sim", "Não"],
            )}
          />
          <HBar
            title="Estado (pelo DDD)"
            tip="Estado do DDD do telefone informado."
            rows={contar(contato, (l) => (l.uf ? `${UF_NOMES[l.uf]} (${l.uf})` : null))}
            limite={10}
          />
        </Secao>
      )}

      <Secao
        titulo="Quem são essas pessoas"
        sub="Todos os formulários do recorte, sem dados de contato."
      >
        <HBar
          title="Estado"
          tip="UF do formulário ou, sem ela, do DDD do telefone."
          rows={contar(leads, (l) => (l.uf ? `${UF_NOMES[l.uf]} (${l.uf})` : null))}
          limite={12}
        />
        <HBar
          title="E-mail pessoal ou corporativo"
          tip="Pessoal = Gmail, Hotmail, Outlook, Yahoo, iCloud, UOL, BOL etc.; corporativo = domínio próprio (empresa)."
          rows={contar(
            leads,
            (l) =>
              l.email === "pessoal" ? "Pessoal" : l.email === "corporativo" ? "Corporativo" : null,
            ["Pessoal", "Corporativo"],
          )}
        />
      </Secao>

      <Secao
        titulo="Origem dos leads (GA4)"
        sub={`Canal e campanha de quem converteu, ligados pelo código do envio. Disponível desde 15/12/2026: ${nf.format(comOrigem.length)} de ${nf.format(desde15.length)} leads do recorte desde então.`}
      >
        <HBar
          title="Canal"
          tip="Primeiro contato (quem aceitou cookies) ou a visita da conversão."
          rows={contar(comOrigem, (l) => origemDe(l)?.canal ?? null)}
        />
        <HBar
          title="Campanha (utm_campaign)"
          tip="Campanha da UTM do link de entrada."
          rows={contar(
            comOrigem,
            (l) => origemDe(l)?.campaign ?? null,
            undefined,
            "Sem utm_campaign",
          )}
        />
      </Secao>

      <article className="card ads-block">
        <div className="card-head">
          <div>
            <div className="card-title">Dados de cada lead</div>
            <div className="card-sub">
              Um envio válido por linha, do mais recente ao mais antigo, com nome, e-mail e
              telefone. Clique no e-mail para escrever ou no ícone para abrir o WhatsApp.
            </div>
          </div>
          <span className="tag">{nf.format(tabela.length)} LEADS</span>
        </div>
        <div className="lead-busca">
          <input
            className="field"
            type="search"
            placeholder="Buscar por nome, e-mail, telefone ou nº do envio"
            value={busca}
            onChange={(e) => {
              setBusca(e.target.value);
              setLinhas(100);
            }}
            aria-label="Buscar lead"
          />
        </div>
        <div className="table-container ads-scroll">
          <table className="lead-table">
            <thead>
              <tr>
                <Th label="Data" tip="Data do envio (horário de Brasília)." />
                <Th label="Lead" tip="Nome, e-mail e telefone informados no formulário." />
                <Th label="Formulário" tip="Formulário e filial, quando houver." />
                <Th label="Patrimônio / PL" tip="Faixa (filiais) ou PL (expansão)." />
                <Th label="Conta XP / ANCORD" tip="Conta XP (filiais) ou ANCORD (expansão)." />
                <Th label="Local" tip="Cidade e UF (formulário ou DDD)." />
                <Th
                  label="Cliente / assunto"
                  tip="Já é cliente e assunto (formulário de contato)."
                />
                <Th label="Origem (GA4)" tip="Canal e campanha, desde 15/12/2026." />
                <Th
                  label="Nº do envio"
                  tip="Número do envio no WordPress (Contato › Formulários de Contato)."
                />
              </tr>
            </thead>
            <tbody>
              {tabela.length === 0 && (
                <tr>
                  <td className="empty" colSpan={9}>
                    {busca ? "Nenhum lead encontrado para esta busca." : "Sem leads neste recorte."}
                  </td>
                </tr>
              )}
              {tabela.slice(0, linhas).map((l) => {
                const o = origemDe(l);
                const f = filialDe(l);
                return (
                  <tr key={l.id}>
                    <td data-label="Data">{br(l.dia)}</td>
                    <td data-label="Lead" className="lead-contato">
                      <strong>{l.nome ?? "—"}</strong>
                      {l.contatoEmail && <a href={`mailto:${l.contatoEmail}`}>{l.contatoEmail}</a>}
                      {l.telefone && (
                        <span>
                          <a href={`tel:+55${l.telefone}`}>{fmtTelefone(l.telefone)}</a>
                          {whatsappUrl(l.telefone) && (
                            <a
                              className="lead-wa"
                              href={whatsappUrl(l.telefone) ?? undefined}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Abrir no WhatsApp"
                            >
                              WhatsApp
                            </a>
                          )}
                        </span>
                      )}
                    </td>
                    <td data-label="Formulário">
                      <strong>{siteFormShort(l.form)}</strong>
                      {f && (
                        <>
                          <br />
                          <span className="mini-pill hot">Filial {f}</span>
                        </>
                      )}
                    </td>
                    <td data-label="Patrimônio / PL">{l.faixa ?? l.pl ?? "—"}</td>
                    <td data-label="Conta XP / ANCORD">
                      {l.conta
                        ? l.conta === "sim"
                          ? "Tem conta XP"
                          : "Sem conta XP"
                        : l.ancord
                          ? `ANCORD: ${l.ancord}`
                          : "—"}
                    </td>
                    <td data-label="Local">
                      {[l.cidade, l.uf].filter(Boolean).join(" / ") || "—"}
                      {l.ufOrigem === "ddd" && <small className="ads-small"> (DDD)</small>}
                    </td>
                    <td data-label="Cliente / assunto">
                      {l.cliente ? (l.cliente === "sim" ? "Cliente" : "Não cliente") : ""}
                      {l.assunto && <small className="ads-small"> · {l.assunto}</small>}
                      {!l.cliente && !l.assunto && "—"}
                    </td>
                    <td data-label="Origem (GA4)">
                      {o ? (
                        <>
                          {o.canal}
                          {o.campaign && <small className="ads-small"> · {o.campaign}</small>}
                        </>
                      ) : (
                        <span className="ads-small">
                          {l.dia >= "2026-12-15" ? "Sem registro" : "Antes do GA4"}
                        </span>
                      )}
                    </td>
                    <td data-label="Nº do envio">
                      <code>{l.id}</code>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {tabela.length > linhas && (
          <div className="lead-actions">
            <button type="button" className="btn" onClick={() => setLinhas((n) => n + 200)}>
              Mostrar mais 200 ({nf.format(tabela.length - linhas)} restantes)
            </button>
          </div>
        )}
      </article>
    </>
  );
}

export function SiteLeadsPage({
  st,
  ga4Leads,
  onRetry,
}: {
  st: SiteState;
  ga4Leads: Ga4Lead[];
  onRetry: () => void;
}) {
  const r = st.result;
  if (!r)
    return st.error ? (
      <StateBox
        tone="error"
        title="Não foi possível ler os formulários do site"
        text={st.error}
        onRetry={onRetry}
      />
    ) : (
      <StateBox
        tone="loading"
        title="Lendo os formulários do site"
        text="Buscando todos os envios desde o primeiro, sem dados de contato."
      />
    );
  if (r.status === "not_configured")
    return (
      <StateBox
        tone="error"
        title="Falta a chave de leitura do site"
        text="Cadastre o segredo WP_LEADS_TOKEN no Lovable com a chave de WordPress › Ferramentas › Painel InvestSmart. Nenhum número é exibido até lá."
        onRetry={onRetry}
      />
    );
  if (r.status === "error")
    return (
      <StateBox
        tone="error"
        title="Não foi possível ler os formulários do site"
        text={r.message}
        onRetry={onRetry}
      />
    );
  return (
    <TooltipProvider delayDuration={120}>
      <SiteLeadsContent data={r.data} ga4Leads={ga4Leads} />
    </TooltipProvider>
  );
}
