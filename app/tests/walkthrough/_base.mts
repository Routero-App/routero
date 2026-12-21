/* Shared helpers for the walkthrough (recorrido). */
import fs from "node:fs";
import path from "node:path";
import { chromium, type Page, type Browser } from "playwright";
import { staticServer } from "../helper_server.mts";
import { indexPath, INDEX_ROOT } from "../helper_page.mts";

export const OUTPUT = path.resolve(import.meta.dirname, "..", "screenshots", "walkthrough");
fs.mkdirSync(OUTPUT, { recursive: true });

export type WalkthroughEvent = { tipo: string; texto: string; t: number };
export type Step = {
  n: number;
  titulo: string;
  accion: string;
  url: string;
  visto: string;
  eventos: WalkthroughEvent[];
  errores: string[];
  captura: string;
  resultado: "ok" | "falla" | "nota";
  nota?: string;
};

export class WalkthroughRun {
  pasos: Step[] = [];
  errores: string[] = [];
  n = 0;
  pg: Page;
  nombre: string;
  constructor(pg: Page, name: string) {
    this.pg = pg;
    this.nombre = name;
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
      const reg = (type: string, text: any) =>
        w.__eventos.push({
          tipo: type,
          texto: String(text ?? "")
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
      ui.avisar = (x: any, title: any) => {
        reg("aviso", (title ? title + " — " : "") + x);
        return a0(x, title);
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
  async eventos(): Promise<WalkthroughEvent[]> {
    return this.pg.evaluate(() => {
      const w = window as any;
      const e = w.__eventos || [];
      w.__eventos = [];
      return e;
    });
  }
  /** Runs one step: performs `accion`, then records what the page shows. */
  async paso(title: string, action: string, fn: () => Promise<string | void>, opts: { esperar?: number } = {}) {
    this.n++;
    const before = this.errores.length;
    let note: string | undefined,
      result: Step["resultado"] = "ok";
    try {
      const r = await Promise.race([
        fn(),
        new Promise<never>((_, rej) =>
          setTimeout(() => rej(new Error("STEP TIMEOUT (25 s) — the page or a control stopped responding")), 25000)
        ),
      ]);
      if (typeof r === "string") note = r;
    } catch (e: any) {
      result = "falla";
      note = "EXCEPTION: " + (e && e.message ? e.message.split("\n")[0] : String(e));
    }
    if (process.env.RECORRIDO_DEBUG) console.log("   [fn done]");
    await this.pg.waitForTimeout(opts.esperar ?? 400);
    const capture = `${String(this.n).padStart(2, "0")}-${title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .slice(0, 40)}.png`;
    try {
      await this.pg.screenshot({
        path: path.join(OUTPUT, capture),
        fullPage: false,
        timeout: 8000,
        animations: "disabled",
        caret: "initial",
      });
    } catch (e: any) {
      if (process.env.RECORRIDO_DEBUG) console.log("   [screenshot failed] " + e.message.split("\n")[0]);
    }
    if (process.env.RECORRIDO_DEBUG) console.log("   [shot done]");
    const seen = await this.pg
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
    const events = await this.eventos().catch(() => []);
    const errors = this.errores.slice(before);
    if (errors.length && result === "ok") result = "nota";
    this.pasos.push({
      n: this.n,
      titulo: title,
      accion: action,
      url: this.pg.url().replace(/^.*?#/, "#"),
      visto: seen,
      eventos: events,
      errores: errors,
      captura: capture,
      resultado: result,
      nota: note,
    });
    process.stdout.write(
      `${result === "ok" ? "✓" : result === "falla" ? "✗" : "!"} ${this.n}. ${title}${note ? " — " + note : ""}\n`
    );
  }
  /** Writes the step-by-step log as Markdown. */
  guardar(file: string, heading: string) {
    const L: string[] = [heading, ""];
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
    fs.writeFileSync(path.join(OUTPUT, file), L.join("\n"));
  }
}

export async function openLocal(): Promise<{ nav: Browser; pg: Page; url: string; cerrar: () => Promise<void> }> {
  indexPath();
  const s = await staticServer(INDEX_ROOT);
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
export async function uiControls(pg: Page): Promise<string> {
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
