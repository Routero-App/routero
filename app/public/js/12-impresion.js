/* =====================================================================
   12-impresion.js — Puente entre las pantallas y LP.recibo (LP.impresion)
   - Arma las líneas de cada documento (venta, pago, hoja de ruta, lista de
     carga, página de prueba) con los datos de LP.datos.
   - Vista previa "papel térmico" con selector 3″ / 4″ y botón Imprimir.
   - Regreso de Star PassPRNT: muestra "Impreso ✓" o el error con Reintentar.
   - Hoja carta (impresora normal) para ruta, carga y faltantes.
   Un "documento" se describe así:
     { tipo:"venta", id } | { tipo:"pago", id } | { tipo:"ruta", fecha, camionId }
     | { tipo:"carga", fecha, camionId } | { tipo:"prueba" }
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.impresion = (function () {
  "use strict";
  var U = LP.util,
    ui = LP.ui,
    D = LP.datos;

  /** Copia de la configuración con el papel elegido (no cambia la guardada). */
  function cfgConPapel(papel) {
    var c = U.clonar(D.config());
    if (papel) c.impresion.papel = String(papel);
    return c;
  }
  /** Print method of this device: "passprnt" | "sistema" (js/12-impresion-sistema.js). */
  function metodoDispositivo() {
    return LP.impresionSistema
      ? LP.impresionSistema.metodo(D.config())
      : D.config().impresion.metodo === "navegador"
        ? "navegador"
        : "passprnt";
  }
  /** Config for the document: PassPRNT keeps the 3″/4″ paper; system printing uses 58 mm / 80 mm / Letter. */
  function cfgDoc(papel, forzar) {
    var metodo = forzar || metodoDispositivo();
    if (metodo === "sistema") {
      var cs = LP.recibo.configSistema(
        D.config(),
        papel && LP.recibo.PAPELES_SISTEMA[papel] ? papel : LP.impresionSistema.papel(D.config())
      );
      cs.impresion.metodo = "sistema";
      return cs;
    }
    var c = cfgConPapel(papel === "4" || papel === "3" ? papel : null);
    c.impresion.metodo = metodo;
    return c;
  }
  function colsDe(cfg) {
    return LP.recibo.columnas(cfg);
  }
  function puntosDe(cfg) {
    var p = cfg.impresion.papel;
    return (cfg.impresion.puntos && cfg.impresion.puntos[p]) || (p === "4" ? 832 : 576);
  }

  /* ---------------- Datos de cada documento ---------------- */

  function ctxVenta(v, cfg) {
    var pagos = D.pagosDeVenta(v.id).map(function (p) {
      var a = p.aplicaciones.filter(function (x) {
        return x.ventaId === v.id;
      })[0];
      var o = { fecha: p.fecha, metodo: p.metodo, referencia: p.referencia, monto: a ? a.monto : p.monto };
      if (p.recibido) o.recibido = p.recibido;
      return o;
    });
    return { config: cfg, pagos: pagos, pagado: D.pagadoVenta(v.id), saldo: D.saldoVenta(v), cols: colsDe(cfg) };
  }

  function datosRuta(fecha, camionId) {
    var cfg = D.config();
    var cam = (cfg.camiones || []).filter(function (c) {
      return c.id === camionId;
    })[0] || { nombre: LP.t("app.r"), capacidad: 0 };
    return {
      fecha: fecha,
      camion: { nombre: cam.nombre, capacidad: cam.capacidad },
      paradas: D.paradas(fecha, camionId).map(function (v, i) {
        var c = D.cliente(v.clienteId) || {};
        var avisos = [c.avisoChofer, c.horaRecibir ? LP.t("imp.1") + " " + c.horaRecibir : "", v.entrega.nota]
          .filter(Boolean)
          .join(" · ");
        return {
          orden: i + 1,
          ticket: v.ticket,
          cliente: LP.t.val(v.cliente.nombre),
          direccion: v.cliente.direccion,
          zona: v.cliente.zona,
          telefono: v.cliente.telefono || c.telefono || "",
          cajas: D.cajasVenta(v),
          cobrar: Math.max(0, D.saldoVenta(v)),
          aviso: avisos,
        };
      }),
    };
  }

  /** Suma de cajas por producto/variante de un camión en un día. */
  function datosCarga(fecha, camionId) {
    var cfg = D.config();
    var cam = (cfg.camiones || []).filter(function (c) {
      return c.id === camionId;
    })[0] || { nombre: LP.t("app.r"), capacidad: 0 };
    var porVar = {},
      orden = [];
    D.paradas(fecha, camionId).forEach(function (v) {
      v.lineas.forEach(function (l) {
        if (!porVar[l.varianteId]) {
          porVar[l.varianteId] = { descripcion: l.descripcion, cajas: 0 };
          orden.push(l.varianteId);
        }
        porVar[l.varianteId].cajas += l.cajas;
      });
    });
    var items = orden
      .map(function (k) {
        return porVar[k];
      })
      .sort(function (a, b) {
        return a.descripcion.localeCompare(b.descripcion);
      });
    return {
      fecha: fecha,
      camion: { nombre: cam.nombre, capacidad: cam.capacidad },
      items: items,
      totalCajas: items.reduce(function (s, x) {
        return s + x.cajas;
      }, 0),
    };
  }

  /** Devuelve { lineas, cfg, titulo } del documento. */
  function preparar(doc, papel, metodo) {
    var cfg = cfgDoc(papel, metodo);
    var cols = colsDe(cfg);
    if (doc.tipo === "venta") {
      var v = D.venta(doc.id);
      if (!v) throw new Error(LP.t("imp.2"));
      return {
        cfg: cfg,
        lineas: LP.recibo.lineasVenta(v, ctxVenta(v, cfg)),
        titulo:
          v.tipo === "cotizacion"
            ? LP.t("imp.3") + " " + (v.cotizacion || "")
            : LP.t("alm.n") + v.ticket + (v.ticketProvisional ? " (provisional)" : ""),
      };
    }
    if (doc.tipo === "pago") {
      var p = D.pago(doc.id);
      if (!p) throw new Error(LP.t("imp.4"));
      var actual = D.saldoCliente(p.clienteId);
      var anterior = p.saldoAnterior !== undefined ? p.saldoAnterior : actual + p.monto;
      var posterior = p.saldoPosterior !== undefined ? p.saldoPosterior : actual;
      var provisionales = {};
      p.aplicaciones.forEach(function (a) {
        var vt = D.venta(a.ventaId);
        if (vt && vt.ticketProvisional) provisionales[a.ventaId] = true;
      });
      return {
        cfg: cfg,
        lineas: LP.recibo.lineasPago(p, {
          config: cfg,
          saldoAnterior: anterior,
          saldoActual: posterior,
          cols: cols,
          ticketsProvisionales: provisionales,
        }),
        titulo: LP.t("imp.5") + " " + p.recibo + (p.reciboProvisional ? " (provisional)" : ""),
      };
    }
    if (doc.tipo === "ruta") {
      return {
        cfg: cfg,
        lineas: LP.recibo.lineasRuta(datosRuta(doc.fecha, doc.camionId), { config: cfg, cols: cols }),
        titulo: LP.t("imp.6") + " " + ui.nombreCamion(doc.camionId),
      };
    }
    if (doc.tipo === "carga") {
      return {
        cfg: cfg,
        lineas: LP.recibo.lineasCarga(datosCarga(doc.fecha, doc.camionId), { config: cfg, cols: cols }),
        titulo: LP.t("imp.7") + " " + ui.nombreCamion(doc.camionId),
      };
    }
    return { cfg: cfg, lineas: LP.recibo.lineasPrueba({ config: cfg, cols: cols }), titulo: LP.t("imp.8") };
  }

  /* ---------------- Imprimir ---------------- */

  function marcaDoc(doc) {
    return [doc.tipo, doc.id || "", doc.fecha || "", doc.camionId || ""].join("~");
  }
  function docDeMarca(m) {
    var p = String(m || "").split("~");
    return { tipo: p[0], id: p[1] || undefined, fecha: p[2] || undefined, camionId: p[3] || "" };
  }
  /** URL de regreso para PassPRNT: la app + qué se imprimió + a qué pantalla volver. */
  function urlRegreso(doc, papel) {
    var base = (LP.nativo && LP.nativo.urlVuelta("imprimir")) || location.href.split("#")[0].split("?")[0]; // en la app nativa: <appId>://imprimir
    return (
      base +
      "?lp_doc=" +
      encodeURIComponent(marcaDoc(doc)) +
      "&lp_papel=" +
      encodeURIComponent(papel || "") +
      "&lp_volver=" +
      encodeURIComponent((location.hash || "#/inicio").replace(/^#/, ""))
    );
  }

  /** Imprime un documento con el método configurado. */
  function imprimir(doc, papel) {
    var x;
    try {
      x = preparar(doc, papel);
    } catch (e) {
      ui.toast(e.message, { tipo: "peligro", titulo: LP.t("imp.9"), grupo: "impresion" });
      return;
    }
    var metodo = x.cfg.impresion.metodo;
    if (metodo === "sistema") {
      imprimirSistema(x);
      return;
    }
    // Dentro de un iframe sin acceso a la ventana de arriba, Star PassPRNT no puede abrirse
    // (y el intento deja el marco bloqueado en algunos navegadores): se ofrece el navegador.
    if (metodo === "passprnt" && enMarcoAislado()) {
      ofrecerNavegador(doc, papel, LP.t("imp.a"));
      return;
    }
    var r;
    try {
      r = LP.recibo.imprimir(x.lineas, x.cfg, {
        back: urlRegreso(doc, x.cfg.impresion.papel),
        alNoAbrio: function (info) {
          ofrecerNavegador(doc, papel, info.mensaje);
        },
      });
    } catch (e) {
      r = { ok: false, error: e.message, sugerirNavegador: metodo === "passprnt" };
    }
    if (r && r.aviso) ui.toast(r.aviso, { tipo: "aviso", ms: 7000 });
    if (!r || !r.ok) {
      if (r && r.sugerirNavegador) ofrecerNavegador(doc, papel, r.error);
      else ui.toast((r && r.error) || LP.t("imp.b"), { tipo: "peligro", titulo: LP.t("imp.9"), grupo: "impresion" });
      return;
    }
    if (metodo === "navegador")
      ui.toast(LP.t("imp.c") + (r.copias > 1 ? " " + LP.t("fx.copiasN", { n: r.copias }) : "") + ".", { tipo: "info" });
    else ui.toast(LP.t("imp.d"), { tipo: "info" });
  }

  /** System printer (AirPrint / Android / browser dialog) for an already prepared document. */
  function imprimirSistema(x) {
    LP.impresionSistema
      .imprimir(x.lineas, x.cfg, x.cfg.impresion.papelSistema, { titulo: x.titulo })
      .then(function (r) {
        if (!r.ok) {
          ui.toast(r.error || LP.t("imp.b"), { tipo: "peligro", titulo: LP.t("imp.9"), grupo: "impresion" });
          return;
        }
        if (r.via === "web")
          ui.toast(LP.t("imp.c") + (r.copias > 1 ? " " + LP.t("fx.copiasN", { n: r.copias }) : "") + ".", {
            tipo: "info",
          });
      });
  }

  /** ¿Corre dentro de un iframe cuya ventana de arriba no se puede tocar? */
  function enMarcoAislado() {
    try {
      if (window.top === window.self) return false;
      void window.top.location.href; // lanza error si es de otro origen
      return false;
    } catch (e) {
      return true;
    }
  }

  /** Si PassPRNT no abrió: ofrece imprimir por el navegador esta vez. */
  function ofrecerNavegador(doc, papel, mensaje) {
    ui.confirmar(mensaje || LP.t("imp.e"), {
      titulo: LP.t("imp.f"),
      textoSi: LP.t("imp.g"),
      textoNo: LP.t("sync.12"),
    }).then(function (si) {
      if (!si) return;
      if (LP.nativo && LP.nativo.activo && LP.impresionSistema) {
        // the hidden-iframe print does nothing in the app's WebView
        imprimirSistema(preparar(doc, null, "sistema"));
        return;
      }
      var x = preparar(doc, papel);
      x.cfg.impresion.metodo = "navegador";
      var r = LP.recibo.imprimir(x.lineas, x.cfg, {});
      if (!r.ok) ui.toast(r.error || LP.t("imp.b"), { tipo: "peligro", titulo: LP.t("imp.9"), grupo: "impresion" });
    });
  }

  /* ---------------- Vista previa ---------------- */
  /**
   * Muestra el documento como papel térmico, con selector 3″/4″ e Imprimir.
   * op = { botones:[{texto, clase, accion}] (extra, a la izquierda de Imprimir), titulo, alCerrar }
   */
  function vistaPrevia(doc, op) {
    op = op || {};
    var sistema = metodoDispositivo() === "sistema";
    var papel = sistema ? LP.impresionSistema.papel(D.config()) : String(D.config().impresion.papel || "3");
    var x0 = preparar(doc, papel);
    // PassPRNT: 3″ / 4″ thermal paper. System printer: 58 mm / 80 mm rolls or US Letter.
    var papeles = sistema
      ? [
          ["58", LP.t("imps.papel.58")],
          ["80", LP.t("imps.papel.80")],
          ["carta", LP.t("imps.papel.carta")],
        ]
      : [
          ["3", LP.t("imp.j")],
          ["4", LP.t("imp.k")],
        ];
    var botones = [{ texto: LP.t("sync.12") }].concat(op.botones || []).concat(
      !LP.pers.modulo("impresion")
        ? []
        : [
            // módulo Impresión apagado (Personalizar): el recibo se ve en pantalla, sin botón de imprimir
            {
              texto: LP.t("imp.h"),
              clase: "btn-primario",
              id: "vp-imprimir",
              accion: function () {
                imprimir(doc, papel);
                return false;
              },
            },
          ]
    );
    var m = ui.modal({
      titulo: op.titulo || x0.titulo,
      tam: "grande",
      alCerrar: op.alCerrar,
      html:
        (op.arribaHtml || "") +
        '<div class="fila-entre mb"><div class="segmentado" role="group" aria-label="' +
        esc(LP.t("imp.i")) +
        '">' +
        papeles
          .map(function (pp) {
            return '<button type="button" data-papel="' + pp[0] + '">' + esc(pp[1]) + "</button>";
          })
          .join("") +
        "</div>" +
        '<span class="sub" id="vp-info"></span></div>' +
        '<div class="vista-recibo"><div class="vista-recibo-cont" id="vp-papel"></div></div>',
      botones: botones,
    });
    function pintar() {
      var x = preparar(doc, papel);
      m.el.querySelectorAll("[data-papel]").forEach(function (b) {
        b.classList.toggle("activo", b.getAttribute("data-papel") === papel);
      });
      var cont = m.el.querySelector("#vp-papel");
      var pts = puntosDe(x.cfg),
        cols = colsDe(x.cfg);
      cont.style.width = Math.min(pts, 760) + "px";
      LP.recibo.vistaPrevia(cont, x.lineas, { puntos: pts, cols: cols });
      m.el.querySelector("#vp-info").textContent =
        cols +
        " " +
        LP.t("imp.l") +
        " " +
        pts +
        " " +
        LP.t("imp.m") +
        " " +
        (x.cfg.impresion.metodo === "passprnt"
          ? "Star PassPRNT"
          : x.cfg.impresion.metodo === "sistema"
            ? LP.t("imps.metodo")
            : LP.t("imp.n"));
      cont.setAttribute("data-cols", cols);
    }
    ui.al(m.el, "click", "[data-papel]", function (b) {
      papel = b.getAttribute("data-papel");
      pintar();
    });
    pintar();
    return m;
  }

  /* ---------------- Regreso desde Star PassPRNT ---------------- */
  /** Se llama al arrancar: si la URL trae el resultado, lo muestra y limpia la dirección. */
  function revisarRegreso() {
    var res = null;
    try {
      res = LP.recibo.resultadoPassPRNT(location.href);
    } catch (e) {
      res = null;
    }
    var q = Object.create(null);
    (location.search || "")
      .replace(/^\?/, "")
      .split("&")
      .forEach(function (kv) {
        if (!kv) return;
        var eq = kv.indexOf("=");
        var rawK = eq >= 0 ? kv.slice(0, eq) : kv;
        var rawV = eq >= 0 ? kv.slice(eq + 1) : "";
        var k = U.decodeURISeguro(rawK);
        if (U.claveSegura(k)) q[k] = U.decodeURISeguro(rawV.replace(/\+/g, " "));
      });
    if (!res && !q.lp_doc) return;
    var base = location.href.split("#")[0].split("?")[0];
    var volverCrudo = q.lp_volver || (location.hash || "#/inicio").replace(/^#/, "").split("&passprnt_")[0];
    var volver = U.rutaHashSegura(volverCrudo);
    try {
      history.replaceState(null, "", base + "#" + volver);
    } catch (e) {
      location.hash = volver;
    }
    if (!res) return;
    if (res.ok) {
      setTimeout(function () {
        ui.toast(LP.t("imp.o"));
      }, 300);
      return;
    }
    var doc = q.lp_doc ? docDeMarca(q.lp_doc) : null;
    setTimeout(function () {
      var caja = document.createElement("div");
      caja.classList.add("aviso-caja", "peligro");
      caja.appendChild(
        ui.iconoSvg(
          [
            ["path", { d: "M12 3l10 18H2z" }],
            ["path", { d: "M12 10v4M12 17.5v.5" }],
          ],
          20
        )
      );
      var sp = document.createElement("span");
      sp.textContent = res.mensaje;
      caja.appendChild(sp);
      ui.modal({
        titulo: LP.t("imp.9"),
        contenido: caja,
        botones: [{ texto: LP.t("sync.12") }].concat(
          doc
            ? [
                {
                  texto: LP.t("imp.p"),
                  clase: "btn-primario",
                  accion: function () {
                    imprimir(doc, q.lp_papel);
                  },
                },
              ]
            : []
        ),
      });
    }, 300);
  }

  /* ---------------- Hoja carta (impresora normal) ---------------- */
  /** Imprime un documento HTML sencillo en hoja carta mediante un iframe oculto. */
  function hojaCarta(titulo, cuerpoHtml) {
    var cfg = D.config();
    var doc =
      '<!DOCTYPE html><html lang="' +
      LP.i18n.idioma() +
      '"><head><meta charset="utf-8"><meta name="format-detection" content="telephone=no"><title>' +
      esc(titulo) +
      "</title>" +
      "<style>@page{size:letter;margin:12mm}body{font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;font-size:12px;color:#000}" +
      "h1{font-size:20px;margin:0 0 4px}p{margin:0 0 8px}table{width:100%;border-collapse:collapse;margin-top:8px}" +
      "th,td{border:1px solid #999;padding:6px;text-align:left;vertical-align:top}th{background:#eee}td.n,th.n{text-align:right;white-space:nowrap}" +
      ".pie{margin-top:16px;font-size:11px;color:#444}</style></head><body>" +
      "<h1>" +
      esc(titulo) +
      "</h1><p>" +
      esc(cfg.empresa.nombre) +
      " · " +
      esc(cfg.empresa.telefono) +
      " " +
      LP.t("imp.q") +
      " " +
      esc(U.fechaHora(new Date().toISOString())) +
      "</p>" +
      cuerpoHtml +
      "</body></html>";
    try {
      var viejo = document.getElementById("lp-carta-iframe");
      if (viejo) viejo.parentNode.removeChild(viejo);
      var fr = document.createElement("iframe");
      fr.id = "lp-carta-iframe";
      fr.setAttribute("aria-hidden", "true");
      fr.style.cssText =
        "position:fixed;right:0;bottom:0;width:800px;height:10px;border:0;opacity:0;pointer-events:none;z-index:-1;";
      document.body.appendChild(fr);
      var d = fr.contentWindow.document;
      d.open();
      d.write(doc);
      d.close();
      setTimeout(function () {
        try {
          fr.contentWindow.focus();
          fr.contentWindow.print();
        } catch (e) {
          ui.toast(LP.t("imp.r"), { tipo: "aviso", titulo: LP.t("pers.s"), grupo: "impresion" });
        }
      }, 100);
      ui.toast(LP.t("imp.s"), { tipo: "info" });
    } catch (e) {
      ui.toast(LP.t("imp.t") + " " + e.message, { tipo: "peligro", titulo: LP.t("pers.s"), grupo: "impresion" });
    }
  }

  /** Hoja de ruta en hoja carta. */
  function rutaCarta(fecha, camionId) {
    var d = datosRuta(fecha, camionId);
    var cuerpo =
      "<p><b>" +
      esc(d.camion.nombre) +
      "</b> · " +
      esc(U.fechaLarga(fecha)) +
      " · " +
      d.paradas.length +
      " " +
      LP.t("imp.u") +
      " " +
      d.paradas.reduce(function (s, p) {
        return s + p.cajas;
      }, 0) +
      " " +
      LP.t("imp.v") +
      " " +
      (d.camion.capacidad || 0) +
      ")</p>" +
      "<table><tr><th>#</th><th>" +
      LP.t("imp.w") +
      "</th><th>" +
      LP.t("imp.x") +
      "</th><th>" +
      LP.t("imp.y") +
      "</th><th class=n>" +
      LP.t("pers.5") +
      "</th><th class=n>" +
      LP.t("imp.z") +
      "</th><th>" +
      LP.t("imp.10") +
      "</th><th>" +
      LP.t("imp.11") +
      "</th></tr>" +
      d.paradas
        .map(function (p) {
          return (
            "<tr><td>" +
            p.orden +
            "</td><td>" +
            esc(p.ticket) +
            "</td><td><b>" +
            esc(p.cliente) +
            "</b><br>" +
            esc(p.direccion) +
            (p.telefono ? "<br>" + esc(p.telefono) : "") +
            "</td><td>" +
            esc(p.zona) +
            "</td><td class=n>" +
            p.cajas +
            "</td><td class=n>" +
            esc(U.dinero(p.cobrar)) +
            "</td><td>" +
            esc(p.aviso) +
            "</td><td style='width:120px'>&nbsp;</td></tr>"
          );
        })
        .join("") +
      "</table>";
    hojaCarta(LP.t("imp.12"), cuerpo);
  }
  function cargaCarta(fecha, camionId) {
    var d = datosCarga(fecha, camionId);
    var cuerpo =
      "<p><b>" +
      esc(d.camion.nombre) +
      "</b> · " +
      esc(U.fechaLarga(fecha)) +
      " " +
      LP.t("imp.13") +
      " " +
      d.totalCajas +
      " " +
      LP.voc("unidad", { plural: true }) +
      "</p>" +
      "<table><tr><th>" +
      LP.t("pers.c") +
      "</th><th class=n>" +
      LP.t("pers.5") +
      "</th><th>" +
      LP.t("imp.14") +
      "</th></tr>" +
      d.items
        .map(function (it) {
          return (
            "<tr><td>" +
            esc(it.descripcion) +
            "</td><td class=n>" +
            it.cajas +
            "</td><td style='width:80px'>&nbsp;</td></tr>"
          );
        })
        .join("") +
      "<tr><th>" +
      LP.t("imp.15") +
      "</th><th class=n>" +
      d.totalCajas +
      "</th><th></th></tr></table>";
    hojaCarta(LP.t("imp.16"), cuerpo);
  }

  return {
    preparar: preparar,
    imprimir: imprimir,
    vistaPrevia: vistaPrevia,
    revisarRegreso: revisarRegreso,
    hojaCarta: hojaCarta,
    rutaCarta: rutaCarta,
    cargaCarta: cargaCarta,
    datosRuta: datosRuta,
    datosCarga: datosCarga,
    ctxVenta: ctxVenta,
  };
})();
