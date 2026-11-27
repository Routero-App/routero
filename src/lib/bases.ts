import type { BaseLocation, BaseType, CompanyConfig, Truck } from "../types/domain";

export const BASE_LIMITS = {
  name: 80,
  address: 300,
  notes: 500,
  maxBases: 100,
};

function parseCoord(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : Number.NaN;
  const cleaned = String(raw).trim().replace(",", ".");
  if (!cleaned) return null;
  return /^-?\d{1,3}(\.\d+)?$/.test(cleaned) ? Number(cleaned) : Number.NaN;
}

export function normalizeBase(raw: Partial<BaseLocation>): BaseLocation {
  const validTypes: BaseType[] = [];
  if (Array.isArray(raw.types)) {
    for (const item of raw.types) {
      if ((item === "departure" || item === "parking") && !validTypes.includes(item)) {
        validTypes.push(item);
      }
    }
  }
  const parsedLat = parseCoord(raw.lat);
  const parsedLng = parseCoord(raw.lng);
  const active = raw.active !== false;

  return {
    id: String(raw.id || ""),
    name: String(raw.name || "").trim(),
    types: validTypes,
    address: String(raw.address || "").trim(),
    notes: String(raw.notes || "").trim(),
    lat: parsedLat === null || Number.isNaN(parsedLat) ? null : parsedLat,
    lng: parsedLng === null || Number.isNaN(parsedLng) ? null : parsedLng,
    active,
    defaultDeparture: active && validTypes.includes("departure") ? !!raw.defaultDeparture : false,
    defaultParking: active && validTypes.includes("parking") ? !!raw.defaultParking : false,
    version: raw.version,
    remote: raw.remote,
  };
}

export function validateBase(raw: {
  name?: string;
  address?: string;
  notes?: string;
  types?: BaseType[];
  lat?: string | number | null;
  lng?: string | number | null;
}): Record<string, string> {
  const errors: Record<string, string> = {};
  const name = String(raw.name || "").trim();
  const address = String(raw.address || "").trim();
  const notes = String(raw.notes || "").trim();

  if (!name || name.length > BASE_LIMITS.name) {
    errors.name = `Name is required (1-${BASE_LIMITS.name} chars).`;
  }
  if (!address || address.length > BASE_LIMITS.address) {
    errors.address = `Address is required (1-${BASE_LIMITS.address} chars).`;
  }
  if (notes.length > BASE_LIMITS.notes) {
    errors.notes = `Notes max ${BASE_LIMITS.notes} chars.`;
  }

  const types = Array.isArray(raw.types)
    ? raw.types.filter((t) => t === "departure" || t === "parking")
    : [];
  if (!types.length) {
    errors.types = "Select at least one base role (departure or parking).";
  }

  const lat = parseCoord(raw.lat);
  const lng = parseCoord(raw.lng);
  if ((lat === null) !== (lng === null)) {
    errors.coord = "Provide both latitude and longitude, or leave both empty.";
  } else if (
    lat !== null &&
    (Number.isNaN(lat) || Number.isNaN(lng!) || lat < -90 || lat > 90 || lng! < -180 || lng! > 180)
  ) {
    errors.coord = "Latitude must be -90..90 and longitude -180..180.";
  }

  return errors;
}

export function enforceSingleDefaultBases(bases: BaseLocation[]): BaseLocation[] {
  let seenDeparture = false;
  let seenParking = false;
  return bases.map((b) => {
    const clean = normalizeBase(b);
    if (clean.defaultDeparture) {
      if (seenDeparture) clean.defaultDeparture = false;
      else seenDeparture = true;
    }
    if (clean.defaultParking) {
      if (seenParking) clean.defaultParking = false;
      else seenParking = true;
    }
    return clean;
  });
}

export function getActiveBases(config: CompanyConfig, type?: BaseType): BaseLocation[] {
  return (config.bases || []).filter(
    (b) => b && b.active !== false && (!type || b.types.includes(type))
  );
}

export function getDefaultBase(config: CompanyConfig, type: BaseType): BaseLocation | null {
  const active = getActiveBases(config, type);
  const flag = type === "departure" ? "defaultDeparture" : "defaultParking";
  return active.find((b) => b[flag]) || null;
}

export function resolveTruckBase(
  config: CompanyConfig,
  truck: Truck | null | undefined,
  type: BaseType
): BaseLocation | null {
  const chosenId = truck ? (type === "departure" ? truck.departureBaseId : truck.parkingBaseId) : "";
  if (chosenId) {
    const found = (config.bases || []).find(
      (b) => b.id === chosenId && b.active !== false && b.types.includes(type)
    );
    if (found) return found;
  }
  return getDefaultBase(config, type);
}

export function buildGoogleMapsUrl(target: {
  lat?: number | null;
  lng?: number | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  zip?: string | null;
}): string {
  if (typeof target.lat === "number" && typeof target.lng === "number") {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
      `${target.lat},${target.lng}`
    )}`;
  }
  const parts = [target.address, target.city, target.state, target.zip]
    .map((p) => String(p || "").trim())
    .filter(Boolean);
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(parts.join(", "))}`;
}
