/* =====================================================================
   29-importar.js — Importar clientes y productos desde CSV
   Pasos: 1) elegir archivo (o bajar la plantilla)  2) mapear columnas (se adivinan solas) y elegir qué hacer con los duplicados
          3) vista previa con errores por fila  4) importar por lotes, con progreso y cancelar  5) deshacer la última importación

   Núcleo (sin pantalla, probado en pruebas/prueba_importar.js): LP.importar.ejecutar(def, entrada, aplicar, ctl)
     - Las filas se procesan en lotes de TAM_LOTE (500) cediendo el control con setTimeout entre lotes (como js/29-traer-piloto.js).
     - Los índices de duplicados (Map) se arman UNA vez por corrida; no se recorre la colección por fila.
     - aplicar = false: solo clasifica (vista previa). aplicar = true: además escribe, un lote = UN guardado y UN envío (D.guardarClientes /
       D.guardarProductos llaman a cambiar una sola vez por lote).
     - Cada fila lleva su número de línea FÍSICA del archivo (U.leerCSVDetallado) y, si falla, el motivo.
   Deshacer: cada lote anota en db.meta.importacion los ids creados y los valores anteriores de lo actualizado, en la MISMA escritura que
   el lote. Solo existe la última importación. LP.importar.deshacer() la revierte (borra o desactiva lo creado por la cola normal de
   sincronización y restaura lo actualizado, salvo lo que se editó después).
   ===================================================================== */
(function () {
  "use strict";
  var U = LP.util,
    ui = LP.ui,
    D = LP.datos,
    IC = LP.ui.IC;
  var TAM_LOTE = 500;
  var activa = false; // hay una importación o un deshacer en curso

  function pausa() {
    return new Promise(function (ok) {
      setTimeout(ok, 0);
    });
  }
  function txt(v) {
    return v === undefined || v === null ? "" : String(v).trim();
  }

  /* ------------------------------------------------------------------
     Núcleo
     ------------------------------------------------------------------ */
  /** Una fila: arma el objeto, lo valida, lo clasifica (nuevo / actualizar / omitir / error) y, si aplicar, lo escribe en el lote. */
  function procesarFila(def, cx, celdas, n) {
    var o = Object.create(null),
      mapa = cx.entrada.mapa;
    def.campos.forEach(function (c) {
      if (U.claveSegura(c.k)) o[c.k] = mapa[c.k] >= 0 ? txt(celdas[mapa[c.k]]) : "";
    });
    var r = def.preparar(o, cx.op);
    r.n = n;
    r.celdas = celdas;
    if (r.error) {
      r.accion = "error";
      return r;
    }
    var cl = def.clasificar(r, cx.ind, cx.op);
    r.accion = cl.accion;
    r.dup = cl.dup || "";
    r.destino = cl.destino || "";
    if (r.accion === "nuevo" && r.faltantes && r.faltantes.length) {
      // campos personalizados obligatorios: solo pesan al CREAR
      r.accion = "error";
      r.error = LP.t("campos.err.req", { x: r.faltantes.join(", ") });
      return r;
    }
    (cl.claves || []).forEach(function (k) {
      cx.ind.vistos.add(k);
    });
    if (cx.aplicar && (r.accion === "nuevo" || r.accion === "actualizar")) def.aplicarFila(r, cl, cx);
    return r;
  }

  /**
   * Corre el pipeline por lotes. entrada = { filas, lineas, mapa, modo }  (modo: "omitir" | "actualizar").
   * ctl = { alProgreso(hecho, total), cancelar() → true para parar antes del siguiente lote }.
   * Devuelve { filas: [resultado por fila], cuenta: {nuevo, actualizar, omitir, error}, cancelada, snap }.
   */
  async function ejecutar(def, entrada, aplicar, ctl) {
    ctl = ctl || {};
    var filas = entrada.filas,
      lineas = entrada.lineas || [];
    var cx = {
      entrada: entrada,
      op: { modo: entrada.modo === "actualizar" ? "actualizar" : "omitir", mapa: entrada.mapa },
      aplicar: !!aplicar,
      ind: null,
      lote: null,
      snap: null,
    };
    cx.ind = def.crearIndice(cx.op);
    cx.ind.vistos = new Set();
    if (aplicar)
      cx.snap = {
        id: U.id("IMP-"),
        entidad: def.entidad,
        fecha: new Date().toISOString(),
        modo: cx.op.modo,
        creados: [],
        actualizados: [],
        variantesNuevas: [],
        cuenta: { nuevo: 0, actualizar: 0 },
        parcial: false,
      };
    var res = [],
      cuenta = { nuevo: 0, actualizar: 0, omitir: 0, error: 0 },
      cancelada = false;
    for (var ini = 0; ini < filas.length; ini += TAM_LOTE) {
      if (ctl.cancelar && ctl.cancelar()) {
        cancelada = true;
        break;
      }
      var fin = Math.min(filas.length, ini + TAM_LOTE);
      if (aplicar) cx.lote = def.nuevoLote();
      for (var i = ini; i < fin; i++) {
        var r = procesarFila(def, cx, filas[i], lineas[i] || i + 2);
        cuenta[r.accion]++;
        res.push(r);
      }
      if (aplicar) {
        cx.snap.cuenta = { nuevo: cuenta.nuevo, actualizar: cuenta.actualizar };
        await def.guardarLote(cx.lote, cx.snap, cx);
      }
      if (ctl.alProgreso) ctl.alProgreso(fin, filas.length);
      if (fin < filas.length) await pausa(); // cede el control: la pantalla sigue respondiendo
    }
    if (aplicar) {
      cx.snap.parcial = cancelada;
      cx.snap.cuenta = { nuevo: cuenta.nuevo, actualizar: cuenta.actualizar };
      if (cx.snap.creados.length || cx.snap.actualizados.length || cx.snap.variantesNuevas.length)
        await guardarSnap(cx.snap);
    }
    return { filas: res, cuenta: cuenta, cancelada: cancelada, snap: cx.snap };
  }
  function guardarSnap(snap) {
    D.guardarMeta("importacion", snap);
    return Promise.resolve();
  }

  /** Columna (índice) de cada campo de def por el texto del encabezado o sus alias; -1 si no hay. */
  function mapearColumnas(def, cabecera) {
    var mapa = Object.create(null);
    def.campos.forEach(function (c) {
      if (!U.claveSegura(c.k)) return;
      mapa[c.k] = cabecera.findIndex(function (h) {
        var n = U.normalizar(h);
        return [c.t].concat(c.alias || []).some(function (a) {
          return U.normalizar(a) === n;
        });
      });
    });
    return mapa;
  }

  /* ---------------- Plantilla y archivo de errores ---------------- */
  function plantillaCSV(def) {
    return U.escribirCSV([
      def.campos.map(function (c) {
        return c.t;
      }),
    ]);
  }
  function erroresCSV(cabecera, resultados) {
    var malas = resultados.filter(function (r) {
      return r.accion === "error";
    });
    return U.escribirCSV(
      [cabecera.concat([LP.t("imr.c"), LP.t("imx.motivo")])].concat(
        malas.map(function (r) {
          var celdas = cabecera.map(function (h, i) {
            return r.celdas[i] === undefined ? "" : r.celdas[i];
          });
          return celdas.concat([r.n, r.error]);
        })
      )
    );
  }

  /* ---------------- Deshacer ---------------- */
  function ultima() {
    return D.meta("importacion") || null;
  }
  function puedeDeshacer(entidad) {
    var P = LP.permisos;
    return (
      !P || (P.puede("config:importar") && P.puede(entidad === "clientes" ? "clientes:editar" : "catalogo:editar"))
    );
  }
  /** Revierte la última importación. Devuelve { borrados, desactivados, restaurados, omitidos } o rechaza con un texto. */
  async function deshacer() {
    var snap = ultima();
    if (!snap) throw new Error(LP.t("imx.nada"));
    if (!puedeDeshacer(snap.entidad)) throw new Error(LP.t("imx.sinpermiso"));
    if (activa) throw new Error(LP.t("imx.ocupado"));
    activa = true;
    try {
      var r = snap.entidad === "clientes" ? deshacerClientes(snap) : deshacerProductos(snap);
      D.guardarMeta("importacion", null);
      return r;
    } finally {
      activa = false;
    }
  }
  function restaurar(reg, e) {
    Object.keys(e.antes || {}).forEach(function (k) {
      reg[k] = U.clonar(e.antes[k]);
    });
    (e.sin || []).forEach(function (k) {
      delete reg[k];
    });
  }
  function deshacerClientes(snap) {
    var res = { borrados: 0, desactivados: 0, restaurados: 0, omitidos: 0 },
      lista = [];
    snap.actualizados.forEach(function (e) {
      var c = D.cliente(e.id);
      if (!c) return;
      if (c.actualizado !== e.despues) {
        res.omitidos++;
        return;
      } // se editó después de importar: no se pisa
      restaurar(c, e);
      lista.push(c);
      res.restaurados++;
    });
    if (lista.length) D.guardarClientes(lista);
    var q = D.retirarClientes(snap.creados);
    res.borrados = q.borrados;
    res.desactivados = q.desactivados;
    return res;
  }
  function deshacerProductos(snap) {
    var res = { borrados: 0, desactivados: 0, restaurados: 0, omitidos: 0 },
      lista = [];
    snap.actualizados.forEach(function (e) {
      var p = D.producto(e.id);
      if (!p) return;
      if (p.editado !== e.despues) {
        res.omitidos++;
        return;
      }
      if (e.campos) restaurar(p, e.campos);
      Object.keys(e.v || {}).forEach(function (vid) {
        var v = p.variantes.filter(function (x) {
          return x.id === vid;
        })[0];
        if (v) restaurar(v, e.v[vid]);
      });
      lista.push(p);
      res.restaurados++;
    });
    snap.variantesNuevas.forEach(function (x) {
      // una presentación nueva de un producto que ya existía: se desactiva
      var p = D.producto(x.p),
        v =
          p &&
          p.variantes.filter(function (y) {
            return y.id === x.v;
          })[0];
      if (v && v.activo !== false) {
        v.activo = false;
        if (lista.indexOf(p) < 0) lista.push(p);
        res.desactivados++;
      }
    });
    if (lista.length) D.guardarProductos(lista);
    var q = D.retirarProductos(snap.creados);
    res.borrados = q.borrados;
    res.desactivados += q.desactivados;
    return res;
  }

  /* ------------------------------------------------------------------
     Pantalla genérica de importación.
     def = { entidad, titulo, sub, campos:[{k, t, alias:[...], oblig}], volver, ayuda, nombreArchivo,
             preparar(filaObj, op) → {obj, resumen, error, dado, faltantes},
             crearIndice(op), clasificar(r, ind, op) → {accion, dup, destino, claves}, nuevoLote(), aplicarFila(r, cl, cx), guardarLote(lote, snap, cx) }
     ------------------------------------------------------------------ */
  function importador(el, def) {
    ui.encabezado(
      def.titulo,
      def.sub,
      '<a class="btn btn-secundario" href="' + def.volver + '">' + IC.atras + LP.t("login.12") + "</a>"
    );
    var filas = null,
      lineas = [],
      cabecera = [],
      mapa = {},
      corrida = 0,
      cancelar = false,
      ultimosResultados = null;
    el.innerHTML =
      '<div style="max-width:1000px"><div id="im-ultima"></div><div class="tarjeta"><h3>' +
      LP.t("imr.1") +
      '</h3><p class="sub mt-s">' +
      esc(def.ayuda) +
      "</p>" +
      '<div class="fila mt" style="align-items:center;flex-wrap:wrap;gap:8px"><label class="btn btn-primario" style="position:relative">' +
      IC.subir +
      LP.t("imr.2") +
      '<input type="file" id="im-archivo" accept=".csv,text/csv,.txt" style="position:absolute;inset:0;opacity:0;cursor:pointer"></label>' +
      '<button type="button" class="btn" id="im-plantilla">' +
      LP.t("imx.plantilla") +
      "</button>" +
      '<span class="sub" id="im-nombre"></span></div><div id="im-aviso"></div></div><div id="im-paso2"></div><div id="im-paso3"></div></div>';
    var $ = function (s) {
      return el.querySelector(s);
    };
    function viva() {
      return el.isConnected;
    }

    $("#im-plantilla").onclick = function () {
      U.descargar("routero-template-" + def.entidad + ".csv", plantillaCSV(def), "text/csv;charset=utf-8");
    };

    /* ---- última importación (deshacer) ---- */
    function pintarUltima() {
      var s = ultima(),
        z = $("#im-ultima");
      if (!z) return;
      if (!s || s.entidad !== def.entidad || !puedeDeshacer(s.entidad)) {
        z.innerHTML = "";
        return;
      }
      z.innerHTML =
        '<div class="tarjeta mb"><h3>' +
        LP.t("imx.ult") +
        '</h3><p class="sub mt-s">' +
        esc(LP.t("imx.ultd", { f: U.fechaHora(s.fecha), n: s.cuenta.nuevo, u: s.cuenta.actualizar })) +
        "</p>" +
        '<div class="fila mt"><button type="button" class="btn btn-peligro" id="im-deshacer">' +
        LP.t("imx.deshacer") +
        "</button></div></div>";
      $("#im-deshacer").onclick = function () {
        ui.confirmar(LP.t("imx.dconf", { n: s.creados.length, u: s.actualizados.length }), {
          titulo: LP.t("imx.deshacer"),
          textoSi: LP.t("imx.deshacer"),
          peligro: true,
        }).then(function (si) {
          if (si) deshacerConAviso();
        });
      };
    }
    function deshacerConAviso() {
      return deshacer().then(
        function (r) {
          ui.toast(resumenDeshacer(r), { ms: 8000 });
          if (viva()) {
            var rc = $("#im-resultado");
            if (rc && rc.parentNode) rc.parentNode.innerHTML = "";
            pintarUltima();
          } // la tarjeta de resultado de esa importación ya no es cierta: se quita
          if (ui.refrescar) ui.refrescar();
        },
        function (e) {
          ui.toast((e && e.message) || String(e), { tipo: "peligro", titulo: LP.t("imx.deshacer"), grupo: "importar" });
        }
      );
    }
    pintarUltima();

    function mostrarAvisoCSV(texto) {
      var cont = $("#im-aviso");
      if (!cont) return;
      cont.textContent = "";
      if (!texto) return;
      var box = document.createElement("div");
      box.classList.add("aviso-caja", "aviso", "mt");
      box.setAttribute("role", "alert");
      box.textContent = texto;
      cont.appendChild(box);
    }

    $("#im-archivo").addEventListener("change", function (ev) {
      var f = ev.target.files && ev.target.files[0];
      if (!f || activa) return;
      $("#im-nombre").textContent = f.name;
      mostrarAvisoCSV("");
      if (f.size > U.MAX_CSV_BYTES) {
        filas = null;
        corrida++;
        $("#im-paso2").textContent = "";
        $("#im-paso3").textContent = "";
        mostrarAvisoCSV(LP.t("imx.pesoMax", { mb: Math.round(U.MAX_CSV_BYTES / (1024 * 1024)) }));
        return;
      }
      U.leerArchivo(f).then(function (texto) {
        var csv = U.leerCSVDetallado(texto);
        filas = null;
        corrida++;
        $("#im-paso2").textContent = "";
        $("#im-paso3").textContent = "";
        if (csv.error) {
          mostrarAvisoCSV(LP.t("imx.comilla", { n: csv.error.linea }));
          return;
        }
        if (csv.filas.length < 2) {
          ui.toast(LP.t("imr.3"), { tipo: "aviso", titulo: LP.t("cfg.41"), grupo: "importar" });
          return;
        }
        if (csv.filas[0].length > U.MAX_CSV_COLS) {
          mostrarAvisoCSV(LP.t("imx.colsMax", { n: U.MAX_CSV_COLS }));
          return;
        }
        if (csv.filas.length - 1 > U.MAX_CSV_FILAS) {
          mostrarAvisoCSV(LP.t("imx.filasMax", { n: U.MAX_CSV_FILAS }));
          return;
        }
        cabecera = csv.filas[0].map(function (h) {
          return h.trim();
        });
        filas = csv.filas.slice(1);
        lineas = csv.lineas.slice(1);
        adivinar();
        pintarMapa();
        pintarVista();
      });
    });
    function adivinar() {
      mapa = mapearColumnas(def, cabecera);
    }
    function pintarMapa() {
      $("#im-paso2").innerHTML =
        '<div class="tarjeta"><h3>' +
        LP.t("imr.4") +
        '</h3><p class="sub mt-s">' +
        LP.t("imr.5") +
        '</p><div class="rejilla r3 mt">' +
        def.campos
          .map(function (c) {
            return (
              '<div class="campo"><label for="map-' +
              c.k +
              '"' +
              (c.oblig ? ' class="obligatorio"' : "") +
              ">" +
              esc(c.t) +
              '</label><select id="map-' +
              c.k +
              '" data-k="' +
              c.k +
              '">' +
              '<option value="-1">' +
              LP.t("imr.6") +
              "</option>" +
              cabecera
                .map(function (h, i) {
                  return (
                    '<option value="' +
                    i +
                    '"' +
                    (mapa[c.k] === i ? " selected" : "") +
                    ">" +
                    esc(h || LP.t("imr.7") + " " + (i + 1)) +
                    "</option>"
                  );
                })
                .join("") +
              "</select></div>"
            );
          })
          .join("") +
        '</div><div class="campo mt"><label for="im-modo">' +
        LP.t("imx.modo") +
        '</label><select id="im-modo" data-opcion="modo">' +
        '<option value="omitir">' +
        LP.t("imx.modo.omitir") +
        '</option><option value="actualizar">' +
        LP.t("imx.modo.actualizar") +
        "</option></select></div>" +
        (def.opcionesHtml || "") +
        "</div>";
      $("#im-paso2").addEventListener("change", function (ev) {
        var k = ev.target.getAttribute("data-k");
        if (k) {
          mapa[k] = +ev.target.value;
        }
        if (!activa) pintarVista();
      });
    }
    function opciones() {
      var o = Object.create(null);
      el.querySelectorAll("[data-opcion]").forEach(function (x) {
        var k = x.getAttribute("data-opcion");
        if (U.claveSegura(k)) o[k] = x.type === "checkbox" ? x.checked : x.value;
      });
      return o;
    }
    function entrada() {
      return { filas: filas, lineas: lineas, mapa: mapa, modo: opciones().modo };
    }
    function progresoHtml(titulo, conCancelar) {
      return (
        '<div class="tarjeta" role="status" aria-live="polite"><h3 id="im-pt">' +
        esc(titulo) +
        '</h3><progress id="im-prog" max="100" value="0" style="width:100%" aria-label="' +
        esc(titulo) +
        '"></progress>' +
        '<p class="sub mt-s" id="im-pn"></p>' +
        (conCancelar
          ? '<div class="grupo-botones mt"><button type="button" class="btn" id="im-cancelar">' +
            LP.t("app.a") +
            "</button></div>"
          : "") +
        "</div>"
      );
    }
    function alProgreso(h, t) {
      if (!viva()) return;
      var b = $("#im-prog"),
        n = $("#im-pn");
      if (b) {
        b.max = t;
        b.value = h;
      }
      if (n) n.textContent = LP.t("fx.nDe", { n: h, total: t });
    }

    /* ---- vista previa (clasifica por lotes; si cambia el mapeo a media corrida, la anterior se descarta) ---- */
    function pintarVista() {
      var faltan = def.campos.filter(function (c) {
        return c.oblig && !(mapa[c.k] >= 0);
      });
      var p3 = $("#im-paso3");
      if (faltan.length) {
        corrida++;
        p3.innerHTML =
          '<div class="tarjeta"><div class="aviso-caja aviso">' +
          LP.t("imr.8") +
          " " +
          esc(
            faltan
              .map(function (c) {
                return c.t;
              })
              .join(", ")
          ) +
          "</div></div>";
        return;
      }
      var mi = ++corrida;
      if (filas.length > TAM_LOTE) p3.innerHTML = progresoHtml(LP.t("imx.analizando"), false);
      ejecutar(def, entrada(), false, {
        alProgreso: alProgreso,
        cancelar: function () {
          return mi !== corrida || !viva();
        },
      }).then(function (r) {
        if (mi !== corrida || !viva()) return;
        ultimosResultados = r.filas;
        pintarResultados(r);
      });
    }
    function pintarResultados(r) {
      var lista = r.filas,
        c = r.cuenta,
        p3 = $("#im-paso3"),
        hacer = c.nuevo + c.actualizar;
      p3.innerHTML =
        '<div class="tarjeta"><h3>' +
        LP.t("imr.9") +
        '</h3><div class="fila mt-s" style="flex-wrap:wrap">' +
        ui.insignia(c.nuevo + " " + LP.t("pl.nuevos"), "ok") +
        (opciones().modo === "actualizar" ? ui.insignia(c.actualizar + " " + LP.t("imx.nact"), "info") : "") +
        ui.insignia(c.omitir + " " + LP.t("imr.a"), "aviso") +
        ui.insignia(c.error + " " + LP.t("imr.b"), "peligro") +
        "</div>" +
        '<div class="tabla-env mt"><table class="tabla"><thead><tr><th>' +
        LP.t("imr.c") +
        "</th><th>" +
        LP.t("imr.d") +
        "</th><th>" +
        LP.t("imr.e") +
        "</th></tr></thead><tbody>" +
        lista
          .slice(0, 200)
          .map(function (x) {
            return (
              '<tr><td class="num">' +
              x.n +
              "</td><td>" +
              esc(x.resumen || "") +
              "</td><td>" +
              (x.accion === "error"
                ? ui.insignia(x.error, "peligro")
                : x.accion === "omitir"
                  ? ui.insignia(LP.t("imr.f") + " " + x.dup, "aviso")
                  : x.accion === "actualizar"
                    ? ui.insignia(LP.t("imx.upd") + " " + x.destino, "info")
                    : ui.insignia(LP.t.val("Nuevo"), "ok")) +
              "</td></tr>"
            );
          })
          .join("") +
        "</tbody></table></div>" +
        (lista.length > 200
          ? '<p class="sub mt-s">' + LP.t("imr.g") + " " + lista.length + " " + LP.t("imr.14") + "</p>"
          : "") +
        '<div class="fila mt" style="justify-content:flex-end;flex-wrap:wrap;gap:8px">' +
        (c.error ? '<button type="button" class="btn" id="im-errores">' + LP.t("imx.errores") + "</button>" : "") +
        '<button type="button" class="btn btn-primario btn-grande" id="im-importar"' +
        (hacer ? "" : " disabled") +
        ">" +
        LP.t("cfg.41") +
        " " +
        hacer +
        "</button></div></div>";
      if (c.error)
        $("#im-errores").onclick = function () {
          descargarErrores(lista);
        };
      $("#im-importar").onclick = function () {
        if (activa) return;
        var previa = ultima(),
          aviso = previa ? " " + LP.t("imx.reemplaza") : "";
        ui.confirmar(LP.t("imx.conf", { n: c.nuevo, u: c.actualizar }) + aviso, {
          titulo: LP.t("cfg.41"),
          textoSi: LP.t("cfg.41"),
        }).then(function (si) {
          if (si) importarAhora();
        });
      };
    }
    function descargarErrores(lista) {
      U.descargar("routero-errors-" + def.entidad + ".csv", erroresCSV(cabecera, lista), "text/csv;charset=utf-8");
    }

    /* ---- importar ---- */
    async function importarAhora() {
      activa = true;
      cancelar = false;
      corrida++;
      $("#im-paso3").innerHTML = progresoHtml(LP.t("imx.importando"), true);
      $("#im-cancelar").onclick = function () {
        cancelar = true;
        $("#im-pn").textContent = LP.t("imx.cancelando");
        $("#im-cancelar").disabled = true;
      };
      $("#im-archivo").disabled = true;
      var r = null,
        fallo = null;
      try {
        r = await ejecutar(def, entrada(), true, {
          alProgreso: alProgreso,
          cancelar: function () {
            return cancelar;
          },
        });
      } catch (e) {
        fallo = e;
      }
      activa = false;
      if (viva()) $("#im-archivo").disabled = false;
      if (fallo) {
        ui.toast(String((fallo && fallo.message) || fallo), {
          tipo: "peligro",
          titulo: LP.t("cfg.41"),
          grupo: "importar",
        });
        if (viva()) {
          pintarUltima();
          pintarVista();
        }
        return;
      }
      var texto =
        (r.cancelada ? LP.t("imx.cancelada") + " " : "") +
        LP.t("imx.res", { n: r.cuenta.nuevo, u: r.cuenta.actualizar, d: r.cuenta.omitir, e: r.cuenta.error });
      var hayCambios = r.cuenta.nuevo + r.cuenta.actualizar > 0;
      if (!r.cancelada && !r.cuenta.error && viva()) {
        // todo bien: vuelve a la lista con el aviso (y Deshacer)
        ui.toast(texto, {
          ms: 10000,
          deshacer: hayCambios
            ? function () {
                deshacerConAviso();
              }
            : null,
        });
        ui.ir(def.volver.replace(/^#\//, ""));
        return;
      }
      if (!viva()) {
        ui.toast(texto, {
          ms: 10000,
          deshacer: hayCambios
            ? function () {
                deshacerConAviso();
              }
            : null,
        });
        return;
      }
      $("#im-paso3").innerHTML =
        '<div class="tarjeta" id="im-resultado"><div class="aviso-caja ' +
        (r.cancelada || r.cuenta.error ? "aviso" : "ok") +
        '" role="status">' +
        esc(texto) +
        "</div>" +
        '<div class="fila mt" style="flex-wrap:wrap;gap:8px">' +
        (r.cuenta.error
          ? '<button type="button" class="btn" id="im-errores">' + LP.t("imx.errores") + "</button>"
          : "") +
        '<a class="btn btn-primario" id="im-ver" href="' +
        def.volver +
        '">' +
        LP.t("imx.ver") +
        "</a></div></div>";
      if (r.cuenta.error)
        $("#im-errores").onclick = function () {
          descargarErrores(r.filas);
        };
      pintarUltima();
    }
  }
  function resumenDeshacer(r) {
    return LP.t("imx.dres", { b: r.borrados, d: r.desactivados, r: r.restaurados, o: r.omitidos });
  }

  /* ---------------- Clientes ---------------- */
  // un valor de datos en español ("Semanal") se reconoce escrito en cualquier idioma (val.<valor> en cada diccionario)
  function coincideValor(valor, texto, exacto) {
    var q = U.normalizar(texto);
    return [valor].concat(LP.i18n.variantes("val." + U.slug(valor).replace(/-/g, "_"))).some(function (x) {
      var n = U.normalizar(x);
      return exacto ? n === q : q.indexOf(n) >= 0;
    });
  }
  var DIAS = {
    lunes: 1,
    lun: 1,
    martes: 2,
    mar: 2,
    miercoles: 3,
    mie: 3,
    jueves: 4,
    jue: 4,
    viernes: 5,
    vie: 5,
    monday: 1,
    mon: 1,
    tuesday: 2,
    tue: 2,
    wednesday: 3,
    wed: 3,
    thursday: 4,
    thu: 4,
    friday: 5,
    fri: 5,
  };
  function claveCliente(c) {
    return U.normalizar(c.nombre) + "|" + U.normalizar(c.direccion);
  }
  function clientes(el) {
    importador(el, defClientes());
  }
  function defClientes() {
    var cfg = D.config();
    return {
      entidad: "clientes",
      titulo: LP.t("cfg.41") + " " + LP.voc("cliente", { plural: true }),
      sub: LP.t("imr.j") + " " + LP.voc("cliente", { plural: true }) + " " + LP.t("imr.k"),
      volver: "#/clientes",
      ayuda: LP.t("imr.l"),
      campos: [
        { k: "nombre", t: LP.t("cli.g"), alias: ["Cliente", "Negocio", "Compañía"], oblig: true },
        { k: "direccion", t: LP.t("cli.p"), alias: ["Direccion", "Address"] },
        { k: "telefono", t: LP.t("pers.1k"), alias: ["Telefono", "Tel", "Phone"] },
        { k: "cp", t: "CP", alias: ["Código postal", "Zip"] },
        { k: "zona", t: LP.t("imp.y"), alias: ["Ruta"] },
        { k: "ultimo", t: LP.t("imr.m"), alias: ["Ultimo pedido"] },
        { k: "diasSin", t: LP.t("imr.n"), alias: ["Dias sin pedir"] },
        { k: "diaFijo", t: LP.t("imr.o"), alias: ["Dia fijo", "Días fijos"] },
        { k: "estado", t: LP.t("asis.f") },
        { k: "frecuencia", t: LP.t("cli.23") },
        { k: "horaLlamar", t: LP.t("cli.m") },
        { k: "formaContacto", t: LP.t("cli.l") },
        { k: "contacto", t: LP.t("cli.e"), alias: ["Persona de contacto"] },
        { k: "email", t: LP.t("login.s"), alias: ["Email"] },
        { k: "notas", t: LP.t("pos.u") },
      ].concat(LP.campos.camposImportar("clientes")), // campos personalizados: se mapean por el encabezado (su etiqueta)
      preparar: function (o) {
        if (!o.nombre) return { error: LP.t("imr.p"), resumen: o.direccion };
        var c = LP.clientesUI.clienteVacio(),
          dado = [];
        function dar(campo, hay) {
          if (hay) dado.push(campo);
        }
        c.nombre = o.nombre;
        c.direccion = o.direccion;
        c.telefono = U.formatoTelefono(o.telefono);
        dar("telefono", o.telefono);
        c.cp = /^\d{5}/.test(o.cp) ? o.cp.slice(0, 5) : "";
        dar("cp", c.cp);
        var zona = cfg.zonas.filter(function (z) {
          return U.normalizar(z) === U.normalizar(o.zona);
        })[0];
        c.zona = zona || o.zona;
        dar("zona", o.zona);
        c.diasFijos = U.normalizar(o.diaFijo)
          .split(/[^a-z]+/)
          .map(function (d) {
            return DIAS[d];
          })
          .filter(Boolean);
        dar("diasFijos", c.diasFijos.length);
        var est = ["Activo", "Nuevo", "En Pausa", "Inactivo"].filter(function (e) {
          return coincideValor(e, o.estado, true);
        })[0];
        c.estadoCliente = est || "Activo";
        dar("estadoCliente", est);
        var fr = ["Semanal", "Dos veces por semana", "Cada dos semanas", "Cada tres semanas"].filter(function (e) {
          return coincideValor(e, o.frecuencia, true);
        })[0];
        if (fr) c.frecuencia = fr;
        dar("frecuencia", fr);
        c.horaLlamar = o.horaLlamar;
        dar("horaLlamar", o.horaLlamar);
        var fc = ["Llamada", "WhatsApp", "Mensaje"].filter(function (e) {
          return coincideValor(e, o.formaContacto, false);
        })[0];
        if (fc) c.formaContacto = fc;
        dar("formaContacto", fc);
        c.contacto = o.contacto;
        dar("contacto", o.contacto);
        c.email = o.email;
        dar("email", o.email);
        c.notas = [
          o.notas,
          o.ultimo ? LP.t("imr.q") + " " + o.ultimo : "",
          o.diasSin ? LP.t("imr.r") + " " + o.diasSin : "",
        ]
          .filter(Boolean)
          .join(" · ");
        dar("notas", c.notas);
        if (!c.direccion && !c.telefono) return { error: LP.t("imr.s"), resumen: c.nombre };
        var cp = LP.campos.desdeTexto("clientes", o);
        if (cp.error) return { error: LP.t("campos.err.import", { x: cp.error }), resumen: c.nombre };
        if (Object.keys(cp.valores).length) {
          c.campos = cp.valores;
          dar("campos", true);
        }
        return {
          obj: c,
          dado: dado,
          faltantes: cp.faltantes,
          resumen: c.nombre + " · " + [c.direccion, c.zona, c.telefono].filter(Boolean).join(" · "),
        };
      },
      /* Índice de duplicados: UN Map por corrida (nombre|dirección normalizados → cliente existente). */
      crearIndice: function () {
        var m = new Map();
        D.clientes().forEach(function (x) {
          var k = claveCliente(x);
          if (!m.has(k)) m.set(k, x);
        });
        return { mapa: m };
      },
      clasificar: function (r, ind, op) {
        var k = claveCliente(r.obj),
          ex = ind.mapa.get(k);
        if (ex && op.modo !== "actualizar") return { accion: "omitir", dup: ex.nombre + " (" + ex.id + ")" };
        if (ind.vistos.has(k)) return { accion: "omitir", dup: LP.t("imr.t") };
        if (ex) return { accion: "actualizar", ex: ex, destino: ex.nombre + " (" + ex.id + ")", claves: [k] };
        return { accion: "nuevo", claves: [k] };
      },
      nuevoLote: function () {
        return { nuevos: [], actualizados: [] };
      },
      aplicarFila: function (r, cl, cx) {
        if (r.accion === "nuevo") {
          cx.lote.nuevos.push(r.obj);
          return;
        }
        var ex = cl.ex,
          antes = {},
          sin = [];
        r.dado.forEach(function (k) {
          if (k in ex) antes[k] = U.clonar(ex[k]);
          else sin.push(k);
          ex[k] = k === "campos" ? Object.assign({}, ex.campos, r.obj.campos) : U.clonar(r.obj[k]);
        });
        cx.lote.actualizados.push({ ex: ex, antes: antes, sin: sin });
      },
      guardarLote: function (lote, snap) {
        var lista = lote.nuevos.concat(
          lote.actualizados.map(function (a) {
            return a.ex;
          })
        );
        if (!lista.length) return Promise.resolve();
        return D.guardarClientes(lista, {
          extra: ["meta"],
          antes: function () {
            lote.nuevos.forEach(function (c) {
              snap.creados.push(c.id);
            });
            lote.actualizados.forEach(function (a) {
              snap.actualizados.push({ id: a.ex.id, antes: a.antes, sin: a.sin, despues: a.ex.actualizado });
            });
            D.guardarMeta("importacion", snap);
          },
        });
      },
    };
  }

  /* ---------------- Productos ---------------- */
  var CATS_SODA = ["Sodas", "Jugos y tés", "Energéticas y deportivas", "Maltas", "Lácteos y café"];
  function claveProducto(nombre, categoria) {
    return categoria + "|" + U.normalizar(nombre);
  }
  function claveVariante(pk, tamano, sabor) {
    return pk + "|" + U.normalizar(tamano) + "|" + U.normalizar(sabor);
  }
  function productos(el) {
    importador(el, defProductos());
  }
  function defProductos() {
    return {
      entidad: "productos",
      titulo: LP.t("imr.v"),
      sub: LP.t("imr.w"),
      volver: "#/catalogo",
      ayuda: LP.t("imr.x"),
      campos: [
        { k: "categoria", t: LP.t("com.l"), alias: ["Categoria"], oblig: true },
        { k: "producto", t: LP.t("pers.c"), alias: ["Nombre"], oblig: true },
        { k: "tamano", t: LP.t("lista.l"), alias: ["Tamano", "Size"] },
        { k: "sabor", t: LP.t("cat.14"), alias: ["Flavor"] },
        { k: "unidades", t: LP.t("cfg.51"), alias: ["Unidades por caja", "Pack"] },
        { k: "precio", t: LP.t("ven.9"), alias: ["Precio por caja"] },
        { k: "sku", t: "SKU", alias: ["Código", "Codigo", "Code"] },
        { k: "notas", t: LP.t("pos.u") },
      ].concat(LP.campos.camposImportar("productos")), // campos personalizados: se mapean por el encabezado (su etiqueta)
      preparar: function (o, op) {
        if (!o.producto) return { error: LP.t("imr.z"), resumen: o.categoria };
        if (!o.categoria) return { error: LP.t("lista.s"), resumen: o.producto };
        var precio = o.precio ? U.aCentavos(o.precio) : 0;
        if (precio === null || precio < 0) return { error: LP.t("imr.10"), resumen: o.producto };
        var u = null;
        if (o.unidades) {
          var mu = /^\s*(\d+)/.exec(o.unidades);
          u = mu ? parseInt(mu[1], 10) : null;
          if (u === null || u < 1) return { error: LP.t("imx.unid"), resumen: o.producto };
        }
        var oz = /(\d+(?:\.\d+)?)\s*oz/i.exec(o.tamano);
        var cp = LP.campos.desdeTexto("productos", o);
        if (cp.error) return { error: LP.t("campos.err.import", { x: cp.error }), resumen: o.producto };
        var dado = [];
        if (op.mapa.precio >= 0) dado.push("precio");
        ["unidades", "tamano", "sabor", "sku"].forEach(function (k) {
          if (o[k]) dado.push(k);
        });
        if (Object.keys(cp.valores).length) dado.push("campos");
        return {
          obj: {
            campos: cp.valores,
            categoria: o.categoria,
            producto: o.producto,
            tamano: o.tamano,
            sabor: o.sabor,
            unidades: u,
            precio: precio,
            notas: o.notas,
            oz: oz ? parseFloat(oz[1]) : null,
            sku: o.sku.slice(0, 120),
          },
          dado: dado,
          faltantes: cp.faltantes,
          resumen: [o.categoria, o.producto, o.tamano, o.sabor, o.precio ? "$" + o.precio : LP.t("cat.1")]
            .filter(Boolean)
            .join(" · "),
        };
      },
      /* Índices UNA vez por corrida: sku → {p, v}; producto (categoría|nombre) → p; variante (producto|tamaño|sabor) → {p, v}. */
      crearIndice: function () {
        var porSku = new Map(),
          porProd = new Map(),
          porVar = new Map();
        D.productos().forEach(function (p) {
          var pk = claveProducto(p.nombre, p.categoria);
          if (!porProd.has(pk)) porProd.set(pk, p);
          p.variantes.forEach(function (v) {
            var vk = claveVariante(pk, v.tamano, v.sabor);
            if (!porVar.has(vk)) porVar.set(vk, { p: p, v: v, vk: vk });
            var s = U.normalizar(v.sku);
            if (s && !porSku.has(s)) porSku.set(s, { p: p, v: v, vk: vk });
          });
        });
        return { porSku: porSku, porProd: porProd, porVar: porVar, snapProd: new Map(), creados: new Set() };
      },
      clasificar: function (r, ind, op) {
        var x = r.obj,
          pk = claveProducto(x.producto, x.categoria),
          vk = claveVariante(pk, x.tamano, x.sabor),
          sku = U.normalizar(x.sku);
        var hit = (sku && ind.porSku.get(sku)) || ind.porVar.get(vk) || null; // primero el sku (si la columna existe y la fila lo trae), si no producto + tamaño + sabor
        if (hit && op.modo !== "actualizar") return { accion: "omitir", dup: LP.t("imr.11") };
        var claves = [vk];
        if (sku) claves.push("sku:" + sku);
        if (hit) claves.push(hit.vk);
        if (
          claves.some(function (k) {
            return ind.vistos.has(k);
          })
        )
          return { accion: "omitir", dup: LP.t("imr.t") };
        if (hit) return { accion: "actualizar", hit: hit, destino: D.descripcion(hit.p, hit.v), claves: claves };
        return { accion: "nuevo", claves: claves };
      },
      nuevoLote: function () {
        return { nuevos: [], tocados: new Set() };
      },
      aplicarFila: function (r, cl, cx) {
        var x = r.obj,
          ind = cx.ind,
          lote = cx.lote,
          snap = cx.snap,
          op = cx.op;
        var pk = claveProducto(x.producto, x.categoria),
          vk = claveVariante(pk, x.tamano, x.sabor),
          hayCampos = Object.keys(x.campos || {}).length > 0;
        /* Anota (una vez por registro) los valores anteriores de lo que se va a tocar, para Deshacer. Lo creado en esta corrida no se anota: se borra completo. */
        function entrada(p) {
          if (ind.creados.has(p)) return null;
          var e = ind.snapProd.get(p.id);
          if (!e) {
            e = { id: p.id, v: {}, despues: "" };
            ind.snapProd.set(p.id, e);
            snap.actualizados.push(e);
          }
          return e;
        }
        function anotarVariante(p, v, claves) {
          var e = entrada(p);
          if (!e || e.v[v.id]) return;
          var a = { antes: {}, sin: [] };
          claves.forEach(function (k) {
            if (k in v) a.antes[k] = U.clonar(v[k]);
            else a.sin.push(k);
          });
          e.v[v.id] = a;
        }
        function mezclarCampos(p) {
          if (!hayCampos) return;
          var e = entrada(p);
          if (e && !e.campos)
            e.campos =
              "campos" in p ? { antes: { campos: U.clonar(p.campos) }, sin: [] } : { antes: {}, sin: ["campos"] };
          p.campos = Object.assign({}, p.campos, x.campos);
          lote.tocados.add(p);
        }
        if (r.accion === "actualizar") {
          var p = cl.hit.p,
            v = cl.hit.v,
            tocar = ["precio", "sinPrecio", "unidades", "oz", "tamano", "sabor", "sku"];
          anotarVariante(p, v, tocar);
          if (r.dado.indexOf("precio") >= 0) {
            v.precio = x.precio;
            v.sinPrecio = !x.precio;
          }
          if (r.dado.indexOf("unidades") >= 0) v.unidades = x.unidades;
          if (r.dado.indexOf("tamano") >= 0) {
            v.tamano = x.tamano;
            v.oz = x.oz;
          }
          if (r.dado.indexOf("sabor") >= 0) v.sabor = x.sabor;
          if (r.dado.indexOf("sku") >= 0) {
            v.sku = x.sku;
            ind.porSku.set(U.normalizar(x.sku), cl.hit);
          }
          mezclarCampos(p);
          lote.tocados.add(p);
          return;
        }
        var prod = ind.porProd.get(pk);
        if (!prod) {
          prod = {
            id: "",
            nombre: x.producto,
            categoria: x.categoria,
            aplicaSodaTax: CATS_SODA.indexOf(x.categoria) >= 0,
            notas: x.notas || "",
            activo: true,
            variantes: [],
          };
          if (hayCampos) prod.campos = x.campos;
          ind.porProd.set(pk, prod);
          ind.creados.add(prod);
          lote.nuevos.push(prod);
        } else if (op.modo === "actualizar") mezclarCampos(prod);
        var nv = {
          id: D.nuevoId("V-"),
          sabor: x.sabor,
          tamano: x.tamano,
          unidades: x.unidades,
          oz: x.oz,
          sku: x.sku,
          precio: x.precio,
          sinPrecio: !x.precio,
          costo: null,
          existencias: 0,
          minimo: 0,
          activo: true,
        };
        prod.variantes.push(nv);
        var h = { p: prod, v: nv, vk: vk };
        ind.porVar.set(vk, h);
        if (x.sku) ind.porSku.set(U.normalizar(x.sku), h);
        if (!ind.creados.has(prod)) {
          snap.variantesNuevas.push({ p: prod.id, v: nv.id });
          lote.tocados.add(prod);
        }
      },
      guardarLote: function (lote, snap, cx) {
        var lista = lote.nuevos.concat(Array.from(lote.tocados));
        if (!lista.length) return Promise.resolve();
        return D.guardarProductos(lista, {
          extra: ["meta"],
          antes: function () {
            lote.nuevos.forEach(function (p) {
              snap.creados.push(p.id);
            });
            lote.tocados.forEach(function (p) {
              var e = cx.ind.snapProd.get(p.id);
              if (e) e.despues = p.editado;
            });
            D.guardarMeta("importacion", snap);
          },
        });
      },
    };
  }

  LP.importar = {
    clientes: clientes,
    productos: productos,
    defClientes: defClientes,
    defProductos: defProductos,
    mapearColumnas: mapearColumnas,
    ejecutar: ejecutar,
    plantillaCSV: plantillaCSV,
    erroresCSV: erroresCSV,
    ultima: ultima,
    deshacer: deshacer,
    puedeDeshacer: puedeDeshacer,
    TAM_LOTE: TAM_LOTE,
  };
})();
