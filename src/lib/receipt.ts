import type {
  CompanyConfig,
  Customer,
  LanguageCode,
  Payment,
  Sale,
  Truck,
} from "../types/domain";
import { formatDateShort, formatMoney, orNA } from "./format";
import { getCustomerBalanceCents, getSaleBalanceCents } from "./calculations";
import { translate } from "../i18n";

export interface ReceiptLine {
  kind: "text" | "bold" | "center" | "rule" | "pair" | "blank";
  text?: string;
  left?: string;
  right?: string;
}

function getWidth(config: CompanyConfig): number {
  if (config.receipt.charsPerLine >= 24) return config.receipt.charsPerLine;
  return config.receipt.paperMm <= 58 ? 32 : 48;
}

function padPair(left: string, right: string, width: number): string {
  const maxLeft = Math.max(8, width - right.length - 1);
  const clippedLeft = left.length > maxLeft ? left.slice(0, maxLeft) : left;
  const spaces = Math.max(1, width - clippedLeft.length - right.length);
  return `${clippedLeft}${" ".repeat(spaces)}${right}`;
}

export function buildSaleReceiptLines(
  sale: Sale,
  customer: Customer | null,
  config: CompanyConfig,
  allSales: Sale[],
  lang: LanguageCode = "en"
): ReceiptLine[] {
  const lines: ReceiptLine[] = [];
  const docLabel =
    sale.docType === "Quote" ? translate("imp.cot", lang) : translate("imp.rec", lang);

  lines.push({ kind: "center", text: orNA(config.companyName) });
  if (config.address || config.city) {
    const loc = [config.address, config.city, config.state, config.zip].filter(Boolean).join(", ");
    lines.push({ kind: "center", text: orNA(loc) });
  } else {
    lines.push({ kind: "center", text: orNA("") });
  }
  lines.push({ kind: "center", text: orNA(config.phone) });
  lines.push({ kind: "rule" });

  lines.push({ kind: "bold", text: `${docLabel} #${orNA(sale.ticketNumber)}` });
  lines.push({ kind: "pair", left: translate("imp.fecha", lang), right: formatDateShort(sale.date, lang) });
  lines.push({
    kind: "pair",
    left: translate("imp.cliente", lang),
    right: orNA(customer?.name || sale.customerName),
  });
  lines.push({ kind: "pair", left: translate("imp.vend", lang), right: orNA(sale.sellerName) });
  if (sale.voided) {
    lines.push({ kind: "bold", text: `*** ${translate("imp.anulado", lang)} ***` });
  }
  lines.push({ kind: "rule" });

  for (const item of sale.lines) {
    lines.push({
      kind: "bold",
      text: `${orNA(item.productName)}${item.presentation ? ` (${item.presentation})` : ""}`,
    });
    const qtyLabel = `${item.cases} x ${formatMoney(item.unitPriceCents, lang, config.currency)}`;
    lines.push({
      kind: "pair",
      left: qtyLabel,
      right: formatMoney(item.lineTotalCents, lang, config.currency),
    });
  }

  lines.push({ kind: "rule" });
  lines.push({
    kind: "pair",
    left: translate("imp.sub", lang),
    right: formatMoney(sale.subtotalCents, lang, config.currency),
  });
  if (sale.discountCents > 0) {
    lines.push({
      kind: "pair",
      left: translate("imp.desc", lang),
      right: `-${formatMoney(sale.discountCents, lang, config.currency)}`,
    });
  }
  if (sale.taxCents > 0) {
    lines.push({
      kind: "pair",
      left: translate("imp.imp", lang),
      right: formatMoney(sale.taxCents, lang, config.currency),
    });
  }
  lines.push({
    kind: "pair",
    left: translate("imp.tot", lang).toUpperCase(),
    right: formatMoney(sale.totalCents, lang, config.currency),
  });

  if (sale.docType === "Sale") {
    lines.push({
      kind: "pair",
      left: translate("imp.pagado", lang),
      right: formatMoney(sale.paidCents, lang, config.currency),
    });
    lines.push({
      kind: "pair",
      left: translate("imp.saldo", lang),
      right: formatMoney(getSaleBalanceCents(sale), lang, config.currency),
    });
    if (config.receipt.showBalance && customer) {
      lines.push({
        kind: "pair",
        left: translate("imp.saldoCli", lang),
        right: formatMoney(getCustomerBalanceCents(customer.id, allSales), lang, config.currency),
      });
    }
  }

  if (config.receipt.showNotes && sale.notes) {
    lines.push({ kind: "rule" });
    lines.push({ kind: "text", text: `${translate("imp.notas", lang)}: ${sale.notes}` });
  }

  if (config.receipt.showSignature) {
    lines.push({ kind: "blank" });
    lines.push({ kind: "text", text: `${translate("imp.firma", lang)}: ________________________` });
    if (sale.delivery.receivedBy) {
      lines.push({ kind: "text", text: `${translate("imp.recibio", lang)}: ${sale.delivery.receivedBy}` });
    }
  }

  if (config.customization.receiptFooterMessage) {
    lines.push({ kind: "rule" });
    lines.push({ kind: "center", text: config.customization.receiptFooterMessage });
  }

  return lines;
}

export function buildPaymentReceiptLines(
  payment: Payment,
  customer: Customer | null,
  config: CompanyConfig,
  allSales: Sale[],
  lang: LanguageCode = "en"
): ReceiptLine[] {
  const lines: ReceiptLine[] = [];
  lines.push({ kind: "center", text: orNA(config.companyName) });
  lines.push({ kind: "center", text: orNA(config.phone) });
  lines.push({ kind: "rule" });
  lines.push({ kind: "bold", text: `${translate("imp.abono", lang)} #${orNA(payment.receiptNumber)}` });
  lines.push({ kind: "pair", left: translate("imp.fecha", lang), right: formatDateShort(payment.date, lang) });
  lines.push({
    kind: "pair",
    left: translate("imp.cliente", lang),
    right: orNA(customer?.name || payment.customerName),
  });
  lines.push({ kind: "pair", left: translate("imp.metodo", lang), right: orNA(payment.method) });
  lines.push({ kind: "pair", left: translate("imp.ref", lang), right: orNA(payment.reference) });
  lines.push({ kind: "rule" });
  lines.push({
    kind: "pair",
    left: translate("imp.monto", lang),
    right: formatMoney(payment.amountCents, lang, config.currency),
  });

  if (payment.applications.length > 0) {
    lines.push({ kind: "rule" });
    for (const app of payment.applications) {
      lines.push({
        kind: "pair",
        left: `#${orNA(app.ticketNumber)}`,
        right: formatMoney(app.amountCents, lang, config.currency),
      });
    }
  }

  if (customer && config.receipt.showBalance) {
    lines.push({ kind: "rule" });
    lines.push({
      kind: "pair",
      left: translate("imp.saldoCli", lang),
      right: formatMoney(getCustomerBalanceCents(customer.id, allSales), lang, config.currency),
    });
  }

  return lines;
}

export function buildRouteManifestLines(
  truck: Truck | null,
  stops: Sale[],
  config: CompanyConfig,
  lang: LanguageCode = "en"
): ReceiptLine[] {
  const lines: ReceiptLine[] = [];
  lines.push({ kind: "center", text: orNA(config.companyName) });
  lines.push({ kind: "bold", text: translate("imp.ruta", lang) });
  lines.push({ kind: "pair", left: translate("imp.camion", lang), right: orNA(truck?.name) });
  lines.push({ kind: "pair", left: translate("imp.chofer", lang), right: orNA(truck?.driver) });
  lines.push({ kind: "rule" });

  stops.forEach((sale, idx) => {
    lines.push({
      kind: "bold",
      text: `${idx + 1}. ${orNA(sale.customerName)} (#${orNA(sale.ticketNumber)})`,
    });
    const cases = sale.lines.reduce((s, l) => s + l.cases, 0);
    lines.push({
      kind: "pair",
      left: `${cases} ${config.customization.vocabulary.casePlural}`,
      right: formatMoney(sale.totalCents, lang, config.currency),
    });
  });

  return lines;
}

export function receiptLinesToPlainText(lines: ReceiptLine[], config: CompanyConfig): string {
  const width = getWidth(config);
  const out: string[] = [];

  for (const line of lines) {
    if (line.kind === "rule") {
      out.push("-".repeat(width));
    } else if (line.kind === "blank") {
      out.push("");
    } else if (line.kind === "pair") {
      out.push(padPair(line.left || "", line.right || "", width));
    } else if (line.kind === "center") {
      const txt = line.text || "";
      const pad = Math.max(0, Math.floor((width - txt.length) / 2));
      out.push(`${" ".repeat(pad)}${txt}`);
    } else {
      out.push(line.text || "");
    }
  }

  for (let i = 0; i < (config.receipt.extraFeedLines || 0); i++) {
    out.push("");
  }
  return out.join("\n");
}

export function buildPassPrntUrl(plainText: string, config: CompanyConfig): string {
  const size = config.receipt.paperMm <= 58 ? "2" : "3";
  return `starpassprnt://v1/print/nopreview?back=routero&size=${size}&text=${encodeURIComponent(plainText)}`;
}

export function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function buildPrintableHtmlDocument(title: string, plainText: string, paperMm: 58 | 80): string {
  const widthMm = paperMm <= 58 ? "58mm" : "80mm";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<style>
  @page { margin: 4mm; size: ${widthMm} auto; }
  body { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; line-height: 1.35; margin: 0; padding: 8px; color: #111; max-width: ${widthMm}; }
  pre { margin: 0; white-space: pre-wrap; word-break: break-word; }
</style>
</head>
<body><pre>${escapeHtml(plainText)}</pre></body>
</html>`;
}
