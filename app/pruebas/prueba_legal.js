"use strict";
var DOM = require("./ayuda_dom_falso");
var fs = require("fs"),
  path = require("path"),
  vm = require("vm"),
  assert = require("node:assert/strict"),
  crypto = require("crypto"),
  cp = require("child_process");
var raiz = path.join(__dirname, "..");
async function main() {
  var estado = "guardado",
    meta = {},
    llamadas = [],
    fallar = true,
    sesion = { empresaId: "e1", usuarioId: "u1" },
    estadoUsuario = "u1",
    tokenCambio = false;
  var ctx = {
    console: console,
    crypto: crypto.webcrypto,
    Date: Date,
    Promise: Promise,
    setTimeout: setTimeout,
    document: Object.assign(DOM.documento(DOM.elemento("body")), {
      addEventListener: function () {},
    }),
    LP: {
      util: {
        esc: function (s) {
          return String(s);
        },
      },
      datos: {
        meta: function (k) {
          return meta[k];
        },
        guardarMeta: function (k, v) {
          meta[k] = v;
        },
        guardarAhora: async function () {},
        estado: function () {
          return estado;
        },
      },
      ui: { toast: function () {} },
      login: {
        sesion: function () {
          return sesion;
        },
        cliente: function () {
          return {
            rpc: async function (n, a) {
              llamadas.push({ n: n, a: a });
              if (n === "routero_legal_estado")
                return { data: { usuario_id: estadoUsuario, habilitado: false, vigente: true } };
              if (tokenCambio) return { error: { code: "PT401", message: "la sesion cambio" } };
              if (a.p_evento === "rechazo") return { error: { code: "42501", message: "sin permiso" } };
              return fallar
                ? { error: { message: "sin red" } }
                : { data: { id: a.p_evento, fecha_servidor: "2026-11-19T20:00:00Z" } };
            },
          };
        },
      },
    },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  require("./ayuda_i18n").preparar(ctx);
  ["09-legal-documentos.js", "09-legal.js"].forEach(function (f) {
    vm.runInContext(fs.readFileSync(path.join(raiz, "public", "js", f), "utf8"), ctx);
  });
  var docs = ctx.LP.LEGALES.documentos;
  Object.keys(docs).forEach(function (k) {
    assert.equal(docs[k].sha256, crypto.createHash("sha256").update(docs[k].texto).digest("hex"));
  });
  var F = ctx.LP.legal,
    html = (function () {
      var envoltura = DOM.elemento("div");
      envoltura.appendChild(F.casillas("registro"));
      return envoltura.innerHTML;
    })();
  assert.equal((html.match(/type="checkbox"/g) || []).length, 2);
  assert(!/checked(?:\s|>)/.test(html));
  assert(html.includes('data-legal-doc="terminos"'));
  assert(html.includes('data-legal-doc="privacidad"'));
  var t = { checked: false, focus: function () {} },
    p = { checked: false, focus: function () {} },
    err = { textContent: "" };
  var f = {
    querySelector: function (s) {
      return s === "[data-legal-terminos]" ? t : s === "[data-legal-privacidad]" ? p : err;
    },
    hasAttribute: function () {
      return false;
    },
    getAttribute: function () {
      return "cliente_guardar";
    },
  };
  var el = {
    querySelector: function (s) {
      return s === "[data-legal-contexto]" ? f : null;
    },
  };
  ctx.LP.LEGALES.config.publicado = false; // el borrador se prueba aunque legal/config.json ya esté publicado
  assert.equal(F.validar(el), false);
  t.checked = p.checked = true;
  assert.equal(F.validar(el), false, "un borrador nunca se acepta");
  ctx.LP.LEGALES.config.publicado = true;
  t.checked = false;
  assert.equal(F.validar(el), false);
  t.checked = true;
  p.checked = false;
  assert.equal(F.validar(el), false);
  p.checked = true;
  assert.equal(F.validar(el), true);
  var m = F.metadatosRegistro().routero_legal;
  assert.equal(m.terminos, true);
  assert.equal(m.privacidad, true);
  assert.equal(m.documentos.terminos.id, docs.terminos.id);
  assert.equal(m.ip, undefined);
  assert.equal(m.userAgent, undefined);
  await F.registrarActual("cliente_guardar");
  assert.equal(meta.legalPendientes.length, 1, "sin red queda la evidencia persistida");
  var id = meta.legalPendientes[0].id;
  fallar = false;
  await F.sincronizarPendientes();
  assert.equal(meta.legalPendientes.length, 0);
  assert.equal(llamadas[0].a.p_evento, id);
  assert.equal(llamadas[1].a.p_evento, id, "reintento idempotente");
  assert.equal(llamadas[0].a.p_usuario_esperado, "u1");
  assert.equal(F.validar(el), true);
  sesion = { empresaId: "e1", usuarioId: "u2" };
  await assert.rejects(F.registrarActual("cliente_guardar"), /sesión cambió/);
  assert.equal(meta.legalPendientes.length, 0, "no se atribuye al nuevo usuario");
  sesion = { empresaId: "e1", usuarioId: "u1" };
  assert.equal(F.validar(el), true);
  var a = JSON.parse(JSON.stringify(F.metadatosRegistro().routero_legal)),
    b = JSON.parse(JSON.stringify(a));
  a.id = "rechazo";
  b.id = "valida";
  a.empresaId = b.empresaId = "e1";
  a.usuarioId = b.usuarioId = "u1";
  meta.legalPendientes = [a, b];
  await F.sincronizarPendientes();
  assert.equal(meta.legalPendientes.length, 1, "un rechazo no impide enviar la evidencia independiente");
  assert.equal(meta.legalPendientes[0].id, "rechazo");
  assert.equal(F.cuentas().rechazadas, 1);
  b.id = "cambio-token";
  meta.legalPendientes = [b];
  tokenCambio = true;
  await assert.rejects(F.sincronizarPendientes(), function (e) {
    return e.code === "PT401";
  });
  assert.equal(meta.legalPendientes[0].estado, undefined, "un cambio temporal de token no rechaza la evidencia");
  tokenCambio = false;
  await F.sincronizarPendientes();
  assert.equal(meta.legalPendientes.length, 0);
  F.abandonar();
  estadoUsuario = "u2";
  await assert.rejects(F.antesDeSesion(ctx.LP.login.cliente(), "u1", "uno@test.invalid"), /cuenta cambió/);
  var ver = require("../herramientas/verificar-lanzamiento.js");
  var cfgReal = JSON.parse(fs.readFileSync(path.join(raiz, "legal/config.json"), "utf8"));
  var cfgVacia = Object.assign({}, cfgReal, {
    operador: "",
    correoPrivacidad: "",
    estadoOperador: "",
    fechaVigencia: "",
  });
  ["operador", "correoPrivacidad", "estadoOperador", "fechaVigencia"].forEach(function (k) {
    assert(ver.pendientes(cfgVacia).includes(k), "sin " + k + " debe bloquear");
  });
  assert(
    ver
      .pendientes(Object.assign({}, cfgVacia, { correoPrivacidad: "no-es-correo" }))
      .includes("correoPrivacidad válido")
  );
  var r = cp.spawnSync(process.execPath, ["herramientas/verificar-lanzamiento.js"], { cwd: raiz, encoding: "utf8" });
  if (cfgReal.publicado) {
    assert.equal(r.status, 0, r.stderr);
    assert(r.stdout.includes("Configuración comercial completa"));
  } else {
    assert.equal(r.status, 1);
    assert(r.stderr.includes("Lanzamiento comercial bloqueado"));
  }
  assert(
    ver.pendientes(Object.assign({}, cfgReal, { publicado: false })).includes("publicado"),
    "sin publicar debe bloquear"
  );
  var inv = JSON.parse(fs.readFileSync(path.join(raiz, "auditoria/imagenes.json"), "utf8"));
  assert(
    inv.imagenes.some(function (i) {
      return i.archivo.indexOf("iconos/") === 0;
    })
  );
  for (var im of inv.imagenes) {
    if (im.archivo.indexOf("datos-empresas/") === 0)
      assert.equal(im.licenciaComercialVerificada, false, "las fotos de una empresa no se verifican aquí");
    else if (im.licenciaComercialVerificada)
      assert(String(im.pruebaLicencia || "").trim().length > 20, "imagen verificada sin prueba: " + im.archivo);
    assert.equal(
      im.sha256,
      crypto
        .createHash("sha256")
        .update(
          fs.readFileSync(
            im.archivo.indexOf("datos-empresas/la-popular/") === 0
              ? path.join(
                  raiz,
                  "pruebas/datos-prueba/datos-empresas",
                  im.archivo.slice("datos-empresas/la-popular/".length)
                )
              : path.join(raiz, "public", im.archivo)
          )
        )
        .digest("hex")
    );
  }
  console.log(
    "✓ Legal: dos casillas, borradores bloqueados, huellas, evidencia offline/idempotente, lanzamiento e inventario de imágenes"
  );
}
main().catch(function (e) {
  console.error(String(e.stack || e).replace(/\n/g, " | "));
  process.exitCode = 1;
});
