/* =====================================================================
   00-datos-ejemplo.js — Material de prueba GENÉRICO (LP.ejemplo)
   Lo carga el botón "Cargar material de prueba" (Inicio y Configuración → Demostración) de cualquier empresa.
   No es de ningún cliente: productos y clientes inventados. Todo lo que se crea con esto lleva demo:true,
   vive solo en el dispositivo (nunca se envía al servidor) y se quita con "Borrar material de prueba".
   Precios y costos en centavos POR CAJA.
   ===================================================================== */
var LP = window.LP = window.LP || {};
LP.ejemplo = {
  productos: [
    { id: "P-demo-agua", nombre: "Agua purificada", categoria: "Bebidas", aplicaSodaTax: false, variantes: [
      { id: "V-demo-agua-500", sabor: "Natural", tamano: "Botellas 500 ml", unidades: 24, oz: 16.9, sku: "AGU-500", precio: 650, costo: 480 },
      { id: "V-demo-agua-1l", sabor: "Natural", tamano: "Botellas 1 L", unidades: 12, oz: 33.8, sku: "AGU-1L", precio: 720, costo: 540 } ] },
    { id: "P-demo-cola", nombre: "Refresco de cola", categoria: "Bebidas", aplicaSodaTax: false, variantes: [
      { id: "V-demo-cola-lata", sabor: "Original", tamano: "Latas 355 ml", unidades: 24, oz: 12, sku: "COL-355", precio: 1350, costo: 1050 },
      { id: "V-demo-cola-lata-sa", sabor: "Sin azúcar", tamano: "Latas 355 ml", unidades: 24, oz: 12, sku: "COL-355S", precio: 1380, costo: 1080 } ] },
    { id: "P-demo-jugo", nombre: "Jugo de naranja", categoria: "Bebidas", aplicaSodaTax: false, variantes: [
      { id: "V-demo-jugo-1l", sabor: "Naranja", tamano: "Botellas 1 L", unidades: 12, oz: 33.8, sku: "JUG-1L", precio: 1800, costo: 1400 },
      { id: "V-demo-jugo-250", sabor: "Naranja", tamano: "Cajitas 250 ml", unidades: 27, oz: 8.5, sku: "JUG-250", precio: 1650, costo: 1300 } ] },
    { id: "P-demo-papas", nombre: "Papas fritas", categoria: "Botanas", aplicaSodaTax: false, variantes: [
      { id: "V-demo-papas-sal", sabor: "Sal", tamano: "Bolsa 45 g", unidades: 30, oz: 1.6, sku: "PAP-SAL", precio: 1500, costo: 1150 },
      { id: "V-demo-papas-limon", sabor: "Limón", tamano: "Bolsa 45 g", unidades: 30, oz: 1.6, sku: "PAP-LIM", precio: 1500, costo: 1150 } ] },
    { id: "P-demo-galletas", nombre: "Galletas", categoria: "Botanas", aplicaSodaTax: false, variantes: [
      { id: "V-demo-gall-van", sabor: "Vainilla", tamano: "Paquete 6 u", unidades: 24, oz: 0, sku: "GAL-VAN", precio: 1200, costo: 900 },
      { id: "V-demo-gall-cho", sabor: "Chocolate", tamano: "Paquete 6 u", unidades: 24, oz: 0, sku: "GAL-CHO", precio: 1250, costo: 940 } ] },
    { id: "P-demo-servilletas", nombre: "Servilletas de papel", categoria: "Papel y limpieza", aplicaSodaTax: false, variantes: [
      { id: "V-demo-serv-100", sabor: "", tamano: "Paquete 100 u", unidades: 40, oz: 0, sku: "SER-100", precio: 1100, costo: 800 } ] }
  ],
  clientes: [
    { id: "CL-demo-1", nombre: "Tienda La Esquina", direccion: "Calle Ejemplo 101", ciudad: "Ciudad de Ejemplo", estado: "", telefono: "555-0101" },
    { id: "CL-demo-2", nombre: "Café Central", direccion: "Avenida Principal 220", ciudad: "Ciudad de Ejemplo", estado: "", telefono: "555-0102" },
    { id: "CL-demo-3", nombre: "Restaurante El Sabor", direccion: "Calle Ejemplo 345", ciudad: "Ciudad de Ejemplo", estado: "", telefono: "555-0103" },
    { id: "CL-demo-4", nombre: "Minimarket Los Pinos", direccion: "Calle del Parque 12", ciudad: "Ciudad de Ejemplo", estado: "", telefono: "555-0104" },
    { id: "CL-demo-5", nombre: "Oficina Norte", direccion: "Avenida Norte 780", ciudad: "Ciudad de Ejemplo", estado: "", telefono: "555-0105" }
  ]
};
