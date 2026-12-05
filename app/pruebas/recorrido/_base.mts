/* Shared helpers for the walkthrough (recorrido). */
import fs from "node:fs";
import path from "node:path";
import { chromium, type Page, type Browser } from "playwright";
import { servidorEstatico } from "../ayuda_servidor.mts";
import { rutaIndex, RAIZ_INDEX } from "../ayuda_pagina.mts";

export const SALIDA = path.resolve(import.meta.dirname, "..", "capturas", "recorrido");
fs.mkdirSync(SALIDA, { recursive: true });

export type Evento = { tipo: string; texto: string; t: number };
export type Paso = {
  n: number;
  titulo: string;
  accion: string;
  url: string;
  visto: string;
  eventos: Evento[];
  errores: string[];
  captura: string;
  resultado: "ok" | "falla" | "nota";
  nota?: string;
};

export class Recorrido {
  pasos: Paso[] = [];
  errores: string[] = [];
  n = 0;
  pg: Page;
  nombre: string;
  constructor(pg: Page, nombre: string) {
    this.pg = pg;
    this.nombre = nombre;
    pg.on("pageerror", (e) => this.errores.push("pageerror: " + e.message));
    pg.on("console", (m) => {
      if (m.type() === "error") this.errores.push("console: " + m.text().slice(0, 300));
    });
  }
  /** Hooks LP.ui so every toast / warning / confirm / modal is recorded (call after each full page load). */
  async enganchar() {
    await this.pg.evaluate(() => {
      const w = window as any;
      if (w.__eventos) return;
      w.__eventos = [];
      const ui = w.LP.ui;
      const reg = (tipo: string, texto: any) =>
        w.__eventos.push({
          tipo,
          texto: String(texto ?? "")
            .replace(/<[^>]+>/g, " ")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 200),
          t: Date.now(),
        });
      const t0 = ui.toast;
      ui.toast = (x: any, op: any) => {
        reg("toast" + (op && op.tipo ? ":" + op.tipo : ""), x);
        return t0(x, op);
      };
      const a0 = ui.avisar;
      ui.avisar = (x: any, tit: any) => {
        reg("aviso", (tit ? tit + " — " : "") + x);
        return a0(x, tit);
      };
      const c0 = ui.confirmar;
      ui.confirmar = (x: any, op: any) => {
        reg("confirmar", (op && op.titulo ? op.titulo + " — " : "") + x);
        return c0(x, op);
      };
      const m0 = ui.modal;
      ui.modal = (op: any) => {
        reg("modal", (op.titulo || "") + " — " + (op.html || op.texto || ""));
        return m0(op);
      };
    });
  }
  async eventos(): Promise<Evento[]> {
    return this.pg.evaluate(() => {
      const w = window as any;
      const e = w.__eventos || [];
      w.__eventos = [];
      return e;
    });
  }
  /** Runs one step: performs `accion`, then records what the page shows. */
  async paso(titulo: string, accion: string, fn: () => Promise<string | void>, opc: { esperar?: number } = {}) {
    this.n++;
    const antes = this.errores.length;
    let nota: string | undefined,
      resultado: Paso["resultado"] = "ok";
    try {
      const r = await Promise.race([
        fn(),
        new Promise<never>((_, rej) =>
          setTimeout(() => rej(new Error("STEP TIMEOUT (25 s) — the page or a control stopped responding")), 25000)
        ),
      ]);
      if (typeof r === "string") nota = r;
    } catch (e: any) {
      resultado = "falla";
      nota = "EXCEPTION: " + (e && e.message ? e.message.split("\n")[0] : String(e));
    }
    if (process.env.RECORRIDO_DEBUG) console.log("   [fn done]");
    await this.pg.waitForTimeout(opc.esperar ?? 400);
    const captura = `${String(this.n).padStart(2, "0")}-${titulo
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .slice(0, 40)}.png`;
    try {
      await this.pg.screenshot({
        path: path.join(SALIDA, captura),
        fullPage: false,
        timeout: 8000,
        animations: "disabled",
        caret: "initial",
      });
    } catch (e: any) {
      if (process.env.RECORRIDO_DEBUG) console.log("   [screenshot failed] " + e.message.split("\n")[0]);
    }
    if (process.env.RECORRIDO_DEBUG) console.log("   [shot done]");
    const visto = await this.pg
      .evaluate(() => {
        const main = document.querySelector("main") || document.body;
        const h = main.querySelector("h1,h2,h3");
        const modal = document.querySelector(
          "#capa-modales .modal-cuerpo, #capa-modales [role=dialog]"
        ) as HTMLElement | null;
        const errores = [...document.querySelectorAll(".campo-error")]
          .map((e) => (e.textContent || "").trim())
          .filter(Boolean);
        return (
          (h ? h.textContent!.trim() : "") +
          (modal ? " | MODAL: " + modal.innerText.replace(/\s+/g, " ").slice(0, 160) : "") +
          (errores.length ? " | FIELD ERRORS: " + errores.join(" · ") : "")
        ).trim();
      })
      .catch(() => "");
    const eventos = await this.eventos().catch(() => []);
    const errores = this.errores.slice(antes);
    if (errores.length && resultado === "ok") resultado = "nota";
    this.pasos.push({
      n: this.n,
      titulo,
      accion,
      url: this.pg.url().replace(/^.*?#/, "#"),
      visto,
      eventos,
      errores,
      captura,
      resultado,
      nota,
    });
    process.stdout.write(
      `${resultado === "ok" ? "✓" : resultado === "falla" ? "✗" : "!"} ${this.n}. ${titulo}${nota ? " — " + nota : ""}\n`
    );
  }
  /** Writes the step-by-step log as Markdown. */
  guardar(archivo: string, encabezado: string) {
    const L: string[] = [encabezado, ""];
    for (const p of this.pasos) {
      L.push(`### ${p.n}. ${p.titulo} ${p.resultado === "ok" ? "✅" : p.resultado === "falla" ? "❌" : "⚠️"}`);
      L.push(`- **Action:** ${p.accion}`);
      L.push(`- **Route:** \`${p.url}\``);
      if (p.visto) L.push(`- **Screen shows:** ${p.visto}`);
      if (p.eventos.length)
        L.push(`- **Feedback to the user:** ` + p.eventos.map((e) => `\`${e.tipo}\` “${e.texto}”`).join("; "));
      else L.push(`- **Feedback to the user:** _none_`);
      if (p.nota) L.push(`- **Result:** ${p.nota}`);
      if (p.errores.length)
        L.push(`- **Console errors:** ` + p.errores.map((e) => "`" + e.replace(/`/g, "'") + "`").join("; "));
      L.push(`- Screenshot: \`${p.captura}\``, "");
    }
    fs.writeFileSync(path.join(SALIDA, archivo), L.join("\n"));
  }
}

export async function abrirLocal(): Promise<{ nav: Browser; pg: Page; url: string; cerrar: () => Promise<void> }> {
  rutaIndex();
  const s = await servidorEstatico(RAIZ_INDEX);
  const nav = await chromium.launch();
  const pg = await nav.newPage({ viewport: { width: 1280, height: 900 } });
  pg.setDefaultTimeout(6000);
  return {
    nav,
    pg,
    url: s.url,
    cerrar: async () => {
      await nav.close();
      await s.cerrar();
    },
  };
}

/** Dumps the interactive controls of <main> and the modal layer (used while writing steps). */
export async function controles(pg: Page): Promise<string> {
  return pg.$$eval(
    "main button, main a.btn, main input, main select, main textarea, #capa-modales button, #capa-modales input, #capa-modales select, #capa-modales textarea",
    (es) =>
      es
        .map(
          (e) =>
            e.tagName +
            " " +
            (e.id ? "#" + e.id : "") +
            " " +
            [...e.attributes]
              .filter((a) => a.name.startsWith("data-") || ["name", "type", "placeholder"].includes(a.name))
              .map((a) => a.name + "=" + a.value)
              .join(",") +
            " | " +
            ((e as HTMLElement).innerText || "").trim().slice(0, 30)
        )
        .join("\n")
  );
}
