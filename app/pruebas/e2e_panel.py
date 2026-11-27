#!/usr/bin/env python3
"""Panel: RPC simulada, permisos, periodos, módulos, foco y errores. Nunca Supabase real."""
import os,sys,json
from playwright.sync_api import sync_playwright,expect
from ayuda_pagina import ruta_index
import e2e_login as L

class Panel(L.Falso):
    def __init__(self):
        super().__init__({c:{"clave":"clave1234","nombre":"Persona"} for c in ["dueno@x.com","vende@x.com"]},
          {c:[{"empresa_id":"e-1","empresa":"Empresa de prueba","rol":r,"marca":{}}] for c,r in [("dueno@x.com","dueno"),("vende@x.com","vendedor")]})
        self.paneles=[];self.falla=False
    def manejar(self,route,req):
        if "/rpc/routero_panel" not in req.url:return super().manejar(route,req)
        if req.method=="OPTIONS":return route.fulfill(status=204,headers=L.CORS)
        args=json.loads(req.post_data or "{}");self.paneles.append(args)
        data={"periodo":args["p_periodo"],"desde":"2026-11-01","hasta":"2026-11-21","zona":"America/New_York",
          "modulos":{"cobros":True,"entregas":True},
          "resumen":{"ventas":2,"total_centavos":12345,"unidades":8,"cobrado_centavos":2345,"saldo_centavos":10000,"cobros_periodo_centavos":5000,"entregadas":1,"pendientes":1,"incidencias":0},
          "vendedores":[{"nombre":"Persona <segura>","ventas":2,"total_centavos":12345,"unidades":8,"cobrado_centavos":2345,"saldo_centavos":10000,"bajo_lista":1,"precio_especial":1,"cambio_manual":0}],
          "choferes":[{"nombre":"Reparto","ventas":1,"total_centavos":5000,"unidades":2,"cobrado_centavos":0,"saldo_centavos":5000,"entregadas":0,"pendientes":1,"incidencias":0}]}
        return route.fulfill(status=503 if self.falla else 200,headers=dict(L.CORS,**{"content-type":"application/json"}),body=json.dumps({"message":"sin red"} if self.falla else data))

def correr(nombre,url,nav):
    falso=Panel();ctx,pg=L.nuevo(nav,falso)
    L.entrar(pg,url,"dueno@x.com","clave1234");pg.wait_for_selector("body.listo")
    pg.click('a[href="#/panel"]');expect(pg.locator("#panel-cifras")).to_contain_text("$123.45")
    expect(pg.locator("#panel-cifras")).to_contain_text("Persona <segura>")
    for periodo in ["semana","mes"]:
        pg.select_option("#panel-periodo",periodo);expect(pg.locator("#panel-estado")).to_contain_text("Actualizado")
        assert falso.paneles[-1]["p_periodo"]==periodo
    # También se puede usar en un teléfono; las tablas tienen desplazamiento propio.
    pg.set_viewport_size({"width":390,"height":844})
    assert pg.evaluate("() => document.documentElement.scrollWidth <= innerWidth+1")
    antes=len(falso.paneles);pg.evaluate("() => window.dispatchEvent(new Event('focus'))")
    pg.wait_for_function("() => document.querySelector('#panel-estado').textContent.startsWith('Actualizado')")
    pg.wait_for_timeout(400);assert len(falso.paneles)>antes
    falso.falla=True;pg.click("#panel-refrescar");expect(pg.locator("#panel-estado")).to_contain_text("No se pudo")
    expect(pg.locator("#panel-cifras")).to_be_empty()
    falso.falla=False;pg.click("#panel-refrescar");expect(pg.locator("#panel-cifras")).to_contain_text("$123.45")
    pg.evaluate("""() => { var cfg=LP.datos.config();cfg.personalizacion=LP.pers.fusionar(cfg.personalizacion||{},{modulos:{cobros:false,entregas:false}});
        LP.pers.refrescar();LP.ui.refrescar(); }""")
    expect(pg.locator("#panel-estado")).to_contain_text("Actualizado")
    expect(pg.locator("#panel-cifras")).not_to_contain_text("Saldo actual")
    expect(pg.locator("#panel-cifras")).not_to_contain_text("Por chofer")
    pg.screenshot(path=os.path.join(L.CAP,nombre+"-panel.png"))
    assert not pg.errores,pg.errores
    assert not falso.externas,falso.externas
    ctx.close()
    falso=Panel();ctx,pg=L.nuevo(nav,falso)
    L.entrar(pg,url,"vende@x.com","clave1234");pg.wait_for_selector("body.listo")
    assert pg.locator('a[href="#/panel"]').count()==0
    pg.evaluate("() => location.hash='#/panel'");pg.wait_for_timeout(300)
    assert pg.evaluate("() => location.hash")!="#/panel"
    assert not falso.paneles
    assert not falso.externas
    ctx.close();print("✓ "+nombre+": panel, periodos, permisos, módulos, error y foco",flush=True)

def main():
    with sync_playwright() as p:
        nav=p.chromium.launch(executable_path=os.environ.get("ROUTERO_CHROME","/usr/bin/google-chrome"),args=["--no-sandbox"])
        try:
            for cual in sys.argv[1:] or ["index","dist"]:
                correr(cual,"file://"+(ruta_index() if cual=="index" else os.path.join(L.RAIZ,"dist/index.html")),nav)
        finally:nav.close()
if __name__=="__main__":main()
