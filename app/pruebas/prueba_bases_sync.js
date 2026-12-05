/* =====================================================================
   pruebas/prueba_bases_sync.js — Bases de la empresa en la sincronización por entidad (Node puro)
   Carga los archivos reales js/01-almacen.js y js/04-sync-entidad.js (con IndexedDB falso) y un servidor falso con la
   misma semántica que el esquema consolidado (originalmente la migración 20261121000500_routero_bases): routero_base_guardar (idempotente, versión, una predeterminada por
   tipo), routero_camion_guardar con base_salida_id / base_estacionamiento_id y cambios_desde con bases (y, a un chofer, los
   camiones de sus rutas). La prueba contra PostgreSQL real está en pruebas/prueba_bases_pg.js.
   Uso: node pruebas/prueba_bases_sync.js
   ===================================================================== */
"use strict";
var assert = require("node:assert/strict");
var A = require("./ayuda_sync_entidad.js");
var EMP = A.EMP,
  USR = A.USR,
  CAM = A.CAM,
  CHO = A.CHO,
  randomUUID = A.randomUUID,
  arrancar = A.arrancar,
  asentar = A.asentar,
  reposo = A.reposo,
  ops = A.ops;
var DESP = "a0000000-0000-4000-8000-0000000000d2",
  VEND = "a0000000-0000-4000-8000-0000000000e3";
var cola = [];
function prueba(n, f) {
  cola.push([n, f]);
}

function crearServidor() {
  var s = { rev: 0, bases: {}, camiones: {}, rutas: {}, ops: {}, llamadas: [], desconectado: false };
  // every company has its config row (crear_empresa, migration 20261203000900); the company's settings travel with routero_aplicar
  s.config = { version: 1, datos: {}, revision: ++s.rev };
  function poner(t, id, fila) {
    var v = s[t][id] || {};
    s[t][id] = Object.assign({}, v, fila, { id: id, revision: ++s.rev });
    return s[t][id];
  }
  s.poner = poner;
  function err(m, c) {
    return { error: { message: m, code: c || "" } };
  }
  function idem(a, sol, fn) {
    var k = JSON.stringify(sol),
      prev = s.ops[a.p_op];
    if (prev) return prev.k !== k ? err("id de operacion reutilizado", "22023") : { data: prev.r };
    var r = fn();
    if (r.error) return r;
    s.ops[a.p_op] = { k: k, r: r.data };
    return r;
  }
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var H = {
    routero_aplicar: function (a, q) {
      if (a.p_entidad !== "config") return err("sin permiso", "42501");
      if (q.rol !== "dueno") return err("sin permiso", "42501");
      return idem(a, ["config", a.p_version, a.p_cambios], function () {
        if (a.p_version !== s.config.version) return { data: { estado: "conflicto_o_inaccesible" } };
        s.config = {
          version: s.config.version + 1,
          datos: Object.assign({}, s.config.datos, a.p_cambios),
          revision: ++s.rev,
        };
        return { data: { estado: "aplicada", version: s.config.version, revision: s.rev } };
      });
    },
    routero_base_guardar: function (a, q) {
      if (q.rol !== "dueno" && q.rol !== "despacho") return err("sin permiso", "42501");
      return idem(a, ["base", a.p_version, a.p_base], function () {
        var b = a.p_base,
          fila = s.bases[b.id],
          nuevos = Object.assign({}, b);
        delete nuevos.id;
        if (a.p_version === 0 && (!b.nombre || !b.tipos || !b.direccion)) return err("base invalida", "22023");
        if (b.nombre !== undefined && (!String(b.nombre).trim() || b.nombre.length > 80))
          return err("campo invalido: nombre", "22023");
        var d;
        if (a.p_version === 0) {
          if (fila) return { data: { estado: "conflicto" } };
          d = Object.assign(
            { activo: true, defecto_salida: false, defecto_estacionamiento: false, notas: "", lat: null, lng: null },
            nuevos
          );
        } else {
          if (!fila || fila.version !== a.p_version) return { data: { estado: "conflicto" } };
          d = Object.assign({}, fila.datos, nuevos);
        }
        if (
          (d.defecto_salida && (!d.tipos.includes("salida") || !d.activo)) ||
          (d.defecto_estacionamiento && (!d.tipos.includes("estacionamiento") || !d.activo))
        )
          return err("campo invalido: predeterminada", "22023");
        fila = poner("bases", b.id, { version: a.p_version === 0 ? 1 : fila.version + 1, datos: d });
        ["defecto_salida", "defecto_estacionamiento"].forEach(function (k) {
          if (d[k] && k in b)
            Object.keys(s.bases).forEach(function (o) {
              if (o !== b.id && s.bases[o].datos[k]) {
                var f = s.bases[o];
                poner("bases", o, {
                  version: f.version + 1,
                  datos: Object.assign(
                    {},
                    f.datos,
                    (function () {
                      var x = {};
                      x[k] = false;
                      return x;
                    })()
                  ),
                });
              }
            });
        });
        return { data: { estado: "aplicada", base_id: b.id, version: fila.version, revision: s.rev } };
      });
    },
    routero_camion_guardar: function (a, q) {
      if (q.rol !== "dueno" && q.rol !== "despacho") return err("sin permiso", "42501");
      return idem(a, ["camion", a.p_version, a.p_camion], function () {
        var c = a.p_camion,
          fila = s.camiones[c.id],
          nuevos = Object.assign({}, c);
        delete nuevos.id;
        var tipo = { base_salida_id: "salida", base_estacionamiento_id: "estacionamiento" };
        for (var k in tipo)
          if (c[k] && !(s.bases[c[k]] && s.bases[c[k]].datos.tipos.includes(tipo[k])))
            return err("base invalida", "22023");
        if (a.p_version === 0) {
          if (fila) return { data: { estado: "conflicto" } };
          fila = poner("camiones", c.id, { version: 1, datos: Object.assign({ activo: true }, nuevos) });
        } else {
          if (!fila || fila.version !== a.p_version) return { data: { estado: "conflicto" } };
          fila = poner("camiones", c.id, { version: fila.version + 1, datos: Object.assign({}, fila.datos, nuevos) });
        }
        return { data: { estado: "aplicada", camion_id: c.id, version: fila.version, revision: s.rev } };
      });
    },
    routero_choferes: function () {
      return { data: [{ usuario_id: CHO, correo: "chofer@x.com" }] };
    },
    routero_cambios_desde: function (a, q) {
      if (a.p_revision > s.rev)
        return { data: { estado: "cursor_invalido", revision: s.rev, hay_mas: false, cambios: [] } };
      var todas = [],
        chofer = q.rol === "chofer",
        vend = q.rol === "vendedor";
      function emp(e, id, rev, f) {
        if (rev > a.p_revision)
          todas.push({ entidad: e, id: id, revision: rev, baja: false, fila: JSON.parse(JSON.stringify(f)) });
      }
      if (!chofer && !vend)
        emp("config", a.p_empresa, s.config.revision, {
          id: a.p_empresa,
          version: s.config.version,
          datos: s.config.datos,
        });
      if (!vend)
        Object.keys(s.bases).forEach(function (id) {
          emp("bases", id, s.bases[id].revision, s.bases[id]);
        });
      if (!chofer && !vend)
        Object.keys(s.camiones).forEach(function (id) {
          emp("camiones", id, s.camiones[id].revision, s.camiones[id]);
        });
      if (chofer)
        Object.keys(s.camiones).forEach(function (id) {
          var rs = Object.keys(s.rutas)
            .map(function (r) {
              return s.rutas[r];
            })
            .filter(function (r) {
              return r.camion_id === id && r.chofer_id === q.usuarioId;
            });
          if (rs.length)
            emp(
              "camiones",
              id,
              Math.max.apply(
                null,
                [s.camiones[id].revision].concat(
                  rs.map(function (r) {
                    return r.revision;
                  })
                )
              ),
              s.camiones[id]
            );
        });
      todas.sort(function (x, y) {
        return x.revision - y.revision;
      });
      return { data: { estado: "ok", revision: s.rev, hay_mas: false, cambios: todas } };
    },
  };
  s.cliente = function (ses) {
    var quien = { rol: ses.rol, usuarioId: ses.usuarioId };
    return {
      rpc: function (nombre, args) {
        return {
          abortSignal: async function () {
            s.llamadas.push({ nombre: nombre, args: JSON.parse(JSON.stringify(args)) });
            if (s.desconectado) return { error: { message: "TypeError: Failed to fetch", code: "" } };
            if (!H[nombre])
              return {
                error: { message: "Could not find the function public." + nombre, code: "PGRST202" },
                status: 404,
              }; // como PostgREST
            return H[nombre](JSON.parse(JSON.stringify(args)), quien);
          },
        };
      },
      channel: function () {
        var ch = {
          on: function () {
            return ch;
          },
          subscribe: function () {
            return ch;
          },
        };
        return ch;
      },
    };
  };
  s.poner("camiones", CAM, { version: 1, datos: { nombre: "Camión 1", capacidad: 400, chofer_id: CHO, activo: true } });
  s.poner("rutas", "10000000-0000-4000-8000-000000000001", {
    version: 1,
    camion_id: CAM,
    chofer_id: CHO,
    fecha: "2026-11-25",
  });
  return s;
}
function ses(rol, id) {
  return { rol: rol, empresaId: EMP, usuarioId: id, nombre: rol, correo: rol + "@x.com", empresa: "E" };
}
function disp(srv, rol, id) {
  return arrancar(A.nuevoMundo({ srv: srv, cerrojo: { tomado: false }, sinCompacto: true, sesion: ses(rol, id) }));
}
var BODEGA = "b0000000-0000-4000-8000-0000000000a1",
  LOTE = "b0000000-0000-4000-8000-0000000000a2",
  PATIO = "b0000000-0000-4000-8000-0000000000a3";
function base(id, nombre, tipos, o) {
  return Object.assign(
    {
      id: id,
      nombre: nombre,
      tipos: tipos,
      direccion: nombre + " St 1",
      notas: "",
      lat: null,
      lng: null,
      activo: true,
      defectoSalida: false,
      defectoEstacionamiento: false,
    },
    o || {}
  );
}
function porId(l, id) {
  return l.filter(function (x) {
    return x.id === id;
  })[0];
}

var srv, a, b, c;
prueba(
  "Dueño: crea dos bases y asigna una a su camión; el alta de la base va ANTES que el camión que la usa",
  async function () {
    srv = crearServidor();
    a = await disp(srv, "dueno", USR);
    await reposo(a);
    srv.desconectado = true;
    var cfg = a.D.config();
    cfg.bases = [
      base(BODEGA, "Warehouse", ["salida", "estacionamiento"], {
        defectoSalida: true,
        notas: "Gate 1234",
        lat: 39.9259,
        lng: -75.1196,
      }),
      base(LOTE, "Night Lot", ["estacionamiento"], { defectoEstacionamiento: true }),
    ];
    porId(cfg.camiones, CAM).baseSalidaId = BODEGA;
    porId(cfg.camiones, CAM).baseEstacionamientoId = LOTE;
    a.D.guardarConfig(cfg);
    await asentar(a);
    var acciones = Array.from(ops(a))
      .filter(function (o) {
        return o.entidad !== "config"; // the company's settings go out on their own; the order that matters is bases before trucks
      })
      .map(function (o) {
        return o.accion + ":" + o.id.slice(-2);
      });
    A.eq(acciones.slice(0, 2), ["base.guardar:a1", "base.guardar:a2"], acciones.join());
    var opCam = ops(a).filter(function (o) {
      return o.entidad === "camiones";
    })[0];
    var opsBase = ops(a)
      .filter(function (o) {
        return o.entidad === "bases";
      })
      .map(function (o) {
        return o.op_id;
      });
    A.eq(Array.from(opCam.depende_de).sort(), opsBase.slice().sort(), "el camión espera el alta de sus dos bases");
    srv.desconectado = false;
    await a.S.sincronizar();
    assert.equal(
      ops(a).length,
      0,
      JSON.stringify(
        ops(a).map(function (o) {
          return [o.accion, o.estado, o.error];
        })
      )
    );
    assert.equal(Object.keys(srv.bases).length, 2);
    assert.equal(srv.camiones[CAM].datos.base_salida_id, BODEGA);
    assert.equal(srv.camiones[CAM].datos.base_estacionamiento_id, LOTE);
    var d = srv.bases[BODEGA].datos;
    assert.equal(d.notas, "Gate 1234");
    assert.equal(d.lat, 39.9259);
    assert.equal(d.defecto_salida, true);
    assert.equal(porId(a.D.config().bases, BODEGA).version, 1);
  }
);

prueba("Otro dispositivo (despacho) recibe las bases y la asignación del camión", async function () {
  b = await disp(srv, "despacho", DESP);
  await reposo(b);
  var l = b.D.config().bases;
  assert.equal(l.length, 2);
  var w = porId(l, BODEGA);
  assert.equal(w.nombre, "Warehouse");
  A.eq(w.tipos, ["salida", "estacionamiento"]);
  assert.equal(w.defectoSalida, true);
  assert.equal(w.lat, 39.9259);
  assert.equal(w.notas, "Gate 1234");
  var cam = porId(b.D.config().camiones, CAM);
  assert.equal(cam.baseSalidaId, BODEGA);
  assert.equal(cam.baseEstacionamientoId, LOTE);
});

prueba(
  "Chofer: recibe las bases y SOLO su camión con sus bases (la tarjeta de ruta puede mostrarlas)",
  async function () {
    c = await disp(srv, "chofer", CHO);
    await reposo(c);
    assert.equal(c.D.config().bases.length, 2);
    var cam = porId(c.D.config().camiones, CAM);
    assert.ok(cam, "recibe el camión de su ruta");
    assert.equal(cam.baseSalidaId, BODEGA);
    srv.poner("camiones", "f0000000-0000-4000-8000-0000000000ff", {
      version: 1,
      datos: { nombre: "Ajeno", capacidad: 1, activo: true },
    });
    await c.S.sincronizar();
    assert.equal(c.D.config().camiones.length, 1, "no recibe camiones de otras rutas");
    var v = await disp(srv, "vendedor", VEND);
    await reposo(v);
    assert.equal(v.D.config().bases.length, 0, "el vendedor no recibe bases");
    var cv = v.D.config();
    cv.bases = [base("b0000000-0000-4000-8000-0000000000b9", "X", ["salida"])];
    v.D.guardarConfig(cv);
    await asentar(v);
    assert.equal(
      ops(v).filter(function (o) {
        return o.entidad === "bases";
      }).length,
      0,
      "sin permiso no genera operaciones"
    );
  }
);

prueba(
  "Cambiar la predeterminada: la que la suelta va primero y el servidor deja una sola; el otro dispositivo converge",
  async function () {
    var cfg = a.D.config();
    cfg.bases.push(base(PATIO, "North Yard", ["salida"], { defectoSalida: true }));
    porId(cfg.bases, BODEGA).defectoSalida = false;
    a.D.guardarConfig(cfg);
    assert.equal(ops(a)[0].id, BODEGA, "primero la que suelta la marca");
    await asentar(a);
    assert.equal(
      ops(a).length,
      0,
      JSON.stringify(
        ops(a).map(function (o) {
          return [o.accion, o.estado, o.error];
        })
      )
    );
    var marcadas = Object.keys(srv.bases).filter(function (k) {
      return srv.bases[k].datos.defecto_salida;
    });
    assert.deepEqual(marcadas, [PATIO]);
    await b.S.sincronizar();
    A.eq(
      b.D.config()
        .bases.filter(function (x) {
          return x.defectoSalida;
        })
        .map(function (x) {
          return x.id;
        }),
      [PATIO]
    );
    assert.equal(porId(b.D.config().bases, BODEGA).version, srv.bases[BODEGA].version);
  }
);

prueba(
  "Desactivar una base (no hay borrado) y quitar la elección del camión (vuelve a la predeterminada) se sincronizan",
  async function () {
    var cfg = a.D.config();
    porId(cfg.bases, LOTE).activo = false;
    porId(cfg.bases, LOTE).defectoEstacionamiento = false;
    porId(cfg.camiones, CAM).baseEstacionamientoId = "";
    a.D.guardarConfig(cfg);
    await asentar(a);
    assert.equal(
      ops(a).length,
      0,
      JSON.stringify(
        ops(a).map(function (o) {
          return [o.accion, o.estado, o.error];
        })
      )
    );
    assert.equal(srv.bases[LOTE].datos.activo, false);
    assert.equal(srv.camiones[CAM].datos.base_estacionamiento_id, null);
    await b.S.sincronizar();
    assert.equal(porId(b.D.config().bases, LOTE).activo, false);
    assert.equal(porId(b.D.config().camiones, CAM).baseEstacionamientoId, "");
  }
);

prueba(
  "Conflicto: dos personas cambian la misma base; la segunda queda por revisar sin pisar a la primera",
  async function () {
    var cb = b.D.config();
    porId(cb.bases, PATIO).nombre = "Yard (despacho)";
    srv.desconectado = true;
    b.D.guardarConfig(cb);
    await asentar(b);
    var ca = a.D.config();
    porId(ca.bases, PATIO).nombre = "Yard (dueño)";
    a.D.guardarConfig(ca);
    srv.desconectado = false;
    await a.S.sincronizar();
    await b.S.sincronizar();
    assert.equal(srv.bases[PATIO].datos.nombre, "Yard (dueño)");
    assert.equal(
      ops(b).filter(function (o) {
        return o.estado === "conflicto";
      }).length,
      1
    );
  }
);

prueba(
  "Base de antes del inicio de sesión (id local): recibe un UUID y el camión que la usa la sigue",
  async function () {
    var s2 = crearServidor();
    var m = await disp(s2, "dueno", USR);
    await reposo(m);
    var cfg = m.D.config();
    cfg.bases = [base("BASE-1", "Old yard", ["salida"], { defectoSalida: true })];
    porId(cfg.camiones, CAM).baseSalidaId = "BASE-1";
    m.D.guardarConfig(cfg);
    await asentar(m);
    var ids = Object.keys(s2.bases);
    assert.equal(ids.length, 1);
    assert.match(ids[0], /^[0-9a-f-]{36}$/);
    assert.equal(m.D.config().bases[0].id, ids[0]);
    assert.equal(s2.camiones[CAM].datos.base_salida_id, ids[0]);
  }
);

prueba(
  "Rechazo del servidor (nombre inválido) deja la operación visible y no bloquea otras entidades",
  async function () {
    var s2 = crearServidor();
    var m = await disp(s2, "dueno", USR);
    await reposo(m);
    var cfg = m.D.config();
    cfg.bases = [base(BODEGA, "x".repeat(81), ["salida"])];
    m.D.guardarConfig(cfg);
    await asentar(m);
    assert.equal(ops(m).length, 1);
    assert.equal(ops(m)[0].estado, "rechazada");
    assert.equal(Object.keys(s2.bases).length, 0);
  }
);

(async function () {
  var ok = 0,
    mal = 0;
  for (var i = 0; i < cola.length; i++) {
    try {
      await cola[i][1]();
      console.log("✓ " + cola[i][0]);
      ok++;
    } catch (e) {
      console.log("✗ " + cola[i][0] + "\n   → " + (e && e.stack ? e.stack.split("\n").slice(0, 14).join("\n   ") : e));
      mal++;
    }
  }
  console.log(ok + " ✓   " + mal + " ✗");
  process.exit(mal ? 1 : 0);
})();
