import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { fmtBRL, fmtPct, mesesParaAnosMeses } from "../lib/calculos";
import type { Locale } from "./format";
import { MESSAGES, type Messages } from "./messages";

export type { Locale, Messages };

const LOCALE_STORAGE_KEY = "simulador_idioma_v1";

function createI18n(locale: Locale, setLocale: (locale: Locale) => void) {
  const compact = new Intl.NumberFormat(locale, {
    notation: "compact",
    maximumFractionDigits: 1,
  });
  const monthsText = (months: number) => mesesParaAnosMeses(months, locale);
  return {
    locale,
    setLocale,
    messages: MESSAGES[locale],
    money: (value: number) => fmtBRL(value, locale),
    percent: (value: number) => fmtPct(value, locale),
    compactNumber: (value: number) => compact.format(value),
    compactMoney: (value: number) =>
      `${locale === "en" ? "R$" : "R$ "}${compact.format(value)}`,
    /** Always spells out the months: "1 ano e 0 meses". */
    monthsText,
    /** Reads naturally inside a sentence: "agora", "1 ano". */
    duration: (months: number) =>
      months === 0
        ? MESSAGES[locale].page.now
        : monthsText(months).replace(/ (?:e 0 meses|and 0 months)$/, ""),
  };
}

// Portuguese is the default when a component renders outside the provider.
const I18nContext = createContext(createI18n("pt-BR", () => {}));

export const useI18n = () => useContext(I18nContext);

function readLocale(): Locale {
  try {
    return localStorage.getItem(LOCALE_STORAGE_KEY) === "en" ? "en" : "pt-BR";
  } catch {
    return "pt-BR";
  }
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState(readLocale);
  useEffect(() => {
    const { title, description } = MESSAGES[locale].page;
    document.documentElement.lang = locale;
    document.title = title;
    document
      .querySelector('meta[name="description"]')
      ?.setAttribute("content", description);
  }, [locale]);
  const value = useMemo(
    () =>
      createI18n(locale, (next) => {
        setLocale(next);
        try {
          localStorage.setItem(LOCALE_STORAGE_KEY, next);
        } catch {
          // The language still changes for this visit.
        }
      }),
    [locale],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}
