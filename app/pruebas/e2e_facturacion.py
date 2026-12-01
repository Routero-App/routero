#!/usr/bin/env python3
"""All pricing, Auth and Supabase traffic is simulated. No real payment/card data."""
import os,json,base64
from playwright.sync_api import sync_playwright,expect
from ayuda_pagina import ruta_index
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
        self.pagos=False;self.facturacion=False;self.fn_calls=[];self.fn_status=200;self.fn_url=None
        self.oferta=None;self.oferta_calls=[]
    def manejar(self,route,req):
        if "/functions/v1/" in req.url:
            if req.method=="OPTIONS":return route.fulfill(status=204,headers=L.CORS)
            fn=req.url.split("/functions/v1/")[-1].split("?")[0]
            self.fn_calls.append((fn,json.loads(req.post_data or "{}"),req.headers.get("authorization","")))
            h=dict(L.CORS,**{"content-type":"application/json"})
            if self.fn_status!=200:return route.fulfill(status=self.fn_status,headers=h,body=json.dumps({"error":"Online payments are not enabled yet"}))
            url=self.fn_url or ("https://checkout.stripe.com/c/pay/cs_test_1" if fn=="crear-checkout" else "https://billing.stripe.com/p/session/test_1")
            return route.fulfill(status=200,headers=h,body=json.dumps({"url":url}))
        name=req.url.split("/rpc/")[-1].split("?")[0]
        if name=="routero_oferta_disponible":
            if req.method=="OPTIONS":return route.fulfill(status=204,headers=L.CORS)
            self.oferta_calls.append(json.loads(req.post_data or "{}"))
            return route.fulfill(status=200,headers=dict(L.CORS,**{"content-type":"application/json"}),body=json.dumps(self.oferta or {"disponible":False}))
        if name!="routero_catalogo_planes":return super().manejar(route,req)
        if req.method=="OPTIONS":return route.fulfill(status=204,headers=L.CORS)
        self.catalog_calls.append(json.loads(req.post_data or "{}"))
        plans=[{"id":i,"nombre":n,"moneda":"USD","mensual_centavos":price,"alta_centavos":0,"asistencia_centavos":9900,"usuarios":users,"modulos":["inventario","cobros","impresion"]+(["entregas"] if i!="esencial" else []),"version":1} for i,n,price,users in [
          ("esencial","Essential",3900,3),("distribucion","Distribution",self.month,7),("business","Business",11900,15)]]
        for x in plans:
            x.update({"anual_centavos":x["mensual_centavos"]*10,"persona_extra_centavos":1500,"propio":False,
              "en_linea":self.pagos and x["id"]!="esencial","en_linea_anual":self.pagos and x["id"]!="esencial"})
        data={"planes":[] if self.empty else plans,"actual":{"plan_id":"prueba","dias_prueba":7},"pagos_habilitados":self.pagos,"facturacion":self.facturacion}
        return route.fulfill(status=503 if self.fail else 200,headers=dict(L.CORS,**{"content-type":"application/json"}),body=json.dumps({"message":"offline"} if self.fail else data))

def run(kind,url,browser,lang):
    fake=Facturacion();ctx,pg=L.nuevo(browser,fake,'window.LP_IDIOMA_INICIAL="'+lang+'";')
    L.entrar(pg,url,"dueno@x.com","clave1234");pg.wait_for_selector("body.listo")
    pg.evaluate("location.hash='#/plan'");expect(pg.locator('a[href="#/plan/billing"]')).to_be_visible()
    assert pg.locator("#plan-portal").count()==0,"no Stripe customer: no Manage billing on My plan"
    pg.locator('a[href="#/plan/billing"]').click()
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

def run_live(kind,url,browser,lang):
    """Payments on (simulated): real checkout controls, consent gating, Stripe-only redirects, errors, billing portal and the return notice."""
    fake=Facturacion();fake.pagos=True;fake.month=9900
    ctx,pg=L.nuevo(browser,fake,'window.LP_IDIOMA_INICIAL="'+lang+'";')
    pg.route("https://checkout.stripe.com/**",lambda r,q:r.fulfill(status=200,content_type="text/html",body="<title>Stripe Checkout (test)</title>"))
    pg.route("https://billing.stripe.com/**",lambda r,q:r.fulfill(status=200,content_type="text/html",body="<title>Stripe billing (test)</title>"))
    L.entrar(pg,url,"dueno@x.com","clave1234");pg.wait_for_selector("body.listo")
    # Return from Stripe: notice, clean URL
    pg.evaluate("location.hash='#/plan?pago=listo'");expect(pg.locator(".toast").first).to_be_visible()
    expect(pg.locator(".toast").first).to_contain_text("payment" if lang=="en" else "pago")
    pg.evaluate("location.hash='#/plan/billing'");expect(pg.locator("#fact-pay")).to_be_visible()
    assert pg.locator("#fact-card").count()==0,"no card fields in Routero"
    assert pg.locator(".fact-aviso").count()==0,"no preview banner and no manage button without billing"
    assert pg.locator("#fact-pay").is_disabled(),"pay needs the three consents"
    assert pg.locator("[data-fact-consent]:enabled").count()==3
    expect(pg.locator("#fact-summary")).to_contain_text("99")
    pg.check('[data-fact-consent="terminos"]');pg.check('[data-fact-consent="privacidad"]')
    assert pg.locator("#fact-pay").is_disabled()
    pg.check('[data-fact-consent="recurrente"]');expect(pg.locator("#fact-pay")).to_be_enabled()
    pg.check('[name="fact-ciclo"][value="anual"]');expect(pg.locator("#fact-summary")).to_contain_text("990")
    expect(pg.locator('[data-fact-card="distribucion"]')).to_contain_text("990")
    # A plan without a Stripe price: no pay button, contact instead
    pg.locator('[data-fact-card="esencial"]').click();expect(pg.locator("#fact-summary")).to_contain_text("routero.support@gmail.com")
    assert pg.locator("#fact-pay").count()==0
    pg.locator('[data-fact-card="distribucion"]').click();expect(pg.locator("#fact-pay")).to_be_enabled()
    # Server refuses: message shown, button usable again, no navigation
    fake.fn_status=409;pg.click("#fact-pay");expect(pg.locator("#fact-err")).to_contain_text("not enabled")
    expect(pg.locator("#fact-pay")).to_be_enabled()
    # A non-Stripe URL is never followed
    fake.fn_status=200;fake.fn_url="https://evil.example/pay";pg.click("#fact-pay");expect(pg.locator("#fact-err")).not_to_be_empty()
    assert pg.url.startswith("file://")
    fake.fn_url=None
    with pg.expect_navigation(url="https://checkout.stripe.com/**"):pg.click("#fact-pay")
    fn,body,auth=fake.fn_calls[-1]
    assert fn=="crear-checkout" and auth.startswith("Bearer "),fake.fn_calls[-1]
    assert body=={"empresa_id":"e-1","plan_id":"distribucion","ciclo":"anual","asistencia":False,"consentimiento":{"terminos":True,"privacidad":True,"recurrente":True}},body
    assert not fake.cambios
    ctx.close()
    ctx.close()
    # New-customer offer: shown only when the (simulated) server says it is available, only for Distribution + Monthly
    fake=Facturacion();fake.pagos=True;fake.month=9900
    fake.oferta={"disponible":True,"oferta_id":"distribucion-2m-69","plan_id":"distribucion","monto_centavos":6900,"meses":2}
    ctx,pg=L.nuevo(browser,fake,'window.LP_IDIOMA_INICIAL="'+lang+'";')
    pg.route("https://checkout.stripe.com/**",lambda r,q:r.fulfill(status=200,content_type="text/html",body="<title>Stripe Checkout (test)</title>"))
    L.entrar(pg,url,"dueno@x.com","clave1234");pg.wait_for_selector("body.listo")
    pg.evaluate("location.hash='#/plan/billing'");expect(pg.locator("#fact-pay")).to_be_visible()
    assert fake.oferta_calls and fake.oferta_calls[-1]=={"p_empresa":"e-1"},fake.oferta_calls
    expect(pg.locator("#fact-offer")).to_be_visible();assert pg.locator("#fact-offer").is_checked(),"offer is on by default"
    expect(pg.locator(".fact-offer")).to_contain_text("69");expect(pg.locator(".fact-offer")).to_contain_text("99")
    expect(pg.locator("#fact-summary")).to_contain_text("69")
    pg.locator('[data-fact-card="business"]').click();assert pg.locator("#fact-offer").count()==0,"offer is only for Distribution"
    pg.locator('[data-fact-card="distribucion"]').click();expect(pg.locator("#fact-offer")).to_be_visible()
    pg.check('[name="fact-ciclo"][value="anual"]');assert pg.locator("#fact-offer").count()==0,"offer is only monthly"
    pg.check('[name="fact-ciclo"][value="mensual"]');expect(pg.locator("#fact-offer")).to_be_checked()
    for c in ["terminos","privacidad","recurrente"]:pg.check('[data-fact-consent="'+c+'"]')
    with pg.expect_navigation(url="https://checkout.stripe.com/**"):pg.click("#fact-pay")
    fn,body,auth=fake.fn_calls[-1]
    assert fn=="crear-checkout" and body.get("oferta")=="distribucion-2m-69" and body["ciclo"]=="mensual",body
    pg.go_back();pg.evaluate("location.hash='#/plan/billing'");expect(pg.locator("#fact-pay")).to_be_visible()
    pg.uncheck("#fact-offer")
    for c in ["terminos","privacidad","recurrente"]:
        if not pg.locator('[data-fact-consent="'+c+'"]').is_checked():pg.check('[data-fact-consent="'+c+'"]')
    with pg.expect_navigation(url="https://checkout.stripe.com/**"):pg.click("#fact-pay")
    assert "oferta" not in fake.fn_calls[-1][1],fake.fn_calls[-1]
    assert not fake.externas,fake.externas
    ctx.close()
    # Offer unavailable (server says no) or payments off: nothing shown, nothing asked
    fake=Facturacion();fake.pagos=True
    ctx,pg=L.nuevo(browser,fake,'window.LP_IDIOMA_INICIAL="'+lang+'";')
    L.entrar(pg,url,"dueno@x.com","clave1234");pg.wait_for_selector("body.listo")
    pg.evaluate("location.hash='#/plan/billing'");expect(pg.locator("#fact-pay")).to_be_visible()
    assert pg.locator("#fact-offer").count()==0
    ctx.close()
    fake=Facturacion();fake.oferta={"disponible":True,"oferta_id":"distribucion-2m-69","plan_id":"distribucion","monto_centavos":6900,"meses":2}
    ctx,pg=L.nuevo(browser,fake,'window.LP_IDIOMA_INICIAL="'+lang+'";')
    L.entrar(pg,url,"dueno@x.com","clave1234");pg.wait_for_selector("body.listo")
    pg.evaluate("location.hash='#/plan/billing'");expect(pg.locator("#fact-summary")).to_be_visible()
    assert pg.locator("#fact-offer").count()==0 and not fake.oferta_calls,"preview mode never asks for the offer"
    ctx.close()
    # Billing portal when the company already pays
    fake=Facturacion();fake.pagos=True;fake.facturacion=True
    ctx,pg=L.nuevo(browser,fake,'window.LP_IDIOMA_INICIAL="'+lang+'";')
    pg.route("https://billing.stripe.com/**",lambda r,q:r.fulfill(status=200,content_type="text/html",body="<title>Stripe billing (test)</title>"))
    L.entrar(pg,url,"dueno@x.com","clave1234");pg.wait_for_selector("body.listo")
    pg.evaluate("location.hash='#/plan/billing'");expect(pg.locator("#fact-portal")).to_be_visible()
    with pg.expect_navigation(url="https://billing.stripe.com/**"):pg.click("#fact-portal")
    assert fake.fn_calls[-1][0]=="portal-facturacion" and fake.fn_calls[-1][1]=={"empresa_id":"e-1"}
    assert not fake.externas,fake.externas
    # Same portal straight from My plan (where Stripe Checkout returns), and a server refusal shows its message there
    pg.goto(url);pg.wait_for_selector("body.listo");pg.evaluate("location.hash='#/plan'")
    expect(pg.locator("#plan-portal")).to_be_visible()
    fake.fn_status=409;n=len(fake.fn_calls);pg.click("#plan-portal")
    expect(pg.locator("#plan-portal-err")).to_contain_text("Online payments are not enabled yet");expect(pg.locator("#plan-portal")).to_be_enabled()
    fake.fn_status=200
    with pg.expect_navigation(url="https://billing.stripe.com/**"):pg.click("#plan-portal")
    assert fake.fn_calls[-1][0]=="portal-facturacion" and fake.fn_calls[-1][1]=={"empresa_id":"e-1"} and len(fake.fn_calls)==n+2
    assert not fake.externas,fake.externas
    ctx.close()
    print("✓ "+kind+" "+lang+": live checkout (consents, yearly, plan not online, server refusal, Stripe-only redirect, portal, return notice, new-customer offer)",flush=True)

if __name__=="__main__":
    os.makedirs(L.CAP,exist_ok=True)
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get("ROUTERO_CHROME","/usr/bin/google-chrome"),args=["--no-sandbox"])
        try:
            for kind in ["index","dist"]:
                for lang in ["en","es"]:
                    u="file://"+(ruta_index() if kind=="index" else os.path.join(L.RAIZ,"dist/index.html"))
                    run(kind,u,browser,lang);run_live(kind,u,browser,lang)
        finally:browser.close()
