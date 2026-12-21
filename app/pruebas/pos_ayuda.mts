/* pruebas/pos_ayuda.mts — Shared helpers for the browser tests that drive the point of sale (Playwright).
   The payment block of the POS is collapsed by default (it starts on credit): open it before using its buttons and fields. */
import type { Page } from "playwright";

/** Expands the payment block if it is collapsed. */
export async function abrirPago(pg: Page): Promise<void> {
  if (!(await pg.locator("#pos-pago-toggle").isVisible()) && (await pg.locator("[data-a=ver-carrito]").isVisible())) {
    await pg.click("[data-a=ver-carrito]"); // narrow screens: payment lives in the ticket view
  }
  if ((await pg.locator("#pos-pago-toggle").getAttribute("aria-expanded")) !== "true") {
    await pg.click("#pos-pago-toggle");
  }
}

/** Chooses a payment method by its stored name ("Efectivo", "Crédito", "Zelle"…), expanding the payment block first. */
export async function elegirMetodo(pg: Page, name: string): Promise<void> {
  await abrirPago(pg);
  await pg.locator(`#pos-metodos [data-m="${name}"]`).click();
}

/** Edits a ticket line through its editor (tap the line, change quantity and/or price, Save). */
export async function editarLinea(
  pg: Page,
  i = 0,
  opts: { cajas?: number | string | null; precio?: number | string | null } = {}
): Promise<void> {
  await pg.locator(`#pos-lineas .lt-fila[data-i="${i}"] .lt-abrir`).click();
  await pg.waitForSelector("#le-guardar");
  if (opts.cajas != null) await pg.fill("#le-cajas", String(opts.cajas));
  if (opts.precio != null) await pg.fill("#le-precio", String(opts.precio));
  await pg.click("#le-guardar");
  await pg.waitForSelector("#le-guardar", { state: "detached" });
}
