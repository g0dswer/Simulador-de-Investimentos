import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ResponsiveContainer,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip as ChartTooltip,
  Legend,
  AreaChart,
  Area,
} from "recharts";
import {
  PoliticaAporte,
  aporteNecessario as coreAporte,
  calcularProjecao as coreProjection,
  inflacaoMensalDoMes,
  taxaNecessaria as coreTaxa,
} from "./lib/calculos";
import { rodarTestes, TestRes } from "./lib/testCases";
import {
  DEFAULT_CONFIG,
  PlannerConfig,
  projectPlan,
  sanitizeConfig,
} from "./lib/planner";
import {
  convertDecimalList,
  formatRateList,
  parseDecimalList,
} from "./i18n/format";
import { type Messages, useI18n } from "./i18n";
import "./advanced-dashboard.css";

// Preserve the original dashboard UI while sharing today's-money semantics with the guide.
type ProjectionInput = Parameters<typeof coreProjection>[0];
function asPlanner(p: ProjectionInput): PlannerConfig {
  return {
    ...DEFAULT_CONFIG,
    goal: "grow",
    compare: false,
    initial: p.montanteInicial,
    monthly: p.aporteMensal,
    target: p.meta,
    years: p.anosLimite,
    rate: p.rentabAnual,
    beginning: p.contribuicaoNoInicio,
    inflationAdjusted: p.usarTaxaReal,
    inflation: p.inflacaoAnual,
    inflationTable: p.inflacaoTabela,
    policy: p.politicaAporte ?? { tipo: "constante" },
  };
}
function calcularProjecao(p: ProjectionInput) {
  const plan = projectPlan(asPlanner(p));
  return {
    dados: plan.monthly === null || plan.overflow ? [] : plan.data,
    mesAlvo: plan.monthTarget,
    taxaMensalNominalConst: Math.pow(1 + p.rentabAnual, 1 / 12) - 1,
    taxaMensalInflacaoMedia:
      plan.data
        .slice(1)
        .reduce(
          (sum, row) =>
            sum +
            inflacaoMensalDoMes(row.mes, p.inflacaoAnual, p.inflacaoTabela),
          0,
        ) / Math.max(1, plan.data.length - 1),
  };
}
function aporteNecessario(p: Parameters<typeof coreAporte>[0]) {
  return projectPlan({
    ...asPlanner({ ...p, aporteMensal: 0, anosLimite: p.anos }),
    goal: "monthly",
  }).monthly;
}
function taxaNecessaria(p: Parameters<typeof coreTaxa>[0]) {
  // Solve against the final displayed balance, including inflation and negative returns.
  const cfg = asPlanner({ ...p, rentabAnual: 0, anosLimite: p.anos });
  const reaches = (rate: number) => {
    const plan = projectPlan({ ...cfg, rate });
    return !plan.overflow && plan.monthly !== null && plan.end.saldo >= p.meta;
  };
  let lo = -0.999999,
    hi = 10;
  if (reaches(lo)) return lo;
  // Find the first safe upper bracket before overflow at extreme rates.
  let upper: number | null = null;
  for (const rate of [0, 0.01, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10]) {
    if (reaches(rate)) {
      upper = rate;
      break;
    }
  }
  if (upper === null) return null;
  hi = upper;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (reaches(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}

type NoticeKey = keyof Messages["advanced"]["notices"];

const MIN_RATE = -0.999999;
const MAX_RATE = 10;
const MAX_MONEY = 1_000_000_000_000;
const TIPOS_APORTE: readonly PoliticaAporte["tipo"][] = [
  "constante",
  "mensal_pct",
  "anual_pct",
  "anual_inflacao",
  "anual_real",
];

function clampFinite(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
) {
  const numericValue = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numericValue)) return fallback;
  return Math.min(max, Math.max(min, numericValue));
}

function safeMoney(value: unknown, fallback: number) {
  return clampFinite(value, fallback, 0, MAX_MONEY);
}

function safeRate(value: unknown, fallback: number) {
  return clampFinite(value, fallback, MIN_RATE, MAX_RATE);
}

function safeWholeNumber(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
) {
  return Math.round(clampFinite(value, fallback, min, max));
}

function safeBoolean(value: unknown, fallback: boolean) {
  return typeof value === "boolean" ? value : fallback;
}

function isTipoAporte(value: unknown): value is PoliticaAporte["tipo"] {
  return (
    typeof value === "string" &&
    TIPOS_APORTE.includes(value as PoliticaAporte["tipo"])
  );
}

function Row({
  children,
  style = {} as React.CSSProperties,
  className,
}: {
  children: React.ReactNode;
  style?: React.CSSProperties;
  className?: string;
}) {
  return (
    <div
      className={className}
      style={{ display: "flex", gap: 12, alignItems: "center", ...style }}
    >
      {children}
    </div>
  );
}

type NumberFieldProps = {
  label: string;
  value: number;
  onChange: (v: number) => void;
  step?: number;
  prefix?: string;
  suffix?: string;
  min?: number;
  max?: number;
};

function NumberField({
  label,
  value,
  onChange,
  step = 1,
  prefix,
  suffix,
  min,
  max,
}: NumberFieldProps) {
  const inputId = `number-field-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  const lowerBound = min ?? Number.NEGATIVE_INFINITY;
  const upperBound = max ?? Number.POSITIVE_INFINITY;

  return (
    <div className="legacy-number-field">
      <label htmlFor={inputId} style={{ fontSize: 13, color: "#475569" }}>
        {label}
      </label>
      <Row className="legacy-number-field-control">
        {prefix && (
          <span
            className="legacy-number-field-prefix"
            style={{ color: "#64748b" }}
          >
            {prefix}
          </span>
        )}
        <input
          id={inputId}
          className="legacy-number-input"
          type="number"
          step={step}
          min={min}
          max={max}
          inputMode="decimal"
          value={Number.isFinite(value) ? value : 0}
          onChange={(e) => {
            const next = Number(e.target.value);
            if (!Number.isFinite(next)) return;
            onChange(Math.min(upperBound, Math.max(lowerBound, next)));
          }}
          style={{ padding: 8, borderRadius: 8, border: "1px solid #e2e8f0" }}
        />
        {suffix && (
          <span
            className="legacy-number-field-suffix"
            style={{ color: "#64748b" }}
          >
            {suffix}
          </span>
        )}
      </Row>
    </div>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="legacy-section-card">
      <div style={{ fontWeight: 600, marginBottom: 8 }}>{title}</div>
      {children}
    </section>
  );
}

export type DashboardSession = {
  planningYears?: number;
  tab?: "planejar" | "sensibilidade" | "dados" | "testes";
};
export default function AdvancedDashboard({
  initialConfig,
  onChange,
  session,
}: {
  initialConfig: PlannerConfig;
  onChange: (config: PlannerConfig) => void;
  session?: DashboardSession;
}) {
  const { locale, messages, money, percent, monthsText } = useI18n();
  const msg = messages.advanced;
  const [seed] = useState(() => {
    const cfg = sanitizeConfig(initialConfig);
    const result = cfg.goal === "monthly" ? projectPlan(cfg) : null;
    return { ...cfg, monthly: result?.monthly ?? cfg.monthly };
  });
  const [notice, setNotice] = useState<NoticeKey | null>(() =>
    initialConfig.goal === "monthly" &&
    projectPlan(initialConfig).monthly === null
      ? "unavailable"
      : null,
  );
  const titleRef = useRef<HTMLElement>(null);
  useEffect(() => {
    titleRef.current?.focus();
  }, []);
  const [montanteInicial, setMontanteInicial] = useState(seed.initial);
  const [aporteMensal, setAporteMensal] = useState(seed.monthly);
  const [rentabAnual, setRentabAnual] = useState(seed.rate);
  const [meta, setMeta] = useState(seed.target);
  const [anosLimite, setAnosLimite] = useState(seed.years);
  const [contribuicaoNoInicio, setContribuicaoNoInicio] = useState(
    seed.beginning,
  );
  const [usarTaxaReal, setUsarTaxaReal] = useState(seed.inflationAdjusted);
  const [inflacaoAnual, setInflacaoAnual] = useState(seed.inflation);
  const [prazoDesejado, setPrazoDesejado] = useState(
    session?.planningYears ?? seed.years,
  );

  const [usaTabelaInflacao, setUsaTabelaInflacao] = useState(
    !!seed.inflationTable?.length,
  );
  const [inflacaoTabelaStr, setInflacaoTabelaStr] = useState(
    formatRateList(seed.inflationTable, locale),
  );
  const inflacaoTabela = useMemo(
    () =>
      parseDecimalList(inflacaoTabelaStr, locale).filter(
        (value) => value > MIN_RATE && value <= MAX_RATE,
      ),
    [inflacaoTabelaStr, locale],
  );

  const tableLocale = useRef(locale);
  useEffect(() => {
    const previous = tableLocale.current;
    if (previous === locale) return;
    tableLocale.current = locale;
    setInflacaoTabelaStr((text) => convertDecimalList(text, previous, locale));
  }, [locale]);

  const [tipoAporte, setTipoAporte] = useState<PoliticaAporte["tipo"]>(
    seed.policy.tipo,
  );
  const [mensalPct, setMensalPct] = useState(
    seed.policy.tipo === "mensal_pct" ? seed.policy.mensalPct : 0,
  );
  const [anualPct, setAnualPct] = useState(
    seed.policy.tipo === "anual_pct" ? seed.policy.anualPct : 0.1,
  );
  const [realExtra, setRealExtra] = useState(
    seed.policy.tipo === "anual_real" ? seed.policy.realExtra : 0.02,
  );

  const politicaAporte: PoliticaAporte =
    tipoAporte === "mensal_pct"
      ? { tipo: "mensal_pct", mensalPct }
      : tipoAporte === "anual_pct"
        ? { tipo: "anual_pct", anualPct }
        : tipoAporte === "anual_inflacao"
          ? { tipo: "anual_inflacao" }
          : tipoAporte === "anual_real"
            ? { tipo: "anual_real", realExtra }
            : { tipo: "constante" };

  const current: PlannerConfig = {
    ...seed,
    goal: "grow",
    compare: false,
    initial: montanteInicial,
    monthly: aporteMensal,
    rate: rentabAnual,
    target: meta,
    years: anosLimite,
    beginning: contribuicaoNoInicio,
    inflationAdjusted: usarTaxaReal,
    inflation: inflacaoAnual,
    inflationTable: usaTabelaInflacao ? inflacaoTabela : undefined,
    policy: politicaAporte,
  };
  const changeRef = useRef(onChange);
  changeRef.current = onChange;
  const signature = JSON.stringify(current);
  useEffect(() => {
    changeRef.current(current);
  }, [signature]);

  const salvarConfig = () => {
    try {
      window.localStorage.setItem(
        "simulador_plano_v3",
        JSON.stringify(current),
      );
      setNotice("saved");
    } catch {
      setNotice("saveFailed");
    }
  };
  const limparConfig = () => {
    try {
      window.localStorage.removeItem("simulador_plano_v3");
      window.localStorage.removeItem("simulador_meta_config_v2");
      setNotice("removed");
    } catch {
      setNotice("removeFailed");
    }
  };

  const inflTabelaOpt = usaTabelaInflacao ? inflacaoTabela : undefined;

  const { dados, mesAlvo, taxaMensalNominalConst, taxaMensalInflacaoMedia } =
    useMemo(
      () =>
        calcularProjecao({
          montanteInicial,
          aporteMensal,
          rentabAnual,
          meta,
          anosLimite,
          contribuicaoNoInicio,
          usarTaxaReal,
          inflacaoAnual,
          inflacaoTabela: inflTabelaOpt,
          politicaAporte,
        }),
      [
        montanteInicial,
        aporteMensal,
        rentabAnual,
        meta,
        anosLimite,
        contribuicaoNoInicio,
        usarTaxaReal,
        inflacaoAnual,
        inflTabelaOpt,
        politicaAporte,
      ],
    );

  const aporteParaPrazo = useMemo(
    () =>
      aporteNecessario({
        montanteInicial,
        rentabAnual,
        anos: prazoDesejado,
        meta,
        contribuicaoNoInicio,
        usarTaxaReal,
        inflacaoAnual,
        inflacaoTabela: inflTabelaOpt,
        politicaAporte,
      }),
    [
      montanteInicial,
      rentabAnual,
      prazoDesejado,
      meta,
      contribuicaoNoInicio,
      usarTaxaReal,
      inflacaoAnual,
      inflTabelaOpt,
      politicaAporte,
    ],
  );

  const taxaParaPrazo = useMemo(
    () =>
      taxaNecessaria({
        montanteInicial,
        aporteMensal,
        anos: prazoDesejado,
        meta,
        contribuicaoNoInicio,
        usarTaxaReal,
        inflacaoAnual,
        inflacaoTabela: inflTabelaOpt,
        politicaAporte,
      }),
    [
      montanteInicial,
      aporteMensal,
      prazoDesejado,
      meta,
      contribuicaoNoInicio,
      usarTaxaReal,
      inflacaoAnual,
      inflTabelaOpt,
      politicaAporte,
    ],
  );

  const sensibilidades = useMemo(() => {
    const variacoesRent = [-0.02, -0.01, 0, 0.01, 0.02];
    const variacoesAporte = [-0.2, -0.1, 0, 0.1, 0.2];
    return variacoesAporte.map((va) =>
      variacoesRent.map((vr) => {
        const r = Math.min(10, Math.max(-0.999999, rentabAnual + vr));
        const a = Math.min(MAX_MONEY, Math.max(0, aporteMensal * (1 + va)));
        const { mesAlvo: ma } = calcularProjecao({
          montanteInicial,
          aporteMensal: a,
          rentabAnual: r,
          meta,
          anosLimite,
          contribuicaoNoInicio,
          usarTaxaReal,
          inflacaoAnual,
          inflacaoTabela: inflTabelaOpt,
          politicaAporte,
        });
        return { va, vr, meses: ma };
      }),
    );
  }, [
    montanteInicial,
    aporteMensal,
    rentabAnual,
    meta,
    anosLimite,
    contribuicaoNoInicio,
    usarTaxaReal,
    inflacaoAnual,
    inflTabelaOpt,
    politicaAporte,
  ]);

  const exportarCSV = () => {
    if (typeof window === "undefined") return;
    const linhas = [
      msg.csvHeader,
      ...dados.map((d) => [
        d.mes,
        d.aporte,
        d.saldo,
        d.contribuicoesAcum,
        d.ganhosAcum,
      ]),
    ];
    const conteudo = linhas.map((l) => l.join(",")).join("\n");
    const blob = new Blob([conteudo], { type: "text/csv;charset=utf-8;" });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = msg.csvFile;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);
  };

  const naoAtingida = msg.beyondLimit;
  const mesesAteMetaTexto =
    mesAlvo !== null ? monthsText(mesAlvo) : naoAtingida;

  const [testeResultados, setTesteResultados] = useState<TestRes[] | null>(
    null,
  );
  useEffect(() => {
    setTesteResultados(rodarTestes(locale));
  }, [locale]);

  const [tab, setTab] = useState<
    "planejar" | "sensibilidade" | "dados" | "testes"
  >(session?.tab ?? "planejar");
  useEffect(() => {
    if (session) {
      session.planningYears = prazoDesejado;
      session.tab = tab;
    }
  }, [prazoDesejado, tab, session]);

  return (
    <div className="legacy-app-shell">
      <header className="legacy-app-header" ref={titleRef} tabIndex={-1}>
        <div style={{ fontSize: 22, fontWeight: 600 }}>{msg.title}</div>
      </header>

      {notice && <div role="status">{msg.notices[notice]}</div>}
      {dados.length === 0 && <div role="alert">{msg.outOfRange}</div>}
      <div className="legacy-app-layout">
        <Section title={msg.parameters}>
          <div className="legacy-parameter-fields">
            <NumberField
              label={msg.initialAmount}
              value={montanteInicial}
              onChange={setMontanteInicial}
              prefix="R$"
              step={100}
              min={0}
              max={MAX_MONEY}
            />
            <NumberField
              label={msg.monthlyContribution}
              value={aporteMensal}
              onChange={setAporteMensal}
              prefix="R$"
              step={50}
              min={0}
              max={MAX_MONEY}
            />

            <div className="legacy-field-group">
              <label
                htmlFor="legacy-policy"
                style={{ fontSize: 13, color: "#475569" }}
              >
                {msg.contributionAdjustment}
              </label>
              <select
                id="legacy-policy"
                className="legacy-field-select"
                value={tipoAporte}
                onChange={(e) =>
                  setTipoAporte(e.target.value as PoliticaAporte["tipo"])
                }
                style={{
                  padding: 8,
                  borderRadius: 8,
                  border: "1px solid #e2e8f0",
                  width: "100%",
                }}
              >
                <option value="constante">{msg.policyConstant}</option>
                <option value="mensal_pct">{msg.policyMonthly}</option>
                <option value="anual_pct">{msg.policyAnnual}</option>
                <option value="anual_inflacao">{msg.policyInflation}</option>
                <option value="anual_real">{msg.policyReal}</option>
              </select>
            </div>

            {tipoAporte === "mensal_pct" && (
              <NumberField
                label={msg.monthlyGrowth}
                value={mensalPct}
                onChange={setMensalPct}
                step={0.001}
                min={MIN_RATE}
                max={MAX_RATE}
                suffix={msg.decimal001}
              />
            )}
            {tipoAporte === "anual_pct" && (
              <NumberField
                label={msg.annualAdjustment}
                value={anualPct}
                onChange={setAnualPct}
                step={0.005}
                min={MIN_RATE}
                max={MAX_RATE}
                suffix={msg.decimal010}
              />
            )}
            {tipoAporte === "anual_real" && (
              <NumberField
                label={msg.annualRealExtra}
                value={realExtra}
                onChange={setRealExtra}
                step={0.005}
                min={MIN_RATE}
                max={MAX_RATE}
                suffix={msg.decimal002}
              />
            )}

            <NumberField
              label={msg.annualReturn}
              value={rentabAnual}
              onChange={setRentabAnual}
              step={0.005}
              min={MIN_RATE}
              max={MAX_RATE}
              suffix={msg.decimal012}
            />
            <NumberField
              label={msg.wealthGoal}
              value={meta}
              onChange={setMeta}
              step={1000}
              min={0}
              max={MAX_MONEY}
              prefix="R$"
            />

            <div className="legacy-field-group legacy-range-field">
              <label style={{ fontSize: 13, color: "#475569" }}>
                {msg.yearLimit}: {anosLimite}
              </label>
              <input
                aria-label={msg.yearLimit}
                type="range"
                min={1}
                max={80}
                step={1}
                value={anosLimite}
                onChange={(e) =>
                  setAnosLimite(
                    safeWholeNumber(e.target.value, anosLimite, 1, 80),
                  )
                }
              />
            </div>

            <Row
              className="legacy-toggle-row"
              style={{ justifyContent: "space-between" }}
            >
              <label style={{ fontSize: 13, color: "#475569" }}>
                {msg.contributeAtBeginning}
              </label>
              <input
                aria-label={msg.contributeAtBeginning}
                type="checkbox"
                checked={contribuicaoNoInicio}
                onChange={(e) => setContribuicaoNoInicio(e.target.checked)}
              />
            </Row>

            <Row
              className="legacy-toggle-row"
              style={{ justifyContent: "space-between" }}
            >
              <label
                title={msg.realRateFormula}
                style={{ fontSize: 13, color: "#475569" }}
              >
                {msg.useRealRate}
              </label>
              <input
                aria-label={msg.useRealRate}
                type="checkbox"
                checked={usarTaxaReal}
                onChange={(e) => setUsarTaxaReal(e.target.checked)}
              />
            </Row>

            <NumberField
              label={msg.defaultInflation}
              value={inflacaoAnual}
              onChange={setInflacaoAnual}
              step={0.005}
              min={MIN_RATE}
              max={MAX_RATE}
              suffix={msg.decimal004}
            />

            <Row
              className="legacy-toggle-row"
              style={{ justifyContent: "space-between" }}
            >
              <label style={{ fontSize: 13, color: "#475569" }}>
                {msg.useInflationTable}
              </label>
              <input
                aria-label={msg.useInflationTable}
                type="checkbox"
                checked={usaTabelaInflacao}
                onChange={(e) => setUsaTabelaInflacao(e.target.checked)}
              />
            </Row>
            {usaTabelaInflacao && (
              <div className="legacy-field-group legacy-inflation-table-field">
                <label style={{ fontSize: 13, color: "#475569" }}>
                  {msg.tableLabel}
                </label>
                <textarea
                  className="legacy-inflation-table-input"
                  value={inflacaoTabelaStr}
                  onChange={(e) => setInflacaoTabelaStr(e.target.value)}
                  placeholder={msg.tablePlaceholder}
                  aria-label={msg.tableInput}
                  style={{
                    minHeight: 90,
                    padding: 8,
                    borderRadius: 8,
                    border: "1px solid #e2e8f0",
                  }}
                />
                <div style={{ fontSize: 12, color: "#64748b" }}>
                  {msg.tableHint}
                </div>
              </div>
            )}

            <div className="legacy-action-row">
              <button
                onClick={salvarConfig}
                style={{
                  padding: "8px 12px",
                  borderRadius: 8,
                  border: "1px solid #cbd5e1",
                  background: "#f8fafc",
                }}
              >
                {msg.saveParameters}
              </button>
              <button
                onClick={limparConfig}
                style={{
                  padding: "8px 12px",
                  borderRadius: 8,
                  border: "1px solid #cbd5e1",
                  background: "#f8fafc",
                }}
              >
                {msg.clearSaved}
              </button>
            </div>
          </div>
        </Section>

        <div className="legacy-content-stack">
          <Section title={msg.summary}>
            <div className="legacy-summary-grid">
              <div>
                <div style={{ fontSize: 13, color: "#475569" }}>
                  {msg.timeToGoal}
                </div>
                <div style={{ fontSize: 24, fontWeight: 700 }}>
                  {mesesAteMetaTexto}
                </div>
                <div style={{ fontSize: 12, color: "#64748b" }}>
                  {msg.analyzedLimit(anosLimite)}
                </div>
              </div>
              <div>
                <div style={{ fontSize: 13, color: "#475569" }}>
                  {msg.finalBalance}
                </div>
                <div style={{ fontSize: 24, fontWeight: 700 }}>
                  {money(dados[dados.length - 1]?.saldo ?? 0)}
                </div>
                <div style={{ fontSize: 12, color: "#64748b" }}>
                  {msg.finalBalanceHint}
                </div>
              </div>
              <div>
                <div style={{ fontSize: 13, color: "#475569" }}>
                  {msg.totalContributions}
                </div>
                <div style={{ fontSize: 24, fontWeight: 700 }}>
                  {money(dados[dados.length - 1]?.contribuicoesAcum ?? 0)}
                </div>
              </div>
              <div>
                <div style={{ fontSize: 13, color: "#475569" }}>
                  {msg.totalGains}
                </div>
                <div style={{ fontSize: 24, fontWeight: 700 }}>
                  {money(dados[dados.length - 1]?.ganhosAcum ?? 0)}
                </div>
              </div>
            </div>
            <div className="legacy-chart-container">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={dados}
                  margin={{ left: 12, right: 24, bottom: 12 }}
                >
                  <defs>
                    <linearGradient id="g1" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#2563eb" stopOpacity={0.6} />
                      <stop
                        offset="95%"
                        stopColor="#2563eb"
                        stopOpacity={0.05}
                      />
                    </linearGradient>
                    <linearGradient id="g2" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.6} />
                      <stop
                        offset="95%"
                        stopColor="#10b981"
                        stopOpacity={0.05}
                      />
                    </linearGradient>
                    <linearGradient id="g3" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.6} />
                      <stop
                        offset="95%"
                        stopColor="#f59e0b"
                        stopOpacity={0.05}
                      />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis
                    dataKey="mes"
                    tickFormatter={(m) =>
                      msg.axisTime(Math.floor(m / 12), m % 12)
                    }
                  />
                  <YAxis
                    tickFormatter={(v) => money(v).replace("R$\u00a0", "R$ ")}
                    width={95}
                  />
                  <ChartTooltip
                    formatter={(v: any, name: any, p: any) => {
                      const ponto = p?.payload as any;
                      const extra =
                        ponto?.aporte !== undefined
                          ? `\n${msg.tooltipContribution(money(ponto.aporte))}`
                          : "";
                      return [`${money(v as number)}${extra}`, name];
                    }}
                    labelFormatter={(m: any) =>
                      msg.tooltipMonth(m, monthsText(m))
                    }
                  />
                  <Legend />
                  <Area
                    type="monotone"
                    dataKey="saldo"
                    name={msg.balance}
                    stroke="#2563eb"
                    fill="url(#g1)"
                    strokeWidth={2}
                  />
                  <Area
                    type="monotone"
                    dataKey="contribuicoesAcum"
                    name={msg.totalContributions}
                    stroke="#10b981"
                    fill="url(#g2)"
                    strokeWidth={2}
                  />
                  <Area
                    type="monotone"
                    dataKey="ganhosAcum"
                    name={msg.totalGains}
                    stroke="#f59e0b"
                    fill="url(#g3)"
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
            <div
              className="legacy-simulation-note"
              style={{ fontSize: 12, color: "#64748b", marginTop: 6 }}
            >
              {usarTaxaReal ? (
                <>
                  {msg.realNote(
                    percent(taxaMensalInflacaoMedia),
                    percent(taxaMensalNominalConst),
                  )}
                </>
              ) : (
                <>{msg.nominalNote(percent(taxaMensalNominalConst))}</>
              )}
            </div>
          </Section>

          <nav className="legacy-tab-list" aria-label={msg.tabList}>
            {(["planejar", "sensibilidade", "dados", "testes"] as const).map(
              (t) => (
                <button
                  key={t}
                  className="legacy-tab-button"
                  onClick={() => setTab(t)}
                  style={{
                    padding: "8px 12px",
                    borderRadius: 8,
                    border: "1px solid #cbd5e1",
                    background: tab === t ? "#e2e8f0" : "#f8fafc",
                  }}
                >
                  {msg.tabs[t]}
                </button>
              ),
            )}
          </nav>

          {tab === "planejar" && (
            <Section title={msg.planByTime}>
              <div className="legacy-planning-grid">
                <div className="legacy-planning-field">
                  <label style={{ fontSize: 13, color: "#475569" }}>
                    {msg.desiredTime}
                  </label>
                  <input
                    aria-label={msg.desiredTimeLabel}
                    className="legacy-range-input"
                    type="range"
                    min={1}
                    max={60}
                    step={1}
                    value={prazoDesejado}
                    onChange={(e) =>
                      setPrazoDesejado(
                        safeWholeNumber(e.target.value, prazoDesejado, 1, 60),
                      )
                    }
                  />
                  <div style={{ fontSize: 12, color: "#64748b" }}>
                    {msg.years(prazoDesejado)}
                  </div>
                </div>
                <div className="legacy-planning-result">
                  <div style={{ fontSize: 13, color: "#475569" }}>
                    {msg.requiredContribution}
                  </div>
                  <div style={{ fontSize: 22, fontWeight: 700 }}>
                    {aporteParaPrazo === null ? "—" : money(aporteParaPrazo)}
                  </div>
                  <div style={{ fontSize: 12, color: "#64748b" }}>
                    {msg.requiredContributionHint}
                  </div>
                </div>
                <div className="legacy-planning-result">
                  <div style={{ fontSize: 13, color: "#475569" }}>
                    {msg.requiredRate}
                  </div>
                  <div style={{ fontSize: 22, fontWeight: 700 }}>
                    {taxaParaPrazo === null ? "—" : percent(taxaParaPrazo)}
                  </div>
                  <div style={{ fontSize: 12, color: "#64748b" }}>
                    {msg.requiredRateHint}
                  </div>
                </div>
              </div>
            </Section>
          )}

          {tab === "sensibilidade" && (
            <Section title={msg.sensitivityTitle}>
              <div
                className="legacy-section-hint"
                style={{ fontSize: 12, color: "#64748b", marginBottom: 8 }}
              >
                {msg.sensitivityHint}
              </div>
              <div className="legacy-table-scroll">
                <table
                  className="legacy-data-table"
                  style={{ borderCollapse: "collapse", width: "100%" }}
                >
                  <thead>
                    <tr>
                      <th
                        style={{
                          border: "1px solid #e2e8f0",
                          padding: 6,
                          textAlign: "left",
                        }}
                      >
                        {msg.baseContribution}
                      </th>
                      {[-0.02, -0.01, 0, 0.01, 0.02].map((vr) => (
                        <th
                          key={vr}
                          style={{
                            border: "1px solid #e2e8f0",
                            padding: 6,
                            textAlign: "center",
                          }}
                        >
                          {msg.perYearRate(
                            (
                              Math.min(
                                10,
                                Math.max(-0.999999, rentabAnual + vr),
                              ) * 100
                            ).toFixed(2),
                          )}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {sensibilidades.map((linha, i) => (
                      <tr key={i}>
                        <td style={{ border: "1px solid #e2e8f0", padding: 6 }}>
                          {money(
                            Math.min(
                              MAX_MONEY,
                              aporteMensal * (1 + [-0.2, -0.1, 0, 0.1, 0.2][i]),
                            ),
                          )}
                        </td>
                        {linha.map((cel, j) => (
                          <td
                            key={j}
                            style={{
                              border: "1px solid #e2e8f0",
                              padding: 6,
                              textAlign: "center",
                            }}
                          >
                            {cel.meses === null
                              ? naoAtingida
                              : monthsText(cel.meses)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>
          )}

          {tab === "dados" && (
            <Section title={msg.dataTitle}>
              <div className="legacy-action-row" style={{ marginBottom: 8 }}>
                <button
                  disabled={dados.length === 0}
                  onClick={exportarCSV}
                  style={{
                    padding: "8px 12px",
                    borderRadius: 8,
                    border: "1px solid #cbd5e1",
                    background: "#f8fafc",
                  }}
                >
                  {msg.exportCsv}
                </button>
              </div>
              <div
                className="legacy-table-scroll legacy-data-table-scroll"
                style={{
                  maxHeight: 300,
                  border: "1px solid #e2e8f0",
                  borderRadius: 8,
                }}
              >
                <table
                  className="legacy-data-table"
                  style={{
                    width: "100%",
                    borderCollapse: "collapse",
                    fontSize: 13,
                  }}
                >
                  <thead
                    style={{ position: "sticky", top: 0, background: "#fff" }}
                  >
                    <tr>
                      <th
                        style={{
                          border: "1px solid #e2e8f0",
                          padding: 6,
                          textAlign: "left",
                        }}
                      >
                        {msg.month}
                      </th>
                      <th
                        style={{
                          border: "1px solid #e2e8f0",
                          padding: 6,
                          textAlign: "left",
                        }}
                      >
                        {msg.monthContribution}
                      </th>
                      <th
                        style={{
                          border: "1px solid #e2e8f0",
                          padding: 6,
                          textAlign: "left",
                        }}
                      >
                        {msg.balance}
                      </th>
                      <th
                        style={{
                          border: "1px solid #e2e8f0",
                          padding: 6,
                          textAlign: "left",
                        }}
                      >
                        {msg.totalContributions}
                      </th>
                      <th
                        style={{
                          border: "1px solid #e2e8f0",
                          padding: 6,
                          textAlign: "left",
                        }}
                      >
                        {msg.totalGains}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {dados.map((d) => (
                      <tr key={d.mes}>
                        <td style={{ border: "1px solid #e2e8f0", padding: 6 }}>
                          {d.mes} ({monthsText(d.mes)})
                        </td>
                        <td style={{ border: "1px solid #e2e8f0", padding: 6 }}>
                          {money(d.aporte)}
                        </td>
                        <td style={{ border: "1px solid #e2e8f0", padding: 6 }}>
                          {money(d.saldo)}
                        </td>
                        <td style={{ border: "1px solid #e2e8f0", padding: 6 }}>
                          {money(d.contribuicoesAcum)}
                        </td>
                        <td style={{ border: "1px solid #e2e8f0", padding: 6 }}>
                          {money(d.ganhosAcum)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>
          )}

          {tab === "testes" && (
            <Section title={msg.testsTitle}>
              <div className="legacy-action-row" style={{ marginBottom: 8 }}>
                <button
                  onClick={() => setTesteResultados(rodarTestes(locale))}
                  style={{
                    padding: "8px 12px",
                    borderRadius: 8,
                    border: "1px solid #cbd5e1",
                    background: "#f8fafc",
                  }}
                >
                  {msg.rerunTests}
                </button>
              </div>
              <div style={{ display: "grid", gap: 6 }}>
                {(testeResultados ?? []).map((t) => (
                  <div
                    key={t.nome}
                    className="legacy-test-result"
                    style={{ background: t.passou ? "#dcfce7" : "#fee2e2" }}
                  >
                    <div
                      className="legacy-test-name"
                      style={{ fontSize: 13, fontWeight: 600 }}
                    >
                      {t.nome}
                    </div>
                    <div
                      className="legacy-test-detail"
                      style={{ fontSize: 12 }}
                    >
                      {t.passou ? "✅" : "❌"} {t.detalhe ?? ""}
                    </div>
                  </div>
                ))}
              </div>
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}
