/* =====================================================================
   11-comunes.js — Piezas reutilizables entre pantallas (LP.comun)
   - elegirCliente(): buscador de clientes con "+ Cliente nuevo"
   - elegirVariante(): buscador de producto/variante (inventario, precios especiales)
   - selectorVariante(): tamaño → sabor → cantidad → precio (Punto de Venta)
   - firma(): lienzo táctil para firmar
   - textos de precio ("Precio por definir", "Desde $X")
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.comun = (function () {
  "use strict";
  var U = LP.util,
    ui = LP.ui,
    IC = LP.ui.IC;

  /* ---------------- Textos de variante/precio ---------------- */

  /** Etiqueta de las variantes "sugeridas" (sabores extra que aún no confirma el jefe). */
  function insigniaSugerido() {
    return '<span class="insignia info">' + LP.t("com.1") + "</span>";
  }

  /** "Latas 12 oz · Cherry" */
  function etiquetaVariante(v) {
    var t = [v.tamano, v.sabor].filter(Boolean).join(" · ");
    return t || LP.t("com.2");
  }
  /** HTML del precio: ámbar si falta, "Desde" si aplica. */
  function precioHtml(v, precio) {
    if (v.sinPrecio && !precio) return '<span class="precio-por-definir">' + LP.t("com.3") + "</span>";
    var p = precio !== undefined ? precio : v.precio;
    return (
      (v.desde ? '<span class="ambar">' + LP.t("com.4") + " </span>" : "") +
      '<span class="num">' +
      U.dinero(p) +
      "</span>"
    );
  }
  /** Texto plano del precio de un producto (el más bajo de sus variantes). */
  function precioProductoHtml(p) {
    var vs = p.variantes.filter(function (v) {
      return v.activo !== false;
    });
    var conPrecio = vs.filter(function (v) {
      return !v.sinPrecio;
    });
    if (!conPrecio.length) return '<span class="precio-por-definir">' + LP.t("com.3") + "</span>";
    var min = Math.min.apply(
      null,
      conPrecio.map(function (v) {
        return v.precio;
      })
    );
    var varios =
      conPrecio.some(function (v) {
        return v.precio !== min;
      }) ||
      conPrecio.some(function (v) {
        return v.desde;
      });
    return (
      (varios ? '<span class="sub">' + LP.t("com.4") + " </span>" : "") +
      '<span class="num">' +
      U.dinero(min) +
      "</span>"
    );
  }
  /** Texto de existencias según el estado (LP.datos.estadoStock). */
  function textoExistencias(v) {
    var e = v.existencias || 0;
    switch (LP.datos.estadoStock(v)) {
      case "apagado":
        return '<span class="terc">' + LP.t("com.5") + "</span>";
      case "sincargar":
        return '<span class="terc">' + LP.t("com.6") + "</span>";
      case "negativo":
        return '<span class="rojo">' + e + " " + LP.voc("unidad", { plural: true }) + " " + LP.t("com.1y") + "</span>";
      case "agotado":
        return '<span class="rojo">' + LP.t("com.7") + "</span>";
      case "bajo":
        return '<span class="ambar">' + e + " " + LP.voc("unidad", { plural: true }) + " " + LP.t("com.8") + "</span>";
      default:
        return LP.util.plural(e, LP.voc("unidad"), LP.voc("unidad", { plural: true }));
    }
  }
  /** Insignia de estado de existencias (siempre con texto). */
  function insigniaStock(v) {
    var st = LP.datos.estadoStock(v);
    return st === "negativo"
      ? LP.ui.insignia(LP.t("com.9"), "peligro")
      : st === "agotado"
        ? LP.ui.insignia(LP.t("com.7"), "peligro")
        : st === "bajo"
          ? LP.ui.insignia(LP.t("com.a"), "aviso")
          : st === "ok"
            ? LP.ui.insignia("OK", "ok")
            : st === "apagado"
              ? LP.ui.insignia(LP.t("com.b"), "neutro")
              : LP.ui.insignia(LP.t("com.6"), "neutro");
  }
  function textoBuscable(p) {
    return (
      p.nombre +
      " " +
      p.categoria +
      " " +
      p.variantes
        .map(function (v) {
          return v.tamano + " " + v.sabor + " " + v.sku;
        })
        .join(" ")
    );
  }

  /* ---------------- Elegir cliente ---------------- */
  /**
   * Modal buscador de clientes.
   * op = { titulo, alElegir(cliente), permitirNuevo:true, incluirPublico:true }
   */
  function elegirCliente(op) {
    op = op || {};
    var m = ui.modal({
      titulo: op.titulo || LP.t("com.c") + " " + LP.voc("cliente"),
      tam: "grande",
      html:
        '<div class="fila" style="flex-wrap:nowrap">' +
        '<div class="buscador" style="flex:1">' +
        IC.buscar +
        '<input type="search" id="bc-q" placeholder="' +
        esc(LP.t("com.d")) +
        '" autocomplete="off" data-autofocus></div>' +
        (op.permitirNuevo !== false && LP.permisos.puede("clientes:editar")
          ? '<button type="button" class="btn btn-primario" id="bc-nuevo">' +
            IC.mas +
            esc(LP.voc.nuevo("cliente")) +
            "</button>"
          : "") +
        '</div><div id="bc-lista" class="lista-filas mt"></div>',
      botones: [{ texto: LP.t("app.a") }],
    });
    var lista = m.el.querySelector("#bc-lista");
    function pintar() {
      var q = m.el.querySelector("#bc-q").value;
      var r = LP.datos
        .clientes()
        .filter(function (c) {
          if (c.estadoCliente === "Inactivo" && !q) return false;
          if (c.id === "CL-0000" && op.incluirPublico === false) return false;
          return U.coincide(
            c.nombre +
              " " +
              c.direccion +
              " " +
              c.telefono +
              " " +
              c.telefono2 +
              " " +
              c.contacto +
              " " +
              c.zona +
              " " +
              c.id,
            q
          );
        })
        .sort(function (a, b) {
          if (a.id === "CL-0000") return -1;
          if (b.id === "CL-0000") return 1;
          return a.nombre.localeCompare(b.nombre);
        });
      var total = r.length;
      r = r.slice(0, 60);
      lista.innerHTML = r.length
        ? r
            .map(function (c) {
              var s = LP.datos.saldoCliente(c.id);
              return (
                '<button type="button" class="fila-lista" data-id="' +
                esc(c.id) +
                '">' +
                '<div class="crece"><div class="nombre-fila">' +
                esc(LP.t.val(c.nombre)) +
                "</div>" +
                '<div class="sub">' +
                esc([c.direccion, c.zona, c.telefono].filter(Boolean).join(" · ") || c.id) +
                "</div></div>" +
                (c.estadoCliente === "Inactivo" ? ui.insignia(LP.t.val("Inactivo"), "neutro") : "") +
                (s > 0 ? '<span class="rojo negrita num">' + LP.t("com.e") + " " + U.dinero(s) + "</span>" : "") +
                "</button>"
              );
            })
            .join("") +
          (total > 60 ? '<p class="sub centro mt-s">' + LP.t("com.f") + " " + total + LP.t("com.g") + "</p>" : "")
        : ui.vacio(
            LP.t("com.sinres", { x: LP.voc("cliente", { plural: true }) }),
            LP.t("com.sinres2", { y: LP.voc("cliente", { art: "un" }) })
          );
    }
    m.el.querySelector("#bc-q").addEventListener("input", U.debounce(pintar, 120));
    ui.al(lista, "click", "[data-id]", function (b) {
      var c = LP.datos.cliente(b.getAttribute("data-id"));
      m.cerrar();
      if (op.alElegir) op.alElegir(c);
    });
    var bn = m.el.querySelector("#bc-nuevo");
    if (bn)
      bn.onclick = function () {
        LP.clientesUI.formularioModal(
          null,
          function (c) {
            m.cerrar();
            if (op.alElegir) op.alElegir(c);
          },
          { nombre: m.el.querySelector("#bc-q").value }
        );
      };
    pintar();
    return m;
  }

  /* ---------------- Elegir variante (buscador plano, por páginas) ---------------- */
  /**
   * op = { titulo, alElegir({producto, variante}), filtro(p, v) → bool, multiple:false }
   */
  function elegirVariante(op) {
    op = op || {};
    var POR_PAGINA = 40,
      pagina = 0;
    var m = ui.modal({
      titulo: op.titulo || LP.t("com.c") + " " + LP.voc("producto"),
      tam: "grande",
      html:
        '<div class="fila fila-busqueda" style="flex-wrap:nowrap"><div class="buscador" style="flex:1">' +
        IC.buscar +
        '<input type="search" id="ev-q" placeholder="' +
        esc(LP.t("com.k")) +
        '" autocomplete="off" data-autofocus></div>' +
        '<select class="chip" id="ev-cat" aria-label="' +
        esc(LP.t("com.l")) +
        '">' +
        ui.opciones(LP.datos.config().categorias, "", LP.t("com.m")) +
        "</select></div>" +
        '<div id="ev-lista" class="lista-filas mt"></div><div id="ev-pag" class="paginador"></div>',
      botones: [{ texto: LP.t("app.a") }],
    });
    function filas() {
      var q = m.el.querySelector("#ev-q").value,
        cat = m.el.querySelector("#ev-cat").value,
        r = [];
      LP.datos.productos().forEach(function (p) {
        if (cat && p.categoria !== cat) return;
        p.variantes.forEach(function (v) {
          if (op.filtro && !op.filtro(p, v)) return;
          if (q && !U.coincide(p.nombre + " " + v.tamano + " " + v.sabor + " " + v.sku + " " + p.categoria, q)) return;
          r.push({ producto: p, variante: v });
        });
      });
      return r;
    }
    function pintar() {
      var r = filas();
      var paginas = Math.max(1, Math.ceil(r.length / POR_PAGINA));
      if (pagina >= paginas) pagina = paginas - 1;
      var trozo = r.slice(pagina * POR_PAGINA, (pagina + 1) * POR_PAGINA);
      m.el.querySelector("#ev-lista").innerHTML = trozo.length
        ? trozo
            .map(function (x) {
              return (
                '<button type="button" class="fila-lista" data-v="' +
                esc(x.variante.id) +
                '">' +
                '<div class="crece"><div class="nombre-fila">' +
                esc(x.producto.nombre) +
                "</div>" +
                '<div class="sub">' +
                (x.variante.sugerido ? insigniaSugerido() + " " : "") +
                esc(etiquetaVariante(x.variante)) +
                (x.variante.unidades ? " · " + x.variante.unidades + " u" : "") +
                " · " +
                esc(x.producto.categoria) +
                "</div></div>" +
                '<div class="derecha"><div>' +
                precioHtml(x.variante) +
                '</div><div class="sub">' +
                textoExistencias(x.variante) +
                "</div></div></button>"
              );
            })
            .join("")
        : ui.vacio(LP.t("com.n"), LP.t("com.o"));
      m.el.querySelector("#ev-pag").innerHTML =
        paginas > 1
          ? '<button type="button" class="btn btn-chico" data-p="-1"' +
            (pagina === 0 ? " disabled" : "") +
            ">" +
            LP.t("com.p") +
            "</button>" +
            '<span class="sub">' +
            LP.t("fx.pagina", { a: pagina + 1, b: paginas }) +
            " · " +
            r.length +
            " " +
            LP.t("com.1z") +
            "</span>" +
            '<button type="button" class="btn btn-chico" data-p="1"' +
            (pagina >= paginas - 1 ? " disabled" : "") +
            ">" +
            LP.t("com.r") +
            "</button>"
          : "";
    }
    m.el.querySelector("#ev-q").addEventListener(
      "input",
      U.debounce(function () {
        pagina = 0;
        pintar();
      }, 120)
    );
    m.el.querySelector("#ev-cat").addEventListener("change", function () {
      pagina = 0;
      pintar();
    });
    ui.al(m.el, "click", "[data-p]", function (b) {
      pagina += +b.getAttribute("data-p");
      pintar();
      m.el.querySelector(".modal-cuerpo").scrollTop = 0;
    });
    ui.al(m.el, "click", "[data-v]", function (b) {
      var x = LP.datos.variante(b.getAttribute("data-v"));
      m.cerrar();
      if (op.alElegir) op.alElegir(x);
    });
    pintar();
    return m;
  }

  /* ---------------- Selector del Punto de Venta: tamaño → sabor → cantidad ---------------- */
  /**
   * op = { clienteId, alAgregar({producto, variante, cajas, precio, especial}) }
   * Si la variante no tiene precio (sinPrecio) obliga a escribirlo.
   * Si el precio es "Desde" lo resalta para que se confirme.
   */
  function selectorVariante(p, op) {
    var activas = p.variantes.filter(function (v) {
      return v.activo !== false;
    });
    if (!activas.length) {
      ui.avisar(LP.t("com.s") + " " + LP.voc("producto") + " " + LP.t("com.t"), p.nombre);
      return;
    }
    // Agrupar por tamaño (si hay el mismo tamaño con distintas unidades por caja, se separan)
    var grupos = [],
      porClave = {};
    activas.forEach(function (v) {
      var dupUnidades = activas.some(function (o) {
        return o !== v && o.tamano === v.tamano && o.sabor === v.sabor && o.unidades !== v.unidades;
      });
      var clave = v.tamano + "|" + (dupUnidades ? v.unidades : "");
      if (!porClave[clave]) {
        porClave[clave] = {
          clave: clave,
          etiqueta: (v.tamano || LP.t("com.2")) + (dupUnidades && v.unidades ? " · " + v.unidades + " u" : ""),
          variantes: [],
        };
        grupos.push(porClave[clave]);
      }
      porClave[clave].variantes.push(v);
    });
    var grupoSel = grupos.length === 1 ? grupos[0] : null;
    var varSel = grupoSel && grupoSel.variantes.length === 1 ? grupoSel.variantes[0] : null;
    // Lista plana: la presentación ya viene elegida, solo se piden cajas y precio
    var fija = !!(op.variante && activas.indexOf(op.variante) >= 0);
    if (fija) {
      varSel = op.variante;
      grupoSel = grupos.filter(function (g) {
        return g.variantes.indexOf(varSel) >= 0;
      })[0];
    }
    var cajas = 1;

    var m = ui.modal({
      titulo: fija ? [p.nombre, varSel.tamano, varSel.sabor].filter(Boolean).join(" · ") : p.nombre,
      tam: "grande",
      html: '<div id="sv-cuerpo"></div>',
      botones: [
        { texto: LP.t("app.a") },
        {
          texto: LP.t("com.u"),
          clase: "btn-primario btn-grande",
          id: "sv-agregar",
          accion: function (el) {
            return agregar(el);
          },
        },
      ],
    });
    var cuerpo = m.el.querySelector("#sv-cuerpo");

    function precioActual() {
      if (!varSel) return null;
      return LP.datos.precioPara(op.clienteId, varSel.id);
    }

    function pintar() {
      var h = "";
      if (!fija)
        h +=
          '<p class="seccion-titulo">' +
          LP.t("com.v") +
          '</p><div class="opciones-variante">' +
          grupos
            .map(function (g, i) {
              var precios = g.variantes
                .filter(function (v) {
                  return !v.sinPrecio;
                })
                .map(function (v) {
                  return v.precio;
                });
              var det = precios.length ? U.dinero(Math.min.apply(null, precios)) : LP.t("com.3");
              return (
                '<button type="button" class="opcion-var' +
                (g === grupoSel ? " activo" : "") +
                '" data-g="' +
                i +
                '">' +
                '<span class="ov-nombre">' +
                esc(g.etiqueta) +
                '</span><span class="ov-det">' +
                (g.variantes.length > 1
                  ? LP.util.plural(g.variantes.length, LP.t("pl.sabor"), LP.t("pl.sabores")) + " · "
                  : "") +
                esc(det) +
                "</span></button>"
              );
            })
            .join("") +
          "</div>";
      if (!fija && grupoSel && (grupoSel.variantes.length > 1 || grupoSel.variantes[0].sabor)) {
        h +=
          '<p class="seccion-titulo mt">' +
          LP.t("com.w") +
          '</p><div class="opciones-variante">' +
          grupoSel.variantes
            .map(function (v) {
              var pp = LP.datos.precioPara(op.clienteId, v.id);
              return (
                '<button type="button" class="opcion-var' +
                (v === varSel ? " activo" : "") +
                '" data-v="' +
                esc(v.id) +
                '">' +
                '<span class="ov-nombre">' +
                esc(v.sabor || LP.t("alm.1d")) +
                "</span>" +
                (v.sugerido ? "<span>" + insigniaSugerido() + "</span>" : "") +
                '<span class="ov-det">' +
                precioHtml(v, pp.especial ? pp.precio : undefined) +
                " · " +
                textoExistencias(v) +
                "</span></button>"
              );
            })
            .join("") +
          "</div>";
      }
      if (varSel) {
        var pa = precioActual();
        var falta = varSel.sinPrecio && !pa.especial;
        h +=
          '<div class="rejilla r2 mt">' +
          '<div><p class="seccion-titulo">' +
          esc(LP.voc("unidad", { plural: true, mayus: true })) +
          "</p>" +
          '<div class="cant-grande"><button type="button" data-c="-1" aria-label="' +
          esc(LP.t("com.menos", { u: LP.voc("unidad") })) +
          '">' +
          IC.menos +
          "</button>" +
          '<input type="text" inputmode="numeric" pattern="[0-9]*" id="sv-cajas" value="' +
          cajas +
          '" aria-label="' +
          esc(LP.voc("unidad", { plural: true, mayus: true })) +
          '">' +
          '<button type="button" data-c="1" aria-label="' +
          esc(LP.t("com.mas", { u: LP.voc("unidad") })) +
          '">' +
          IC.mas +
          "</button></div>" +
          '<div class="teclado mt-s">' +
          [1, 2, 3, 4, 5, 6, 7, 8, 9, "borrar", 0, "+10"]
            .map(function (k) {
              return (
                '<button type="button" data-k="' +
                k +
                '"' +
                (k === "borrar" ? ' style="font-size:1rem"' : "") +
                ">" +
                (k === "borrar" ? esc(LP.t("com.borrar")) : k) +
                "</button>"
              );
            })
            .join("") +
          "</div></div>" +
          '<div><p class="seccion-titulo">' +
          LP.t("com.y") +
          " " +
          esc(LP.voc("unidad")) +
          "</p>" +
          '<div class="campo"><div class="entrada-dinero' +
          (falta || varSel.desde ? " resaltar-precio" : "") +
          '">' +
          '<input type="text" inputmode="decimal" id="sv-precio" value="' +
          (falta ? "" : U.centavosATexto(pa.precio)) +
          '" placeholder="0.00" aria-label="' +
          esc(LP.t("com.pxu", { u: LP.voc("unidad") })) +
          '"' +
          (!LP.permisos.puede("venta:cambiar_precio") && !falta
            ? ' readonly data-precio-fijo title="' + esc(LP.t("com.pfijo")) + '"'
            : "") +
          "></div>" +
          (falta
            ? '<div class="aviso-caja aviso mt-s"' +
              (LP.permisos.puede("venta:cambiar_precio") ? "" : " data-aviso-sin-lista") +
              ">" +
              IC.alerta +
              "<span>" +
              (LP.permisos.puede("venta:cambiar_precio")
                ? LP.t("com.s") +
                  " " +
                  LP.voc("producto") +
                  " " +
                  LP.t("com.z") +
                  " " +
                  LP.t("com.10") +
                  " " +
                  LP.voc("unidad") +
                  " " +
                  LP.t("com.11")
                : esc(LP.t("psl.linea", { p: LP.voc("producto") }))) +
              "</span></div>"
            : "") +
          (!falta && varSel.desde
            ? '<div class="aviso-caja aviso mt-s">' + IC.alerta + "<span>" + LP.t("com.13") + "</span></div>"
            : "") +
          (pa.especial
            ? '<div class="aviso-caja info mt-s">' + LP.t("com.14") + " " + esc(LP.voc("cliente")) + ".</div>"
            : "") +
          "</div>" +
          '<div class="mt"><div class="sub">' +
          LP.t("com.15") +
          '</div><div class="negrita">' +
          esc(LP.datos.descripcion(p, varSel)) +
          "</div>" +
          (LP.pers.modulo("inventario")
            ? '<div class="sub">' + LP.t("com.16") + " " + textoExistencias(varSel) + "</div>"
            : "") +
          "</div>" +
          '<div class="mt"><div class="sub">' +
          LP.t("com.17") +
          '</div><div id="sv-sub" class="negrita azul num" style="font-size:1.5rem"></div></div>' +
          "</div></div>";
      } else {
        h +=
          '<p class="sub mt">' +
          LP.t("com.18") +
          " " +
          (grupoSel ? LP.t("com.19") : LP.t("com.1a")) +
          " " +
          LP.t("com.1b") +
          "</p>";
      }
      cuerpo.innerHTML = h;
      var btn = m.el.querySelector("#sv-agregar");
      if (btn) btn.disabled = !varSel;
      actualizarSub();
    }
    function actualizarSub() {
      var s = cuerpo.querySelector("#sv-sub");
      if (!s) return;
      var pr = U.aCentavos(cuerpo.querySelector("#sv-precio").value);
      var n = U.aEntero(cuerpo.querySelector("#sv-cajas").value) || 0;
      s.textContent = pr === null ? "—" : U.dinero(pr * n);
    }
    function ponerCajas(n) {
      cajas = Math.max(0, Math.min(99999, n));
      var i = cuerpo.querySelector("#sv-cajas");
      if (i) i.value = cajas;
      actualizarSub();
    }
    ui.al(cuerpo, "click", "[data-g]", function (b) {
      grupoSel = grupos[+b.getAttribute("data-g")];
      varSel = grupoSel.variantes.length === 1 ? grupoSel.variantes[0] : null;
      pintar();
    });
    ui.al(cuerpo, "click", "[data-v]", function (b) {
      varSel = grupoSel.variantes.filter(function (v) {
        return v.id === b.getAttribute("data-v");
      })[0];
      pintar();
      var pr = cuerpo.querySelector("#sv-precio");
      if (pr && !pr.value) pr.focus();
    });
    ui.al(cuerpo, "click", "[data-c]", function (b) {
      ponerCajas((U.aEntero(cuerpo.querySelector("#sv-cajas").value) || 0) + +b.getAttribute("data-c"));
    });
    var recienAbierto = true;
    ui.al(cuerpo, "click", "[data-k]", function (b) {
      var k = b.getAttribute("data-k"),
        act = String(cuerpo.querySelector("#sv-cajas").value || "");
      if (k === "borrar") {
        ponerCajas(U.aEntero(act.slice(0, -1)) || 0);
        recienAbierto = false;
        return;
      }
      if (k === "+10") {
        ponerCajas((U.aEntero(act) || 0) + 10);
        recienAbierto = false;
        return;
      }
      // el primer número que se toca reemplaza el 1 inicial
      ponerCajas(U.aEntero((recienAbierto ? "" : act) + k) || 0);
      recienAbierto = false;
    });
    cuerpo.addEventListener("input", function (ev) {
      if (ev.target.id === "sv-cajas") {
        cajas = U.aEntero(ev.target.value) || 0;
        recienAbierto = false;
      }
      actualizarSub();
    });

    function agregar(el) {
      if (!varSel) return false;
      ui.limpiarErrores(el);
      var n = U.aEntero(cuerpo.querySelector("#sv-cajas").value);
      if (!n || n < 1) {
        ui.toast(LP.t("com.1c") + " " + LP.voc("unidad", { plural: true }) + " " + LP.t("com.1d"), { tipo: "aviso" });
        return false;
      }
      var precio = U.aCentavos(cuerpo.querySelector("#sv-precio").value);
      if (precio === null || precio <= 0) {
        var c = cuerpo.querySelector("#sv-precio");
        c.focus();
        ui.toast(LP.t("com.10") + " " + LP.voc("unidad") + ".", { tipo: "aviso" });
        return false;
      }
      var pa = precioActual();
      op.alAgregar({
        producto: p,
        variante: varSel,
        cajas: n,
        precio: precio,
        especial: pa.especial && precio === pa.precio,
        precioLista: varSel.precio,
      });
    }
    pintar();
    if (fija) {
      var pf = cuerpo.querySelector("#sv-precio");
      if (pf && !pf.value) pf.focus();
    }
    return m;
  }

  /* ---------------- Firma ---------------- */
  /**
   * Lienzo grande para firmar con el dedo.
   * op = { titulo, nombre, alConfirmar(dataURL, nombre) }
   * Se guarda como PNG pequeño (máx. 400 px de ancho) en blanco y negro.
   */
  function firma(op) {
    op = op || {};
    var trazos = 0;
    var m = ui.modal({
      titulo: op.titulo || LP.t("com.1e"),
      tam: "completo",
      fijo: true,
      html:
        '<div class="campo mb"><label for="fi-nombre">' +
        LP.t("com.1f") +
        '</label><input id="fi-nombre" type="text" value="' +
        esc(op.nombre || "") +
        '" autocomplete="off"></div>' +
        '<canvas class="firma-lienzo" id="fi-lienzo" aria-label="' +
        esc(LP.t("com.1g")) +
        '"></canvas>' +
        '<p class="sub mt-s centro">' +
        LP.t("com.1h") +
        "</p>",
      botones: [
        { texto: LP.t("app.a") },
        {
          texto: LP.t("com.borrar"),
          accion: function () {
            limpiar();
            return false;
          },
        },
        {
          texto: LP.t("com.1i"),
          clase: "btn-primario",
          id: "fi-ok",
          accion: function (el) {
            if (!trazos) {
              ui.toast(LP.t("com.1j"), { tipo: "aviso" });
              return false;
            }
            op.alConfirmar(exportar(), el.querySelector("#fi-nombre").value.trim());
          },
        },
      ],
    });
    var cv = m.el.querySelector("#fi-lienzo"),
      ctx = cv.getContext("2d");
    function ajustar() {
      var r = cv.getBoundingClientRect(),
        dpr = window.devicePixelRatio || 1;
      cv.width = Math.max(1, Math.round(r.width * dpr));
      cv.height = Math.max(1, Math.round(r.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = "#000";
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, r.width, r.height);
    }
    function limpiar() {
      trazos = 0;
      ajustar();
    }
    var dibujando = false,
      ult = null;
    function pos(ev) {
      var r = cv.getBoundingClientRect();
      return { x: ev.clientX - r.left, y: ev.clientY - r.top };
    }
    cv.addEventListener("pointerdown", function (ev) {
      ev.preventDefault();
      dibujando = true;
      ult = pos(ev);
      trazos++;
      try {
        cv.setPointerCapture(ev.pointerId);
      } catch (e) {
        /* nada */
      }
      ctx.beginPath();
      ctx.arc(ult.x, ult.y, 1.5, 0, Math.PI * 2);
      ctx.fillStyle = "#000";
      ctx.fill();
    });
    cv.addEventListener("pointermove", function (ev) {
      if (!dibujando) return;
      ev.preventDefault();
      var p = pos(ev);
      ctx.beginPath();
      ctx.moveTo(ult.x, ult.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      ult = p;
    });
    ["pointerup", "pointercancel", "pointerleave"].forEach(function (t) {
      cv.addEventListener(t, function () {
        dibujando = false;
      });
    });
    function exportar() {
      var r = cv.getBoundingClientRect();
      var ancho = Math.min(400, Math.round(r.width)),
        alto = Math.round((ancho * r.height) / r.width);
      var c2 = document.createElement("canvas");
      c2.width = ancho;
      c2.height = alto;
      var x = c2.getContext("2d");
      x.fillStyle = "#fff";
      x.fillRect(0, 0, ancho, alto);
      x.drawImage(cv, 0, 0, ancho, alto);
      return c2.toDataURL("image/png");
    }
    setTimeout(ajustar, 30);
    return m;
  }

  /* ---------------- Paginador sencillo ---------------- */
  function paginador(pagina, total, porPagina) {
    var paginas = Math.ceil(total / porPagina);
    if (paginas <= 1) return "";
    return (
      '<div class="paginador"><button type="button" class="btn btn-chico" data-pagina="' +
      (pagina - 1) +
      '"' +
      (pagina <= 0 ? " disabled" : "") +
      ">" +
      LP.t("com.p") +
      "</button>" +
      '<span class="sub">' +
      LP.t("fx.pagina", { a: pagina + 1, b: paginas }) +
      " · " +
      total +
      "</span>" +
      '<button type="button" class="btn btn-chico" data-pagina="' +
      (pagina + 1) +
      '"' +
      (pagina >= paginas - 1 ? " disabled" : "") +
      ">" +
      LP.t("com.r") +
      "</button></div>"
    );
  }

  /** Enlaces externos de un cliente */
  function urlMapa(c) {
    var d = [c.direccion, c.ciudad, c.estado, c.cp].filter(Boolean).join(", ");
    return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(d);
  }
  function urlWhatsApp(tel) {
    var d = U.soloDigitos(tel);
    if (d.length === 10) d = "1" + d;
    return "https://wa.me/" + d;
  }

  /* ---------------- Material de prueba (Routero: genérico, solo del dispositivo) ---------------- */
  /** Insignia "Prueba" para una venta, cobro, producto o cliente con demo:true. */
  function insigniaPrueba(x) {
    return x && x.demo
      ? ' <span class="insignia neutro" title="' + esc(LP.t("com.1k")) + '">' + LP.t("com.1l") + "</span>"
      : "";
  }
  /** Inicio: "su empresa está vacía" (con el botón de material de prueba) o el aviso de que se está viendo material de prueba. Solo en empresas de Routero. */
  function bloquePrueba() {
    var D = LP.datos;
    if (!D.empresaEspacio || !D.empresaEspacio() || (LP.permisos && !LP.permisos.puede("config:demo"))) return "";
    if (D.hayDemo()) {
      return (
        '<div class="aviso-caja aviso mb" id="mp-aviso">' +
        LP.ui.IC.alerta +
        '<span style="flex:1"><b>' +
        LP.t("com.1m") +
        "</b> " +
        LP.t("com.1n") +
        "</span>" +
        '<button type="button" class="btn btn-chico" data-mp="borrar">' +
        LP.t("com.1o") +
        "</button></div>"
      );
    }
    var vacia =
      !D.productos().length &&
      !D.ventas().length &&
      D.clientes().every(function (c) {
        return c.id === "CL-0000";
      });
    if (!vacia) return "";
    return (
      '<div class="tarjeta mb" id="mp-vacia"><h3>' +
      LP.t("com.1p") +
      '</h3><p class="sub">' +
      LP.t("com.1q") +
      "</p>" +
      '<div class="grupo-botones">' +
      (LP.permisos.puede("catalogo:editar")
        ? '<a class="btn btn-primario" href="#/catalogo/nuevo">' +
          LP.t("com.1r") +
          " " +
          LP.util.esc(LP.voc("producto", { art: "un" })) +
          "</a>"
        : "") +
      (LP.permisos.puede("clientes:editar")
        ? '<a class="btn" href="#/clientes/nuevo">' +
          LP.t("com.1r") +
          " " +
          LP.util.esc(LP.voc("cliente", { art: "un" })) +
          "</a>"
        : "") +
      '<button type="button" class="btn" data-mp="cargar">' +
      LP.t("com.1s") +
      "</button></div></div>"
    );
  }
  /** Acciones de los botones de bloquePrueba() y de Configuración. */
  function accionPrueba(que) {
    var D = LP.datos,
      ui = LP.ui;
    if (que === "cargar") {
      if (D.cargarDemo()) {
        ui.toast(LP.t("com.1t"));
        ui.refrescar();
      } else ui.avisar(LP.t("com.1u"), LP.t("com.1v"));
      return Promise.resolve();
    }
    return ui
      .confirmar(LP.t("com.1w"), { titulo: LP.t("com.1o"), textoSi: LP.t("com.1o"), peligro: true })
      .then(function (si) {
        if (si) {
          D.borrarDemo();
          ui.toast(LP.t("com.1x"));
          ui.refrescar();
        }
      });
  }
  function enlazarPrueba(el) {
    LP.ui.al(el, "click", "[data-mp]", function (b) {
      accionPrueba(b.getAttribute("data-mp"));
    });
  }

  return {
    insigniaPrueba: insigniaPrueba,
    bloquePrueba: bloquePrueba,
    accionPrueba: accionPrueba,
    enlazarPrueba: enlazarPrueba,
    etiquetaVariante: etiquetaVariante,
    insigniaSugerido: insigniaSugerido,
    precioHtml: precioHtml,
    precioProductoHtml: precioProductoHtml,
    textoExistencias: textoExistencias,
    insigniaStock: insigniaStock,
    textoBuscable: textoBuscable,
    elegirCliente: elegirCliente,
    elegirVariante: elegirVariante,
    selectorVariante: selectorVariante,
    firma: firma,
    paginador: paginador,
    urlMapa: urlMapa,
    urlWhatsApp: urlWhatsApp,
  };
})();
