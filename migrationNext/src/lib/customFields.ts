import type { CustomFieldDef } from "../types/domain";
import { orNA, slugify } from "./format";

export function normalizeCustomField(raw: Partial<CustomFieldDef>): CustomFieldDef {
  const label = String(raw.label || "").trim().slice(0, 80);
  const id = String(raw.id || slugify(label) || `cf_${Date.now().toString(36)}`);
  const type =
    raw.type === "number" ||
    raw.type === "date" ||
    raw.type === "select" ||
    raw.type === "boolean"
      ? raw.type
      : "text";
  const options = Array.isArray(raw.options)
    ? raw.options.map((o) => String(o).trim()).filter(Boolean)
    : [];

  return {
    id,
    label,
    type,
    required: !!raw.required,
    searchable: raw.searchable !== false,
    showInList: !!raw.showInList,
    showInReceipt: !!raw.showInReceipt,
    options,
    active: raw.active !== false,
  };
}

export function validateCustomFieldValues(
  defs: CustomFieldDef[],
  values: Record<string, string | number | boolean>
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const field of defs) {
    if (!field.active) continue;
    const raw = values[field.id];
    const empty =
      raw === undefined ||
      raw === null ||
      (typeof raw === "string" && raw.trim() === "");

    if (field.required && empty) {
      errors[field.id] = "Required";
      continue;
    }
    if (empty) continue;

    if (field.type === "number" && !Number.isFinite(Number(raw))) {
      errors[field.id] = "Must be a valid number";
    } else if (field.type === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(String(raw))) {
      errors[field.id] = "Expected YYYY-MM-DD";
    } else if (
      field.type === "select" &&
      field.options.length > 0 &&
      !field.options.includes(String(raw))
    ) {
      errors[field.id] = "Invalid option";
    }
  }
  return errors;
}

export function formatCustomFieldDisplay(
  field: CustomFieldDef,
  value: string | number | boolean | undefined
): string {
  if (field.type === "boolean") {
    if (value === true) return "Yes";
    if (value === false) return "No";
    return orNA(undefined);
  }
  return orNA(value);
}

export function getSearchableCustomText(
  defs: CustomFieldDef[],
  values: Record<string, string | number | boolean> | undefined
): string {
  if (!values || !defs.length) return "";
  const parts: string[] = [];
  for (const field of defs) {
    if (!field.active || !field.searchable) continue;
    const v = values[field.id];
    if (v !== undefined && v !== null && String(v).trim() !== "") {
      parts.push(String(v));
    }
  }
  return parts.join(" ");
}
