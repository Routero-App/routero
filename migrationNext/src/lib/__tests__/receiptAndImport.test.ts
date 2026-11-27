import test from "node:test";
import assert from "node:assert/strict";
import { INCOMPLETE_OR_NA } from "../format";
import { createEmptyCompanyConfig } from "../calculations";
import { buildSaleReceiptLines, receiptLinesToPlainText } from "../receipt";
import { autoMapCsvHeaders, validateCustomerImportRows, validateProductImportRows } from "../csvImport";
import { validateCustomFieldValues } from "../customFields";
import type { Sale } from "../../types/domain";

test("receipt lines show Información incompleta o N/A when company or customer info is missing", () => {
  const cfg = createEmptyCompanyConfig();
  const sale: Sale = {
    id: "s1",
    ticketNumber: "1001",
    docType: "Sale",
    date: "2026-11-25",
    customerId: "",
    customerName: "",
    sellerId: "",
    sellerName: "",
    paymentMethod: "Cash",
    paymentStatus: "Paid",
    dueDate: "2026-11-25",
    subtotalCents: 2000,
    discountCents: 0,
    taxCents: 0,
    totalCents: 2000,
    paidCents: 2000,
    notes: "",
    lines: [
      {
        productId: "p1",
        variantId: "v1",
        productName: "Water",
        presentation: "24pk",
        sku: "W24",
        cases: 2,
        unitPriceCents: 1000,
        listPriceCents: 1000,
        discountCents: 0,
        lineTotalCents: 2000,
        costCents: 500,
        customPrice: false,
        priceAlert: false,
      },
    ],
    delivery: {
      status: "Delivered",
      truckId: "",
      driverName: "",
      scheduledDate: "2026-11-25",
      deliveredDate: "2026-11-25",
      routeOrder: 1,
      signatureDataUrl: null,
      receivedBy: "",
      notes: "",
    },
    voided: false,
    voidReason: "",
    voidedAt: "",
    hasPriceAlert: false,
    createdAt: "2026-11-25",
    updatedAt: "2026-11-25",
  };

  const lines = buildSaleReceiptLines(sale, null, cfg, [sale], "en");
  const plain = receiptLinesToPlainText(lines, cfg);
  assert.ok(plain.includes(INCOMPLETE_OR_NA));
  assert.ok(plain.includes("$20.00"));
});

test("CSV import validates headers, rows, and skips duplicates", () => {
  const rawCustomers = "Code,Name,Phone,Tier\nC-1,Alpha Store,5551112222,P2\nC-1,Alpha Store,5551112222,P2\nC-2,,5550000000,P1";
  const mapping = autoMapCsvHeaders(["Code", "Name", "Phone", "Tier"], "customers");
  const res = validateCustomerImportRows(rawCustomers, mapping, []);
  assert.equal(res.validRows.length, 1);
  assert.equal(res.duplicateCount, 1);
  assert.equal(res.errors.length, 1);
  assert.equal(res.validRows[0].priceTier, "P2");

  const rawProducts = "SKU,Name,Price_1,Stock\nSKU-1,Juice,18.50,12";
  const prodMap = autoMapCsvHeaders(["SKU", "Name", "Price_1", "Stock"], "products");
  const prodRes = validateProductImportRows(rawProducts, prodMap, []);
  assert.equal(prodRes.validRows.length, 1);
  assert.equal(prodRes.validRows[0].variants[0].pricesCents.P1, 1850);
  assert.equal(prodRes.validRows[0].variants[0].stockCases, 12);
});

test("custom fields validate required and typed constraints", () => {
  const errors = validateCustomFieldValues(
    [
      {
        id: "tax_exempt_id",
        label: "Tax Exempt ID",
        type: "text",
        required: true,
        searchable: true,
        showInList: false,
        showInReceipt: false,
        options: [],
        active: true,
      },
      {
        id: "shelf_count",
        label: "Shelf Count",
        type: "number",
        required: false,
        searchable: false,
        showInList: false,
        showInReceipt: false,
        options: [],
        active: true,
      },
    ],
    { tax_exempt_id: "", shelf_count: "abc" }
  );
  assert.equal(errors.tax_exempt_id, "Required");
  assert.equal(errors.shelf_count, "Must be a valid number");
});
