/**
 * Versions as production stored them before 2026-12-24: terms of the first schema with the results of calculations 1, 3, 5 and 7.
 * `own` is what each side had noted in them for itself, as the migration of that day moved it to "LoiOwnCosts".
 */

const nobody = { company: "", email: "", name: "", phone: "" };
const noWarranty = { company: "", included: false, maximumCents: 0, payer: "SELLER", payerNote: "", specialInclusions: "" };

const cash = {
  additionalTerms: { exclusions: "", proposedTerms: "" },
  costsAndCredits: { alternateClosingCostAllocation: "", customaryClosingCosts: true, homeWarranty: noWarranty, sellerCreditCents: 0, sellerCreditNote: "" },
  deposit: { basis: "PERCENT", percentageBps: 300 },
  funding: { type: "CASH" },
  hoa: { certificateFeePayer: "NOT_APPLICABLE", documentFeePayer: "NOT_APPLICABLE", transferFeePayer: "NOT_APPLICABLE" },
  parties: { buyerContact: { ...nobody, email: "buyer@example.test", name: "Sample Buyer" }, buyerLegalName: "Sample Buyer LLC", vestingNote: "" },
  personalProperty: { excludedItems: "", included: false, includedItems: [], payer: "SELLER" },
  possession: { type: "AT_CLOSING" },
  providers: { escrow: { choice: "LIBER_PREFERRED", feePayer: "SELLER" }, title: { choice: "LIBER_PREFERRED" } },
  purchasePriceCents: 100_000_000,
  representation: { agent: { ...nobody, license: "" }, buyerRepresented: false, commissionAmount: "", commissionPayer: null },
  schemaVersion: 1,
  timing: { appraisalContingencyDays: 17, closingDays: 30, inspectionContingencyDays: 10, loanContingencyDays: null, sellerDisclosureReviewDays: 7, titleReviewDays: 7 },
};

/** The first letters: no closing costs, no totals, no disclosures, and a deposit of any size. */
const first = {
  own: { BUYER: null, SELLER: null },
  summary: {
    calculationVersion: 1, earnestMoneyBps: 200, earnestMoneyCents: 2_000_000, effectivePriceAfterSellerCreditCents: 99_500_000, loanAmountCents: 75_000_000,
    loanToValueBps: 7_500, remainingDownPaymentAfterDepositCents: 23_000_000,
  },
  terms: {
    ...cash,
    costsAndCredits: { ...cash.costsAndCredits, sellerCreditCents: 500_000, sellerCreditNote: "Roof repair" },
    deposit: { amountCents: 2_000_000, basis: "FIXED" },
    funding: { downPaymentCents: 25_000_000, lender: { ...nobody, company: "Sample Bank" }, loanType: "CONVENTIONAL", note: "", type: "FINANCED" },
    timing: { ...cash.timing, loanContingencyDays: 21 },
  },
};

/** With typed-in estimates and commissions as text, but before any usual rate filled the gaps. */
const third = {
  own: { BUYER: { agent: null, other: 50_000 }, SELLER: { agent: { bps: 200 }, other: 50_000 } },
  summary: {
    buyerAgentCommissionCents: 2_500_000, buyerCashDueAtClosingCents: 97_250_000, buyerClosingCostsCents: 250_000, buyerHomeWarrantyCents: 0, buyerItemizedCostsCents: 0,
    calculationVersion: 3, closingCostEstimateComplete: false, earnestMoneyBps: 300, earnestMoneyCents: 3_000_000, effectivePriceAfterSellerCreditCents: 100_000_000,
    loanAmountCents: 0, loanToValueBps: 0, monthlyRentBackCents: 0, remainingDownPaymentAfterDepositCents: 97_000_000, rentBackAtClosingCents: 0,
    sellerAgentCommissionCents: 2_000_000, sellerCashBeforePayoffsCents: 94_770_000, sellerClosingCostsCents: 5_230_000, sellerHomeWarrantyCents: 60_000, sellerItemizedCostsCents: 110_000,
  },
  terms: {
    ...cash,
    costsAndCredits: {
      ...cash.costsAndCredits,
      closingCostEstimates: {
        buyerEscrowCents: 200_000, buyerOtherClosingCostsCents: 50_000, buyerTitleInsuranceCents: 0, itemizedCosts: { transferTaxes: { amountCents: 110_000 } }, note: "Escrow quote from May",
        otherCostsExcludeItemized: true, sellerAgentCommissionAmount: "2%", sellerEscrowCents: 210_000, sellerOtherClosingCostsCents: 50_000, sellerTitleInsuranceCents: 300_000,
      },
      homeWarranty: { ...noWarranty, company: "Sample Warranty", included: true, maximumCents: 60_000, specialInclusions: "Pool" },
    },
    disclosures: { condition: "As it is", conditionsOfSale: "", deathOnProperty: "NO" },
    providers: { escrow: { choice: "CUSTOM", company: { ...nobody, company: "Sample Escrow" }, feePayer: "EACH_OWN" }, title: { choice: "LIBER_PREFERRED" } },
    representation: { agent: { ...nobody, email: "agent@example.test", license: "DRE 0", name: "Sample Agent" }, buyerRepresented: true, commissionAmount: "2.5%", commissionPayer: "SELLER" },
  },
};

/** With the escrow schedule and the city's transfer tax. */
const fifth = {
  own: { BUYER: null, SELLER: { agent: { bps: 200 }, other: null } },
  summary: {
    ...third.summary, buyerAgentCommissionCents: 0, buyerCashDueAtClosingCents: 97_205_000, buyerClosingCostsCents: 205_000, buyerEscrowCents: 205_000, buyerHomeWarrantyCents: 0, buyerTransferTaxCents: 0,
    calculationVersion: 5, escrowFeePerSideCents: 205_000, laCityTransferTaxCents: 450_000, laCountyTransferTaxCents: 110_000, measureUlaCents: 0, measureUlaRateBps: 0,
    sellerAgentCommissionCents: 2_000_000, sellerCashBeforePayoffsCents: 97_235_000, sellerClosingCostsCents: 2_765_000, sellerEscrowCents: 205_000, sellerHomeWarrantyCents: 0,
    sellerItemizedCostsCents: 560_000, sellerTransferTaxCents: 560_000, transferTaxSchedule: "LA_CITY_2026_2027",
  },
  terms: {
    ...cash,
    costsAndCredits: {
      ...cash.costsAndCredits,
      closingCostEstimates: {
        buyerEscrowCents: null, buyerOtherClosingCostsCents: null, buyerTitleInsuranceCents: null, note: "", sellerAgentCommissionAmount: "2%", sellerEscrowCents: null,
        sellerOtherClosingCostsCents: null, sellerTitleInsuranceCents: null,
      },
      transferTaxSchedule: "LA_CITY_2026_2027",
    },
    disclosures: { condition: "", conditionsOfSale: "Septic inspection by the seller", deathOnProperty: "UNKNOWN" },
    personalProperty: { excludedItems: "Chandelier", included: true, includedItems: ["Refrigerator", "Washer"], payer: "SELLER" },
    possession: { amountCents: 300_000, days: 14, frequency: "WEEKLY", type: "SELLER_RENT_BACK" },
    providers: { escrow: { choice: "LIBER_PREFERRED", feePayer: "EACH_OWN" }, title: { choice: "LIBER_PREFERRED", feePayer: "SELLER" } },
  },
};

/** The last calculation before this one. */
const seventh = {
  own: { BUYER: null, SELLER: { agent: { bps: 250 }, other: null } },
  summary: {
    ...fifth.summary, buyerCashDueAtClosingCents: 97_405_000, buyerClosingCostEstimateComplete: true, buyerClosingCostsCents: 405_000, buyerOtherClosingCostsCents: 200_000, buyerTitleInsuranceCents: 0,
    calculationVersion: 7, laCityTransferTaxCents: null, laCountyTransferTaxCents: null, measureUlaCents: null, measureUlaRateBps: null, miscClosingCostEstimateCents: 200_000,
    sellerAgentCommissionCents: 2_500_000, sellerCashBeforePayoffsCents: 96_845_000, sellerClosingCostEstimateComplete: false, sellerClosingCostsCents: 3_155_000,
    sellerItemizedCostsCents: 0, sellerOtherClosingCostsCents: 200_000, sellerTitleInsuranceCents: 250_000, sellerTransferTaxCents: null, titlePolicyEstimateCents: 250_000, transferTaxSchedule: "MANUAL",
  },
  terms: {
    ...cash,
    costsAndCredits: {
      ...cash.costsAndCredits,
      closingCostEstimates: {
        buyerEscrowCents: null, buyerOtherClosingCostsCents: null, buyerTitleInsuranceCents: null, note: "", sellerAgentCommissionAmount: "2.5%", sellerEscrowCents: null,
        sellerOtherClosingCostsCents: null, sellerTitleInsuranceCents: null,
      },
    },
    disclosures: { condition: "", conditionsOfSale: "", deathOnProperty: "YES", deathOnPropertyProvidedBy: "SELLER" },
    providers: { escrow: { choice: "LIBER_PREFERRED", feePayer: "EACH_OWN" }, title: { choice: "LIBER_PREFERRED", feePayer: "SELLER" } },
  },
};

export const OLD_LETTERS = { 1: first, 3: third, 5: fifth, 7: seventh };
