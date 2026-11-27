"use client";

import React, { useRef, useState } from "react";
import { useApp } from "../context/AppProvider";

interface SignatureModalProps {
  open: boolean;
  initialReceiver?: string;
  onCancel: () => void;
  onSave: (signatureDataUrl: string | null, receivedBy: string) => void;
}

export function SignatureModal({
  open,
  initialReceiver = "",
  onCancel,
  onSave,
}: SignatureModalProps) {
  const { t } = useApp();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const [hasStroke, setHasStroke] = useState(false);
  const [receivedBy, setReceivedBy] = useState(initialReceiver);

  if (!open) return null;

  const getCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    drawingRef.current = true;
    const { x, y } = getCoords(e);
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.strokeStyle = "#111a24";
    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    const { x, y } = getCoords(e);
    ctx.lineTo(x, y);
    ctx.stroke();
    setHasStroke(true);
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (canvas && ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    setHasStroke(false);
  };

  const handleConfirm = () => {
    const dataUrl = hasStroke && canvasRef.current ? canvasRef.current.toDataURL("image/png") : null;
    onSave(dataUrl, receivedBy.trim());
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={t("ent.firmaTitulo")}>
      <div className="modal-dialog">
        <div className="page-header">
          <h2 className="card-title" style={{ margin: 0 }}>{t("ent.firmaTitulo")}</h2>
          <button type="button" className="btn btn-sm" onClick={onCancel}>
            {t("ui.cerrar")}
          </button>
        </div>

        <div className="field">
          <label htmlFor="sig-receiver">{t("imp.recibio")}</label>
          <input
            id="sig-receiver"
            className="input"
            value={receivedBy}
            onChange={(e) => setReceivedBy(e.target.value)}
            placeholder={t("imp.recibio")}
          />
        </div>

        <div style={{ border: "1px solid var(--line-strong)", borderRadius: "8px", background: "#fff", overflow: "hidden", marginBottom: "12px" }}>
          <canvas
            ref={canvasRef}
            width={480}
            height={180}
            style={{ width: "100%", height: "180px", touchAction: "none", display: "block" }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
          />
        </div>

        <div className="btn-group" style={{ justifyContent: "space-between" }}>
          <button type="button" className="btn btn-sm" onClick={handleClear}>
            {t("ui.limpiar")}
          </button>
          <div className="btn-group">
            <button type="button" className="btn" onClick={onCancel}>
              {t("ui.cancelar")}
            </button>
            <button type="button" className="btn btn-primary" onClick={handleConfirm}>
              {t("ui.confirmar")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
