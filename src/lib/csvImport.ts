import type { Customer, PriceTierCode, Product } from "../types/domain";
import { csvParse, normalizeSearchText, parseCents, parseStrictInt, todayISO } from "./format";

export type ImportEntityType = "customers" | "products";

export interface ImportValidationResult<T> {
  validRows: T[];
  errors: { rowNumber: number; message: string }[];
  duplicateCount: number;
}

const CUSTOMER_FIELD_ALIASES: Record<string, string[]> = {
  code: ["code", "codigo", "id", "customer_code", "clave"],
  name: ["name", "nombre", "business", "razon_social", "cliente", "customer"],
  contactName: ["contact", "contacto", "contact_name"],
  phone: ["phone", "telefono", "tel", "mobile", "celular"],
  email: ["email", "correo", "mail"],
  address: ["address", "direccion", "street", "calle"],
  city: ["city", "ciudad"],
  state: ["state", "estado", "province"],
  zip: ["zip", "cp", "postal", "postal_code"],
  zone: ["zone", "zona", "route", "ruta"],
  priceTier: ["tier", "price_tier", "lista", "precio"],
  creditDays: ["credit_days", "dias_credito", "terms"],
  creditLimit: ["credit_limit", "limite_credito"],
  notes: ["notes", "notas"],
};

const PRODUCT_FIELD_ALIASES: Record<string, string[]> = {
  sku: ["sku", "code", "codigo", "clave"],
  barcode: ["barcode", "codigo_barras", "ean", "upc"],
  name: ["name", "nombre", "product", "producto"],
  category: ["category", "categoria", "familia"],
  brand: ["brand", "marca"],
  presentation: ["presentation", "presentacion", "size", "tamano", "variant"],
  unitsPerCase: ["units_per_case", "unidades_caja", "upc_units", "units"],
  p1: ["p1", "price", "precio", "precio_1", "price_1"],
  p2: ["p2", "precio_2", "price_2"],
  p3: ["p3", "precio_3", "price_3"],
  p4: ["p4", "precio_4", "price_4"],
  cost: ["cost", "costo"],
  stockCases: ["stock", "stock_cases", "existencia", "cajas"],
  minStockCases: ["min_stock", "stock_min", "minimo"],
  taxable: ["taxable", "gravable", "iva", "tax"],
};

export function autoMapCsvHeaders(
  headers: string[],
  entity: ImportEntityType
): Record<string, number> {
  const aliases = entity === "customers" ? CUSTOMER_FIELD_ALIASES : PRODUCT_FIELD_ALIASES;
  const mapping: Record<string, number> = {};
  const normalizedHeaders = headers.map((h) => normalizeSearchText(h).replace(/[^a-z0-9]+/g, "_"));

  for (const [field, candidates] of Object.entries(aliases)) {
    const idx = normalizedHeaders.findIndex((h) => candidates.includes(h));
    if (idx >= 0) mapping[field] = idx;
  }
  return mapping;
}

function readCell(row: string[], idx: number | undefined): string {
  if (idx === undefined || idx < 0 || idx >= row.length) return "";
  return String(row[idx] || "").trim();
}

export function validateCustomerImportRows(
  rawCsv: string,
  mapping: Record<string, number>,
  existingCustomers: Customer[]
): ImportValidationResult<Customer> {
  const rows = csvParse(rawCsv);
  if (rows.length < 2) {
    return { validRows: [], errors: [{ rowNumber: 1, message: "No data rows found." }], duplicateCount: 0 };
  }

  const seenCodes = new Set(
    existingCustomers.map((c) => normalizeSearchText(c.code)).filter(Boolean)
  );
  const seenNames = new Set(
    existingCustomers.map((c) => normalizeSearchText(c.name)).filter(Boolean)
  );

  const validRows: Customer[] = [];
  const errors: { rowNumber: number; message: string }[] = [];
  let duplicateCount = 0;
  const now = new Date().toISOString();

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const rowNumber = i + 1;
    const name = readCell(row, mapping.name);
    if (!name) {
      errors.push({ rowNumber, message: "Missing customer name." });
      continue;
    }

    const code = readCell(row, mapping.code) || `CL-${String(i).padStart(4, "0")}`;
    const normCode = normalizeSearchText(code);
    const normName = normalizeSearchText(name);
    if (seenCodes.has(normCode) || seenNames.has(normName)) {
      duplicateCount++;
      continue;
    }
    seenCodes.add(normCode);
    seenNames.add(normName);

    const rawTier = readCell(row, mapping.priceTier).toUpperCase();
    const priceTier: PriceTierCode =
      rawTier === "P2" || rawTier === "P3" || rawTier === "P4" ? rawTier : "P1";

    validRows.push({
      id: `cust_${Date.now().toString(36)}_${i}`,
      code,
      name,
      contactName: readCell(row, mapping.contactName),
      phone: readCell(row, mapping.phone),
      email: readCell(row, mapping.email),
      address: readCell(row, mapping.address),
      city: readCell(row, mapping.city),
      state: readCell(row, mapping.state),
      zip: readCell(row, mapping.zip),
      zone: readCell(row, mapping.zone),
      priceTier,
      creditDays: Math.max(0, parseStrictInt(readCell(row, mapping.creditDays), 0)),
      creditLimitCents: Math.max(0, parseCents(readCell(row, mapping.creditLimit))),
      notes: readCell(row, mapping.notes),
      active: true,
      customValues: {},
      specialPrices: [],
      createdAt: now,
      updatedAt: now,
    });
  }

  return { validRows, errors, duplicateCount };
}

export function validateProductImportRows(
  rawCsv: string,
  mapping: Record<string, number>,
  existingProducts: Product[]
): ImportValidationResult<Product> {
  const rows = csvParse(rawCsv);
  if (rows.length < 2) {
    return { validRows: [], errors: [{ rowNumber: 1, message: "No data rows found." }], duplicateCount: 0 };
  }

  const existingSkus = new Set<string>();
  for (const prod of existingProducts) {
    for (const v of prod.variants) {
      if (v.sku) existingSkus.add(normalizeSearchText(v.sku));
    }
  }

  const validRows: Product[] = [];
  const errors: { rowNumber: number; message: string }[] = [];
  let duplicateCount = 0;
  const now = `${todayISO()}T00:00:00.000Z`;

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const rowNumber = i + 1;
    const name = readCell(row, mapping.name);
    if (!name) {
      errors.push({ rowNumber, message: "Missing product name." });
      continue;
    }

    const sku = readCell(row, mapping.sku) || `SKU-${String(i).padStart(4, "0")}`;
    const normSku = normalizeSearchText(sku);
    if (existingSkus.has(normSku)) {
      duplicateCount++;
      continue;
    }
    existingSkus.add(normSku);

    const p1 = Math.max(0, parseCents(readCell(row, mapping.p1)));
    const p2 = Math.max(0, parseCents(readCell(row, mapping.p2))) || p1;
    const p3 = Math.max(0, parseCents(readCell(row, mapping.p3))) || p1;
    const p4 = Math.max(0, parseCents(readCell(row, mapping.p4))) || p1;
    const unitsPerCase = Math.max(1, parseStrictInt(readCell(row, mapping.unitsPerCase), 1));
    const taxableRaw = normalizeSearchText(readCell(row, mapping.taxable));
    const taxable = taxableRaw === "false" || taxableRaw === "no" || taxableRaw === "0" ? false : true;

    validRows.push({
      id: `prod_${Date.now().toString(36)}_${i}`,
      name,
      category: readCell(row, mapping.category),
      brand: readCell(row, mapping.brand),
      taxable,
      notes: "",
      active: true,
      customValues: {},
      variants: [
        {
          id: `var_${Date.now().toString(36)}_${i}`,
          sku,
          barcode: readCell(row, mapping.barcode),
          presentation: readCell(row, mapping.presentation) || "Standard",
          unitsPerCase,
          pricesCents: { P1: p1, P2: p2, P3: p3, P4: p4 },
          costCents: Math.max(0, parseCents(readCell(row, mapping.cost))),
          stockCases: Math.max(0, parseStrictInt(readCell(row, mapping.stockCases), 0)),
          minStockCases: Math.max(0, parseStrictInt(readCell(row, mapping.minStockCases), 0)),
          photoUrl: null,
          active: true,
        },
      ],
      createdAt: now,
      updatedAt: now,
    });
  }

  return { validRows, errors, duplicateCount };
}
