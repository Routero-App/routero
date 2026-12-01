/* =====================================================================
   05-personalizar.js — Personalización por empresa (LP.pers y LP.voc)
   Un solo objeto versionado, config.personalizacion (se guarda con la configuración y, en modo Routero,
   se sube a la empresa para que lo vean todos sus dispositivos; ver js/15-login.js):
     { v: 1,
       vocabulario: { cliente: { s, p, g }, vehiculo, unidad, pedido, chofer, vendedor, producto, ruta },
       modulos:     { inventario, bloquearSinExistencias, entregas, cobros, impuestos, pedidoMinimo, preciosCliente,
                      cotizaciones, impresion, fotos, zonas, camiones, reportes, importar },
       vistas:      { pos: { vista, orden, foto, existencias, precio, sku }, inicio: [ids de tarjetas, en orden],
                      ruta: { modo: "lista"|"zona", campos: { direccion, telefono, saldo, productos, notas } } },
       recibo:      { vendedor, zona, entrega, telefonoCliente, telefonoEmpresa, notas, desglosePagos, firma },
       aspecto:     { tema, fuente },
       campos:      { clientes: [campo], productos: [campo] }   // campos personalizados; campo = { id, etiqueta, tipo: "texto"|"numero"|"sino", requerido, activo } (ver js/28-campos.js) }
   Lo que falte se completa con los valores de fábrica, que son EXACTAMENTE lo que la app hacía antes
   (los mismos nombres en español y todo encendido): sin cambios en la config, la app se ve igual.
   Se lee UNA vez (refrescar) y queda en memoria: voc() y modulo() solo consultan tablas ya armadas,
   nunca recalculan por renglón. Aquí no hay datos de ninguna empresa: son los valores genéricos de Routero.
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.pers = (function () {
  "use strict";
  var VERSION = 1;
  var CLAVE_CACHE = "lapopular:pers-cache"; // mismo prefijo del almacén (no cambia, ver CONTRIBUIR.md)
  var MAX_PALABRA = 30;

  /** [clave, singular, plural, género (m/f)] — los nombres de fábrica son los que la app usaba antes. */
  var VOC_CLAVES = {
    cliente: ["pers.1", "pers.2"],
    vehiculo: ["sy.o", "pers.3"],
    unidad: ["pers.4", "pers.5"],
    pedido: ["pers.6", "pers.7"],
    chofer: ["pers.8", "pers.9"],
    vendedor: ["pers.a", "pers.b"],
    producto: ["pers.c", "pers.d"],
    ruta: ["sy.z", "pers.e"],
  };
  var GENERO_ES = { unidad: "f", ruta: "f" }; // el género gramatical solo importa en español; en inglés todo es "m"
  function esEs() {
    return LP.i18n.idioma() === "es";
  }
  var VOCABULARIO = LP.i18n.vivo(function () {
    return ["cliente", "vehiculo", "unidad", "pedido", "chofer", "vendedor", "producto", "ruta"].map(function (k) {
      return [k, LP.t(VOC_CLAVES[k][0]), LP.t(VOC_CLAVES[k][1]), esEs() ? GENERO_ES[k] || "m" : "m"];
    });
  });
  /** ¿Es "texto" el nombre de fábrica de esa palabra en cualquier idioma? (así lo guardado sin personalizar sigue el idioma del dispositivo) */
  function esNombreDeFabrica(clave, texto, i) {
    var t = String(texto).toLowerCase();
    return LP.i18n.variantes(VOC_CLAVES[clave][i]).some(function (v) {
      return v.toLowerCase() === t;
    });
  }
  /** [clave, nombre, ayuda, depende de] */
  var MODULOS = LP.i18n.vivo(function () {
    return [
      ["inventario", LP.t("sy.12"), LP.t("pers.f")],
      ["entregas", LP.t("pers.g"), LP.t("pers.h")],
      ["cobros", LP.t("pers.i"), LP.t("pers.j")],
      ["impuestos", LP.t("pers.k"), LP.t("pers.l")],
      ["pedidoMinimo", LP.t("pers.m"), LP.t("pers.n")],
      ["preciosCliente", LP.t("pers.o"), LP.t("pers.p")],
      ["cotizaciones", LP.t("pers.q"), LP.t("pers.r")],
      ["impresion", LP.t("pers.s"), LP.t("pers.t")],
      ["fotos", LP.t("pers.u"), LP.t("pers.v")],
      ["zonas", LP.t("pers.w"), LP.t("pers.x")],
      ["camiones", LP.t("pers.3"), LP.t("pers.y"), "entregas"],
      ["reportes", LP.t("pers.z"), LP.t("pers.10"), ""],
      ["importar", LP.t("pers.11"), LP.t("pers.12")],
    ];
  });
  var TARJETAS = LP.i18n.vivo(function () {
    return [
      ["ventasHoy", LP.t("pers.15")],
      ["cajasHoy", LP.t("pers.16")],
      ["cartera", LP.t("pers.17")],
      ["stockBajo", LP.t("pers.18")],
      ["entregasHoy", LP.t("pers.19")],
      ["entregasManana", LP.t("pers.1a")],
      ["ultimosTickets", LP.t("pers.1b")],
      ["deudores", LP.t("pers.1c")],
      ["productosBajos", LP.t("pers.1d")],
    ];
  });
  var VISTAS_POS = LP.i18n.vivo(function () {
    return [
      ["lista", LP.t("pers.1e")],
      ["cuadricula", LP.t("pers.1f")],
      ["categorias", LP.t("pers.1g")],
    ];
  });
  var ORDENES_POS = ["categoria", "az", "za", "precioAsc", "precioDesc", "vendidos", "existencias", "recientes"];
  var MODOS_RUTA = LP.i18n.vivo(function () {
    return [
      ["lista", LP.t("pers.1h")],
      ["zona", LP.t("pers.1i")],
    ];
  });
  /** [clave, nombre] — qué datos de cada parada ve el chofer. De fábrica todos menos los productos. */
  var CAMPOS_RUTA = LP.i18n.vivo(function () {
    return [
      ["direccion", LP.t("pers.1j")],
      ["telefono", LP.t("pers.1k")],
      ["saldo", LP.t("pers.1l")],
      ["productos", LP.t("pers.1m")],
      ["notas", LP.t("pers.1n")],
    ];
  });
  var CAMPOS_RECIBO = LP.i18n.vivo(function () {
    return [
      ["vendedor", LP.t("pers.1o")],
      ["zona", LP.t("pers.1p")],
      ["entrega", LP.t("pers.1q")],
      ["telefonoCliente", LP.t("pers.1r")],
      ["telefonoEmpresa", LP.t("pers.1s")],
      ["notas", LP.t("pers.1t")],
      ["desglosePagos", LP.t("pers.1u")],
      ["firma", LP.t("pers.1v")],
    ];
  });
  var TEMAS = LP.i18n.vivo(function () {
    return [
      ["claro", LP.t("pers.1w")],
      ["oscuro", LP.t("pers.1x")],
      ["auto", LP.t("pers.1y")],
    ];
  });
  var FUENTES = LP.i18n.vivo(function () {
    return [
      ["estandar", LP.t("pers.1z")],
      ["grande", LP.t("pers.20")],
      ["clasica", LP.t("pers.21")],
    ];
  });

  /* ---------- valores de fábrica ---------- */
  function defecto() {
    var d = {
      v: VERSION,
      vocabulario: {},
      modulos: {},
      vistas: {
        pos: { vista: "lista", orden: "categoria", foto: true, existencias: true, precio: true, sku: false },
        inicio: [],
        ruta: { modo: "lista", campos: {} },
      },
      recibo: {},
      aspecto: { tema: "claro", fuente: "estandar" },
      campos: { clientes: [], productos: [] },
    };
    VOCABULARIO.forEach(function (x) {
      d.vocabulario[x[0]] = { s: x[1], p: x[2], g: x[3] };
    });
    MODULOS.forEach(function (x) {
      d.modulos[x[0]] = true;
    });
    d.modulos.bloquearSinExistencias = false;
    TARJETAS.forEach(function (x) {
      d.vistas.inicio.push(x[0]);
    });
    CAMPOS_RUTA.forEach(function (x) {
      d.vistas.ruta.campos[x[0]] = x[0] !== "productos";
    });
    CAMPOS_RECIBO.forEach(function (x) {
      d.recibo[x[0]] = true;
    });
    return d;
  }
  var FABRICA = defecto();
  LP.i18n.alCambiar(function () {
    FABRICA = defecto();
    LP.pers.FABRICA = FABRICA;
  });

  /* ---------- textos ---------- */
  function limpiar(t) {
    return String(t === undefined || t === null ? "" : t)
      .replace(/[\u0000-\u001f\u007f<>]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, MAX_PALABRA)
      .trim();
  }
  function minus(t) {
    return t.toLowerCase();
  }
  function inicial(t) {
    return t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
  }
  /** Plural sencillo en español de la primera palabra ("Punto de venta" → "Puntos de venta"). */
  function pluralizar(texto) {
    var t = limpiar(texto),
      i = t.indexOf(" "),
      w = i < 0 ? t : t.slice(0, i),
      resto = i < 0 ? "" : t.slice(i),
      p;
    if (!w) return t;
    if (!esEs()) {
      // inglés (y cualquier otro idioma: regla sencilla en -s)
      if (/[^aeiou]y$/i.test(w)) p = w.slice(0, -1) + "ies";
      else if (/(s|x|z|ch|sh)$/i.test(w)) p = w + "es";
      else p = w + "s";
      return p + resto;
    }
    if (/[aeiouáéíóú]$/i.test(w)) p = w + "s";
    else if (/ión$/i.test(w) || /ón$/i.test(w)) p = w.replace(/ión$/i, "iones").replace(/ón$/i, "ones");
    else if (/z$/i.test(w)) p = w.slice(0, -1) + "ces";
    else if (/s$/i.test(w)) p = w;
    else p = w + "es";
    return p + resto;
  }

  /** Género probable de una palabra nueva (se puede corregir en el editor). */
  function generoProbable(s) {
    if (!esEs()) return "m";
    var w = minus(s.split(" ")[0]);
    return /(a|ción|sión|dad|tud|umbre)$/.test(w) && !/^(día|mapa|sistema|tema)$/.test(w) ? "f" : "m";
  }

  /* ---------- normalizar: lo guardado (parcial, desconocido o dañado) → objeto completo ---------- */
  function esObj(x) {
    return !!x && typeof x === "object" && !Array.isArray(x);
  }
  /** Vista del chofer: lo guardado (parcial o dañado) → { modo, campos } completo. También sirve para el config.vistas.ruta de antes. */
  function normalizarRuta(raw) {
    var r = defecto().vistas.ruta;
    if (!esObj(raw)) return r;
    if (
      MODOS_RUTA.some(function (x) {
        return x[0] === raw.modo;
      })
    )
      r.modo = raw.modo;
    var c = esObj(raw.campos) ? raw.campos : {};
    CAMPOS_RUTA.forEach(function (x) {
      if (typeof c[x[0]] === "boolean") r.campos[x[0]] = c[x[0]];
    });
    return r;
  }
  /* ---------- campos personalizados de clientes y productos ---------- */
  var TIPOS_CAMPO = ["texto", "numero", "sino"],
    ENTIDADES_CAMPO = ["clientes", "productos"],
    MAX_CAMPOS = 20,
    MAX_ETIQUETA = 40,
    ID_CAMPO = /^f[a-z0-9]{3,15}$/;
  function limpiarEtiqueta(t) {
    return String(t === undefined || t === null ? "" : t)
      .replace(/[\u0000-\u001f\u007f<>]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, MAX_ETIQUETA)
      .trim();
  }
  /** Lo guardado (parcial o dañado) → { clientes: [...], productos: [...] } válido: ids únicos, etiqueta y tipo conocidos, hasta MAX_CAMPOS por lista. El orden del arreglo es el orden en los formularios. */
  function normalizarCampos(raw) {
    var r = { clientes: [], productos: [] };
    ENTIDADES_CAMPO.forEach(function (ent) {
      var lista = esObj(raw) && Array.isArray(raw[ent]) ? raw[ent] : [],
        vistos = {};
      lista.forEach(function (x) {
        if (!esObj(x) || r[ent].length >= MAX_CAMPOS) return;
        var id = typeof x.id === "string" ? x.id : "",
          etq = limpiarEtiqueta(x.etiqueta);
        if (!ID_CAMPO.test(id) || vistos[id] || !etq || TIPOS_CAMPO.indexOf(x.tipo) < 0) return;
        vistos[id] = true;
        r[ent].push({
          id: id,
          etiqueta: etq,
          tipo: x.tipo,
          requerido: x.requerido === true,
          activo: x.activo !== false,
        });
      });
    });
    return r;
  }
  /** Lo que se manda al servidor: sin "campos" cuando no hay ninguno (así una empresa que no los usa sube lo mismo de siempre). */
  function paraServidor(obj) {
    var o = JSON.parse(JSON.stringify(normalizar(obj)));
    if (!o.campos.clientes.length && !o.campos.productos.length) delete o.campos;
    return o;
  }

  function normalizar(raw) {
    var d = defecto();
    if (!esObj(raw)) return d;
    if (["bebidas", "abarrotes", "panaderia", "desechables", "generica"].indexOf(raw.plantilla) >= 0)
      d.plantilla = raw.plantilla;
    var voc = esObj(raw.vocabulario) ? raw.vocabulario : {};
    VOCABULARIO.forEach(function (x) {
      var e = voc[x[0]];
      if (!esObj(e)) return;
      var s = limpiar(e.s),
        p = limpiar(e.p),
        g = e.g === "f" || e.g === "m" ? e.g : null;
      if (!s) return; // sin singular: queda el de fábrica
      if (esNombreDeFabrica(x[0], s, 0) && (!p || esNombreDeFabrica(x[0], p, 1))) return; // el de fábrica (en cualquier idioma) sigue el idioma actual
      d.vocabulario[x[0]] = {
        s: s,
        p: p || (s === x[1] ? x[2] : pluralizar(s)),
        g: g || (s === x[1] ? x[3] : generoProbable(s)),
      };
    });
    var mod = esObj(raw.modulos) ? raw.modulos : {};
    Object.keys(d.modulos).forEach(function (k) {
      if (typeof mod[k] === "boolean") d.modulos[k] = mod[k];
    });
    var vi = esObj(raw.vistas) ? raw.vistas : {},
      pos = esObj(vi.pos) ? vi.pos : {};
    if (
      VISTAS_POS.some(function (x) {
        return x[0] === pos.vista;
      })
    )
      d.vistas.pos.vista = pos.vista;
    if (ORDENES_POS.indexOf(pos.orden) >= 0) d.vistas.pos.orden = pos.orden;
    ["foto", "existencias", "precio", "sku"].forEach(function (k) {
      if (typeof pos[k] === "boolean") d.vistas.pos[k] = pos[k];
    });
    d.vistas.ruta = normalizarRuta(vi.ruta);
    if (Array.isArray(vi.inicio)) {
      // las tarjetas elegidas, en el orden elegido; sin repetir ni inventar
      var vistas = [];
      vi.inicio.forEach(function (id) {
        if (
          TARJETAS.some(function (t) {
            return t[0] === id;
          }) &&
          vistas.indexOf(id) < 0
        )
          vistas.push(id);
      });
      d.vistas.inicio = vistas;
    }
    var rc = esObj(raw.recibo) ? raw.recibo : {};
    Object.keys(d.recibo).forEach(function (k) {
      if (typeof rc[k] === "boolean") d.recibo[k] = rc[k];
    });
    var a = esObj(raw.aspecto) ? raw.aspecto : {};
    if (
      TEMAS.some(function (x) {
        return x[0] === a.tema;
      })
    )
      d.aspecto.tema = a.tema;
    if (
      FUENTES.some(function (x) {
        return x[0] === a.fuente;
      })
    )
      d.aspecto.fuente = a.fuente;
    d.campos = normalizarCampos(raw.campos);
    return d;
  }
  /** Mezcla un cambio parcial encima de lo actual y devuelve el objeto completo y válido. */
  function fusionar(base, cambio) {
    var b = normalizar(base),
      c = esObj(cambio) ? cambio : {},
      r = JSON.parse(JSON.stringify(b));
    if (c.plantilla !== undefined) r.plantilla = c.plantilla;
    ["vocabulario", "modulos", "recibo", "aspecto"].forEach(function (sec) {
      if (esObj(c[sec]))
        Object.keys(c[sec]).forEach(function (k) {
          if (esObj(r[sec][k]) && esObj(c[sec][k])) r[sec][k] = Object.assign({}, r[sec][k], c[sec][k]);
          else r[sec][k] = c[sec][k];
        });
    });
    if (esObj(c.vistas)) {
      if (esObj(c.vistas.pos)) r.vistas.pos = Object.assign({}, r.vistas.pos, c.vistas.pos);
      if (esObj(c.vistas.ruta))
        r.vistas.ruta = Object.assign({}, r.vistas.ruta, c.vistas.ruta, {
          campos: Object.assign({}, r.vistas.ruta.campos, esObj(c.vistas.ruta.campos) ? c.vistas.ruta.campos : {}),
        });
      if (Array.isArray(c.vistas.inicio)) r.vistas.inicio = c.vistas.inicio.slice();
    }
    return normalizar(r);
  }
  /** ¿Es lo de fábrica? (para no subir al servidor una empresa que nunca personalizó nada) */
  function esDeFabrica(raw) {
    return JSON.stringify(normalizar(raw)) === JSON.stringify(FABRICA);
  }

  /* ---------- estado en memoria: se arma una vez ---------- */
  var actualObj = null,
    formas = {},
    firma = "",
    modulosDe = {};
  function armar(obj) {
    actualObj = obj;
    formas = {};
    modulosDe = {};
    VOCABULARIO.forEach(function (x) {
      var e = obj.vocabulario[x[0]],
        s = e.s,
        p = e.p;
      formas[x[0]] = {
        s: minus(s),
        S: inicial(minus(s)),
        SS: s.toUpperCase(),
        p: minus(p),
        P: inicial(minus(p)),
        PP: p.toUpperCase(),
        g: e.g,
      };
    });
    Object.keys(obj.modulos).forEach(function (k) {
      modulosDe[k] = obj.modulos[k] === true;
    });
    if (!modulosDe.entregas) modulosDe.camiones = false; // un camión solo tiene sentido con entregas
    if (!modulosDe.inventario) modulosDe.bloquearSinExistencias = false;
  }
  armar(normalizar(null));

  function persistirCache() {
    if (LP.login && LP.login.activo) return;
    try {
      if (typeof localStorage !== "undefined") localStorage.setItem(CLAVE_CACHE, JSON.stringify(actualObj));
    } catch (e) {
      /* nada */
    }
  }
  function leerCache() {
    try {
      var t = typeof localStorage !== "undefined" ? localStorage.getItem(CLAVE_CACHE) : null;
      return t ? JSON.parse(t) : null;
    } catch (e) {
      return null;
    }
  }

  /** Vuelve a leer config.personalizacion. Barato: si no cambió no hace nada. Devuelve true si cambió. */
  function refrescar() {
    var raw = LP.datos && LP.datos.config ? LP.datos.config().personalizacion : undefined,
      f = JSON.stringify(raw === undefined ? null : raw);
    if (f === firma) return false;
    firma = f;
    armar(normalizar(raw));
    persistirCache();
    aplicarAspecto();
    return true;
  }
  /** Vuelve a la personalización de fábrica (al entrar a otra empresa no puede quedar nada de la anterior). */
  function reiniciar() {
    firma = null;
    armar(normalizar(null));
    aplicarAspecto();
  }
  /** Antes de que carguen los datos: lo de la última vez (evita el parpadeo del tema). */
  function aplicarCache() {
    var c = leerCache();
    if (c) {
      armar(normalizar(c));
    }
    aplicarAspecto();
  }

  /** Tema y tipografía en <html> (las reglas están en css/ajustes.css). */
  function aplicarAspecto(a) {
    if (typeof document === "undefined" || !document.documentElement) return;
    a = a || actualObj.aspecto;
    var tema = a.tema;
    if (tema === "auto") {
      try {
        tema =
          typeof matchMedia !== "undefined" && matchMedia("(prefers-color-scheme: dark)").matches ? "oscuro" : "claro";
      } catch (e) {
        tema = "claro";
      }
    }
    var h = document.documentElement;
    if (tema === "oscuro") h.setAttribute("data-tema", "oscuro");
    else h.removeAttribute("data-tema");
    if (a.fuente && a.fuente !== "estandar") h.setAttribute("data-fuente", a.fuente);
    else h.removeAttribute("data-fuente");
  }
  /** Vista previa en vivo (sin guardar). Pasar null para volver a lo guardado. */
  function vistaPreviaAspecto(a) {
    aplicarAspecto(a || undefined);
  }

  /* ---------- consultas (rápidas: solo leen tablas) ---------- */
  function modulo(clave) {
    var plan = LP.suscripciones && LP.suscripciones.actual();
    return modulosDe[clave] !== false && (!plan || !Array.isArray(plan.modulos) || plan.modulos.indexOf(clave) >= 0);
  }
  function bloqueaSinExistencias() {
    return modulosDe.bloquearSinExistencias === true;
  }
  function vistaPos() {
    return actualObj.vistas.pos;
  }
  /**
   * What tapping a product in the POS list does: "nuevo" (default) opens the quantity chooser first, "tradicional" adds one unit at once.
   * Kept in config.modoToquePos (this device): config.personalizacion only carries what the server's validator accepts, so a company-wide
   * setting needs a migration first.
   */
  function modoToque() {
    var c = LP.datos && LP.datos.config ? LP.datos.config() : null;
    return c && c.modoToquePos === "tradicional" ? "tradicional" : "nuevo";
  }
  /**
   * Vista del chofer. Manda config.personalizacion.vistas.ruta; si la empresa nunca la personalizó pero tiene el config.vistas.ruta
   * de antes (PR #17), se respeta; si no hay ninguno, lo de fábrica. Se devuelve una copia: quien la reciba no altera lo guardado.
   */
  function vistaRuta() {
    var cfg = LP.datos && LP.datos.config ? LP.datos.config() : {},
      pz = cfg && cfg.personalizacion,
      pv = esObj(pz) && esObj(pz.vistas) ? pz.vistas : null;
    if (pv && esObj(pv.ruta)) return normalizarRuta(pv.ruta);
    if (cfg && esObj(cfg.vistas) && esObj(cfg.vistas.ruta)) return normalizarRuta(cfg.vistas.ruta);
    return normalizarRuta(null);
  }
  function tarjetasInicio() {
    return actualObj.vistas.inicio.slice();
  }
  function recibo(campo) {
    return actualObj.recibo[campo] !== false;
  }

  /**
   * Nombre de un concepto del negocio. Sin opciones: singular en minúscula ("cliente").
   *   plural: true → "clientes"; mayus: true → "Cliente" (inicial), "todo" → "CLIENTE";
   *   art: "el" | "un" | "del" → "el cliente", "una tienda", "de la tienda" (concuerda en género y número).
   */
  function voc(clave, o) {
    var f = formas[clave];
    if (!f) return String(clave);
    o = o || {};
    var pl = !!o.plural,
      t = o.mayus === "todo" ? (pl ? f.PP : f.SS) : o.mayus ? (pl ? f.P : f.S) : pl ? f.p : f.s;
    if (!o.art) return t;
    var art;
    if (!esEs()) {
      t = pl ? f.p : f.s;
      art = o.art === "un" ? (pl ? "" : /^[aeiou]/i.test(t) ? "an" : "a") : o.art === "del" ? "of the" : "the";
      var re = art ? art + " " + t : t;
      return o.mayus === true || o.mayus === "todo" ? (o.mayus === "todo" ? re.toUpperCase() : inicial(re)) : re;
    }
    var fem = f.g === "f";
    art =
      o.art === "un"
        ? pl
          ? fem
            ? "unas"
            : "unos"
          : fem
            ? "una"
            : "un"
        : o.art === "del"
          ? pl
            ? fem
              ? "de las"
              : "de los"
            : fem
              ? "de la"
              : "del"
          : pl
            ? fem
              ? "las"
              : "los"
            : fem
              ? "la"
              : "el";
    var r = art + " " + t;
    return o.mayus === true || o.mayus === "todo" ? (o.mayus === "todo" ? r.toUpperCase() : inicial(r)) : r;
  }
  /** "Nuevo cliente" / "Nueva tienda" (el adjetivo concuerda). */
  function nuevo(clave, o) {
    var f = formas[clave];
    o = o || {};
    if (!esEs()) return (o.mayus === false ? "new " : "New ") + voc(clave);
    return (o.mayus === false ? "nuevo" : "Nuevo").replace(/o$/, f && f.g === "f" ? "a" : "o") + " " + voc(clave);
  }
  function conGenero(clave) {
    return formas[clave] ? formas[clave].g : "m";
  }

  aplicarCache();

  return {
    VERSION: VERSION,
    VOCABULARIO: VOCABULARIO,
    MODULOS: MODULOS,
    TARJETAS: TARJETAS,
    VISTAS_POS: VISTAS_POS,
    ORDENES_POS: ORDENES_POS,
    MODOS_RUTA: MODOS_RUTA,
    CAMPOS_RUTA: CAMPOS_RUTA,
    CAMPOS_RECIBO: CAMPOS_RECIBO,
    TEMAS: TEMAS,
    FUENTES: FUENTES,
    FABRICA: FABRICA,
    MAX_PALABRA: MAX_PALABRA,
    TIPOS_CAMPO: TIPOS_CAMPO,
    MAX_CAMPOS: MAX_CAMPOS,
    MAX_ETIQUETA: MAX_ETIQUETA,
    normalizarCampos: normalizarCampos,
    limpiarEtiqueta: limpiarEtiqueta,
    paraServidor: paraServidor,
    campos: function (ent) {
      return actualObj.campos[ent] || [];
    },
    defecto: defecto,
    normalizar: normalizar,
    fusionar: fusionar,
    esDeFabrica: esDeFabrica,
    pluralizar: pluralizar,
    refrescar: refrescar,
    reiniciar: reiniciar,
    actual: function () {
      return actualObj;
    },
    aplicarCache: aplicarCache,
    aplicarAspecto: aplicarAspecto,
    vistaPreviaAspecto: vistaPreviaAspecto,
    modulo: modulo,
    bloqueaSinExistencias: bloqueaSinExistencias,
    vistaPos: vistaPos,
    modoToque: modoToque,
    vistaRuta: vistaRuta,
    normalizarRuta: normalizarRuta,
    tarjetasInicio: tarjetasInicio,
    recibo: recibo,
    voc: voc,
    nuevo: nuevo,
    genero: conGenero,
  };
})();

/** LP.voc("cliente") · LP.voc("cliente", { plural: true, mayus: true }) · LP.voc("ruta", { art: "la" }) — ver LP.pers.voc */
LP.voc = LP.pers.voc;
LP.voc.nuevo = LP.pers.nuevo;
