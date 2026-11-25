#!/usr/bin/env python3
"""Subscription UI with Supabase simulated; no accounts, charges or remote SQL."""
import os, json
from playwright.sync_api import sync_playwright, expect
import e2e_login as L

class Suscripciones(L.Falso):
    def __init__(self, operador=True):
        super().__init__({"dueno@x.com":{"clave":"clave1234","nombre":"Owner"}},
          {"dueno@x.com":[{"empresa_id":"e-1","empresa":"Example company","rol":"dueno","marca":{}}]})
        self.operador=operador
        self.cambios=[]
        self.estado="activa"
        self.version=1
    def manejar(self, route, req):
        nombre=req.url.split("/rpc/")[-1].split("?")[0]
        names={"routero_acceso_plan","routero_mi_plan","routero_soy_operador","routero_operador_empresas","routero_operador_planes","routero_operador_cambiar","routero_operador_pago","routero_operador_historial","routero_operador_dispositivos","routero_operador_pagos","routero_operador_guardar_plan"}
        if nombre not in names:return super().manejar(route,req)
        if req.method=="OPTIONS":return route.fulfill(status=204,headers=L.CORS)
        args=json.loads(req.post_data or "{}")
        d={"empresa_id":"e-1","empresa":"Example <company>","plan_id":"prueba","plan":"Trial","estado":self.estado,"solo_lectura":self.estado=="suspendida","version":self.version,"modulos":["inventario","entregas","cobros","impuestos","pedidoMinimo","preciosCliente","cotizaciones","impresion","fotos","zonas","camiones","reportes","importar","sheets"],"usuarios":5,"usuarios_usados":1,"dispositivos":3,"dispositivos_usados":1,"notas":"","fin_prueba":None,"proximo_cobro":None,"contacto":"support@example.com"}
        status=200
        if nombre.startswith("routero_operador_") and not self.operador:
            data={"message":"Operator access required","code":"42501"};status=403
        elif nombre=="routero_soy_operador":data=self.operador
        elif nombre=="routero_operador_empresas":data=[d]
        elif nombre=="routero_operador_planes":data=[{"id":"prueba","nombre":"Trial","activo":True,"version":1,"modulos":d["modulos"],"gracia_dias":0,"moneda":"USD"}]
        elif nombre=="routero_operador_cambiar":
            self.cambios.append(args);self.estado=args["p_cambios"]["estado"];self.version+=1;data={"version":self.version}
        elif nombre=="routero_operador_pago":self.cambios.append(args);data={"id":args["p_id"]}
        elif nombre in {"routero_operador_historial","routero_operador_dispositivos"}:data=[]
        elif nombre=="routero_operador_pagos":
            if any(args.get(k) is not None for k in ("p_habilitado","p_oferta_activa","p_oferta_precio")):self.cambios.append(args)
            if args.get("p_habilitado") is not None:self.pagos=args["p_habilitado"]
            if args.get("p_oferta_precio") is not None:
                self.oferta_precio=args["p_oferta_precio"] or None
                if not self.oferta_precio:self.oferta_activa=False
            if args.get("p_oferta_activa") is not None:self.oferta_activa=args["p_oferta_activa"]
            data={"habilitado":getattr(self,"pagos",False),"actualizado_en":"2026-11-25T00:00:00Z","oferta_activa":getattr(self,"oferta_activa",False),"oferta_precio":getattr(self,"oferta_precio",None)}
        elif nombre=="routero_operador_guardar_plan":self.cambios.append(args);data=args["p_plan"]
        else:data=d
        return route.fulfill(status=status,headers=dict(L.CORS,**{"content-type":"application/json"}),body=json.dumps(data))

EN="window.LP_IDIOMA_INICIAL=\"en\";"  # esta prueba corre en inglés (idioma por defecto)

def correr(nombre,url,nav):
    falso=Suscripciones();ctx,pg=L.nuevo(nav,falso,EN)
    L.entrar(pg,url,"dueno@x.com","clave1234");pg.wait_for_selector("body.listo")
    pg.evaluate("location.hash='#/plan'");expect(pg.locator("#contenido")).to_contain_text("support@example.com")
    expect(pg.locator('a[href="#/operador"]')).to_be_visible()
    pg.click('a[href="#/operador"]');expect(pg.locator("#op-results")).to_contain_text("Example <company>")
    # Online payments switch (off by default) and Stripe price ids on a plan
    expect(pg.locator("#op-pay-status")).to_contain_text("Off")
    pg.click("#op-pay-toggle");pg.get_by_role("button",name="Confirm change",exact=True).click()
    expect(pg.locator("#op-pay-status")).to_contain_text("On")
    assert falso.cambios[-1]=={"p_habilitado":True},falso.cambios[-1]
    # New-customer offer: off by default; "on" needs a valid one-time Stripe price id first
    expect(pg.locator("#op-offer-status")).to_contain_text("Off")
    pg.click("#op-offer-toggle");pg.get_by_role("button",name="Confirm change",exact=True).click()
    expect(pg.locator("#sub-error")).to_contain_text("Save the Stripe price id");pg.keyboard.press("Escape")
    assert not [c for c in falso.cambios if "p_oferta_activa" in c],falso.cambios
    pg.click("#op-offer-price-btn");pg.fill("#op-offer-price","https://evil.example");pg.get_by_role("button",name="Confirm change",exact=True).click()
    expect(pg.locator("#sub-error")).to_contain_text("price_");pg.keyboard.press("Escape")
    pg.click("#op-offer-price-btn");pg.fill("#op-offer-price","price_1Intro69");pg.get_by_role("button",name="Confirm change",exact=True).click()
    expect(pg.locator("#op-offer-status")).to_contain_text("price_1Intro69")
    assert falso.cambios[-1]=={"p_oferta_precio":"price_1Intro69"},falso.cambios[-1]
    pg.click("#op-offer-toggle");pg.get_by_role("button",name="Confirm change",exact=True).click()
    expect(pg.locator("#op-offer-status")).to_contain_text("On")
    assert falso.cambios[-1]=={"p_oferta_activa":True},falso.cambios[-1]
    pg.click('[data-plan="0"]');pg.fill("#pl-stripe_mensual","https://evil.example");pg.get_by_role("button",name="Confirm change",exact=True).click()
    expect(pg.locator(".modal")).to_contain_text("price_")
    pg.fill("#pl-stripe_mensual","price_1AbC");pg.fill("#pl-yearly","99000");pg.fill("#pl-extra","1500");pg.get_by_role("button",name="Confirm change",exact=True).click()
    expect(pg.locator(".modal")).to_have_count(0)
    pl=falso.cambios[-1]["p_plan"]
    assert pl["stripe_mensual"]=="price_1AbC" and pl["stripe_anual"] is None and pl["anual_centavos"]==99000 and pl["persona_extra_centavos"]==1500,pl
    falso.cambios.clear()
    pg.click('[data-edit="0"]');pg.select_option("#sub-status","suspendida");pg.fill("#sub-reason","Test suspension")
    pg.get_by_role("button",name="Confirm change",exact=True).click()
    expect(pg.locator("#op-results")).to_contain_text("Suspended")
    assert len(falso.cambios)==1 and falso.cambios[0]["p_version"]==1
    assert falso.cambios[0]["p_op"]
    pg.wait_for_function("() => LP.suscripciones.soloLectura()")
    assert pg.evaluate("() => {try{LP.datos.registrarVenta({});return false}catch(e){return /read-only/.test(e.message)}}")
    assert pg.evaluate("() => !!LP.datos.exportarTodo()")
    pg.evaluate("location.hash='#/cuenta'");expect(pg.locator("#cu-borrar")).to_be_visible()
    pg.set_viewport_size({"width":390,"height":844});pg.evaluate("location.hash='#/operador'")
    expect(pg.locator("#op-results")).to_contain_text("Example <company>")
    assert pg.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
    assert not pg.errores,pg.errores
    assert not falso.externas,falso.externas
    ctx.close()
    falso=Suscripciones(False);ctx,pg=L.nuevo(nav,falso,EN)
    L.entrar(pg,url,"dueno@x.com","clave1234");pg.wait_for_selector("body.listo")
    pg.evaluate("location.hash='#/operador'");expect(pg.locator("#op-status")).to_contain_text("Operator access required")
    assert not falso.cambios
    ctx.close();print("✓ "+nombre+": operator, owner plan, suspension, export, deletion, phone, and denied owner escalation",flush=True)

if __name__=="__main__":
    with sync_playwright() as p:
        nav=p.chromium.launch(executable_path=os.environ.get("ROUTERO_CHROME","/usr/bin/google-chrome"),args=["--no-sandbox"])
        try:
            for cual in ["index","dist"]:correr(cual,"file://"+os.path.join(L.RAIZ,"index.html" if cual=="index" else "dist/index.html"),nav)
        finally:nav.close()
