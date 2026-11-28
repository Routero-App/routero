"""Los recorridos de navegador comprueban textos en español (los de siempre). La app arranca en inglés por defecto, así que cada
contexto declara window.LP_IDIOMA_INICIAL="es" (gancho de pruebas de js/nucleo/i18n.js, como LP_SIN_SW): vale solo mientras el dispositivo
no haya elegido idioma (así e2e_idioma.py y cualquier prueba que cambie de idioma no se pisan). NO se escribe localStorage desde el
script de inicio: ese acceso al arrancar un documento recargado hacía que Chromium devolviera el almacenamiento vacío ~25 % de las
recargas (se perdía la sesión y body.listo nunca llegaba). Uso: ctx.add_init_script(IDIOMA_ES + "window.LP_SIN_SW = true;")"""
IDIOMA_ES = 'window.LP_IDIOMA_INICIAL = "es";'
