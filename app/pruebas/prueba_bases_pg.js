/* =====================================================================
   pruebas/prueba_bases_pg.js — Bases de la empresa contra PostgreSQL REAL (esquema consolidado; las bases vienen de la migración original 20261121000500_routero_bases)
   Uso: PGURL=postgres://usuario:clave@localhost:5432 node pruebas/prueba_bases_pg.js
   Sin PGURL se omite (correr.js la salta). NUNCA apuntar PGURL a un Supabase real: crea y borra una base.
   Los archivos reales js/01-almacen.js y js/04-sync-entidad.js hablan con routero_base_guardar, routero_camion_guardar y
   routero_cambios_desde de verdad (rol authenticated, usuario del dispositivo en request.jwt.claim.sub):
   las bases y la asignación a los camiones llegan a un segundo dispositivo, al chofer (solo su camión) y NO a otra empresa.
   ===================================================================== */
"use strict";
var PGURL = process.env.PGURL;
if (!PGURL) {
  console.log("(omitida: falta PGURL, prueba contra PostgreSQL real)");
  process.exit(0);
}
var cp = require("node:child_process"),
  fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
var A = require("./ayuda_sync_entidad.js");
var RAIZ = path.join(__dirname, ".."),
  BD = "lp_bases_" + process.pid;
var EMP = A.EMP,
  CAM = A.CAM,
  USR = A.USR,
  CHOF = A.CHO;
var EMPB = "e0000000-0000-4000-8000-0000000000b2",
  USRB = "a0000000-0000-4000-8000-0000000000b2",
  CAMB = "f0000000-0000-4000-8000-0000000000b2";
var DESP = "a0000000-0000-4000-8000-0000000000d2",
  VEND = "a0000000-0000-4000-8000-000000000002";
var BODEGA = "b0000000-0000-4000-8000-0000000000a1",
  LOTE = "b0000000-0000-4000-8000-0000000000a2",
  PATIO = "b0000000-0000-4000-8000-0000000000a3";

function psql(url, sql, vars) {
  return new Promise(function (ok, mal) {
    var args = ["-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose"];
    Object.keys(vars || {}).forEach(function (k) {
      args.push("-v", k + "=" + vars[k]);
    });
    args.push(url);
    var p = cp.spawn("psql", args),
      out = "",
      err = "";
    p.stdout.on("data", function (d) {
      out += d;
    });
    p.stderr.on("data", function (d) {
      err += d;
    });
    p.on("close", function (code) {
      code === 0 ? ok(out) : mal(Object.assign(new Error(err.trim()), { stderr: err }));
    });
    p.stdin.end(sql);
  });
}
function baseUrl(db) {
  return PGURL.replace(/\/$/, "") + "/" + db;
}
async function consulta(sql) {
  return (await psql(baseUrl(BD), sql)).trim();
}
async function numero(sql) {
  return Number(await consulta(sql));
}
var FIRMAS = {
  routero_cambios_desde: { p_empresa: "uuid", p_revision: "bigint", p_limite: "integer" },
  routero_sync_compacto: {
    p_empresa: "uuid",
    p_modo: "text",
    p_tope: "bigint",
    p_corte: "date",
    p_dias: "integer",
    p_entidad: "text",
    p_despues: "uuid",
    p_limite: "integer",
    p_ventas: "uuid[]",
  },
  // the company settings now travel too (contract docs/SYNC_CAMPOS_2026-12-03.md): guardarConfig emits a config operation
  routero_aplicar: {
    p_empresa: "uuid",
    p_op: "uuid",
    p_entidad: "text",
    p_id: "uuid",
    p_version: "integer",
    p_cambios: "jsonb",
  },
  routero_base_guardar: { p_empresa: "uuid", p_op: "uuid", p_version: "integer", p_base: "jsonb" },
  routero_camion_guardar: { p_empresa: "uuid", p_op: "uuid", p_version: "integer", p_camion: "jsonb" },
  routero_choferes: { p_empresa: "uuid" },
};
function servidor(usuario) {
  var s = { llamadas: [], desconectado: false };
  s.cliente = function () {
    return {
      rpc: function (nombre, args) {
        return {
          abortSignal: async function () {
            s.llamadas.push({ nombre: nombre });
            if (s.desconectado) return { error: { message: "TypeError: Failed to fetch", code: "" } };
            var firma = FIRMAS[nombre],
              vars = { sub: usuario },
              llamada = [];
            Object.keys(firma).forEach(function (k, i) {
              if (args[k] === null || args[k] === undefined) {
                llamada.push(k + " => null::" + firma[k]);
                return;
              } // SQL NULL, like PostgREST
              vars["a" + i] =
                Array.isArray(args[k]) && /\[\]$/.test(firma[k])
                  ? "{" + args[k].join(",") + "}"
                  : typeof args[k] === "object"
                    ? JSON.stringify(args[k])
                    : String(args[k]); // arrays as SQL array literals
              llamada.push(k + " => :'a" + i + "'::" + firma[k]);
            });
            var sql =
              "set role authenticated;\nselect set_config('request.jwt.claim.sub', :'sub', false);\nselect public." +
              nombre +
              "(" +
              llamada.join(", ") +
              ")::text;\n";
            var salida;
            try {
              salida = await psql(baseUrl(BD), sql, vars);
            } catch (e) {
              var m = /ERROR:\s+(\w{5}):\s+(.*)/.exec(e.stderr || "");
              return { error: { message: m ? m[2] : e.message, code: m ? m[1] : "" } };
            }
            var lineas = salida.trim().split("\n");
            return { data: JSON.parse(lineas[lineas.length - 1]) };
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
  return s;
}
function dispositivo(usuario, rol, empresa) {
  var srv = servidor(usuario);
  return A.nuevoMundo({
    srv: srv,
    sesion: {
      rol: rol,
      empresaId: empresa || EMP,
      usuarioId: usuario,
      nombre: rol,
      correo: rol + "@x.com",
      empresa: "E",
    },
  });
}
async function preparar() {
  var admin = baseUrl("postgres");
  await psql(admin, "drop database if exists " + BD + ";\ncreate database " + BD + ";\n");
  await psql(
    admin,
    "do $$ begin create role anon; exception when duplicate_object then null; end $$;\ndo $$ begin create role authenticated; exception when duplicate_object then null; end $$;\n"
  );
  var boot = fs
    .readFileSync(path.join(RAIZ, "../supabase/pruebas/boot.sql"), "utf8")
    .split("\n")
    .filter(function (l) {
      return !/^create role/.test(l);
    })
    .join("\n");
  await psql(baseUrl(BD), boot);
  await psql(baseUrl(BD), fs.readFileSync(path.join(RAIZ, "../supabase/pruebas/storage_boot.sql"), "utf8"));
  // every migration in name order (the baseline schema first, then each later file)
  var dirMig = path.join(RAIZ, "../supabase/migrations");
  for (var mig of fs
    .readdirSync(dirMig)
    .filter(function (n) {
      return /\.sql$/.test(n);
    })
    .sort())
    await psql(baseUrl(BD), fs.readFileSync(path.join(dirMig, mig), "utf8"));
  var u = function (x) {
    return "'" + x + "'";
  };
  await psql(
    baseUrl(BD),
    [
      "insert into auth.users(id,email) values (" +
        u(USR) +
        ",'dueno@x.com'),(" +
        u(VEND) +
        ",'vend@x.com'),(" +
        u(CHOF) +
        ",'chofer@x.com'),(" +
        u(DESP) +
        ",'despacho@x.com'),(" +
        u(USRB) +
        ",'duenob@x.com');",
      "insert into public.empresas(id,nombre) values (" + u(EMP) + ",'Empresa A'),(" + u(EMPB) + ",'Empresa B');",
      // every company has its config row from creation (crear_empresa, migration 20261203000900)
      "insert into public.config(empresa_id,id,datos) values (" +
        u(EMP) +
        "," +
        u(EMP) +
        ",'{}'),(" +
        u(EMPB) +
        "," +
        u(EMPB) +
        ",'{}');",
      "insert into public.membresias(empresa_id,usuario_id,rol,activa) values (" +
        u(EMP) +
        "," +
        u(USR) +
        ",'dueno',true),(" +
        u(EMP) +
        "," +
        u(VEND) +
        ",'vendedor',true),(" +
        u(EMP) +
        "," +
        u(CHOF) +
        ",'chofer',true),(" +
        u(EMP) +
        "," +
        u(DESP) +
        ",'despacho',true),(" +
        u(EMPB) +
        "," +
        u(USRB) +
        ",'dueno',true);",
      "insert into public.camiones(empresa_id,id,datos) values (" +
        u(EMP) +
        "," +
        u(CAM) +
        ',\'{"nombre":"Camion 1","capacidad":400,"chofer_id":"' +
        CHOF +
        '","activo":true}\'),(' +
        u(EMP) +
        ',\'f0000000-0000-4000-8000-0000000000f2\',\'{"nombre":"Camion Ajeno","capacidad":10,"activo":true}\'),(' +
        u(EMPB) +
        "," +
        u(CAMB) +
        ',\'{"nombre":"Camion B","capacidad":300,"activo":true}\');',
      "insert into public.rutas(empresa_id,id,camion_id,chofer_id,fecha) values (" +
        u(EMP) +
        ",'10000000-0000-4000-8000-0000000000a1'," +
        u(CAM) +
        "," +
        u(CHOF) +
        ",'2026-11-25');",
    ].join("\n")
  );
}
async function limpiar() {
  try {
    await psql(baseUrl("postgres"), "drop database if exists " + BD + ";\n");
  } catch (e) {
    /* nada */
  }
}

var cola = [];
function prueba(n, f) {
  cola.push([n, f]);
}
function porId(l, id) {
  return Array.from(l).filter(function (x) {
    return x.id === id;
  })[0];
}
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
var D1, D2, D3, D4, DB;

prueba(
  "Dueño: crea dos bases y las asigna a su camión (alta de las bases antes que el camión); quedan en PostgreSQL",
  async function () {
    D1 = await A.arrancar(dispositivo(USR, "dueno"));
    assert.equal(D1.D.config().bases.length, 0);
    assert.ok(porId(D1.D.config().camiones, CAM));
    var cfg = D1.D.config();
    cfg.bases = [
      base(BODEGA, "Warehouse", ["salida", "estacionamiento"], {
        defectoSalida: true,
        notas: "Gate 1234",
        lat: 39.9259,
        lng: -75.1196,
      }),
      base(LOTE, "Night Lot", ["estacionamiento"], { defectoEstacionamiento: true }),
    ];
    var cam = porId(cfg.camiones, CAM);
    cam.baseSalidaId = BODEGA;
    cam.baseEstacionamientoId = LOTE;
    D1.D.guardarConfig(cfg);
    await A.asentar(D1);
    await D1.S.sincronizar();
    assert.equal(
      A.ops(D1).length,
      0,
      JSON.stringify(
        Array.from(A.ops(D1)).map(function (o) {
          return [o.accion, o.estado, o.error];
        })
      )
    );
    assert.equal(await numero("select count(*) from public.bases where empresa_id='" + EMP + "'"), 2);
    assert.equal(
      await consulta(
        "select datos->>'base_salida_id' || '/' || (datos->>'base_estacionamiento_id') from public.camiones where id='" +
          CAM +
          "'"
      ),
      BODEGA + "/" + LOTE
    );
    assert.equal(
      await consulta(
        "select datos->>'notas' || '|' || (datos->>'lat')::float8 || '|' || (datos->>'defecto_salida') from public.bases where id='" +
          BODEGA +
          "'"
      ),
      "Gate 1234|39.9259|true"
    );
    assert.equal(porId(D1.D.config().bases, BODEGA).version, 1);
  }
);

prueba(
  "Segundo dispositivo (despacho): recibe las bases y la asignación; y puede editar (config:empresa/camiones:editar)",
  async function () {
    D2 = await A.arrancar(dispositivo(DESP, "despacho"));
    await A.reposo(D2);
    var w = porId(D2.D.config().bases, BODEGA);
    assert.equal(w.nombre, "Warehouse");
    assert.equal(w.defectoSalida, true);
    assert.equal(w.lat, 39.9259);
    A.eq(w.tipos, ["salida", "estacionamiento"]);
    var cam = porId(D2.D.config().camiones, CAM);
    assert.equal(cam.baseSalidaId, BODEGA);
    assert.equal(cam.baseEstacionamientoId, LOTE);
    var cfg = D2.D.config();
    porId(cfg.bases, LOTE).notas = "Closes 10pm";
    D2.D.guardarConfig(cfg);
    await A.asentar(D2);
    await D2.S.sincronizar();
    assert.equal(
      A.ops(D2).length,
      0,
      JSON.stringify(
        Array.from(A.ops(D2)).map(function (o) {
          return [o.accion, o.estado, o.error];
        })
      )
    );
    await D1.S.sincronizar();
    assert.equal(porId(D1.D.config().bases, LOTE).notas, "Closes 10pm");
  }
);

prueba(
  "Chofer: recibe las bases y SOLO el camión de su ruta, con sus bases; el vendedor no recibe bases",
  async function () {
    D3 = await A.arrancar(dispositivo(CHOF, "chofer"));
    await A.reposo(D3);
    assert.equal(D3.D.config().bases.length, 2);
    assert.equal(D3.D.config().camiones.length, 1);
    var cam = porId(D3.D.config().camiones, CAM);
    assert.ok(cam);
    assert.equal(cam.baseSalidaId, BODEGA);
    D4 = await A.arrancar(dispositivo(VEND, "vendedor"));
    await A.reposo(D4);
    assert.equal(D4.D.config().bases.length, 0);
  }
);

prueba("Predeterminada nueva: el servidor deja UNA por tipo y el otro dispositivo converge", async function () {
  var cfg = D1.D.config();
  cfg.bases.push(base(PATIO, "North Yard", ["salida"], { defectoSalida: true }));
  porId(cfg.bases, BODEGA).defectoSalida = false;
  D1.D.guardarConfig(cfg);
  await A.asentar(D1);
  await D1.S.sincronizar();
  assert.equal(
    A.ops(D1).length,
    0,
    JSON.stringify(
      Array.from(A.ops(D1)).map(function (o) {
        return [o.accion, o.estado, o.error];
      })
    )
  );
  assert.equal(
    await consulta(
      "select string_agg(id::text, ',') from public.bases where empresa_id='" +
        EMP +
        "' and datos->>'defecto_salida'='true'"
    ),
    PATIO
  );
  await D2.S.sincronizar();
  A.eq(
    D2.D.config()
      .bases.filter(function (x) {
        return x.defectoSalida;
      })
      .map(function (x) {
        return x.id;
      }),
    [PATIO]
  );
  await D3.S.sincronizar();
  assert.equal(porId(D3.D.config().bases, PATIO).nombre, "North Yard");
});

prueba("Otra empresa: ni ve las bases de A ni puede escribir en ella; sus propias bases son suyas", async function () {
  DB = await A.arrancar(dispositivo(USRB, "dueno", EMPB));
  await A.reposo(DB);
  assert.equal(DB.D.config().bases.length, 0);
  assert.equal(porId(DB.D.config().camiones, CAM), undefined);
  var sb = DB.srv.cliente();
  var r = await sb.rpc("routero_cambios_desde", { p_empresa: EMP, p_revision: 0, p_limite: 500 }).abortSignal();
  assert.equal(r.error && r.error.code, "42501");
  r = await sb
    .rpc("routero_base_guardar", {
      p_empresa: EMP,
      p_op: A.randomUUID(),
      p_version: 1,
      p_base: { id: BODEGA, nombre: "Hackeo" },
    })
    .abortSignal();
  assert.equal(r.error && r.error.code, "42501");
  assert.equal(await consulta("select datos->>'nombre' from public.bases where id='" + BODEGA + "'"), "Warehouse");
  var cfg = DB.D.config();
  cfg.bases = [base("b0000000-0000-4000-8000-0000000000b9", "B Yard", ["salida"], { defectoSalida: true })];
  DB.D.guardarConfig(cfg);
  await A.asentar(DB);
  await DB.S.sincronizar();
  assert.equal(await numero("select count(*) from public.bases where empresa_id='" + EMPB + "'"), 1);
  await D1.S.sincronizar();
  assert.equal(D1.D.config().bases.length, 3, "A no recibe las de B");
  // una base de A no se puede asignar a un camión de B
  r = await sb
    .rpc("routero_camion_guardar", {
      p_empresa: EMPB,
      p_op: A.randomUUID(),
      p_version: 1,
      p_camion: { id: CAMB, base_salida_id: PATIO },
    })
    .abortSignal();
  assert.equal(r.error && r.error.code, "22023");
});

prueba(
  "Sin conexión: se encolan y al volver se aplican en orden (alta de la base y luego el camión que la elige)",
  async function () {
    var nueva = "b0000000-0000-4000-8000-0000000000c1";
    D1.srv.desconectado = true;
    var cfg = D1.D.config();
    cfg.bases.push(base(nueva, "Dock 7", ["salida"]));
    porId(cfg.camiones, CAM).baseSalidaId = nueva;
    D1.D.guardarConfig(cfg);
    await A.asentar(D1);
    assert.equal(A.ops(D1).length, 2);
    assert.equal(A.ops(D1)[0].entidad, "bases");
    assert.equal(A.ops(D1)[1].entidad, "camiones");
    D1.srv.desconectado = false;
    await D1.S.sincronizar();
    await D1.S.sincronizar();
    assert.equal(
      A.ops(D1).length,
      0,
      JSON.stringify(
        Array.from(A.ops(D1)).map(function (o) {
          return [o.accion, o.estado, o.error];
        })
      )
    );
    assert.equal(await consulta("select datos->>'base_salida_id' from public.camiones where id='" + CAM + "'"), nueva);
    await D3.S.sincronizar();
    assert.equal(porId(D3.D.config().camiones, CAM).baseSalidaId, nueva, "el chofer ve el cambio de su camión");
  }
);

(async function () {
  var ok = 0,
    mal = 0;
  try {
    await preparar();
  } catch (e) {
    console.log("✗ preparar\n   → " + e.message);
    await limpiar();
    process.exit(1);
  }
  for (var i = 0; i < cola.length; i++) {
    try {
      await cola[i][1]();
      console.log("✓ " + cola[i][0]);
      ok++;
    } catch (e) {
      console.log("✗ " + cola[i][0] + "\n   → " + (e && e.stack ? e.stack.split("\n").slice(0, 8).join("\n   ") : e));
      mal++;
    }
  }
  await limpiar();
  console.log(ok + " ✓   " + mal + " ✗");
  process.exit(mal ? 1 : 0);
})();
