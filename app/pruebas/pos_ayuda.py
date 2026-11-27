"""
pruebas/pos_ayuda.py — Shared helpers for the browser tests that drive the point of sale (Playwright, sync API).
The payment block of the POS is collapsed by default (it starts on credit): open it before using its buttons and fields.
"""


def abrir_pago(pg):
    """Expands the payment block if it is collapsed."""
    if not pg.locator("#pos-pago-toggle").is_visible() and pg.locator("[data-a=ver-carrito]").is_visible():
        pg.click("[data-a=ver-carrito]")             # narrow screens: payment lives in the ticket view
    if pg.locator("#pos-pago-toggle").get_attribute("aria-expanded") != "true":
        pg.click("#pos-pago-toggle")


def elegir_metodo(pg, nombre):
    """Chooses a payment method by its stored name ("Efectivo", "Crédito", "Zelle"…), expanding the payment block first."""
    abrir_pago(pg)
    pg.locator('#pos-metodos [data-m="%s"]' % nombre).click()


def editar_linea(pg, i=0, cajas=None, precio=None):
    """Edits a ticket line through its editor (tap the line, change quantity and/or price, Save)."""
    pg.locator('#pos-lineas .lt-fila[data-i="%d"] .lt-abrir' % i).click()
    pg.wait_for_selector("#le-guardar")
    if cajas is not None:
        pg.fill("#le-cajas", str(cajas))
    if precio is not None:
        pg.fill("#le-precio", str(precio))
    pg.click("#le-guardar")
    pg.wait_for_selector("#le-guardar", state="detached")
