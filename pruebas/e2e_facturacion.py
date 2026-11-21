#!/usr/bin/env python3
"""All pricing, Auth and Supabase traffic is simulated. No real payment/card data."""
import os,json,base64
from playwright.sync_api import sync_playwright,expect
import e2e_login as L
from e2e_suscripciones import Suscripciones

class Facturacion(Suscripciones):
    def __init__(self,role="dueno"):
        super().__init__(False)
        self.membresias["dueno@x.com"][0]["rol"]=role
        self.catalog_calls=[]
        self.fail=False
        self.empty=False
        self.month=6900
    def manejar(self,route,req):
        name=req.url.split("/rpc/")[-1].split("?")[0]
        if name!="routero_catalogo_planes":return super().manejar(route,req)
        if req.method=="OPTIONS":return route.fulfill(status=204,headers=L.CORS)
        self.catalog_calls.append(json.loads(req.post_data or "{}"))
        plans=[{"id":i,"nombre":n,"moneda":"USD","mensual_centavos":price,"alta_centavos":0,"asistencia_centavos":9900,"usuarios":users,"modulos":["inventario","cobros","impresion"]+(["entregas"] if i!="esencial" else []),"version":1} for i,n,price,users in [
          ("esencial","Essential",3900,3),("distribucion","Distribution",self.month,7),("business","Business",11900,15)]]
        data={"planes":[] if self.empty else plans,"actual":{"plan_id":"prueba","dias_prueba":14},"pagos_habilitados":False}
        return route.fulfill(status=503 if self.fail else 200,headers=dict(L.CORS,**{"content-type":"application/json"}),body=json.dumps({"message":"offline"} if self.fail else data))

def run(kind,url,browser,lang):
    fake=Facturacion();ctx,pg=L.nuevo(browser,fake,'window.LP_IDIOMA_INICIAL="'+lang+'";')
    L.entrar(pg,url,"dueno@x.com","clave1234");pg.wait_for_selector("body.listo")
    pg.evaluate("location.hash='#/plan'");pg.locator('a[href="#/plan/billing"]').click()
    expect(pg.locator("#fact-summary")).to_be_visible()
    assert fake.catalog_calls[-1]=={"p_empresa":"e-1"}
    assert pg.locator('[name="fact-plan"]:checked').input_value()=="distribucion"
    assert pg.locator("#fact-card").is_disabled() and pg.locator("#fact-email").is_disabled()
    assert pg.locator(".fact-terms input:enabled").count()==0 and pg.locator(".fact-terms input:checked").count()==0
    expect(pg.locator("#fact-summary")).to_contain_text("69")
    pg.check("#fact-assisted");expect(pg.locator("#fact-summary")).to_contain_text("168")
    before=pg.evaluate("JSON.stringify(LP.datos.cola().ops)")
    pg.click("#fact-review");expect(pg.locator(".modal")).to_contain_text("168");pg.keyboard.press("Escape")
    assert not fake.cambios and pg.evaluate("JSON.stringify(LP.datos.cola().ops)")==before
    pg.locator('[data-fact-card="business"]').click();expect(pg.locator("#fact-summary")).to_contain_text("218")
    pg.uncheck("#fact-assisted");expect(pg.locator("#fact-summary")).to_contain_text("119")
    fake.month=7100;pg.locator('[data-fact-card="distribucion"]').click()
    pg.evaluate("window.dispatchEvent(new Event('focus'))");expect(pg.locator("#fact-summary")).to_contain_text("71")
    pg.locator('[name="fact-plan"]:checked').focus();pg.keyboard.press("ArrowRight")
    assert pg.evaluate("document.activeElement.name")=="fact-plan"
    pg.set_viewport_size({"width":390,"height":844})
    assert pg.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
    pg.screenshot(path=os.path.join(L.CAP,"billing-"+kind+"-"+lang+"-phone.png"),full_page=True)
    pg.set_viewport_size({"width":1194,"height":834})
    pg.screenshot(path=os.path.join(L.CAP,"billing-"+kind+"-"+lang+".png"),full_page=True)
    if kind=="index" and lang=="en":
        print("BILLING_SCREENSHOT="+base64.b64encode(pg.screenshot(type="jpeg",quality=50,full_page=True)).decode(),flush=True)
    fake.fail=True;pg.evaluate("window.dispatchEvent(new Event('focus'))")
    expect(pg.locator("#fact-retry")).to_be_visible();assert pg.locator("#fact-summary").count()==0
    fake.fail=False;fake.empty=True;pg.click("#fact-retry")
    expect(pg.locator("#contenido")).to_contain_text("available" if lang=="en" else "disponibles")
    assert pg.locator("#fact-review").count()==0
    fake.empty=False;pg.evaluate("window.dispatchEvent(new Event('focus'))");expect(pg.locator("#fact-summary")).to_be_visible()
    pg.evaluate("LP.nativo={activo:true};location.hash='#/plan'");expect(pg.locator("#plan-refresh")).to_be_visible()
    assert pg.locator('a[href="#/plan/billing"]').count()==0
    count=len(fake.catalog_calls);pg.evaluate("location.hash='#/plan/billing'");pg.wait_for_timeout(200)
    assert len(fake.catalog_calls)==count and pg.locator(".facturacion").count()==0
    assert not fake.cambios and not fake.externas,fake.externas
    assert not pg.errores,pg.errores
    ctx.close()
    fake=Facturacion("vendedor");ctx,pg=L.nuevo(browser,fake,'window.LP_IDIOMA_INICIAL="en";')
    L.entrar(pg,url,"dueno@x.com","clave1234");pg.wait_for_selector("body.listo")
    pg.evaluate("location.hash='#/plan/billing'");pg.wait_for_timeout(200)
    assert not fake.catalog_calls
    ctx.close()
    print("✓ "+kind+" "+lang+": billing totals, translated preview, keyboard/phone, zero payments/consents/queue writes, native and permissions",flush=True)

if __name__=="__main__":
    os.makedirs(L.CAP,exist_ok=True)
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get("ROUTERO_CHROME","/usr/bin/google-chrome"),args=["--no-sandbox"])
        try:
            for kind in ["index","dist"]:
                for lang in ["en","es"]:run(kind,"file://"+os.path.join(L.RAIZ,"index.html" if kind=="index" else "dist/index.html"),browser,lang)
        finally:browser.close()
