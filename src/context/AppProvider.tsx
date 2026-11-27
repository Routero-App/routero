"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type {
  AccessibilitySettings,
  BaseLocation,
  BusinessStoreData,
  CompanyBrand,
  CompanyConfig,
  Customer,
  CustomizationConfig,
  InventoryMovement,
  LanguageCode,
  MembershipSummary,
  OutboxMutation,
  Payment,
  PlanAccessState,
  Product,
  Sale,
  SyncStatus,
  Truck,
  UserSession,
} from "../types/domain";
import {
  DEFAULT_LANGUAGE,
  persistLanguage,
  readSavedLanguage,
  translate,
  translateDomainValue,
  translatePlural,
} from "../i18n";
import {
  ACCESSIBILITY_LAST_USER_KEY,
  accessibilityStorageKeyForUser,
  applyAccessibilityAttributes,
  createDefaultAccessibilitySettings,
  normalizeAccessibilitySettings,
} from "../lib/accessibility";
import { getBrandCssVariables } from "../lib/brand";
import { getSupabaseClient, isSupabaseConfigured } from "../services/supabase/client";
import { fetchAuthState, persistSelectedCompanyId, signOutAccount } from "../services/supabase/authService";
import { fetchPlanAccess } from "../services/supabase/billingService";
import {
  createEmptyStoreData,
  dispatchOutboxMutation,
  loadLocalCompanyStore,
  pullCompanyChangesFromSupabase,
  saveLocalCompanyStore,
  subscribeRealtimeSignal,
} from "../services/supabase/syncService";

export interface ToastMessage {
  id: string;
  text: string;
  variant: "info" | "ok" | "warn" | "danger";
}

interface AppContextValue {
  lang: LanguageCode;
  setLang: (lang: LanguageCode) => void;
  t: (key: string, params?: Record<string, string | number | null | undefined>) => string;
  tp: (key: string, count: number, params?: Record<string, string | number | null | undefined>) => string;
  tv: (domainVal: string) => string;

  supabaseConfigured: boolean;
  authLoading: boolean;
  authenticated: boolean;
  userEmail: string;
  userDisplayName: string;
  memberships: MembershipSummary[];
  session: UserSession | null;
  planAccess: PlanAccessState;
  refreshAuth: () => Promise<void>;
  switchCompany: (companyId: string) => Promise<void>;
  signOut: () => Promise<void>;

  store: BusinessStoreData;
  syncStatus: SyncStatus;
  triggerSync: () => Promise<void>;

  upsertCustomer: (customer: Customer) => Promise<void>;
  saveProduct: (product: Product) => Promise<void>;
  confirmSale: (sale: Sale, stockDeltas?: { productId: string; variantId: string; deltaCases: number }[]) => Promise<void>;
  voidSale: (saleId: string, reason: string) => Promise<void>;
  registerPayment: (payment: Payment) => Promise<void>;
  recordInventoryMovement: (movement: InventoryMovement) => Promise<void>;
  saveDeliveryUpdate: (sale: Sale) => Promise<void>;
  saveBaseLocation: (base: BaseLocation) => Promise<void>;
  saveTruck: (truck: Truck) => Promise<void>;
  saveBrand: (brand: CompanyBrand) => Promise<void>;
  saveCustomization: (customization: CustomizationConfig) => Promise<void>;
  saveCompanyConfig: (config: CompanyConfig) => Promise<void>;

  a11y: AccessibilitySettings;
  updateA11y: (patch: Partial<AccessibilitySettings>) => void;
  resetA11y: () => void;
  a11yModalOpen: boolean;
  setA11yModalOpen: (open: boolean) => void;
  syncModalOpen: boolean;
  setSyncModalOpen: (open: boolean) => void;

  toasts: ToastMessage[];
  showToast: (text: string, variant?: ToastMessage["variant"]) => void;
  dismissToast: (id: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error("useApp must be used inside AppProvider");
  }
  return ctx;
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<LanguageCode>(DEFAULT_LANGUAGE);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [authenticated, setAuthenticated] = useState<boolean>(false);
  const [userEmail, setUserEmail] = useState<string>("");
  const [userDisplayName, setUserDisplayName] = useState<string>("");
  const [memberships, setMemberships] = useState<MembershipSummary[]>([]);
  const [session, setSession] = useState<UserSession | null>(null);
  const [planAccess, setPlanAccess] = useState<PlanAccessState>({
    status: "unconfigured",
    planCode: "",
    planName: "",
    readOnly: false,
    reason: "",
    trialEndsAt: null,
    currentPeriodEnd: null,
    seatsUsed: 0,
    seatsIncluded: 0,
    canManageBilling: false,
  });

  const [store, setStore] = useState<BusinessStoreData>(createEmptyStoreData);
  const storeRef = useRef<BusinessStoreData>(store);
  storeRef.current = store;

  const [syncStatus, setSyncStatus] = useState<SyncStatus>({
    mode: "idle",
    pendingCount: 0,
    lastSyncedAt: null,
    lastError: null,
    online: true,
  });

  const [a11y, setA11y] = useState<AccessibilitySettings>(createDefaultAccessibilitySettings);
  const [a11yModalOpen, setA11yModalOpen] = useState(false);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const supabaseConfigured = useMemo(() => isSupabaseConfigured(), []);

  const showToast = useCallback(
    (text: string, variant: ToastMessage["variant"] = "info") => {
      const id = `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev, { id, text, variant }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, 4200);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  // Load initial language and accessibility preferences on mount
  useEffect(() => {
    const initialLang = readSavedLanguage();
    setLangState(initialLang);
    if (typeof document !== "undefined") {
      document.documentElement.lang = initialLang;
    }

    try {
      const lastUser = window.localStorage.getItem(ACCESSIBILITY_LAST_USER_KEY);
      const key = accessibilityStorageKeyForUser(lastUser);
      const raw = window.localStorage.getItem(key);
      const parsed = raw ? normalizeAccessibilitySettings(JSON.parse(raw)) : createDefaultAccessibilitySettings();
      setA11y(parsed);
      applyAccessibilityAttributes(parsed);
    } catch {
      applyAccessibilityAttributes(createDefaultAccessibilitySettings());
    }
  }, []);

  const setLang = useCallback((nextLang: LanguageCode) => {
    setLangState(nextLang);
    persistLanguage(nextLang);
  }, []);

  const t = useCallback(
    (key: string, params?: Record<string, string | number | null | undefined>) =>
      translate(key, lang, params),
    [lang]
  );

  const tp = useCallback(
    (key: string, count: number, params?: Record<string, string | number | null | undefined>) =>
      translatePlural(key, count, lang, params),
    [lang]
  );

  const tv = useCallback((domainVal: string) => translateDomainValue(domainVal, lang), [lang]);

  // Apply dynamic brand & customization CSS attributes to <html>
  useEffect(() => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    const vars = getBrandCssVariables(store.config.brand);
    for (const [k, v] of Object.entries(vars)) {
      root.style.setProperty(k, v);
    }
    root.setAttribute("data-theme", store.config.customization.themeMode);
    root.setAttribute("data-font", store.config.customization.fontScale);
  }, [store.config.brand, store.config.customization.themeMode, store.config.customization.fontScale]);

  const loadAndSyncCompany = useCallback(async (companyId: string) => {
    if (!companyId) {
      setStore(createEmptyStoreData());
      return;
    }
    const localData = await loadLocalCompanyStore(companyId);
    setStore(localData);
    setSyncStatus((prev) => ({
      ...prev,
      pendingCount: localData.outbox.filter((m) => m.status !== "rejected").length,
    }));

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setSyncStatus((prev) => ({ ...prev, mode: "offline", online: false }));
      return;
    }

    setSyncStatus((prev) => ({ ...prev, mode: "syncing", online: true, lastError: null }));
    try {
      // Flush pending outbox mutations first
      let working = { ...localData };
      const remainingOutbox: OutboxMutation[] = [];
      for (const mut of working.outbox) {
        if (mut.status === "rejected") {
          remainingOutbox.push(mut);
          continue;
        }
        const res = await dispatchOutboxMutation(companyId, mut);
        if (!res.ok) {
          remainingOutbox.push({
            ...mut,
            attempts: mut.attempts + 1,
            lastError: res.error || "Sync failed",
            status: res.permanentFailure ? "rejected" : "pending",
          });
        }
      }
      working = { ...working, outbox: remainingOutbox };
      working = await pullCompanyChangesFromSupabase(companyId, working);
      await saveLocalCompanyStore(companyId, working);
      setStore(working);
      setSyncStatus({
        mode: "idle",
        pendingCount: working.outbox.filter((m) => m.status !== "rejected").length,
        lastSyncedAt: new Date().toISOString(),
        lastError: null,
        online: true,
      });
    } catch (err) {
      setSyncStatus((prev) => ({
        ...prev,
        mode: "error",
        lastError: err instanceof Error ? err.message : String(err),
      }));
    }
  }, []);

  const refreshAuth = useCallback(async () => {
    setAuthLoading(true);
    try {
      const state = await fetchAuthState();
      setAuthenticated(state.authenticated);
      setUserEmail(state.email);
      setUserDisplayName(state.displayName);
      setMemberships(state.memberships);
      setSession(state.activeSession);

      if (state.activeSession) {
        try {
          window.localStorage.setItem(ACCESSIBILITY_LAST_USER_KEY, state.activeSession.userId);
          const raw = window.localStorage.getItem(
            accessibilityStorageKeyForUser(state.activeSession.userId)
          );
          if (raw) {
            const parsed = normalizeAccessibilitySettings(JSON.parse(raw));
            setA11y(parsed);
            applyAccessibilityAttributes(parsed);
          }
        } catch {
          // Ignore storage errors
        }
        const [plan] = await Promise.all([
          fetchPlanAccess(state.activeSession.companyId),
          loadAndSyncCompany(state.activeSession.companyId),
        ]);
        setPlanAccess(plan);
      } else {
        setStore(createEmptyStoreData());
      }
    } finally {
      setAuthLoading(false);
    }
  }, [loadAndSyncCompany]);

  useEffect(() => {
    refreshAuth();
    const sb = getSupabaseClient();
    if (!sb) return;
    const { data } = sb.auth.onAuthStateChange(() => {
      refreshAuth();
    });
    return () => {
      data.subscription.unsubscribe();
    };
  }, [refreshAuth]);

  // Realtime + online/offline triggers
  useEffect(() => {
    if (!session?.companyId) return;
    const unsub = subscribeRealtimeSignal(session.companyId, () => {
      loadAndSyncCompany(session.companyId);
    });
    const onOnline = () => loadAndSyncCompany(session.companyId);
    const onOffline = () =>
      setSyncStatus((prev) => ({ ...prev, mode: "offline", online: false }));
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      unsub();
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [session?.companyId, loadAndSyncCompany]);

  const switchCompany = useCallback(
    async (companyId: string) => {
      persistSelectedCompanyId(companyId);
      await refreshAuth();
    },
    [refreshAuth]
  );

  const signOut = useCallback(async () => {
    await signOutAccount();
    setAuthenticated(false);
    setSession(null);
    setMemberships([]);
    setStore(createEmptyStoreData());
  }, []);

  const triggerSync = useCallback(async () => {
    if (!session?.companyId) return;
    await loadAndSyncCompany(session.companyId);
  }, [session?.companyId, loadAndSyncCompany]);

  const commitMutation = useCallback(
    async (
      updater: (prev: BusinessStoreData) => BusinessStoreData,
      mutationType: string,
      payload: Record<string, unknown>
    ) => {
      const companyId = session?.companyId || "";
      const mutation: OutboxMutation = {
        id: `op_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        type: mutationType,
        payload,
        createdAt: new Date().toISOString(),
        attempts: 0,
        lastError: null,
        status: "pending",
      };

      const nextStore = updater(storeRef.current);
      const withOutbox: BusinessStoreData = {
        ...nextStore,
        outbox: [...nextStore.outbox, mutation],
      };

      setStore(withOutbox);
      if (companyId) {
        await saveLocalCompanyStore(companyId, withOutbox);
        if (typeof navigator === "undefined" || navigator.onLine) {
          const res = await dispatchOutboxMutation(companyId, mutation);
          if (res.ok) {
            const flushed: BusinessStoreData = {
              ...withOutbox,
              outbox: withOutbox.outbox.filter((m) => m.id !== mutation.id),
            };
            setStore(flushed);
            await saveLocalCompanyStore(companyId, flushed);
            setSyncStatus((prev) => ({
              ...prev,
              mode: "idle",
              pendingCount: flushed.outbox.filter((m) => m.status !== "rejected").length,
              lastSyncedAt: new Date().toISOString(),
              lastError: null,
            }));
          } else {
            const failed: BusinessStoreData = {
              ...withOutbox,
              outbox: withOutbox.outbox.map((m) =>
                m.id === mutation.id
                  ? {
                      ...m,
                      attempts: 1,
                      lastError: res.error || "Sync pending",
                      status: res.permanentFailure ? "rejected" : "pending",
                    }
                  : m
              ),
            };
            setStore(failed);
            await saveLocalCompanyStore(companyId, failed);
            setSyncStatus((prev) => ({
              ...prev,
              mode: "error",
              pendingCount: failed.outbox.filter((m) => m.status !== "rejected").length,
              lastError: res.error || null,
            }));
          }
        }
      }
    },
    [session?.companyId]
  );

  const upsertCustomer = useCallback(
    async (customer: Customer) => {
      await commitMutation(
        (prev) => {
          const idx = prev.customers.findIndex((c) => c.id === customer.id);
          const customers =
            idx >= 0
              ? prev.customers.map((c) => (c.id === customer.id ? customer : c))
              : [customer, ...prev.customers];
          return { ...prev, customers };
        },
        "upsert_customer",
        { customer }
      );
    },
    [commitMutation]
  );

  const saveProduct = useCallback(
    async (product: Product) => {
      await commitMutation(
        (prev) => {
          const idx = prev.products.findIndex((p) => p.id === product.id);
          const products =
            idx >= 0
              ? prev.products.map((p) => (p.id === product.id ? product : p))
              : [product, ...prev.products];
          return { ...prev, products };
        },
        "save_product",
        { product }
      );
    },
    [commitMutation]
  );

  const confirmSale = useCallback(
    async (
      sale: Sale,
      stockDeltas: { productId: string; variantId: string; deltaCases: number }[] = []
    ) => {
      await commitMutation(
        (prev) => {
          const idx = prev.sales.findIndex((s) => s.id === sale.id);
          const sales =
            idx >= 0
              ? prev.sales.map((s) => (s.id === sale.id ? sale : s))
              : [sale, ...prev.sales];
          let products = prev.products;
          if (stockDeltas.length > 0) {
            products = prev.products.map((prod) => ({
              ...prod,
              variants: prod.variants.map((variant) => {
                const delta = stockDeltas.find((d) => d.variantId === variant.id);
                if (!delta) return variant;
                return {
                  ...variant,
                  stockCases: Math.max(0, variant.stockCases + delta.deltaCases),
                };
              }),
            }));
          }
          const nextTicket = Math.max(
            prev.config.nextTicketNumber,
            Number.parseInt(sale.ticketNumber, 10) + 1 || prev.config.nextTicketNumber
          );
          return {
            ...prev,
            sales,
            products,
            config: { ...prev.config, nextTicketNumber: nextTicket },
          };
        },
        "confirm_sale",
        { sale }
      );
    },
    [commitMutation]
  );

  const voidSale = useCallback(
    async (saleId: string, reason: string) => {
      await commitMutation(
        (prev) => ({
          ...prev,
          sales: prev.sales.map((s) =>
            s.id === saleId
              ? {
                  ...s,
                  voided: true,
                  paymentStatus: "Void",
                  voidReason: reason,
                  voidedAt: new Date().toISOString(),
                }
              : s
          ),
        }),
        "void_sale",
        { saleId, reason }
      );
    },
    [commitMutation]
  );

  const registerPayment = useCallback(
    async (payment: Payment) => {
      await commitMutation(
        (prev) => {
          const appliedMap = new Map(payment.applications.map((a) => [a.saleId, a.amountCents]));
          const sales = prev.sales.map((s) => {
            const add = appliedMap.get(s.id);
            if (!add) return s;
            const nextPaid = Math.min(s.totalCents, (s.paidCents || 0) + add);
            const paymentStatus: Sale["paymentStatus"] =
              nextPaid >= s.totalCents ? "Paid" : nextPaid > 0 ? "Partial" : "Pending";
            return { ...s, paidCents: nextPaid, paymentStatus };
          });
          return {
            ...prev,
            payments: [payment, ...prev.payments],
            sales,
          };
        },
        "register_payment",
        { payment }
      );
    },
    [commitMutation]
  );

  const recordInventoryMovement = useCallback(
    async (movement: InventoryMovement) => {
      await commitMutation(
        (prev) => ({
          ...prev,
          movements: [movement, ...prev.movements],
          products: prev.products.map((prod) =>
            prod.id !== movement.productId
              ? prod
              : {
                  ...prod,
                  variants: prod.variants.map((v) =>
                    v.id === movement.variantId ? { ...v, stockCases: movement.resultingCases } : v
                  ),
                }
          ),
        }),
        "inventory_movement",
        { movement }
      );
    },
    [commitMutation]
  );

  const saveDeliveryUpdate = useCallback(
    async (sale: Sale) => {
      await commitMutation(
        (prev) => ({
          ...prev,
          sales: prev.sales.map((s) => (s.id === sale.id ? sale : s)),
        }),
        "save_delivery",
        { sale }
      );
    },
    [commitMutation]
  );

  const saveBaseLocation = useCallback(
    async (base: BaseLocation) => {
      await commitMutation(
        (prev) => {
          const exists = prev.config.bases.some((b) => b.id === base.id);
          const bases = exists
            ? prev.config.bases.map((b) => (b.id === base.id ? base : b))
            : [...prev.config.bases, base];
          return { ...prev, config: { ...prev.config, bases } };
        },
        "save_base",
        { base }
      );
    },
    [commitMutation]
  );

  const saveTruck = useCallback(
    async (truck: Truck) => {
      await commitMutation(
        (prev) => {
          const exists = prev.trucks.some((t) => t.id === truck.id);
          const trucks = exists
            ? prev.trucks.map((t) => (t.id === truck.id ? truck : t))
            : [...prev.trucks, truck];
          return { ...prev, trucks };
        },
        "save_truck",
        { truck }
      );
    },
    [commitMutation]
  );

  const saveBrand = useCallback(
    async (brand: CompanyBrand) => {
      await commitMutation(
        (prev) => ({ ...prev, config: { ...prev.config, brand } }),
        "save_brand",
        { brand }
      );
    },
    [commitMutation]
  );

  const saveCustomization = useCallback(
    async (customization: CustomizationConfig) => {
      await commitMutation(
        (prev) => ({ ...prev, config: { ...prev.config, customization } }),
        "save_customization",
        { customization }
      );
    },
    [commitMutation]
  );

  const saveCompanyConfig = useCallback(
    async (config: CompanyConfig) => {
      await commitMutation(
        (prev) => ({ ...prev, config }),
        "save_config",
        { config }
      );
    },
    [commitMutation]
  );

  const updateA11y = useCallback(
    (patch: Partial<AccessibilitySettings>) => {
      setA11y((prev) => {
        const next = normalizeAccessibilitySettings({ ...prev, ...patch });
        applyAccessibilityAttributes(next);
        try {
          window.localStorage.setItem(
            accessibilityStorageKeyForUser(session?.userId || null),
            JSON.stringify(next)
          );
        } catch {
          // Ignore storage error
        }
        return next;
      });
    },
    [session?.userId]
  );

  const resetA11y = useCallback(() => {
    const def = createDefaultAccessibilitySettings();
    setA11y(def);
    applyAccessibilityAttributes(def);
    try {
      window.localStorage.setItem(
        accessibilityStorageKeyForUser(session?.userId || null),
        JSON.stringify(def)
      );
    } catch {
      // Ignore storage error
    }
  }, [session?.userId]);

  const value: AppContextValue = {
    lang,
    setLang,
    t,
    tp,
    tv,
    supabaseConfigured,
    authLoading,
    authenticated,
    userEmail,
    userDisplayName,
    memberships,
    session,
    planAccess,
    refreshAuth,
    switchCompany,
    signOut,
    store,
    syncStatus,
    triggerSync,
    upsertCustomer,
    saveProduct,
    confirmSale,
    voidSale,
    registerPayment,
    recordInventoryMovement,
    saveDeliveryUpdate,
    saveBaseLocation,
    saveTruck,
    saveBrand,
    saveCustomization,
    saveCompanyConfig,
    a11y,
    updateA11y,
    resetA11y,
    a11yModalOpen,
    setA11yModalOpen,
    syncModalOpen,
    setSyncModalOpen,
    toasts,
    showToast,
    dismissToast,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
