import type {
  BaseLocation,
  BusinessStoreData,
  CompanyBrand,
  CompanyConfig,
  Customer,
  CustomizationConfig,
  OutboxMutation,
  Payment,
  Product,
  Sale,
  Truck,
} from "../../types/domain";
import { createEmptyCompanyConfig } from "../../lib/calculations";
import { getSupabaseClient } from "./client";
import {
  deliveryStatusToDb,
  mapBaseFromDb,
  mapCompanyConfigFromDb,
  mapCustomerFromDb,
  mapCustomerToDbPayload,
  mapMovementFromDb,
  mapPaymentFromDb,
  mapProductFromDb,
  mapSaleFromDb,
  mapTruckFromDb,
  paymentMethodToDb,
} from "./mappers";

type RawRecord = Record<string, unknown>;

const DB_NAME = "routero_store_v2";
const DB_VERSION = 1;
const STORE_NAME = "company_state";

export function createEmptyStoreData(): BusinessStoreData {
  return {
    config: createEmptyCompanyConfig(),
    customers: [],
    products: [],
    sales: [],
    payments: [],
    movements: [],
    trucks: [],
    reps: [],
    profiles: [],
    outbox: [],
    lastCursor: null,
  };
}

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadLocalCompanyStore(companyId: string): Promise<BusinessStoreData> {
  if (!companyId) return createEmptyStoreData();
  const db = await openIdb();
  if (!db) return createEmptyStoreData();
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(companyId);
      req.onsuccess = () => {
        const data = req.result as BusinessStoreData | undefined;
        resolve(data || createEmptyStoreData());
      };
      req.onerror = () => resolve(createEmptyStoreData());
    } catch {
      resolve(createEmptyStoreData());
    }
  });
}

export async function saveLocalCompanyStore(companyId: string, data: BusinessStoreData): Promise<void> {
  if (!companyId) return;
  const db = await openIdb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      store.put(data, companyId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearAllLocalCompanyStores(): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    if ("indexedDB" in window) {
      await new Promise<void>((resolve) => {
        const req = window.indexedDB.deleteDatabase(DB_NAME);
        req.onsuccess = () => resolve();
        req.onerror = () => resolve();
        req.onblocked = () => resolve();
      });
    }
  } catch {
    // Ignore IndexedDB wipe errors
  }
}

function upsertById<T extends { id: string }>(list: T[], incoming: T[]): T[] {
  const map = new Map<string, T>();
  for (const item of list) map.set(item.id, item);
  for (const item of incoming) map.set(item.id, item);
  return Array.from(map.values());
}

export async function pullCompanyChangesFromSupabase(
  companyId: string,
  current: BusinessStoreData
): Promise<BusinessStoreData> {
  const sb = getSupabaseClient();
  if (!sb || !companyId) return current;

  let next = { ...current };
  let cursor = current.lastCursor;

  // Try compact initial snapshot if no cursor exists yet
  if (!cursor) {
    const compact = await sb.rpc("routero_sync_compacto", {
      p_empresa: companyId,
      p_dias: 90,
    });
    if (!compact.error && compact.data && typeof compact.data === "object") {
      const d = compact.data as RawRecord;
      if (d.empresa) {
        next.config = mapCompanyConfigFromDb(d.empresa as RawRecord);
      }
      if (Array.isArray(d.clientes)) {
        next.customers = (d.clientes as RawRecord[]).map(mapCustomerFromDb);
      }
      if (Array.isArray(d.productos)) {
        next.products = (d.productos as RawRecord[]).map(mapProductFromDb);
      }
      if (Array.isArray(d.ventas)) {
        next.sales = (d.ventas as RawRecord[]).map(mapSaleFromDb);
      }
      if (Array.isArray(d.abonos)) {
        next.payments = (d.abonos as RawRecord[]).map(mapPaymentFromDb);
      }
      if (Array.isArray(d.movimientos)) {
        next.movements = (d.movimientos as RawRecord[]).map(mapMovementFromDb);
      }
      if (Array.isArray(d.camiones)) {
        next.trucks = (d.camiones as RawRecord[]).map(mapTruckFromDb);
      }
      if (Array.isArray(d.bases)) {
        next.config = {
          ...next.config,
          bases: (d.bases as RawRecord[]).map(mapBaseFromDb),
        };
      }
      if (d.cursor) {
        cursor = String(d.cursor);
      }
    }
  }

  const changes = await sb.rpc("routero_cambios_desde", {
    p_empresa: companyId,
    p_desde: cursor,
  });

  if (!changes.error && changes.data && typeof changes.data === "object") {
    const d = changes.data as RawRecord;
    if (d.empresa) {
      next.config = mapCompanyConfigFromDb(d.empresa as RawRecord);
    }
    if (Array.isArray(d.clientes)) {
      next.customers = upsertById(next.customers, (d.clientes as RawRecord[]).map(mapCustomerFromDb));
    }
    if (Array.isArray(d.productos)) {
      next.products = upsertById(next.products, (d.productos as RawRecord[]).map(mapProductFromDb));
    }
    if (Array.isArray(d.ventas)) {
      next.sales = upsertById(next.sales, (d.ventas as RawRecord[]).map(mapSaleFromDb));
    }
    if (Array.isArray(d.abonos)) {
      next.payments = upsertById(next.payments, (d.abonos as RawRecord[]).map(mapPaymentFromDb));
    }
    if (Array.isArray(d.movimientos)) {
      next.movements = upsertById(
        next.movements,
        (d.movimientos as RawRecord[]).map(mapMovementFromDb)
      );
    }
    if (Array.isArray(d.camiones)) {
      next.trucks = (d.camiones as RawRecord[]).map(mapTruckFromDb);
    }
    if (Array.isArray(d.bases)) {
      next.config = {
        ...next.config,
        bases: (d.bases as RawRecord[]).map(mapBaseFromDb),
      };
    }
    if (d.cursor) {
      next = { ...next, lastCursor: String(d.cursor) };
    }
  }

  return next;
}

export async function dispatchOutboxMutation(
  companyId: string,
  mutation: OutboxMutation
): Promise<{ ok: boolean; permanentFailure?: boolean; error?: string }> {
  const sb = getSupabaseClient();
  if (!sb || !companyId) return { ok: false, error: "Supabase not connected" };

  try {
    switch (mutation.type) {
      case "upsert_customer": {
        const customer = mutation.payload.customer as Customer;
        const { error } = await sb.rpc("routero_aplicar", {
          p_empresa: companyId,
          p_entidad: "cliente",
          p_datos: mapCustomerToDbPayload(customer),
        });
        if (error) throw error;
        return { ok: true };
      }
      case "confirm_sale": {
        const sale = mutation.payload.sale as Sale;
        const { error } = await sb.rpc("routero_venta_confirmar", {
          p_empresa: companyId,
          p_venta: {
            id: sale.id,
            folio: sale.ticketNumber,
            tipo: sale.docType === "Quote" ? "Cotización" : "Venta",
            fecha: sale.date,
            cliente_id: sale.customerId,
            metodo_pago: paymentMethodToDb(sale.paymentMethod),
            vencimiento: sale.dueDate,
            subtotal_centavos: sale.subtotalCents,
            descuento_centavos: sale.discountCents,
            impuesto_centavos: sale.taxCents,
            total_centavos: sale.totalCents,
            pagado_centavos: sale.paidCents,
            notas: sale.notes,
            estado_entrega: deliveryStatusToDb(sale.delivery.status),
            camion_id: sale.delivery.truckId || null,
            fecha_programada: sale.delivery.scheduledDate || null,
            lineas: sale.lines.map((l) => ({
              producto_id: l.productId,
              variante_id: l.variantId,
              cajas: l.cases,
              precio_unitario_centavos: l.unitPriceCents,
              precio_lista_centavos: l.listPriceCents,
              descuento_centavos: l.discountCents,
              total_centavos: l.lineTotalCents,
            })),
          },
        });
        if (error) throw error;
        return { ok: true };
      }
      case "void_sale": {
        const { error } = await sb.rpc("routero_venta_anular", {
          p_empresa: companyId,
          p_venta_id: mutation.payload.saleId,
          p_motivo: mutation.payload.reason,
        });
        if (error) throw error;
        return { ok: true };
      }
      case "register_payment": {
        const payment = mutation.payload.payment as Payment;
        const { error } = await sb.rpc("routero_abono_registrar", {
          p_empresa: companyId,
          p_abono: {
            id: payment.id,
            recibo: payment.receiptNumber,
            fecha: payment.date,
            cliente_id: payment.customerId,
            metodo: paymentMethodToDb(payment.method),
            monto_centavos: payment.amountCents,
            referencia: payment.reference,
            notas: payment.notes,
            aplicaciones: payment.applications.map((a) => ({
              venta_id: a.saleId,
              monto_centavos: a.amountCents,
            })),
          },
        });
        if (error) throw error;
        return { ok: true };
      }
      case "save_delivery": {
        const sale = mutation.payload.sale as Sale;
        const { error } = await sb.rpc("routero_ruta_guardar", {
          p_empresa: companyId,
          p_venta_id: sale.id,
          p_estado: deliveryStatusToDb(sale.delivery.status),
          p_camion_id: sale.delivery.truckId || null,
          p_orden: sale.delivery.routeOrder,
          p_fecha_programada: sale.delivery.scheduledDate || null,
          p_firma: sale.delivery.signatureDataUrl,
          p_recibio: sale.delivery.receivedBy || null,
          p_notas: sale.delivery.notes || null,
        });
        if (error) throw error;
        return { ok: true };
      }
      case "save_product": {
        const product = mutation.payload.product as Product;
        const { error } = await sb.rpc("routero_variante_guardar", {
          p_empresa: companyId,
          p_producto: {
            id: product.id,
            nombre: product.name,
            categoria: product.category,
            marca: product.brand,
            gravable: product.taxable,
            notas: product.notes,
            activo: product.active,
            campos: product.customValues,
            variantes: product.variants.map((v) => ({
              id: v.id,
              sku: v.sku,
              codigo_barras: v.barcode,
              presentacion: v.presentation,
              unidades_caja: v.unitsPerCase,
              precios_centavos: v.pricesCents,
              costo_centavos: v.costCents,
              existencias_cajas: v.stockCases,
              min_cajas: v.minStockCases,
              foto_url: v.photoUrl,
              activo: v.active,
            })),
          },
        });
        if (error) throw error;
        return { ok: true };
      }
      case "inventory_movement": {
        const { error } = await sb.rpc("routero_inventario_registrar", {
          p_empresa: companyId,
          p_movimiento: mutation.payload.movement,
        });
        if (error) throw error;
        return { ok: true };
      }
      case "save_base": {
        const base = mutation.payload.base as BaseLocation;
        const { error } = await sb.rpc("routero_base_guardar", {
          p_empresa: companyId,
          p_base: {
            id: base.id,
            nombre: base.name,
            tipos: base.types.map((t) => (t === "departure" ? "salida" : "estacionamiento")),
            direccion: base.address,
            notas: base.notes,
            lat: base.lat,
            lng: base.lng,
            activo: base.active,
            defecto_salida: base.defaultDeparture,
            defecto_estacionamiento: base.defaultParking,
          },
        });
        if (error) throw error;
        return { ok: true };
      }
      case "save_truck": {
        const truck = mutation.payload.truck as Truck;
        const { error } = await sb.rpc("routero_camion_guardar", {
          p_empresa: companyId,
          p_camion: {
            id: truck.id,
            nombre: truck.name,
            placa: truck.plate,
            chofer: truck.driver,
            chofer_id: truck.driverUserId || null,
            activo: truck.active,
            base_salida_id: truck.departureBaseId || null,
            base_estacionamiento_id: truck.parkingBaseId || null,
          },
        });
        if (error) throw error;
        return { ok: true };
      }
      case "save_brand": {
        const brand = mutation.payload.brand as CompanyBrand;
        const { error } = await sb.rpc("routero_guardar_marca", {
          p_empresa: companyId,
          p_marca: {
            color_barra: brand.primaryColor,
            color_marca: brand.accentColor,
            modo: brand.themeMode === "gradient" ? "degradado" : "solido",
            logo: brand.logoDataUrl,
            logo_claro: brand.logoLightDataUrl,
          },
        });
        if (error) throw error;
        return { ok: true };
      }
      case "save_customization": {
        const cust = mutation.payload.customization as CustomizationConfig;
        const { error } = await sb.rpc("routero_guardar_personalizacion", {
          p_empresa: companyId,
          p_personalizacion: cust,
        });
        if (error) throw error;
        return { ok: true };
      }
      case "save_config": {
        const cfg = mutation.payload.config as CompanyConfig;
        const { error } = await sb.rpc("routero_aplicar", {
          p_empresa: companyId,
          p_entidad: "config",
          p_datos: {
            empresa: cfg.companyName,
            telefono: cfg.phone,
            direccion: cfg.address,
            ciudad: cfg.city,
            estado: cfg.state,
            codigo_postal: cfg.zip,
            rfc: cfg.taxId,
            impuesto_bps: cfg.taxRateBps,
            prefijo_folio: cfg.invoicePrefix,
            siguiente_folio: cfg.nextTicketNumber,
            moneda: cfg.currency,
            dias_entrega: cfg.deliveryDays,
            zonas: cfg.zones.map((z) => ({ nombre: z.name, dias: z.days })),
            campos: cfg.customFields,
            recibo: cfg.receipt,
          },
        });
        if (error) throw error;
        return { ok: true };
      }
      default:
        return { ok: true };
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const code = (err as { code?: string })?.code || "";
    const permanent = code === "42501" || code === "P0001" || /^(22|23)\d{3}$/.test(code);
    return { ok: false, permanentFailure: permanent, error: message };
  }
}

export function subscribeRealtimeSignal(
  companyId: string,
  onSignal: () => void
): () => void {
  const sb = getSupabaseClient();
  if (!sb || !companyId) return () => {};
  const channel = sb
    .channel(`routero_senal_${companyId}`)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "routero_senal",
        filter: `empresa_id=eq.${companyId}`,
      },
      () => onSignal()
    )
    .subscribe();

  return () => {
    sb.removeChannel(channel);
  };
}
