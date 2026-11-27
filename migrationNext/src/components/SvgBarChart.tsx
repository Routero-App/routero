"use client";

import React from "react";
import { orNA } from "../lib/format";

export interface ChartBarItem {
  label: string;
  value: number;
  formattedValue: string;
}

export function SvgBarChart({
  title,
  items,
}: {
  title: string;
  items: ChartBarItem[];
}) {
  if (!items.length) {
    return (
      <div className="card">
        <h3 className="card-title">{title}</h3>
        <p className="text-muted" style={{ margin: 0 }}>
          {orNA("")}
        </p>
      </div>
    );
  }

  const maxVal = Math.max(1, ...items.map((i) => i.value));

  return (
    <div className="card">
      <h3 className="card-title">{title}</h3>
      <div style={{ display: "grid", gap: "10px" }} role="img" aria-label={title}>
        {items.map((item) => {
          const pct = Math.max(2, Math.round((item.value / maxVal) * 100));
          return (
            <div key={item.label} style={{ display: "grid", gap: "4px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.82rem" }}>
                <span>{orNA(item.label)}</span>
                <strong>{item.formattedValue}</strong>
              </div>
              <div
                style={{
                  height: "10px",
                  borderRadius: "999px",
                  background: "var(--surface-alt)",
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    width: `${pct}%`,
                    height: "100%",
                    background: "var(--brand)",
                    borderRadius: "999px",
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
