/* =====================================================================
   24-catalogo.js — Catálogo de productos y variantes
   Rutas: #/catalogo   #/catalogo/nuevo (?de=ID para duplicar)   #/catalogo/ID
   Un producto tiene variantes = tamaño × sabor. Precio por CAJA en centavos.
   Variantes sin precio (sinPrecio) muestran "Precio por definir".
   Variantes "sugeridas" (sugerido:true) se aceptan o se quitan aquí.
   ===================================================================== */
(function () {
  "use strict";
  var U = LP.util,
    ui = LP.ui,
    D = LP.datos,
    IC = LP.ui.IC,
    C = LP.comun;

  LP.pantallas.catalogo = {
    render: function (el, args, q) {
      if (args[0] === "nuevo") return editor(el, null, q.de);
      if (args[0]) return editor(el, D.producto(args[0]), undefined, q.v);
      lista(el, q);
    },
  };

  function estadoStock(v) {
    var e = v.existencias || 0;
    if (e <= 0) return LP.t("com.7");
    if (v.minimo > 0 && e < v.minimo) return LP.t("com.a");
    return "";
  }
  function insigniasProducto(p) {
    var act = p.variantes.filter(function (v) {
      return v.activo !== false;
    });
    var r = [];
    if (p.demo) r.push(ui.insignia(LP.t("com.1l"), "neutro"));
    if (p.activo === false) r.push(ui.insignia("Inactivo", "neutro"));
    if (p.aplicaSodaTax) r.push(ui.insignia(LP.t("lista.d"), "naranja"));
    var sp = act.filter(function (v) {
      return v.sinPrecio;
    }).length;
    if (sp) r.push(ui.insignia(sp === act.length ? LP.t("com.3") : sp + " " + LP.t("cat.1"), "aviso"));
    var sug = act.filter(function (v) {
      return v.sugerido;
    }).length;
    if (sug) r.push(ui.insignia(LP.t("com.1") + (sug > 1 ? " (" + sug + ")" : ""), "info"));
    var bajos = act.filter(function (v) {
      return D.estadoStock(v) === "bajo";
    }).length;
    var agot = act.filter(function (v) {
      var st = D.estadoStock(v);
      return st === "agotado" || st === "negativo";
    }).length;
    if (bajos) r.push(ui.insignia(LP.t("com.a"), "aviso"));
    if (agot) r.push(ui.insignia(LP.t("com.7"), "peligro"));
    return r.join(" ");
  }

  /* ---------------- Lista ---------------- */
  function copiarLista(todos) {
    var lineas = [];
    todos.forEach(function (p) {
      if (p.activo === false) return;
      p.variantes.forEach(function (v) {
        if (v.activo !== false && !v.sugerido) lineas.push("• " + D.descripcion(p, v));
      });
    });
    if (!lineas.length) {
      ui.avisar(LP.t("cat.2"), LP.t("cat.3"));
      return;
    }
    var texto = LP.marca.nombreCorto(D.config()) + " " + LP.t("cat.4") + lineas.join("\n");
    function copiaManual() {
      ui.modal({
        titulo: LP.t("cat.3"),
        html:
          '<div class="campo"><label for="k-whatsapp-texto">' +
          LP.t("cat.5") +
          '</label><textarea id="k-whatsapp-texto" rows="10" readonly></textarea></div>',
        alMontar: function (el) {
          el.querySelector("#k-whatsapp-texto").value = texto;
        },
        botones: [{ texto: LP.t("sync.12") }],
      });
    }
    if (!navigator.clipboard || !navigator.clipboard.writeText) {
      copiaManual();
      return;
    }
    navigator.clipboard.writeText(texto).then(function () {
      ui.toast(LP.t("cat.6"));
    }, copiaManual);
  }

  var urlFoto = function (valor) {
    try {
      var url = new URL(valor);
      return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
    } catch (e) {
      return "";
    }
  };
  function fotoHtml(p, tamano) {
    return LP.fotos.miniaturaHtml(p, null, tamano);
  }

  function lista(el, q) {
    var editar = LP.permisos.puede("catalogo:editar");
    LP.lista.reiniciar("catalogo");
    var cfg = D.config(),
      todos = D.productos();
    var nVar = 0,
      nSin = 0,
      nSug = 0;
    todos.forEach(function (p) {
      p.variantes.forEach(function (v) {
        nVar++;
        if (v.activo !== false && v.sinPrecio) nSin++;
        if (v.activo !== false && v.sugerido) nSug++;
      });
    });
    ui.encabezado(
      LP.t("perm.e"),
      U.plural(todos.length, LP.voc("producto"), LP.voc("producto", { plural: true })) +
        " · " +
        U.plural(nVar, LP.t("lista.p"), LP.t("pl.presentaciones")) +
        " · " +
        nSin +
        " " +
        LP.t("cat.1"),
      '<button type="button" class="btn btn-secundario" data-a="copiar-lista">' +
        LP.t("cat.7") +
        "</button>" +
        (editar
          ? '<a class="btn btn-primario" href="#/catalogo/nuevo">' + IC.mas + esc(LP.voc.nuevo("producto")) + "</a>"
          : ""),
      function (btn, a) {
        if (a === "copiar-lista") copiarLista(todos);
      }
    );
    el.innerHTML =
      '<div id="k-montaje"></div>' +
      (editar && LP.pers.modulo("importar")
        ? '<div class="chips mt-s"><a class="chip" href="#/config/importar-productos">' +
          IC.subir +
          LP.t("pers.11") +
          "</a></div>"
        : "");
    LP.lista.montar(el.querySelector("#k-montaje"), {
      ctx: "catalogo",
      idQ: "k-q",
      especiales: editar,
      verInactivos: true,
      mostrarSoda: true,
      esp: q && q.filtro ? q.filtro : undefined,
      href: editar
        ? function (x) {
            return "#/catalogo/" + x.p.id + "?v=" + encodeURIComponent(x.v.id);
          }
        : undefined,
      vacioHtml: function () {
        return ui.vacio(
          LP.t("com.h") + " " + LP.voc("producto", { plural: true }) + " " + LP.t("cli.1l"),
          LP.t("fx.cambieBusqueda", { x: LP.voc("producto", { art: "un" }) }),
          '<a class="btn btn-primario" href="#/catalogo/nuevo">+ ' + esc(LP.voc.nuevo("producto")) + "</a>"
        );
      },
      htmlProducto: function (ps) {
        return (
          '<div class="tarjeta mt-s"><div class="lista-filas">' +
          ps
            .map(function (g) {
              var p = g.p,
                act = g.vars.filter(function (v) {
                  return v.activo !== false;
                });
              var tamanos = [];
              act.forEach(function (v) {
                if (v.tamano && tamanos.indexOf(v.tamano) < 0) tamanos.push(v.tamano);
              });
              var stock = act.reduce(function (s, v) {
                return s + (v.existencias || 0);
              }, 0);
              var cargado =
                D.controlInventario() &&
                act.some(function (v) {
                  return D.inventarioCargado(v.id);
                });
              return (
                "<" +
                (editar ? 'a href="#/catalogo/' + esc(p.id) + '"' : "div") +
                ' class="fila-lista">' +
                fotoHtml(p, 56) +
                '<div class="crece"><div class="nombre-fila">' +
                esc(p.nombre) +
                '</div><div class="sub">' +
                esc(p.categoria) +
                " · " +
                U.plural(act.length, LP.t("lista.p"), LP.t("pl.presentaciones")) +
                (tamanos.length ? " · " + esc(tamanos.slice(0, 4).join(", ")) + (tamanos.length > 4 ? "…" : "") : "") +
                "</div>" +
                '<div class="mt-s">' +
                insigniasProducto(p) +
                '</div></div><div class="derecha"><div class="negrita">' +
                C.precioProductoHtml(p) +
                '</div><div class="sub">' +
                (cargado && LP.pers.modulo("inventario")
                  ? U.plural(stock, LP.voc("unidad"), LP.voc("unidad", { plural: true }))
                  : "") +
                "</div></div></" +
                (editar ? "a" : "div") +
                ">"
              );
            })
            .join("") +
          "</div></div>"
        );
      },
    });
  }

  /* ---------------- Editor de producto ---------------- */
  function varianteVacia(tamano, sabor) {
    return {
      id: "",
      sabor: sabor || "",
      tamano: tamano || "",
      unidades: null,
      oz: null,
      sku: "",
      precio: 0,
      desde: false,
      sinPrecio: true,
      costo: null,
      existencias: 0,
      minimo: 0,
      activo: true,
      _nueva: true,
      _inicial: 0,
    };
  }

  function editor(el, original, deId, resaltarV) {
    var cfg = D.config();
    var nuevo = !original;
    var p;
    if (original) p = U.clonar(original);
    else if (deId && D.producto(deId)) {
      p = U.clonar(D.producto(deId));
      p.id = "";
      p.nombre += " " + LP.t("fx.copia");
      p.variantes.forEach(function (v) {
        v.id = "";
        v.existencias = 0;
        v._nueva = true;
        v._inicial = 0;
        delete v.sugerido;
      });
    } else
      p = {
        id: "",
        nombre: "",
        categoria: cfg.categorias[0] || "",
        aplicaSodaTax: false,
        notas: "",
        activo: true,
        variantes: [],
      };
    var tamanos = [],
      sabores = [];

    ui.encabezado(
      nuevo ? (deId ? LP.t("perf.7") + " " + LP.voc("producto") : LP.voc.nuevo("producto")) : p.nombre,
      nuevo
        ? LP.t("cat.8")
        : p.categoria + " · " + U.plural(p.variantes.length, LP.t("lista.p"), LP.t("pl.presentaciones")),
      '<a class="btn btn-secundario" href="#/catalogo">' + IC.atras + LP.t("perm.e") + "</a>"
    );
    var sug = p.variantes.filter(function (v) {
      return v.sugerido && v.activo !== false;
    }).length;
    el.innerHTML =
      (!nuevo
        ? '<div class="grupo-botones mb"><a class="btn" href="#/catalogo/nuevo?de=' +
          esc(p.id) +
          '">' +
          LP.t("perf.7") +
          "</a>" +
          '<button type="button" class="btn ' +
          (p.activo === false ? "" : "btn-peligro-borde") +
          '" data-a="activo">' +
          (p.activo === false ? LP.t("cat.9") : LP.t("cat.a")) +
          "</button></div>"
        : "") +
      (sug
        ? '<div class="aviso-caja info mb"><span style="flex:1">' +
          LP.t("cat.b") +
          " " +
          U.plural(sug, LP.t("pl.sabor"), LP.t("pl.sabores")) +
          " <b>" +
          LP.t("com.1") +
          "</b>" +
          LP.t("cat.c") +
          "</span>" +
          '<button type="button" class="btn btn-chico" data-a="aceptar-todos">' +
          LP.t("cat.d") +
          '</button><button type="button" class="btn btn-chico btn-peligro-borde" data-a="quitar-todos">' +
          LP.t("cat.e") +
          "</button></div>"
        : "") +
      '<fieldset class="seccion"><legend>' +
      LP.t("pers.c") +
      '</legend><div class="rejilla r2">' +
      '<div class="campo"><label for="pf-nombre" class="obligatorio">' +
      LP.t("cli.g") +
      '</label><input id="pf-nombre" name="nombre" value="' +
      esc(p.nombre) +
      '"' +
      (nuevo ? " data-autofocus" : "") +
      ' placeholder="' +
      esc(LP.t("cat.ejm")) +
      '"></div>' +
      '<div class="campo"><label for="pf-cat" class="obligatorio">' +
      LP.t("com.l") +
      '</label><select id="pf-cat" name="categoria">' +
      ui.opciones(cfg.categorias, p.categoria) +
      '<option value="__nueva">' +
      LP.t("cat.f") +
      '</option></select><input id="pf-cat-nueva" class="entrada oculto mt-s" placeholder="' +
      esc(LP.t("cat.g")) +
      '"></div>' +
      '<div class="campo"><label for="pf-notas">' +
      LP.t("pos.u") +
      '</label><input id="pf-notas" name="notas" value="' +
      esc(p.notas) +
      '"></div>' +
      '<div class="campo"><label for="pf-foto">' +
      LP.t("cat.h") +
      '</label><input type="url" id="pf-foto" name="fotoUrl" value="' +
      esc(p.fotoUrl) +
      '"></div>' +
      '<div class="campo"><span class="etiqueta">' +
      LP.t("cat.i") +
      '</span><div class="fila"><span id="pf-foto-vista"></span>' +
      (LP.fotos.puedeEditar()
        ? '<button type="button" class="btn" data-a="foto-producto">' +
          LP.t("cat.j") +
          '</button><button type="button" class="btn btn-secundario" data-a="quitar-foto-producto">' +
          LP.t("cat.k") +
          "</button>"
        : "") +
      '</div><span class="ayuda">' +
      LP.t("cat.l") +
      "</span></div>" +
      '<div class="campo"><span class="etiqueta">' +
      LP.t("cat.m") +
      '</span><label class="casilla"><input type="checkbox" id="pf-soda"' +
      (p.aplicaSodaTax ? " checked" : "") +
      "> " +
      LP.t("cat.n") +
      "</label></div>" +
      "</div></fieldset>" +
      LP.campos.formHtml("productos", p.campos, { deshabilitado: !LP.permisos.puede("catalogo:editar") }) +
      '<fieldset class="seccion"><legend>' +
      LP.t("cat.o") +
      '</legend><p class="sub mb">' +
      LP.t("cat.p") +
      '</p><div class="rejilla r2">' +
      '<div class="campo"><span class="etiqueta">' +
      LP.t("cat.q") +
      '</span><div class="chips-edit" id="pf-tamanos"></div></div>' +
      '<div class="campo"><span class="etiqueta">' +
      LP.t("cat.r") +
      '</span><div class="chips-edit" id="pf-sabores"></div></div></div>' +
      '<div class="fila mt"><button type="button" class="btn btn-azul" data-a="combinar">' +
      LP.t("cat.s") +
      '</button><button type="button" class="btn" data-a="agregar-una">' +
      IC.mas +
      LP.t("cat.t") +
      '</button><span class="sub" id="pf-combi-info"></span></div></fieldset>' +
      '<fieldset class="seccion"><legend>' +
      LP.t("cat.u") +
      '<span id="pf-nvar">0</span>)</legend><p class="sub mb">' +
      LP.t("cat.v") +
      " " +
      U.dinero(cfg.margenPorCaja) +
      " " +
      LP.t("cat.w") +
      "</p>" +
      '<div id="pf-var" class="lista-variantes"></div></fieldset>' +
      '<div class="fila" style="justify-content:flex-end"><a class="btn btn-grande" href="#/catalogo">' +
      LP.t("app.a") +
      '</a><button type="button" class="btn btn-primario btn-grande" data-a="guardar">' +
      LP.t("cat.x") +
      "</button></div>";

    /* --- chips de tamaños/sabores --- */
    function chips(cont, lista) {
      var pintando = false;
      function pintarChips() {
        if (pintando) return;
        pintando = true;
        cont.innerHTML =
          lista
            .map(function (t, i) {
              return (
                '<span class="chip-x">' +
                esc(t) +
                '<button type="button" data-x="' +
                i +
                '" aria-label="' +
                esc(LP.t("com.quitar", { x: t })) +
                '">×</button></span>'
              );
            })
            .join("") +
          '<input type="text" enterkeyhint="done" placeholder="' +
          (lista.length ? LP.t("cat.y") : cont.id === "pf-tamanos" ? LP.t("cat.z") : LP.t("cat.10")) +
          '" aria-label="' +
          (cont.id === "pf-tamanos" ? LP.t("cat.11") : LP.t("cat.12")) +
          '">';
        var inp = cont.querySelector("input");
        inp.addEventListener("keydown", function (ev) {
          if (ev.key === "Enter" || ev.key === ",") {
            ev.preventDefault();
            agregar(inp);
          } else if (ev.key === "Backspace" && !inp.value && lista.length) {
            lista.pop();
            pintarChips();
            cont.querySelector("input").focus();
          }
        });
        inp.addEventListener("blur", function () {
          if (inp.value.trim()) agregar(inp, true);
        });
        pintando = false;
      }
      function agregar(inp, sinFoco) {
        var t = inp.value.trim().replace(/,$/, "");
        inp.value = ""; // se vacía ANTES de redibujar: al quitar el campo se dispara "blur" y no debe agregarse dos veces
        if (t && lista.indexOf(t) < 0) lista.push(t);
        pintarChips();
        if (!sinFoco) cont.querySelector("input").focus();
      }
      ui.al(cont, "click", "[data-x]", function (b) {
        lista.splice(+b.getAttribute("data-x"), 1);
        pintarChips();
      });
      pintarChips();
    }
    chips(el.querySelector("#pf-tamanos"), tamanos);
    chips(el.querySelector("#pf-sabores"), sabores);

    /* --- foto del producto --- */
    function vistaFotoProducto() {
      el.querySelector("#pf-foto-vista").innerHTML = LP.fotos.miniaturaHtml(p, null, 96);
    }
    LP.fotos.enlazar(el);
    vistaFotoProducto();

    /* --- tabla de variantes --- */
    var tb = el.querySelector("#pf-var");
    /** Campo con etiqueta visible para la tarjeta de una presentación. */
    function campoVar(i, k, etiqueta, valor, extra) {
      extra = extra || {};
      var id = "pv-" + i + "-" + k;
      return (
        '<div class="campo ' +
        (extra.clase || "") +
        '"><label for="' +
        id +
        '">' +
        esc(etiqueta) +
        "</label>" +
        '<input id="' +
        id +
        '" data-i="' +
        i +
        '" data-k="' +
        k +
        '" value="' +
        esc(valor === null || valor === undefined ? "" : valor) +
        '"' +
        (extra.modo ? ' inputmode="' + extra.modo + '"' : "") +
        (extra.ph ? ' placeholder="' + esc(extra.ph) + '"' : "") +
        (extra.resaltar ? ' class="resaltar-precio"' : "") +
        ">" +
        (extra.ayuda || "") +
        "</div>"
      );
    }
    /** Cada presentación es una tarjeta de dos renglones (sin desplazamiento lateral). */
    function pintarVariantes() {
      el.querySelector("#pf-nvar").textContent = p.variantes.length;
      tb.innerHTML = p.variantes.length
        ? p.variantes
            .map(function (v, i) {
              var sinP = !v.precio;
              return (
                '<div class="var-tarjeta' +
                (v.activo === false ? " inactiva" : "") +
                (resaltarV && v.id === resaltarV ? " resaltada" : "") +
                '" data-fila="' +
                i +
                '">' +
                (v.sugerido
                  ? '<div class="fila mb" style="gap:8px">' +
                    C.insigniaSugerido() +
                    '<button type="button" class="btn btn-chico btn-ok" data-a="aceptar" data-i="' +
                    i +
                    '">' +
                    LP.t("cat.13") +
                    '</button><button type="button" class="btn btn-chico btn-peligro-borde" data-a="quitar-sug" data-i="' +
                    i +
                    '">' +
                    LP.t("asis.l") +
                    "</button></div>"
                  : "") +
                '<div class="var-r1">' +
                campoVar(i, "tamano", LP.t("lista.l"), v.tamano, { ph: LP.t("cat.z") }) +
                campoVar(i, "sabor", LP.t("cat.14"), v.sabor, { ph: LP.t("cat.10") }) +
                campoVar(i, "unidades", LP.t("cat.ucaja"), v.unidades, { modo: "numeric" }) +
                campoVar(i, "oz", LP.t("cat.15"), v.oz, { modo: "decimal" }) +
                campoVar(i, "sku", "SKU", v.sku) +
                "</div>" +
                '<div class="var-r2">' +
                campoVar(i, "precio", LP.t("cat.16"), v.precio ? U.centavosATexto(v.precio) : "", {
                  modo: "decimal",
                  ph: LP.t("cat.17"),
                  resaltar: sinP,
                  ayuda: sinP
                    ? '<span class="precio-por-definir" style="font-size:0.75rem">' + LP.t("com.3") + "</span>"
                    : "",
                }) +
                '<div class="campo"><span class="etiqueta">' +
                LP.t("com.4") +
                '</span><label class="casilla-celda"><input type="checkbox" data-i="' +
                i +
                '" data-k="desde"' +
                (v.desde ? " checked" : "") +
                ' aria-label="' +
                esc(LP.t("cat.desde")) +
                '"></label></div>' +
                (LP.permisos.puede("costos:ver")
                  ? campoVar(
                      i,
                      "costo",
                      LP.t("cat.18"),
                      v.costo !== null && v.costo !== undefined ? U.centavosATexto(v.costo) : "",
                      {
                        modo: "decimal",
                        ayuda:
                          '<button type="button" class="btn btn-chico" data-a="sugerido" data-i="' +
                          i +
                          '">' +
                          LP.t("cat.19") +
                          "</button>",
                      }
                    )
                  : "") +
                (v._nueva
                  ? campoVar(i, "_inicial", LP.t("cat.1a"), v._inicial || "", { modo: "numeric" })
                  : '<div class="campo"><span class="etiqueta">' +
                    LP.t("cat.1b") +
                    '</span><div class="valor-fijo num">' +
                    (v.existencias || 0) +
                    ' <span class="sub">' +
                    LP.t("cat.2d") +
                    "</span></div></div>") +
                campoVar(i, "minimo", LP.t("ini.p"), v.minimo || "", { modo: "numeric" }) +
                '<div class="campo"><span class="etiqueta">' +
                LP.t("cat.1c") +
                '</span><label class="casilla-celda"><input type="checkbox" data-i="' +
                i +
                '" data-k="activo"' +
                (v.activo !== false ? " checked" : "") +
                ' aria-label="' +
                esc(LP.t("cat.act")) +
                '"></label></div>' +
                '<div class="campo"><span class="etiqueta">&nbsp;</span><button type="button" class="btn-icono peligro" data-a="borrar-var" data-i="' +
                i +
                '" aria-label="' +
                esc(LP.t("cat.qpres")) +
                '">' +
                IC.basura +
                "</button></div>" +
                "</div>" +
                (LP.fotos.puedeEditar()
                  ? '<div class="var-foto fila mt-s"><span class="etiqueta">' +
                    LP.t("fotos.1") +
                    "</span>" +
                    LP.fotos.miniaturaHtml(p, v, 48) +
                    '<button type="button" class="btn btn-chico" data-a="foto-var" data-i="' +
                    i +
                    '">' +
                    LP.t("cat.j") +
                    "</button>" +
                    '<button type="button" class="btn btn-chico btn-secundario" data-a="quitar-foto-var" data-i="' +
                    i +
                    '">' +
                    LP.t("cat.k") +
                    "</button>" +
                    '<span class="sub">' +
                    (LP.fotos.validar(v.foto) ? LP.t("cat.1d") : LP.t("cat.1e")) +
                    "</span></div>"
                  : "") +
                "</div>"
              );
            })
            .join("")
        : ui.vacio(LP.t("cat.1f"), LP.t("cat.1g"));
    }
    tb.addEventListener("input", function (ev) {
      var i = ev.target.getAttribute("data-i"),
        k = ev.target.getAttribute("data-k");
      if (i === null || !k) return;
      var v = p.variantes[+i],
        val = ev.target.value;
      if (k === "desde" || k === "activo") {
        v[k] = ev.target.checked;
        return;
      }
      if (k === "precio") {
        var c = U.aCentavos(val);
        v.precio = c && c > 0 ? c : 0;
        v.sinPrecio = !v.precio;
        ev.target.classList.toggle("resaltar-precio", !v.precio);
        return;
      }
      if (k === "costo") {
        var co = U.aCentavos(val);
        v.costo = co === null ? null : co;
        return;
      }
      if (k === "unidades" || k === "minimo" || k === "_inicial") {
        var n = U.aEntero(val);
        v[k] = n === null ? (k === "unidades" ? null : 0) : n;
        return;
      }
      if (k === "oz") {
        var o = parseFloat(val);
        v.oz = isFinite(o) && o > 0 ? o : null;
        return;
      }
      v[k] = val;
    });
    tb.addEventListener("change", function (ev) {
      if (ev.target.type === "checkbox") {
        var v = p.variantes[+ev.target.getAttribute("data-i")];
        v[ev.target.getAttribute("data-k")] = ev.target.checked;
        pintarVariantes();
      }
    });

    /** Cambios "rápidos" de sugeridos: se guardan en el acto (también en el original). */
    function cambioRapido(ids, fn) {
      var orig = D.producto(p.id);
      p.variantes.forEach(function (v) {
        if (ids.indexOf(v.id) >= 0) fn(v);
      });
      if (orig) {
        orig.variantes.forEach(function (v) {
          if (ids.indexOf(v.id) >= 0) fn(v);
        });
        D.guardarProducto(orig);
      }
    }

    ui.al(el, "click", "[data-a]", function (b) {
      var a = b.getAttribute("data-a"),
        i = +b.getAttribute("data-i");
      if (a === "combinar") {
        var ts = tamanos.length ? tamanos : [""],
          ss = sabores.length ? sabores : [""];
        if (!tamanos.length && !sabores.length) {
          ui.toast(LP.t("cat.1h"), { tipo: "aviso" });
          return;
        }
        var n = 0;
        ts.forEach(function (t) {
          ss.forEach(function (s) {
            if (
              p.variantes.some(function (v) {
                return v.tamano === t && v.sabor === s;
              })
            )
              return;
            var nv = varianteVacia(t, s);
            var oz = /(\d+(?:\.\d+)?)\s*oz/i.exec(t);
            if (oz) nv.oz = parseFloat(oz[1]);
            p.variantes.push(nv);
            n++;
          });
        });
        el.querySelector("#pf-combi-info").textContent = n
          ? LP.t("cat.1i") + " " + U.plural(n, LP.t("lista.p"), LP.t("pl.presentaciones")) + "."
          : LP.t("cat.1j");
        pintarVariantes();
      } else if (a === "agregar-una") {
        p.variantes.push(varianteVacia());
        pintarVariantes();
        var ins = tb.querySelectorAll('[data-k="tamano"]');
        ins[ins.length - 1].focus();
      } else if (a === "sugerido") {
        var v = p.variantes[i];
        if (v.costo === null || v.costo === undefined) {
          ui.toast(LP.t("cat.1k"), { tipo: "aviso" });
          return;
        }
        v.precio = D.precioSugerido(v.costo);
        v.sinPrecio = false;
        pintarVariantes();
        ui.toast(LP.t("cat.1l") + " " + U.dinero(v.precio));
      } else if (a === "borrar-var") {
        var vb = p.variantes[i];
        if (vb.id && D.varianteUsada(vb.id)) {
          ui.confirmar(LP.t("cat.1m"), { titulo: LP.t("cat.1n"), textoSi: LP.t("cat.1o") }).then(function (si) {
            if (si) {
              vb.activo = false;
              pintarVariantes();
            }
          });
        } else {
          p.variantes.splice(i, 1);
          pintarVariantes();
        }
      } else if (a === "foto-producto" || a === "foto-var" || a === "quitar-foto-producto" || a === "quitar-foto-var") {
        if (!LP.fotos.puedeEditar()) return;
        var dueno = /var$/.test(a) ? p.variantes[i] : p;
        var refrescar = function () {
          if (dueno === p) vistaFotoProducto();
          else pintarVariantes();
        };
        if (/^quitar/.test(a)) {
          dueno.foto = "";
          dueno.fotoQuitada = true; // fotoQuitada: la fusión de la semilla no la vuelve a poner
          if (dueno === p) {
            p.fotoUrl = "";
            el.querySelector("#pf-foto").value = "";
          }
          refrescar();
          ui.toast(LP.t("cat.1p"));
        } else {
          LP.fotos.elegir(
            function (d) {
              dueno.foto = d;
              delete dueno.fotoQuitada;
              refrescar();
              ui.toast(LP.t("cat.1q"));
            },
            function (e) {
              ui.avisar(e.message, LP.t("fotos.1"));
            }
          );
        }
      } else if (a === "aceptar") {
        cambioRapido([p.variantes[i].id], function (v) {
          delete v.sugerido;
        });
        pintarVariantes();
        ui.toast(LP.t("cat.1r"));
      } else if (a === "quitar-sug") {
        cambioRapido([p.variantes[i].id], function (v) {
          v.activo = false;
        });
        pintarVariantes();
        ui.toast(LP.t("cat.1s"));
      } else if (a === "aceptar-todos" || a === "quitar-todos") {
        var ids = p.variantes
          .filter(function (v) {
            return v.sugerido && v.activo !== false;
          })
          .map(function (v) {
            return v.id;
          });
        ui.confirmar(
          (a === "aceptar-todos" ? LP.t("cat.1t") + " " : LP.t("cat.1u") + " ") +
            LP.t("fx.xDeNombre", {
              x: U.plural(ids.length, LP.t("pl.sabor_sugerido"), LP.t("pl.sabores_sugeridos")),
              nombre: p.nombre,
            }),
          {
            titulo: a === "aceptar-todos" ? LP.t("cat.1v") : LP.t("cat.1w"),
            textoSi: a === "aceptar-todos" ? LP.t("cat.d") : LP.t("cat.1x"),
            peligro: a !== "aceptar-todos",
          }
        ).then(function (si) {
          if (!si) return;
          cambioRapido(
            ids,
            a === "aceptar-todos"
              ? function (v) {
                  delete v.sugerido;
                }
              : function (v) {
                  v.activo = false;
                }
          );
          ui.toast(LP.t("login.2x"));
          ui.refrescar();
        });
      } else if (a === "activo") {
        var orig = D.producto(p.id);
        ui.confirmar(orig.activo === false ? LP.t("cat.1y") : LP.t("cat.1z"), {
          titulo: orig.activo === false ? LP.t("login.2l") : LP.t("cat.a"),
          textoSi: orig.activo === false ? LP.t("login.2l") : LP.t("cat.1o"),
          peligro: orig.activo !== false,
        }).then(function (si) {
          if (si) {
            orig.activo = orig.activo === false;
            D.guardarProducto(orig);
            ui.toast(LP.t("cli.2q"));
            ui.refrescar();
          }
        });
      } else if (a === "guardar") guardar();
    });
    var selCat = el.querySelector("#pf-cat");
    selCat.addEventListener("change", function () {
      el.querySelector("#pf-cat-nueva").classList.toggle("oculto", selCat.value !== "__nueva");
      if (selCat.value === "__nueva") el.querySelector("#pf-cat-nueva").focus();
    });

    function revisar() {
      ui.toast(LP.t("form.revisar"), { tipo: "aviso", grupo: "form-revisar" });
    }
    function guardar() {
      // pasa lo escrito en los chips sin Enter
      ui.limpiarErrores(el);
      p.nombre = el.querySelector("#pf-nombre").value.trim();
      p.categoria = selCat.value === "__nueva" ? el.querySelector("#pf-cat-nueva").value.trim() : selCat.value;
      p.notas = el.querySelector("#pf-notas").value.trim();
      var foto = el.querySelector("#pf-foto").value.trim();
      if (foto && !urlFoto(foto)) {
        ui.errorCampo(el, "fotoUrl", LP.t("cat.20"));
        revisar();
        return;
      }
      p.fotoUrl = urlFoto(foto);
      if (p.foto) p.foto = LP.fotos.validar(p.foto);
      p.variantes.forEach(function (v) {
        if (v.foto) v.foto = LP.fotos.validar(v.foto);
      });
      p.aplicaSodaTax = el.querySelector("#pf-soda").checked;
      if (!p.nombre) {
        ui.errorCampo(el, "nombre", LP.t("cat.21"));
        revisar();
        return;
      }
      if (!p.categoria) {
        ui.errorCampo(el, "categoria", LP.t("cat.22"));
        revisar();
        return;
      }
      var cp = LP.campos.leer(el, "productos", p.campos); // campos personalizados (valores por id del campo; ver js/28-campos.js)
      if (cp.error) {
        revisar();
        return;
      }
      if (Object.keys(cp.valores).length || p.campos) p.campos = cp.valores;
      if (!p.variantes.length) {
        ui.avisar(LP.t("cat.23"), LP.t("cat.24"));
        return;
      }
      var claves = {};
      for (var i = 0; i < p.variantes.length; i++) {
        var v = p.variantes[i];
        v.tamano = (v.tamano || "").trim();
        v.sabor = (v.sabor || "").trim();
        var k = v.tamano + "|" + v.sabor + "|" + (v.unidades || "");
        if (claves[k]) {
          ui.avisar(LP.t("cat.25") + " " + C.etiquetaVariante(v) + LP.t("cat.26"), LP.t("cat.27"));
          return;
        }
        claves[k] = true;
        v.sinPrecio = !v.precio;
        if (!v.precio) v.precio = 0;
      }
      var otro = D.productos().filter(function (x) {
        return x.id !== p.id && U.normalizar(x.nombre) === U.normalizar(p.nombre) && x.categoria === p.categoria;
      })[0];
      var paso =
        otro && nuevo
          ? ui.confirmar(LP.t("cat.28") + otro.nombre + LP.t("cat.29") + " " + otro.categoria + LP.t("cat.2a"), {
              titulo: LP.t("cli.1b"),
              textoSi: LP.t("cat.2b"),
            })
          : Promise.resolve(true);
      paso.then(function (si) {
        if (!si) return;
        var iniciales = [];
        p.variantes.forEach(function (v) {
          if (v._nueva && v._inicial > 0) iniciales.push(v);
          delete v._nueva;
        });
        var guardado = D.guardarProducto(p);
        if (iniciales.length)
          D.recibirMercancia(
            iniciales.map(function (v) {
              var c = v._inicial;
              delete v._inicial;
              return { varianteId: v.id, cajas: c };
            }),
            LP.t("cat.1a")
          );
        guardado.variantes.forEach(function (v) {
          delete v._inicial;
        });
        ui.toast(LP.t("cat.2c") + " " + guardado.nombre);
        ui.ir("catalogo/" + guardado.id);
      });
    }
    pintarVariantes();
    var rv = el.querySelector(".var-tarjeta.resaltada");
    if (rv && rv.scrollIntoView)
      setTimeout(function () {
        rv.scrollIntoView({ block: "center" });
      }, 50);
  }
})();
