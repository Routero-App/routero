import test from "node:test";
import assert from "node:assert/strict";
import {
  INCOMPLETE_OR_NA,
  orNA,
  formatMoney,
  parseCents,
  csvEscapeCell,
  csvParse,
  csvStringify,
  daysBetweenISO,
} from "../format";
import {
  allocatePaymentFIFO,
  calculateAgingBuckets,
  calculateSaleTotals,
  createEmptyCompanyConfig,
  getCustomerBalanceCents,
  getStockStatus,
  getVariantPriceForCustomer,
} from "../calculations";
import { canEditSale, hasPermission, isModuleNavVisible } from "../permissions";
import { validateBase, resolveTruckBase } from "../bases";
import type { Customer, Product, Sale, Truck, UserSession } from "../../types/domain";

test("orNA returns exact incomplete fallback for missing values", () => {
  assert.equal(orNA(undefined), INCOMPLETE_OR_NA);
  assert.equal(orNA(null), INCOMPLETE_OR_NA);
  assert.equal(orNA(""), INCOMPLETE_OR_NA);
  assert.equal(orNA("   "), INCOMPLETE_OR_NA);
  assert.equal(orNA(Number.NaN), INCOMPLETE_OR_NA);
  assert.equal(orNA("Acme Distribution"), "Acme Distribution");
  assert.equal(orNA(42), "42");
});

test("integer cents parsing, money formatting, and CSV formula protection", () => {
  assert.equal(parseCents("12.34"), 1234);
  assert.equal(parseCents("$1,250.50"), 125050);
  assert.equal(formatMoney(18450, "en"), "$184.50");
  assert.equal(csvEscapeCell("=SUM(A1:A5)"), "'=SUM(A1:A5)");
  const csv = csvStringify(["Name", "Formula"], [["Store A", "+1234"]]);
  const parsed = csvParse(csv);
  assert.equal(parsed[1][0], "Store A");
  assert.equal(parsed[1][1], "'+1234");
});

test("POS sale totals and customer special price calculation", () => {
  const product: Product = {
    id: "p1",
    name: "Sparkling Water",
    category: "Beverages",
    brand: "Aqua",
    taxable: true,
    notes: "",
    active: true,
    customValues: {},
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01",
    variants: [
      {
        id: "v1",
        sku: "SW-12",
        barcode: "",
        presentation: "12 x 500ml",
        unitsPerCase: 12,
        pricesCents: { P1: 1500, P2: 1400, P3: 1300, P4: 1200 },
        costCents: 900,
        stockCases: 10,
        minStockCases: 5,
        photoUrl: null,
        active: true,
      },
      {
        id: "v2",
        sku: "SW-0",
        barcode: "",
        presentation: "Zero Price",
        unitsPerCase: 12,
        pricesCents: { P1: 0, P2: 0, P3: 0, P4: 0 },
        costCents: 0,
        stockCases: 0,
        minStockCases: 2,
        photoUrl: null,
        active: true,
      },
    ],
  };

  const customer: Customer = {
    id: "c1",
    code: "CL-001",
    name: "Corner Market",
    contactName: "",
    phone: "",
    email: "",
    address: "",
    city: "",
    state: "",
    zip: "",
    zone: "",
    priceTier: "P2",
    creditDays: 15,
    creditLimitCents: 50000,
    notes: "",
    active: true,
    customValues: {},
    specialPrices: [{ variantId: "v1", priceCents: 1350 }],
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01",
  };

  const resolved = getVariantPriceForCustomer(product.variants[0], customer);
  assert.equal(resolved.unitPriceCents, 1350);
  assert.equal(resolved.listPriceCents, 1400);
  assert.equal(resolved.isSpecialPrice, true);
  assert.equal(resolved.missingListPrice, false);

  const missingResolved = getVariantPriceForCustomer(product.variants[1], customer);
  assert.equal(missingResolved.missingListPrice, true);
  assert.equal(getStockStatus(product.variants[1]), "out");
  assert.equal(getStockStatus(product.variants[0]), "ok");

  const productMap = new Map([[product.id, product]]);
  const computed = calculateSaleTotals(
    [
      {
        productId: "p1",
        variantId: "v1",
        productName: "Sparkling Water",
        presentation: "12 x 500ml",
        sku: "SW-12",
        cases: 4,
        unitPriceCents: 1350,
        listPriceCents: 1400,
        discountCents: 0,
        lineTotalCents: 5400,
        costCents: 900,
        customPrice: true,
        priceAlert: false,
      },
    ],
    400,
    700,
    productMap
  );
  assert.equal(computed.subtotalCents, 5400);
  assert.equal(computed.discountCents, 400);
  assert.equal(computed.taxCents, 350); // 7% of 5000
  assert.equal(computed.totalCents, 5350);
});

test("FIFO payment allocation and aging buckets", () => {
  const baseDelivery = {
    status: "To dispatch" as const,
    truckId: "",
    driverName: "",
    scheduledDate: "",
    deliveredDate: "",
    routeOrder: 0,
    signatureDataUrl: null,
    receivedBy: "",
    notes: "",
  };
  const sales: Sale[] = [
    {
      id: "s1",
      ticketNumber: "1001",
      docType: "Sale",
      date: "2026-09-01",
      customerId: "c1",
      customerName: "Market A",
      sellerId: "u1",
      sellerName: "Rep 1",
      paymentMethod: "Credit",
      paymentStatus: "Pending",
      dueDate: "2026-09-10",
      subtotalCents: 5000,
      discountCents: 0,
      taxCents: 0,
      totalCents: 5000,
      paidCents: 1000,
      notes: "",
      lines: [],
      delivery: baseDelivery,
      voided: false,
      voidReason: "",
      voidedAt: "",
      hasPriceAlert: false,
      createdAt: "2026-09-01",
      updatedAt: "2026-09-01",
    },
    {
      id: "s2",
      ticketNumber: "1002",
      docType: "Sale",
      date: "2026-11-15",
      customerId: "c1",
      customerName: "Market A",
      sellerId: "u1",
      sellerName: "Rep 1",
      paymentMethod: "Credit",
      paymentStatus: "Pending",
      dueDate: "2026-11-30",
      subtotalCents: 3000,
      discountCents: 0,
      taxCents: 0,
      totalCents: 3000,
      paidCents: 0,
      notes: "",
      lines: [],
      delivery: baseDelivery,
      voided: false,
      voidReason: "",
      voidedAt: "",
      hasPriceAlert: false,
      createdAt: "2026-11-15",
      updatedAt: "2026-11-15",
    },
  ];

  assert.equal(getCustomerBalanceCents("c1", sales), 7000);
  const fifo = allocatePaymentFIFO(5500, sales);
  assert.equal(fifo.applications.length, 2);
  assert.equal(fifo.applications[0].amountCents, 4000);
  assert.equal(fifo.applications[1].amountCents, 1500);
  assert.equal(fifo.remainingCents, 0);

  const aging = calculateAgingBuckets(sales, "2026-11-20");
  assert.equal(daysBetweenISO("2026-09-10", "2026-11-20"), 71);
  assert.equal(aging.days61PlusCents, 4000);
  assert.equal(aging.currentCents, 3000);
  assert.equal(aging.totalReceivableCents, 7000);
});

test("RBAC permissions and base coordinate validation", () => {
  const repSession: UserSession = {
    userId: "u1",
    email: "rep@test.com",
    displayName: "Rep",
    companyId: "comp1",
    companyName: "Comp",
    roleId: "r1",
    roleName: "Seller",
    isOwner: false,
    permissions: ["venta:crear", "venta:ver_propias", "venta:editar_propia"],
  };
  assert.equal(hasPermission(repSession, "venta:crear"), true);
  assert.equal(hasPermission(repSession, "empresa:config"), false);
  assert.equal(canEditSale(repSession, "u1", false), true);
  assert.equal(canEditSale(repSession, "u2", false), false);
  assert.equal(canEditSale(repSession, "u1", true), false);

  const cfg = createEmptyCompanyConfig();
  assert.equal(isModuleNavVisible("pos", cfg.customization.modules, repSession), true);
  assert.equal(isModuleNavVisible("reports", cfg.customization.modules, repSession), false);

  const badBaseErr = validateBase({ name: "Depot", address: "123 St", types: ["departure"], lat: 95, lng: 10 });
  assert.ok(badBaseErr.coord);

  cfg.bases = [
    {
      id: "b1",
      name: "Main Depot",
      types: ["departure"],
      address: "100 Main",
      notes: "",
      lat: null,
      lng: null,
      active: true,
      defaultDeparture: true,
      defaultParking: false,
    },
  ];
  const truck: Truck = { id: "t1", name: "Truck 1", plate: "ABC", driver: "Joe", active: true };
  assert.equal(resolveTruckBase(cfg, truck, "departure")?.id, "b1");
});
