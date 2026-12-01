"use strict";
var assert = require("node:assert/strict"),
  vm = require("node:vm"),
  fs = require("node:fs"),
  path = require("node:path");
var EMP = "e0000000-0000-4000-8000-000000000001",
  OTRA = "e0000000-0000-4000-8000-000000000002";
var ID = "b0000000-0000-4000-8000-000000000001",
  OP = "a0000000-0000-4000-8000-000000000001";
var PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
function mundo() {
  var m = {
    sesion: { empresaId: EMP, usuarioId: "u1" },
    archivos: new Map(),
    eventos: [],
    subidas: 0,
    descargas: 0,
    fallo: "",
    estado: "guardado",
  };
  var producto = { foto: PNG, remoto: { foto: PNG } },
    variante = { foto: PNG, remoto: { foto: PNG } };
  var cliente = {
    storage: {
      from: function (b) {
        assert.equal(b, "routero-fotos");
        return {
          upload: async function (ruta, blob, opts) {
            m.subidas++;
            m.eventos.push("subir");
            assert.equal(opts.upsert, false);
            if (m.fallo === "permiso") return { error: { statusCode: 403, message: "sin permiso" } };
            if (typeof m.fallo === "number") return { error: { statusCode: m.fallo, message: "Storage rechazó" } };
            if (m.archivos.has(ruta)) return { error: { statusCode: 400, message: "Asset already exists" } };
            m.archivos.set(ruta, blob);
            if (m.fallo === "respuesta") {
              m.fallo = "";
              throw new Error("respuesta perdida");
            }
            return { data: { path: ruta } };
          },
          download: async function (ruta) {
            m.descargas++;
            if (m.alDescargar) await m.alDescargar();
            if (!m.archivos.has(ruta)) return { error: new Error("sin red") };
            return { data: m.archivos.get(ruta) };
          },
        };
      },
    },
  };
  var ctx = {
    console: console,
    URL: URL,
    Blob: Blob,
    fetch: fetch,
    AbortSignal: AbortSignal,
    atob: atob,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    Promise: Promise,
    document: {
      querySelectorAll: function () {
        return [];
      },
      addEventListener: function () {},
    },
    FileReader: class {
      readAsDataURL(blob) {
        blob.arrayBuffer().then((b) => {
          this.result = "data:" + blob.type + ";base64," + Buffer.from(b).toString("base64");
          this.onload();
        });
      }
    },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  require("./ayuda_i18n").preparar(ctx);
  ctx.LP = {
    util: {
      esc: function (s) {
        return String(s).replace(/"/g, "&quot;");
      },
    },
    login: {
      activo: true,
      sesion: function () {
        return m.sesion;
      },
      cliente: function () {
        return cliente;
      },
    },
    syncEntidad: {
      activo: function () {
        return true;
      },
    },
    datos: {
      producto: function () {
        return producto;
      },
      variante: function () {
        return { variante: variante };
      },
      colaCambio: function () {},
      remotoAplicado: async function () {
        m.eventos.push("persistir");
      },
      estado: function () {
        return m.estado;
      },
    },
  };
  ["07-fotos.js", "08-fotos-storage.js"].forEach(function (f) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../public/js", f), "utf8"), ctx, { filename: f });
  });
  m.ctx = ctx;
  m.F = ctx.LP.fotosStorage;
  m.producto = producto;
  m.variante = variante;
  m.c = { empresaId: EMP, usuarioId: "u1", sb: cliente };
  m.op = { op_id: OP, id: ID, empresa_id: EMP, entidad: "productos", accion: "aplicar", cambios: { foto: PNG } };
  return m;
}
async function main() {
  var m = mundo(),
    ruta = EMP + "/productos/" + ID + "/" + OP + ".png",
    ref = "storage:" + ruta;
  assert(m.F.esReferencia(ref));
  assert.equal(m.ctx.LP.fotos.validar(ref), ref);
  [
    ref + "?token=x",
    ref.replace(".png", ".svg"),
    ref.replace("/productos/", "/../"),
    ref.replace(".png", "Xpng"),
  ].forEach(function (v) {
    assert.equal(m.F.esReferencia(v), false);
  });
  m.fallo = "respuesta";
  await assert.rejects(m.F.prepararOperacion(m.c, m.op), /respuesta perdida/);
  assert.equal(m.op.cambios.foto, PNG);
  await m.F.prepararOperacion(m.c, m.op);
  assert.equal(m.archivos.size, 1);
  assert.equal(m.subidas, 2);
  assert.equal(m.op.cambios.foto, ref);
  assert.equal(m.producto.foto, ref);
  assert.equal(m.producto.remoto.foto, ref);
  assert(m.eventos.indexOf("subir") < m.eventos.indexOf("persistir"));
  assert.equal(JSON.stringify(m.op).includes("base64"), false);
  await m.F.prepararOperacion(m.c, m.op);
  assert.equal(m.subidas, 2);
  assert.equal(await m.F.cargar(ref), PNG);
  assert.equal(m.descargas, 0);
  m.sesion = { empresaId: OTRA, usuarioId: "u1" };
  assert.equal(await m.F.cargar(ref), "");
  assert.equal(m.descargas, 0);
  m.sesion = { empresaId: EMP, usuarioId: "u2" };
  assert.equal(await m.F.cargar(ref), PNG);
  assert.equal(m.descargas, 1); // la memoria de u1 no se comparte
  m = mundo();
  m.fallo = "permiso";
  await assert.rejects(m.F.prepararOperacion(m.c, m.op), function (e) {
    return e.code === "42501";
  });
  assert.equal(m.op.cambios.foto, PNG);
  assert.equal(m.eventos.includes("persistir"), false);
  m = mundo();
  m.producto.foto = ""; // una edición posterior no se pisa al confirmar la anterior
  await m.F.prepararOperacion(m.c, m.op);
  assert.equal(m.producto.foto, "");
  m = mundo();
  m.op.entidad = "variantes";
  m.op.accion = "variante.guardar";
  m.op.cambios = { datos: { foto: PNG } };
  await m.F.prepararOperacion(m.c, m.op);
  assert(m.op.cambios.datos.foto.includes("/variantes/"));
  assert.equal(m.variante.foto, m.op.cambios.datos.foto);
  m = mundo();
  m.archivos.set(ruta, await (await fetch(PNG)).blob());
  m.alDescargar = async function () {
    m.sesion = null;
  };
  assert.equal(await m.F.cargar(ref), "");
  m = mundo();
  m.estado = "error";
  await assert.rejects(m.F.prepararOperacion(m.c, m.op), /No se guardó/);
  m = mundo();
  m.op.cambios.foto = "";
  await m.F.prepararOperacion(m.c, m.op);
  assert.equal(m.subidas, 0);
  for (var status of [400, 401, 403, 404, 413, 429, 503]) {
    m = mundo();
    m.fallo = status;
    await assert.rejects(m.F.prepararOperacion(m.c, m.op), function (e) {
      return (
        e.status === status &&
        e.code ===
          (status === 403
            ? "42501"
            : status === 401
              ? "AUTH_REQUIRED"
              : status === 429 || status === 503
                ? undefined
                : "22023")
      );
    });
  }
  // Foto del paquete local (ruta relativa): se pide con fetch al mismo origen; un 404 es permanente.
  var LOCAL = "datos-empresas/la-popular/fotos/prueba.webp";
  m = mundo();
  m.op.cambios.foto = LOCAL;
  m.ctx.fetch = async function () {
    return { ok: false, status: 404 };
  };
  await assert.rejects(m.F.prepararOperacion(m.c, m.op), function (e) {
    return e.code === "22023";
  });
  m = mundo();
  m.op.cambios.foto = LOCAL;
  m.ctx.fetch = async function () {
    throw new TypeError("Failed to fetch");
  };
  await assert.rejects(m.F.prepararOperacion(m.c, m.op), function (e) {
    return e instanceof TypeError;
  });
  // Foto propia (data URL): se convierte a Blob sin fetch (la CSP del sitio no permite fetch de data:), también sin red.
  m = mundo();
  m.ctx.fetch = async function () {
    throw new Error("fetch no debe usarse con data:");
  };
  await m.F.prepararOperacion(m.c, m.op);
  assert.equal(m.subidas, 1);
  assert(m.op.cambios.foto.startsWith("storage:"));
  assert.equal(m.archivos.values().next().value.type, "image/png");
  console.log("✓ Fotos privadas: subida, reintentos, persistencia, aislamiento, errores permanentes y transitorios");
}
main().catch(function (e) {
  console.error(e);
  process.exitCode = 1;
});
