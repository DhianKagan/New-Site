/**
 * Oschadbank State Program «Енергонезалежність домогосподарств» / «Моя енергонезалежність»
 * (CMU Resolution №673) — installment & state-support financial model.
 */

export const OSCHAD_MIN_LOAN_UAH = 10_000;
export const OSCHAD_MAX_LOAN_UAH = 480_000;
export const OSCHAD_MIN_TERM_MONTHS = 12;
export const OSCHAD_MAX_TERM_MONTHS = 120;
export const OSCHAD_TERM_PRESETS = [12, 24, 36, 60, 84, 120] as const;

export const OSCHAD_YEAR1_RATE_PCT = 0; // Months 1–12
export const OSCHAD_YEAR2_RATE_PCT = 5; // Months 13–24
export const OSCHAD_YEAR3_RATE_PCT = 7; // Months 25–36
export const OSCHAD_UIRD_3M_DEFAULT_PCT = 13.5;
export const OSCHAD_YEAR4_MARGIN_PCT = 7;
export const OSCHAD_COMMISSION_PCT = 1.5; // One-time origination fee
export const OSCHAD_STATE_COMPENSATION_PRESETS = [0, 20, 30] as const;

export interface OschadInstallmentInput {
  priceUah: number;
  termMonths?: number;
  customDownPaymentUah?: number;
  stateCompensationPct?: number;
  uird3mPct?: number;
}

export interface OschadYearlyBreakdown {
  periodLabelUk: string;
  periodLabelRu: string;
  ratePct: number;
  avgMonthlyPaymentUah: number;
  firstMonthPaymentUah: number;
}

export interface OschadInstallmentResult {
  eligible: boolean;
  belowMinimum: boolean;
  overMaxLimit: boolean;
  priceUah: number;
  termMonths: number;
  creditPrincipalUah: number;
  overLimitDownPaymentUah: number;
  totalDownPaymentUah: number;
  oneTimeCommissionUah: number;
  stateCompensationPct: number;
  stateCompensationAmountUah: number;
  netPrincipalAfterCompensationUah: number;
  netPriceAfterCompensationUah: number;
  year1MonthlyUah: number;
  year2MonthlyUah: number;
  year3MonthlyUah: number;
  year4PlusMonthlyUah: number;
  year4PlusRatePct: number;
  totalInterestUah: number;
  totalPaidBankUah: number;
  yearlyBreakdown: OschadYearlyBreakdown[];
}

export function formatUah(amountUah: number): string {
  return new Intl.NumberFormat('uk-UA', {
    style: 'currency',
    currency: 'UAH',
    maximumFractionDigits: 0,
  }).format(Math.round(amountUah));
}

export function formatPlainUah(amountUah: number): string {
  return `${Math.round(amountUah).toLocaleString('uk-UA')} ₴`;
}

export function usdToUah(priceUsd: number, usdUahRate: number | null): number | null {
  if (!Number.isFinite(priceUsd) || priceUsd <= 0) return null;
  if (!usdUahRate || !Number.isFinite(usdUahRate) || usdUahRate <= 0) return null;
  return Math.round(priceUsd * usdUahRate);
}

export function calculateOschadbankInstallment(
  input: OschadInstallmentInput,
): OschadInstallmentResult {
  const safePrice = Number.isFinite(input.priceUah) ? Math.max(0, Math.round(input.priceUah)) : 0;
  const termMonths = Number.isFinite(input.termMonths)
    ? Math.max(OSCHAD_MIN_TERM_MONTHS, Math.min(OSCHAD_MAX_TERM_MONTHS, Math.round(input.termMonths!)))
    : OSCHAD_MAX_TERM_MONTHS;

  const uird3mPct =
    input.uird3mPct !== undefined && Number.isFinite(input.uird3mPct)
      ? Math.max(5, Math.min(30, input.uird3mPct))
      : OSCHAD_UIRD_3M_DEFAULT_PCT;
  const year4PlusRatePct = Math.round((uird3mPct + OSCHAD_YEAR4_MARGIN_PCT) * 10) / 10;

  const compPct =
    input.stateCompensationPct !== undefined && Number.isFinite(input.stateCompensationPct)
      ? Math.max(0, Math.min(40, input.stateCompensationPct))
      : 0;

  if (safePrice < OSCHAD_MIN_LOAN_UAH) {
    return {
      eligible: false,
      belowMinimum: true,
      overMaxLimit: false,
      priceUah: safePrice,
      termMonths,
      creditPrincipalUah: 0,
      overLimitDownPaymentUah: 0,
      totalDownPaymentUah: safePrice,
      oneTimeCommissionUah: 0,
      stateCompensationPct: compPct,
      stateCompensationAmountUah: 0,
      netPrincipalAfterCompensationUah: 0,
      netPriceAfterCompensationUah: safePrice,
      year1MonthlyUah: 0,
      year2MonthlyUah: 0,
      year3MonthlyUah: 0,
      year4PlusMonthlyUah: 0,
      year4PlusRatePct,
      totalInterestUah: 0,
      totalPaidBankUah: safePrice,
      yearlyBreakdown: [],
    };
  }

  const requestedDownPayment =
    input.customDownPaymentUah !== undefined && Number.isFinite(input.customDownPaymentUah)
      ? Math.max(0, Math.round(input.customDownPaymentUah))
      : 0;

  const minOverLimitDown = Math.max(0, safePrice - OSCHAD_MAX_LOAN_UAH);
  const maxAllowedDownForMinLoan = Math.max(0, safePrice - OSCHAD_MIN_LOAN_UAH);
  const totalDownPaymentUah = Math.min(
    maxAllowedDownForMinLoan,
    Math.max(minOverLimitDown, requestedDownPayment),
  );
  const creditPrincipalUah = Math.max(
    OSCHAD_MIN_LOAN_UAH,
    Math.min(OSCHAD_MAX_LOAN_UAH, safePrice - totalDownPaymentUah),
  );

  const stateCompensationAmountUah =
    compPct > 0 ? Math.round(creditPrincipalUah * (compPct / 100)) : 0;
  const netPrincipalAfterCompensationUah = Math.max(0, creditPrincipalUah - stateCompensationAmountUah);
  const netPriceAfterCompensationUah = Math.max(0, safePrice - stateCompensationAmountUah);
  const oneTimeCommissionUah = Math.round(creditPrincipalUah * (OSCHAD_COMMISSION_PCT / 100));

  // Equal principal schedule: body = effectivePrincipal / N per month, declining remaining balance
  // When state compensation (20%/30%) applies, it reduces the amortized principal burden accordingly.
  const effectivePrincipal = netPrincipalAfterCompensationUah;
  const monthlyPrincipal = effectivePrincipal / termMonths;
  let remaining = effectivePrincipal;
  let totalInterest = 0;

  const yearBuckets: Record<1 | 2 | 3 | 4, { sum: number; count: number; first: number; rate: number }> = {
    1: { sum: 0, count: 0, first: 0, rate: OSCHAD_YEAR1_RATE_PCT },
    2: { sum: 0, count: 0, first: 0, rate: OSCHAD_YEAR2_RATE_PCT },
    3: { sum: 0, count: 0, first: 0, rate: OSCHAD_YEAR3_RATE_PCT },
    4: { sum: 0, count: 0, first: 0, rate: year4PlusRatePct },
  };

  for (let m = 1; m <= termMonths; m++) {
    const bucketKey: 1 | 2 | 3 | 4 = m <= 12 ? 1 : m <= 24 ? 2 : m <= 36 ? 3 : 4;
    const ratePct = yearBuckets[bucketKey].rate;
    const monthlyInterest = (remaining * (ratePct / 100)) / 12;
    const payment = monthlyPrincipal + monthlyInterest;
    totalInterest += monthlyInterest;

    if (yearBuckets[bucketKey].count === 0) {
      yearBuckets[bucketKey].first = Math.round(payment);
    }
    yearBuckets[bucketKey].sum += payment;
    yearBuckets[bucketKey].count += 1;

    remaining = Math.max(0, remaining - monthlyPrincipal);
  }

  const year1MonthlyUah = effectivePrincipal > 0 ? Math.max(1, Math.round(effectivePrincipal / termMonths)) : 0;
  const year2MonthlyUah = yearBuckets[2].count > 0 ? Math.round(yearBuckets[2].sum / yearBuckets[2].count) : 0;
  const year3MonthlyUah = yearBuckets[3].count > 0 ? Math.round(yearBuckets[3].sum / yearBuckets[3].count) : 0;
  const year4PlusMonthlyUah = yearBuckets[4].count > 0 ? Math.round(yearBuckets[4].sum / yearBuckets[4].count) : 0;

  const yearlyBreakdown: OschadYearlyBreakdown[] = [
    {
      periodLabelUk: '1-й рік (міс. 1–12)',
      periodLabelRu: '1-й год (мес. 1–12)',
      ratePct: OSCHAD_YEAR1_RATE_PCT,
      avgMonthlyPaymentUah: year1MonthlyUah,
      firstMonthPaymentUah: year1MonthlyUah,
    },
  ];

  if (yearBuckets[2].count > 0) {
    yearlyBreakdown.push({
      periodLabelUk: '2-й рік (міс. 13–24)',
      periodLabelRu: '2-й год (мес. 13–24)',
      ratePct: OSCHAD_YEAR2_RATE_PCT,
      avgMonthlyPaymentUah: year2MonthlyUah,
      firstMonthPaymentUah: yearBuckets[2].first,
    });
  }
  if (yearBuckets[3].count > 0) {
    yearlyBreakdown.push({
      periodLabelUk: '3-й рік (міс. 25–36)',
      periodLabelRu: '3-й год (мес. 25–36)',
      ratePct: OSCHAD_YEAR3_RATE_PCT,
      avgMonthlyPaymentUah: year3MonthlyUah,
      firstMonthPaymentUah: yearBuckets[3].first,
    });
  }
  if (yearBuckets[4].count > 0) {
    yearlyBreakdown.push({
      periodLabelUk: `4+ рік (міс. 37–${termMonths})`,
      periodLabelRu: `4+ год (мес. 37–${termMonths})`,
      ratePct: year4PlusRatePct,
      avgMonthlyPaymentUah: year4PlusMonthlyUah,
      firstMonthPaymentUah: yearBuckets[4].first,
    });
  }

  return {
    eligible: true,
    belowMinimum: false,
    overMaxLimit: safePrice > OSCHAD_MAX_LOAN_UAH,
    priceUah: safePrice,
    termMonths,
    creditPrincipalUah,
    overLimitDownPaymentUah: minOverLimitDown,
    totalDownPaymentUah,
    oneTimeCommissionUah,
    stateCompensationPct: compPct,
    stateCompensationAmountUah,
    netPrincipalAfterCompensationUah,
    netPriceAfterCompensationUah,
    year1MonthlyUah,
    year2MonthlyUah,
    year3MonthlyUah,
    year4PlusMonthlyUah,
    year4PlusRatePct,
    totalInterestUah: Math.round(totalInterest),
    totalPaidBankUah: Math.round(effectivePrincipal + totalInterest + oneTimeCommissionUah),
    yearlyBreakdown,
  };
}

export interface OschadScheduleMonth {
  month: number;
  year: number;
  ratePct: number;
  principalUah: number;
  interestUah: number;
  paymentUah: number;
  remainingUah: number;
}

export interface OschadScheduleYear {
  year: number;
  monthFrom: number;
  monthTo: number;
  ratePct: number;
  avgPaymentUah: number;
  firstPaymentUah: number;
  lastPaymentUah: number;
  totalPrincipalUah: number;
  totalInterestUah: number;
  totalPaymentUah: number;
  endBalanceUah: number;
}

export function buildOschadbankSchedule(input: OschadInstallmentInput): {
  months: OschadScheduleMonth[];
  years: OschadScheduleYear[];
} {
  const plan = calculateOschadbankInstallment(input);
  if (!plan.eligible || plan.netPrincipalAfterCompensationUah <= 0) {
    return { months: [], years: [] };
  }

  const uird3mPct =
    input.uird3mPct !== undefined && Number.isFinite(input.uird3mPct)
      ? Math.max(5, Math.min(30, input.uird3mPct))
      : OSCHAD_UIRD_3M_DEFAULT_PCT;
  const year4PlusRatePct = Math.round((uird3mPct + OSCHAD_YEAR4_MARGIN_PCT) * 10) / 10;

  const monthlyPrincipal = plan.netPrincipalAfterCompensationUah / plan.termMonths;
  let remaining = plan.netPrincipalAfterCompensationUah;
  const months: OschadScheduleMonth[] = [];
  const yearMap = new Map<number, OschadScheduleMonth[]>();

  for (let m = 1; m <= plan.termMonths; m++) {
    const year = Math.ceil(m / 12);
    const ratePct =
      m <= 12
        ? OSCHAD_YEAR1_RATE_PCT
        : m <= 24
          ? OSCHAD_YEAR2_RATE_PCT
          : m <= 36
            ? OSCHAD_YEAR3_RATE_PCT
            : year4PlusRatePct;
    const interest = (remaining * (ratePct / 100)) / 12;
    const nextRemaining = m === plan.termMonths ? 0 : Math.max(0, remaining - monthlyPrincipal);
    const row: OschadScheduleMonth = {
      month: m,
      year,
      ratePct,
      principalUah: Math.round(monthlyPrincipal),
      interestUah: Math.round(interest),
      paymentUah: Math.round(monthlyPrincipal + interest),
      remainingUah: Math.round(nextRemaining),
    };
    months.push(row);
    const bucket = yearMap.get(year) ?? [];
    bucket.push(row);
    yearMap.set(year, bucket);
    remaining = nextRemaining;
  }

  const years: OschadScheduleYear[] = Array.from(yearMap.entries()).map(([year, rows]) => {
    const totalPrincipalUah = rows.reduce((s, r) => s + r.principalUah, 0);
    const totalInterestUah = rows.reduce((s, r) => s + r.interestUah, 0);
    const totalPaymentUah = rows.reduce((s, r) => s + r.paymentUah, 0);
    return {
      year,
      monthFrom: rows[0].month,
      monthTo: rows[rows.length - 1].month,
      ratePct: rows[0].ratePct,
      avgPaymentUah: Math.round(totalPaymentUah / rows.length),
      firstPaymentUah: rows[0].paymentUah,
      lastPaymentUah: rows[rows.length - 1].paymentUah,
      totalPrincipalUah,
      totalInterestUah,
      totalPaymentUah,
      endBalanceUah: rows[rows.length - 1].remainingUah,
    };
  });

  return { months, years };
}

export interface Business579Input {
  priceUah: number;
  termMonths?: number;
  annualRatePct?: number;
  downPaymentPct?: number;
}

export interface Business579Result {
  eligible: boolean;
  priceUah: number;
  termMonths: number;
  annualRatePct: number;
  downPaymentPct: number;
  downPaymentUah: number;
  creditPrincipalUah: number;
  monthlyPaymentUah: number;
  totalInterestUah: number;
}

/**
 * State Program «Доступні кредити 5–7–9%» for SMEs/commercial solar stations (no 480k household cap).
 */
export function calculateBusiness579Financing(input: Business579Input): Business579Result {
  const safePrice = Number.isFinite(input.priceUah) ? Math.max(0, Math.round(input.priceUah)) : 0;
  const termMonths = Number.isFinite(input.termMonths)
    ? Math.max(12, Math.min(60, Math.round(input.termMonths!)))
    : 60;
  const annualRatePct = Number.isFinite(input.annualRatePct)
    ? Math.max(5, Math.min(15, input.annualRatePct!))
    : 7;
  const downPaymentPct = Number.isFinite(input.downPaymentPct)
    ? Math.max(0, Math.min(50, Math.round(input.downPaymentPct!)))
    : 0;

  if (safePrice < OSCHAD_MIN_LOAN_UAH) {
    return {
      eligible: false,
      priceUah: safePrice,
      termMonths,
      annualRatePct,
      downPaymentPct,
      downPaymentUah: safePrice,
      creditPrincipalUah: 0,
      monthlyPaymentUah: 0,
      totalInterestUah: 0,
    };
  }

  const downPaymentUah = Math.round(safePrice * (downPaymentPct / 100));
  const creditPrincipalUah = Math.max(0, safePrice - downPaymentUah);
  const monthlyRate = annualRatePct / 100 / 12;
  const factor = Math.pow(1 + monthlyRate, termMonths);
  const annuity =
    monthlyRate > 0 && creditPrincipalUah > 0
      ? (creditPrincipalUah * monthlyRate * factor) / (factor - 1)
      : creditPrincipalUah / termMonths;
  const monthlyPaymentUah = Math.max(1, Math.round(annuity));
  const totalInterestUah = Math.max(0, Math.round(monthlyPaymentUah * termMonths - creditPrincipalUah));

  return {
    eligible: true,
    priceUah: safePrice,
    termMonths,
    annualRatePct,
    downPaymentPct,
    downPaymentUah,
    creditPrincipalUah,
    monthlyPaymentUah,
    totalInterestUah,
  };
}

export interface ProductMonthlyAnchor {
  priceUsd: number;
  priceUah: number | null;
  eligibleForInstallment: boolean;
  overMaxLimit: boolean;
  creditPrincipalUah: number | null;
  overLimitDownPaymentUah: number | null;
  monthlyUah: number | null;
  termMonths: number;
}

export function getProductMonthlyAnchor(
  priceUsd: number,
  usdUahRate: number | null,
  termMonths = OSCHAD_MAX_TERM_MONTHS,
): ProductMonthlyAnchor {
  const priceUah = usdToUah(priceUsd, usdUahRate);
  if (priceUah === null || priceUah <= 0) {
    return {
      priceUsd,
      priceUah: null,
      eligibleForInstallment: false,
      overMaxLimit: false,
      creditPrincipalUah: null,
      overLimitDownPaymentUah: null,
      monthlyUah: null,
      termMonths,
    };
  }

  const credit = calculateOschadbankInstallment({ priceUah, termMonths });
  return {
    priceUsd,
    priceUah,
    eligibleForInstallment: credit.eligible,
    overMaxLimit: credit.overMaxLimit,
    creditPrincipalUah: credit.eligible ? credit.creditPrincipalUah : null,
    overLimitDownPaymentUah: credit.eligible ? credit.overLimitDownPaymentUah : null,
    monthlyUah: credit.eligible ? credit.year1MonthlyUah : null,
    termMonths: credit.termMonths,
  };
}

export interface SolarPanelConditionalAnchor {
  priceUsd: number;
  priceUah: number | null;
  eligibleDirectly: boolean;
  conditionalEligible: boolean;
  minOrderThresholdUah: number;
  thresholdMonthlyUah: number;
  minUnitsForThreshold: number;
  minBatchTotalUah: number | null;
  minBatchMonthlyUah: number | null;
  termMonths: number;
}

/**
 * Solar panels under 10 000 UAH per unit become eligible for Oschadbank 0%
 * installment as soon as the total purchase exceeds 10 000 UAH (multiple panels
 * or bundled with an inverter/battery).
 */
export function getSolarPanelConditionalAnchor(
  priceUsd: number,
  usdUahRate: number | null,
  termMonths = OSCHAD_MAX_TERM_MONTHS,
): SolarPanelConditionalAnchor {
  const safeTerm = Number.isFinite(termMonths)
    ? Math.max(OSCHAD_MIN_TERM_MONTHS, Math.min(OSCHAD_MAX_TERM_MONTHS, Math.round(termMonths)))
    : OSCHAD_MAX_TERM_MONTHS;
  const priceUah = usdToUah(priceUsd, usdUahRate);
  const thresholdCredit = calculateOschadbankInstallment({
    priceUah: OSCHAD_MIN_LOAN_UAH,
    termMonths: safeTerm,
  });

  if (priceUah === null || priceUah <= 0) {
    return {
      priceUsd,
      priceUah: null,
      eligibleDirectly: false,
      conditionalEligible: false,
      minOrderThresholdUah: OSCHAD_MIN_LOAN_UAH,
      thresholdMonthlyUah: thresholdCredit.year1MonthlyUah,
      minUnitsForThreshold: 1,
      minBatchTotalUah: null,
      minBatchMonthlyUah: null,
      termMonths: thresholdCredit.termMonths,
    };
  }

  const directCredit = calculateOschadbankInstallment({ priceUah, termMonths: safeTerm });
  if (directCredit.eligible) {
    return {
      priceUsd,
      priceUah,
      eligibleDirectly: true,
      conditionalEligible: false,
      minOrderThresholdUah: OSCHAD_MIN_LOAN_UAH,
      thresholdMonthlyUah: thresholdCredit.year1MonthlyUah,
      minUnitsForThreshold: 1,
      minBatchTotalUah: priceUah,
      minBatchMonthlyUah: directCredit.year1MonthlyUah,
      termMonths: directCredit.termMonths,
    };
  }

  const minUnitsForThreshold = Math.max(2, Math.floor(OSCHAD_MIN_LOAN_UAH / priceUah) + 1);
  const minBatchTotalUah = minUnitsForThreshold * priceUah;
  const batchCredit = calculateOschadbankInstallment({
    priceUah: minBatchTotalUah,
    termMonths: safeTerm,
  });

  return {
    priceUsd,
    priceUah,
    eligibleDirectly: false,
    conditionalEligible: true,
    minOrderThresholdUah: OSCHAD_MIN_LOAN_UAH,
    thresholdMonthlyUah: thresholdCredit.year1MonthlyUah,
    minUnitsForThreshold,
    minBatchTotalUah,
    minBatchMonthlyUah: batchCredit.eligible ? batchCredit.year1MonthlyUah : thresholdCredit.year1MonthlyUah,
    termMonths: thresholdCredit.termMonths,
  };
}
