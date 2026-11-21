/* =====================================================================
   00-datos-ejemplo.js — Material de prueba GENÉRICO (LP.ejemplo)
   Lo carga el botón "Cargar material de prueba" (Inicio y Configuración → Demostración) de cualquier empresa.
   No es de ningún cliente: productos y clientes inventados. Todo lo que se crea con esto lleva demo:true,
   vive solo en el dispositivo (nunca se envía al servidor) y se quita con "Borrar material de prueba".
   Precios y costos en centavos POR CAJA.
   ===================================================================== */
var LP = window.LP = window.LP || {};
/* Los textos vienen del diccionario (claves ej.*): el material de prueba se crea en el idioma que esté activo al cargarlo.
   Los ids y SKU son técnicos y no se traducen. */
function ejT(k) { return LP.t("ej." + k); }
LP.ejemplo = {
  get productos() {
    return [
    { id: "P-demo-agua", nombre: ejT("agua"), categoria: ejT("bebidas"), aplicaSodaTax: false, variantes: [
      { id: "V-demo-agua-500", sabor: ejT("natural"), tamano: ejT("bot500"), unidades: 24, oz: 16.9, sku: "AGU-500", precio: 650, costo: 480 },
      { id: "V-demo-agua-1l", sabor: ejT("natural"), tamano: ejT("bot1l"), unidades: 12, oz: 33.8, sku: "AGU-1L", precio: 720, costo: 540 } ] },
    { id: "P-demo-cola", nombre: ejT("cola"), categoria: ejT("bebidas"), aplicaSodaTax: false, variantes: [
      { id: "V-demo-cola-lata", sabor: ejT("original"), tamano: ejT("lata355"), unidades: 24, oz: 12, sku: "COL-355", precio: 1350, costo: 1050 },
      { id: "V-demo-cola-lata-sa", sabor: ejT("sinazucar"), tamano: ejT("lata355"), unidades: 24, oz: 12, sku: "COL-355S", precio: 1380, costo: 1080 } ] },
    { id: "P-demo-jugo", nombre: ejT("jugo"), categoria: ejT("bebidas"), aplicaSodaTax: false, variantes: [
      { id: "V-demo-jugo-1l", sabor: ejT("naranja"), tamano: ejT("bot1l"), unidades: 12, oz: 33.8, sku: "JUG-1L", precio: 1800, costo: 1400 },
      { id: "V-demo-jugo-250", sabor: ejT("naranja"), tamano: ejT("caj250"), unidades: 27, oz: 8.5, sku: "JUG-250", precio: 1650, costo: 1300 } ] },
    { id: "P-demo-papas", nombre: ejT("papas"), categoria: ejT("botanas"), aplicaSodaTax: false, variantes: [
      { id: "V-demo-papas-sal", sabor: ejT("sal"), tamano: ejT("bolsa45"), unidades: 30, oz: 1.6, sku: "PAP-SAL", precio: 1500, costo: 1150 },
      { id: "V-demo-papas-limon", sabor: ejT("limon"), tamano: ejT("bolsa45"), unidades: 30, oz: 1.6, sku: "PAP-LIM", precio: 1500, costo: 1150 } ] },
    { id: "P-demo-galletas", nombre: ejT("galletas"), categoria: ejT("botanas"), aplicaSodaTax: false, variantes: [
      { id: "V-demo-gall-van", sabor: ejT("vainilla"), tamano: ejT("paq6"), unidades: 24, oz: 0, sku: "GAL-VAN", precio: 1200, costo: 900 },
      { id: "V-demo-gall-cho", sabor: ejT("chocolate"), tamano: ejT("paq6"), unidades: 24, oz: 0, sku: "GAL-CHO", precio: 1250, costo: 940 } ] },
    { id: "P-demo-servilletas", nombre: ejT("servilletas"), categoria: ejT("papel"), aplicaSodaTax: false, variantes: [
      { id: "V-demo-serv-100", sabor: "", tamano: ejT("paq100"), unidades: 40, oz: 0, sku: "SER-100", precio: 1100, costo: 800 } ] }
    ];
  },
  get clientes() {
    return [
    { id: "CL-demo-1", nombre: ejT("c1"), direccion: ejT("d1"), ciudad: ejT("ciudad"), estado: "", telefono: "555-0101" },
    { id: "CL-demo-2", nombre: ejT("c2"), direccion: ejT("d2"), ciudad: ejT("ciudad"), estado: "", telefono: "555-0102" },
    { id: "CL-demo-3", nombre: ejT("c3"), direccion: ejT("d1b"), ciudad: ejT("ciudad"), estado: "", telefono: "555-0103" },
    { id: "CL-demo-4", nombre: ejT("c4"), direccion: ejT("d4"), ciudad: ejT("ciudad"), estado: "", telefono: "555-0104" },
    { id: "CL-demo-5", nombre: ejT("c5"), direccion: ejT("d5"), ciudad: ejT("ciudad"), estado: "", telefono: "555-0105" }
    ];
  }
};
