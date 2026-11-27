"""Dos dispositivos independientes: cola real, fotos privadas, visor y copia IndexedDB offline.
Supabase simulado en memoria. Nunca permite peticiones a proyectos reales."""
import functools
import http.server
import json
import os
import threading
from playwright.sync_api import sync_playwright
from idioma_es import IDIOMA_ES
from ayuda_pagina import ruta_index, RAIZ_INDEX
from semilla_la_popular import INIT as SEMILLA_REAL, rutas_fotos   # the pilot's real catalog as fixture (privado/la-popular/)

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
EMP = "e0000000-0000-4000-8000-000000000001"
PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
SETUP = """async estado => {
  window.fsrv = estado || { filas: [], archivos: {}, rev: 0, peticiones: [], subidas: 0, descargas: 0, perder: true };
  const s = fsrv;
  const sb = { storage: { from: bucket => {
    if (bucket !== 'routero-fotos') throw Error('bucket incorrecto');
    return {
      upload: async (ruta, blob, opciones) => {
        s.subidas++;
        if (opciones.upsert) throw Error('no sobrescribir');
        if (s.archivos[ruta]) {
          if (s.perder) throw Error('respuesta de Storage perdida');
          return {error:{statusCode:409,message:'ResourceAlreadyExists'}};
        }
        s.archivos[ruta] = await new Promise((ok,mal) => {const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=mal;r.readAsDataURL(blob)});
        if (s.perder) throw Error('respuesta de Storage perdida');
        return {data:{path:ruta}};
      },
      download: async ruta => {
        s.descargas++;
        if (!navigator.onLine) throw Error('sin red');
        if (!s.archivos[ruta]) return {error:{message:'no existe'}};
        return {data: await (await fetch(s.archivos[ruta])).blob()};
      }
    };
  } }, rpc: (nombre, a) => ({abortSignal: async () => {
    s.peticiones.push({nombre,args:JSON.parse(JSON.stringify(a))});
    if (nombre==='routero_choferes') return {data:[]};
    if (nombre==='routero_cambios_desde') return {data:{estado:'ok',revision:s.rev,hay_mas:false,cambios:s.filas.filter(f=>f.revision>a.p_revision)}};
    let entidad, id, datos, extra={};
    if (nombre==='routero_aplicar') {entidad=a.p_entidad;id=a.p_id;datos=a.p_cambios}
    else if (nombre==='routero_variante_guardar') {
      entidad='variantes';id=a.p_variante.id;datos=a.p_variante.datos||{};
      extra={producto_id:a.p_variante.producto_id,precio_centavos:a.p_variante.precio_centavos,activo:true};
    } else throw Error('RPC inesperada '+nombre);
    if (datos.foto && !datos.foto.startsWith('storage:')) throw Error('bytes en la RPC');
    const vieja=s.filas.find(f=>f.entidad===entidad&&f.id===id);
    const fila={...(vieja? vieja.fila:{}),...extra,id,datos:{...(vieja? vieja.fila.datos:{}),...datos},version:(vieja? vieja.fila.version:0)+1};
    s.filas=s.filas.filter(f=>!(f.entidad===entidad&&f.id===id));
    s.filas.push({entidad,id,fila,revision:++s.rev,baja:false});
    return {data:{estado:'aplicada',version:fila.version,revision:s.rev}};
  }}) };
  window.fotoSesion={empresaId:'e0000000-0000-4000-8000-000000000001',usuarioId:'a0000000-0000-4000-8000-000000000001',rol:'dueno'};
  LP.login={activo:true,sesion:()=>fotoSesion,cliente:()=>sb};
  await LP.syncEntidad.iniciar();await LP.syncEntidad.abrir();
}"""

def contexto(nav, url):
    ctx = nav.new_context(viewport={"width": 1194, "height": 834})
    ctx.add_init_script(SEMILLA_REAL + IDIOMA_ES + "window.LP_SIN_LOGIN=true;window.LP_SIN_SPLASH=true;window.LP_SIN_ASISTENTE=true;window.LP_SIN_SW=true;window.LP_SUPABASE={};")
    rutas_fotos(ctx)
    # Bloquea cualquier backend real incluso si cambia el arranque de la app.
    ctx.route("**/*.supabase.co/**", lambda r: r.abort())
    p = ctx.new_page()
    p.goto(url)
    p.wait_for_selector("body.listo")
    return ctx, p

def main():
    class Silencioso(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass
    ruta_index()   # renders app/out if needed (the app page now comes from Next)
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Silencioso, directory=RAIZ_INDEX))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as pw:
            nav = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
            url = "http://127.0.0.1:%d/index.html" % srv.server_address[1]
            c1, p1 = contexto(nav, url)
            p1.evaluate(SETUP, None)
            ids = p1.evaluate("""async png => {
              const p=LP.datos.guardarProducto({nombre:'Producto Foto',categoria:'General',foto:png,variantes:[{tamano:'Unidad',foto:png,precio:100,existencias:0}]});
              await LP.datos.guardarAhora();await LP.syncEntidad.sincronizar();
              return {p:p.id,v:p.variantes[0].id};
            }""", PNG)
            assert p1.evaluate("LP.datos.cola().ops.some(o=>o.estado==='pendiente')")
            p1.evaluate("async()=>{fsrv.perder=false;await LP.syncEntidad.sincronizar();await LP.datos.guardarAhora()}")
            p1.wait_for_function("LP.datos.cola().ops.length===0")
            estado = p1.evaluate("fsrv")
            assert len(estado["archivos"]) == 2
            assert estado["subidas"] >= 3  # producto + respuesta perdida/reintento + presentación
            assert "base64" not in json.dumps(estado["peticiones"])
            c2, p2 = contexto(nav, url)
            p2.evaluate(SETUP, estado)
            p2.wait_for_function("id=>!!LP.datos.producto(id)", arg=ids["p"])
            referencia = p2.evaluate("id=>LP.datos.producto(id).foto", ids["p"])
            assert referencia.startswith("storage:" + EMP)
            assert p2.evaluate("id=>LP.datos.variante(id).variante.foto", ids["v"]).startswith("storage:")
            p2.evaluate("""id=>{
              const p=LP.datos.producto(id), el=document.createElement('div');el.id='prueba-foto';
              el.style.cssText='position:fixed;right:40px;top:180px;z-index:90';
              el.innerHTML=LP.fotos.miniaturaHtml(p,null,48);document.body.appendChild(el);LP.fotos.enlazar(el);
            }""", ids["p"])
            p2.wait_for_function("()=>document.querySelector('#prueba-foto img')?.naturalWidth>0")
            p2.click("#prueba-foto img")
            p2.wait_for_selector(".foto-visor img")
            p2.locator(".modal .modal-x").click()
            d = p2.evaluate("fsrv.descargas")
            # Reiniciar la página elimina memoria; conserva únicamente la copia IndexedDB de la cuenta.
            p2.reload()
            p2.wait_for_selector("body.listo")
            estado["descargas"] = 0
            p2.evaluate(SETUP, estado)
            c2.set_offline(True)
            assert p2.evaluate("ref=>LP.fotosStorage.cargar(ref)", referencia) == PNG
            assert p2.evaluate("fsrv.descargas") == 0, "offline debe leer IndexedDB tras recargar"
            p2.evaluate("fotoSesion.empresaId='e0000000-0000-4000-8000-000000000002'")
            assert p2.evaluate("ref=>LP.fotosStorage.cargar(ref)", referencia) == ""
            print("✓ Dos dispositivos: fotos producto/presentación, respuesta perdida, visor, IndexedDB offline y aislamiento")
            c1.close()
            c2.close()
            nav.close()
    finally:
        srv.shutdown()

if __name__ == "__main__":
    main()
