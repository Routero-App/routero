"use client";

import React, { useState } from "react";
import { useApp } from "../../context/AppProvider";
import { enforceSingleDefaultBases, normalizeBase, validateBase } from "../../lib/bases";
import { orNA } from "../../lib/format";
import type { BaseLocation, BaseType, Truck } from "../../types/domain";

export function BasesAndZonesPanel() {
  const { t, store, saveCompanyConfig, saveBaseLocation, saveTruck, showToast } = useApp();

  const [zoneName, setZoneName] = useState("");
  const [baseName, setBaseName] = useState("");
  const [baseAddress, setBaseAddress] = useState("");
  const [baseNotes, setBaseNotes] = useState("");
  const [baseLat, setBaseLat] = useState("");
  const [baseLng, setBaseLng] = useState("");
  const [baseTypes, setBaseTypes] = useState<BaseType[]>(["departure"]);
  const [baseErr, setBaseErr] = useState<Record<string, string>>({});

  const [truckName, setTruckName] = useState("");
  const [truckPlate, setTruckPlate] = useState("");
  const [truckDriver, setTruckDriver] = useState("");

  const handleAddZone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!zoneName.trim()) return;
    const nextZones = [
      ...store.config.zones,
      { name: zoneName.trim(), days: store.config.deliveryDays },
    ];
    await saveCompanyConfig({ ...store.config, zones: nextZones });
    setZoneName("");
    showToast(t("ui.guardado"), "ok");
  };

  const handleRemoveZone = async (idx: number) => {
    const nextZones = store.config.zones.filter((_, i) => i !== idx);
    await saveCompanyConfig({ ...store.config, zones: nextZones });
  };

  const handleAddBase = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs = validateBase({
      name: baseName,
      address: baseAddress,
      notes: baseNotes,
      types: baseTypes,
      lat: baseLat,
      lng: baseLng,
    });
    if (Object.keys(errs).length > 0) {
      setBaseErr(errs);
      return;
    }
    setBaseErr({});
    const base: BaseLocation = normalizeBase({
      id: `BASE-${Date.now().toString(36)}`,
      name: baseName,
      address: baseAddress,
      notes: baseNotes,
      types: baseTypes,
      lat: baseLat ? Number(baseLat) : null,
      lng: baseLng ? Number(baseLng) : null,
      active: true,
    });
    const updatedBases = enforceSingleDefaultBases([...store.config.bases, base]);
    await saveCompanyConfig({ ...store.config, bases: updatedBases });
    await saveBaseLocation(base);
    setBaseName("");
    setBaseAddress("");
    setBaseNotes("");
    setBaseLat("");
    setBaseLng("");
    showToast(t("ui.guardado"), "ok");
  };

  const handleAddTruck = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!truckName.trim()) return;
    const truck: Truck = {
      id: `TRK-${Date.now().toString(36)}`,
      name: truckName.trim(),
      plate: truckPlate.trim(),
      driver: truckDriver.trim(),
      active: true,
    };
    await saveTruck(truck);
    setTruckName("");
    setTruckPlate("");
    setTruckDriver("");
    showToast(t("ui.guardado"), "ok");
  };

  return (
    <div style={{ display: "grid", gap: "16px" }}>
      <section className="card">
        <h3 className="card-title">{t("cfg.zonas")}</h3>
        <form onSubmit={handleAddZone} className="btn-group" style={{ marginBottom: "12px" }}>
          <input
            className="input"
            style={{ flex: 1 }}
            value={zoneName}
            onChange={(e) => setZoneName(e.target.value)}
            placeholder={t("cli.zona")}
            required
          />
          <button type="submit" className="btn btn-primary">
            + {t("ui.agregar")}
          </button>
        </form>
        {store.config.zones.length === 0 ? (
          <p className="text-muted" style={{ margin: 0 }}>{orNA("")}</p>
        ) : (
          <div style={{ display: "grid", gap: "6px" }}>
            {store.config.zones.map((z, idx) => (
              <div
                key={`${z.name}_${idx}`}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "8px",
                  border: "1px solid var(--line)",
                  borderRadius: "8px",
                }}
              >
                <strong>{orNA(z.name)}</strong>
                <button type="button" className="btn btn-sm" onClick={() => handleRemoveZone(idx)}>
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card">
        <h3 className="card-title">{t("bases.titulo")}</h3>
        <form onSubmit={handleAddBase} style={{ marginBottom: "14px" }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
            <div className="field">
              <label htmlFor="b-name">{t("cli.nombre")} *</label>
              <input id="b-name" className="input" value={baseName} onChange={(e) => setBaseName(e.target.value)} required />
              {baseErr.name && <span className="badge badge-danger">{baseErr.name}</span>}
            </div>
            <div className="field">
              <label htmlFor="b-addr">{t("cli.direccion")} *</label>
              <input id="b-addr" className="input" value={baseAddress} onChange={(e) => setBaseAddress(e.target.value)} required />
              {baseErr.address && <span className="badge badge-danger">{baseErr.address}</span>}
            </div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "10px" }}>
            <div className="field">
              <label htmlFor="b-lat">Lat</label>
              <input id="b-lat" className="input" value={baseLat} onChange={(e) => setBaseLat(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="b-lng">Lng</label>
              <input id="b-lng" className="input" value={baseLng} onChange={(e) => setBaseLng(e.target.value)} />
            </div>
            <div className="field">
              <label>{t("bases.rol")}</label>
              <div className="btn-group">
                {(["departure", "parking"] as const).map((bt) => (
                  <label key={bt} style={{ display: "flex", gap: "5px", alignItems: "center" }}>
                    <input
                      type="checkbox"
                      checked={baseTypes.includes(bt)}
                      onChange={(e) =>
                        setBaseTypes((prev) =>
                          e.target.checked ? [...prev, bt] : prev.filter((x) => x !== bt)
                        )
                      }
                    />
                    <span>{bt === "departure" ? t("bases.salida") : t("bases.estac")}</span>
                  </label>
                ))}
              </div>
              {baseErr.types && <span className="badge badge-danger">{baseErr.types}</span>}
            </div>
          </div>
          {baseErr.coord && <div className="notice notice-danger">{baseErr.coord}</div>}
          <div className="field">
            <label htmlFor="b-notes">{t("imp.notas")}</label>
            <input id="b-notes" className="input" value={baseNotes} onChange={(e) => setBaseNotes(e.target.value)} />
          </div>
          <button type="submit" className="btn btn-primary">
            + {t("bases.agregar")}
          </button>
        </form>

        {store.config.bases.length === 0 ? (
          <p className="text-muted" style={{ margin: 0 }}>{orNA("")}</p>
        ) : (
          <div style={{ display: "grid", gap: "8px" }}>
            {store.config.bases.map((b) => (
              <div
                key={b.id}
                style={{
                  padding: "10px",
                  border: "1px solid var(--line)",
                  borderRadius: "8px",
                  display: "flex",
                  justifyContent: "space-between",
                  gap: "8px",
                }}
              >
                <div>
                  <strong>{orNA(b.name)}</strong>
                  <div className="text-muted" style={{ fontSize: "0.82rem" }}>
                    {orNA(b.address)}
                  </div>
                </div>
                <span className="badge">{b.types.join(" · ")}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card">
        <h3 className="card-title">{t("cfg.camiones")}</h3>
        <form onSubmit={handleAddTruck} style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "flex-end", marginBottom: "12px" }}>
          <div className="field" style={{ flex: "1 1 160px", marginBottom: 0 }}>
            <label htmlFor="tr-name">{t("imp.camion")}</label>
            <input id="tr-name" className="input" value={truckName} onChange={(e) => setTruckName(e.target.value)} required />
          </div>
          <div className="field" style={{ flex: "1 1 120px", marginBottom: 0 }}>
            <label htmlFor="tr-plate">{t("cfg.placa")}</label>
            <input id="tr-plate" className="input" value={truckPlate} onChange={(e) => setTruckPlate(e.target.value)} />
          </div>
          <div className="field" style={{ flex: "1 1 160px", marginBottom: 0 }}>
            <label htmlFor="tr-driver">{t("ent.chofer")}</label>
            <input id="tr-driver" className="input" value={truckDriver} onChange={(e) => setTruckDriver(e.target.value)} />
          </div>
          <button type="submit" className="btn btn-primary">
            + {t("ui.agregar")}
          </button>
        </form>

        {store.trucks.length === 0 ? (
          <p className="text-muted" style={{ margin: 0 }}>{orNA("")}</p>
        ) : (
          <div style={{ display: "grid", gap: "8px" }}>
            {store.trucks.map((tr) => (
              <div
                key={tr.id}
                style={{
                  padding: "10px",
                  border: "1px solid var(--line)",
                  borderRadius: "8px",
                  display: "flex",
                  flexWrap: "wrap",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "10px",
                }}
              >
                <div>
                  <strong>{orNA(tr.name)}</strong> · {orNA(tr.driver)} ({orNA(tr.plate)})
                </div>
                <div className="btn-group">
                  <select
                    className="select"
                    style={{ width: "auto", minHeight: "34px" }}
                    value={tr.departureBaseId || ""}
                    onChange={(e) =>
                      saveTruck({ ...tr, departureBaseId: e.target.value || undefined })
                    }
                    aria-label={`${tr.name} departure base`}
                  >
                    <option value="">{t("bases.camSalida")}</option>
                    {store.config.bases
                      .filter((b) => b.types.includes("departure"))
                      .map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                  </select>
                  <select
                    className="select"
                    style={{ width: "auto", minHeight: "34px" }}
                    value={tr.parkingBaseId || ""}
                    onChange={(e) =>
                      saveTruck({ ...tr, parkingBaseId: e.target.value || undefined })
                    }
                    aria-label={`${tr.name} parking base`}
                  >
                    <option value="">{t("bases.camEstac")}</option>
                    {store.config.bases
                      .filter((b) => b.types.includes("parking"))
                      .map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                  </select>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
