"use client";

import React, { useMemo } from "react";
import { useApp } from "../context/AppProvider";
import {
  buildPassPrntUrl,
  buildPrintableHtmlDocument,
  receiptLinesToPlainText,
  type ReceiptLine,
} from "../lib/receipt";
import { PrintIcon } from "./Icons";

interface ReceiptPreviewModalProps {
  open: boolean;
  title: string;
  lines: ReceiptLine[];
  onClose: () => void;
}

export function ReceiptPreviewModal({ open, title, lines, onClose }: ReceiptPreviewModalProps) {
  const { store, t, showToast } = useApp();

  const plainText = useMemo(
    () => receiptLinesToPlainText(lines, store.config),
    [lines, store.config]
  );

  if (!open) return null;

  const handleSystemPrint = () => {
    try {
      const iframe = document.createElement("iframe");
      iframe.style.position = "fixed";
      iframe.style.right = "0";
      iframe.style.bottom = "0";
      iframe.style.width = "0";
      iframe.style.height = "0";
      iframe.style.border = "0";
      document.body.appendChild(iframe);
      const doc = iframe.contentWindow?.document;
      if (!doc) {
        iframe.remove();
        showToast("Print preview unavailable", "warn");
        return;
      }
      doc.open();
      doc.write(buildPrintableHtmlDocument(title, plainText, store.config.receipt.paperMm));
      doc.close();
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      setTimeout(() => iframe.remove(), 1500);
    } catch {
      showToast("Print error", "danger");
    }
  };

  const passPrntHref = buildPassPrntUrl(plainText, store.config);

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={title}>
      <div className="modal-dialog">
        <div className="page-header">
          <h2 className="card-title" style={{ margin: 0 }}>{title}</h2>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            {t("ui.cerrar")}
          </button>
        </div>

        <div style={{ display: "flex", justifyContent: "center", marginBottom: "14px" }}>
          <pre className="receipt-preview">{plainText}</pre>
        </div>

        <div className="btn-group" style={{ justifyContent: "space-between" }}>
          <a href={passPrntHref} className="btn btn-sm">
            Star PassPRNT
          </a>
          <button type="button" className="btn btn-primary" onClick={handleSystemPrint}>
            <PrintIcon size={16} />
            <span>{t("imp.imprimir")}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
