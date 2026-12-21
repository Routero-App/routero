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
  var BATCH_SIZE = 500;
  var active = false; // hay una importación o un deshacer en curso

  function pause() {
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
  function processRow(def, cx, cells, n) {
    var o = Object.create(null),
      map = cx.entrada.mapa;
    def.campos.forEach(function (c) {
      if (U.claveSegura(c.k)) o[c.k] = map[c.k] >= 0 ? txt(cells[map[c.k]]) : "";
    });
    var r = def.preparar(o, cx.op);
    r.n = n;
    r.celdas = cells;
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
  async function run(def, entry, apply, ctl) {
    ctl = ctl || {};
    var rows = entry.filas,
      lines = entry.lineas || [];
    var cx = {
      entrada: entry,
      op: { modo: entry.modo === "actualizar" ? "actualizar" : "omitir", mapa: entry.mapa },
      aplicar: !!apply,
      ind: null,
      lote: null,
      snap: null,
    };
    cx.ind = def.crearIndice(cx.op);
    cx.ind.vistos = new Set();
    if (apply)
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
      account = { nuevo: 0, actualizar: 0, omitir: 0, error: 0 },
      canceled = false;
    for (var start = 0; start < rows.length; start += BATCH_SIZE) {
      if (ctl.cancelar && ctl.cancelar()) {
        canceled = true;
        break;
      }
      var end = Math.min(rows.length, start + BATCH_SIZE);
      if (apply) cx.lote = def.nuevoLote();
      for (var i = start; i < end; i++) {
        var r = processRow(def, cx, rows[i], lines[i] || i + 2);
        account[r.accion]++;
        res.push(r);
      }
      if (apply) {
        cx.snap.cuenta = { nuevo: account.nuevo, actualizar: account.actualizar };
        await def.guardarLote(cx.lote, cx.snap, cx);
      }
      if (ctl.alProgreso) ctl.alProgreso(end, rows.length);
      if (end < rows.length) await pause(); // cede el control: la pantalla sigue respondiendo
    }
    if (apply) {
      cx.snap.parcial = canceled;
      cx.snap.cuenta = { nuevo: account.nuevo, actualizar: account.actualizar };
      if (cx.snap.creados.length || cx.snap.actualizados.length || cx.snap.variantesNuevas.length)
        await saveSnap(cx.snap);
    }
    return { filas: res, cuenta: account, cancelada: canceled, snap: cx.snap };
  }
  function saveSnap(snap) {
    D.guardarMeta("importacion", snap);
    return Promise.resolve();
  }

  /** Columna (índice) de cada campo de def por el texto del encabezado o sus alias; -1 si no hay. */
  function mapColumns(def, header) {
    var map = Object.create(null);
    def.campos.forEach(function (c) {
      if (!U.claveSegura(c.k)) return;
      map[c.k] = header.findIndex(function (h) {
        var n = U.normalizar(h);
        return [c.t].concat(c.alias || []).some(function (a) {
          return U.normalizar(a) === n;
        });
      });
    });
    return map;
  }

  /* ---------------- Plantilla y archivo de errores ---------------- */
  function csvTemplate(def) {
    return U.escribirCSV([
      def.campos.map(function (c) {
        return c.t;
      }),
    ]);
  }
  function csvErrors(header, results) {
    var bad = results.filter(function (r) {
      return r.accion === "error";
    });
    return U.escribirCSV(
      [header.concat([LP.t("imr.c"), LP.t("imx.motivo")])].concat(
        bad.map(function (r) {
          var cells = header.map(function (h, i) {
            return r.celdas[i] === undefined ? "" : r.celdas[i];
          });
          return cells.concat([r.n, r.error]);
        })
      )
    );
  }

  /* ---------------- Deshacer ---------------- */
  function last() {
    return D.meta("importacion") || null;
  }
  function canUndo(entity) {
    var P = LP.permisos;
    return !P || (P.puede("config:importar") && P.puede(entity === "clientes" ? "clientes:editar" : "catalogo:editar"));
  }
  /** Revierte la última importación. Devuelve { borrados, desactivados, restaurados, omitidos } o rechaza con un texto. */
  async function undo() {
    var snap = last();
    if (!snap) throw new Error(LP.t("imx.nada"));
    if (!canUndo(snap.entidad)) throw new Error(LP.t("imx.sinpermiso"));
    if (active) throw new Error(LP.t("imx.ocupado"));
    active = true;
    try {
      var r = snap.entidad === "clientes" ? undoCustomers(snap) : undoProducts(snap);
      D.guardarMeta("importacion", null);
      return r;
    } finally {
      active = false;
    }
  }
  function restore(reg, e) {
    Object.keys(e.antes || {}).forEach(function (k) {
      reg[k] = U.clonar(e.antes[k]);
    });
    (e.sin || []).forEach(function (k) {
      delete reg[k];
    });
  }
  function undoCustomers(snap) {
    var res = { borrados: 0, desactivados: 0, restaurados: 0, omitidos: 0 },
      list = [];
    snap.actualizados.forEach(function (e) {
      var c = D.cliente(e.id);
      if (!c) return;
      if (c.actualizado !== e.despues) {
        res.omitidos++;
        return;
      } // se editó después de importar: no se pisa
      restore(c, e);
      list.push(c);
      res.restaurados++;
    });
    if (list.length) D.guardarClientes(list);
    var q = D.retirarClientes(snap.creados);
    res.borrados = q.borrados;
    res.desactivados = q.desactivados;
    return res;
  }
  function undoProducts(snap) {
    var res = { borrados: 0, desactivados: 0, restaurados: 0, omitidos: 0 },
      list = [];
    snap.actualizados.forEach(function (e) {
      var p = D.producto(e.id);
      if (!p) return;
      if (p.editado !== e.despues) {
        res.omitidos++;
        return;
      }
      if (e.campos) restore(p, e.campos);
      Object.keys(e.v || {}).forEach(function (vid) {
        var v = p.variantes.filter(function (x) {
          return x.id === vid;
        })[0];
        if (v) restore(v, e.v[vid]);
      });
      list.push(p);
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
        if (list.indexOf(p) < 0) list.push(p);
        res.desactivados++;
      }
    });
    if (list.length) D.guardarProductos(list);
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
  function importer(el, def) {
    ui.encabezado(
      def.titulo,
      def.sub,
      '<a class="btn btn-secundario" href="' + def.volver + '">' + IC.atras + LP.t("login.12") + "</a>"
    );
    var rows = null,
      lines = [],
      header = [],
      map = {},
      corrida = 0,
      cancel = false,
      lastResults = null;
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
    function live() {
      return el.isConnected;
    }

    $("#im-plantilla").onclick = function () {
      U.descargar("routero-template-" + def.entidad + ".csv", csvTemplate(def), "text/csv;charset=utf-8");
    };

    /* ---- última importación (deshacer) ---- */
    function paintLast() {
      var s = last(),
        z = $("#im-ultima");
      if (!z) return;
      if (!s || s.entidad !== def.entidad || !canUndo(s.entidad)) {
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
        }).then(function (yes) {
          if (yes) undoWithNotice();
        });
      };
    }
    function undoWithNotice() {
      return undo().then(
        function (r) {
          ui.toast(undoSummary(r), { ms: 8000 });
          if (live()) {
            var rc = $("#im-resultado");
            if (rc && rc.parentNode) rc.parentNode.innerHTML = "";
            paintLast();
          } // la tarjeta de resultado de esa importación ya no es cierta: se quita
          if (ui.refrescar) ui.refrescar();
        },
        function (e) {
          ui.toast((e && e.message) || String(e), { tipo: "peligro", titulo: LP.t("imx.deshacer"), grupo: "importar" });
        }
      );
    }
    paintLast();

    function showCSVNotice(text) {
      var cont = $("#im-aviso");
      if (!cont) return;
      cont.textContent = "";
      if (!text) return;
      var box = document.createElement("div");
      box.classList.add("aviso-caja", "aviso", "mt");
      box.setAttribute("role", "alert");
      box.textContent = text;
      cont.appendChild(box);
    }

    $("#im-archivo").addEventListener("change", function (ev) {
      var f = ev.target.files && ev.target.files[0];
      if (!f || active) return;
      $("#im-nombre").textContent = f.name;
      showCSVNotice("");
      if (f.size > U.MAX_CSV_BYTES) {
        rows = null;
        corrida++;
        $("#im-paso2").textContent = "";
        $("#im-paso3").textContent = "";
        showCSVNotice(LP.t("imx.pesoMax", { mb: Math.round(U.MAX_CSV_BYTES / (1024 * 1024)) }));
        return;
      }
      U.leerArchivo(f).then(function (text) {
        var csv = U.leerCSVDetallado(text);
        rows = null;
        corrida++;
        $("#im-paso2").textContent = "";
        $("#im-paso3").textContent = "";
        if (csv.error) {
          showCSVNotice(LP.t("imx.comilla", { n: csv.error.linea }));
          return;
        }
        if (csv.filas.length < 2) {
          ui.toast(LP.t("imr.3"), { tipo: "aviso", titulo: LP.t("cfg.41"), grupo: "importar" });
          return;
        }
        if (csv.filas[0].length > U.MAX_CSV_COLS) {
          showCSVNotice(LP.t("imx.colsMax", { n: U.MAX_CSV_COLS }));
          return;
        }
        if (csv.filas.length - 1 > U.MAX_CSV_FILAS) {
          showCSVNotice(LP.t("imx.filasMax", { n: U.MAX_CSV_FILAS }));
          return;
        }
        header = csv.filas[0].map(function (h) {
          return h.trim();
        });
        rows = csv.filas.slice(1);
        lines = csv.lineas.slice(1);
        guess();
        paintMap();
        paintView();
      });
    });
    function guess() {
      map = mapColumns(def, header);
    }
    function paintMap() {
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
              header
                .map(function (h, i) {
                  return (
                    '<option value="' +
                    i +
                    '"' +
                    (map[c.k] === i ? " selected" : "") +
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
          map[k] = +ev.target.value;
        }
        if (!active) paintView();
      });
    }
    function options() {
      var o = Object.create(null);
      el.querySelectorAll("[data-opcion]").forEach(function (x) {
        var k = x.getAttribute("data-opcion");
        if (U.claveSegura(k)) o[k] = x.type === "checkbox" ? x.checked : x.value;
      });
      return o;
    }
    function entry() {
      return { filas: rows, lineas: lines, mapa: map, modo: options().modo };
    }
    function progressHtml(title, withCancel) {
      return (
        '<div class="tarjeta" role="status" aria-live="polite"><h3 id="im-pt">' +
        esc(title) +
        '</h3><progress id="im-prog" max="100" value="0" style="width:100%" aria-label="' +
        esc(title) +
        '"></progress>' +
        '<p class="sub mt-s" id="im-pn"></p>' +
        (withCancel
          ? '<div class="grupo-botones mt"><button type="button" class="btn" id="im-cancelar">' +
            LP.t("app.a") +
            "</button></div>"
          : "") +
        "</div>"
      );
    }
    function onProgress(h, t) {
      if (!live()) return;
      var b = $("#im-prog"),
        n = $("#im-pn");
      if (b) {
        b.max = t;
        b.value = h;
      }
      if (n) n.textContent = LP.t("fx.nDe", { n: h, total: t });
    }

    /* ---- vista previa (clasifica por lotes; si cambia el mapeo a media corrida, la anterior se descarta) ---- */
    function paintView() {
      var missingOnes = def.campos.filter(function (c) {
        return c.oblig && !(map[c.k] >= 0);
      });
      var p3 = $("#im-paso3");
      if (missingOnes.length) {
        corrida++;
        p3.innerHTML =
          '<div class="tarjeta"><div class="aviso-caja aviso">' +
          LP.t("imr.8") +
          " " +
          esc(
            missingOnes
              .map(function (c) {
                return c.t;
              })
              .join(", ")
          ) +
          "</div></div>";
        return;
      }
      var mi = ++corrida;
      if (rows.length > BATCH_SIZE) p3.innerHTML = progressHtml(LP.t("imx.analizando"), false);
      run(def, entry(), false, {
        alProgreso: onProgress,
        cancelar: function () {
          return mi !== corrida || !live();
        },
      }).then(function (r) {
        if (mi !== corrida || !live()) return;
        lastResults = r.filas;
        paintResults(r);
      });
    }
    function paintResults(r) {
      var list = r.filas,
        c = r.cuenta,
        p3 = $("#im-paso3"),
        doIt = c.nuevo + c.actualizar;
      p3.innerHTML =
        '<div class="tarjeta"><h3>' +
        LP.t("imr.9") +
        '</h3><div class="fila mt-s" style="flex-wrap:wrap">' +
        ui.insignia(c.nuevo + " " + LP.t("pl.nuevos"), "ok") +
        (options().modo === "actualizar" ? ui.insignia(c.actualizar + " " + LP.t("imx.nact"), "info") : "") +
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
        list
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
        (list.length > 200
          ? '<p class="sub mt-s">' + LP.t("imr.g") + " " + list.length + " " + LP.t("imr.14") + "</p>"
          : "") +
        '<div class="fila mt" style="justify-content:flex-end;flex-wrap:wrap;gap:8px">' +
        (c.error ? '<button type="button" class="btn" id="im-errores">' + LP.t("imx.errores") + "</button>" : "") +
        '<button type="button" class="btn btn-primario btn-grande" id="im-importar"' +
        (doIt ? "" : " disabled") +
        ">" +
        LP.t("cfg.41") +
        " " +
        doIt +
        "</button></div></div>";
      if (c.error)
        $("#im-errores").onclick = function () {
          downloadErrors(list);
        };
      $("#im-importar").onclick = function () {
        if (active) return;
        var preview = last(),
          notice = preview ? " " + LP.t("imx.reemplaza") : "";
        ui.confirmar(LP.t("imx.conf", { n: c.nuevo, u: c.actualizar }) + notice, {
          titulo: LP.t("cfg.41"),
          textoSi: LP.t("cfg.41"),
        }).then(function (yes) {
          if (yes) importNow();
        });
      };
    }
    function downloadErrors(list) {
      U.descargar("routero-errors-" + def.entidad + ".csv", csvErrors(header, list), "text/csv;charset=utf-8");
    }

    /* ---- importar ---- */
    async function importNow() {
      active = true;
      cancel = false;
      corrida++;
      $("#im-paso3").innerHTML = progressHtml(LP.t("imx.importando"), true);
      $("#im-cancelar").onclick = function () {
        cancel = true;
        $("#im-pn").textContent = LP.t("imx.cancelando");
        $("#im-cancelar").disabled = true;
      };
      $("#im-archivo").disabled = true;
      var r = null,
        failure = null;
      try {
        r = await run(def, entry(), true, {
          alProgreso: onProgress,
          cancelar: function () {
            return cancel;
          },
        });
      } catch (e) {
        failure = e;
      }
      active = false;
      if (live()) $("#im-archivo").disabled = false;
      if (failure) {
        ui.toast(String((failure && failure.message) || failure), {
          tipo: "peligro",
          titulo: LP.t("cfg.41"),
          grupo: "importar",
        });
        if (live()) {
          paintLast();
          paintView();
        }
        return;
      }
      var text =
        (r.cancelada ? LP.t("imx.cancelada") + " " : "") +
        LP.t("imx.res", { n: r.cuenta.nuevo, u: r.cuenta.actualizar, d: r.cuenta.omitir, e: r.cuenta.error });
      var hasChanges = r.cuenta.nuevo + r.cuenta.actualizar > 0;
      if (!r.cancelada && !r.cuenta.error && live()) {
        // todo bien: vuelve a la lista con el aviso (y Deshacer)
        ui.toast(text, {
          ms: 10000,
          deshacer: hasChanges
            ? function () {
                undoWithNotice();
              }
            : null,
        });
        ui.ir(def.volver.replace(/^#\//, ""));
        return;
      }
      if (!live()) {
        ui.toast(text, {
          ms: 10000,
          deshacer: hasChanges
            ? function () {
                undoWithNotice();
              }
            : null,
        });
        return;
      }
      $("#im-paso3").innerHTML =
        '<div class="tarjeta" id="im-resultado"><div class="aviso-caja ' +
        (r.cancelada || r.cuenta.error ? "aviso" : "ok") +
        '" role="status">' +
        esc(text) +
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
          downloadErrors(r.filas);
        };
      paintLast();
    }
  }
  function undoSummary(r) {
    return LP.t("imx.dres", { b: r.borrados, d: r.desactivados, r: r.restaurados, o: r.omitidos });
  }

  /* ---------------- Clientes ---------------- */
  // un valor de datos en español ("Semanal") se reconoce escrito en cualquier idioma (val.<valor> en cada diccionario)
  function valueMatches(value, text, exact) {
    var q = U.normalizar(text);
    return [value].concat(LP.i18n.variantes("val." + U.slug(value).replace(/-/g, "_"))).some(function (x) {
      var n = U.normalizar(x);
      return exact ? n === q : q.indexOf(n) >= 0;
    });
  }
  var DAYS = {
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
  function customerKey(c) {
    return U.normalizar(c.nombre) + "|" + U.normalizar(c.direccion);
  }
  function customers(el) {
    importer(el, defaultCustomers());
  }
  function defaultCustomers() {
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
          given = [];
        function give(field, has) {
          if (has) given.push(field);
        }
        c.nombre = o.nombre;
        c.direccion = o.direccion;
        c.telefono = U.formatoTelefono(o.telefono);
        give("telefono", o.telefono);
        c.cp = /^\d{5}/.test(o.cp) ? o.cp.slice(0, 5) : "";
        give("cp", c.cp);
        var zone = cfg.zonas.filter(function (z) {
          return U.normalizar(z) === U.normalizar(o.zona);
        })[0];
        c.zona = zone || o.zona;
        give("zona", o.zona);
        c.diasFijos = U.normalizar(o.diaFijo)
          .split(/[^a-z]+/)
          .map(function (d) {
            return DAYS[d];
          })
          .filter(Boolean);
        give("diasFijos", c.diasFijos.length);
        var state = ["Activo", "Nuevo", "En Pausa", "Inactivo"].filter(function (e) {
          return valueMatches(e, o.estado, true);
        })[0];
        c.estadoCliente = state || "Activo";
        give("estadoCliente", state);
        var fr = ["Semanal", "Dos veces por semana", "Cada dos semanas", "Cada tres semanas"].filter(function (e) {
          return valueMatches(e, o.frecuencia, true);
        })[0];
        if (fr) c.frecuencia = fr;
        give("frecuencia", fr);
        c.horaLlamar = o.horaLlamar;
        give("horaLlamar", o.horaLlamar);
        var fc = ["Llamada", "WhatsApp", "Mensaje"].filter(function (e) {
          return valueMatches(e, o.formaContacto, false);
        })[0];
        if (fc) c.formaContacto = fc;
        give("formaContacto", fc);
        c.contacto = o.contacto;
        give("contacto", o.contacto);
        c.email = o.email;
        give("email", o.email);
        c.notas = [
          o.notas,
          o.ultimo ? LP.t("imr.q") + " " + o.ultimo : "",
          o.diasSin ? LP.t("imr.r") + " " + o.diasSin : "",
        ]
          .filter(Boolean)
          .join(" · ");
        give("notas", c.notas);
        if (!c.direccion && !c.telefono) return { error: LP.t("imr.s"), resumen: c.nombre };
        var cp = LP.campos.desdeTexto("clientes", o);
        if (cp.error) return { error: LP.t("campos.err.import", { x: cp.error }), resumen: c.nombre };
        if (Object.keys(cp.valores).length) {
          c.campos = cp.valores;
          give("campos", true);
        }
        return {
          obj: c,
          dado: given,
          faltantes: cp.faltantes,
          resumen: c.nombre + " · " + [c.direccion, c.zona, c.telefono].filter(Boolean).join(" · "),
        };
      },
      /* Índice de duplicados: UN Map por corrida (nombre|dirección normalizados → cliente existente). */
      crearIndice: function () {
        var m = new Map();
        D.clientes().forEach(function (x) {
          var k = customerKey(x);
          if (!m.has(k)) m.set(k, x);
        });
        return { mapa: m };
      },
      clasificar: function (r, ind, op) {
        var k = customerKey(r.obj),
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
          before = {},
          sin = [];
        r.dado.forEach(function (k) {
          if (k in ex) before[k] = U.clonar(ex[k]);
          else sin.push(k);
          ex[k] = k === "campos" ? Object.assign({}, ex.campos, r.obj.campos) : U.clonar(r.obj[k]);
        });
        cx.lote.actualizados.push({ ex: ex, antes: before, sin: sin });
      },
      guardarLote: function (batch, snap) {
        var list = batch.nuevos.concat(
          batch.actualizados.map(function (a) {
            return a.ex;
          })
        );
        if (!list.length) return Promise.resolve();
        return D.guardarClientes(list, {
          extra: ["meta"],
          antes: function () {
            batch.nuevos.forEach(function (c) {
              snap.creados.push(c.id);
            });
            batch.actualizados.forEach(function (a) {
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
  function productKey(name, category) {
    return category + "|" + U.normalizar(name);
  }
  function variantKey(pk, size, flavor) {
    return pk + "|" + U.normalizar(size) + "|" + U.normalizar(flavor);
  }
  function products(el) {
    importer(el, defaultProducts());
  }
  function defaultProducts() {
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
        var price = o.precio ? U.aCentavos(o.precio) : 0;
        if (price === null || price < 0) return { error: LP.t("imr.10"), resumen: o.producto };
        var u = null;
        if (o.unidades) {
          var mu = /^\s*(\d+)/.exec(o.unidades);
          u = mu ? parseInt(mu[1], 10) : null;
          if (u === null || u < 1) return { error: LP.t("imx.unid"), resumen: o.producto };
        }
        var oz = /(\d+(?:\.\d+)?)\s*oz/i.exec(o.tamano);
        var cp = LP.campos.desdeTexto("productos", o);
        if (cp.error) return { error: LP.t("campos.err.import", { x: cp.error }), resumen: o.producto };
        var given = [];
        if (op.mapa.precio >= 0) given.push("precio");
        ["unidades", "tamano", "sabor", "sku"].forEach(function (k) {
          if (o[k]) given.push(k);
        });
        if (Object.keys(cp.valores).length) given.push("campos");
        return {
          obj: {
            campos: cp.valores,
            categoria: o.categoria,
            producto: o.producto,
            tamano: o.tamano,
            sabor: o.sabor,
            unidades: u,
            precio: price,
            notas: o.notas,
            oz: oz ? parseFloat(oz[1]) : null,
            sku: o.sku.slice(0, 120),
          },
          dado: given,
          faltantes: cp.faltantes,
          resumen: [o.categoria, o.producto, o.tamano, o.sabor, o.precio ? "$" + o.precio : LP.t("cat.1")]
            .filter(Boolean)
            .join(" · "),
        };
      },
      /* Índices UNA vez por corrida: sku → {p, v}; producto (categoría|nombre) → p; variante (producto|tamaño|sabor) → {p, v}. */
      crearIndice: function () {
        var bySku = new Map(),
          byProd = new Map(),
          byVar = new Map();
        D.productos().forEach(function (p) {
          var pk = productKey(p.nombre, p.categoria);
          if (!byProd.has(pk)) byProd.set(pk, p);
          p.variantes.forEach(function (v) {
            var vk = variantKey(pk, v.tamano, v.sabor);
            if (!byVar.has(vk)) byVar.set(vk, { p: p, v: v, vk: vk });
            var s = U.normalizar(v.sku);
            if (s && !bySku.has(s)) bySku.set(s, { p: p, v: v, vk: vk });
          });
        });
        return { porSku: bySku, porProd: byProd, porVar: byVar, snapProd: new Map(), creados: new Set() };
      },
      clasificar: function (r, ind, op) {
        var x = r.obj,
          pk = productKey(x.producto, x.categoria),
          vk = variantKey(pk, x.tamano, x.sabor),
          sku = U.normalizar(x.sku);
        var hit = (sku && ind.porSku.get(sku)) || ind.porVar.get(vk) || null; // primero el sku (si la columna existe y la fila lo trae), si no producto + tamaño + sabor
        if (hit && op.modo !== "actualizar") return { accion: "omitir", dup: LP.t("imr.11") };
        var keys = [vk];
        if (sku) keys.push("sku:" + sku);
        if (hit) keys.push(hit.vk);
        if (
          keys.some(function (k) {
            return ind.vistos.has(k);
          })
        )
          return { accion: "omitir", dup: LP.t("imr.t") };
        if (hit) return { accion: "actualizar", hit: hit, destino: D.descripcion(hit.p, hit.v), claves: keys };
        return { accion: "nuevo", claves: keys };
      },
      nuevoLote: function () {
        return { nuevos: [], tocados: new Set() };
      },
      aplicarFila: function (r, cl, cx) {
        var x = r.obj,
          ind = cx.ind,
          batch = cx.lote,
          snap = cx.snap,
          op = cx.op;
        var pk = productKey(x.producto, x.categoria),
          vk = variantKey(pk, x.tamano, x.sabor),
          hasFields = Object.keys(x.campos || {}).length > 0;
        /* Anota (una vez por registro) los valores anteriores de lo que se va a tocar, para Deshacer. Lo creado en esta corrida no se anota: se borra completo. */
        function entry(p) {
          if (ind.creados.has(p)) return null;
          var e = ind.snapProd.get(p.id);
          if (!e) {
            e = { id: p.id, v: {}, despues: "" };
            ind.snapProd.set(p.id, e);
            snap.actualizados.push(e);
          }
          return e;
        }
        function noteVariant(p, v, keys) {
          var e = entry(p);
          if (!e || e.v[v.id]) return;
          var a = { antes: {}, sin: [] };
          keys.forEach(function (k) {
            if (k in v) a.antes[k] = U.clonar(v[k]);
            else a.sin.push(k);
          });
          e.v[v.id] = a;
        }
        function mixFields(p) {
          if (!hasFields) return;
          var e = entry(p);
          if (e && !e.campos)
            e.campos =
              "campos" in p ? { antes: { campos: U.clonar(p.campos) }, sin: [] } : { antes: {}, sin: ["campos"] };
          p.campos = Object.assign({}, p.campos, x.campos);
          batch.tocados.add(p);
        }
        if (r.accion === "actualizar") {
          var p = cl.hit.p,
            v = cl.hit.v,
            touch = ["precio", "sinPrecio", "unidades", "oz", "tamano", "sabor", "sku"];
          noteVariant(p, v, touch);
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
          mixFields(p);
          batch.tocados.add(p);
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
          if (hasFields) prod.campos = x.campos;
          ind.porProd.set(pk, prod);
          ind.creados.add(prod);
          batch.nuevos.push(prod);
        } else if (op.modo === "actualizar") mixFields(prod);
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
          batch.tocados.add(prod);
        }
      },
      guardarLote: function (batch, snap, cx) {
        var list = batch.nuevos.concat(Array.from(batch.tocados));
        if (!list.length) return Promise.resolve();
        return D.guardarProductos(list, {
          extra: ["meta"],
          antes: function () {
            batch.nuevos.forEach(function (p) {
              snap.creados.push(p.id);
            });
            batch.tocados.forEach(function (p) {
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
    clientes: customers,
    productos: products,
    defClientes: defaultCustomers,
    defProductos: defaultProducts,
    mapearColumnas: mapColumns,
    ejecutar: run,
    plantillaCSV: csvTemplate,
    erroresCSV: csvErrors,
    ultima: last,
    deshacer: undo,
    puedeDeshacer: canUndo,
    TAM_LOTE: BATCH_SIZE,
  };
})();
