"use strict";
/* Reorganization (Nov 2026): this tool now reads the REAL seed (privado/la-popular/00-datos-semilla.js) and writes the neutral one that is
   committed in app/public/js/00-datos-semilla.js. It is no longer a publish-time step: the app source only ever contains the neutral seed.
   Usage: node privado/la-popular/herramientas/semilla-privada.js
   Original description: */
/* Solo para lo que se PUBLICA (Cloudflare Pages y la app de las tiendas): reescribe app/public/js/00-datos-semilla.js con una semilla NEUTRA.
   Los datos de La Popular (catálogo, precios, costos, teléfono, correo, avisos del recibo y fichas de clientes) son
   confidenciales: viven en el repositorio privado para las pruebas y el modo local, pero nunca viajan al sitio público.
   Queda solo lo técnico: el cliente genérico "Público en general" (sin datos), la configuración de impresión y una
   configuración de empresa vacía. Las empresas de Routero no usan la semilla (ver configNeutra en public/js/01-almacen.js). */
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const origen = path.join(__dirname, "..", "00-datos-semilla.js");
const file = path.join(__dirname, "..", "..", "..", "app", "public", "js", "00-datos-semilla.js");
const source = fs.readFileSync(origen, "utf8");
const context = { window: {} };
vm.runInNewContext(source, context);
const seed = context.window.LP.semilla;
const generic = seed.clientes.find(client => client.id === "CL-0000");
if (!generic) throw new Error("Falta el cliente genérico de la semilla.");
const limpio = {};
Object.keys(generic).forEach(k => { const v = generic[k]; limpio[k] = typeof v === "string" ? "" : Array.isArray(v) ? [] : v && typeof v === "object" ? {} : v; });
Object.assign(limpio, { id: "CL-0000", nombre: "Público en general", especial: true, estadoCliente: "Activo", frecuencia: "Semanal", formaContacto: "Llamada", creado: generic.creado, actualizado: generic.actualizado });
const config = seed.config || {};
const publica = {
  config: {
    esquema: config.esquema,
    empresa: { nombre: "Mi empresa", telefono: "", email: "", avisoLegal: "", lineaSoda: "", pie1: "", pie2: "" },
    marca: { eslogan: "", colorPrincipal: "#12263F", colorAcento: "#F0761E", ciudad: "", estado: "" },
    impresion: config.impresion,
    numeracion: { proximoTicket: 1001, proximoRecibo: 1001, proximoCliente: 1000, proximaCotizacion: 1 },
    impuestos: { ivaPct: 0, ivaActivo: false, sodaCentavosOz: 0, sodaActivo: false },
    vendedores: [], vendedorActual: "", zonas: [], camiones: [], diasPorZona: {}, margenPorCaja: 0, pedidoMinimoCajas: 0,
    tiposCliente: config.tiposCliente || [], categorias: ["General"]
  },
  clientes: [limpio],
  productos: []
};
fs.writeFileSync(file, "/* Semilla PÚBLICA neutra (herramientas/semilla-privada.js): sin datos de ninguna empresa. */\nvar LP = window.LP = window.LP || {};\nLP.semilla = " + JSON.stringify(publica) + ";\n");
console.log("Semilla de publicación neutra: 0 productos, 0 precios, sin datos de empresa; solo el cliente genérico.");
