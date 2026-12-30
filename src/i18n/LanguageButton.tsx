import { useI18n } from ".";

/** Offers the other language, written in that language. */
export function LanguageButton() {
  const { locale, setLocale } = useI18n();
  const other =
    locale === "en"
      ? { locale: "pt-BR" as const, name: "Português" }
      : { locale: "en" as const, name: "English" };
  return (
    <button
      type="button"
      className="language-button"
      lang={other.locale}
      onClick={() => setLocale(other.locale)}
    >
      <span aria-hidden="true">🌐</span> {other.name}
    </button>
  );
}
