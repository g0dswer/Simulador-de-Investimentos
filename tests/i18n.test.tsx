import React from "react";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import App from "../src/App";
import { I18nProvider } from "../src/i18n";
import {
  convertDecimalList,
  convertRateList,
  parseDecimalList,
  parseNumber,
} from "../src/i18n/format";
import { MESSAGES } from "../src/i18n/messages";
import { rodarTestes } from "../src/lib/testCases";

vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  AreaChart: () => <div />,
  Area: () => null,
  PieChart: () => <div />,
  Pie: () => null,
  Cell: () => null,
  CartesianGrid: () => null,
  ReferenceLine: () => null,
  Tooltip: () => null,
  Legend: () => null,
  XAxis: () => null,
  YAxis: () => null,
}));

beforeEach(() => localStorage.clear());
afterEach(cleanup);

const renderApp = () =>
  render(
    <I18nProvider>
      <App />
    </I18nProvider>,
  );
const click = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole("button", { name }));
const input = (name: string) => screen.getByLabelText(name) as HTMLInputElement;

/** Every text as [path, value]; functions are called with sample arguments. */
function texts(node: unknown, path = ""): [string, string][] {
  if (typeof node === "string") return [[path, node]];
  if (typeof node === "function")
    return [[path, String(node(...Array(node.length).fill(2).map(String)))]];
  return Object.entries(node as object).flatMap(([key, value]) =>
    texts(value, path ? `${path}.${key}` : key),
  );
}

describe("dicionários", () => {
  it("não deixa textos iguais nos dois idiomas", () => {
    const en = new Map(texts(MESSAGES.en));
    const same = texts(MESSAGES["pt-BR"])
      .filter(([path, text]) => en.get(path) === text)
      .map(([path]) => path);
    // "Total" is the same word, and "Xa Ym" only differs with real numbers.
    expect(same).toEqual(["app.total"]);
  });

  it("não deixa português no dicionário inglês", () => {
    const portuguese =
      /[ãõçáéíóúâêô]|\b(não|anos?|meses|para|com|valor|aporte|meta|saldo)\b/i;
    expect(
      texts(MESSAGES.en).filter(([, text]) => portuguese.test(text)),
    ).toEqual([]);
  });

  it("não deixa texto em português fora dos dicionários", () => {
    for (const file of [
      "App",
      "AdvancedDashboard",
      "RetirementDashboard",
      "ProjectionChart",
    ]) {
      const source = readFileSync(`src/${file}.tsx`, "utf8");
      expect(source, file).not.toMatch(/[ãõçáéíóúâêôÃÕÇÁÉÍÓÚÂÊÔ]/);
    }
  });

  it("passa os testes embutidos nos dois idiomas", () => {
    for (const locale of ["pt-BR", "en"] as const)
      expect(rodarTestes(locale).filter((test) => !test.passou)).toEqual([]);
  });
});

describe("números por idioma", () => {
  it("lê a vírgula inglesa como milhar e recusa a notação do outro idioma", () => {
    expect(parseNumber("1,000", "en")).toBe(1000);
    expect(parseNumber("1,000.50", "en")).toBe(1000.5);
    expect(parseNumber("1.000", "en")).toBe(1);
    expect(parseNumber("-12.5%", "en")).toBe(-0.125);
    for (const invalid of ["", "1.000,50", "0,05", "1,00", "1,0000", "abc"])
      expect(parseNumber(invalid, "en")).toBeNull();
    expect(parseNumber("1.000,50", "pt-BR")).toBe(1000.5);
  });

  it("converte listas de inflação sem mudar os valores", () => {
    expect(convertRateList("3,5%; 4%\nx", "pt-BR", "en")).toBe("3.5%; 4%\nx");
    expect(convertRateList("3.5%; 4", "en", "pt-BR")).toBe("3,5%; 4%");
    expect(parseDecimalList("4%,5%", "en")).toEqual([0.04, 0.05]);
    const converted = convertDecimalList("0,04, 0,05", "pt-BR", "en");
    expect(parseDecimalList(converted, "en")).toEqual([0.04, 0.05]);
  });
});

describe("botão de idioma", () => {
  it("troca a página, guarda a escolha e volta ao português", () => {
    const first = renderApp();
    click(/English/);
    expect(document.documentElement.lang).toBe("en");
    expect(document.title).toBe(MESSAGES.en.page.title);
    first.unmount();
    renderApp();
    expect(
      screen.getByRole("button", { name: /How much can I save up\?/ }),
    ).toBeTruthy();
    click(/Português/);
    expect(document.documentElement.lang).toBe("pt-BR");
    expect(
      screen.getByRole("button", { name: /Quanto posso juntar\?/ }),
    ).toBeTruthy();
  });

  it("preserva os valores digitados e atualiza separadores e erros", () => {
    renderApp();
    click(/Quanto posso juntar\?/);
    fireEvent.change(input("Quanto você já tem guardado?"), {
      target: { value: "1.500,5" },
    });
    fireEvent.change(input("Quanto consegue guardar por mês?"), {
      target: { value: "abc" },
    });
    click(/English/);
    expect(input("How much have you already saved?").value).toBe("1,500.5");
    expect(screen.getByText("Enter a number, such as 1,000.50.")).toBeTruthy();
    fireEvent.change(input("How much can you save per month?"), {
      target: { value: "1,250" },
    });
    click(/Português/);
    expect(input("Quanto consegue guardar por mês?").value).toBe("1.250");
  });

  it("mantém a simulação aberta ao trocar de idioma", async () => {
    renderApp();
    click(/English/);
    click(/How much can I save up\?/);
    click("Continue");
    click("See my plan");
    const initial = (await screen.findByLabelText(
      "Initial amount",
    )) as HTMLInputElement;
    fireEvent.change(initial, { target: { value: "777" } });
    click(/Português/);
    expect(input("Montante inicial").value).toBe("777");
  });
});
