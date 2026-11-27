import type { CustomizationConfig, ModuleKey, VocabularyConfig } from "../types/domain";

export interface VocabularyPreset {
  id: string;
  labelKey: string;
  vocabulary: VocabularyConfig;
}

export const VOCABULARY_PRESETS: VocabularyPreset[] = [
  {
    id: "general",
    labelKey: "pers.preset.general",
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
  },
  {
    id: "beverages",
    labelKey: "pers.preset.bebidas",
    vocabulary: {
      productSingular: "drink",
      productPlural: "drinks",
      caseSingular: "pack",
      casePlural: "packs",
      pieceSingular: "bottle",
      piecePlural: "bottles",
      customerSingular: "account",
      customerPlural: "accounts",
      sellerSingular: "route rep",
      sellerPlural: "route reps",
      vehicleSingular: "truck",
      vehiclePlural: "trucks",
      baseSingular: "depot",
      basePlural: "depots",
    },
  },
  {
    id: "bakery",
    labelKey: "pers.preset.panaderia",
    vocabulary: {
      productSingular: "item",
      productPlural: "items",
      caseSingular: "tray",
      casePlural: "trays",
      pieceSingular: "piece",
      piecePlural: "pieces",
      customerSingular: "store",
      customerPlural: "stores",
      sellerSingular: "driver",
      sellerPlural: "drivers",
      vehicleSingular: "van",
      vehiclePlural: "vans",
      baseSingular: "bakery",
      basePlural: "bakeries",
    },
  },
];

export const DEFAULT_CUSTOMIZATION: CustomizationConfig = {
  presetId: "general",
  vocabulary: VOCABULARY_PRESETS[0].vocabulary,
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
};

const ALL_MODULES: ModuleKey[] = [
  "pos",
  "sales",
  "customers",
  "catalog",
  "inventory",
  "deliveries",
  "payments",
  "reports",
];

export function normalizeCustomization(raw?: Partial<CustomizationConfig> | null): CustomizationConfig {
  const base = DEFAULT_CUSTOMIZATION;
  const vocab: VocabularyConfig = {
    productSingular: String(raw?.vocabulary?.productSingular || base.vocabulary.productSingular).trim() || base.vocabulary.productSingular,
    productPlural: String(raw?.vocabulary?.productPlural || base.vocabulary.productPlural).trim() || base.vocabulary.productPlural,
    caseSingular: String(raw?.vocabulary?.caseSingular || base.vocabulary.caseSingular).trim() || base.vocabulary.caseSingular,
    casePlural: String(raw?.vocabulary?.casePlural || base.vocabulary.casePlural).trim() || base.vocabulary.casePlural,
    pieceSingular: String(raw?.vocabulary?.pieceSingular || base.vocabulary.pieceSingular).trim() || base.vocabulary.pieceSingular,
    piecePlural: String(raw?.vocabulary?.piecePlural || base.vocabulary.piecePlural).trim() || base.vocabulary.piecePlural,
    customerSingular: String(raw?.vocabulary?.customerSingular || base.vocabulary.customerSingular).trim() || base.vocabulary.customerSingular,
    customerPlural: String(raw?.vocabulary?.customerPlural || base.vocabulary.customerPlural).trim() || base.vocabulary.customerPlural,
    sellerSingular: String(raw?.vocabulary?.sellerSingular || base.vocabulary.sellerSingular).trim() || base.vocabulary.sellerSingular,
    sellerPlural: String(raw?.vocabulary?.sellerPlural || base.vocabulary.sellerPlural).trim() || base.vocabulary.sellerPlural,
    vehicleSingular: String(raw?.vocabulary?.vehicleSingular || base.vocabulary.vehicleSingular).trim() || base.vocabulary.vehicleSingular,
    vehiclePlural: String(raw?.vocabulary?.vehiclePlural || base.vocabulary.vehiclePlural).trim() || base.vocabulary.vehiclePlural,
    baseSingular: String(raw?.vocabulary?.baseSingular || base.vocabulary.baseSingular).trim() || base.vocabulary.baseSingular,
    basePlural: String(raw?.vocabulary?.basePlural || base.vocabulary.basePlural).trim() || base.vocabulary.basePlural,
  };

  const modules = { ...base.modules };
  for (const mod of ALL_MODULES) {
    if (raw?.modules && typeof raw.modules[mod] === "boolean") {
      modules[mod] = raw.modules[mod];
    }
  }

  return {
    presetId: String(raw?.presetId || base.presetId),
    vocabulary: vocab,
    modules,
    themeMode: raw?.themeMode === "dark" ? "dark" : "light",
    fontScale:
      raw?.fontScale === "serif" || raw?.fontScale === "mono" || raw?.fontScale === "rounded"
        ? raw.fontScale
        : "standard",
    catalogGroupDefault: raw?.catalogGroupDefault !== false,
    posShowPhotos: raw?.posShowPhotos !== false,
    posDefaultView: raw?.posDefaultView === "list" ? "list" : "grid",
    receiptFooterMessage: String(raw?.receiptFooterMessage || "").trim(),
  };
}
