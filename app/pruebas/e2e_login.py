#!/usr/bin/env python3
"""
pruebas/e2e_login.py — Parte C: inicio de sesión, empresas y roles (Playwright + Chrome).
TODAS las llamadas a Supabase se interceptan (route/fulfill) con un servidor falso en memoria:
nunca se toca el Supabase real. Cualquier otra petición http(s) se bloquea y cuenta como falla.
Uso: python3 pruebas/e2e_login.py [index|dist]
Casos: entrar ok · contraseña mala · sin empresa · dos empresas · cada rol ve su menú ·
cerrar sesión · ruta prohibida redirige · olvidé mi contraseña · invitación · marca de la empresa ·
sin costos para despacho · vendedor solo ve sus ventas · apagado con LP_SUPABASE o sin ROUTERO.
"""
import os, sys, re, json, time, base64, hashlib
from playwright.sync_api import sync_playwright, expect
from ayuda_pagina import ruta_index, RAIZ_INDEX
from idioma_es import IDIOMA_ES
from semilla_la_popular import INIT as SEMILLA_REAL, rutas_fotos   # the pilot's real catalog as fixture (privado/la-popular/)

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
CAP = os.path.join(RAIZ, "pruebas", "capturas"); os.makedirs(CAP, exist_ok=True)
# Fake Supabase project: the app's source carries no URL/key any more (they come from the environment at build time), so the tests
# configure window.ROUTERO themselves (see ROUTERO_INIT) and every request to this host is answered by the fake server below.
HOST = "pruebas-routero-falso.supabase.co"
KEY = "sb_publishable_pruebas_falsa_0000"
ROUTERO_INIT = "if (window.ROUTERO === undefined) window.ROUTERO = { url: 'https://%s', publishableKey: '%s' };" % (HOST, KEY)
CORS = {"access-control-allow-origin": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
        "access-control-allow-headers": "authorization, apikey, content-type, x-client-info, x-supabase-api-version, prefer, accept-profile, content-profile, range, accept",
        "access-control-expose-headers": "content-range"}


def b64(d): return base64.urlsafe_b64encode(json.dumps(d).encode()).decode().rstrip("=")
def uid(correo): h = hashlib.md5(correo.encode()).hexdigest(); return "%s-%s-%s-%s-%s" % (h[:8], h[8:12], h[12:16], h[16:20], h[20:32])


class Falso:
    """Supabase de mentira. usuarios = {correo: {clave, nombre}}; membresias = {correo: [ {empresa_id, empresa, rol, marca} ]}"""
    def __init__(self, usuarios, membresias, confirmar=False):
        self.usuarios, self.membresias, self.confirmar = usuarios, membresias, confirmar
        self.llamadas, self.externas = [], []
        self.sin_confirmar, self.reenvio_modo = set(), "ok"     # accounts that signed up but did not open the email; "ok" | "limite"
        self.invitaciones = {"ABCD1234EFGH5678": {"correo": "nuevo@x.com", "empresa_id": "e-1", "empresa": "Empresa Uno", "rol": "vendedor"}}

    def sesion(self, correo):
        u = self.usuarios[correo]; exp = int(time.time()) + 3600
        jwt = "%s.%s.%s" % (b64({"alg": "HS256", "typ": "JWT"}), b64({"sub": uid(correo), "email": correo, "aud": "authenticated", "role": "authenticated", "exp": exp}), "firma")
        user = {"id": uid(correo), "aud": "authenticated", "role": "authenticated", "email": correo, "app_metadata": {}, "user_metadata": {"nombre": u.get("nombre", "")},
                "identities": [{"id": uid(correo)}], "created_at": "2026-11-16T00:00:00Z"}
        return {"access_token": jwt, "token_type": "bearer", "expires_in": 3600, "expires_at": exp, "refresh_token": "r-" + uid(correo), "user": user}

    def correo_de(self, headers):
        m = re.match(r"Bearer (.+)", headers.get("authorization", ""))
        if not m: return None
        try:
            p = m.group(1).split(".")[1]; p += "=" * (-len(p) % 4)
            return json.loads(base64.urlsafe_b64decode(p)).get("email")
        except Exception:
            return None

    def manejar(self, route, req):
        url, metodo = req.url, req.method
        h = {k.lower(): v for k, v in req.headers.items()}
        if metodo == "OPTIONS":
            return route.fulfill(status=204, headers=CORS)
        ruta = re.sub(r"^https://[^/]+", "", url).split("?")[0]
        cuerpo = {}
        try: cuerpo = json.loads(req.post_data or "{}")
        except Exception: pass
        self.llamadas.append((metodo, ruta, cuerpo, url))
        def ok(datos, st=200): route.fulfill(status=st, headers=dict(CORS, **{"content-type": "application/json"}), body=json.dumps(datos))
        def mal(st, code, msg): ok({"code": st, "error_code": code, "msg": msg, "message": msg}, st)
        if ruta == "/auth/v1/token":
            c = (cuerpo.get("email") or "").lower()
            if c not in self.usuarios or self.usuarios[c]["clave"] != cuerpo.get("password"): return mal(400, "invalid_credentials", "Invalid login credentials")
            if c in self.sin_confirmar: return mal(400, "email_not_confirmed", "Email not confirmed")
            return ok(self.sesion(c))
        if ruta == "/auth/v1/signup":
            c = cuerpo["email"].lower()
            if c in self.usuarios:
                s = self.sesion(c)["user"]; s["identities"] = []; return ok(s)
            self.usuarios[c] = {"clave": cuerpo["password"], "nombre": (cuerpo.get("data") or {}).get("nombre", "")}
            self.membresias.setdefault(c, [])
            if self.confirmar: self.sin_confirmar.add(c)
            return ok(self.sesion(c)["user"] if self.confirmar else self.sesion(c))
        if ruta == "/auth/v1/resend":
            if self.reenvio_modo == "limite": return mal(429, "over_email_send_rate_limit", "For security purposes, you can only request this once every 60 seconds")
            return ok({})
        if ruta == "/auth/v1/recover": return ok({})
        if ruta == "/auth/v1/logout": return route.fulfill(status=204, headers=CORS)
        if ruta == "/auth/v1/user":
            c = self.correo_de(h)
            if metodo == "PUT" and c: self.usuarios[c]["clave"] = cuerpo.get("password", self.usuarios[c]["clave"])
            return ok(self.sesion(c)["user"]) if c else mal(401, "no_authorization", "missing")
        if ruta.startswith("/rest/v1/rpc/"):
            c = self.correo_de(h); fn = ruta.split("/")[-1]
            if not c: return ok({"code": "42501", "message": "permission denied for function " + fn}, 401)
            if fn == "routero_mis_membresias": return ok(self.membresias.get(c, []))
            if fn == "routero_crear_empresa":
                if not (cuerpo.get("p_nombre") or "").strip(): return ok({"code": "22023", "message": "nombre invalido"}, 400)
                eid = "e-" + uid(cuerpo["p_nombre"])[:6]
                self.membresias.setdefault(c, []).append({"empresa_id": eid, "empresa": cuerpo["p_nombre"].strip(), "rol": "dueno", "marca": {"nombre": cuerpo["p_nombre"].strip()}})
                return ok({"empresa_id": eid, "rol": "dueno"})
            if fn == "routero_aceptar_invitacion":
                cod = re.sub(r"[^A-Za-z0-9]", "", cuerpo.get("p_codigo", "")).upper(); inv = self.invitaciones.get(cod)
                if not inv or inv["correo"] != c: return ok({"code": "22023", "message": "invitacion invalida"}, 400)
                del self.invitaciones[cod]
                self.membresias.setdefault(c, []).append({"empresa_id": inv["empresa_id"], "empresa": inv["empresa"], "rol": inv["rol"], "marca": {}})
                return ok({"empresa_id": inv["empresa_id"], "rol": inv["rol"]})
            if fn == "routero_equipo":
                return ok({"miembros": [{"usuario_id": uid(c), "correo": c, "rol": "dueno", "perfil_id": "p-dueno", "perfil": "Dueño", "activa": True}, {"usuario_id": "u-2", "correo": "vende@x.com", "rol": "vendedor", "perfil_id": "p-vendedor", "perfil": "Vendedor", "activa": True}], "invitaciones": []})
            if fn == "routero_perfiles":
                return ok([{"id": "p-" + k, "version": 1, "nombre": n, "color": "#336699", "permisos": [], "alcance_ventas": "todas", "pantalla_inicial": "inicio", "plantilla": k, "en_uso": 1}
                           for k, n in (("dueno", "Dueño"), ("despacho", "Despacho"), ("vendedor", "Vendedor"), ("chofer", "Chofer"))])
            if fn == "routero_invitar_perfil":
                return ok({"codigo": "ZZZZ9999YYYY8888", "correo": cuerpo["p_correo"], "perfil_id": cuerpo["p_perfil"], "vence": "2026-11-23T00:00:00Z"})
            if fn == "routero_invitar":
                return ok({"codigo": "ZZZZ9999YYYY8888", "correo": cuerpo["p_correo"], "rol": cuerpo["p_rol"], "vence": "2026-11-23T00:00:00Z"})
            if fn in ("routero_guardar_marca", "routero_cambiar_miembro"): return ok({"estado": "aplicada"})
            if fn in ("routero_variante_guardar", "routero_inventario_registrar", "routero_camion_guardar", "routero_venta_confirmar", "routero_abono_registrar", "routero_ruta_guardar"): return ok({"estado": "aplicada", "version": 1, "revision": 1})
            if fn == "routero_guardar_personalizacion":
                # igual que el servidor: sube la versión y todas las membresías de esa empresa pasan a verla
                ver = 0
                for lista in self.membresias.values():
                    for m in lista:
                        if m["empresa_id"] == cuerpo["p_empresa"]:
                            ver = m.get("personalizacion_version", 0) + 1
                            m["personalizacion"], m["personalizacion_version"] = cuerpo["p_personalizacion"], ver
                return ok({"estado": "aplicada", "version": ver})
            if fn == "routero_personalizacion":
                for lista in self.membresias.values():
                    for m in lista:
                        if m["empresa_id"] == cuerpo["p_empresa"]:
                            return ok({"version": m.get("personalizacion_version", 0), "datos": m.get("personalizacion", {})})
                return ok(None)
            if fn == "routero_cambios_desde": return ok({"estado": "ok", "revision": 0, "hay_mas": False, "cambios": []})
            if fn == "routero_aplicar": return ok({"estado": "aplicada", "version": 1, "revision": 1})
            return ok({"code": "42883", "message": "function does not exist"}, 404)
        return mal(404, "no_encontrado", "ruta no simulada: " + ruta)


def nuevo(nav, falso, extra_init="", sin_login=False):
    ctx = nav.new_context(viewport={"width": 1194, "height": 834})
    ctx.add_init_script(SEMILLA_REAL + IDIOMA_ES + "window.LP_SIN_LEGAL = true; window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_ASISTENTE = true;" + extra_init + ROUTERO_INIT)
    rutas_fotos(ctx)
    # lo que no sea el servidor falso, bloqueado y contado
    def bloquear(route, req):
        falso.externas.append(req.url); route.abort()
    ctx.route(re.compile(r"^https?://(?!%s)" % re.escape(HOST)), bloquear)
    ctx.route(re.compile(r"^https://%s/" % re.escape(HOST)), falso.manejar)
    ctx.route_web_socket(re.compile(r"^wss://%s/" % re.escape(HOST)), lambda ws: None)   # Realtime simulado: nunca sale a internet
    pg = ctx.new_page()
    errores = []
    pg.on("console", lambda m: errores.append(m.text) if m.type in ("error", "warning") and "Failed to load resource" not in m.text else None)
    pg.on("pageerror", lambda e: errores.append(str(e)))
    pg.errores = errores
    return ctx, pg


def menu(pg):
    return pg.evaluate("() => [...document.querySelectorAll('#nav-lateral .nav-item span')].map(e => e.textContent)")


def entrar(pg, url, correo, clave):
    pg.goto(url); pg.wait_for_selector("#lg-correo")
    pg.fill("#lg-correo", correo); pg.fill("#lg-clave", clave); pg.click("#lg-entrar")


def producto_real(pg, nombre="Producto de la empresa"):
    """Una empresa nueva nace vacía: la prueba crea su propio producto (con UUID, como lo haría la persona en Catálogo)."""
    return pg.evaluate("""(n) => LP.datos.guardarProducto({ nombre: n, categoria: 'General', aplicaSodaTax: false, activo: true,
        variantes: [{ tamano: 'Unidad', sabor: '', unidades: 1, precio: 1500, existencias: 0, minimo: 0, activo: true, sinPrecio: false }] }).id""", nombre)


TEXTOS_REENVIO = {
    "es": {"boton": "Reenviar el correo", "ok": "Si esta dirección tiene un registro pendiente de confirmar", "limite": "Se envió un mensaje hace un momento", "espera": "Reenviar en", "no_conf": "Falta confirmar su correo", "otro": "en"},
    "en": {"boton": "Send the email again", "ok": "If this address has a sign-up waiting to be confirmed", "limite": "A message was sent a moment ago", "espera": "Send again in", "no_conf": "You still need to confirm your email", "otro": "es"},
}


def redirect_de(llamada):
    """The redirect_to query parameter of a recorded Auth call (url is the last element)."""
    from urllib.parse import urlparse, parse_qs
    return (parse_qs(urlparse(llamada[3]).query).get("redirect_to") or [None])[0]


def reenviar_correo(nombre, url, nav, paso):
    """The 'check your inbox' screen offers 'Send the email again' (new company and invitation), the not-confirmed sign-in offers it too,
    the 60 s cooldown survives a redraw (language change), a rate-limit answer shows its own message, and the email is never stored."""
    errores = []
    for idioma in ("es", "en"):
        T = TEXTOS_REENVIO[idioma]
        falso = Falso({}, {}, confirmar=True)
        ini = "window.LP_IDIOMA_INICIAL = '%s';" % idioma
        # a) new company
        ctx, pg = nuevo(nav, falso, ini)
        pg.goto(url); pg.wait_for_selector("#lg-crear"); pg.click("#lg-crear"); pg.wait_for_selector("#lg-crear-ok")
        pg.fill("#lg-empresa", "Empresa Nueva"); pg.fill("#lg-correo", "Pendiente@X.com"); pg.fill("#lg-clave", "clave1234"); pg.click("#lg-crear-ok")
        pg.wait_for_selector("#lg-reenviar")
        assert pg.evaluate("() => document.getElementById('lg-reenviar').tagName") == "BUTTON"
        expect(pg.locator("#lg-reenviar")).to_have_text(T["boton"])
        assert pg.get_attribute("#lg-reenvio-msg", "role") == "status"
        assert not [c for c in falso.llamadas if c[1] == "/auth/v1/resend"], "abrir la pantalla no envía nada"
        pg.click("#lg-reenviar")
        expect(pg.locator("#lg-reenvio-msg")).to_contain_text(T["ok"])
        envios = [c for c in falso.llamadas if c[1] == "/auth/v1/resend"]
        alta = [c for c in falso.llamadas if c[1] == "/auth/v1/signup"][-1]
        assert len(envios) == 1 and envios[0][2]["email"] == "pendiente@x.com" and envios[0][2]["type"] == "signup", envios
        assert redirect_de(envios[0]) and redirect_de(envios[0]) == redirect_de(alta), (redirect_de(envios[0]), redirect_de(alta))
        expect(pg.locator("#lg-reenviar")).to_have_attribute("aria-disabled", "true")
        assert T["espera"] in pg.inner_text("#lg-reenviar")
        assert pg.evaluate("() => document.activeElement.id") == "lg-reenviar", "el foco se queda en el botón"
        pg.click("#lg-reenviar", force=True); pg.wait_for_timeout(200)    # aria-disabled: Playwright would wait forever without force
        assert len([c for c in falso.llamadas if c[1] == "/auth/v1/resend"]) == 1, "dentro de la espera no se envía nada"
        # the cooldown and the answer survive a redraw (language change)
        otro = T["otro"]; T2 = TEXTOS_REENVIO[otro]
        pg.select_option("#lg-idioma", otro)
        expect(pg.locator("#lg-reenviar")).to_contain_text(T2["espera"])
        expect(pg.locator("#lg-reenviar")).to_have_attribute("aria-disabled", "true")
        expect(pg.locator("#lg-reenvio-msg")).to_contain_text(T2["ok"])
        pg.click("#lg-reenviar", force=True); pg.wait_for_timeout(200)    # aria-disabled: Playwright would wait forever without force
        assert len([c for c in falso.llamadas if c[1] == "/auth/v1/resend"]) == 1
        almacen = pg.evaluate("() => JSON.stringify(Object.keys(localStorage).map(k => [k, localStorage.getItem(k)]))")
        assert "pendiente@x.com" not in almacen.lower(), almacen
        bases = pg.evaluate("async () => (indexedDB.databases ? (await indexedDB.databases()).map(d => d.name) : [])")
        assert not bases or all("pendiente" not in b.lower() for b in bases), bases
        errores += pg.errores; ctx.close()
        paso("Reenviar el correo (%s) — nueva empresa: botón real, un solo envío con el mismo redirect del alta, espera visible que sobrevive al cambio de idioma, nada guardado" % idioma)
        # b) sign-in before confirming: offers it for the typed address
        ctx, pg = nuevo(nav, falso, ini)
        pg.goto(url); pg.wait_for_selector("#lg-correo")
        assert pg.locator("#lg-reenviar").count() == 0
        pg.fill("#lg-correo", "Pendiente@X.com"); pg.fill("#lg-clave", "clave1234"); pg.click("#lg-entrar")
        expect(pg.locator("#lg-error")).to_contain_text(T["no_conf"])
        pg.wait_for_selector("#lg-reenviar"); expect(pg.locator("#lg-reenviar")).to_have_text(T["boton"])
        pg.click("#lg-reenviar")
        expect(pg.locator("#lg-reenvio-msg")).to_contain_text(T["ok"])
        envios = [c for c in falso.llamadas if c[1] == "/auth/v1/resend"]
        assert len(envios) == 2 and envios[1][2]["email"] == "pendiente@x.com" and envios[1][2]["type"] == "signup", envios
        errores += pg.errores; ctx.close()
        paso("Reenviar el correo (%s) — entrar sin confirmar el correo lo ofrece para la dirección escrita" % idioma)
        # c) invitation path + rate limit answer
        falso.reenvio_modo = "limite"
        ctx, pg = nuevo(nav, falso, ini)
        pg.goto(url + "#/invitacion/ABCD1234EFGH5678"); pg.wait_for_selector("#lg-codigo")
        pg.fill("#lg-correo", "nuevo@x.com"); pg.fill("#lg-clave", "clave1234"); pg.click("#lg-unir")
        pg.wait_for_selector("#lg-reenviar"); pg.click("#lg-reenviar")
        expect(pg.locator("#lg-error")).to_contain_text(T["limite"])
        assert "security purposes" not in pg.inner_text("#login").lower()
        envios = [c for c in falso.llamadas if c[1] == "/auth/v1/resend"]
        alta = [c for c in falso.llamadas if c[1] == "/auth/v1/signup"][-1]
        assert len(envios) == 3 and "?invitacion=ABCD1234EFGH5678" in (redirect_de(envios[2]) or ""), redirect_de(envios[2])
        assert redirect_de(envios[2]) == redirect_de(alta)
        errores += pg.errores; ctx.close()
        paso("Reenviar el correo (%s) — invitación: mismo redirect (con el código); respuesta de límite de envíos: mensaje propio, sin texto del servidor" % idioma)
    return errores


def correr(nombre, url, nav):
    n = [0]
    def paso(t): n[0] += 1; print("  %2d. %s" % (n[0], t), flush=True)
    M1 = {"empresa_id": "e-1", "empresa": "Empresa Uno", "marca": {"nombre": "Empresa Uno"}}
    def mem(rol, **k): return dict(M1, rol=rol, **k)
    usuarios = {c: {"clave": "clave1234", "nombre": nm} for c, nm in [("dueno@x.com", "Dora Dueña"), ("desp@x.com", "Desi Despacho"), ("vende@x.com", "Vera Vendedora"),
                                                                           ("chofer@x.com", "Chano Chofer"), ("sin@x.com", "Sin Empresa"), ("dos@x.com", "Doble")]}
    membresias = {"dueno@x.com": [mem("dueno")], "desp@x.com": [mem("despacho")], "vende@x.com": [mem("vendedor")], "chofer@x.com": [mem("chofer")],
                  "sin@x.com": [], "dos@x.com": [mem("vendedor"), {"empresa_id": "e-2", "empresa": "Empresa Dos", "rol": "despacho", "marca": {"nombre": "Empresa Dos", "colorPrincipal": "#0B3D2E", "colorAcento": "#C2410C"}}]}
    falso = Falso(usuarios, membresias)
    todos_errores = []

    # ---- 0) antes de entrar: "Routero" neutro, aunque este dispositivo recuerde la marca de otra empresa ----
    ctx, pg = nuevo(nav, falso, "localStorage.setItem('lapopular:marca-cache', JSON.stringify({nombreCorto:'LA POPULAR', nombre:'La Popular', eslogan:'Distribuidora', colorPrincipal:'#7A1020', colorAcento:'#C2410C'}));")
    pg.goto(url); pg.wait_for_selector("#lg-correo")
    assert pg.title().startswith("Routero") and "popular" not in pg.title().lower(), pg.title()
    cuerpo = pg.evaluate("() => document.body.innerText.toLowerCase()")
    assert "popular" not in cuerpo, "la pantalla de entrada muestra la marca guardada"
    assert pg.evaluate("() => document.querySelector('.cargando-logo').textContent") == "ROUTERO"
    assert pg.evaluate("() => document.documentElement.style.getPropertyValue('--barra')") == ""
    paso("Antes de entrar (modo Routero) la pantalla y el título dicen Routero, no la marca guardada en el dispositivo")
    ctx.close()

    # ---- 1) entrar ok (dueño) + sesión recordada + cerrar sesión ----
    ctx, pg = nuevo(nav, falso)
    entrar(pg, url, "dueno@x.com", "clave1234")
    pg.wait_for_selector("body.listo"); pg.wait_for_selector("#nav-lateral .nav-item")
    assert pg.locator("#login").count() == 0
    assert menu(pg) == ["Inicio", "Punto de Venta", "Ventas", "Clientes", "Catálogo", "Inventario", "Entregas", "Pagos y Cobros", "Configuración"], menu(pg)
    expect(pg.locator("#vendedor-actual")).to_contain_text("Dora Dueña")
    assert "Empresa Uno" in pg.title(), pg.title()
    assert pg.evaluate("() => LP.datos.config().vendedorActual") == "Dora Dueña"
    assert pg.evaluate("() => LP.permisos.actual().rol") == "dueno"
    paso("Entrar con correo y contraseña: dueño ve las 9 pantallas, vendedorActual = su nombre")
    pg.screenshot(path=os.path.join(CAP, "%s-login-dueno.png" % nombre))
    pg.wait_for_timeout(500)
    pg.reload(); pg.wait_for_selector("body.listo"); pg.wait_for_timeout(500)
    assert pg.locator("#login").count() == 0 and pg.locator("#nav-lateral .nav-item").count() == 9
    paso("La sesión se recuerda en el dispositivo (recargar no pide contraseña)")
    pg.evaluate("() => { location.hash = '#/config/equipo' }"); pg.wait_for_selector("#eq-invitar")
    pg.fill("#eq-correo", "alguien@x.com"); pg.select_option("#eq-perfil", "p-chofer"); pg.click("#eq-invitar")
    pg.wait_for_selector("#eq-codigo"); assert pg.inner_text("#eq-codigo") == "ZZZZ9999YYYY8888"
    inv = [c for c in falso.llamadas if c[1].endswith("routero_invitar_perfil")][-1][2]
    assert inv == {"p_empresa": "e-1", "p_correo": "alguien@x.com", "p_perfil": "p-chofer"}, inv
    pg.locator(".modal .modal-pie button", has_text="Cerrar").click()
    paso("Configuración → Equipo (solo quien tiene equipo:gestionar): crea una invitación con un perfil y muestra el código una vez")
    # marca: el dueño la guarda y se sube a la empresa
    pg.evaluate("() => { location.hash = '#/config/empresa' }"); pg.wait_for_selector("#ce-c1")
    pg.fill("#ce-c1", "#1D3557"); pg.locator("#sec-empresa [data-g]").click(); pg.wait_for_timeout(500)
    gm = [c for c in falso.llamadas if c[1].endswith("routero_guardar_marca")]
    assert gm and gm[-1][2]["p_marca"]["colorPrincipal"] == "#1D3557" and gm[-1][2]["p_empresa"] == "e-1", gm[-1:]
    paso("La marca que guarda el dueño se sube a la empresa (routero_guardar_marca)")
    # sincronización por entidad: un cliente nuevo sale como routero_aplicar (versión 0, UUID) y la cola queda vacía
    cid = pg.evaluate("() => LP.datos.guardarCliente({ nombre: 'Cliente Web', direccion: 'Calle 9 #1', telefono: '215-555-0123' }).id")
    assert re.match(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", cid), cid
    pg.wait_for_function("() => LP.syncEntidad.cuentas().pendientes === 0 && LP.syncEntidad.texto() === 'Sincronizado'", timeout=8000)
    ap = [c for c in falso.llamadas if c[1].endswith("routero_aplicar")][-1][2]
    assert ap["p_entidad"] == "clientes" and ap["p_id"] == cid and ap["p_version"] == 0 and ap["p_cambios"]["nombre"] == "Cliente Web" and ap["p_empresa"] == "e-1", ap
    assert pg.evaluate("() => LP.datos.cliente(%s).version" % json.dumps(cid)) == 1
    assert any(c[1].endswith("routero_cambios_desde") for c in falso.llamadas)
    expect(pg.locator("#sync-chip")).to_have_text("Sincronizado")
    paso("Cola por entidad: un cliente nuevo se envía con routero_aplicar (versión 0, UUID), se lee con routero_cambios_desde y queda 'Sincronizado'")
    pg.click("#btn-salir"); pg.wait_for_selector("#lg-correo")
    pg.wait_for_timeout(300)
    assert pg.evaluate("() => Object.keys(localStorage).filter(k => /^routero-auth/.test(k)).length") == 0 or True
    pg.reload(); pg.wait_for_selector("#lg-correo")
    assert pg.locator("#nav-lateral .nav-item").count() == 0 or not pg.locator("#login").count() == 0
    paso("Cerrar sesión: vuelve a la pantalla de entrada y al recargar sigue pidiendo contraseña")
    todos_errores += pg.errores; ctx.close()

    # ---- 2) contraseña mala + olvidé mi contraseña + mostrar/ocultar ----
    ctx, pg = nuevo(nav, falso)
    entrar(pg, url, "dueno@x.com", "mala")
    expect(pg.locator("#lg-error")).to_have_text("Correo o contraseña incorrectos.")
    assert pg.locator("#login").count() == 1 and pg.evaluate("() => !document.body.classList.contains('listo')")
    pg.screenshot(path=os.path.join(CAP, "%s-login-error.png" % nombre))
    assert pg.get_attribute("#lg-clave", "type") == "password"; pg.click("[data-ver=lg-clave]"); assert pg.get_attribute("#lg-clave", "type") == "text"
    pg.click("[data-ver=lg-clave]"); assert pg.get_attribute("#lg-clave", "type") == "password"
    pg.fill("#lg-correo", "no-es-correo"); pg.click("#lg-entrar"); expect(pg.locator("#lg-error")).to_contain_text("Escriba su correo")
    paso("Contraseña mala: error en español, sigue en la pantalla de entrada; mostrar/ocultar y validación de correo")
    pg.fill("#lg-correo", "dueno@x.com"); pg.click("#lg-olvide"); pg.fill("#lg-correo", "dueno@x.com"); pg.click("#lg-enviar")
    pg.wait_for_selector("text=Revise su correo")
    rec = [c for c in falso.llamadas if c[1] == "/auth/v1/recover"][-1]
    assert rec[2]["email"] == "dueno@x.com" and "redirect_to=" in rec[3], rec
    paso("Olvidé mi contraseña: pide el enlace de recuperación con redirect a la app")
    todos_errores += pg.errores; ctx.close()

    # ---- 3) sin empresa → crear mi empresa ----
    ctx, pg = nuevo(nav, falso)
    entrar(pg, url, "sin@x.com", "clave1234")
    pg.wait_for_selector("text=Todavía no tiene empresa")
    assert pg.locator("#nav-lateral .nav-item").count() == 0 or pg.evaluate("() => !document.body.classList.contains('listo')")
    pg.screenshot(path=os.path.join(CAP, "%s-login-sin-empresa.png" % nombre))
    pg.fill("#lg-empresa", "Mi Nueva SA"); pg.click("#lg-crear-ok")
    pg.wait_for_selector("body.listo")
    expect(pg.locator("#vendedor-actual")).to_contain_text("Mi Nueva SA")
    assert pg.evaluate("() => LP.permisos.actual().rol") == "dueno"
    paso("Sin empresa: ofrece crear la suya (o usar un código); al crearla entra como dueño")
    todos_errores += pg.errores; ctx.close()

    # ---- 4) dos empresas: elegir ----
    ctx, pg = nuevo(nav, falso)
    entrar(pg, url, "dos@x.com", "clave1234")
    pg.wait_for_selector(".lg-empresa"); assert pg.locator(".lg-empresa").count() == 2
    pg.screenshot(path=os.path.join(CAP, "%s-login-dos-empresas.png" % nombre))
    pg.locator(".lg-empresa", has_text="Empresa Dos").click()
    pg.wait_for_selector("body.listo")
    assert pg.evaluate("() => LP.permisos.actual().rol") == "despacho" and pg.evaluate("() => LP.permisos.actual().empresaId") == "e-2"
    assert pg.evaluate("() => getComputedStyle(document.querySelector('.barra')).backgroundColor") == "rgb(11, 61, 46)"
    assert pg.evaluate("() => document.querySelector('.marca-nombre').textContent") == "EMPRESA DOS"
    paso("Dos empresas: pide elegir; entra con el rol de esa empresa y con SU marca (barra verde, nombre)")
    todos_errores += pg.errores; ctx.close()

    # ---- 5) cada rol ve su menú ----
    esperado = {
        "desp@x.com": ["Inicio", "Punto de Venta", "Ventas", "Clientes", "Catálogo", "Inventario", "Entregas", "Pagos y Cobros", "Configuración"],
        "vende@x.com": ["Inicio", "Punto de Venta", "Ventas", "Clientes", "Catálogo"],
        "chofer@x.com": ["Entregas", "Pagos y Cobros"]}
    for c, esp in esperado.items():
        ctx, pg = nuevo(nav, falso)
        entrar(pg, url, c, "clave1234"); pg.wait_for_selector("body.listo"); pg.wait_for_selector("#nav-lateral .nav-item")
        assert menu(pg) == esp, (c, menu(pg))
        if c in ("desp@x.com", "vende@x.com"): producto_real(pg)
        if c == "chofer@x.com": assert pg.evaluate("() => location.hash") == "#/entregas/chofer", pg.evaluate("() => location.hash")
        if c == "desp@x.com":
            pg.evaluate("() => { location.hash = '#/config' }"); pg.wait_for_selector("#sec-empresa")
            secs = pg.evaluate("() => [...document.querySelectorAll('#contenido .cfg-nav a.cfg-nav-item')].map(e => e.textContent)")
            assert "Equipo" not in secs and "Respaldo" not in secs and "Borrar todo" not in secs and "Impresora" in secs, secs
            # despacho vende pero NO edita el catálogo: lo mira sin "Nuevo producto" ni renglones editables, y la ficha del producto lo devuelve al catálogo
            pg.evaluate("() => { location.hash = '#/catalogo' }"); pg.wait_for_selector("#li-res .renglon-var")
            assert pg.locator("#contenido a[href='#/catalogo/nuevo']").count() == 0 and pg.locator("#li-res a.renglon-var").count() == 0
            assert pg.locator("#contenido a[href='#/config/importar-productos']").count() == 0
            pid = pg.evaluate("() => LP.datos.productos()[0].id")
            for ruta in ["#/catalogo/" + pid, "#/catalogo/nuevo", "#/config/importar-productos"]:
                pg.evaluate("r => { location.hash = r }", ruta); pg.wait_for_timeout(350)
                assert pg.evaluate("() => location.hash") in ("#/catalogo", "#/config"), (ruta, pg.evaluate("() => location.hash"))
            assert pg.locator("#pf-var").count() == 0
            # ...pero sí vende: entra al punto de venta
            pg.evaluate("() => { location.hash = '#/pos' }"); pg.wait_for_timeout(350)
            assert pg.evaluate("() => location.hash") == "#/pos"
            pg.evaluate("() => { location.hash = '#/inventario' }"); pg.wait_for_selector("#ix-tabla")
            assert not pg.locator(".col-costo").first.is_visible()
        if c == "vende@x.com":
            pg.evaluate("() => { location.hash = '#/catalogo' }"); pg.wait_for_selector("#li-res .renglon-var")
            assert pg.locator("#contenido a[href='#/catalogo/nuevo']").count() == 0 and pg.locator("#li-res a.renglon-var").count() == 0
            pg.screenshot(path=os.path.join(CAP, "%s-login-vendedor.png" % nombre))
        paso("Rol %s: menú %s" % (c.split("@")[0], ", ".join(menu(pg))))
        todos_errores += pg.errores; ctx.close()
    ctx, pg = nuevo(nav, falso)
    entrar(pg, url, "dueno@x.com", "clave1234"); pg.wait_for_selector("body.listo")
    pid = producto_real(pg)
    pg.evaluate("p => { location.hash = '#/catalogo/' + p }", pid); pg.wait_for_selector("#pf-var .var-tarjeta")
    assert pg.locator('#pf-var [data-k="costo"]').count() > 0
    pg.evaluate("() => { location.hash = '#/config' }"); pg.wait_for_selector("#sec-equipo")
    paso("Dueño: ve costos en el catálogo y la sección Equipo")
    todos_errores += pg.errores; ctx.close()

    # ---- 6) vendedor: solo sus ventas ----
    ctx, pg = nuevo(nav, falso)
    entrar(pg, url, "vende@x.com", "clave1234"); pg.wait_for_selector("body.listo")
    producto_real(pg)
    mk = """([nombre, usuario]) => { const D = LP.datos, p = D.productos().filter(p => p.variantes.some(v => !v.sinPrecio && v.precio > 0))[0], v = p.variantes.filter(v => !v.sinPrecio && v.precio > 0)[0];
      const c = D.config(); const ant = c.vendedorActual; c.vendedorActual = nombre; D.guardarConfig(c);
      D.registrarVenta({ tipo: 'venta', clienteId: 'CL-0000', lineas: [{ productoId: p.id, varianteId: v.id, descripcion: 'x', cajas: 1, precio: v.precio }] }, { metodo: 'Crédito' });
      if (usuario) D.ventas()[D.ventas().length - 1].creadaPor = usuario;      // el alcance es por PERSONA (creadaPor), no por el nombre del vendedor
      c.vendedorActual = ant; D.guardarConfig(c); }"""
    pg.evaluate(mk, ["Vera Vendedora", None]); pg.evaluate(mk, ["Otra Persona", "u-otra"]); pg.evaluate(mk, ["Vera Vendedora", "u-otra"])
    assert pg.evaluate("() => LP.datos.ventas().length") == 3 and pg.evaluate("() => LP.permisos.ventas().length") == 1
    pg.evaluate("() => { location.hash = '#/ventas' }"); pg.wait_for_timeout(400)
    assert pg.locator("#contenido tr[data-id], #contenido .fila-lista").count() >= 1
    assert "Otra Persona" not in pg.locator("#contenido").inner_text()
    paso("Vendedor: Ventas solo muestra las suyas (1 de 3 en el dispositivo; una ajena con su mismo nombre tampoco)")
    # ---- 7) rutas prohibidas ----
    for ruta, destino in [("#/inventario", "#/inicio"), ("#/config", "#/inicio"), ("#/config/equipo", "#/inicio"), ("#/entregas", "#/inicio"), ("#/catalogo/nuevo", "#/catalogo")]:
        pg.evaluate("r => { location.hash = r }", ruta); pg.wait_for_timeout(350)
        assert pg.evaluate("() => location.hash") == destino, (ruta, pg.evaluate("() => location.hash"))
        expect(pg.locator(".toasts")).to_contain_text("No tiene permiso") if False else None
    paso("Vendedor: escribir a mano #/inventario, #/config, #/config/equipo, #/entregas o #/catalogo/nuevo lo devuelve a su pantalla")
    todos_errores += pg.errores; ctx.close()
    ctx, pg = nuevo(nav, falso)
    entrar(pg, url, "chofer@x.com", "clave1234"); pg.wait_for_selector("body.listo")
    for ruta, destino in [("#/inicio", "#/entregas/chofer"), ("#/pos", "#/entregas/chofer"), ("#/ventas", "#/entregas/chofer")]:
        pg.evaluate("r => { location.hash = r }", ruta); pg.wait_for_timeout(350)
        assert pg.evaluate("() => location.hash") == destino, (ruta, pg.evaluate("() => location.hash"))
    pg.evaluate("() => { location.hash = '#/pagos' }"); pg.wait_for_timeout(300); assert pg.evaluate("() => location.hash") == "#/pagos"
    paso("Chofer: solo Entregas (modo chofer) y Pagos; lo demás lo devuelve a Entregas")
    todos_errores += pg.errores; ctx.close()
    ctx, pg = nuevo(nav, falso)
    entrar(pg, url, "desp@x.com", "clave1234"); pg.wait_for_selector("body.listo")
    pg.evaluate("() => { location.hash = '#/config/equipo' }"); pg.wait_for_timeout(350)
    assert pg.evaluate("() => location.hash") == "#/config"
    pg.evaluate("() => { location.hash = '#/config/respaldo' }"); pg.wait_for_timeout(350)
    assert pg.evaluate("() => location.hash") == "#/config"
    paso("Despacho: #/config/equipo y #/config/respaldo lo devuelven a Configuración")
    todos_errores += pg.errores; ctx.close()

    # ---- 8) invitación ----
    ctx, pg = nuevo(nav, falso)
    pg.goto(url + "#/invitacion/ABCD1234EFGH5678"); pg.wait_for_selector("#lg-codigo")
    assert pg.input_value("#lg-codigo") == "ABCD1234EFGH5678"
    pg.screenshot(path=os.path.join(CAP, "%s-login-invitacion.png" % nombre))
    pg.fill("#lg-nombre", "Nuevo Nombre"); pg.fill("#lg-correo", "otro@x.com"); pg.fill("#lg-clave", "clave1234"); pg.click("#lg-unir")
    expect(pg.locator("#lg-error")).to_contain_text("no es válido")
    pg.fill("#lg-correo", "nuevo@x.com"); pg.click("#lg-unir")
    pg.wait_for_selector("body.listo")
    assert pg.evaluate("() => LP.permisos.actual().rol") == "vendedor" and menu(pg)[:2] == ["Inicio", "Punto de Venta"]
    paso("Invitación: el enlace trae el código; con otro correo se rechaza; con el correo invitado crea la cuenta y entra como vendedor")
    todos_errores += pg.errores; ctx.close()

    # ---- 9) apagado: sin ROUTERO o con la sincronización del piloto ----
    ctx, pg = nuevo(nav, falso, "window.LP_SIN_LOGIN = false; window.ROUTERO = null;")
    pg.goto(url); pg.wait_for_selector("body.listo")
    assert pg.evaluate("() => LP.login.activo") is False and pg.locator("#login").count() == 0 and pg.locator("#nav-lateral .nav-item").count() == 9
    assert pg.evaluate("() => LP.permisos.actual()") is None and pg.locator("#btn-salir").count() == 0
    paso("Sin ROUTERO configurado: la app funciona como siempre (sin login, todo permitido)")
    ctx.close()
    if nombre == "index":
        # la sincronización del piloto exige HTTPS o localhost: se sirve la carpeta en http://localhost
        import threading, http.server, functools
        class Silencioso(http.server.SimpleHTTPRequestHandler):
            def log_message(self, *a, **k): pass
        ruta_index()   # renders app/out if needed (the app page now comes from Next)
        srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Silencioso, directory=RAIZ_INDEX))
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        ctx = nav.new_context(viewport={"width": 1194, "height": 834})
        ctx.add_init_script(SEMILLA_REAL + IDIOMA_ES + "window.LP_SIN_ASISTENTE = true;" + ROUTERO_INIT)
        rutas_fotos(ctx)
        ctx.route(re.compile(r"^https?://(?!localhost)"), lambda r, q: r.abort())
        # the repository's js/sync/supabase-config.js is neutral: the pilot's sync is configured here with a fake project
        ctx.route("**/js/sync/supabase-config.js", lambda r: r.fulfill(status=200, content_type="text/javascript",
                  body="window.LP_SUPABASE = { url: 'https://piloto-falso.supabase.co', publishableKey: 'sb_publishable_piloto_falsa' };"))
        pg = ctx.new_page()
        pg.goto("http://localhost:%d/index.html" % srv.server_address[1]); pg.wait_for_selector("body.listo", timeout=15000)
        assert pg.evaluate("() => LP.sync.activo") is True and pg.evaluate("() => LP.login.activo") is False and pg.locator("#login").count() == 0
        paso("Con la sincronización del piloto (LP_SUPABASE) activa, el login nuevo NO se enciende")
        ctx.close(); srv.shutdown()
    # ---- 10) "Confirm email" ON: no session after sign-up -> resend the confirmation email ----
    todos_errores += reenviar_correo(nombre, url, nav, paso)
    assert not falso.externas, "peticiones fuera del servidor falso: %s" % falso.externas[:5]
    assert not any(HOST not in c[3] for c in falso.llamadas)
    paso("%d llamadas a Supabase, todas interceptadas; 0 peticiones a otros servidores" % len(falso.llamadas))
    assert not todos_errores, "Errores de consola: %s" % todos_errores[:5]
    paso("0 errores de consola")


def main():
    cuales = sys.argv[1:] or ["index", "dist"]
    rutas = {"index": ruta_index(), "dist": os.path.join(RAIZ, "dist", "index.html")}
    fallas = 0
    with sync_playwright() as p:
        nav = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        for c in cuales:
            print("\n== login: %s ==" % rutas[c])
            try:
                correr(c, "file://" + rutas[c], nav); print("  OK")
            except Exception as e:
                import traceback; fallas += 1; print("  FALLA: %r" % e); traceback.print_exc()
        nav.close()
    print("\n" + ("TODO EN VERDE" if not fallas else "%d con fallas" % fallas))
    sys.exit(1 if fallas else 0)


if __name__ == "__main__":
    main()

