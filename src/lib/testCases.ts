import {
  aporteNecessario,
  anosParaMeses,
  calcularProjecao,
  mesesParaAnosMeses,
  parseInflacaoTabela,
  taxaNecessaria,
  approxEq
} from "./calculos";
import type { Locale } from "../i18n/format";
import { MESSAGES } from "../i18n/messages";

export type TestRes = { nome: string; passou: boolean; detalhe?: string };

export function rodarTestes(locale: Locale = "pt-BR"): TestRes[] {
  const { nomes, pontos } = MESSAGES[locale].builtInTests;
  const [zeroMeses, trezeMeses] = [0, 13].map((n) => mesesParaAnosMeses(n, locale));
  const T: TestRes[] = [];

  T.push({ nome: nomes.zeroMonths, passou: zeroMeses === (locale === "en" ? "0 months" : "0 meses"), detalhe: zeroMeses });
  T.push({ nome: nomes.thirteenMonths, passou: trezeMeses === (locale === "en" ? "1 year and 1 month" : "1 ano e 1 mês"), detalhe: trezeMeses });
  const tabelaParsed = parseInflacaoTabela("0,04, 0,05, 0,035, 0,04");
  T.push({
    nome: nomes.inflationTable,
    passou: tabelaParsed.length === 4 && tabelaParsed.every((valor, index) => approxEq(valor, [0.04, 0.05, 0.035, 0.04][index])),
    detalhe: tabelaParsed.join(", ")
  });
  T.push({ nome: nomes.yearsToMonths, passou: anosParaMeses(0) === 0, detalhe: String(anosParaMeses(0)) });

  const p1 = calcularProjecao({
    montanteInicial: 0,
    aporteMensal: 100,
    rentabAnual: 0,
    meta: 1200,
    anosLimite: 2,
    contribuicaoNoInicio: true,
    usarTaxaReal: false,
    inflacaoAnual: 0
  });
  T.push({ nome: nomes.noInterestBeginning, passou: p1.mesAlvo === 12, detalhe: String(p1.mesAlvo) });

  const p2 = calcularProjecao({
    montanteInicial: 0,
    aporteMensal: 100,
    rentabAnual: 0,
    meta: 1200,
    anosLimite: 2,
    contribuicaoNoInicio: false,
    usarTaxaReal: false,
    inflacaoAnual: 0
  });
  T.push({ nome: nomes.noInterestEnd, passou: p2.mesAlvo === 12, detalhe: String(p2.mesAlvo) });

  const aNec = aporteNecessario({
    montanteInicial: 0,
    rentabAnual: 0,
    anos: 10,
    meta: 12000,
    contribuicaoNoInicio: true,
    usarTaxaReal: false,
    inflacaoAnual: 0
  });
  T.push({
    nome: nomes.requiredContribution,
    passou: aNec !== null && approxEq(aNec, 100),
    detalhe: aNec === null ? "null" : aNec.toFixed(4)
  });

  const tNec = taxaNecessaria({
    montanteInicial: 0,
    aporteMensal: 100,
    anos: 10,
    meta: 12000,
    contribuicaoNoInicio: true,
    usarTaxaReal: false,
    inflacaoAnual: 0
  });
  T.push({
    nome: nomes.requiredRate,
    passou: tNec !== null && Math.abs(tNec) < 1e-4,
    detalhe: tNec === null ? "null" : tNec.toExponential(2)
  });

  const rentAA = 0.12;
  const r = Math.pow(1 + rentAA, 1 / 12) - 1;
  const n = 240;
  const A = 1000;
  const P = 10000;
  const sim = calcularProjecao({
    montanteInicial: P,
    aporteMensal: A,
    rentabAnual: rentAA,
    meta: 1e12,
    anosLimite: n / 12,
    contribuicaoNoInicio: true,
    usarTaxaReal: false,
    inflacaoAnual: 0
  });
  const vfInicial = P * Math.pow(1 + r, n);
  const fatorFim = (Math.pow(1 + r, n) - 1) / r;
  const vfAportes = A * fatorFim * (1 + r);
  const esperado = vfInicial + vfAportes;
  const passou = approxEq(sim.dados[n].saldo, esperado, 1e-9);
  T.push({
    nome: nomes.closedForm,
    passou,
    detalhe: `${sim.dados[n].saldo.toFixed(2)} vs ${esperado.toFixed(2)}`
  });

  const p3 = calcularProjecao({
    montanteInicial: 0,
    aporteMensal: 10,
    rentabAnual: 0.02,
    meta: 1_000_000,
    anosLimite: 1,
    contribuicaoNoInicio: true,
    usarTaxaReal: false,
    inflacaoAnual: 0
  });
  T.push({ nome: nomes.goalNotReached, passou: p3.mesAlvo === null });

  const gMensal = 0.01;
  const n12 = 12;
  const base = 100;
  const simVar1 = calcularProjecao({
    montanteInicial: 0,
    aporteMensal: base,
    rentabAnual: 0,
    meta: 1e12,
    anosLimite: n12 / 12,
    contribuicaoNoInicio: false,
    usarTaxaReal: false,
    inflacaoAnual: 0,
    politicaAporte: { tipo: "mensal_pct", mensalPct: gMensal }
  });
  const somaGeom = base * ((Math.pow(1 + gMensal, n12) - 1) / gMensal);
  T.push({
    nome: nomes.monthlyGrowth,
    passou: approxEq(simVar1.dados[n12].saldo, somaGeom, 1e-9),
    detalhe: `${simVar1.dados[n12].saldo.toFixed(2)} vs ${somaGeom.toFixed(2)}`
  });

  const simVar2 = calcularProjecao({
    montanteInicial: 0,
    aporteMensal: 100,
    rentabAnual: 0,
    meta: 1e12,
    anosLimite: 2,
    contribuicaoNoInicio: false,
    usarTaxaReal: false,
    inflacaoAnual: 0,
    politicaAporte: { tipo: "anual_pct", anualPct: 0.1 }
  });
  const esperado2 = 11 * 100 + 110 + 11 * 110 + 121;
  T.push({
    nome: nomes.annualAdjustment,
    passou: approxEq(simVar2.dados[24].saldo, esperado2, 1e-9),
    detalhe: `${simVar2.dados[24].saldo.toFixed(2)} vs ${esperado2.toFixed(2)}`
  });

  const simVar3 = calcularProjecao({
    montanteInicial: 0,
    aporteMensal: 100,
    rentabAnual: 0,
    meta: 1e12,
    anosLimite: 2,
    contribuicaoNoInicio: false,
    usarTaxaReal: false,
    inflacaoAnual: 0,
    inflacaoTabela: [0.1, 0.0],
    politicaAporte: { tipo: "anual_inflacao" }
  });
  const esperado3 = 11 * 100 + 110 + 11 * 110 + 110;
  T.push({
    nome: nomes.tableAdjustment,
    passou: approxEq(simVar3.dados[24].saldo, esperado3, 1e-9),
    detalhe: `${simVar3.dados[24].saldo.toFixed(2)} vs ${esperado3.toFixed(2)}`
  });

  const simVar4 = calcularProjecao({
    montanteInicial: 10000,
    aporteMensal: 0,
    rentabAnual: 0.12,
    meta: 1e12,
    anosLimite: 1,
    contribuicaoNoInicio: false,
    usarTaxaReal: true,
    inflacaoAnual: 0,
    inflacaoTabela: [0.12]
  });
  T.push({
    nome: nomes.realRate,
    passou: approxEq(simVar4.dados[12].saldo, 10000, 1e-6),
    detalhe: `${simVar4.dados[12].saldo.toFixed(2)} vs 10000.00`
  });

  const tNecReal = taxaNecessaria({
    montanteInicial: 10000,
    aporteMensal: 0,
    anos: 1,
    meta: 10000,
    contribuicaoNoInicio: false,
    usarTaxaReal: true,
    inflacaoAnual: 0.12
  });
  T.push({
    nome: nomes.requiredRealRate,
    passou: tNecReal !== null && approxEq(tNecReal, 0.12, 1e-7),
    detalhe: tNecReal === null ? "null" : tNecReal.toFixed(8)
  });

  const pZero = calcularProjecao({
    montanteInicial: 100,
    aporteMensal: 50,
    rentabAnual: 0,
    meta: 1000,
    anosLimite: 0,
    contribuicaoNoInicio: true,
    usarTaxaReal: false,
    inflacaoAnual: 0
  });
  T.push({
    nome: nomes.zeroHorizon,
    passou: anosParaMeses(0) === 0 && pZero.dados.length === 1 && pZero.dados[0].saldo === 100,
    detalhe: pontos(pZero.dados.length)
  });

  const simVar5 = calcularProjecao({
    montanteInicial: 0,
    aporteMensal: 100,
    rentabAnual: 0,
    meta: 1e9,
    anosLimite: 2,
    contribuicaoNoInicio: false,
    usarTaxaReal: false,
    inflacaoAnual: 0,
    politicaAporte: { tipo: "anual_pct", anualPct: 0.1 }
  });
  const ap11 = simVar5.dados[11].aporte;
  const ap12 = simVar5.dados[12].aporte;
  T.push({
    nome: nomes.adjustmentMonth,
    passou: approxEq(ap11, 100) && approxEq(ap12, 110),
    detalhe: `${ap11.toFixed(2)} -> ${ap12.toFixed(2)}`
  });

  const simVar6 = calcularProjecao({
    montanteInicial: 0,
    aporteMensal: 100,
    rentabAnual: 0,
    meta: 1e9,
    anosLimite: 1.1,
    contribuicaoNoInicio: false,
    usarTaxaReal: false,
    inflacaoAnual: 0.05,
    politicaAporte: { tipo: "anual_real", realExtra: 0.02 }
  });
  const ap12r = simVar6.dados[12].aporte;
  T.push({
    nome: nomes.annualReal,
    passou: approxEq(ap12r, 100 * 1.071, 1e-6),
    detalhe: ap12r.toFixed(4)
  });

  return T;
}
