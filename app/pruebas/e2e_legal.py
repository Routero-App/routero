#!/usr/bin/env python3
"""Recorridos de aceptación legal con Supabase falso; nunca usa el backend real."""
import hashlib
import json
import os
import re
import sys
import traceback

from playwright.sync_api import sync_playwright, expect
from ayuda_pagina import ruta_index

import e2e_login

RAIZ = e2e_login.RAIZ
HOST = e2e_login.HOST
CAP = os.path.join(RAIZ, "pruebas", "capturas")
os.makedirs(CAP, exist_ok=True)


def fixture_docs():
    """Versiones inventadas para habilitar el camino positivo solo en memoria."""
    out = {}
    for key, title in (("terminos", "Términos de prueba"), ("privacidad", "Privacidad de prueba"),
                       ("cookies", "Cookies de prueba"), ("reembolsos", "Reembolsos de prueba")):
        raw = ("Routero e2e fixture final " + key).encode("utf-8")
        out[key] = {"id": "e2e-final-" + key, "titulo": title,
                    "sha256": hashlib.sha256(raw).hexdigest(),
                    "html": "<h1>" + title + "</h1><p>Documento ficticio para e2e.</p>"}
    return out


DOCS = fixture_docs()


class FalsoLegal(e2e_login.Falso):
    """Extiende el fake de login únicamente con endpoints legales y su evidencia."""
    def __init__(self, usuarios, membresias):
        super().__init__(usuarios, membresias)
        self.eventos_legales = []
        self.vigentes = set()   # correos con aceptación vigente (simula legal_aceptaciones del servidor)

    def vigente(self, correo):
        return correo in self.vigentes or any(e["correo_auth"] == correo for e in self.eventos_legales)

    def manejar(self, route, req):
        ruta = re.sub(r"^https?://[^/]+", "", req.url).split("?")[0]
        fn = ruta.rsplit("/", 1)[-1]
        if ruta.startswith("/rest/v1/rpc/routero_legal_"):
            headers = {k.lower(): v for k, v in req.headers.items()}
            cuerpo = {}
            try:
                cuerpo = json.loads(req.post_data or "{}")
            except Exception:
                pass
            self.llamadas.append((req.method, ruta, cuerpo, req.url))
            correo = self.correo_de(headers)
            def ok(datos, st=200):
                route.fulfill(status=st, headers=dict(e2e_login.CORS, **{"content-type": "application/json"}), body=json.dumps(datos))
            if req.method == "OPTIONS":
                return route.fulfill(status=204, headers=e2e_login.CORS)
            if not correo:
                return ok({"code": "42501", "message": "authenticated session required"}, 401)
            if fn == "routero_legal_estado":
                return ok({"usuario_id": e2e_login.uid(correo), "habilitado": True, "vigente": self.vigente(correo), "terminos_id": DOCS["terminos"]["id"], "privacidad_id": DOCS["privacidad"]["id"],
                           "cookies_id": DOCS["cookies"]["id"], "reembolsos_id": DOCS["reembolsos"]["id"]})
            if fn == "routero_legal_aceptar":
                if cuerpo.get("p_usuario_esperado") != e2e_login.uid(correo):
                    return ok({"code": "22023", "message": "expected user mismatch"}, 400)
                self.eventos_legales.append({"correo_auth": correo, **cuerpo})
                return ok({"id": cuerpo.get("p_evento"), "fecha_servidor": "2026-11-19T20:00:00Z", "registrado": True})
            return ok({"code": "42883", "message": "function does not exist"}, 404)
        return super().manejar(route, req)


def final_docs_script():
    return "window.LP_SIN_LEGAL=false; window.LP.LEGALES.config.publicado=true; window.LP.LEGALES.documentos=" + json.dumps(DOCS, ensure_ascii=False) + ";"


def fake_and_page(nav, usuarios=None, membresias=None, final=False):
    usuarios = usuarios or {"dueno@x.com": {"clave": "clave1234", "nombre": ""}}
    membresias = membresias or {"dueno@x.com": [{"empresa_id": "e-1", "empresa": "Empresa Uno", "rol": "dueno", "marca": {"nombre": "Empresa Uno"}}]}
    fake = FalsoLegal(usuarios, membresias)
    ctx, pg = e2e_login.nuevo(nav, fake, extra_init="window.LP_SIN_LEGAL=false;" if final else "window.LP_SIN_LEGAL=false;")
    errors = []
    pg.on("pageerror", lambda e: errors.append(str(e)))
    return fake, ctx, pg, errors


def activar(pg):
    pg.evaluate(final_docs_script())


def entrar(pg, correo="dueno@x.com"):
    assert pg.locator("#login .legal-casillas").count() == 0, "iniciar sesión no pide casillas"
    pg.fill("#lg-correo", correo); pg.fill("#lg-clave", "clave1234"); pg.click("#lg-entrar")


def crear_form(pg, nombre=""):
    pg.click("#lg-crear")
    pg.wait_for_selector("#lg-crear-ok")
    pg.fill("#lg-empresa", "Empresa Legal")
    if nombre:
        pg.fill("#lg-nombre", nombre)
    pg.fill("#lg-correo", "alta@x.com")
    pg.fill("#lg-clave", "clave1234")


def test_borrador_bloquea(nav, url):
    fake, ctx, pg, errors = fake_and_page(nav)
    pg.goto(url)
    pg.wait_for_selector("#lg-crear")
    # Documentos en borrador aunque legal/config.json ya esté publicado: un borrador nunca se acepta.
    pg.evaluate("window.LP.LEGALES.config.publicado=false")
    crear_form(pg)
    assert "opcional" in pg.locator("label[for=lg-nombre]").inner_text().lower()
    assert pg.locator("#lg-nombre").input_value() == ""
    boxes = pg.locator(".legal-casillas input[type=checkbox]")
    assert boxes.count() == 2 and boxes.nth(0).is_checked() is False and boxes.nth(1).is_checked() is False
    boxes.nth(0).check(); boxes.nth(1).check()
    pg.click("#lg-crear-ok")
    expect(pg.locator(".legal-borrador")).to_contain_text("preparaci")
    expect(pg.locator(".legal-error")).to_contain_text("preparaci")
    assert not any(c[1] == "/auth/v1/signup" for c in fake.llamadas)
    assert pg.locator("#lg-crear-ok").is_visible()
    assert not errors, errors
    ctx.close()


def test_registro_y_registro_de_evidencia(nav, url):
    fake, ctx, pg, errors = fake_and_page(nav, final=True)
    pg.goto(url)
    pg.wait_for_selector("#lg-crear")
    activar(pg)
    crear_form(pg)
    cajas = pg.locator(".legal-casillas input[type=checkbox]")
    assert cajas.count() == 2 and not cajas.nth(0).is_checked() and not cajas.nth(1).is_checked()
    # Los enlaces muestran el documento conservando los datos ingresados.
    for tipo, titulo in (("terminos", "Términos de prueba"), ("privacidad", "Privacidad de prueba")):
        pg.locator('#login .legal-casillas [data-legal-doc="%s"]' % tipo).click()
        expect(pg.locator(".legal-documento")).to_contain_text(titulo)
        expect(pg.locator("[data-descargar-documento]")).to_be_visible()
        assert pg.locator("#lg-empresa").input_value() == "Empresa Legal"
        assert pg.locator("#lg-correo").input_value() == "alta@x.com"
        pg.click("[data-cerrar-documento]")
        assert pg.locator("#lg-empresa").input_value() == "Empresa Legal"
    cajas.nth(0).check()
    pg.click("#lg-crear-ok")
    expect(pg.locator(".legal-error")).to_contain_text("por separado")
    assert not any(c[1] == "/auth/v1/signup" for c in fake.llamadas)
    cajas.nth(1).check()
    pg.click("#lg-crear-ok")
    pg.wait_for_selector("body.listo")
    assert pg.locator("#lg-nombre").count() == 0
    signup = [c[2] for c in fake.llamadas if c[1] == "/auth/v1/signup"][-1]
    assert signup.get("data", {}).get("nombre", "") == ""
    meta = signup.get("data", {}).get("routero_legal", {})
    assert meta.get("contexto") == "registro" and meta.get("terminos") is True and meta.get("privacidad") is True
    assert set(meta.get("documentos", {})) == {"terminos", "privacidad", "cookies", "reembolsos"}
    assert "marketing" not in json.dumps(meta).lower() and "cookies_consent" not in json.dumps(meta).lower()
    assert len(fake.eventos_legales) == 1
    estado_i = [i for i, c in enumerate(fake.llamadas) if c[1].endswith("routero_legal_estado")]
    legal_i = [i for i, c in enumerate(fake.llamadas) if c[1].endswith("routero_legal_aceptar")]
    assert estado_i and len(legal_i) == 1 and estado_i[0] < legal_i[0]
    ev = fake.eventos_legales[0]
    assert ev["correo_auth"] == "alta@x.com" and ev["p_contexto"] == "registro"
    assert ev["p_empresa"] is None and re.fullmatch(r"[0-9a-f-]{36}", ev["p_evento"])
    assert ev["p_usuario_esperado"] == e2e_login.uid("alta@x.com")
    assert ev["p_terminos"] is True and ev["p_privacidad"] is True
    assert {k: ev["p_documentos"][k]["id"] for k in DOCS} == {k: DOCS[k]["id"] for k in DOCS}
    assert ev["p_ocurrida_cliente"] and all(ev["p_documentos"][k]["sha256"] == DOCS[k]["sha256"] for k in DOCS)
    assert not errors, errors
    ctx.close()


def test_invitacion_por_gestor(nav, url):
    fake, ctx, pg, errors = fake_and_page(nav, final=True)
    fake.vigentes.add("dueno@x.com")
    pg.goto(url)
    pg.wait_for_selector("#lg-correo")
    activar(pg)
    entrar(pg)
    pg.wait_for_selector("body.listo")
    assert pg.locator(".legal-capa").count() == 0 and not fake.eventos_legales, "con aceptación vigente no se pregunta de nuevo"
    pg.evaluate("() => { location.hash = '#/config/equipo' }")
    pg.wait_for_selector("#eq-invitar")
    assert pg.locator("#eq-personas .legal-casillas").count() == 0, "invitar no pide casillas"
    pg.fill("#eq-correo", "invitado@x.com")
    pg.click("#eq-invitar")
    pg.wait_for_selector("#eq-codigo")
    assert any(c[1].endswith("routero_invitar_perfil") for c in fake.llamadas)
    assert not fake.eventos_legales
    assert not errors, errors
    ctx.close()


def test_sesion_pide_una_vez(nav, url):
    """Sin aceptación vigente (nunca aceptó, o hay versión nueva) se pide una vez al iniciar sesión; después ya no."""
    fake, ctx, pg, errors = fake_and_page(nav, final=True)
    pg.goto(url)
    pg.wait_for_selector("#lg-correo")
    activar(pg)
    entrar(pg)
    pg.wait_for_selector(".legal-capa")
    cajas = pg.locator(".legal-capa .legal-casillas input[type=checkbox]")
    assert cajas.count() == 2 and not cajas.nth(0).is_checked() and not cajas.nth(1).is_checked()
    pg.click("[data-legal-continuar]")
    expect(pg.locator(".legal-capa .legal-error")).to_contain_text("por separado")
    cajas.nth(0).check(); cajas.nth(1).check()
    pg.click("[data-legal-continuar]")
    pg.wait_for_selector("body.listo")
    ev = [e for e in fake.eventos_legales if e["p_contexto"] == "sesion"]
    assert len(ev) == 1 and ev[0]["correo_auth"] == "dueno@x.com" and ev[0]["p_terminos"] is True and ev[0]["p_privacidad"] is True
    assert not errors, errors
    ctx.close()
    # otra vez desde otro dispositivo (sesión nueva): el servidor ya tiene la aceptación vigente, no se pregunta
    ctx2, pg2 = e2e_login.nuevo(nav, fake, extra_init="window.LP_SIN_LEGAL=false;")
    pg2.goto(url); pg2.wait_for_selector("#lg-correo"); activar(pg2)
    entrar(pg2)
    pg2.wait_for_selector("body.listo")
    assert pg2.locator(".legal-capa").count() == 0 and len(fake.eventos_legales) == 1
    ctx2.close()


def test_recuperacion_no_condicionada(nav, url):
    fake, ctx, pg, errors = fake_and_page(nav)
    pg.goto(url)
    pg.wait_for_selector("#lg-olvide")
    pg.click("#lg-olvide")
    pg.wait_for_selector("#lg-enviar")
    assert pg.locator(".legal-casillas").count() == 0, "recuperar la contraseña no pide casillas"
    pg.fill("#lg-correo", "dueno@x.com")
    pg.click("#lg-enviar")
    pg.wait_for_selector("text=Revise su correo")
    assert any(c[1] == "/auth/v1/recover" for c in fake.llamadas)
    assert not any(c[1].endswith("routero_legal_aceptar") for c in fake.llamadas)
    assert not errors, errors
    ctx.close()


def test_ficha_cliente_no_es_consentimiento_tercero(nav, url):
    fake, ctx, pg, errors = fake_and_page(nav, final=True)
    fake.vigentes.add("dueno@x.com")
    pg.goto(url)
    pg.wait_for_selector("#lg-correo")
    activar(pg)
    entrar(pg)
    pg.wait_for_selector("body.listo")
    pg.evaluate("() => { location.hash = '#/clientes/nuevo' }")
    pg.wait_for_selector("#cf-guardar")
    assert pg.locator("#contenido .legal-casillas").count() == 0, "guardar un cliente no pide casillas"
    pg.fill("#cf-nombre", "Cliente Tercero")
    pg.fill("#cf-direccion", "Calle 8")
    pg.click("#cf-guardar")
    pg.wait_for_function("() => location.hash.startsWith('#/clientes/') && location.hash !== '#/clientes/nuevo'")
    assert not fake.eventos_legales, "la ficha de un cliente no genera evidencia legal"
    assert not errors, errors
    ctx.close()


def correr(nombre, url, nav):
    tests = [test_borrador_bloquea, test_registro_y_registro_de_evidencia,
             test_invitacion_por_gestor, test_sesion_pide_una_vez, test_recuperacion_no_condicionada,
             test_ficha_cliente_no_es_consentimiento_tercero]
    fallas = 0
    for test in tests:
        print("  - " + test.__name__, flush=True)
        try:
            test(nav, url)
        except Exception:
            fallas += 1
            traceback.print_exc()
    return fallas


def main():
    rutas = {"index": ruta_index(), "dist": os.path.join(RAIZ, "dist", "index.html")}
    cuales = sys.argv[1:] or ["index", "dist"]
    total = 0
    with sync_playwright() as p:
        nav = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        for nombre in cuales:
            print("\n== legales: %s ==" % rutas[nombre], flush=True)
            total += correr(nombre, "file://" + rutas[nombre], nav)
        nav.close()
    print("\n" + ("TODO EN VERDE" if not total else "%d recorridos con fallas" % total))
    sys.exit(1 if total else 0)


if __name__ == "__main__":
    main()
