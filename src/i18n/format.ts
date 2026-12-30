import { parseInflacaoTabela } from "../lib/calculos";
import { parseBrazilianNumber } from "../lib/planner";

export type Locale = "pt-BR" | "en";

export const formatNumber = (value: number, locale: Locale) =>
  new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(value);

/**
 * Strict parser for typed numbers in the active language. The two notations
 * are never mixed: guessing could read "1,000" as one instead of a thousand.
 */
export function parseNumber(raw: string, locale: Locale): number | null {
  if (locale === "pt-BR") return parseBrazilianNumber(raw);
  const match = /^([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(%?)$/.exec(
    raw.trim(),
  );
  if (!match) return null;
  const value = Number(match[1].replace(/,/g, ""));
  if (!Number.isFinite(value)) return null;
  return match[2] ? value / 100 : value;
}

const formatRate = (percentage: number, locale: Locale) =>
  `${new Intl.NumberFormat(locale, {
    maximumFractionDigits: 10,
    useGrouping: false,
  }).format(percentage)}%`;

/** Decimal rates (0.035) as an editable list ("3,5%; 4%" or "3.5%; 4%"). */
export const formatRateList = (rates: number[] | undefined, locale: Locale) =>
  rates?.map((rate) => formatRate(rate * 100, locale)).join("; ") ?? "";

/** Rewrites the guide's percentage list, leaving unreadable items untouched. */
export const convertRateList = (text: string, from: Locale, to: Locale) =>
  text.replace(/[^;\n]+/g, (item) => {
    const token = item.trim();
    const value = parseNumber(token.replace(/%$/, ""), from);
    return value === null ? item : item.replace(token, formatRate(value, to));
  });

/** In English a comma only separates items; in Portuguese it may be decimal. */
export const parseDecimalList = (text: string, locale: Locale) =>
  parseInflacaoTabela(locale === "en" ? text.replace(/,/g, " ") : text);

/** Rewrites the dashboard's list when its commas would change meaning. */
export const convertDecimalList = (text: string, from: Locale, to: Locale) =>
  text.includes(",") ? formatRateList(parseDecimalList(text, from), to) : text;
