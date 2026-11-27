#!/usr/bin/env python3
"""Eliminación con Auth/Edge simulados: no crea ni borra ninguna cuenta real."""
import os,sys,json
from playwright.sync_api import sync_playwright,expect
from ayuda_pagina import ruta_index
import e2e_login as L
class Falso(L.Falso):
 def __init__(self,rol="dueno"):
  super().__init__({"persona@x.com":{"clave":"clave1234","nombre":"Persona"}},{"persona@x.com":[{"empresa_id":"e-1","empresa":"Empresa","rol":rol,"marca":{}}]})
  self.borrados=[];self.bloquear=False
 def manejar(self,route,req):
  if req.method=="OPTIONS":return route.fulfill(status=204,headers=L.CORS)
  # La red puede fallar al cerrar sesión: igual se deben borrar las credenciales locales.
  if "/auth/v1/logout" in req.url:return route.fulfill(status=503,headers=dict(L.CORS,**{"content-type":"application/json"}),body='{"message":"sin red al salir"}')
  if "/rpc/routero_politica_borrado" in req.url:return route.fulfill(headers=dict(L.CORS,**{"content-type":"application/json"}),body=json.dumps({"configurada":True,"evidencia_dias":2,"fundamento":"Solo una prueba"}))
  if "/functions/v1/eliminar-cuenta" in req.url:
   b=json.loads(req.post_data or "{}");self.borrados.append(b)
   assert self.correo_de({k.lower():v for k,v in req.headers.items()})=="persona@x.com"
   return route.fulfill(status=409 if self.bloquear else 202,headers=dict(L.CORS,**{"content-type":"application/json"}),body=json.dumps({"message":"Transfiera la gestion; es el ultimo gestor."} if self.bloquear else {"id":"00000000-0000-4000-8000-000000000001","estado":"pendiente","locales":["e-1"]}))
  return super().manejar(route,req)
def correr(nombre,url,nav):
 falso=Falso("vendedor");ctx,pg=L.nuevo(nav,falso)
 L.entrar(pg,url,"persona@x.com","clave1234");pg.wait_for_selector("body.listo")
 pg.evaluate("() => location.hash='#/cuenta'");pg.wait_for_selector("#cu-borrar")
 assert pg.locator("#cu-empresa").count()==0
 pg.click("#cu-borrar");pg.fill("#cu-frase","ELIMINAR")
 pg.get_by_role("button",name="Solicitar eliminación",exact=True).click()
 expect(pg.locator("#cu-error")).to_contain_text("exacta")
 assert not falso.borrados
 pg.get_by_role("button",name="Cancelar",exact=True).click()
 assert not falso.borrados
 falso.bloquear=True
 pg.click("#cu-borrar");pg.fill("#cu-frase","ELIMINAR MI CUENTA")
 pg.get_by_role("button",name="Solicitar eliminación",exact=True).click()
 expect(pg.locator("#cu-error")).to_contain_text("ultimo gestor")
 assert pg.evaluate("() => LP.login.sesion().usuarioId") == L.uid("persona@x.com")
 falso.bloquear=False
 pg.get_by_role("button",name="Solicitar eliminación",exact=True).click()
 pg.wait_for_selector("#lg-correo")
 assert pg.evaluate("() => localStorage.getItem(\'routero-auth\')") is None
 assert falso.borrados[-1]["tipo"]=="cuenta"
 assert pg.evaluate("async() => (await indexedDB.databases()).filter(d=>d.name==='routero-emp-e-1').length")==0
 assert not falso.externas,falso.externas
 assert not pg.errores,pg.errores
 ctx.close()
 # Propietario: la acción empresa se distingue de la cuenta.
 falso=Falso();ctx,pg=L.nuevo(nav,falso);L.entrar(pg,url,"persona@x.com","clave1234");pg.wait_for_selector("body.listo")
 pg.evaluate("() => location.hash='#/config/cuenta'");pg.click("#cu-empresa")
 pg.fill("#cu-frase","ELIMINAR EMPRESA");pg.get_by_role("button",name="Solicitar eliminación",exact=True).click()
 pg.wait_for_selector("#lg-correo");assert falso.borrados[-1]["tipo"]=="empresa" and falso.borrados[-1]["empresa"]=="e-1"
 assert not falso.externas
 ctx.close();print("✓ "+nombre+": permisos, confirmación, último gestor, cuenta/empresa y limpieza local",flush=True)
def publica(url,nav):
 falso=Falso();ctx,pg=L.nuevo(nav,falso);pg.goto(url)
 pg.fill("#correo","persona@x.com");pg.fill("#clave","clave1234");pg.fill("#confirmacion","ELIMINAR MI CUENTA");pg.click("#solicitar")
 expect(pg.locator("#resultado")).to_contain_text("Solicitud aceptada")
 assert len(falso.borrados)==1 and falso.borrados[0]["tipo"]=="cuenta"
 assert not falso.externas
 assert not pg.errores,pg.errores
 ctx.close();print("✓ web pública: solicitud sin instalar ni aceptar documentos",flush=True)
def main():
 with sync_playwright() as p:
  nav=p.chromium.launch(executable_path=os.environ.get("ROUTERO_CHROME","/usr/bin/google-chrome"),args=["--no-sandbox"])
  try:
   for cual in sys.argv[1:] or ["index","dist"]:correr(cual,"file://"+(ruta_index() if cual=="index" else os.path.join(L.RAIZ,"dist/index.html")),nav)
   publica("file://"+os.path.join(L.RAIZ,"dist/sitio/legal/eliminar-cuenta.html"),nav)
  finally:nav.close()
if __name__=="__main__":main()
