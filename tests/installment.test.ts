import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateBusiness579Financing,
  calculateOschadbankInstallment,
  getProductMonthlyAnchor,
  getSolarPanelConditionalAnchor,
  OSCHAD_MAX_LOAN_UAH,
  OSCHAD_MAX_TERM_MONTHS,
  OSCHAD_MIN_LOAN_UAH,
} from '../src/lib/installment.ts';

test('Oschadbank installment rejects orders below 10 000 UAH minimum loan amount', () => {
  const res = calculateOschadbankInstallment({
    priceUah: OSCHAD_MIN_LOAN_UAH - 500,
    termMonths: OSCHAD_MAX_TERM_MONTHS,
  });

  assert.equal(res.eligible, false);
  assert.equal(res.belowMinimum, true);
  assert.equal(res.creditPrincipalUah, 0);
  assert.equal(res.year1MonthlyUah, 0);
});

test('Oschadbank 0% state installment computes exact Year 1, stepped interest, and 1.5% commission', () => {
  const res = calculateOschadbankInstallment({
    priceUah: 240_000,
    termMonths: 120,
  });

  assert.equal(res.eligible, true);
  assert.equal(res.overMaxLimit, false);
  assert.equal(res.creditPrincipalUah, 240_000);
  assert.equal(res.overLimitDownPaymentUah, 0);
  assert.equal(res.oneTimeCommissionUah, Math.round(240_000 * 0.015));
  // Year 1 is 0% -> exact principal division 240000 / 120 = 2000 UAH/mo
  assert.equal(res.year1MonthlyUah, 2_000);
  // Year 2 (5%) and Year 3 (7%) exceed 0% principal
  assert.ok(res.year2MonthlyUah > res.year1MonthlyUah);
  assert.ok(res.year3MonthlyUah > res.year2MonthlyUah);
  assert.equal(res.yearlyBreakdown.length, 4);
});

test('Oschadbank installment caps principal at 480 000 UAH and assigns excess to down payment', () => {
  const res = calculateOschadbankInstallment({
    priceUah: 600_000,
    termMonths: 120,
  });

  assert.equal(res.eligible, true);
  assert.equal(res.overMaxLimit, true);
  assert.equal(res.creditPrincipalUah, OSCHAD_MAX_LOAN_UAH);
  assert.equal(res.overLimitDownPaymentUah, 120_000);
  assert.equal(res.totalDownPaymentUah, 120_000);
  assert.equal(res.year1MonthlyUah, 480_000 / 120);
});

test('Oschadbank state compensation computes 20% and 30% principal relief and reduces monthly schedule', () => {
  const res0 = calculateOschadbankInstallment({
    priceUah: 300_000,
    termMonths: 60,
    stateCompensationPct: 0,
  });
  assert.equal(res0.year1MonthlyUah, 5_000);

  const res20 = calculateOschadbankInstallment({
    priceUah: 300_000,
    termMonths: 60,
    stateCompensationPct: 20,
  });
  assert.equal(res20.stateCompensationAmountUah, 60_000);
  assert.equal(res20.netPrincipalAfterCompensationUah, 240_000);
  assert.equal(res20.year1MonthlyUah, 4_000);
  assert.ok(res20.year2MonthlyUah < res0.year2MonthlyUah);

  const res30 = calculateOschadbankInstallment({
    priceUah: 300_000,
    termMonths: 60,
    stateCompensationPct: 30,
  });
  assert.equal(res30.stateCompensationAmountUah, 90_000);
  assert.equal(res30.netPrincipalAfterCompensationUah, 210_000);
  assert.equal(res30.year1MonthlyUah, 3_500);
  assert.ok(res30.year2MonthlyUah < res20.year2MonthlyUah);
  assert.ok(res30.totalPaidBankUah < res20.totalPaidBankUah);
});

test('Business 5-7-9% financing handles high-value 380V stations without 480k household limit', () => {
  const commercial = calculateBusiness579Financing({
    priceUah: 2_095_300,
    termMonths: 60,
    annualRatePct: 7,
  });
  assert.equal(commercial.eligible, true);
  assert.equal(commercial.downPaymentUah, 0);
  assert.equal(commercial.creditPrincipalUah, 2_095_300);
  assert.equal(commercial.termMonths, 60);
  assert.ok(commercial.monthlyPaymentUah >= 41_000 && commercial.monthlyPaymentUah <= 42_500);

  const tooSmall = calculateBusiness579Financing({
    priceUah: OSCHAD_MIN_LOAN_UAH - 100,
    termMonths: 60,
  });
  assert.equal(tooSmall.eligible, false);
  assert.equal(tooSmall.monthlyPaymentUah, 0);
});

test('getProductMonthlyAnchor computes 120-month anchor and handles missing FX rate cleanly', () => {
  const anchor = getProductMonthlyAnchor(2_500, 42, OSCHAD_MAX_TERM_MONTHS);
  assert.equal(anchor.priceUah, 105_000);
  assert.equal(anchor.eligibleForInstallment, true);
  assert.equal(anchor.monthlyUah, Math.round(105_000 / 120));

  const cheapAnchor = getProductMonthlyAnchor(100, 42, OSCHAD_MAX_TERM_MONTHS);
  assert.equal(cheapAnchor.priceUah, 4_200);
  assert.equal(cheapAnchor.eligibleForInstallment, false);
  assert.equal(cheapAnchor.monthlyUah, null);

  const noRateAnchor = getProductMonthlyAnchor(2_500, null, OSCHAD_MAX_TERM_MONTHS);
  assert.equal(noRateAnchor.priceUah, null);
  assert.equal(noRateAnchor.eligibleForInstallment, false);
  assert.equal(noRateAnchor.monthlyUah, null);
});

test('getSolarPanelConditionalAnchor surfaces 0% installment availability for panels on purchases over 10 000 UAH', () => {
  // Single 500W panel (~103 USD * 42 = 4326 UAH < 10 000 UAH)
  const panelConditional = getSolarPanelConditionalAnchor(103, 42, OSCHAD_MAX_TERM_MONTHS);
  assert.equal(panelConditional.eligibleDirectly, false);
  assert.equal(panelConditional.conditionalEligible, true);
  assert.equal(panelConditional.minOrderThresholdUah, OSCHAD_MIN_LOAN_UAH);
  assert.equal(panelConditional.thresholdMonthlyUah, Math.round(10_000 / 120));
  assert.equal(panelConditional.minUnitsForThreshold, 3);
  assert.equal(panelConditional.minBatchTotalUah, 4_326 * 3);
  assert.equal(panelConditional.minBatchMonthlyUah, Math.round((4_326 * 3) / 120));

  // Panel / pallet priced >= 10 000 UAH qualifies directly
  const palletConditional = getSolarPanelConditionalAnchor(300, 42, OSCHAD_MAX_TERM_MONTHS);
  assert.equal(palletConditional.eligibleDirectly, true);
  assert.equal(palletConditional.conditionalEligible, false);
  assert.equal(palletConditional.minBatchMonthlyUah, Math.round(12_600 / 120));
});

test('ProductCard lets priced kits be added to cart and displays solar panel > 10 000 UAH installment terms', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const cardSource = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'ProductCard.tsx'),
    'utf-8',
  );

  assert.match(cardSource, /const canBuyDirect = product\.price > 0;/);
  assert.doesNotMatch(cardSource, /const canBuyDirect = !product\.isKit && product\.price > 0;/);
  assert.match(cardSource, /getSolarPanelConditionalAnchor/);
  assert.match(cardSource, /> 10 000 грн/);
});
