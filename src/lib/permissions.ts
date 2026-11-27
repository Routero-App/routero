import type { ModuleKey, PermissionKey, UserSession } from "../types/domain";

export interface PermissionCatalogEntry {
  key: PermissionKey;
  group: "sales" | "collections" | "customers" | "catalog" | "inventory" | "deliveries" | "reports" | "team" | "company";
  labelKey: string;
}

export const ALL_PERMISSIONS: PermissionCatalogEntry[] = [
  { key: "venta:crear", group: "sales", labelKey: "perm.venta:crear" },
  { key: "venta:ver_todas", group: "sales", labelKey: "perm.venta:ver_todas" },
  { key: "venta:ver_propias", group: "sales", labelKey: "perm.venta:ver_propias" },
  { key: "venta:editar_propia", group: "sales", labelKey: "perm.venta:editar_propia" },
  { key: "venta:editar_cualquiera", group: "sales", labelKey: "perm.venta:editar_cualquiera" },
  { key: "venta:anular", group: "sales", labelKey: "perm.venta:anular" },
  { key: "venta:cambiar_precio", group: "sales", labelKey: "perm.venta:cambiar_precio" },
  { key: "venta:cambiar_tipo", group: "sales", labelKey: "perm.venta:cambiar_tipo" },
  { key: "cotizacion:convertir", group: "sales", labelKey: "perm.cotizacion:convertir" },
  { key: "cobro:registrar", group: "collections", labelKey: "perm.cobro:registrar" },
  { key: "cobro:ver", group: "collections", labelKey: "perm.cobro:ver" },
  { key: "cliente:ver", group: "customers", labelKey: "perm.cliente:ver" },
  { key: "cliente:crear", group: "customers", labelKey: "perm.cliente:crear" },
  { key: "cliente:editar", group: "customers", labelKey: "perm.cliente:editar" },
  { key: "cliente:eliminar", group: "customers", labelKey: "perm.cliente:eliminar" },
  { key: "cliente:credito", group: "customers", labelKey: "perm.cliente:credito" },
  { key: "catalogo:ver", group: "catalog", labelKey: "perm.catalogo:ver" },
  { key: "catalogo:ver_costo", group: "catalog", labelKey: "perm.catalogo:ver_costo" },
  { key: "catalogo:editar", group: "catalog", labelKey: "perm.catalogo:editar" },
  { key: "inventario:ver", group: "inventory", labelKey: "perm.inventario:ver" },
  { key: "inventario:mover", group: "inventory", labelKey: "perm.inventario:mover" },
  { key: "entrega:ver", group: "deliveries", labelKey: "perm.entrega:ver" },
  { key: "entrega:asignar", group: "deliveries", labelKey: "perm.entrega:asignar" },
  { key: "entrega:marcar", group: "deliveries", labelKey: "perm.entrega:marcar" },
  { key: "entrega:ruta_chofer", group: "deliveries", labelKey: "perm.entrega:ruta_chofer" },
  { key: "reporte:basico", group: "reports", labelKey: "perm.reporte:basico" },
  { key: "reporte:financiero", group: "reports", labelKey: "perm.reporte:financiero" },
  { key: "equipo:ver", group: "team", labelKey: "perm.equipo:ver" },
  { key: "equipo:invitar", group: "team", labelKey: "perm.equipo:invitar" },
  { key: "equipo:permisos", group: "team", labelKey: "perm.equipo:permisos" },
  { key: "empresa:config", group: "company", labelKey: "perm.empresa:config" },
  { key: "empresa:importar", group: "company", labelKey: "perm.empresa:importar" },
  { key: "empresa:exportar", group: "company", labelKey: "perm.empresa:exportar" },
];

export const ROUTE_REQUIRED_PERMISSIONS: Record<string, PermissionKey[]> = {
  "/pos": ["venta:crear"],
  "/sales": ["venta:ver_todas", "venta:ver_propias"],
  "/customers": ["cliente:ver"],
  "/catalog": ["catalogo:ver"],
  "/inventory": ["inventario:ver"],
  "/deliveries": ["entrega:ver", "entrega:ruta_chofer"],
  "/deliveries/driver": ["entrega:ruta_chofer", "entrega:ver"],
  "/payments": ["cobro:ver", "cobro:registrar"],
  "/reports": ["reporte:basico", "reporte:financiero"],
  "/executive-panel": ["reporte:financiero"],
  "/settings": ["empresa:config", "equipo:ver", "equipo:invitar", "equipo:permisos", "empresa:importar"],
};

export function hasPermission(session: UserSession | null, perm: PermissionKey): boolean {
  if (!session) return false;
  if (session.isOwner) return true;
  return session.permissions.includes(perm);
}

export function hasAnyPermission(session: UserSession | null, perms: PermissionKey[]): boolean {
  if (!perms.length) return true;
  if (!session) return false;
  if (session.isOwner) return true;
  return perms.some((p) => session.permissions.includes(p));
}

export function getSalesVisibilityScope(session: UserSession | null): "all" | "own" | "none" {
  if (!session) return "none";
  if (session.isOwner || hasPermission(session, "venta:ver_todas")) return "all";
  if (hasPermission(session, "venta:ver_propias")) return "own";
  return "none";
}

export function canEditSale(
  session: UserSession | null,
  sellerId: string | null | undefined,
  isVoided: boolean
): boolean {
  if (!session || isVoided) return false;
  if (session.isOwner || hasPermission(session, "venta:editar_cualquiera")) return true;
  if (hasPermission(session, "venta:editar_propia") && sellerId === session.userId) return true;
  return false;
}

export function isModuleNavVisible(
  moduleKey: ModuleKey,
  enabledModules: Record<ModuleKey, boolean>,
  session: UserSession | null
): boolean {
  if (!enabledModules[moduleKey]) return false;
  if (!session) return true; // Visible in shell with sign-in prompt when disconnected
  switch (moduleKey) {
    case "pos":
      return hasPermission(session, "venta:crear");
    case "sales":
      return hasAnyPermission(session, ["venta:ver_todas", "venta:ver_propias"]);
    case "customers":
      return hasPermission(session, "cliente:ver");
    case "catalog":
      return hasPermission(session, "catalogo:ver");
    case "inventory":
      return hasPermission(session, "inventario:ver");
    case "deliveries":
      return hasAnyPermission(session, ["entrega:ver", "entrega:ruta_chofer"]);
    case "payments":
      return hasAnyPermission(session, ["cobro:ver", "cobro:registrar"]);
    case "reports":
      return hasAnyPermission(session, ["reporte:basico", "reporte:financiero"]);
  }
}

export function getDefaultRouteForSession(
  session: UserSession | null,
  enabledModules: Record<ModuleKey, boolean>
): string {
  if (!session) return "/";
  if (
    hasPermission(session, "entrega:ruta_chofer") &&
    !hasAnyPermission(session, ["venta:crear", "venta:ver_todas", "reporte:basico"]) &&
    enabledModules.deliveries
  ) {
    return "/deliveries/driver";
  }
  return "/";
}

export function canManageTargetPermissions(
  actor: UserSession | null,
  targetPermissions: PermissionKey[]
): boolean {
  if (!actor) return false;
  if (actor.isOwner) return true;
  if (!hasPermission(actor, "equipo:permisos")) return false;
  return targetPermissions.every((p) => actor.permissions.includes(p));
}
