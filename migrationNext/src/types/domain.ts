export type LanguageCode = "en" | "es";

export type PriceTierCode = "P1" | "P2" | "P3" | "P4";

export type SaleDocType = "Sale" | "Quote";
export type SalePaymentMethod = "Cash" | "Credit" | "Transfer" | "Zelle" | "Check" | "Card";
export type SalePaymentStatus = "Paid" | "Partial" | "Pending" | "Void";
export type DeliveryStatus = "To dispatch" | "Out for delivery" | "Delivered" | "Cancelled" | "Returned";
export type StockStatus = "ok" | "low" | "out" | "inactive";

export type PermissionKey =
  | "venta:crear"
  | "venta:ver_todas"
  | "venta:ver_propias"
  | "venta:editar_propia"
  | "venta:editar_cualquiera"
  | "venta:anular"
  | "venta:cambiar_precio"
  | "venta:cambiar_tipo"
  | "cotizacion:convertir"
  | "cobro:registrar"
  | "cobro:ver"
  | "cliente:ver"
  | "cliente:crear"
  | "cliente:editar"
  | "cliente:eliminar"
  | "cliente:credito"
  | "catalogo:ver"
  | "catalogo:ver_costo"
  | "catalogo:editar"
  | "inventario:ver"
  | "inventario:mover"
  | "entrega:ver"
  | "entrega:asignar"
  | "entrega:marcar"
  | "entrega:ruta_chofer"
  | "reporte:basico"
  | "reporte:financiero"
  | "equipo:ver"
  | "equipo:invitar"
  | "equipo:permisos"
  | "empresa:config"
  | "empresa:importar"
  | "empresa:exportar";

export type ModuleKey =
  | "pos"
  | "sales"
  | "customers"
  | "catalog"
  | "inventory"
  | "deliveries"
  | "payments"
  | "reports";

export interface CompanyBrand {
  primaryColor: string;
  accentColor: string;
  themeMode: "solid" | "gradient";
  logoDataUrl: string | null;
  logoLightDataUrl: string | null;
}

export interface VocabularyConfig {
  productSingular: string;
  productPlural: string;
  caseSingular: string;
  casePlural: string;
  pieceSingular: string;
  piecePlural: string;
  customerSingular: string;
  customerPlural: string;
  sellerSingular: string;
  sellerPlural: string;
  vehicleSingular: string;
  vehiclePlural: string;
  baseSingular: string;
  basePlural: string;
}

export interface CustomizationConfig {
  presetId: string;
  vocabulary: VocabularyConfig;
  modules: Record<ModuleKey, boolean>;
  themeMode: "light" | "dark";
  fontScale: "standard" | "serif" | "mono" | "rounded";
  catalogGroupDefault: boolean;
  posShowPhotos: boolean;
  posDefaultView: "grid" | "list";
  receiptFooterMessage: string;
}

export type CustomFieldType = "text" | "number" | "date" | "select" | "boolean";

export interface CustomFieldDef {
  id: string;
  label: string;
  type: CustomFieldType;
  required: boolean;
  searchable: boolean;
  showInList: boolean;
  showInReceipt: boolean;
  options: string[];
  active: boolean;
}

export type BaseType = "departure" | "parking";

export interface BaseLocation {
  id: string;
  name: string;
  types: BaseType[];
  address: string;
  notes: string;
  lat: number | null;
  lng: number | null;
  active: boolean;
  defaultDeparture: boolean;
  defaultParking: boolean;
  version?: number;
  remote?: boolean;
}

export interface Truck {
  id: string;
  name: string;
  plate: string;
  driver: string;
  driverUserId?: string;
  active: boolean;
  departureBaseId?: string;
  parkingBaseId?: string;
}

export interface DeliveryZone {
  name: string;
  days: number[];
}

export interface ReceiptConfig {
  paperMm: 58 | 80;
  charsPerLine: number;
  autoPrint: boolean;
  showSignature: boolean;
  showNotes: boolean;
  showBalance: boolean;
  showHeaderLogo: boolean;
  extraFeedLines: number;
  printerApp: "passprnt" | "system";
}

export interface CompanyConfig {
  companyName: string;
  phone: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  taxId: string;
  taxRateBps: number;
  invoicePrefix: string;
  nextTicketNumber: number;
  currency: string;
  deliveryDays: number[];
  zones: DeliveryZone[];
  priceTierNames: Record<PriceTierCode, string>;
  brand: CompanyBrand;
  customization: CustomizationConfig;
  customFields: {
    customers: CustomFieldDef[];
    products: CustomFieldDef[];
  };
  bases: BaseLocation[];
  receipt: ReceiptConfig;
  updatedAt?: string;
}

export interface CustomerSpecialPrice {
  variantId: string;
  priceCents: number;
}

export interface Customer {
  id: string;
  code: string;
  name: string;
  contactName: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  zone: string;
  priceTier: PriceTierCode;
  creditDays: number;
  creditLimitCents: number;
  notes: string;
  active: boolean;
  customValues: Record<string, string | number | boolean>;
  specialPrices: CustomerSpecialPrice[];
  createdAt: string;
  updatedAt: string;
  version?: number;
}

export interface ProductVariant {
  id: string;
  sku: string;
  barcode: string;
  presentation: string;
  unitsPerCase: number;
  pricesCents: Record<PriceTierCode, number>;
  costCents: number;
  stockCases: number;
  minStockCases: number;
  photoUrl: string | null;
  active: boolean;
  version?: number;
}

export interface Product {
  id: string;
  name: string;
  category: string;
  brand: string;
  taxable: boolean;
  notes: string;
  active: boolean;
  customValues: Record<string, string | number | boolean>;
  variants: ProductVariant[];
  createdAt: string;
  updatedAt: string;
  version?: number;
}

export interface SaleLine {
  productId: string;
  variantId: string;
  productName: string;
  presentation: string;
  sku: string;
  cases: number;
  unitPriceCents: number;
  listPriceCents: number;
  discountCents: number;
  lineTotalCents: number;
  costCents: number;
  customPrice: boolean;
  priceAlert: boolean;
}

export interface DeliveryInfo {
  status: DeliveryStatus;
  truckId: string;
  driverName: string;
  scheduledDate: string;
  deliveredDate: string;
  routeOrder: number;
  signatureDataUrl: string | null;
  receivedBy: string;
  notes: string;
}

export interface Sale {
  id: string;
  ticketNumber: string;
  docType: SaleDocType;
  date: string;
  customerId: string;
  customerName: string;
  sellerId: string;
  sellerName: string;
  paymentMethod: SalePaymentMethod;
  paymentStatus: SalePaymentStatus;
  dueDate: string;
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  totalCents: number;
  paidCents: number;
  notes: string;
  lines: SaleLine[];
  delivery: DeliveryInfo;
  voided: boolean;
  voidReason: string;
  voidedAt: string;
  hasPriceAlert: boolean;
  createdAt: string;
  updatedAt: string;
  version?: number;
}

export interface PaymentApplication {
  saleId: string;
  ticketNumber: string;
  amountCents: number;
}

export interface Payment {
  id: string;
  receiptNumber: string;
  date: string;
  customerId: string;
  customerName: string;
  method: Exclude<SalePaymentMethod, "Credit">;
  amountCents: number;
  reference: string;
  notes: string;
  collectorId: string;
  collectorName: string;
  applications: PaymentApplication[];
  createdAt: string;
  version?: number;
}

export type InventoryMovementType = "entry" | "adjustment" | "return" | "sale" | "void";

export interface InventoryMovement {
  id: string;
  date: string;
  productId: string;
  variantId: string;
  productName: string;
  presentation: string;
  type: InventoryMovementType;
  deltaCases: number;
  previousCases: number;
  resultingCases: number;
  reason: string;
  userId: string;
  userName: string;
  referenceId: string;
}

export interface RoleProfile {
  id: string;
  name: string;
  description: string;
  isSystem: boolean;
  isOwner: boolean;
  permissions: PermissionKey[];
}

export interface UserSession {
  userId: string;
  email: string;
  displayName: string;
  companyId: string;
  companyName: string;
  roleId: string;
  roleName: string;
  isOwner: boolean;
  permissions: PermissionKey[];
}

export interface MembershipSummary {
  companyId: string;
  companyName: string;
  roleId: string;
  roleName: string;
  isOwner: boolean;
  permissions: PermissionKey[];
  active: boolean;
}

export interface TeamMember {
  userId: string;
  email: string;
  displayName: string;
  roleId: string;
  roleName: string;
  active: boolean;
  isOwner: boolean;
  invitedAt?: string;
}

export interface OutboxMutation {
  id: string;
  type: string;
  payload: Record<string, unknown>;
  createdAt: string;
  attempts: number;
  lastError: string | null;
  status: "pending" | "syncing" | "rejected";
}

export interface SyncStatus {
  mode: "idle" | "syncing" | "offline" | "error";
  pendingCount: number;
  lastSyncedAt: string | null;
  lastError: string | null;
  online: boolean;
}

export interface AccessibilitySettings {
  v: 1;
  textScale: 100 | 115 | 130 | 150;
  contrast: boolean;
  reducedMotion: boolean;
  largeTargets: boolean;
  boldText: boolean;
  wideSpacing: boolean;
  readableFont: boolean;
  statusBorders: boolean;
}

export interface PlanCatalogItem {
  code: string;
  name: string;
  monthlyCents: number;
  annualMonthlyCents: number;
  includedSeats: number;
  extraSeatCents: number;
  assistedSetupCents: number | null;
  recommended: boolean;
  isCustom: boolean;
  features: string[];
}

export interface PlanAccessState {
  status: "trial" | "active" | "grace" | "readonly" | "suspended" | "unconfigured";
  planCode: string;
  planName: string;
  readOnly: boolean;
  reason: string;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  seatsUsed: number;
  seatsIncluded: number;
  canManageBilling: boolean;
}

export interface BusinessStoreData {
  config: CompanyConfig;
  customers: Customer[];
  products: Product[];
  sales: Sale[];
  payments: Payment[];
  movements: InventoryMovement[];
  trucks: Truck[];
  reps: { id: string; name: string }[];
  profiles: RoleProfile[];
  outbox: OutboxMutation[];
  lastCursor: string | null;
}
