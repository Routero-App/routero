import type {
  CompanyConfig,
  Customer,
  DeliveryStatus,
  PriceTierCode,
  Product,
  ProductVariant,
  Sale,
  SaleLine,
  StockStatus,
} from "../types/domain";
import { daysBetweenISO, todayISO } from "./format";

export interface ResolvedVariantPrice {
  unitPriceCents: number;
  listPriceCents: number;
  isSpecialPrice: boolean;
  missingListPrice: boolean;
}

export function getVariantPriceForCustomer(
  variant: ProductVariant,
  customer: Customer | null
): ResolvedVariantPrice {
  const tier: PriceTierCode = customer?.priceTier || "P1";
  const tierPrice = Math.max(0, Math.round(variant.pricesCents[tier] || variant.pricesCents.P1 || 0));
  const special = customer?.specialPrices.find((sp) => sp.variantId === variant.id);
  if (special && special.priceCents >= 0) {
    return {
      unitPriceCents: Math.round(special.priceCents),
      listPriceCents: tierPrice,
      isSpecialPrice: true,
      missingListPrice: tierPrice <= 0 && special.priceCents <= 0,
    };
  }
  return {
    unitPriceCents: tierPrice,
    listPriceCents: tierPrice,
    isSpecialPrice: false,
    missingListPrice: tierPrice <= 0,
  };
}

export function getStockStatus(variant: ProductVariant): StockStatus {
  if (!variant.active) return "inactive";
  if (variant.stockCases <= 0) return "out";
  if (variant.minStockCases > 0 && variant.stockCases <= variant.minStockCases) return "low";
  return "ok";
}

export function getProductTotalStockCases(product: Product): number {
  return product.variants.reduce((sum, v) => sum + (v.active ? Math.max(0, v.stockCases) : 0), 0);
}

export interface ComputedSaleTotals {
  lines: SaleLine[];
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  totalCents: number;
  hasPriceAlert: boolean;
}

export function calculateSaleTotals(
  draftLines: SaleLine[],
  orderDiscountCents: number,
  taxRateBps: number,
  productById: Map<string, Product>
): ComputedSaleTotals {
  let subtotalCents = 0;
  let taxableBaseCents = 0;
  let hasPriceAlert = false;

  const lines = draftLines.map((line) => {
    const cases = Math.max(0, Math.round(line.cases));
    const unitPriceCents = Math.max(0, Math.round(line.unitPriceCents));
    const lineDiscountCents = Math.max(0, Math.round(line.discountCents || 0));
    const grossCents = cases * unitPriceCents;
    const lineTotalCents = Math.max(0, grossCents - lineDiscountCents);

    subtotalCents += lineTotalCents;
    const prod = productById.get(line.productId);
    if (!prod || prod.taxable) {
      taxableBaseCents += lineTotalCents;
    }
    if (line.priceAlert) {
      hasPriceAlert = true;
    }
    return {
      ...line,
      cases,
      unitPriceCents,
      discountCents: lineDiscountCents,
      lineTotalCents,
    };
  });

  const safeOrderDiscount = Math.max(0, Math.min(subtotalCents, Math.round(orderDiscountCents || 0)));
  const discountRatio = subtotalCents > 0 ? (subtotalCents - safeOrderDiscount) / subtotalCents : 1;
  const netTaxableCents = Math.round(taxableBaseCents * discountRatio);
  const safeBps = Math.max(0, Math.round(taxRateBps || 0));
  const taxCents = Math.round((netTaxableCents * safeBps) / 10000);
  const totalCents = Math.max(0, subtotalCents - safeOrderDiscount + taxCents);

  return {
    lines,
    subtotalCents,
    discountCents: safeOrderDiscount,
    taxCents,
    totalCents,
    hasPriceAlert,
  };
}

export function getSaleBalanceCents(sale: Sale): number {
  if (sale.voided || sale.docType !== "Sale") return 0;
  return Math.max(0, Math.round(sale.totalCents) - Math.round(sale.paidCents || 0));
}

export function getCustomerPendingSales(customerId: string, sales: Sale[]): Sale[] {
  return sales
    .filter((s) => s.customerId === customerId && s.docType === "Sale" && !s.voided && getSaleBalanceCents(s) > 0)
    .sort((a, b) => a.date.localeCompare(b.date) || a.ticketNumber.localeCompare(b.ticketNumber));
}

export function getCustomerBalanceCents(customerId: string, sales: Sale[]): number {
  return getCustomerPendingSales(customerId, sales).reduce((sum, s) => sum + getSaleBalanceCents(s), 0);
}

export function getCustomerOverdueDays(
  customerId: string,
  sales: Sale[],
  referenceISO: string = todayISO()
): number {
  let maxDays = 0;
  for (const s of getCustomerPendingSales(customerId, sales)) {
    const due = s.dueDate || s.date;
    const overdue = daysBetweenISO(due, referenceISO);
    if (overdue > maxDays) maxDays = overdue;
  }
  return maxDays;
}

export interface FifoAllocationResult {
  applications: { saleId: string; ticketNumber: string; amountCents: number }[];
  remainingCents: number;
}

export function allocatePaymentFIFO(amountCents: number, pendingSales: Sale[]): FifoAllocationResult {
  let remaining = Math.max(0, Math.round(amountCents));
  const ordered = [...pendingSales].sort(
    (a, b) => a.date.localeCompare(b.date) || a.ticketNumber.localeCompare(b.ticketNumber)
  );
  const applications: { saleId: string; ticketNumber: string; amountCents: number }[] = [];

  for (const sale of ordered) {
    if (remaining <= 0) break;
    const balance = getSaleBalanceCents(sale);
    if (balance <= 0) continue;
    const applied = Math.min(balance, remaining);
    applications.push({
      saleId: sale.id,
      ticketNumber: sale.ticketNumber,
      amountCents: applied,
    });
    remaining -= applied;
  }

  return { applications, remainingCents: remaining };
}

export interface AgingBuckets {
  currentCents: number;
  days1To30Cents: number;
  days31To60Cents: number;
  days61PlusCents: number;
  totalReceivableCents: number;
}

export function calculateAgingBuckets(sales: Sale[], referenceISO: string = todayISO()): AgingBuckets {
  const result: AgingBuckets = {
    currentCents: 0,
    days1To30Cents: 0,
    days31To60Cents: 0,
    days61PlusCents: 0,
    totalReceivableCents: 0,
  };

  for (const sale of sales) {
    const balance = getSaleBalanceCents(sale);
    if (balance <= 0) continue;
    const overdue = daysBetweenISO(sale.dueDate || sale.date, referenceISO);
    if (overdue <= 0) result.currentCents += balance;
    else if (overdue <= 30) result.days1To30Cents += balance;
    else if (overdue <= 60) result.days31To60Cents += balance;
    else result.days61PlusCents += balance;
    result.totalReceivableCents += balance;
  }

  return result;
}

export function getEstimatedSaleCostCents(sale: Sale, variantMap: Map<string, ProductVariant>): number {
  let totalCost = 0;
  for (const line of sale.lines) {
    const lineCost =
      line.costCents > 0 ? line.costCents : variantMap.get(line.variantId)?.costCents || 0;
    totalCost += Math.max(0, line.cases) * Math.max(0, lineCost);
  }
  return totalCost;
}

export function isSaleDelivered(status: DeliveryStatus): boolean {
  return status === "Delivered";
}

export function createEmptyCompanyConfig(): CompanyConfig {
  return {
    companyName: "",
    phone: "",
    address: "",
    city: "",
    state: "",
    zip: "",
    taxId: "",
    taxRateBps: 0,
    invoicePrefix: "",
    nextTicketNumber: 1001,
    currency: "USD",
    deliveryDays: [1, 2, 3, 4, 5],
    zones: [],
    priceTierNames: { P1: "P1", P2: "P2", P3: "P3", P4: "P4" },
    brand: {
      primaryColor: "#12263F",
      accentColor: "#C0520A",
      themeMode: "solid",
      logoDataUrl: null,
      logoLightDataUrl: null,
    },
    customization: {
      presetId: "general",
      vocabulary: {
        productSingular: "product",
        productPlural: "products",
        caseSingular: "case",
        casePlural: "cases",
        pieceSingular: "unit",
        piecePlural: "units",
        customerSingular: "customer",
        customerPlural: "customers",
        sellerSingular: "rep",
        sellerPlural: "reps",
        vehicleSingular: "truck",
        vehiclePlural: "trucks",
        baseSingular: "base",
        basePlural: "bases",
      },
      modules: {
        pos: true,
        sales: true,
        customers: true,
        catalog: true,
        inventory: true,
        deliveries: true,
        payments: true,
        reports: true,
      },
      themeMode: "light",
      fontScale: "standard",
      catalogGroupDefault: true,
      posShowPhotos: true,
      posDefaultView: "grid",
      receiptFooterMessage: "",
    },
    customFields: {
      customers: [],
      products: [],
    },
    bases: [],
    receipt: {
      paperMm: 80,
      charsPerLine: 48,
      autoPrint: false,
      showSignature: true,
      showNotes: true,
      showBalance: true,
      showHeaderLogo: true,
      extraFeedLines: 2,
      printerApp: "system",
    },
  };
}
