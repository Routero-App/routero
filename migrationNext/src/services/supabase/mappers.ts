import type {
  BaseLocation,
  CompanyConfig,
  Customer,
  CustomerSpecialPrice,
  DeliveryStatus,
  InventoryMovement,
  InventoryMovementType,
  Payment,
  PaymentApplication,
  PriceTierCode,
  Product,
  ProductVariant,
  RoleProfile,
  Sale,
  SaleDocType,
  SaleLine,
  SalePaymentMethod,
  SalePaymentStatus,
  Truck,
} from "../../types/domain";
import { createEmptyCompanyConfig } from "../../lib/calculations";
import { normalizeBrand } from "../../lib/brand";
import { normalizeCustomization } from "../../lib/customization";
import { normalizeBase } from "../../lib/bases";

type RawRecord = Record<string, unknown>;

function str(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : v === null || v === undefined ? fallback : String(v);
}

function num(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function mapDocType(raw: unknown): SaleDocType {
  const s = str(raw).toLowerCase();
  return s.includes("cotiz") || s === "quote" ? "Quote" : "Sale";
}

function mapPaymentMethod(raw: unknown): SalePaymentMethod {
  const s = str(raw).toLowerCase();
  if (s === "credito" || s === "credit") return "Credit";
  if (s === "transferencia" || s === "transfer") return "Transfer";
  if (s === "zelle") return "Zelle";
  if (s === "cheque" || s === "check") return "Check";
  if (s === "tarjeta" || s === "card") return "Card";
  return "Cash";
}

function mapPaymentStatus(raw: unknown): SalePaymentStatus {
  const s = str(raw).toLowerCase();
  if (s === "pagado" || s === "paid") return "Paid";
  if (s === "parcial" || s === "partial") return "Partial";
  if (s === "anulado" || s === "void") return "Void";
  return "Pending";
}

function mapDeliveryStatus(raw: unknown): DeliveryStatus {
  const s = str(raw).toLowerCase();
  if (s.includes("camino") || s.includes("route") || s.includes("out")) return "Out for delivery";
  if (s.includes("entregad") || s.includes("deliver")) return "Delivered";
  if (s.includes("cancel")) return "Cancelled";
  if (s.includes("devuelt") || s.includes("return")) return "Returned";
  return "To dispatch";
}

export function deliveryStatusToDb(status: DeliveryStatus): string {
  switch (status) {
    case "Out for delivery":
      return "En camino";
    case "Delivered":
      return "Entregado";
    case "Cancelled":
      return "Cancelado";
    case "Returned":
      return "Devuelto";
    default:
      return "Por despachar";
  }
}

export function paymentMethodToDb(method: SalePaymentMethod): string {
  switch (method) {
    case "Credit":
      return "Crédito";
    case "Transfer":
      return "Transferencia";
    case "Zelle":
      return "Zelle";
    case "Check":
      return "Cheque";
    case "Card":
      return "Tarjeta";
    default:
      return "Efectivo";
  }
}

export function mapCustomerFromDb(row: RawRecord): Customer {
  const specialRaw = row.precios_especiales ?? row.special_prices;
  const specialPrices: CustomerSpecialPrice[] = [];
  if (Array.isArray(specialRaw)) {
    for (const item of specialRaw) {
      if (item && typeof item === "object") {
        const rec = item as RawRecord;
        specialPrices.push({
          variantId: str(rec.variante_id ?? rec.variantId),
          priceCents: Math.round(num(rec.precio_centavos ?? rec.priceCents)),
        });
      }
    }
  } else if (specialRaw && typeof specialRaw === "object") {
    for (const [variantId, val] of Object.entries(specialRaw as RawRecord)) {
      specialPrices.push({ variantId, priceCents: Math.round(num(val)) });
    }
  }

  const rawTier = str(row.lista_precio ?? row.price_tier, "P1").toUpperCase();
  const priceTier: PriceTierCode =
    rawTier === "P2" || rawTier === "P3" || rawTier === "P4" ? rawTier : "P1";

  return {
    id: str(row.id),
    code: str(row.codigo ?? row.code),
    name: str(row.nombre ?? row.name),
    contactName: str(row.contacto ?? row.contact_name),
    phone: str(row.telefono ?? row.phone),
    email: str(row.correo ?? row.email),
    address: str(row.direccion ?? row.address),
    city: str(row.ciudad ?? row.city),
    state: str(row.estado ?? row.state),
    zip: str(row.codigo_postal ?? row.zip),
    zone: str(row.zona ?? row.zone),
    priceTier,
    creditDays: Math.max(0, Math.round(num(row.dias_credito ?? row.credit_days))),
    creditLimitCents: Math.max(0, Math.round(num(row.limite_credito_centavos ?? row.credit_limit_cents))),
    notes: str(row.notas ?? row.notes),
    active: row.activo !== false && str(row.estado_cliente) !== "Inactivo",
    customValues:
      row.campos && typeof row.campos === "object" && !Array.isArray(row.campos)
        ? (row.campos as Record<string, string | number | boolean>)
        : {},
    specialPrices,
    createdAt: str(row.creado_en ?? row.created_at),
    updatedAt: str(row.actualizado_en ?? row.updated_at),
    version: typeof row.version === "number" ? row.version : undefined,
  };
}

export function mapCustomerToDbPayload(customer: Customer): RawRecord {
  const specialMap: Record<string, number> = {};
  for (const sp of customer.specialPrices) {
    specialMap[sp.variantId] = sp.priceCents;
  }
  return {
    id: customer.id,
    codigo: customer.code,
    nombre: customer.name,
    contacto: customer.contactName,
    telefono: customer.phone,
    correo: customer.email,
    direccion: customer.address,
    ciudad: customer.city,
    estado: customer.state,
    codigo_postal: customer.zip,
    zona: customer.zone,
    lista_precio: customer.priceTier,
    dias_credito: customer.creditDays,
    limite_credito_centavos: customer.creditLimitCents,
    notas: customer.notes,
    activo: customer.active,
    precios_especiales: specialMap,
    campos: customer.customValues,
  };
}

export function mapVariantFromDb(row: RawRecord): ProductVariant {
  const rawPrices = (row.precios_centavos ?? row.prices_cents ?? {}) as RawRecord;
  const p1 = Math.round(num(rawPrices.P1 ?? row.precio_p1_centavos ?? row.precio1));
  return {
    id: str(row.id),
    sku: str(row.sku),
    barcode: str(row.codigo_barras ?? row.barcode),
    presentation: str(row.presentacion ?? row.presentation),
    unitsPerCase: Math.max(1, Math.round(num(row.unidades_caja ?? row.units_per_case, 1))),
    pricesCents: {
      P1: p1,
      P2: Math.round(num(rawPrices.P2 ?? row.precio_p2_centavos, p1)),
      P3: Math.round(num(rawPrices.P3 ?? row.precio_p3_centavos, p1)),
      P4: Math.round(num(rawPrices.P4 ?? row.precio_p4_centavos, p1)),
    },
    costCents: Math.max(0, Math.round(num(row.costo_centavos ?? row.cost_cents))),
    stockCases: Math.max(0, Math.round(num(row.existencias_cajas ?? row.stock_cases))),
    minStockCases: Math.max(0, Math.round(num(row.min_cajas ?? row.min_stock_cases))),
    photoUrl: typeof row.foto_url === "string" ? row.foto_url : typeof row.photo_url === "string" ? row.photo_url : null,
    active: row.activo !== false,
    version: typeof row.version === "number" ? row.version : undefined,
  };
}

export function mapProductFromDb(row: RawRecord): Product {
  const rawVariants = Array.isArray(row.variantes)
    ? row.variantes
    : Array.isArray(row.variants)
    ? row.variants
    : [];
  return {
    id: str(row.id),
    name: str(row.nombre ?? row.name),
    category: str(row.categoria ?? row.category),
    brand: str(row.marca ?? row.brand),
    taxable: row.gravable !== false && row.taxable !== false,
    notes: str(row.notas ?? row.notes),
    active: row.activo !== false,
    customValues:
      row.campos && typeof row.campos === "object" && !Array.isArray(row.campos)
        ? (row.campos as Record<string, string | number | boolean>)
        : {},
    variants: rawVariants.map((v) => mapVariantFromDb(v as RawRecord)),
    createdAt: str(row.creado_en ?? row.created_at),
    updatedAt: str(row.actualizado_en ?? row.updated_at),
    version: typeof row.version === "number" ? row.version : undefined,
  };
}

export function mapSaleFromDb(row: RawRecord): Sale {
  const rawLines = Array.isArray(row.lineas)
    ? row.lineas
    : Array.isArray(row.lines)
    ? row.lines
    : [];
  const lines: SaleLine[] = rawLines.map((l) => {
    const rec = l as RawRecord;
    return {
      productId: str(rec.producto_id ?? rec.productId),
      variantId: str(rec.variante_id ?? rec.variantId),
      productName: str(rec.producto_nombre ?? rec.productName),
      presentation: str(rec.presentacion ?? rec.presentation),
      sku: str(rec.sku),
      cases: Math.max(0, Math.round(num(rec.cajas ?? rec.cases))),
      unitPriceCents: Math.round(num(rec.precio_unitario_centavos ?? rec.unitPriceCents)),
      listPriceCents: Math.round(num(rec.precio_lista_centavos ?? rec.listPriceCents)),
      discountCents: Math.round(num(rec.descuento_centavos ?? rec.discountCents)),
      lineTotalCents: Math.round(num(rec.total_centavos ?? rec.lineTotalCents)),
      costCents: Math.round(num(rec.costo_centavos ?? rec.costCents)),
      customPrice: !!rec.precio_personalizado || !!rec.customPrice,
      priceAlert: !!rec.alerta_precio || !!rec.priceAlert,
    };
  });

  const deliv = ((row.entrega ?? row.delivery ?? {}) as RawRecord);

  return {
    id: str(row.id),
    ticketNumber: str(row.folio ?? row.ticket ?? row.ticketNumber),
    docType: mapDocType(row.tipo ?? row.docType),
    date: str(row.fecha ?? row.date),
    customerId: str(row.cliente_id ?? row.customerId),
    customerName: str(row.cliente_nombre ?? row.customerName),
    sellerId: str(row.vendedor_id ?? row.sellerId),
    sellerName: str(row.vendedor_nombre ?? row.sellerName),
    paymentMethod: mapPaymentMethod(row.metodo_pago ?? row.paymentMethod),
    paymentStatus: mapPaymentStatus(row.estado_pago ?? row.paymentStatus),
    dueDate: str(row.vencimiento ?? row.dueDate),
    subtotalCents: Math.round(num(row.subtotal_centavos ?? row.subtotalCents)),
    discountCents: Math.round(num(row.descuento_centavos ?? row.discountCents)),
    taxCents: Math.round(num(row.impuesto_centavos ?? row.taxCents)),
    totalCents: Math.round(num(row.total_centavos ?? row.totalCents)),
    paidCents: Math.round(num(row.pagado_centavos ?? row.paidCents)),
    notes: str(row.notas ?? row.notes),
    lines,
    delivery: {
      status: mapDeliveryStatus(deliv.estado ?? row.estado_entrega),
      truckId: str(deliv.camion_id ?? row.camion_id),
      driverName: str(deliv.chofer ?? row.chofer),
      scheduledDate: str(deliv.fecha_programada ?? row.fecha_programada),
      deliveredDate: str(deliv.fecha_entrega ?? row.fecha_entrega),
      routeOrder: Math.round(num(deliv.orden ?? row.orden_ruta)),
      signatureDataUrl: typeof deliv.firma === "string" ? deliv.firma : null,
      receivedBy: str(deliv.recibio ?? row.recibio),
      notes: str(deliv.notas),
    },
    voided: !!row.anulada || !!row.voided,
    voidReason: str(row.motivo_anulacion ?? row.voidReason),
    voidedAt: str(row.anulada_en ?? row.voidedAt),
    hasPriceAlert: !!row.alerta_precio || lines.some((l) => l.priceAlert),
    createdAt: str(row.creado_en ?? row.created_at),
    updatedAt: str(row.actualizado_en ?? row.updated_at),
    version: typeof row.version === "number" ? row.version : undefined,
  };
}

export function mapPaymentFromDb(row: RawRecord): Payment {
  const rawApps = Array.isArray(row.aplicaciones)
    ? row.aplicaciones
    : Array.isArray(row.applications)
    ? row.applications
    : [];
  const applications: PaymentApplication[] = rawApps.map((a) => {
    const rec = a as RawRecord;
    return {
      saleId: str(rec.venta_id ?? rec.saleId),
      ticketNumber: str(rec.folio ?? rec.ticketNumber),
      amountCents: Math.round(num(rec.monto_centavos ?? rec.amountCents)),
    };
  });
  const method = mapPaymentMethod(row.metodo ?? row.method);
  return {
    id: str(row.id),
    receiptNumber: str(row.recibo ?? row.receiptNumber),
    date: str(row.fecha ?? row.date),
    customerId: str(row.cliente_id ?? row.customerId),
    customerName: str(row.cliente_nombre ?? row.customerName),
    method: method === "Credit" ? "Cash" : method,
    amountCents: Math.round(num(row.monto_centavos ?? row.amountCents)),
    reference: str(row.referencia ?? row.reference),
    notes: str(row.notas ?? row.notes),
    collectorId: str(row.cobrador_id ?? row.collectorId),
    collectorName: str(row.cobrador_nombre ?? row.collectorName),
    applications,
    createdAt: str(row.creado_en ?? row.created_at),
    version: typeof row.version === "number" ? row.version : undefined,
  };
}

export function mapMovementFromDb(row: RawRecord): InventoryMovement {
  const rawType = str(row.tipo ?? row.type).toLowerCase();
  let type: InventoryMovementType = "adjustment";
  if (rawType.includes("entra") || rawType === "entry") type = "entry";
  else if (rawType.includes("devol") || rawType === "return") type = "return";
  else if (rawType.includes("vent") || rawType === "sale") type = "sale";
  else if (rawType.includes("anul") || rawType === "void") type = "void";

  return {
    id: str(row.id),
    date: str(row.fecha ?? row.creado_en ?? row.date),
    productId: str(row.producto_id ?? row.productId),
    variantId: str(row.variante_id ?? row.variantId),
    productName: str(row.producto_nombre ?? row.productName),
    presentation: str(row.presentacion ?? row.presentation),
    type,
    deltaCases: Math.round(num(row.delta_cajas ?? row.deltaCases)),
    previousCases: Math.round(num(row.anterior_cajas ?? row.previousCases)),
    resultingCases: Math.round(num(row.nuevo_cajas ?? row.resultingCases)),
    reason: str(row.motivo ?? row.reason),
    userId: str(row.usuario_id ?? row.userId),
    userName: str(row.usuario_nombre ?? row.userName),
    referenceId: str(row.referencia_id ?? row.referenceId),
  };
}

export function mapTruckFromDb(row: RawRecord): Truck {
  return {
    id: str(row.id),
    name: str(row.nombre ?? row.name),
    plate: str(row.placa ?? row.plate),
    driver: str(row.chofer ?? row.driver),
    driverUserId: typeof row.chofer_id === "string" ? row.chofer_id : undefined,
    active: row.activo !== false,
    departureBaseId: str(row.base_salida_id ?? row.departureBaseId) || undefined,
    parkingBaseId: str(row.base_estacionamiento_id ?? row.parkingBaseId) || undefined,
  };
}

export function mapBaseFromDb(row: RawRecord): BaseLocation {
  const rawTypes = Array.isArray(row.tipos) ? row.tipos : Array.isArray(row.types) ? row.types : [];
  const types = rawTypes.map((t) => {
    const s = str(t).toLowerCase();
    if (s === "salida" || s === "departure") return "departure";
    if (s === "estacionamiento" || s === "parking") return "parking";
    return null;
  }).filter((x): x is "departure" | "parking" => x !== null);

  return normalizeBase({
    id: str(row.id),
    name: str(row.nombre ?? row.name),
    types,
    address: str(row.direccion ?? row.address),
    notes: str(row.notas ?? row.notes),
    lat: row.lat as number | null,
    lng: row.lng as number | null,
    active: row.activo !== false,
    defaultDeparture: !!(row.defecto_salida ?? row.defaultDeparture),
    defaultParking: !!(row.defecto_estacionamiento ?? row.defaultParking),
    version: typeof row.version === "number" ? row.version : undefined,
    remote: true,
  });
}

export function mapCompanyConfigFromDb(row: RawRecord): CompanyConfig {
  const empty = createEmptyCompanyConfig();
  const brandRaw = (row.marca ?? row.brand ?? {}) as RawRecord;
  const custRaw = (row.personalizacion ?? row.customization ?? {}) as RawRecord;

  return {
    ...empty,
    companyName: str(row.empresa ?? row.nombre ?? row.companyName),
    phone: str(row.telefono ?? row.phone),
    address: str(row.direccion ?? row.address),
    city: str(row.ciudad ?? row.city),
    state: str(row.estado ?? row.state),
    zip: str(row.codigo_postal ?? row.zip),
    taxId: str(row.rfc ?? row.tax_id ?? row.taxId),
    taxRateBps: Math.max(0, Math.round(num(row.impuesto_bps ?? row.taxRateBps))),
    invoicePrefix: str(row.prefijo_folio ?? row.invoicePrefix),
    nextTicketNumber: Math.max(1, Math.round(num(row.siguiente_folio ?? row.nextTicketNumber, 1001))),
    currency: str(row.moneda ?? row.currency, "USD"),
    deliveryDays: Array.isArray(row.dias_entrega)
      ? row.dias_entrega.map((d) => Math.round(num(d)))
      : empty.deliveryDays,
    zones: Array.isArray(row.zonas)
      ? row.zonas.map((z) => ({
          name: str((z as RawRecord).nombre ?? (z as RawRecord).name),
          days: Array.isArray((z as RawRecord).dias)
            ? ((z as RawRecord).dias as unknown[]).map((d) => Math.round(num(d)))
            : [],
        }))
      : [],
    brand: normalizeBrand({
      primaryColor: str(brandRaw.color_barra ?? brandRaw.primaryColor, empty.brand.primaryColor),
      accentColor: str(brandRaw.color_marca ?? brandRaw.accentColor, empty.brand.accentColor),
      themeMode: brandRaw.modo === "degradado" || brandRaw.themeMode === "gradient" ? "gradient" : "solid",
      logoDataUrl: (brandRaw.logo as string | null) ?? (brandRaw.logoDataUrl as string | null) ?? null,
      logoLightDataUrl: (brandRaw.logo_claro as string | null) ?? (brandRaw.logoLightDataUrl as string | null) ?? null,
    }),
    customization: normalizeCustomization(custRaw as Partial<CompanyConfig["customization"]>),
    bases: Array.isArray(row.bases) ? row.bases.map((b) => mapBaseFromDb(b as RawRecord)) : [],
    updatedAt: str(row.actualizado_en ?? row.updated_at),
  };
}

export function mapRoleProfileFromDb(row: RawRecord): RoleProfile {
  return {
    id: str(row.id),
    name: str(row.nombre ?? row.name),
    description: str(row.descripcion ?? row.description),
    isSystem: !!row.sistema || !!row.isSystem,
    isOwner: !!row.es_dueno || !!row.isOwner,
    permissions: Array.isArray(row.permisos)
      ? row.permisos.map((p) => str(p)) as RoleProfile["permissions"]
      : [],
  };
}
