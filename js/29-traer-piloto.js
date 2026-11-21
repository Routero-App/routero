/* =====================================================================
   29-traer-piloto.js — Traer a esta empresa los datos del piloto (LP.traerPiloto)

   Quien usó la versión del piloto (sin inicio de sesión) tiene sus datos en la base IndexedDB "lapopular" de ese dispositivo
   (catálogo con precios y categorías, clientes con precios especiales, existencias, ventas, cobros, marca) o en un respaldo .json.
   Con inicio de sesión de Routero cada empresa tiene su propia base ("routero-emp-<id>") y nunca abre la del piloto. Esta función
   la lee, SIN modificarla ni borrarla (solo transacciones de lectura), y trae a la empresa actual:
     - catálogo: productos, presentaciones, precios, costos, categorías y referencias de fotos
     - clientes, con sus precios especiales reescritos a los ids nuevos de las presentaciones
     - existencias actuales, como un ajuste de inventario inicial
     - marca, logo y contacto de la empresa (si la persona lo marca)
   Todo entra por las operaciones normales de la cola (js/04-sync-entidad.js): llega al servidor y al resto del equipo.
   Las ventas y cobros del piloto NO se vuelven a crear (el servidor numera los tickets): se ofrece descargarlos (CSV/JSON).

   Ids: cada id de texto del piloto (CL-…, P-…, V-…) se convierte en un UUID DETERMINISTA (tipo v5: SHA-1 de empresa|tipo|id). La
   tabla de correspondencias se guarda en la cola (cola.mapa[empresa].piloto), en la MISMA escritura atómica que cada lote. Así
   repetir la importación, o reanudar una interrumpida, no duplica nada: lo que ya está se omite.
   Lotes: los productos, clientes y existencias se traen por lotes (cada uno se guarda en una sola transacción) cediendo el
   control al navegador entre lote y lote, con progreso y posibilidad de cancelar.
   Nada de este archivo nombra a una empresa: los datos del piloto vienen del dispositivo o del archivo.
   ===================================================================== */
var LP = window.LP = window.LP || {};

LP.traerPiloto = (function () {
  "use strict";
  var BD_PILOTO = "lapopular";                 // nombre técnico heredado de la base del piloto (no cambia: ver CONTRIBUIR.md)
  var PREFIJO_LS = "lapopular:";
  var COLECCIONES = ["config", "clientes", "productos", "ventas", "pagos", "movimientos"];
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var LOTES = { productos: 15, clientes: 50, existencias: 100 };     // el servidor admite hasta 200 líneas por operación de inventario
  var MAX_EXISTENCIA = 1000000;
  var MAX_PRECIOS = 2000;                      // tope de precios especiales por cliente en el servidor
  var MAX_LOGO = 250000;                       // el servidor acepta una marca de hasta 300 000 letras
  var NOTA_EXISTENCIAS = "Existencias iniciales traídas del piloto";
  var corriendo = false;

  function D() { return LP.datos; }
  function pausa(ms) { return new Promise(function (ok) { setTimeout(ok, ms || 0); }); }
  function entero(n) { return Math.round(Number(n) || 0); }
  function texto(v, max) { v = v === undefined || v === null ? "" : String(v); v = v.replace(/\s+/g, " ").trim(); return v.length > max ? v.slice(0, max).trim() : v; }
  function numeroONulo(n) { return n === null || n === undefined || n === "" || isNaN(Number(n)) ? null : Number(n); }
  function error(m, codigo) { var e = new Error(m); if (codigo) e.codigo = codigo; return e; }

  /* ------------------------------------------------------------------
     Ids deterministas (SHA-1 → UUID tipo v5)
     ------------------------------------------------------------------ */
  function sha1hex(s) {
    var b = unescape(encodeURIComponent(String(s))), n = b.length, w = [], i, j;
    for (i = 0; i < n; i++) w[i >> 2] = (w[i >> 2] || 0) | (b.charCodeAt(i) << (24 - (i % 4) * 8));
    w[n >> 2] = (w[n >> 2] || 0) | (0x80 << (24 - (n % 4) * 8));
    var total = (((n + 8) >> 6) + 1) * 16;
    for (i = 0; i < total; i++) if (w[i] === undefined) w[i] = 0;
    w[total - 1] = n * 8;
    var h0 = 0x67452301, h1 = 0xEFCDAB89, h2 = 0x98BADCFE, h3 = 0x10325476, h4 = 0xC3D2E1F0;
    function rol(x, k) { return (x << k) | (x >>> (32 - k)); }
    for (i = 0; i < total; i += 16) {
      var x = w.slice(i, i + 16), a = h0, bb = h1, c = h2, d = h3, e = h4;
      for (j = 16; j < 80; j++) x[j] = rol(x[j - 3] ^ x[j - 8] ^ x[j - 14] ^ x[j - 16], 1);
      for (j = 0; j < 80; j++) {
        var f, k;
        if (j < 20) { f = (bb & c) | (~bb & d); k = 0x5A827999; }
        else if (j < 40) { f = bb ^ c ^ d; k = 0x6ED9EBA1; }
        else if (j < 60) { f = (bb & c) | (bb & d) | (c & d); k = 0x8F1BBCDC; }
        else { f = bb ^ c ^ d; k = 0xCA62C1D6; }
        var t = (rol(a, 5) + f + e + k + x[j]) | 0;
        e = d; d = c; c = rol(bb, 30); bb = a; a = t;
      }
      h0 = (h0 + a) | 0; h1 = (h1 + bb) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0; h4 = (h4 + e) | 0;
    }
    return [h0, h1, h2, h3, h4].map(function (v) { return ("00000000" + (v >>> 0).toString(16)).slice(-8); }).join("");
  }
  /** UUID determinista de (empresa, tipo, id del piloto): la misma entrada da siempre el mismo UUID. */
  function uuidDe(empresaId, tipo, idPiloto) {
    var h = sha1hex("routero-piloto|" + empresaId + "|" + tipo + "|" + idPiloto);
    var variante = ((parseInt(h.slice(16, 18), 16) & 0x3f) | 0x80).toString(16);
    return h.slice(0, 8) + "-" + h.slice(8, 12) + "-5" + h.slice(13, 16) + "-" + variante + h.slice(18, 20) + "-" + h.slice(20, 32);
  }

  /* ------------------------------------------------------------------
     Leer el piloto: base IndexedDB (solo lectura) o archivo de respaldo
     ------------------------------------------------------------------ */
  /** Abre la base del piloto SOLO si existe: si no existe se aborta la creación (nunca deja una base vacía). */
  function abrirPiloto() {
    return new Promise(function (ok) {
      try {
        if (typeof indexedDB === "undefined" || !indexedDB) return ok(null);
        var pet = indexedDB.open(BD_PILOTO), terminado = false;
        function fin(v) { if (!terminado) { terminado = true; ok(v); } }
        pet.onupgradeneeded = function (ev) {
          if (ev.oldVersion === 0) { try { pet.transaction.abort(); } catch (e) { /* nada */ } fin(null); }   // no existía: no se crea
        };
        pet.onsuccess = function () { if (terminado) { try { pet.result.close(); } catch (e) { /* nada */ } } else fin(pet.result); };
        pet.onerror = function () { fin(null); };
        pet.onblocked = function () { fin(null); };
        setTimeout(function () { fin(null); }, 4000);
      } catch (e) { ok(null); }
    });
  }
  function leerClave(bd, clave) {
    return new Promise(function (ok) {
      try {
        var tx = bd.transaction("kv", "readonly"), pet = tx.objectStore("kv").get(clave);
        pet.onsuccess = function () { ok(pet.result); };
        pet.onerror = function () { ok(undefined); };
      } catch (e) { ok(undefined); }
    });
  }
  function enLocalStorage() {
    try {
      if (typeof localStorage === "undefined" || !localStorage.getItem(PREFIJO_LS + "config")) return null;
      var d = {};
      COLECCIONES.forEach(function (c) { var t = localStorage.getItem(PREFIJO_LS + c); d[c] = t ? JSON.parse(t) : undefined; });
      return d;
    } catch (e) { return null; }
  }
  /** Lee los datos del piloto de este dispositivo. Devuelve { origen, config, clientes, productos, ventas, pagos, movimientos } o null si no hay. */
  async function leerDispositivo() {
    var bd = await abrirPiloto(), d = null;
    if (bd) {
      try {
        if (bd.objectStoreNames && bd.objectStoreNames.contains && bd.objectStoreNames.contains("kv")) {
          var vals = await Promise.all(COLECCIONES.map(function (c) { return leerClave(bd, c); }));
          if (vals[0]) { d = {}; COLECCIONES.forEach(function (c, i) { d[c] = vals[i]; }); }
        }
      } finally { try { bd.close(); } catch (e) { /* nada */ } }
    }
    if (!d) d = enLocalStorage();
    if (!d) return null;
    return normalizarOrigen(d, "dispositivo", "");
  }
  /** ¿Hay datos del piloto en este dispositivo? (sin leerlos todos: solo la configuración) */
  async function hayPilotoAqui() {
    try {
      if (typeof indexedDB !== "undefined" && indexedDB && typeof indexedDB.databases === "function") {
        var lista = await indexedDB.databases();
        if (!lista.some(function (x) { return x.name === BD_PILOTO; })) return !!enLocalStorage();
      }
      var bd = await abrirPiloto();
      if (bd) {
        try {
          var ok = bd.objectStoreNames.contains("kv") && !!(await leerClave(bd, "config"));
          if (ok) return true;
        } finally { try { bd.close(); } catch (e) { /* nada */ } }
      }
      return !!enLocalStorage();
    } catch (e) { return false; }
  }
  function normalizarOrigen(d, origen, exportado) {
    var r = { origen: origen, exportado: exportado || "", config: d.config && typeof d.config === "object" ? d.config : {} };
    ["clientes", "productos", "ventas", "pagos", "movimientos"].forEach(function (k) { r[k] = Array.isArray(d[k]) ? d[k] : []; });
    return r;
  }
  /** Respaldo .json (el que descarga Configuración → Respaldo). Lanza un error claro si no sirve. */
  function leerRespaldo(txt) {
    var o;
    try { o = JSON.parse(txt); } catch (e) { throw error("El archivo no es un respaldo válido (no se pudo leer como JSON).", "json"); }
    if (!o || typeof o !== "object" || !o.datos || typeof o.datos !== "object") throw error("El archivo no es un respaldo de Routero (le falta la parte de datos).", "formato");
    var d = o.datos;
    if (!d.config || typeof d.config !== "object" || !Array.isArray(d.productos) || !Array.isArray(d.clientes)) throw error("Al respaldo le faltan partes (configuración, productos o clientes).", "partes");
    return normalizarOrigen(d, "archivo", o.exportado || "");
  }

  /* ------------------------------------------------------------------
     Preparar: limpiar y contar (sin tocar nada)
     ------------------------------------------------------------------ */
  function fotoValida(v, opc, av) {
    if (!v) return "";
    var limpia = LP.fotos && LP.fotos.validar ? LP.fotos.validar(v) : String(v);
    if (!limpia) { av.fotosInvalidas++; return ""; }
    if (window.LP_SIN_FOTOS && LP.fotos && LP.fotos.esRuta && LP.fotos.esRuta(limpia)) { av.fotosSinPaquete++; return ""; }
    return limpia;
  }
  function limpiarVariante(v, vistas, av) {
    if (!v || typeof v !== "object" || v.demo) return null;
    var id = texto(v.id, 200);
    if (!id) { av.sinId++; return null; }
    if (vistas[id]) { av.repetidos++; return null; }
    vistas[id] = true;
    var precio = numeroONulo(v.precio), sinPrecio = !!v.sinPrecio || precio === null || precio < 0;
    var existencias = entero(v.existencias);
    return { id: id, tamano: texto(v.tamano, 120), sabor: texto(v.sabor, 120), sku: texto(v.sku, 120),
      unidades: v.unidades ? entero(v.unidades) : null, oz: numeroONulo(v.oz), precio: sinPrecio ? 0 : entero(precio), sinPrecio: sinPrecio,
      desde: !!v.desde, sugerido: !!v.sugerido, costo: numeroONulo(v.costo) === null || Number(v.costo) < 0 ? null : entero(v.costo),
      minimo: Math.max(0, entero(v.minimo)), activo: v.activo !== false, foto: v.foto, existencias: existencias };
  }
  /**
   * Convierte los datos del piloto en lo que se va a traer, y cuenta. No toca la empresa.
   * opc: { fotos (true), inactivos (false) }
   */
  function preparar(datos, opc) {
    opc = Object.assign({ fotos: true, inactivos: false }, opc || {});
    var av = { fotosInvalidas: 0, fotosSinPaquete: 0, sinNombre: 0, sinId: 0, repetidos: 0, preciosSinPresentacion: 0, preciosInvalidos: 0, preciosDeMas: 0, existenciasFueraDeRango: 0, demo: 0, recortados: 0 };
    var catalogo = [], clientes = [], idsP = {}, idsV = {}, categorias = {};
    (datos.productos || []).forEach(function (p) {
      if (!p || typeof p !== "object") return;
      if (p.demo) { av.demo++; return; }
      var id = texto(p.id, 200), nombre = texto(p.nombre, 200);
      if (!id) { av.sinId++; return; }
      if (!nombre) { av.sinNombre++; return; }
      if (idsP[id]) { av.repetidos++; return; }
      idsP[id] = true;
      var vars = [];
      (Array.isArray(p.variantes) ? p.variantes : []).forEach(function (v) {
        var x = limpiarVariante(v, idsV, av);
        if (!x) return;
        x.foto = opc.fotos ? fotoValida(x.foto, opc, av) : "";
        vars.push(x);
      });
      var categoria = texto(p.categoria, 120) || "General";
      categorias[categoria] = (categorias[categoria] || 0) + 1;
      catalogo.push({ id: id, nombre: nombre, categoria: categoria, aplicaSodaTax: !!p.aplicaSodaTax, notas: texto(p.notas, 300), activo: p.activo !== false,
        foto: opc.fotos ? fotoValida(p.foto, opc, av) : "", fotoUrl: opc.fotos ? fotoValida(p.fotoUrl, opc, av) : "", variantes: vars });
    });
    var nombresVistos = {}, idsC = {};
    (datos.clientes || []).forEach(function (c) {
      if (!c || typeof c !== "object") return;
      if (c.demo) { av.demo++; return; }
      var id = texto(c.id, 200), nombre = texto(c.nombre, 200);
      if (c.especial || id === "CL-0000") return;                          // el cliente de mostrador ya lo trae cada empresa
      if (!id) { av.sinId++; return; }
      if (!nombre) { av.sinNombre++; return; }
      if (idsC[id]) { av.repetidos++; return; }
      idsC[id] = true;
      if (c.estadoCliente === "Inactivo" && !opc.inactivos) return;
      var precios = {};
      Object.keys(c.preciosEspeciales || {}).forEach(function (vid) {
        var n = numeroONulo(c.preciosEspeciales[vid]);
        if (n === null || n < 1 || n > 1e10) { av.preciosInvalidos++; return; }        // el servidor exige de 1 centavo en adelante
        if (!idsV[vid]) { av.preciosSinPresentacion++; return; }
        if (Object.keys(precios).length >= MAX_PRECIOS) { av.preciosDeMas++; return; }
        precios[vid] = entero(n);
      });
      var limpio = Object.assign({}, c, { id: id, nombre: nombre, direccion: texto(c.direccion, 300), telefono: texto(c.telefono, 40) });
      if ((c.direccion && String(c.direccion).length > 300) || (c.telefono && String(c.telefono).length > 40)) av.recortados++;
      delete limpio.preciosEspeciales; delete limpio.demo; delete limpio.remoto; delete limpio.version; delete limpio.choferPreferido;
      clientes.push({ id: id, datos: limpio, precios: precios });
    });
    var inactivosOmitidos = !opc.inactivos ? (datos.clientes || []).filter(function (c) { return c && c.estadoCliente === "Inactivo" && !c.especial && c.id !== "CL-0000" && !c.demo; }).length : 0;
    var variantes = catalogo.reduce(function (t, p) { return t + p.variantes.length; }, 0);
    var conStock = [];
    catalogo.forEach(function (p) { p.variantes.forEach(function (v) {
      if (!v.existencias) return;
      if (Math.abs(v.existencias) > MAX_EXISTENCIA) { av.existenciasFueraDeRango++; return; }
      conStock.push({ productoId: p.id, varianteId: v.id, cajas: v.existencias });
    }); });
    var unidades = conStock.reduce(function (t, s) { return t + s.cajas; }, 0);
    var precios = clientes.reduce(function (t, c) { return t + Object.keys(c.precios).length; }, 0);
    var ventas = (datos.ventas || []).filter(function (v) { return v && !v.demo; }), pagos = (datos.pagos || []).filter(function (p) { return p && !p.demo; });
    return { catalogo: catalogo, clientes: clientes, existencias: conStock, marca: prepararMarca(datos.config, av),
      categorias: Object.keys(categorias), avisos: av, inactivosOmitidos: inactivosOmitidos,
      conteos: { productos: catalogo.length, presentaciones: variantes, categorias: Object.keys(categorias).length, clientes: clientes.length, preciosEspeciales: precios,
                 existencias: conStock.length, unidades: unidades, ventas: ventas.length, pagos: pagos.length,
                 fotos: catalogo.reduce(function (t, p) { return t + (p.foto || p.fotoUrl ? 1 : 0) + p.variantes.filter(function (v) { return v.foto; }).length; }, 0) },
      ventasPiloto: ventas, pagosPiloto: pagos };
  }

  var MARCA_CLAVES = ["nombre", "nombreCorto", "eslogan", "logo", "colorPrincipal", "colorAcento", "telefono", "email", "sitioWeb", "ciudad", "estado", "logoEnRecibo"];
  var LARGO_MARCA = { nombre: 120, nombreCorto: 40, eslogan: 120, telefono: 40, email: 120, sitioWeb: 200, ciudad: 80, estado: 80 };
  /** Marca y contacto que el piloto tenía; null si no hay nada que traer. El logo debe ser una imagen reducida. */
  function prepararMarca(cfg, av) {
    cfg = cfg || {};
    var m = cfg.marca && typeof cfg.marca === "object" ? cfg.marca : {}, e = cfg.empresa && typeof cfg.empresa === "object" ? cfg.empresa : {}, r = {};
    MARCA_CLAVES.forEach(function (k) {
      var v = m[k];
      if (v === undefined || v === null || v === "") return;
      if (k === "logo") {
        if (typeof v === "string" && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+\/]+={0,2}$/.test(v) && v.length <= MAX_LOGO) r.logo = v; else av.logoInvalido = true;
      } else if (k === "colorPrincipal" || k === "colorAcento") { if (/^#[0-9a-f]{6}$/i.test(String(v))) r[k] = String(v); }
      else if (k === "logoEnRecibo") r[k] = !!v;
      else r[k] = texto(v, LARGO_MARCA[k] || 120);
    });
    ["nombre", "telefono", "email"].forEach(function (k) { if (!r[k] && e[k]) r[k] = texto(e[k], LARGO_MARCA[k]); });
    if (!Object.keys(r).length) return null;
    return { marca: r, empresa: { nombre: r.nombre || texto(e.nombre, 120), telefono: r.telefono || texto(e.telefono, 40), email: r.email || texto(e.email, 120) } };
  }

  /* ------------------------------------------------------------------
     La empresa actual y su tabla de correspondencias
     ------------------------------------------------------------------ */
  function sesion() { return LP.login && LP.login.activo && LP.login.sesion ? LP.login.sesion() : null; }
  /** Tabla de correspondencias de esta empresa (en la cola: se guarda en la misma escritura que cada lote). */
  function tabla(empresaId) {
    var mapa = D().cola().mapa, e = mapa[empresaId] = mapa[empresaId] || {}, p = e.piloto = e.piloto || {};
    p.ids = p.ids || {};
    ["productos", "variantes", "clientes"].forEach(function (k) { p.ids[k] = p.ids[k] || {}; });
    p.stock = p.stock || {}; p.corridas = p.corridas || [];
    if (p.pendiente === undefined) p.pendiente = null;
    return p;
  }
  function estado() {
    var s = sesion();
    if (!s || !D().cola()) return null;
    var t = tabla(s.empresaId);
    return { pendiente: t.pendiente, corridas: t.corridas.slice(), traidos: { productos: Object.keys(t.ids.productos).length, presentaciones: Object.keys(t.ids.variantes).length,
             clientes: Object.keys(t.ids.clientes).length, existencias: Object.keys(t.stock).length } };
  }
  function permisos() {
    var puede = function (a) { return !LP.permisos || !LP.permisos.puede || LP.permisos.puede(a); };
    return { catalogo: puede("catalogo:editar"), clientes: puede("clientes:editar"), inventario: puede("inventario:registrar"), empresa: puede("config:empresa") };
  }
  /** Comprobaciones antes de empezar: mensajes claros de lo que falta. */
  function verificar(sel) {
    var s = sesion();
    if (!s || !LP.syncEntidad || !LP.syncEntidad.activo()) throw error("Entre con su cuenta de Routero: traer los datos del piloto solo funciona con una empresa elegida y la sincronización activa.", "sesion");
    var p = permisos();
    if (!p.empresa) throw error("Solo quien configura la empresa puede traer los datos del piloto.", "permiso");
    var faltan = [];
    if (sel.catalogo && !p.catalogo) faltan.push("editar el catálogo");
    if (sel.clientes && !p.clientes) faltan.push("editar clientes");
    if (sel.existencias && !p.inventario) faltan.push("registrar inventario");
    if (faltan.length) throw error("Su perfil no puede " + faltan.join(" ni ") + ": quite esa parte de la lista o pida otro perfil.", "permiso");
    if (D().motor() !== "indexeddb") throw error("Este navegador no permite guardar un volumen grande de datos con seguridad (IndexedDB no está disponible).", "almacen");
    return s;
  }

  /* ------------------------------------------------------------------
     Vista previa: qué se trae y qué ya estaba
     ------------------------------------------------------------------ */
  function normalizarTexto(t) { return LP.util && LP.util.normalizar ? LP.util.normalizar(t) : String(t || "").toLowerCase(); }
  /** Cuenta lo que ya se trajo antes (por la tabla) y lo que ya existe igual en la empresa. No cambia nada. */
  function previa(datos, opc) {
    var plan = preparar(datos, opc), s = sesion(), r = { plan: plan, ya: { productos: 0, presentaciones: 0, clientes: 0, existencias: 0 }, posiblesDuplicados: 0 };
    if (!s || !D().cola()) return r;
    var t = tabla(s.empresaId);
    plan.catalogo.forEach(function (p) {
      var pu = uuidDe(s.empresaId, "productos", p.id);
      if (t.ids.productos[p.id] || D().producto(pu)) r.ya.productos++;
      p.variantes.forEach(function (v) {
        var vu = uuidDe(s.empresaId, "variantes", v.id);
        if (t.ids.variantes[v.id] || D().variante(vu)) r.ya.presentaciones++;
      });
    });
    var porNombre = {};
    D().clientes().forEach(function (c) { if (!c.especial && !c.idPiloto) porNombre[normalizarTexto(c.nombre) + "|" + normalizarTexto(c.direccion)] = true; });
    plan.clientes.forEach(function (c) {
      if (t.ids.clientes[c.id] || D().cliente(uuidDe(s.empresaId, "clientes", c.id))) r.ya.clientes++;
      else if (porNombre[normalizarTexto(c.datos.nombre) + "|" + normalizarTexto(c.datos.direccion)]) r.posiblesDuplicados++;
    });
    plan.existencias.forEach(function (e) {
      var mid = uuidDe(s.empresaId, "movimientos", e.varianteId);
      if (t.stock[e.varianteId] || D().movimientos().some(function (m) { return m.id === mid; })) r.ya.existencias++;
    });
    return r;
  }

  /* ------------------------------------------------------------------
     Importar
     ------------------------------------------------------------------ */
  function nuevoResultado() {
    return { productos: { nuevos: 0, omitidos: 0 }, presentaciones: { nuevas: 0, omitidas: 0 }, clientes: { nuevos: 0, omitidos: 0 }, preciosEspeciales: { nuevos: 0, omitidos: 0 },
      existencias: { nuevas: 0, omitidas: 0, sinPresentacion: 0 }, marca: null, operaciones: 0, lotes: 0, cancelada: false, avisos: [] };
  }
  async function guardarLote(colecciones) {
    await D().guardarLote(colecciones);
    if (D().estado() !== "guardado") throw error("No se pudo guardar en este dispositivo (¿falta espacio?). Lo que ya se trajo quedó guardado: vuelva a intentarlo y continuará donde se quedó.", "guardado");
  }
  function varianteNueva(v, id) {
    var x = { id: id, tamano: v.tamano, sabor: v.sabor, unidades: v.unidades, oz: v.oz, sku: v.sku, precio: v.precio, sinPrecio: v.sinPrecio, desde: v.desde, sugerido: v.sugerido,
              costo: v.costo, existencias: 0, minimo: v.minimo, activo: v.activo, idPiloto: v.id };
    if (v.foto) x.foto = v.foto;
    return x;
  }

  async function pasoCatalogo(ctx) {
    var emp = ctx.emp, t = ctx.t, res = ctx.res, catalogo = ctx.plan.catalogo, cfg = D().config();
    cfg.categorias = cfg.categorias || [];
    for (var i = 0; i < catalogo.length; i += LOTES.productos) {
      if (ctx.cancelar()) { res.cancelada = true; return; }
      var lote = catalogo.slice(i, i + LOTES.productos), tocados = [], nuevos = [], categoriasNuevas = false;
      lote.forEach(function (p) {
        var pu = uuidDe(emp, "productos", p.id), existente = D().producto(pu), hecho = !!t.ids.productos[p.id];
        var objetivo = existente;
        if (!existente && !hecho) {
          objetivo = { id: pu, nombre: p.nombre, categoria: p.categoria, aplicaSodaTax: p.aplicaSodaTax, notas: p.notas, activo: p.activo, variantes: [],
                       idPiloto: p.id, editado: new Date().toISOString() };
          if (p.fotoUrl) objetivo.fotoUrl = p.fotoUrl;
          if (p.foto) objetivo.foto = p.foto;
          res.productos.nuevos++; nuevos.push(objetivo);
        } else res.productos.omitidos++;
        t.ids.productos[p.id] = pu;
        p.variantes.forEach(function (v) {
          var vu = uuidDe(emp, "variantes", v.id);
          if (t.ids.variantes[v.id] || D().variante(vu) || !objetivo) { res.presentaciones.omitidas++; return; }   // ya traída (o su producto se borró a propósito)
          objetivo.variantes.push(varianteNueva(v, vu));
          t.ids.variantes[v.id] = vu; res.presentaciones.nuevas++;
          if (tocados.indexOf(objetivo) < 0) tocados.push(objetivo);
        });
        if (objetivo && nuevos.indexOf(objetivo) >= 0 && tocados.indexOf(objetivo) < 0) tocados.push(objetivo);
        if (objetivo && cfg.categorias.indexOf(objetivo.categoria) < 0) { cfg.categorias.push(objetivo.categoria); categoriasNuevas = true; }
      });
      // las operaciones nacen igual que al guardar un producto a mano (alta del producto y de cada presentación, que espera al producto)
      tocados.forEach(function (p) { LP.syncEntidad.opProducto(p); });
      nuevos.forEach(function (p) { D().productos().push(p); });
      D().invalidar();
      res.lotes++;
      await guardarLote(categoriasNuevas ? ["productos", "config"] : ["productos"]);
      await avanzar(ctx, "catalogo", Math.min(i + LOTES.productos, catalogo.length), catalogo.length);
    }
  }

  /** El servidor valida que cada presentación de un precio especial exista: la operación del cliente espera a las altas de esas presentaciones. */
  function dependerDeVariantes(clienteId, variantes) {
    var ops = D().cola().ops, op = null;
    ops.forEach(function (o) { if (o.entidad === "clientes" && o.id === clienteId && o.estado === "pendiente") op = o; });
    if (!op) return;
    variantes.forEach(function (vid) {
      var alta = null;
      ops.forEach(function (o) { if (o.entidad === "variantes" && o.id === vid) alta = o; });
      if (alta && op.depende_de.indexOf(alta.op_id) < 0) op.depende_de.push(alta.op_id);
    });
    D().colaCambio();
  }
  async function pasoClientes(ctx) {
    var emp = ctx.emp, t = ctx.t, res = ctx.res, lista = ctx.plan.clientes, ahora = new Date().toISOString();
    function remapear(c) {
      var r = {}, omitidos = 0;
      Object.keys(c.precios).forEach(function (vid) {
        var vu = t.ids.variantes[vid] || uuidDe(emp, "variantes", vid);
        if (D().variante(vu)) r[vu] = c.precios[vid]; else omitidos++;
      });
      return { precios: r, omitidos: omitidos };
    }
    for (var i = 0; i < lista.length; i += LOTES.clientes) {
      if (ctx.cancelar()) { res.cancelada = true; return; }
      lista.slice(i, i + LOTES.clientes).forEach(function (c) {
        var cu = uuidDe(emp, "clientes", c.id), existente = D().cliente(cu), rm = remapear(c);
        if (existente || t.ids.clientes[c.id]) {
          // ya traído: solo se completan los precios especiales que le faltaban (por ejemplo si antes no estaba el catálogo); nunca se pisa uno editado
          res.clientes.omitidos++;
          if (existente) {
            existente.preciosEspeciales = existente.preciosEspeciales || {};
            var agrego = false;
            Object.keys(rm.precios).forEach(function (vu) { if (existente.preciosEspeciales[vu] === undefined) { existente.preciosEspeciales[vu] = rm.precios[vu]; agrego = true; res.preciosEspeciales.nuevos++; } });
            if (agrego) { LP.syncEntidad.opCliente(existente, false); dependerDeVariantes(existente.id, Object.keys(rm.precios)); }
          }
          return;
        }
        var cliente = Object.assign({}, c.datos, { id: cu, preciosEspeciales: rm.precios, creado: c.datos.creado || ahora, actualizado: ahora, idPiloto: c.id });
        cliente.estadoCliente = cliente.estadoCliente || "Activo";
        LP.syncEntidad.opCliente(cliente, true);
        dependerDeVariantes(cliente.id, Object.keys(rm.precios));
        D().clientes().push(cliente);
        t.ids.clientes[c.id] = cu;
        res.clientes.nuevos++; res.preciosEspeciales.nuevos += Object.keys(rm.precios).length; res.preciosEspeciales.omitidos += rm.omitidos;
      });
      res.lotes++;
      await guardarLote(["clientes"]);
      await avanzar(ctx, "clientes", Math.min(i + LOTES.clientes, lista.length), lista.length);
    }
  }

  async function pasoExistencias(ctx) {
    var emp = ctx.emp, t = ctx.t, res = ctx.res, lista = ctx.plan.existencias;
    for (var i = 0; i < lista.length; i += LOTES.existencias) {
      if (ctx.cancelar()) { res.cancelada = true; return; }
      var movs = [], conteos = {}, ahora = new Date().toISOString();
      lista.slice(i, i + LOTES.existencias).forEach(function (e) {
        var vu = t.ids.variantes[e.varianteId] || uuidDe(emp, "variantes", e.varianteId), x = D().variante(vu), mid = uuidDe(emp, "movimientos", e.varianteId);
        if (t.stock[e.varianteId] || D().movimientos().some(function (m) { return m.id === mid; })) { res.existencias.omitidas++; return; }
        if (!x) { res.existencias.sinPresentacion++; return; }          // la presentación no está en el catálogo de esta empresa
        var m = { id: mid, fecha: ahora, productoId: x.producto.id, varianteId: vu, tipo: "ajuste", cajas: e.cajas, nota: NOTA_EXISTENCIAS, ref: "", origen: "piloto" };
        x.variante.existencias = (x.variante.existencias || 0) + e.cajas;
        D().movimientos().push(m); conteos[mid] = x.variante.existencias;
        movs.push(m); t.stock[e.varianteId] = mid; res.existencias.nuevas++;
      });
      if (movs.length) LP.syncEntidad.opInventario("ajuste", movs, NOTA_EXISTENCIAS, conteos);
      res.lotes++;
      await guardarLote(["productos", "movimientos"]);
      await avanzar(ctx, "existencias", Math.min(i + LOTES.existencias, lista.length), lista.length);
    }
  }

  async function pasoMarca(ctx) {
    var m = ctx.plan.marca, res = ctx.res;
    if (!m) { res.marca = "sin-datos"; return; }
    if (ctx.cancelar()) { res.cancelada = true; return; }
    var cfg = D().config();
    cfg.marca = Object.assign(cfg.marca || {}, m.marca);
    cfg.empresa = cfg.empresa || {};
    ["nombre", "telefono", "email"].forEach(function (k) { if (m.empresa[k]) cfg.empresa[k] = m.empresa[k]; });
    D().guardarConfig(cfg);
    await guardarLote(["config"]);
    try { if (LP.marca && LP.marca.aplicar) LP.marca.aplicar(); } catch (e) { /* nada */ }
    var cl = LP.login && LP.login.cliente ? LP.login.cliente() : null;
    if (!cl) { res.marca = "solo-local"; res.avisos.push("La marca quedó en este dispositivo: no se pudo guardar para toda la empresa."); return; }
    try {
      var envio = {}; MARCA_CLAVES.forEach(function (k) { if (cfg.marca[k] !== undefined) envio[k] = cfg.marca[k]; });
      var r = await cl.rpc("routero_guardar_marca", { p_empresa: ctx.emp, p_marca: envio });
      if (r && r.error) throw r.error;
      res.marca = "aplicada";
    } catch (e) {
      res.marca = "solo-local";
      res.avisos.push("La marca se aplicó en este dispositivo pero no se pudo guardar para toda la empresa: " + (LP.login && LP.login.msgError ? LP.login.msgError(e) : (e && e.message) || "error") + ". Vuelva a traerla para reintentar.");
    }
  }

  async function avanzar(ctx, fase, hecho, total) {
    var base = ctx.fases[fase];
    ctx.hechos = base.desde + hecho;
    ctx.t.pendiente.hechos = ctx.hechos; D().colaCambio();
    if (ctx.alProgreso) { try { ctx.alProgreso({ fase: fase, hecho: hecho, total: total, hechos: ctx.hechos, totalGeneral: ctx.total }); } catch (e) { /* nada */ } }
    await pausa(0);                       // cede el control: la pantalla se pinta y responde entre lote y lote
  }

  /**
   * Trae los datos a la empresa actual. sel = { catalogo, clientes, existencias, marca } (true/false), opc = { fotos, inactivos },
   * alProgreso({fase, hecho, total, hechos, totalGeneral}), cancelar() → true para parar al terminar el lote en curso.
   * Devuelve el resumen. Se puede repetir o reanudar: lo ya traído se omite.
   */
  async function importar(datos, sel, opc, alProgreso, cancelar) {
    if (corriendo) throw error("Ya hay una importación en curso.", "ocupado");
    sel = sel || {};
    var s = verificar(sel);
    var plan = preparar(datos, opc);
    if (sel.clientes && plan.conteos.preciosEspeciales && !permisos().catalogo) throw error("Los precios especiales de los clientes necesitan el permiso de editar el catálogo, que su perfil no tiene.", "permiso");
    corriendo = true;
    var res = nuevoResultado();
    try {
      var t = tabla(s.empresaId), antes = {};
      D().cola().ops.forEach(function (o) { antes[o.op_id] = true; });
      var fases = { catalogo: { desde: 0 } }, total = 0;
      if (sel.catalogo) { total += plan.catalogo.length; }
      fases.clientes = { desde: total }; if (sel.clientes) total += plan.clientes.length;
      fases.existencias = { desde: total }; if (sel.existencias) total += plan.existencias.length;
      var ctx = { emp: s.empresaId, t: t, res: res, plan: plan, fases: fases, total: total, hechos: 0, alProgreso: alProgreso, cancelar: cancelar || function () { return false; } };
      t.pendiente = { origen: datos.origen || "", exportado: datos.exportado || "", huella: huella(plan), total: total, hechos: 0, inicio: new Date().toISOString(), sel: { catalogo: !!sel.catalogo, clientes: !!sel.clientes, existencias: !!sel.existencias, marca: !!sel.marca } };
      D().colaCambio(); await guardarLote([]);
      if (sel.catalogo) await pasoCatalogo(ctx);
      if (!res.cancelada && sel.clientes) await pasoClientes(ctx);
      if (!res.cancelada && sel.existencias) await pasoExistencias(ctx);
      if (!res.cancelada && sel.marca) await pasoMarca(ctx);
      res.operaciones = D().cola().ops.filter(function (o) { return !antes[o.op_id]; }).length;   // las que ya salieron al servidor no cuentan aquí
      agregarAvisos(res, plan);
      if (res.cancelada) t.pendiente.hechos = ctx.hechos;
      else {
        t.corridas.push({ fecha: new Date().toISOString(), origen: datos.origen || "", productos: res.productos.nuevos, presentaciones: res.presentaciones.nuevas, clientes: res.clientes.nuevos,
                          existencias: res.existencias.nuevas, operaciones: res.operaciones });
        if (t.corridas.length > 20) t.corridas.shift();
        t.pendiente = null;
      }
      D().colaCambio(); await guardarLote([]);
      try { LP.syncEntidad.sincronizar(); } catch (e) { /* se reintenta solo */ }
      return res;
    } finally { corriendo = false; }
  }
  function huella(plan) {
    var ids = plan.catalogo.map(function (p) { return p.id; }).concat(plan.clientes.map(function (c) { return "c" + c.id; }));
    return sha1hex(ids.join("|")).slice(0, 12);
  }
  function agregarAvisos(res, plan) {
    var a = plan.avisos;
    if (a.fotosInvalidas) res.avisos.push(a.fotosInvalidas + " foto(s) no válida(s) o demasiado pesada(s) se dejaron sin foto.");
    if (a.fotosSinPaquete) res.avisos.push(a.fotosSinPaquete + " foto(s) del paquete de la empresa no viajan en esta versión de la app: se dejaron sin foto.");
    if (a.sinNombre) res.avisos.push(a.sinNombre + " registro(s) sin nombre se omitieron.");
    if (a.sinId || a.repetidos) res.avisos.push((a.sinId + a.repetidos) + " registro(s) sin id o repetido(s) se omitieron.");
    if (a.preciosInvalidos) res.avisos.push(a.preciosInvalidos + " precio(s) especial(es) en cero o inválido(s) se omitieron (el servidor pide al menos 1 centavo).");
    if (a.preciosDeMas) res.avisos.push(a.preciosDeMas + " precio(s) especial(es) pasaban del máximo de " + MAX_PRECIOS + " por cliente: se omitieron.");
    if (a.preciosSinPresentacion) res.avisos.push(a.preciosSinPresentacion + " precio(s) especial(es) apuntaban a presentaciones que no están en el catálogo: se omitieron.");
    if (a.existenciasFueraDeRango) res.avisos.push(a.existenciasFueraDeRango + " existencia(s) fuera de rango (más de un millón) se omitieron.");
    if (a.logoInvalido) res.avisos.push("El logo del piloto no es una imagen válida o pesa demasiado: se dejó el actual.");
    if (res.presentaciones.omitidas && !res.presentaciones.nuevas) res.avisos.push("Las presentaciones ya estaban traídas: no se duplicó nada.");
    if (res.existencias.sinPresentacion) res.avisos.push(res.existencias.sinPresentacion + " existencia(s) no se trajeron porque su presentación no está en el catálogo de esta empresa.");
  }

  /* ------------------------------------------------------------------
     Historial del piloto: se descarga, no se vuelve a crear (el servidor numera los tickets)
     ------------------------------------------------------------------ */
  function dinero(c) { return LP.util && LP.util.centavosATexto ? LP.util.centavosATexto(c || 0) : String((c || 0) / 100); }
  function fecha(iso) { try { return LP.util.fechaHora(iso); } catch (e) { return String(iso || ""); } }
  function pagadoPorTicket(pagos) {
    var m = {};
    pagos.forEach(function (p) {
      if (p.anulado) return;
      (p.aplicaciones || []).forEach(function (a) { m[a.ventaId] = (m[a.ventaId] || 0) + (Number(a.monto) || 0); });
    });
    return m;
  }
  /** Texto del archivo: "json" (todo el historial), "ventas" o "pagos" (CSV). */
  function historial(datos, tipo) {
    var ventas = (datos.ventas || []).filter(function (v) { return v && !v.demo; }), pagos = (datos.pagos || []).filter(function (p) { return p && !p.demo; });
    if (tipo === "json") return JSON.stringify({ app: "Routero", tipo: "historial-piloto", exportado: new Date().toISOString(), origen: datos.origen || "", ventas: ventas, pagos: pagos, movimientos: (datos.movimientos || []).filter(function (m) { return m && !m.demo; }) }, null, 1);
    var E = LP.util.escribirCSV;
    if (tipo === "ventas") {
      var pag = pagadoPorTicket(pagos);
      return E([["Tipo", "Ticket", "Fecha", "Cliente", "Dirección", "Vendedor", "Cajas", "Subtotal", "Descuento", "Total", "Pagado", "Estado", "Notas"]].concat(ventas.map(function (v) {
        var cl = v.cliente || {};
        return [v.tipo || "", v.ticket || v.cotizacion || "", fecha(v.fecha), cl.nombre || "", cl.direccion || "", v.vendedor || "",
          (v.lineas || []).reduce(function (t, l) { return t + (Number(l.cajas) || 0); }, 0), dinero(v.subtotal), dinero(v.descuento), dinero(v.total), dinero(pag[v.id]), v.estado || "", v.notas || ""];
      })));
    }
    if (tipo === "pagos") {
      return E([["Recibo", "Fecha", "Cliente", "Monto", "Método", "Referencia", "Tickets", "Nota", "Vendedor", "Anulado"]].concat(pagos.map(function (p) {
        return [p.recibo || "", fecha(p.fecha), (p.cliente || {}).nombre || "", dinero(p.monto), p.metodo || "", p.referencia || "",
          (p.aplicaciones || []).map(function (a) { return a.ticket + ":" + dinero(a.monto); }).join(" "), p.nota || "", p.vendedor || "", p.anulado ? "Sí" : ""];
      })));
    }
    throw error("Tipo de historial desconocido: " + tipo);
  }
  function descargarHistorial(datos, tipo) {
    var nom = "historial-piloto-" + (tipo === "json" ? "completo" : tipo) + "-" + LP.util.hoy() + (tipo === "json" ? ".json" : ".csv");
    return LP.util.descargar(nom, historial(datos, tipo), tipo === "json" ? "application/json" : "text/csv;charset=utf-8");
  }

  /* ------------------------------------------------------------------
     Pantalla: Configuración → Traer datos del piloto  (#/config/traer-piloto)
     ------------------------------------------------------------------ */
  function pantalla(el) {
    var U = LP.util, ui = LP.ui, esc = U.esc, IC = ui.IC;
    var origen = null, sel = { catalogo: true, clientes: true, existencias: true, marca: false }, opc = { fotos: true, inactivos: false }, cancelado = false;
    ui.encabezado("Traer datos del piloto", "Catálogo, clientes y existencias de la versión anterior", '<a class="btn btn-secundario" href="#/config">' + IC.atras + "Volver</a>");
    el.innerHTML = '<div style="max-width:900px"><div id="tp-aviso"></div><div id="tp-origen"></div><div id="tp-previa"></div><div id="tp-avance"></div><div id="tp-fin"></div></div>';
    var $ = function (q) { return el.querySelector(q); };

    function pintarOrigen(hayAqui) {
      var st = estado(), pend = st && st.pendiente;
      $("#tp-aviso").innerHTML = pend ? '<div class="aviso-caja aviso mb" role="status">Quedó una importación a medias (' + pend.hechos + " de " + pend.total + '). Elija otra vez el origen y pulse “Traer datos”: lo que ya se trajo no se repite y continúa donde se quedó.</div>' : "";
      $("#tp-origen").innerHTML = '<div class="tarjeta"><h3>1. ¿De dónde traer los datos?</h3>' +
        '<p class="sub mt-s">Los datos del piloto no se modifican ni se borran: solo se leen. Lo que traiga llegará al servidor y al resto del equipo.</p>' +
        (hayAqui ? '<div class="aviso-caja ok mt" role="status">Se encontraron datos del piloto en este dispositivo.</div><button type="button" class="btn btn-primario mt" id="tp-leer">' + IC.subir + "Leer los datos de este dispositivo</button>" : "") +
        '<label class="btn mt" style="position:relative">' + IC.subir + "Desde un archivo de respaldo (.json)…" +
        '<input type="file" id="tp-archivo" accept=".json,application/json" style="position:absolute;inset:0;opacity:0;cursor:pointer" aria-label="Elegir un archivo de respaldo del piloto"></label>' +
        '<p class="sub mt-s" id="tp-error" role="alert"></p></div>';
      var leer = $("#tp-leer");
      if (leer) leer.onclick = function () {
        leer.disabled = true;
        leerDispositivo().then(function (d) { if (!d) throw error("No se encontraron datos del piloto en este dispositivo."); cargar(d); })
          .catch(function (e) { $("#tp-error").textContent = e.message; }).then(function () { leer.disabled = false; });
      };
      $("#tp-archivo").addEventListener("change", function (ev) {
        var f = ev.target.files && ev.target.files[0]; if (!f) return;
        U.leerArchivo(f).then(function (txt) { cargar(leerRespaldo(txt)); }).catch(function (e) { $("#tp-error").textContent = e.message; });
        ev.target.value = "";
      });
    }
    function cargar(d) { origen = d; $("#tp-error").textContent = ""; $("#tp-fin").innerHTML = ""; pintarPrevia(); }

    function pintarPrevia() {
      var pv = previa(origen, opc), c = pv.plan.conteos, a = pv.plan.avisos, p = permisos(), ya = pv.ya;
      function fila(id, marcada, titulo, detalle, deshabilitada) {
        return '<label class="opcion-grande"><input type="checkbox" id="' + id + '" style="width:22px;height:22px"' + (marcada ? " checked" : "") + (deshabilitada ? " disabled" : "") + '> <span><b>' + esc(titulo) + "</b><span class=\"sub\" style=\"display:block\">" + detalle + "</span></span></label>";
      }
      var yaTexto = function (n, total) { return n ? " · " + n + " de " + total + " ya estaban traídos (se omiten)" : ""; };
      var avisos = [];
      if (a.fotosInvalidas) avisos.push(a.fotosInvalidas + " foto(s) no válida(s) se dejarán sin foto.");
      if (a.fotosSinPaquete) avisos.push(a.fotosSinPaquete + " foto(s) del paquete no viajan en esta versión de la app.");
      if (a.preciosInvalidos) avisos.push(a.preciosInvalidos + " precio(s) especial(es) en cero o inválido(s) se omitirán.");
      if (a.preciosSinPresentacion) avisos.push(a.preciosSinPresentacion + " precio(s) especial(es) apuntan a presentaciones inexistentes: se omitirán.");
      if (a.sinNombre) avisos.push(a.sinNombre + " registro(s) sin nombre se omitirán.");
      if (a.sinId || a.repetidos) avisos.push((a.sinId + a.repetidos) + " registro(s) sin id o repetido(s) se omitirán.");
      if (a.existenciasFueraDeRango) avisos.push(a.existenciasFueraDeRango + " existencia(s) fuera de rango se omitirán.");
      if (a.demo) avisos.push(a.demo + " registro(s) de material de prueba no se traen.");
      if (pv.posiblesDuplicados) avisos.push(pv.posiblesDuplicados + " cliente(s) parecen ya existir en esta empresa (mismo nombre y dirección): se traerán igual; revíselos después.");
      if (!p.catalogo && sel.catalogo) sel.catalogo = false;
      $("#tp-previa").innerHTML = '<div class="tarjeta mt"><h3>2. Vista previa</h3>' +
        '<p class="sub mt-s">Origen: ' + (origen.origen === "archivo" ? "archivo de respaldo" + (origen.exportado ? " del " + esc(U.fechaHora(origen.exportado)) : "") : "este dispositivo") + ". Marque lo que quiere traer.</p>" +
        '<div class="lista-opciones mt">' +
        fila("tp-catalogo", sel.catalogo, "Catálogo", c.productos + " productos · " + c.presentaciones + " presentaciones · " + c.categorias + " categorías (con precios y costos)" + yaTexto(ya.productos, c.productos) + (p.catalogo ? "" : " · su perfil no puede editar el catálogo"), !p.catalogo) +
        fila("tp-fotos", opc.fotos, "Fotos de referencia", c.fotos + " foto(s) (se suben a la empresa al sincronizar)", !p.catalogo || !sel.catalogo) +
        fila("tp-clientes", sel.clientes, "Clientes", c.clientes + " clientes · " + c.preciosEspeciales + " precios especiales" + yaTexto(ya.clientes, c.clientes) + (pv.plan.inactivosOmitidos ? " · " + pv.plan.inactivosOmitidos + " inactivos aparte" : "") + (p.clientes ? "" : " · su perfil no puede editar clientes"), !p.clientes) +
        fila("tp-inactivos", opc.inactivos, "Incluir clientes inactivos", "Los inactivos del piloto llegan marcados como inactivos", !p.clientes || !sel.clientes) +
        fila("tp-existencias", sel.existencias, "Existencias", c.existencias + " presentaciones con existencia (" + c.unidades + " en total), como ajuste de inventario inicial" + yaTexto(ya.existencias, c.existencias) + (p.inventario ? "" : " · su perfil no puede registrar inventario"), !p.inventario) +
        fila("tp-marca", sel.marca, "Marca, logo y contacto de la empresa", pv.plan.marca ? "Nombre, colores, " + (pv.plan.marca.marca.logo ? "logo, " : "") + "teléfono y correo. REEMPLAZA los actuales de la empresa" : "El piloto no tiene marca que traer", !pv.plan.marca) +
        "</div>" + (avisos.length ? '<ul class="mt sub">' + avisos.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>" : "") +
        '<div class="aviso-caja mt"><b>Historial:</b> ' + c.ventas + " ventas y " + c.pagos + " cobros del piloto no se vuelven a crear (el servidor numera los tickets). Descárguelos para guardarlos:" +
        '<div class="grupo-botones mt-s"><button type="button" class="btn btn-chico" data-h="json">' + IC.descargar + 'Historial completo (JSON)</button><button type="button" class="btn btn-chico" data-h="ventas">' + IC.descargar + 'Ventas (CSV)</button><button type="button" class="btn btn-chico" data-h="pagos">' + IC.descargar + "Cobros (CSV)</button></div></div>" +
        '<div class="grupo-botones mt"><button type="button" class="btn btn-primario" id="tp-traer">Traer datos</button></div></div>';
      var ids = { "tp-catalogo": ["sel", "catalogo"], "tp-clientes": ["sel", "clientes"], "tp-existencias": ["sel", "existencias"], "tp-marca": ["sel", "marca"], "tp-fotos": ["opc", "fotos"], "tp-inactivos": ["opc", "inactivos"] };
      Object.keys(ids).forEach(function (id) {
        $("#" + id).addEventListener("change", function (ev) {
          (ids[id][0] === "sel" ? sel : opc)[ids[id][1]] = ev.target.checked;
          if (id === "tp-fotos" || id === "tp-inactivos" || id === "tp-catalogo" || id === "tp-clientes") pintarPrevia();
        });
      });
      ui.al(el, "click", "[data-h]", function (b) { if (!descargarHistorial(origen, b.getAttribute("data-h"))) ui.avisar("No se pudo descargar el archivo en este navegador.", "Historial"); });
      $("#tp-traer").onclick = traer;
    }

    async function traer() {
      if (!sel.catalogo && !sel.clientes && !sel.existencias && !sel.marca) { ui.toast("Marque al menos una parte para traer.", { tipo: "aviso" }); return; }
      $("#tp-error").textContent = "";
      var ok = await ui.confirmar("Se traerán los datos marcados a esta empresa y se enviarán al servidor y a todo el equipo. Es seguro repetirlo: lo que ya se trajo no se duplica.", { titulo: "Traer datos del piloto", textoSi: "Traer datos" });
      if (!ok) return;
      cancelado = false;
      $("#tp-previa").style.display = "none"; $("#tp-origen").style.display = "none"; $("#tp-fin").innerHTML = "";
      $("#tp-avance").innerHTML = '<div class="tarjeta"><h3>Trayendo datos…</h3><p class="sub mt-s" id="tp-texto" role="status" aria-live="polite">Preparando…</p>' +
        '<progress id="tp-barra" max="100" value="0" style="width:100%;height:18px" aria-label="Avance de la importación"></progress>' +
        '<div class="grupo-botones mt"><button type="button" class="btn" id="tp-cancelar">Cancelar</button></div></div>';
      $("#tp-cancelar").onclick = function () { cancelado = true; $("#tp-texto").textContent = "Cancelando al terminar este lote…"; };
      var NOMBRES = { catalogo: "Catálogo", clientes: "Clientes", existencias: "Existencias" };
      try {
        var res = await importar(origen, sel, opc, function (p) {
          var barra = $("#tp-barra"), t = $("#tp-texto");
          if (barra) barra.value = p.totalGeneral ? Math.round(p.hechos * 100 / p.totalGeneral) : 100;
          if (t && !cancelado) t.textContent = NOMBRES[p.fase] + ": " + p.hecho + " de " + p.total;
        }, function () { return cancelado; });
        $("#tp-avance").innerHTML = "";
        $("#tp-fin").innerHTML = resultadoHtml(res);
      } catch (e) {
        $("#tp-avance").innerHTML = "";
        $("#tp-fin").innerHTML = '<div class="tarjeta"><h3>No se pudo terminar</h3><div class="aviso-caja peligro mt" role="alert">' + esc(e.message) + '</div><p class="sub mt-s">Lo que ya se trajo quedó guardado. Vuelva a elegir el origen y pulse “Traer datos”: continúa donde se quedó.</p></div>';
      }
      $("#tp-origen").style.display = ""; pintarOrigen(origen !== null || false); if (origen) cargarSinBorrarFin();
    }
    function cargarSinBorrarFin() { $("#tp-previa").style.display = ""; pintarPrevia(); }
    function resultadoHtml(r) {
      var f = [];
      f.push("<li><b>Catálogo:</b> " + U.plural(r.productos.nuevos, "producto nuevo", "productos nuevos") + ", " + U.plural(r.presentaciones.nuevas, "presentación", "presentaciones") + (r.productos.omitidos ? " (" + r.productos.omitidos + " ya estaban)" : "") + "</li>");
      f.push("<li><b>Clientes:</b> " + U.plural(r.clientes.nuevos, "nuevo", "nuevos") + ", " + U.plural(r.preciosEspeciales.nuevos, "precio especial", "precios especiales") + (r.clientes.omitidos ? " (" + r.clientes.omitidos + " ya estaban)" : "") + "</li>");
      f.push("<li><b>Existencias:</b> " + U.plural(r.existencias.nuevas, "presentación con ajuste inicial", "presentaciones con ajuste inicial") + (r.existencias.omitidas ? " (" + r.existencias.omitidas + " ya estaban)" : "") + "</li>");
      if (r.marca) f.push("<li><b>Marca y contacto:</b> " + (r.marca === "aplicada" ? "guardados para toda la empresa" : r.marca === "solo-local" ? "solo en este dispositivo (ver aviso)" : "el piloto no tenía") + "</li>");
      return '<div class="tarjeta"><h3>' + (r.cancelada ? "Importación cancelada" : "Listo") + '</h3><div class="aviso-caja ' + (r.cancelada ? "aviso" : "ok") + ' mt" role="status">' +
        (r.cancelada ? "Se detuvo al terminar un lote: lo traído hasta ahora quedó guardado. Puede continuar cuando quiera." : "Los datos ya están en esta empresa y se están enviando al servidor (" + r.operaciones + " cambios en cola). Revise el indicador de sincronización.") + "</div>" +
        '<ul class="mt">' + f.join("") + "</ul>" + (r.avisos.length ? '<h4 class="mt">Avisos</h4><ul>' + r.avisos.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>" : "") +
        '<div class="grupo-botones mt"><a class="btn btn-primario" href="#/catalogo">Ver el catálogo</a><a class="btn" href="#/clientes">Ver clientes</a></div></div>';
    }

    pintarOrigen(false);
    hayPilotoAqui().then(function (si) { if (si && !origen && $("#tp-origen")) pintarOrigen(true); });
  }

  /** Tarjeta de Configuración → "Traer datos del piloto": explica y lleva a la pantalla. */
  function tarjeta(el) {
    var esc = LP.util.esc, st = estado(), IC = LP.ui.IC;
    var ultima = st && st.corridas.length ? st.corridas[st.corridas.length - 1] : null;
    el.innerHTML = '<div class="tarjeta-cab"><div><h3>Traer datos del piloto</h3><p class="sub">Si usó la versión anterior (sin cuenta), traiga su catálogo, clientes y existencias a esta empresa. Los datos del piloto no se modifican ni se borran.</p></div></div>' +
      (st && st.pendiente ? '<div class="aviso-caja aviso mb" role="status">Hay una importación a medias (' + st.pendiente.hechos + " de " + st.pendiente.total + "). Puede continuarla.</div>" : "") +
      (ultima ? '<p class="sub mb">Última vez: ' + esc(LP.util.fechaHora(ultima.fecha)) + " · " + ultima.productos + " productos, " + ultima.clientes + " clientes.</p>" : "") +
      '<a class="btn btn-primario" href="#/config/traer-piloto" id="tp-abrir">' + IC.subir + "Traer datos del piloto…</a>";
  }

  return { uuidDe: uuidDe, sha1hex: sha1hex, leerDispositivo: leerDispositivo, hayPilotoAqui: hayPilotoAqui, leerRespaldo: leerRespaldo, preparar: preparar, previa: previa,
    importar: importar, estado: estado, historial: historial, descargarHistorial: descargarHistorial, pantalla: pantalla, tarjeta: tarjeta, LOTES: LOTES };
})();
