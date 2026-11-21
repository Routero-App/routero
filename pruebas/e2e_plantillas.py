#!/usr/bin/env python3
"""Creación de empresa y asistente por plantilla. Supabase simulado, sin cuentas reales."""
import os,sys
from playwright.sync_api import sync_playwright, expect
import e2e_login as L

def correr(nombre,url,nav):
    tipos=[('bebidas','caja'),('abarrotes','unidad'),('panaderia','pieza'),('desechables','paquete'),('generica','unidad')]
    for idx,(tipo,unidad) in enumerate(tipos):
        falso=L.Falso({}, {})
        ctx,pg=L.nuevo(nav,falso,'window.LP_SIN_ASISTENTE=false;')
        pg.goto(url); pg.click('#lg-crear'); pg.fill('#lg-empresa','Empresa '+tipo); pg.fill('#lg-correo',tipo+'@x.com'); pg.fill('#lg-clave','clave1234'); pg.click('#lg-crear-ok')
        pg.wait_for_selector('#as-tipo-'+tipo)
        assert pg.evaluate('() => LP.datos.productos().length')==0
        pg.click('#as-tipo-'+tipo); pg.click('#as-sig'); pg.wait_for_selector('#as-nombre')
        assert pg.input_value('#as-nombre')=='Empresa '+tipo
        pg.click('#as-sig'); pg.wait_for_selector('[data-modulo]')
        assert pg.is_checked('[data-modulo="camiones"]') is (tipo!='panaderia')
        pg.uncheck('[data-modulo="fotos"]'); pg.click('#as-sig'); pg.wait_for_selector('#as-op-vacio')
        opcion='ejemplo' if tipo=='desechables' else 'csv' if tipo=='generica' else 'vacio'
        pg.click('#as-op-'+opcion); pg.click('#as-sig'); pg.wait_for_selector('#as-cuerpo',state='detached')
        assert pg.evaluate('() => LP.voc("unidad")')==unidad
        assert pg.evaluate('() => LP.datos.config().personalizacion.plantilla')==tipo
        assert pg.evaluate('() => LP.pers.modulo("fotos")') is False
        assert pg.evaluate('() => LP.datos.asistentePendiente()') is False
        llamadas=[c for c in falso.llamadas if c[1].endswith('routero_guardar_personalizacion')]
        assert llamadas and llamadas[-1][2]['p_personalizacion']['plantilla']==tipo
        if opcion=='vacio': assert pg.evaluate('() => LP.datos.productos().length')==0
        if opcion=='ejemplo':
            assert pg.evaluate('() => LP.datos.productos().length>0 && LP.datos.productos().every(p=>p.demo)')
            assert pg.evaluate('() => LP.datos.cola().ops.length')==0
        if opcion=='csv':
            assert pg.evaluate('() => location.hash')=='#/config/importar-productos'
            assert pg.evaluate('() => LP.pers.modulo("importar")')
        # Recarga: nombre de plantilla, módulos y vocabulario persisten.
        pg.reload();pg.wait_for_selector('body.listo');pg.wait_for_timeout(200)
        assert pg.evaluate('() => LP.datos.config().personalizacion.plantilla')==tipo
        assert pg.evaluate('() => LP.voc("unidad")')==unidad
        assert pg.locator('#as-cuerpo').count()==0
        assert not pg.errores,pg.errores
        assert not falso.externas,falso.externas
        pg.screenshot(path=os.path.join(L.CAP,nombre+'-plantilla-'+tipo+'.png'))
        ctx.close();print('✓ '+tipo+': alta, asistente, módulos, '+opcion+', sync y recarga',flush=True)

def main():
    raiz=L.RAIZ; rutas={'index':os.path.join(raiz,'index.html'),'dist':os.path.join(raiz,'dist/index.html')}
    with sync_playwright() as p:
        nav=p.chromium.launch(executable_path=os.environ.get('ROUTERO_CHROME','/usr/bin/google-chrome'),args=['--no-sandbox'])
        try:
            for cual in sys.argv[1:] or ['index','dist']: correr(cual,'file://'+rutas[cual],nav)
        finally: nav.close()
if __name__=='__main__':main()
