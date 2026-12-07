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

  /** "Latas 12 oz · Cherry" */
  function etiquetaVariante(v) {
    var t = [v.tamano, v.sabor].filter(Boolean).join(" · ");
    return t || LP.t("com.2");
  }
  /** HTML del precio: ámbar si falta. */
  function precioHtml(v, precio) {
    if (v.sinPrecio && !precio) return '<span class="precio-por-definir">' + LP.t("com.3") + "</span>";
    var p = precio !== undefined ? precio : v.precio;
    return '<span class="num">' + U.dinero(p) + "</span>";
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
    var varios = conPrecio.some(function (v) {
      return v.precio !== min;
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
      ui.toast(LP.t("com.s") + " " + LP.voc("producto") + " " + LP.t("com.t"), { tipo: "aviso", titulo: p.nombre });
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
          (falta ? " resaltar-precio" : "") +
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
      limpiarErrores(cuerpo);
      var campoCajas = cuerpo.querySelector("#sv-cajas"),
        n = U.aEntero(campoCajas.value);
      if (!n || n < 1) {
        marcarError(
          campoCajas,
          LP.t("com.1c") + " " + LP.voc("unidad", { plural: true }) + " " + LP.t("com.1d"),
          campoCajas.closest(".cant-grande").parentNode
        );
        return false;
      }
      var precio = U.aCentavos(cuerpo.querySelector("#sv-precio").value);
      if (precio === null || precio <= 0) {
        marcarError(cuerpo.querySelector("#sv-precio"), LP.t("com.10") + " " + LP.voc("unidad") + ".");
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
  /** Inicio: "su empresa está vacía" (con el botón de material de prueba) o el aviso de que se está viendo material de prueba. Solo en empresas de Routero. Devuelve el elemento, o null. */
  function bloquePrueba() {
    var D = LP.datos;
    if (!D.empresaEspacio || !D.empresaEspacio() || (LP.permisos && !LP.permisos.puede("config:demo"))) return null;
    function crear(tag, clase, texto) {
      var e = document.createElement(tag);
      if (clase) e.className = Array.isArray(clase) ? clase.join(" ") : clase;
      if (texto !== undefined) e.textContent = texto;
      return e;
    }
    function boton(clase, accion, texto) {
      var b = crear("button", clase, texto);
      b.type = "button";
      b.setAttribute("data-mp", accion);
      return b;
    }
    if (D.hayDemo()) {
      var aviso = crear("div", ["aviso-caja", "aviso", "mb"]),
        texto = crear("span"),
        negrita = crear("b", "", LP.t("com.1m"));
      aviso.id = "mp-aviso";
      texto.style.flex = "1";
      texto.append(negrita, " " + LP.t("com.1n"));
      aviso.append(
        LP.ui.iconoSvg(LP.ui.FORMAS_TOAST.aviso, 20),
        texto,
        boton("btn btn-chico", "borrar", LP.t("com.1o"))
      );
      return aviso;
    }
    var vacia =
      !D.productos().length &&
      !D.ventas().length &&
      D.clientes().every(function (c) {
        return c.id === "CL-0000";
      });
    if (!vacia) return null;
    var tarjeta = crear("div", "tarjeta mb"),
      botones = crear("div", "grupo-botones");
    function agregar(clase, href, voc) {
      var a = crear("a", clase, LP.t("com.1r") + " " + LP.voc(voc, { art: "un" }));
      a.setAttribute("href", href);
      botones.appendChild(a);
    }
    tarjeta.id = "mp-vacia";
    if (LP.permisos.puede("catalogo:editar")) agregar("btn btn-primario", "#/catalogo/nuevo", "producto");
    if (LP.permisos.puede("clientes:editar")) agregar("btn", "#/clientes/nuevo", "cliente");
    botones.appendChild(boton("btn", "cargar", LP.t("com.1s")));
    tarjeta.append(crear("h3", "", LP.t("com.1p")), crear("p", "sub", LP.t("com.1q")), botones);
    return tarjeta;
  }
  /** Acciones de los botones de bloquePrueba() y de Configuración. */
  function accionPrueba(que) {
    var D = LP.datos,
      ui = LP.ui;
    if (que === "cargar") {
      if (D.cargarDemo()) {
        ui.toast(LP.t("com.1t"));
        ui.refrescar();
      } else ui.toast(LP.t("com.1u"), { tipo: "info", titulo: LP.t("com.1v") });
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

  /* ---------------- Empty states and field errors (DOM calls only) ---------------- */

  var SVG_NS = "http://www.w3.org/2000/svg";
  /** Line shapes (24x24 grid) for the empty-state illustrations; drawn inside a tinted circle. */
  var FORMAS_VACIO = {
    caja: [
      ["path", { d: "M4 8l8-4 8 4-8 4z" }],
      ["path", { d: "M4 8v8l8 4 8-4V8" }],
      ["path", { d: "M12 12v8" }],
    ],
    persona: [
      ["circle", { cx: "12", cy: "8", r: "3.5" }],
      ["path", { d: "M5 20c0-3.6 3.1-6 7-6s7 2.4 7 6" }],
    ],
    recibo: [
      ["path", { d: "M6 3h12v18l-3-2-3 2-3-2-3 2z" }],
      ["path", { d: "M9 8h6M9 12h6" }],
    ],
    camion: [
      ["path", { d: "M3 6h11v10H3z" }],
      ["path", { d: "M14 10h4l3 3v3h-7" }],
      ["circle", { cx: "7", cy: "17.5", r: "1.8" }],
      ["circle", { cx: "17", cy: "17.5", r: "1.8" }],
    ],
    monedas: [
      ["ellipse", { cx: "12", cy: "7", rx: "6", ry: "3" }],
      ["path", { d: "M6 7v5c0 1.7 2.7 3 6 3s6-1.3 6-3V7" }],
      ["path", { d: "M6 12v5c0 1.7 2.7 3 6 3s6-1.3 6-3v-5" }],
    ],
    grafica: [
      ["path", { d: "M4 20h16" }],
      ["path", { d: "M7 20v-6M12 20V6M17 20v-9" }],
    ],
    buscar: [
      ["circle", { cx: "11", cy: "11", r: "6" }],
      ["path", { d: "M20 20l-4.5-4.5" }],
    ],
  };
  /** 64x64 illustration: a soft tinted circle with a 2px round-capped line icon inside. */
  function iconoVacio(nombre) {
    var s = document.createElementNS(SVG_NS, "svg"),
      g = document.createElementNS(SVG_NS, "g"),
      fondo = document.createElementNS(SVG_NS, "circle");
    s.setAttribute("viewBox", "0 0 64 64");
    s.setAttribute("width", "64");
    s.setAttribute("height", "64");
    s.setAttribute("aria-hidden", "true");
    s.setAttribute("focusable", "false");
    s.setAttribute("class", "vacio-icono" + (nombre === "buscar" ? " vacio-icono-info" : ""));
    fondo.setAttribute("cx", "32");
    fondo.setAttribute("cy", "32");
    fondo.setAttribute("r", "32");
    fondo.setAttribute("class", "vacio-fondo");
    g.setAttribute("transform", "translate(16 16)");
    g.setAttribute("fill", "none");
    g.setAttribute("stroke", "currentColor");
    g.setAttribute("stroke-width", "2");
    g.setAttribute("stroke-linecap", "round");
    g.setAttribute("stroke-linejoin", "round");
    (FORMAS_VACIO[nombre] || FORMAS_VACIO.caja).forEach(function (f) {
      var e = document.createElementNS(SVG_NS, f[0]);
      Object.keys(f[1]).forEach(function (k) {
        e.setAttribute(k, f[1][k]);
      });
      g.appendChild(e);
    });
    s.append(fondo, g);
    return s;
  }
  /**
   * Friendly empty state. op = { icono, titulo, texto, accion:{texto, al, href, clase}, secundaria:{texto, al} }.
   * Returns a DOM element (.vacio). The primary action is a button, or a link when it has href.
   */
  function vacio(op) {
    var el = document.createElement("div"),
      t = document.createElement("h3"),
      acciones = document.createElement("div");
    el.className = "vacio vacio-amable";
    el.append(iconoVacio(op.icono));
    t.textContent = op.titulo;
    el.append(t);
    if (op.texto) {
      var p = document.createElement("p");
      p.className = "sub";
      p.textContent = op.texto;
      el.append(p);
    }
    acciones.className = "vacio-acciones";
    [op.accion, op.secundaria].forEach(function (a, i) {
      if (!a) return;
      var b = document.createElement(a.href ? "a" : "button");
      if (a.href) b.href = a.href;
      else b.type = "button";
      b.className = "btn " + (a.clase || (i === 0 ? "btn-primario" : ""));
      b.textContent = a.texto;
      if (a.al) b.addEventListener("click", a.al);
      acciones.append(b);
    });
    if (acciones.childNodes.length) el.append(acciones);
    return el;
  }
  /** Empty list: `nuevo` ({icono, titulo, texto, accion}) on first use, or "no results" with Clear filters when `filtrado`. */
  function vacioListado(filtrado, nuevo, limpiar) {
    if (!filtrado) return vacio(nuevo);
    return vacio({
      icono: "buscar",
      titulo: LP.t("vacio.sinResultados.t"),
      texto: LP.t("vacio.sinResultados.x"),
      secundaria: { texto: LP.t("vacio.limpiar"), al: limpiar },
    });
  }
  /** A row of "?" help buttons for a whole screen: items = [[clave, texto], ...] (texto = visible label and dialog title). */
  function filaAyudas(items) {
    var fila = document.createElement("div");
    fila.className = "fila-ayudas";
    items.forEach(function (it) {
      var etq = document.createElement("span"),
        caja = document.createElement("div");
      etq.className = "etiqueta";
      etq.textContent = it[1];
      caja.className = "etiqueta-ayuda";
      caja.append(etq, ui.ayuda(it[0], it[1]));
      fila.append(caja);
    });
    return fila;
  }
  /** Shows an inline message under a field: aria-invalid + aria-describedby to a .campo-error line (appended to `donde` or the field's .campo); focuses the first invalid field. */
  function marcarError(input, mensaje, donde) {
    if (!input.id) input.id = "campo-" + Math.random().toString(36).slice(2, 8);
    var id = input.id + "-err",
      caja = donde || input.closest(".campo") || input.parentNode,
      msg = document.getElementById(id);
    if (!msg) {
      msg = document.createElement("small");
      msg.id = id;
      msg.className = "campo-error";
      caja.append(msg);
    }
    msg.textContent = mensaje;
    input.setAttribute("aria-invalid", "true");
    input.setAttribute("aria-describedby", id);
    // the first invalid field (in page order) takes the focus and scrolls into view
    var raiz = input.closest("form, .modal") || document;
    var primero = raiz.querySelector('[aria-invalid="true"]');
    if (primero) {
      var d = primero.closest("details");
      if (d) d.open = true;
      if (primero.scrollIntoView) primero.scrollIntoView({ block: "center" });
      primero.focus({ preventScroll: true });
    }
    return msg;
  }
  /** Same as marcarError, finding the field by its name="" inside the form. Returns false when there is no such field. */
  function errorCampo(form, nombre, mensaje) {
    var i = form.querySelector('[name="' + nombre + '"]');
    if (!i) return false;
    marcarError(i, mensaje);
    return true;
  }
  /** Removes every inline error inside a form (or container). */
  function limpiarErrores(form) {
    form.querySelectorAll(".campo-error").forEach(function (m) {
      m.remove();
    });
    form.querySelectorAll('[aria-invalid="true"]').forEach(function (i) {
      i.removeAttribute("aria-invalid");
      i.removeAttribute("aria-describedby");
    });
  }
  return {
    vacio: vacio,
    filaAyudas: filaAyudas,
    vacioListado: vacioListado,
    marcarError: marcarError,
    errorCampo: errorCampo,
    limpiarErrores: limpiarErrores,
    insigniaPrueba: insigniaPrueba,
    bloquePrueba: bloquePrueba,
    accionPrueba: accionPrueba,
    enlazarPrueba: enlazarPrueba,
    etiquetaVariante: etiquetaVariante,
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
