"""Los recorridos de navegador comprueban textos en español (los de siempre). La app arranca en inglés por defecto, así que cada
contexto pone routero:idioma=es antes de cargar la página, solo si el dispositivo aún no eligió uno (así e2e_idioma.py y cualquier
prueba que cambie de idioma no se pisan). Uso: ctx.add_init_script(IDIOMA_ES + "window.LP_SIN_SW = true;")"""
IDIOMA_ES = 'try{if(localStorage.getItem("routero:idioma")===null)localStorage.setItem("routero:idioma","es")}catch(e){};'
