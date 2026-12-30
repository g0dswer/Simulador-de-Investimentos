import {
  lazy,
  Suspense,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { parseInflacaoTabela } from "./lib/calculos";
import {
  convertRateList,
  formatNumber,
  formatRateList,
  parseNumber,
  type Locale,
} from "./i18n/format";
import { type Messages, useI18n } from "./i18n";
import { LanguageButton } from "./i18n/LanguageButton";
import {
  DEFAULT_CONFIG,
  Goal,
  PlannerConfig,
  projectPlan,
  sanitizeConfig,
} from "./lib/planner";

const STORAGE_KEY = "simulador_plano_v3";
import type { DashboardSession } from "./AdvancedDashboard";

const ProjectionChart = lazy(() => import("./ProjectionChart"));
const AdvancedDashboard = lazy(() => import("./AdvancedDashboard"));
const RetirementDashboard = lazy(() => import("./RetirementDashboard"));
type NoticeKey = keyof Messages["app"]["notices"];
const goals: { id: Goal; icon: string }[] = [
  { id: "grow", icon: "↗" },
  { id: "monthly", icon: "◎" },
  { id: "time", icon: "◷" },
];

function readSaved(): { config: PlannerConfig; notice: NoticeKey | null } {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const config = sanitizeConfig(JSON.parse(saved));
      return {
        config: config.compare ? { ...config, rate: 0.06 } : config,
        notice: "recovered",
      };
    }
    const legacy = localStorage.getItem("simulador_meta_config_v2");
    if (legacy) {
      const old = JSON.parse(legacy);
      if (!old || typeof old !== "object")
        return {
          config: DEFAULT_CONFIG,
          notice: "legacyFailed",
        };
      return {
        config: sanitizeConfig({
          goal: "time",
          initial: old.montanteInicial,
          monthly: old.aporteMensal,
          target: old.meta,
          years: old.anosLimite,
          rate: old.rentabAnual,
          compare: false,
          inflationAdjusted: old.usarTaxaReal,
          inflation: old.inflacaoAnual,
          beginning: old.contribuicaoNoInicio,
          policy:
            old.tipoAporte === "mensal_pct"
              ? { tipo: "mensal_pct", mensalPct: old.mensalPct }
              : old.tipoAporte === "anual_pct"
                ? { tipo: "anual_pct", anualPct: old.anualPct }
                : old.tipoAporte === "anual_real"
                  ? { tipo: "anual_real", realExtra: old.realExtra }
                  : { tipo: old.tipoAporte ?? "constante" },
          inflationTable: old.usaTabelaInflacao
            ? parseInflacaoTabela(old.inflacaoTabelaStr)
            : undefined,
        }),
        notice: "legacyRecovered",
      };
    }
  } catch {
    return {
      config: DEFAULT_CONFIG,
      notice: "readFailed",
    };
  }
  return { config: DEFAULT_CONFIG, notice: null };
}

type FieldError = "number" | "range" | "integer";
type FieldProps = {
  label: string;
  value: number;
  onChange: (value: number) => void;
  onError: (id: string, error: boolean) => void;
  unit?: string;
  hint?: string;
  min?: number;
  max?: number;
  integer?: boolean;
};
function Field({
  label,
  value,
  onChange,
  onError,
  unit = "R$",
  hint,
  min = 0,
  max = 1e12,
  integer = false,
}: FieldProps) {
  const id = useId();
  const { locale, messages } = useI18n();
  const msg = messages.app;
  const format = (n: number, target: Locale = locale) =>
    formatNumber(n, target);
  const [draft, setDraft] = useState(format(value));
  const [error, setError] = useState<FieldError | null>(null);
  const lastValue = useRef(value);
  useEffect(() => {
    if (lastValue.current !== value) {
      lastValue.current = value;
      setDraft(format(value));
      setError(null);
      onError(id, false);
    }
  }, [value]);
  useEffect(() => () => onError(id, false), []);
  const parse = (text: string, target: Locale = locale) =>
    unit.startsWith("%")
      ? parseNumber(text.trim().replace(/%$/, ""), target)
      : text.includes("%")
        ? null
        : parseNumber(text, target);
  const change = (text: string) => {
    setDraft(text);
    const n = parse(text);
    const problem: FieldError | null =
      n === null
        ? "number"
        : n < min || n > max
          ? "range"
          : integer && !Number.isInteger(n)
            ? "integer"
            : null;
    setError(problem);
    onError(id, !!problem);
    if (!problem && n !== null) {
      lastValue.current = n;
      onChange(n);
    }
  };
  // Separators swap between languages ("1.000" is a thousand in Portuguese and
  // one in English), so the text on screen is rewritten when the locale changes.
  const lastLocale = useRef(locale);
  useEffect(() => {
    const previous = lastLocale.current;
    if (previous === locale) return;
    lastLocale.current = locale;
    if (!error) {
      setDraft(format(value));
      return;
    }
    const typed = parse(draft, previous);
    if (typed === null) change(draft);
    else setDraft(format(typed));
  }, [locale]);
  const errorText =
    error === "number"
      ? msg.errorNumber
      : error === "range"
        ? msg.errorRange(format(min), format(max))
        : error === "integer"
          ? msg.errorInteger
          : "";
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className={`input-wrap ${error ? "invalid" : ""}`}>
        {unit === "R$" && <span aria-hidden="true">R$</span>}
        <input
          id={id}
          inputMode={integer ? "numeric" : "decimal"}
          type="text"
          value={draft}
          aria-invalid={!!error}
          aria-describedby={`${id}-help`}
          onChange={(e) => change(e.target.value)}
          onBlur={() => {
            if (!error) setDraft(format(value));
          }}
        />
        {unit !== "R$" && <span>{unit}</span>}
      </div>
      <small id={`${id}-help`} className={error ? "error" : ""}>
        {errorText || hint}
      </small>
    </div>
  );
}

export default function App() {
  const { locale, messages, money, percent, duration } = useI18n();
  const msg = messages.app;
  const [loaded] = useState(readSaved);
  const [config, setConfig] = useState<PlannerConfig>(loaded.config);
  const [step, setStep] = useState(0);
  const dashboardSession = useRef<DashboardSession>({});
  const [retirementOpened, setRetirementOpened] = useState(false);
  const [resultView, setResultView] = useState<
    "dashboard" | "summary" | "retirement"
  >("dashboard");
  const [initialReset, setInitialReset] = useState(0);
  const [notice, setNotice] = useState<NoticeKey | null>(loaded.notice);
  const [submitted, setSubmitted] = useState<PlannerConfig | null>(null);
  const [experiment, setExperiment] = useState<
    "more" | "longer" | "lower" | null
  >(null);
  const [tableText, setTableText] = useState(
    formatRateList(config.inflationTable, locale),
  );
  const [useTable, setUseTable] = useState(!!config.inflationTable?.length);
  const tableLocale = useRef(locale);
  useEffect(() => {
    const previous = tableLocale.current;
    if (previous === locale) return;
    tableLocale.current = locale;
    setTableText((text) => convertRateList(text, previous, locale));
  }, [locale]);
  const errors = useRef(new Set<string>());
  const heading = useRef<HTMLHeadingElement>(null);
  const previousStep = useRef(step);
  useEffect(() => {
    if (previousStep.current !== step) {
      heading.current?.focus();
      previousStep.current = step;
    }
  }, [step]);
  const onError = (id: string, invalid: boolean) => {
    if (invalid) errors.current.add(id);
    else errors.current.delete(id);
  };
  const update = <K extends keyof PlannerConfig>(
    key: K,
    value: PlannerConfig[K],
  ) => setConfig((c) => ({ ...c, [key]: value }));
  const tableValues = tableText
    .split(/[;\n]+/)
    .filter((s) => s.trim())
    .map((s) => parseNumber(s.trim().replace(/%$/, ""), locale));
  const tableError =
    useTable &&
    (!tableValues.length ||
      tableValues.length > 80 ||
      tableValues.some((n) => n === null || n <= -100 || n > 1000));
  const next = () => {
    if (errors.current.size || (step === 2 && tableError)) {
      const invalid = document.querySelector<HTMLElement>(
        '[aria-invalid="true"]',
      );
      const details = invalid?.closest("details");
      if (details) details.open = true;
      invalid?.focus();
      return;
    }
    if (step === 2) {
      const ready = {
        ...config,
        inflationTable: useTable ? tableValues.map((n) => n! / 100) : undefined,
      };
      setConfig(ready);
      setSubmitted(ready);
      dashboardSession.current = {};
      setExperiment(null);
      setResultView("dashboard");
      setStep(3);
    } else setStep(step + 1);
  };
  const active = useMemo(() => {
    if (!submitted) return null;
    if (experiment === "more")
      return { ...submitted, monthly: Math.min(1e12, submitted.monthly + 100) };
    if (experiment === "longer")
      return { ...submitted, years: Math.min(80, submitted.years + 2) };
    if (experiment === "lower")
      return {
        ...submitted,
        rate: Math.max(-0.99, submitted.rate - 0.02),
        compare: false,
      };
    return submitted;
  }, [submitted, experiment]);
  const baseline = useMemo(
    () => (submitted ? projectPlan(submitted) : null),
    [submitted],
  );
  const result = useMemo(() => (active ? projectPlan(active) : null), [active]);
  const scenarios = useMemo(
    () =>
      submitted?.compare
        ? [0.04, 0.06, 0.08].map((rate) => ({
            rate,
            result: projectPlan({ ...submitted, rate }),
          }))
        : [],
    [submitted],
  );
  const field = (
    key: "initial" | "monthly" | "target" | "years" | "rate" | "inflation",
    label: string,
    extra: Partial<FieldProps> = {},
  ) => (
    <Field
      key={key === "initial" ? `initial-${initialReset}` : key}
      label={label}
      value={config[key]}
      onChange={(v) => update(key, v)}
      onError={onError}
      {...extra}
    />
  );
  const save = () => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(submitted ?? config));
      setNotice("saved");
    } catch {
      setNotice("saveFailed");
    }
  };
  const clear = () => {
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem("simulador_meta_config_v2");
      setNotice("removed");
    } catch {
      setNotice("removeFailed");
    }
  };
  const basis = (active ?? config).inflationAdjusted
    ? msg.basisReal
    : msg.basisNominal;

  const headline =
    result && active
      ? result.overflow || result.monthly === null
        ? msg.headlineUnavailable
        : active.goal === "grow"
          ? msg.headlineGrow(money(result.end.saldo))
          : active.goal === "monthly"
            ? msg.headlineMonthly(money(result.monthly))
            : result.monthTarget === 0
              ? msg.headlineReached
              : result.monthTarget === null
                ? msg.headlineNotReached(active.years)
                : msg.headlineTime(duration(result.monthTarget))
      : "";
  const validResult = !!result && !result.overflow && result.monthly !== null;

  return (
    <div
      className={`app-shell ${step === 3 && resultView !== "summary" ? "dashboard-page" : ""}`}
    >
      <a href="#main" className="skip-link">
        {msg.skipLink}
      </a>
      <header className="site-header">
        <a className="brand" href="#main" aria-label={msg.brandLabel}>
          <span className="brand-mark" aria-hidden="true">
            ↗
          </span>
          <span>
            {msg.brandLead} <strong>{msg.brandStrong}</strong>
            <small>{msg.brandTagline}</small>
          </span>
        </a>
        <div className="header-tools">
          <span className="header-note">
            <span className="status-dot" />
            {msg.headerNote}
          </span>
          <LanguageButton />
        </div>
      </header>
      <main id="main">
        <div className="intro">
          <span className="eyebrow">{msg.introEyebrow}</span>
          <h1>
            {msg.introTitleStart}
            <br />
            {msg.introTitleMiddle} <em>{msg.introTitleEnd}</em>
          </h1>
          <p>
            {msg.introTextStart}
            <br className="desktop-only" /> {msg.introTextEnd}
          </p>
        </div>
        {step === 3 && (
          <nav className="result-view-nav" aria-label={msg.viewNav}>
            <button
              className={resultView === "dashboard" ? "primary" : "secondary"}
              aria-pressed={resultView === "dashboard"}
              onClick={() => setResultView("dashboard")}
            >
              {msg.fullDashboard}
            </button>
            <button
              className={resultView === "retirement" ? "primary" : "secondary"}
              aria-pressed={resultView === "retirement"}
              onClick={() => {
                setRetirementOpened(true);
                setResultView("retirement");
              }}
            >
              {msg.retirement}
            </button>
            <button
              className={resultView === "summary" ? "primary" : "secondary"}
              aria-pressed={resultView === "summary"}
              onClick={() => setResultView("summary")}
            >
              {msg.guidedSummary}
            </button>
            <button className="text-button" onClick={() => setStep(1)}>
              {msg.backToQuestions}
            </button>
          </nav>
        )}
        <div className="workspace">
          <aside className="journey">
            <span className="eyebrow">{msg.journeyEyebrow}</span>
            <ol>
              {[
                msg.journeyQuestion,
                msg.journeyStart,
                msg.journeyAssumptions,
              ].map((label, index) => (
                <li
                  key={label}
                  className={
                    step === index ? "current" : step > index ? "complete" : ""
                  }
                  aria-current={step === index ? "step" : undefined}
                >
                  <span>{step > index ? "✓" : `0${index + 1}`}</span>
                  <div>
                    {label}
                    <small>
                      {
                        [
                          msg.discover,
                          msg.journeyStartHint,
                          msg.journeyAssumptionsHint,
                        ][index]
                      }
                    </small>
                  </div>
                </li>
              ))}
            </ol>
            <div className="journey-note">
              <span className="sprout" aria-hidden="true">
                ✳
              </span>
              <h3>{msg.smallStepsTitle}</h3>
              <p>{msg.smallStepsText}</p>
            </div>
            <p className="privacy-note">{msg.privacyNote}</p>
          </aside>
          <div className="main-column">
            {notice && (
              <div className="notice" role="status">
                {msg.notices[notice]}
                <button
                  type="button"
                  aria-label={msg.closeNotice}
                  onClick={() => setNotice(null)}
                >
                  ×
                </button>
              </div>
            )}
            {step < 3 ? (
              <section className="panel wizard-panel">
                <div className="panel-top">
                  <span className="eyebrow">{msg.stepOf(step + 1)}</span>
                  <span className="step-dots" aria-hidden="true">
                    {[0, 1, 2].map((n) => (
                      <i key={n} className={step >= n ? "on" : ""} />
                    ))}
                  </span>
                </div>
                <h2 ref={heading} tabIndex={-1}>
                  {[msg.discover, msg.shapePlan, msg.clearEstimate][step]}
                </h2>
                <p className="section-intro">
                  {
                    [
                      msg.chooseQuestion,
                      msg.goals[config.goal].title,
                      msg.assumptionsIntro,
                    ][step]
                  }
                </p>
                {step === 0 ? (
                  <div className="goal-list">
                    {goals.map((g) => (
                      <button
                        key={g.id}
                        className="goal-card"
                        onClick={() => {
                          setConfig((c) => ({
                            ...c,
                            goal: g.id,
                            years:
                              g.id === "time"
                                ? c.goal === "time"
                                  ? c.years
                                  : 50
                                : c.goal === "time"
                                  ? 10
                                  : c.years,
                          }));
                          setStep(1);
                        }}
                      >
                        <span className="goal-icon" aria-hidden="true">
                          {g.icon}
                        </span>
                        <span>
                          <strong>{msg.goals[g.id].title}</strong>
                          <small>{msg.goals[g.id].description}</small>
                        </span>
                        <span className="arrow" aria-hidden="true">
                          →
                        </span>
                      </button>
                    ))}
                    <p className="quiet-note">{msg.exploreFreely}</p>
                  </div>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      next();
                    }}
                    noValidate
                  >
                    {step === 1 && (
                      <div className="fields-grid">
                        <div>
                          {field("initial", msg.initialLabel, {
                            hint: msg.initialHint,
                          })}
                          <button
                            type="button"
                            className="text-button zero-button"
                            onClick={() => {
                              update("initial", 0);
                              setInitialReset((n) => n + 1);
                            }}
                          >
                            {msg.noSavings}
                          </button>
                        </div>
                        {config.goal !== "monthly" &&
                          field("monthly", msg.monthlyLabel, {
                            hint: msg.monthlyHint,
                          })}
                        {config.goal !== "grow" &&
                          field("target", msg.targetLabel, {
                            min: 0.01,
                            hint: msg.targetHint,
                          })}
                        {config.goal !== "time" &&
                          field(
                            "years",
                            config.goal === "monthly"
                              ? msg.yearsToGoal
                              : msg.yearsSaving,
                            {
                              unit: msg.yearsUnit,
                              min: 1,
                              max: 80,
                              integer: true,
                              hint: msg.yearsHint,
                            },
                          )}
                        <div className="helper-box full-width">
                          <span aria-hidden="true">↳</span>
                          <p>{msg.estimateHelp}</p>
                        </div>
                      </div>
                    )}
                    {step === 2 && (
                      <div className="assumptions">
                        <fieldset className="choice-group">
                          <legend>{msg.rateQuestion}</legend>
                          <label
                            className={`radio-card ${config.compare ? "selected" : ""}`}
                          >
                            <input
                              type="radio"
                              name="rate-mode"
                              checked={config.compare}
                              onChange={() =>
                                setConfig((c) => ({
                                  ...c,
                                  compare: true,
                                  rate: 0.06,
                                }))
                              }
                            />
                            <span>
                              <strong>{msg.compareScenarios}</strong>
                              <small>{msg.compareHint}</small>
                            </span>
                          </label>
                          <label
                            className={`radio-card ${!config.compare ? "selected" : ""}`}
                          >
                            <input
                              type="radio"
                              name="rate-mode"
                              checked={!config.compare}
                              onChange={() => update("compare", false)}
                            />
                            <span>
                              <strong>{msg.customRate}</strong>
                              <small>{msg.customRateHint}</small>
                            </span>
                          </label>
                        </fieldset>
                        {!config.compare && (
                          <Field
                            label={msg.rateLabel}
                            value={config.rate * 100}
                            onChange={(v) => update("rate", v / 100)}
                            unit={msg.perYearUnit}
                            min={-99}
                            max={1000}
                            onError={onError}
                            hint={msg.rateHint}
                          />
                        )}
                        <p className="quiet-note">{msg.scenarioDisclaimer}</p>
                        <details className="advanced">
                          <summary>
                            {msg.adjustAssumptions} <span>{msg.optional}</span>
                          </summary>
                          <div className="advanced-content">
                            <label className="check-card">
                              <input
                                type="checkbox"
                                checked={config.inflationAdjusted}
                                onChange={(e) =>
                                  update("inflationAdjusted", e.target.checked)
                                }
                              />
                              <span>
                                <strong>{msg.pricesMayRise}</strong>
                                <small>{msg.pricesMayRiseHint}</small>
                              </span>
                            </label>
                            <Field
                              label={msg.inflationLabel}
                              value={config.inflation * 100}
                              onChange={(v) => update("inflation", v / 100)}
                              unit={msg.perYearUnit}
                              min={-99}
                              max={1000}
                              onError={onError}
                              hint={msg.inflationHint}
                            />
                            <div className="field">
                              <label htmlFor="deposit-policy">
                                {msg.policyLabel}
                              </label>
                              <select
                                id="deposit-policy"
                                value={config.policy.tipo}
                                onChange={(e) => {
                                  const tipo = e.target
                                    .value as PlannerConfig["policy"]["tipo"];
                                  update(
                                    "policy",
                                    tipo === "mensal_pct"
                                      ? { tipo, mensalPct: 0.01 }
                                      : tipo === "anual_pct"
                                        ? { tipo, anualPct: 0.05 }
                                        : tipo === "anual_real"
                                          ? { tipo, realExtra: 0.02 }
                                          : { tipo },
                                  );
                                }}
                              >
                                {Object.entries(msg.policies).map(
                                  ([id, label]) => (
                                    <option value={id} key={id}>
                                      {label}
                                    </option>
                                  ),
                                )}
                              </select>
                              <small>{msg.policyHint}</small>
                            </div>
                            {config.policy.tipo === "mensal_pct" && (
                              <Field
                                label={msg.monthlyIncreaseLabel}
                                value={config.policy.mensalPct * 100}
                                onChange={(v) =>
                                  update("policy", {
                                    tipo: "mensal_pct",
                                    mensalPct: v / 100,
                                  })
                                }
                                unit={msg.perMonthUnit}
                                min={-99}
                                max={100}
                                onError={onError}
                              />
                            )}
                            {config.policy.tipo === "anual_pct" && (
                              <Field
                                label={msg.annualIncreaseLabel}
                                value={config.policy.anualPct * 100}
                                onChange={(v) =>
                                  update("policy", {
                                    tipo: "anual_pct",
                                    anualPct: v / 100,
                                  })
                                }
                                unit={msg.perYearUnit}
                                min={-99}
                                max={100}
                                onError={onError}
                              />
                            )}
                            {config.policy.tipo === "anual_real" && (
                              <Field
                                label={msg.extraIncreaseLabel}
                                value={config.policy.realExtra * 100}
                                onChange={(v) =>
                                  update("policy", {
                                    tipo: "anual_real",
                                    realExtra: v / 100,
                                  })
                                }
                                unit={msg.perYearUnit}
                                min={-99}
                                max={100}
                                onError={onError}
                              />
                            )}
                            <label className="check-card">
                              <input
                                type="checkbox"
                                checked={config.beginning}
                                onChange={(e) =>
                                  update("beginning", e.target.checked)
                                }
                              />
                              <span>
                                <strong>{msg.depositAtBeginning}</strong>
                                <small>{msg.depositAtBeginningHint}</small>
                              </span>
                            </label>
                            {config.goal === "time" &&
                              field("years", msg.maxYearsLabel, {
                                unit: msg.yearsUnit,
                                min: 1,
                                max: 80,
                                integer: true,
                                hint: msg.maxYearsHint,
                              })}
                            <label className="check-card">
                              <input
                                type="checkbox"
                                checked={useTable}
                                onChange={(e) => setUseTable(e.target.checked)}
                              />
                              <span>
                                <strong>{msg.useTable}</strong>
                                <small>{msg.useTableHint}</small>
                              </span>
                            </label>
                            {useTable && (
                              <div className="field">
                                <label htmlFor="inflation-table">
                                  {msg.tableLabel}
                                </label>
                                <textarea
                                  id="inflation-table"
                                  value={tableText}
                                  onChange={(e) => setTableText(e.target.value)}
                                  placeholder={msg.tablePlaceholder}
                                  aria-invalid={!!tableError}
                                  aria-describedby="table-help"
                                />
                                <small
                                  id="table-help"
                                  className={tableError ? "error" : ""}
                                >
                                  {tableError ? msg.tableError : msg.tableHint}
                                </small>
                              </div>
                            )}
                          </div>
                        </details>
                        <div className="hypothesis-summary">
                          <strong>{msg.summaryTitle}</strong>
                          <p>
                            {msg.summary(
                              config.compare ? null : percent(config.rate),
                              config.inflationAdjusted,
                              msg.policies[config.policy.tipo],
                              config.beginning,
                            )}
                          </p>
                        </div>
                      </div>
                    )}
                    <div className="form-actions">
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => setStep(step - 1)}
                      >
                        ← {msg.back}
                      </button>
                      <button type="submit" className="primary">
                        {step === 1 ? msg.continue : msg.seePlan}{" "}
                        <span aria-hidden="true">→</span>
                      </button>
                    </div>
                  </form>
                )}
              </section>
            ) : resultView === "retirement" ? null : resultView ===
                "dashboard" && submitted ? (
              <Suspense
                fallback={
                  <section className="panel" role="status">
                    {msg.openingDashboard}
                  </section>
                }
              >
                <AdvancedDashboard
                  initialConfig={submitted}
                  session={dashboardSession.current}
                  onChange={(updated) => {
                    setSubmitted(updated);
                    setConfig(updated);
                    setExperiment(null);
                    setUseTable(!!updated.inflationTable?.length);
                    setTableText(
                      formatRateList(updated.inflationTable, locale),
                    );
                  }}
                />
              </Suspense>
            ) : (
              result &&
              active &&
              baseline &&
              submitted && (
                <div className="results">
                  <section className="result-hero">
                    <div className="panel-top">
                      <span className="eyebrow">{msg.planEyebrow}</span>
                      <span className="result-badge">{basis}</span>
                    </div>
                    <h2 ref={heading} tabIndex={-1}>
                      {headline}
                    </h2>
                    <p>
                      {active.goal === "grow"
                        ? msg.introGrow(
                            active.years,
                            money(active.initial),
                            money(active.monthly),
                          )
                        : active.goal === "monthly"
                          ? msg.introMonthly(
                              money(active.target),
                              active.years,
                              money(active.initial),
                            )
                          : msg.introTime(
                              money(active.target),
                              money(active.initial),
                              money(active.monthly),
                            )}
                    </p>
                    {active.inflationAdjusted && <p>{msg.realValuesNote}</p>}
                    <div className="hero-foot">
                      <span>
                        {msg.assumptionLine(
                          percent(active.rate),
                          msg.policies[active.policy.tipo],
                        )}
                      </span>
                      <button
                        className="text-button"
                        onClick={() => {
                          setConfig(submitted);
                          setStep(1);
                        }}
                      >
                        {msg.editPlan} ↗
                      </button>
                    </div>
                  </section>
                  {!validResult ? (
                    <div className="notice" role="alert">
                      {result.overflow ? msg.overflow : msg.noMonthlyValue}
                      {experiment && (
                        <button
                          className="text-button"
                          onClick={() => setExperiment(null)}
                        >
                          {msg.backToOriginal}
                        </button>
                      )}
                    </div>
                  ) : (
                    <>
                      <section className="panel evolution">
                        <div className="section-heading">
                          <div>
                            <span className="eyebrow">
                              {msg.evolutionEyebrow}
                            </span>
                            <h3>{msg.evolutionTitle}</h3>
                          </div>
                          <span className="period-label">
                            {result.end.mes === 0
                              ? msg.today
                              : msg.until(duration(result.end.mes))}
                          </span>
                        </div>
                        <div className="metrics">
                          <div>
                            <span>
                              <i className="dot deposit" />
                              {msg.deposited}
                            </span>
                            <strong>
                              {money(result.end.contribuicoesAcum)}
                            </strong>
                            <small>
                              {active.inflationAdjusted
                                ? msg.initialPlusDepositsReal
                                : msg.initialPlusDeposits}
                            </small>
                          </div>
                          <div>
                            <span>
                              <i className="dot earnings" />
                              {result.end.ganhosAcum < 0
                                ? msg.estimatedLoss
                                : msg.estimatedReturn}
                            </span>
                            <strong>{money(result.end.ganhosAcum)}</strong>
                            <small>
                              {active.inflationAdjusted
                                ? msg.changeBeyondInflation
                                : msg.changeBeyondDeposits}
                            </small>
                          </div>
                          <div>
                            <span>{msg.estimatedTotal}</span>
                            <strong>{money(result.end.saldo)}</strong>
                            <small>{msg.sameTimeFrame}</small>
                          </div>
                        </div>
                        <div
                          className="chart"
                          role="img"
                          aria-label={msg.chartLabel(
                            duration(result.end.mes),
                            money(result.end.saldo),
                            money(result.end.contribuicoesAcum),
                            money(result.end.ganhosAcum),
                            basis,
                          )}
                        >
                          <Suspense
                            fallback={
                              <p className="quiet-note">{msg.preparingChart}</p>
                            }
                          >
                            <ProjectionChart
                              data={result.data}
                              target={
                                active.goal === "grow"
                                  ? undefined
                                  : active.target
                              }
                            />
                          </Suspense>
                        </div>
                        <p className="quiet-note">{msg.estimateNote(basis)}</p>
                      </section>
                      <section className="panel">
                        <span className="eyebrow">{msg.exploreEyebrow}</span>
                        <h3>{msg.exploreTitle}</h3>
                        <p className="section-intro">{msg.exploreText}</p>
                        <div className="experiment-buttons">
                          {submitted.goal !== "monthly" && (
                            <button
                              aria-pressed={experiment === "more"}
                              onClick={() =>
                                setExperiment(
                                  experiment === "more" ? null : "more",
                                )
                              }
                              disabled={submitted.monthly >= 1e12}
                            >
                              {msg.more100}
                            </button>
                          )}
                          <button
                            aria-pressed={experiment === "longer"}
                            disabled={submitted.years >= 80}
                            onClick={() =>
                              setExperiment(
                                experiment === "longer" ? null : "longer",
                              )
                            }
                          >
                            {submitted.goal === "time"
                              ? msg.explore2Years
                              : msg.wait2Years}
                          </button>
                          <button
                            aria-pressed={experiment === "lower"}
                            onClick={() =>
                              setExperiment(
                                experiment === "lower" ? null : "lower",
                              )
                            }
                          >
                            {msg.lowerReturn(
                              percent(Math.max(-0.99, submitted.rate - 0.02)),
                            )}
                          </button>
                        </div>
                        <div className="experiment-feedback" role="status">
                          {!experiment
                            ? msg.chooseChange
                            : active.goal === "monthly"
                              ? msg.feedbackMonthly(
                                  money(baseline.monthly ?? 0),
                                  money(result.monthly ?? 0),
                                )
                              : active.goal === "time"
                                ? msg.feedbackTime(
                                    baseline.monthTarget === null
                                      ? msg.notReachedIn(submitted.years)
                                      : duration(baseline.monthTarget),
                                    result.monthTarget === null
                                      ? msg.notReachedIn(active.years)
                                      : duration(result.monthTarget),
                                  )
                                : msg.feedbackGrow(
                                    money(baseline.end.saldo),
                                    submitted.years,
                                    money(result.end.saldo),
                                    active.years,
                                    money(
                                      Math.abs(
                                        result.end.saldo - baseline.end.saldo,
                                      ),
                                    ),
                                    result.end.saldo >= baseline.end.saldo,
                                  )}
                        </div>
                        {experiment && (
                          <button
                            className="text-button"
                            onClick={() => setExperiment(null)}
                          >
                            {msg.backToOriginal}
                          </button>
                        )}
                      </section>
                    </>
                  )}
                  {scenarios.length > 0 && (
                    <section className="panel">
                      <span className="eyebrow">{msg.scenariosEyebrow}</span>
                      <h3>{msg.scenariosTitle}</h3>
                      <p className="section-intro">{msg.scenariosText}</p>
                      <div className="scenario-grid">
                        {scenarios.map(({ rate, result: scenario }) => (
                          <div
                            key={rate}
                            className={`scenario ${rate === 0.06 ? "central" : ""}`}
                          >
                            <span>
                              {rate === 0.06
                                ? msg.originalAssumption
                                : rate < 0.06
                                  ? msg.lowerReturnTag
                                  : msg.higherReturnTag}
                            </span>
                            <h4>
                              {percent(rate)} <small>{msg.perYear}</small>
                            </h4>
                            <strong>
                              {scenario.overflow || scenario.monthly === null
                                ? msg.outOfRange
                                : submitted.goal === "time"
                                  ? scenario.monthTarget === null
                                    ? msg.goalNotReached
                                    : duration(scenario.monthTarget)
                                  : money(
                                      submitted.goal === "monthly"
                                        ? scenario.monthly
                                        : scenario.end.saldo,
                                    )}
                            </strong>
                            <p>
                              {submitted.goal === "monthly"
                                ? msg.scenarioMonthly(submitted.years)
                                : submitted.goal === "time"
                                  ? msg.scenarioTime(submitted.years)
                                  : msg.scenarioGrow(submitted.years)}
                            </p>
                          </div>
                        ))}
                      </div>
                      <p className="quiet-note">
                        {submitted.inflationAdjusted
                          ? msg.scenariosReal
                          : msg.scenariosNominal}
                      </p>
                    </section>
                  )}
                  <section className="panel details-panel">
                    <details>
                      <summary>{msg.calculationDetails}</summary>
                      <div className="details-body">
                        <h3>{msg.assumptionsTitle}</h3>
                        <ul>
                          <li>{msg.constantReturn(percent(active.rate))}</li>
                          <li>
                            {active.inflationAdjusted
                              ? msg.realDetail
                              : msg.nominalDetail}
                          </li>
                          <li>
                            {active.inflationTable?.length
                              ? msg.inflationTableDetail(
                                  active.inflationTable.map(percent).join("; "),
                                )
                              : msg.inflationDetail(percent(active.inflation))}
                          </li>
                          <li>
                            {msg.policies[active.policy.tipo]}.{" "}
                            {active.policy.tipo === "mensal_pct"
                              ? msg.policyRate.mensal_pct(
                                  percent(active.policy.mensalPct),
                                )
                              : active.policy.tipo === "anual_pct"
                                ? msg.policyRate.anual_pct(
                                    percent(active.policy.anualPct),
                                  )
                                : active.policy.tipo === "anual_real"
                                  ? msg.policyRate.anual_real(
                                      percent(active.policy.realExtra),
                                    )
                                  : ""}{" "}
                            {msg.annualIncreases}
                          </li>
                          <li>{msg.depositTiming(active.beginning)}</li>
                          <li>{msg.noCosts}</li>
                        </ul>
                        {validResult && (
                          <div
                            className="table-scroll"
                            tabIndex={0}
                            role="region"
                            aria-label={msg.tableRegion}
                          >
                            <table>
                              <caption>{msg.tableCaption(basis)}</caption>
                              <thead>
                                <tr>
                                  <th scope="col">{msg.moment}</th>
                                  <th scope="col">{msg.youPutIn}</th>
                                  <th scope="col">{msg.earnings}</th>
                                  <th scope="col">{msg.total}</th>
                                </tr>
                              </thead>
                              <tbody>
                                {result.data
                                  .filter(
                                    (d) =>
                                      d.mes % 12 === 0 ||
                                      d.mes === result.end.mes,
                                  )
                                  .map((d) => (
                                    <tr key={d.mes}>
                                      <th scope="row">{duration(d.mes)}</th>
                                      <td>{money(d.contribuicoesAcum)}</td>
                                      <td>{money(d.ganhosAcum)}</td>
                                      <td>{money(d.saldo)}</td>
                                    </tr>
                                  ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    </details>
                  </section>
                  <div className="result-actions">
                    <button className="primary" onClick={save}>
                      {msg.saveHere} <span aria-hidden="true">↓</span>
                    </button>
                    <button className="secondary" onClick={() => setStep(0)}>
                      {msg.anotherQuestion}
                    </button>
                    <button className="text-button" onClick={clear}>
                      {msg.removeSaved}
                    </button>
                  </div>
                  <p className="quiet-note">{msg.saveNote}</p>
                </div>
              )
            )}
          </div>
        </div>
        {step === 3 && retirementOpened && submitted && (
          <div hidden={resultView !== "retirement"}>
            <Suspense
              fallback={
                <section className="panel" role="status">
                  {msg.openingRetirement}
                </section>
              }
            >
              <RetirementDashboard initialConfig={submitted} />
            </Suspense>
          </div>
        )}
        <section className="learning-strip">
          <div>
            <span>01</span>
            <h3>{msg.learnStartTitle}</h3>
            <p>{msg.learnStartText}</p>
          </div>
          <div>
            <span>02</span>
            <h3>{msg.learnTimeTitle}</h3>
            <p>{msg.learnTimeText}</p>
          </div>
          <div>
            <span>03</span>
            <h3>{msg.learnUnderstandTitle}</h3>
            <p>{msg.learnUnderstandText}</p>
          </div>
        </section>
      </main>
      <footer>
        <span>
          {msg.brandLead} {msg.brandStrong} <span aria-hidden="true">↗</span>
        </span>
        <p>
          {msg.footerPurpose}
          <br />
          {msg.footerDisclaimer}
        </p>
        <a
          href="https://github.com/g0dswer/Simulador-de-Investimentos"
          target="_blank"
          rel="noreferrer"
        >
          {msg.aboutProject} ↗
        </a>
      </footer>
    </div>
  );
}
