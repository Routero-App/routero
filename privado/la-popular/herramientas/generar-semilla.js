#!/usr/bin/env node
/* =====================================================================
   herramientas/generar-semilla.js
   Lee datos/productos_fuente.txt (catálogo real CON precios) y lo fusiona con
   los catálogos oficiales en PDF (sabores y productos SIN precio, resumidos en
   datos/SABORES_Y_CATALOGOS.md). Genera privado/la-popular/00-datos-semilla.js con:
   configuración por defecto, catálogo agrupado en productos + variantes y
   clientes semilla reales.

   Uso:  node herramientas/generar-semilla.js
   Si cambias el catálogo fuente, las tablas de abajo o la configuración por
   defecto, vuelve a correrlo. Los ids salen del nombre: regenerar NO cambia ids.

   REGLAS DE ORO
   - El precio sale SIEMPRE de productos_fuente.txt (centavos, por caja).
     Un sabor hereda el precio de su fila (marca + tamaño). NUNCA se inventa.
   - Lo que está en los catálogos sin precio en la hoja → precio 0 y
     sinPrecio:true ("Precio por definir" en la app).
   - Nota "Desde" en la hoja → desde:true (también en sus códigos/tamaños).
   - Se excluyen las latas 12 oz de 35 y 36 unidades (las sodas vienen de 24).

   DÓNDE EDITAR (todo está en las TABLAS de la sección 1):
   - FILAS ............ qué hacer con una fila concreta de la hoja: a qué producto
                        va, qué tamaño es y qué sabores/códigos tiene.
   - SIN_PRECIO ....... productos/tamaños/sabores del catálogo que la hoja no tiene.
   - MARCAS_COMPARTIDAS una fila de la hoja que vale para dos marcas.
   - RENOMBRAR ........ nombre bonito del producto (como en el catálogo).
   - EMPAQUES ......... unidades por caja cuando la hoja no las trae.
   - SABOR_BASE, SODA_TAX_EXCEPCIONES, TAMANO_GRUPO, ORDEN_CATEGORIAS.
   - SABORES_SUGERIDOS sabores extra investigados en la web (sugerido:true),
                        fuentes en datos/SABORES_SUGERIDOS.md.
   ===================================================================== */
"use strict";
var fs = require("fs");
var path = require("path");

var RAIZ = path.join(__dirname, "..");
var FUENTE = path.join(RAIZ, "datos", "productos_fuente.txt");
var DESTINO = path.join(RAIZ, "00-datos-semilla.js");   // the REAL seed (privado/la-popular/); the app ships the neutral one (semilla-privada.js)

/* =====================================================================
   1) TABLAS EDITABLES
   ===================================================================== */

/* Orden de las categorías en la app = orden del catálogo oficial (Sodas →
   Jugos/importados → Agua y energéticas → Dulces → Utensilios y vasos →
   Contenedores), con las categorías que el PDF no trae junto a sus parientes. */
var ORDEN_CATEGORIAS = [
  "Sodas", "Jugos y tés", "Maltas", "Lácteos y café", "Aguas", "Energéticas y deportivas",
  "Snacks", "Dulces y chicles", "Limpieza y papel", "Desechables", "Grocery", "Medicinas", "Encendedores"
];

/* Categorías cuyas bebidas pagan el Soda Tax de Philadelphia (SPEC §2 regla f). */
var CATEGORIAS_SODA_TAX = ["Sodas", "Jugos y tés", "Energéticas y deportivas", "Maltas", "Lácteos y café"];
/* Productos de esas categorías que NO son bebidas listas para tomar. */
var SODA_TAX_EXCEPCIONES = {
  "Lácteos y café|Café Bustelo": false,            // café molido
  "Lácteos y café|Nestlé Coffee Creamer": false    // crema para café
};

/* Categorías con bebidas: solo en ellas se calculan onzas (oz) para el Soda Tax. */
var CATEGORIAS_BEBIDA = ["Sodas", "Jugos y tés", "Maltas", "Lácteos y café", "Aguas", "Energéticas y deportivas"];

/* Encabezado de grupo de la hoja ("@Categoría / Grupo") → texto de tamaño.
   "" = el grupo NO es un tamaño (rango o subgrupo): el tamaño sale del nombre. */
var TAMANO_GRUPO = {
  "Sodas|Botellas 32 oz (1 L)": "Botellas 1 L",
  "Sodas|Botellas 64 oz (2 L)": "Botellas 2 L",
  "Sodas|1.5 L": "Botellas 1.5 L",
  "Jugos y tés|Pequeños (6 – 11 oz)": "",
  "Jugos y tés|Botellas 16 – 22 oz": "",
  "Jugos y tés|32 – 34 oz (1 L)": "",
  "Jugos y tés|Grandes (46 oz – Galón)": "",
  "Jugos y tés|Otros jugos": "",
  "Lácteos y café|Pequeños (6 – 9.5 oz)": "",
  "Lácteos y café|13.7 – 16 oz": "",
  "Lácteos y café|Otros": "",
  "Energéticas y deportivas|20 – 28 oz": "",
  "Energéticas y deportivas|Otros": "",
  "Aguas|Pequeñas (8 – 16.9 oz)": "",
  "Aguas|20 – 24 oz": "",
  "Snacks|Chips": "",
  "Snacks|Galletas, cereal y sopas": "",
  "Desechables|Vasos": "",
  "Desechables|Contenedores": "",
  "Desechables|Otros": ""
  // Cualquier otro grupo ("Latas 12 oz", "Botellas 20 oz", "8 oz", "1 L", "Galón", "Pequeño"…) ES el tamaño.
};

/* Nombre del producto como en el catálogo (clave "Categoría|nombre en la hoja"). */
var RENOMBRAR = {
  "Sodas|Days": "Day's",
  "Jugos y tés|Clear Fruit": "ClearFruit",
  "Jugos y tés|Oldtyme": "Old Tyme",
  "Desechables|Clear Cup": "Cold Plastic Cups (Clear Cup)"
};

/* Sabor base cuando un producto tiene sabores y una variante no lo dice. Por defecto "Original". */
var SABOR_BASE = {
  "Sodas|Canada Dry": "Ginger Ale",
  "Sodas|Sunkist": "Orange",
  "Sodas|Welch's Soda": "Grape",                    // el catálogo solo trae "Welch's Grape" en sodas
  "Energéticas y deportivas|Monster": "Green"       // la Monster clásica
};

/* Una fila de la hoja que vale para dos marcas con el MISMO precio. */
var MARCAS_COMPARTIDAS = {
  "Aguas|Deer Park / Poland Spring": ["Deer Park", "Poland Spring"]
};
/* Cambio de nombre de un tamaño solo para una marca (catálogo: "Poland Spring Sport"). */
var TAMANO_POR_MARCA = {
  "Aguas|Poland Spring|24 oz": "Sport 24 oz"
};

/* ---------------------------------------------------------------------
   FILAS: qué hacer con filas concretas de productos_fuente.txt.
   Una entrada se aplica a TODAS las filas que coinciden con:
     cat   = categoría de la hoja          fila  = nombre EXACTO en la hoja
     grupo = grupo de la hoja (opcional)   u     = unidades de la fila (opcional)
   y puede decir:
     producto = a qué producto va (si no, el nombre de la hoja sin el tamaño)
     tamano   = texto del tamaño (si no, el del nombre o el del grupo)
     sabor    = sabor de esa fila (conserva SU precio)
     sabores  = lista de sabores: la fila se repite una vez por sabor, todos con el precio de la fila
     tamanos  = lista de tamaños/códigos: igual, uno por tamaño (desechables "Desde")
     unidades = unidades por caja si la hoja no las trae
     notas    = nota del producto
   Si una entrada no encuentra su fila, el script se DETIENE (así nadie la pierde).
   --------------------------------------------------------------------- */
var FILAS = [
  /* ===== Agregados el 17 nov 2026 (lista enviada por La Popular) ===== */
  { cat: "Lácteos y café", fila: "Starbucks Lata Espresso", producto: "Starbucks Lata", tamano: "Lata pequeña", sabor: "Espresso" },
  { cat: "Lácteos y café", fila: "Starbucks Lata", producto: "Starbucks Lata", tamano: "Lata" },
  /* ===== SODAS · Latas 12 oz / 24 pk (catálogo pág. 2 + hoja de 1 pág.) ===== */
  { cat: "Sodas", grupo: "Latas 12 oz", fila: "Coca-Cola", sabores: ["Original", "Zero", "Diet", "Cherry", "Vanilla"] },
  { cat: "Sodas", grupo: "Latas 12 oz", fila: "Dr Pepper", sabores: ["Original", "Diet", "Strawberries & Cream"] },
  { cat: "Sodas", grupo: "Latas 12 oz", fila: "Pepsi", sabores: ["Original", "Cherry", "Zero", "Diet"] },
  { cat: "Sodas", grupo: "Latas 12 oz", fila: "Crush", sabores: ["Orange", "Strawberry", "Grape"] },
  { cat: "Sodas", grupo: "Latas 12 oz", fila: "Canada Dry", sabores: ["Ginger Ale", "Zero", "Blackberry", "Cranberry", "Black Cherry", "Fruit Splash"] },
  { cat: "Sodas", grupo: "Latas 12 oz", fila: "Sunkist", sabores: ["Orange", "Grape", "Blue", "Cherry", "Watermelon"] },
  { cat: "Sodas", grupo: "Latas 12 oz", fila: "Welch's Soda", sabores: ["Grape"] },
  { cat: "Sodas", grupo: "Latas 12 oz", fila: "Days", sabores: ["Cherry", "Blue Pop", "Fruit Punch", "Ginger", "Orange"] },
  { cat: "Sodas", grupo: "Latas 12 oz", fila: "Country Club", sabores: ["Merengue", "Uva", "Frambuesa"] },
  // Fanta en latas: cada sabor tiene SU propio precio en la hoja.
  { cat: "Sodas", grupo: "Latas 12 oz", fila: "Fanta Orange", producto: "Fanta", sabor: "Orange" },
  { cat: "Sodas", grupo: "Latas 12 oz", fila: "Fanta Pineapple", producto: "Fanta", sabor: "Pineapple" },
  { cat: "Sodas", grupo: "Latas 12 oz", fila: "Fanta Berry (Azul)", producto: "Fanta", sabor: "Berry (Azul)" },
  { cat: "Sodas", grupo: "Latas 12 oz", fila: "Fanta Strawberry", producto: "Fanta", sabor: "Strawberry" },
  { cat: "Sodas", grupo: "Latas 12 oz", fila: "Fanta Crimson Strawberry", producto: "Fanta", sabor: "Crimson Strawberry" },
  { cat: "Sodas", grupo: "Latas 12 oz", fila: "Fanta Grape", producto: "Fanta", sabor: "Grape" },
  { cat: "Sodas", grupo: "Latas 12 oz", fila: "Fanta Peach", producto: "Fanta", sabor: "Peach" },

  /* ===== SODAS · Botellas 16 oz / 12 pk (pág. 4) ===== */
  { cat: "Sodas", grupo: "Botellas 16 oz", fila: "Pepsi", sabores: ["Original", "Cherry"] },
  { cat: "Sodas", grupo: "Botellas 16 oz", fila: "Crush", sabores: ["Orange"] },

  /* ===== SODAS · Botellas 20 oz / 24 pk (pág. 3 + hoja de 1 pág.) ===== */
  { cat: "Sodas", grupo: "Botellas 20 oz", fila: "Coca-Cola", sabores: ["Original", "Zero", "Diet", "Vanilla", "Cherry"] },
  { cat: "Sodas", grupo: "Botellas 20 oz", fila: "Dr Pepper", sabores: ["Original", "Diet", "Strawberries & Cream"] },
  { cat: "Sodas", grupo: "Botellas 20 oz", fila: "Fanta", sabores: ["Orange", "Pineapple", "Strawberry"] },
  { cat: "Sodas", grupo: "Botellas 20 oz", fila: "Pepsi", sabores: ["Original", "Cherry", "Zero", "Diet"] },
  { cat: "Sodas", grupo: "Botellas 20 oz", fila: "Crush", sabores: ["Orange", "Strawberry", "Grape"] },
  { cat: "Sodas", grupo: "Botellas 20 oz", fila: "Canada Dry", sabores: ["Ginger Ale", "Zero", "Blackberry", "Cherry", "Pineapple", "Vanilla", "Peach"] },
  { cat: "Sodas", grupo: "Botellas 20 oz", fila: "Sunkist", sabores: ["Orange", "Grape"] },
  { cat: "Sodas", grupo: "Botellas 20 oz", fila: "Welch's Soda", sabores: ["Grape"] },

  /* ===== SODAS · Day's 24 oz / 24 pk (importados, pág. 6) ===== */
  { cat: "Sodas", grupo: "Botellas 24 oz", fila: "Days", sabores: ["Cola", "Cream Soda", "Blue Pop", "Vanilla", "Grape", "Champagne", "Cherry", "Lemonade", "Peach", "Root Beer"] },

  /* ===== SODAS · Botellas 1 L / 12 pk (pág. 4) ===== */
  { cat: "Sodas", grupo: "Botellas 32 oz (1 L)", fila: "Coca-Cola", sabores: ["Original", "Diet"] },
  { cat: "Sodas", grupo: "Botellas 32 oz (1 L)", fila: "Canada Dry", sabores: ["Ginger Ale", "Club Soda", "Tonic"] },
  { cat: "Sodas", grupo: "Botellas 32 oz (1 L)", fila: "Pepsi", sabores: ["Original", "Diet"] },

  /* ===== SODAS · Botellas 2 L / 8 pk (y 6 pk) (pág. 5 + hoja de 1 pág.) ===== */
  { cat: "Sodas", grupo: "Botellas 64 oz (2 L)", fila: "Coca-Cola", sabores: ["Original", "Zero", "Diet", "Cherry"] },
  { cat: "Sodas", grupo: "Botellas 64 oz (2 L)", fila: "Dr Pepper", sabores: ["Original", "Diet"] },
  { cat: "Sodas", grupo: "Botellas 64 oz (2 L)", fila: "Fanta", sabores: ["Orange", "Pineapple", "Strawberry", "Grape"] },
  { cat: "Sodas", grupo: "Botellas 64 oz (2 L)", fila: "Pepsi", sabores: ["Original", "Cherry", "Zero", "Diet"] },
  { cat: "Sodas", grupo: "Botellas 64 oz (2 L)", fila: "Days", sabores: ["Cola", "Pineapple", "Blue", "Grape", "Ice Tea", "Orange"] },
  { cat: "Sodas", grupo: "Botellas 64 oz (2 L)", fila: "Crush", sabores: ["Orange", "Strawberry", "Grape"] },
  { cat: "Sodas", grupo: "Botellas 64 oz (2 L)", fila: "Canada Dry", sabores: ["Ginger Ale", "Zero", "Blackberry", "Cranberry"] },   // filas de 6 y de 8 pk
  { cat: "Sodas", grupo: "Botellas 64 oz (2 L)", fila: "Sunkist", sabores: ["Orange", "Grape"] },                                      // filas de 6 y de 8 pk
  { cat: "Sodas", grupo: "Botellas 64 oz (2 L)", fila: "A&W Root Beer", sabores: ["Original", "Zero"] },
  { cat: "Sodas", grupo: "Botellas 64 oz (2 L)", fila: "Country Club", sabores: ["Merengue", "Uva", "Frambuesa"] },

  /* ===== SODAS · Jarritos y vidrio (importados, pág. 6) ===== */
  { cat: "Sodas", grupo: "1.5 L", fila: "Jarritos", sabores: ["Fruit Punch", "Pineapple", "Watermelon", "Passion Fruit", "Strawberry", "Lime", "Tamarind"] },
  { cat: "Sodas", grupo: "Vidrio", fila: "Jarritos", sabores: ["Fruit Punch", "Pineapple", "Watermelon", "Passion Fruit", "Strawberry", "Lime", "Tamarind"] },
  // "GLASS COKE FLAVORS 12OZ · 24PK": Mexican Coke, Mexican Sprite, Mexican Fanta (Orange, Grape)
  { cat: "Sodas", grupo: "Vidrio", fila: "Coca-Cola", tamano: "Vidrio 12 oz (Mexicana)", unidades: 24 },
  { cat: "Sodas", grupo: "Vidrio", fila: "Sprite", tamano: "Vidrio 12 oz (Mexicana)", unidades: 24 },
  { cat: "Sodas", grupo: "Vidrio", fila: "Fanta", tamano: "Vidrio 12 oz (Mexicana)", unidades: 24, sabores: ["Orange", "Grape"] },

  /* ===== JUGOS Y TÉS ===== */
  // Minute Maid: lata 12 oz, 20 oz y "2 L" del catálogo (= fila "Minute Maid 64 oz" de la hoja)
  { cat: "Jugos y tés", fila: "Minute Maid Lata", sabores: ["Lemonade", "Fruit Punch"], unidades: 24 },
  { cat: "Jugos y tés", fila: "Minute Maid 20 oz", sabores: ["Lemonade", "Fruit Punch"], unidades: 24 },
  { cat: "Jugos y tés", fila: "Minute Maid 64 oz", sabores: ["Lemonade", "Fruit Punch"], unidades: 8 },
  { cat: "Jugos y tés", fila: "Arizona 20 oz", sabores: ["Blue", "Watermelon", "Dragon Fruit"], unidades: 24 },
  { cat: "Jugos y tés", fila: "Welch's Juice 16 oz", sabores: ["Orange", "Grape", "Fruit Punch", "Apple", "Strawberry", "Mango"] },
  { cat: "Jugos y tés", fila: "Welch's Juice 64 oz", sabores: ["Orange", "Grape", "Fruit Punch", "Apple", "Strawberry", "Mango"] },
  { cat: "Jugos y tés", fila: "Everfresh 16 oz", sabores: ["Peach", "Grape", "Mango", "Watermelon", "Island Punch", "Cranberry", "Apple", "Orange", "Fruit Punch"], unidades: 12 },
  { cat: "Jugos y tés", fila: "Clear Fruit 20 oz", sabores: ["Fruit Punch", "Cherry Blast", "Cranberry", "Strawberry", "Grape", "Peach", "Raspberry", "Berry"], unidades: 12 },
  { cat: "Jugos y tés", fila: "Nantucket 17.5 oz", sabores: ["Apple Juice", "Pomegranate", "Lemonade"] },
  { cat: "Jugos y tés", fila: "Vitamin Water 20 oz", sabores: ["Mango", "XXX", "Dragonfruit", "Focus", "Energy"] },
  { cat: "Jugos y tés", fila: "Oldtyme", sabores: ["Pineapple", "Watermelon", "Blueberry", "Piña Colada", "Kiwi/Strawberry"] },
  // Best: tres filas de la hoja → un producto con tamaños y sabores (cada fila con su precio)
  { cat: "Jugos y tés", fila: "Best Guava / Fruit Punch 8 oz", producto: "Best", tamano: "8 oz", sabor: "Guava / Fruit Punch" },
  { cat: "Jugos y tés", fila: "Best Mango 8 oz", producto: "Best", tamano: "8 oz", sabor: "Mango" },

  /* ===== AGUAS ===== */
  { cat: "Aguas", grupo: "Pequeñas (8 – 16.9 oz)", fila: "Deer Park", tamano: "Pequeña (32 u)" },
  { cat: "Aguas", fila: "Deer Park / Poland Spring 16.9 oz", unidades: 24 },
  { cat: "Aguas", fila: "Fiji Sport 700 ml", producto: "Fiji", tamano: "Sport 700 ml" },
  { cat: "Aguas", fila: "Core 23.9 oz", unidades: 15 },

  /* ===== ENERGÉTICAS ===== */
  // "Monster" de la hoja = los sabores; "Monster Green" (la clásica) tiene su propio precio.
  { cat: "Energéticas y deportivas", grupo: "16 oz", fila: "Monster", sabores: ["Zero", "Blue", "Java", "Ultra", "Rehab"], unidades: 24 },
  { cat: "Energéticas y deportivas", grupo: "16 oz", fila: "Monster Green", producto: "Monster", tamano: "16 oz", sabor: "Green", unidades: 24 },
  { cat: "Energéticas y deportivas", grupo: "8 oz", fila: "Red Bull", unidades: 24 },

  /* ===== SNACKS ===== */
  { cat: "Snacks", fila: "Slim Jim Giant", producto: "Slim Jim", tamano: "Grande (Giant)" },

  /* ===== DULCES (catálogo pág. 8) ===== */
  { cat: "Dulces y chicles", fila: "Hershey's", sabores: ["Milk Chocolate", "Almond"] },
  { cat: "Dulces y chicles", fila: "Hershey's Cookies & Creme", producto: "Hershey's", sabor: "Cookies n Cream" },
  { cat: "Dulces y chicles", fila: "Mr. Goodbar 36 ct", producto: "Hershey's", tamano: "36 ct", sabor: "Mr. Goodbar" },
  { cat: "Dulces y chicles", fila: "M&M Milk Chocolate 36 ct", producto: "M&M's", tamano: "36 ct", sabor: "Milk Chocolate" },
  { cat: "Dulces y chicles", fila: "M&M 24 ct (Caramel / Minis / Peanut Butter)", producto: "M&M's", tamano: "24 ct", sabores: ["Caramel", "Minis", "Peanut Butter"] },
  { cat: "Dulces y chicles", fila: "M&M 24 ct (Pretzel / Crispy / White)", producto: "M&M's", tamano: "24 ct", sabores: ["Pretzel", "Crispy", "White"] },
  { cat: "Dulces y chicles", fila: "M&M Peanut", producto: "M&M's", sabor: "Peanut" },
  { cat: "Dulces y chicles", fila: "Kit Kat", sabores: ["Classic"] },
  { cat: "Dulces y chicles", fila: "Kit Kat White", producto: "Kit Kat", sabor: "White" },
  { cat: "Dulces y chicles", fila: "Reese's 36 ct", sabores: ["Cups"] },
  { cat: "Dulces y chicles", fila: "Fast Break 18 ct", producto: "Reese's", tamano: "18 ct", sabor: "Fast Break" },
  { cat: "Dulces y chicles", fila: "Snickers 48 ct", sabores: ["Original", "Almond"] },
  { cat: "Dulces y chicles", fila: "Twix 20 ct", sabores: ["Caramel", "Snickerdoodle"] },
  { cat: "Dulces y chicles", fila: "Twix 36 ct", sabores: ["Caramel", "Snickerdoodle"] },
  { cat: "Dulces y chicles", fila: "Mentos", sabores: ["Mint", "Fruit"] },
  { cat: "Dulces y chicles", fila: "Twizzlers Suelto", producto: "Twizzlers", tamano: "Suelto" },
  // Wrigley's (catálogo): Big Red, Doublemint, Juicy Fruit, Spearmint, Winterfresh — 40 ct, mismo precio cada uno
  { cat: "Dulces y chicles", fila: "Big Red 40 ct", producto: "Wrigley's", tamano: "40 ct", sabor: "Big Red" },
  { cat: "Dulces y chicles", fila: "Doublemint 40 ct", producto: "Wrigley's", tamano: "40 ct", sabor: "Doublemint" },
  { cat: "Dulces y chicles", fila: "Juicy Fruit 40 ct", producto: "Wrigley's", tamano: "40 ct", sabor: "Juicy Fruit" },
  { cat: "Dulces y chicles", fila: "Spearmint 40 ct", producto: "Wrigley's", tamano: "40 ct", sabor: "Spearmint" },
  { cat: "Dulces y chicles", fila: "Winterfresh 40 ct", producto: "Wrigley's", tamano: "40 ct", sabor: "Winterfresh" },

  /* ===== DESECHABLES · Vasos y tapas (catálogo de plásticos + pág. 9) =====
     Precios "Desde" de la hoja: cada tamaño/código hereda ese precio con desde:true. */
  { cat: "Desechables", fila: "Coffee Cups", producto: "Hot Paper Cups (Coffee Cups)", tamanos: ["8–12 oz", "24–32 oz"] },
  { cat: "Desechables", fila: "Hot Paper Cup 16 oz", producto: "Hot Paper Cups (Coffee Cups)", tamano: "16 oz" },
  { cat: "Desechables", fila: "Tapas Clear Cup", producto: "Cold Plastic Lids (Tapas Clear Cup)", tamanos: ["8–24 oz"] },
  { cat: "Desechables", fila: "Tapas Dart", producto: "Foam Lids (Tapas Dart)", tamanos: ["6–32 oz"] },

  /* ===== DESECHABLES · Contenedores (códigos del catálogo; precio "Desde" de la hoja) ===== */
  { cat: "Desechables", fila: "Foam Container", producto: "Foam Container (HT)", unidades: 500,
    tamanos: ["205HT1R", "206HT1R", "50HT1R", "60HT1R", "80HT3R", "85HT1R", "85HT3R", "90HT1R", "90HT3R", "95HT1R", "95HT3R"] },
  { cat: "Desechables", fila: "Plastic Container", producto: "Plastic Container (PP)",
    tamanos: ["PP993", "PP225", "PP206", "PP241", "PP883"] },
  { cat: "Desechables", fila: "Clear Container", producto: "Clear Container", unidades: 500,
    tamanos: ["C53PST1", "C57PST1", "C90PST1", "C95PST1", "C35UT1", "PET16B", "PET16BDL", "CH8DEF", "CH12DEF", "CH16DEF"],
    notas: "CH = Clear Hinged (Small / Large)" },
  { cat: "Desechables", fila: "Aluminum Container", producto: "Aluminum Container",
    tamanos: ["Round Container 7\"", "Round Container 8\"", "Round Container 9\"", "Round Lid 7\"", "Round Lid 8\"", "Round Lid 9\"",
              "Pan 1/2 Size", "Pan Full Size", "Pan Shallow"] },
  { cat: "Desechables", fila: "Deli Container", tamanos: ["8 oz", "16 oz", "32 oz"], notas: "8 oz = 500 pk" },
  { cat: "Desechables", fila: "Plastic Bowl", producto: "Salad Bowl (Plastic Bowl)", tamanos: ["8 oz", "16 oz", "32 oz", "48 oz"] },

  /* ===== DESECHABLES · Otros ===== */
  { cat: "Desechables", fila: "Servilletas", producto: "Servilletas (Napkins)", tamanos: ["Lunch Napkins", "Dinner Napkins", "Dispenser Size"] },
  { cat: "Desechables", fila: "Cubiertos", producto: "Cubiertos (Plastic Utensils)", tamanos: ["Plastic Spoons", "Plastic Forks", "Plastic Knives"] },
  { cat: "Desechables", fila: "Forks / Spoons", producto: "Cubiertos (Plastic Utensils)", tamano: "Forks / Spoons" },
  { cat: "Desechables", fila: "Paper Bags", tamanos: ["1 lb", "5 lb", "10 lb", "16 lb", "20 lb", "60 lb"] },
  { cat: "Desechables", fila: "Papel Aluminio", producto: "Papel Aluminio (Aluminum Foil)" },
  // Precio fijo (no "Desde") sin tamaño en la hoja: queda como "Regular"; los tamaños del catálogo van SIN precio.
  { cat: "Desechables", fila: "Pitillos", producto: "Pitillos (Straws)", tamano: "Regular" },
  { cat: "Desechables", fila: "Shop Bags", producto: "Shop Bags (Plastic Bags)", tamano: "Regular" }
];

/* ---------------------------------------------------------------------
   SIN_PRECIO: lo que trae el catálogo PDF y la hoja de precios NO.
   Se crea con precio 0 + sinPrecio:true. [categoría, producto, tamaños, sabores, unidades, notas]
   Si la combinación ya existe con precio, se ignora (manda la hoja).
   --------------------------------------------------------------------- */
var SIN_PRECIO = [
  ["Sodas", "Starry", ["Botellas 16 oz"], [], 12],
  ["Sodas", "Mountain Dew", ["Botellas 16 oz"], [], 12],
  ["Jugos y tés", "Arizona", ["Latas 12 oz"], ["Mango", "Peach", "Raspberry", "Green Tea"], 24],
  ["Aguas", "Fiji", ["20 oz"], []],
  ["Energéticas y deportivas", "Monster", ["24 oz"], []],
  ["Energéticas y deportivas", "Bloom Energy", [], []],
  ["Energéticas y deportivas", "Starbucks Energy", [], []],
  ["Energéticas y deportivas", "Ghost Energy", [], []],
  ["Dulces y chicles", "Reese's", [""], ["Sticks", "Pieces"]],
  ["Dulces y chicles", "Planters Peanuts", [], []],
  ["Dulces y chicles", "Chick-O-Stick", [], []],
  ["Dulces y chicles", "5 Gum", [], []],
  ["Dulces y chicles", "Orbit", [], []],
  ["Dulces y chicles", "Ice Breakers Cubes", [], []],
  ["Dulces y chicles", "Jolly Rancher Chews", [], []],
  ["Desechables", "Pitillos (Straws)", ["7.75 in", "10.25 in"], []],
  ["Desechables", "Shop Bags (Plastic Bags)", ["1/10", "1/8", "1/6"], [], null, "Plastic Bags: 1/8 = 300 pk"],
  ["Desechables", "Cold Plastic Cups (Clear Cup)", ["8 oz"], []],
  ["Desechables", "Foam Cups", ["10 oz", "12 oz", "16 oz", "20 oz", "24/32 oz"], [], null, "10 oz = 1000 pk"],
  ["Desechables", "Hot Paper Lids", ["8–24 oz"], []],
  ["Desechables", "Cling Wrap", [], []],
  ["Desechables", "Reusable Bags", ["1/10", "1/8", "1/6"], []],
  ["Desechables", "Takeout Container", [], []],
  ["Desechables", "Chinese Paper Box", ["Small", "Medium", "Large"], []],
  ["Desechables", "Microwave Container", ["16 oz"], []],
  ["Desechables", "Black Plastic Container", ["1 compartimento", "3 compartimentos"], []],
  ["Grocery", "Rice 50 lb Bag", [], []],
  ["Grocery", "Salt 50 lb Bag", [], []]
];

/* Unidades por caja según el catálogo, solo si la hoja no las trae: [categoría, tamaño exacto, unidades]. */
var EMPAQUES = [
  ["Sodas", "Latas 12 oz", 24],
  ["Sodas", "Botellas 16 oz", 12],
  ["Sodas", "Botellas 20 oz", 24],
  ["Sodas", "Botellas 24 oz", 24],      // "DAY'S FLAVORS 24OZ · 24PK"
  ["Sodas", "Botellas 1 L", 12],
  ["Sodas", "Botellas 2 L", 8],
  ["Aguas", "1 L", 12, ["Smart Water"]],
  ["Aguas", "1.5 L", 12, ["Fiji"]]
];


/* ---------------------------------------------------------------------
   SABORES_SUGERIDOS: sabores EXTRA que NO están en la hoja ni en los PDF
   pero se consiguen fácil hoy en EE.UU. (línea permanente; investigado en
   la web el 12 nov 2026; detalle y fuentes en datos/SABORES_SUGERIDOS.md).
   - Se añaden SOLO a productos y tamaños que ya tenemos.
   - Heredan el precio de esa marca + tamaño (nunca se inventa). Si la marca +
     tamaño no tiene precio, quedan sinPrecio:true.
   - Llevan sugerido:true para poder filtrarlos o revisarlos en la app.
   - Para QUITAR un sabor: borra la palabra. Para quitar todo: deja {}.
   - Si los sabores de ese tamaño tienen precios distintos (p. ej. Fanta latas),
     usa { sabor: "…", precioDe: "Sabor existente" } para decir de quién copia el precio.
   Formato:  "Categoría|Producto": { "Tamaño exacto": [sabores] }
   --------------------------------------------------------------------- */
var SABORES_SUGERIDOS = {
  // https://www.coca-cola.com/us/en/brands/coca-cola/products/coca-cola-flavors
  // https://www.coca-cola.com/us/en/brands/diet-coke/products
  "Sodas|Coca-Cola": {
    "Latas 12 oz": ["Cherry Zero", "Vanilla Zero", "Diet Cherry", "Caffeine Free Diet"],
    "Botellas 20 oz": ["Cherry Zero", "Diet Cherry"],
    "Botellas 2 L": ["Cherry Zero", "Caffeine Free Diet"]
  },
  // https://coca-cola.com/us/en/brands/sprite/products
  "Sodas|Sprite": {
    "Latas 12 oz": ["Zero Sugar", "Cherry"],
    "Botellas 20 oz": ["Zero Sugar", "Cherry"],
    "Botellas 2 L": ["Zero Sugar"]
  },
  // https://www.coca-cola.com/us/en/brands/fanta/products
  "Sodas|Fanta": {
    "Latas 12 oz": [{ sabor: "Zero Sugar Orange", precioDe: "Orange" }],
    "Botellas 20 oz": ["Grape", "Berry (Azul)", "Peach", "Zero Sugar Orange"],
    "Botellas 2 L": ["Zero Sugar Orange"]
  },
  // https://www.bevindustry.com/articles/94040-dr-pepper-launches-dr-pepper-zero-sugar
  // https://www.walmart.com/ip/Dr-Pepper-Cherry-Soda-12-fl-oz-cans-12-pack/5279365637
  // https://www.walmart.com/ip/695052050  (Dr Pepper Zero Sugar Cherry, latas)
  "Sodas|Dr Pepper": {
    "Latas 12 oz": ["Zero Sugar", "Cherry", "Cherry Zero Sugar"],
    "Botellas 20 oz": ["Zero Sugar"],
    "Botellas 2 L": ["Zero Sugar"]
  },
  // https://www.pepsi.com/   (en la app "Cherry" = Wild Cherry)
  "Sodas|Pepsi": {
    "Latas 12 oz": ["Cherry Zero", "Diet Cherry", "Caffeine Free"]
  },
  // https://en.wikipedia.org/wiki/List_of_Mountain_Dew_flavors_and_varieties
  // https://www.foodnavigator.com/Article/2024/01/04/mountain-dew-baja-blast-splashes-into-new-year-with-year-round-availability-but-will-it-undercut-lto-appeal/
  "Sodas|Mountain Dew": {
    "Latas 12 oz": ["Diet", "Zero Sugar", "Code Red", "Baja Blast", "Voltage"],
    "Botellas 20 oz": ["Diet", "Zero Sugar", "Code Red", "Baja Blast", "Voltage"],
    "Botellas 2 L": ["Diet", "Code Red", "Baja Blast"]
  },
  // https://www.crushsoda.com/
  "Sodas|Crush": {
    "Latas 12 oz": ["Pineapple", "Peach", "Watermelon", "Zero Sugar Orange"]
  },
  // https://www.sunkistsoda.com/
  "Sodas|Sunkist": {
    "Latas 12 oz": ["Zero Sugar Orange", "Strawberry", "Pineapple", "Peach"]
  },
  // https://www.walmart.com/c/kp/cherry-7up
  // https://heb.com/product-detail/7up-zero-sugar-cherry-soda-12-pk-cans/619242
  "Sodas|7 Up": {
    "Latas 12 oz": ["Zero Sugar", "Cherry"]
  },
  // https://www.walmart.com/ip/17619868  (A&W Zero Sugar Root Beer, latas)
  "Sodas|A&W Root Beer": {
    "Latas 12 oz": ["Zero Sugar"]
  },
  // https://www.jarritos.com/flavors
  "Sodas|Jarritos": {
    "Vidrio": ["Mandarin", "Grapefruit", "Guava", "Mango", "Mexican Cola"],
    "Botellas 1.5 L": ["Mandarin", "Grapefruit"]
  },
  // https://www.drinkbrisk.com/
  "Jugos y tés|Brisk": {
    "Latas 12 oz": ["Strawberry Melon", "Mango Fiesta", "Blood Orange"]
  },
  // https://www.walmart.com/ip/Arizona-Green-Tea-24-23-5-Ounce-cans/195834019
  // https://www.walmart.com/ip/Arizona-Fruit-Punch-23-Fl-Oz-Pack-Of-24/1621690608
  // https://ebay.com/itm/187069652817  (Mucho Mango Big Can 24 pk)
  "Jugos y tés|Arizona": {
    "Lata 22 oz": ["Green Tea", "Arnold Palmer", "Mucho Mango", "Fruit Punch", "Watermelon"]
  },
  // https://www.snapple.com/products
  "Jugos y tés|Snapple": {
    "16 oz": ["Peach Tea", "Lemon Tea", "Kiwi Strawberry", "Mango Madness", "Apple", "Raspberry Tea"]
  },
  // https://www.walmart.com/ip/1543589652  (Mocha) · https://www.walmart.com/ip/Starbucks-Frappuccino-Coffee-Drink-Caramel-13-7-fl-oz-Bottles-12-Pack/3054695070
  // https://www.walmart.com/ip/Starbucks-Frappuccino-Coffee-Drink-Coffee-13-7-Fl-Oz-Bottles-12-Pack/5068697756
  "Lácteos y café|Starbucks Frappuccino": {
    "13.7 oz": ["Mocha", "Coffee", "Caramel"]
  },
  // https://www.gatorade.com/drinks/gatorade-thirst-quencher
  "Energéticas y deportivas|Gatorade": {
    "20 oz": ["Fruit Punch", "Lemon-Lime", "Orange", "Cool Blue", "Glacier Freeze", "Fierce Grape"],
    "28 oz": ["Fruit Punch", "Lemon-Lime", "Orange", "Cool Blue"]
  },
  // https://powerade.com/products/powerade
  "Energéticas y deportivas|Powerade": {
    "20 oz": ["Mountain Berry Blast", "Fruit Punch", "Grape", "Lemon Lime", "Orange"],
    "28 oz": ["Mountain Berry Blast", "Fruit Punch", "Grape", "Lemon Lime", "Orange"]
  },
  // https://www.costcobusinessdelivery.com/p/-/monster-juice-energy-drink-mango-loco-16-fl-oz-24-ct/100328828
  // https://www.walmart.com/ip/seort/703323599  (Pipeline Punch 24 ct)
  "Energéticas y deportivas|Monster": {
    // precio de la fila "Monster" de la hoja ($44.59 = sabores), no el de Monster Green
    "16 oz": [{ sabor: "Mango Loco", precioDe: "Zero" }, { sabor: "Pipeline Punch", precioDe: "Zero" }, { sabor: "Pacific Punch", precioDe: "Zero" }]
  },
  // https://www.redbull.com/us-en/energydrink
  "Energéticas y deportivas|Red Bull": {
    "8 oz": ["Sugarfree", "Zero", "Red Edition", "Yellow Edition", "Coconut Edition"],
    "12 oz": ["Sugarfree", "Zero", "Red Edition", "Yellow Edition", "Coconut Edition"],
    "16 oz": ["Sugarfree"]
  },
  // https://brookshires.com/sm/pickup/rsid/8/product/celsius-energy-drink-kiwi-guava-sparkling-id-00889392010145
  // https://brookshires.com/sm/pickup/rsid/8/product/celsius-energy-drink-fuji-apple-pear-sparkling-id-00889392010176
  // https://www.staples.com/celsius-sugar-free-kiwi-guava-orange-wild-berry-variety-pack-sparkling-energy-drink-12-fl-oz-12-cans-carton-00097/product_24622729
  "Energéticas y deportivas|Celsius Sparkling": {
    "12 oz": ["Kiwi Guava", "Fuji Apple Pear", "Orange", "Wild Berry"]
  },
  // https://www.costcobusinessdelivery.com/p/-/doritos-tortilla-chips-nacho-cheese-1-oz-50-ct/11034402
  // https://www.costco.com/p/-/doritos-tortilla-chips-cool-ranch-1-oz-50-count/4000179939
  "Snacks|Doritos": {
    "": ["Nacho Cheese", "Cool Ranch"]
  },
  // https://www.wikiwand.com/en/articles/Takis
  "Snacks|Takis": {
    "Pequeño 2 oz": ["Fuego", "Blue Heat", "Nitro"],
    "Mediano": ["Fuego", "Blue Heat", "Nitro"],
    "Grande 9 oz": ["Fuego", "Blue Heat", "Nitro"]
  },
  // https://www.costco.com/p/-/skittles-bite-size-candy-wild-berry-217-oz-36-count/100415925
  // https://www.costco.com/skittles-tropical-full-size-chewy-candy,-2.17-oz,-36-count.product.100450730.html
  "Dulces y chicles|Skittles": {
    "36 ct": ["Wild Berry", "Tropical"]
  },
  // https://www.costcobusinessdelivery.com/p/-/starburst-chewy-candy-favereds-207-oz-24-ct/11328593
  "Dulces y chicles|Starburst": {
    "24 ct": ["FaveREDs"]
  },
  // https://www.costcobusinessdelivery.com/p/-/sour-patch-kids-soft-chewy-candy-watermelon-2-oz-24-ct/10186266
  "Dulces y chicles|Sour Patch Kids": {
    "": ["Watermelon"]
  },
  // https://www.walmart.com/ip/Extra-Polar-Ice-Gum-15-piece-pks-10-ct-Gum-that-you-like-most/498090089
  // https://www.desertcart.sg/products/1477993-extra-spearmint-sugarfree-gum-15-piece-10-packs
  "Dulces y chicles|Extra Gum": {
    "": ["Spearmint", "Peppermint", "Polar Ice"]
  },
  // https://www.walmart.com/ip/109235282 (Mentho-Lyptus 20×9) · https://www.walmart.com/ip/seort/36781404 (Cherry)
  // https://www.costcobusinesscentre.ca/p/-/halls-mentho-lyptus-honey-lemon-cough-drops-20-packs-of-9/100329301
  "Dulces y chicles|Halls": {
    "": ["Mentho-Lyptus", "Cherry", "Honey Lemon"]
  }
};

/* =====================================================================
   2) UTILIDADES
   ===================================================================== */

/* Tamaño al final del nombre: "Arizona 20 oz", "Dole Lata 6 oz", "Clorox Medio Galón", "Oreo 30 ct"… */
var RE_TAMANO = /^(.*?)\s+((?:Lata\s+|Vidrio\s+)?\d+(?:\.\d+)?\s*(?:oz|ml|L|lb|ct)|Medio Galón|Galón|Vidrio|Grande|Pequeño|Lata)$/;

function slug(s) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/&/g, "y").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
function sinAcentos(s) { return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(); }

/** Precio "14.99" → 1499 centavos sin coma flotante. */
function centavos(txt) {
  var m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(txt.trim());
  if (!m) throw new Error("Precio inválido: " + txt);
  return parseInt(m[1], 10) * 100 + parseInt(((m[2] || "") + "00").slice(0, 2), 10);
}

/** Onzas numéricas deducidas de un texto de tamaño (SPEC regla e). null si no se puede o es un rango. */
function onzas(texto) {
  if (!texto || /–|\//.test(texto)) return null;
  var m;
  if ((m = /(\d+(?:\.\d+)?)\s*oz/.exec(texto))) return parseFloat(m[1]);
  if ((m = /(\d+(?:\.\d+)?)\s*ml/.exec(texto))) return Math.round(parseFloat(m[1]) / 29.5735 * 10) / 10;
  if ((m = /(\d+(?:\.\d+)?)\s*L\b/.exec(texto))) return Math.round(parseFloat(m[1]) * 33.814 * 10) / 10;
  if (/Medio Galón/.test(texto)) return 64;
  if (/Galón/.test(texto)) return 128;
  return null;
}

function idProducto(cat, nombre) { return "P-" + slug(cat).slice(0, 4) + "-" + slug(nombre); }

/* =====================================================================
   3) LEER LA HOJA DE PRECIOS
   ===================================================================== */
var filas = [];
var categoria = "", grupo = "";
fs.readFileSync(FUENTE, "utf8").split(/\r?\n/).forEach(function (linea, i) {
  linea = linea.trim();
  if (!linea || linea.charAt(0) === "#") return;
  if (linea.charAt(0) === "@") {
    var partes = linea.slice(1).split("/");
    categoria = partes[0].trim(); grupo = partes.slice(1).join("/").trim();
    return;
  }
  var c = linea.split("|");
  filas.push({
    linea: i + 1, categoria: categoria, grupo: grupo, nombre: c[0].trim(),
    precio: centavos(c[1]), unidades: c[2] && c[2].trim() ? parseInt(c[2], 10) : null,
    nota: (c[3] || "").trim()
  });
});
var totalFuente = filas.length;

/* Excluir latas 12 oz de 35 y 36 unidades (SPEC regla c). */
var excluidas = filas.filter(function (f) { return /Latas 12 oz/.test(f.grupo) && (f.unidades === 35 || f.unidades === 36); });
var filasUsables = filas.filter(function (f) { return excluidas.indexOf(f) < 0; });

filasUsables.forEach(function (f) {
  if (ORDEN_CATEGORIAS.indexOf(f.categoria) < 0) throw new Error("Categoría sin orden en ORDEN_CATEGORIAS: " + f.categoria);
});

/* =====================================================================
   4) CONVERTIR CADA FILA EN UNA O VARIAS VARIANTES
   ===================================================================== */
var usosFilas = FILAS.map(function () { return 0; });

function reglaDe(f) {
  var r = null;
  FILAS.forEach(function (e, i) {
    if (e.cat === f.categoria && e.fila === f.nombre && (!e.grupo || e.grupo === f.grupo) && (!e.u || e.u === f.unidades)) {
      if (r) throw new Error("Dos entradas de FILAS para la misma fila: " + f.nombre + " (línea " + f.linea + ")");
      r = e; usosFilas[i]++;
    }
  });
  return r || {};
}

var productos = [], porClave = {};
function productoPara(cat, nombre) {
  var clave = cat + "|" + nombre;
  if (!porClave[clave]) {
    var aplica = CATEGORIAS_SODA_TAX.indexOf(cat) >= 0;
    if (SODA_TAX_EXCEPCIONES.hasOwnProperty(clave)) aplica = SODA_TAX_EXCEPCIONES[clave];
    porClave[clave] = { id: idProducto(cat, nombre), nombre: nombre, categoria: cat, aplicaSodaTax: aplica,
                        notas: "", activo: true, variantes: [] };
    productos.push(porClave[clave]);
  }
  return porClave[clave];
}

function variante(o) {
  return { id: "", sabor: o.sabor || "", tamano: o.tamano || "", unidades: o.unidades || null, oz: o.oz === undefined ? null : o.oz,
           sku: "", precio: o.precio, desde: !!o.desde, sinPrecio: !!o.sinPrecio, sugerido: !!o.sugerido, costo: null, existencias: 0, minimo: 0, activo: true,
           _linea: o.linea || 0 };
}

filasUsables.forEach(function (f) {
  var r = reglaDe(f);
  var m = RE_TAMANO.exec(f.nombre);
  var base = m ? m[1] : f.nombre;
  var tamNombre = m ? m[2] : "";
  var claveGrupo = f.categoria + "|" + f.grupo;
  var tamGrupo = TAMANO_GRUPO.hasOwnProperty(claveGrupo) ? TAMANO_GRUPO[claveGrupo] : f.grupo;

  // Tamaño: lo que diga la tabla, si no el nombre, si no el grupo.
  var tamano;
  if (r.tamano !== undefined) tamano = r.tamano;
  else if (tamNombre === "Lata") tamano = tamGrupo;                      // "Minute Maid Lata" → "Latas 12 oz"
  else if (tamNombre && f.categoria === "Snacks" && /^(Pequeño|Mediano|Grande)$/.test(f.grupo)) tamano = f.grupo + " " + tamNombre;
  else tamano = tamNombre || tamGrupo;

  var nombre = r.producto || base;
  nombre = RENOMBRAR[f.categoria + "|" + nombre] || nombre;
  var marcas = MARCAS_COMPARTIDAS[f.categoria + "|" + nombre] || [nombre];

  var desde = /^desde$/i.test(f.nota);
  var combos = [];   // [{tamano, sabor}]
  if (r.tamanos) r.tamanos.forEach(function (t) { combos.push({ tamano: t, sabor: r.sabor || "" }); });
  else if (r.sabores) r.sabores.forEach(function (s) { combos.push({ tamano: tamano, sabor: s }); });
  else combos.push({ tamano: tamano, sabor: r.sabor || "" });

  marcas.forEach(function (marca) {
    var p = productoPara(f.categoria, marca);
    if (f.nota && !desde) p.notas = f.nota;
    if (r.notas) p.notas = r.notas;
    combos.forEach(function (c) {
      var t = TAMANO_POR_MARCA[f.categoria + "|" + marca + "|" + c.tamano] || c.tamano;
      var oz = CATEGORIAS_BEBIDA.indexOf(f.categoria) >= 0 ? (onzas(t) || onzas(tamNombre) || onzas(f.grupo)) : null;
      if (/Vidrio$/.test(t)) oz = null;   // vidrio sin tamaño conocido
      p.variantes.push(variante({ sabor: c.sabor, tamano: t, unidades: f.unidades || r.unidades, oz: oz,
                                  precio: f.precio, desde: desde, linea: f.linea }));
    });
  });
});

FILAS.forEach(function (e, i) {
  if (!usosFilas[i]) throw new Error("FILAS: no encontré en la hoja la fila '" + e.fila + "' (" + e.cat + (e.grupo ? " / " + e.grupo : "") + ")");
});

/* ---------- 4b) Catálogo sin precio ---------- */
SIN_PRECIO.forEach(function (e) {
  var cat = e[0], nombre = e[1], tamanos = e[2].length ? e[2] : [""], sabores = e[3].length ? e[3] : [""];
  var p = productoPara(cat, nombre);
  if (e[5] && !p.notas) p.notas = e[5];
  tamanos.forEach(function (t) {
    sabores.forEach(function (s) {
      var ya = p.variantes.some(function (v) { return v.tamano === t && v.sabor === s; });
      if (ya) { console.warn("Aviso: SIN_PRECIO " + nombre + " " + t + " " + s + " ya tiene precio en la hoja: se ignora."); return; }
      p.variantes.push(variante({ sabor: s, tamano: t, unidades: e[4] || null,
        oz: CATEGORIAS_BEBIDA.indexOf(cat) >= 0 ? onzas(t) : null, precio: 0, sinPrecio: true }));
    });
  });
});

/* ---------- 4c) Unidades por caja del catálogo ---------- */
EMPAQUES.forEach(function (e) {
  productos.forEach(function (p) {
    if (p.categoria !== e[0] || (e[3] && e[3].indexOf(p.nombre) < 0)) return;
    p.variantes.forEach(function (v) { if (v.tamano === e[1] && !v.unidades) v.unidades = e[2]; });
  });
});

/* ---------- 4c-bis) Sabores sugeridos (investigados en la web): heredan precio de marca + tamaño ---------- */
var resumenSugeridos = [];
Object.keys(SABORES_SUGERIDOS).forEach(function (clave) {
  var partes = clave.split("|");
  var p = porClave[clave];
  if (!p) throw new Error("SABORES_SUGERIDOS: no existe el producto " + clave);
  var baseSabor = SABOR_BASE[clave] || "Original";
  Object.keys(SABORES_SUGERIDOS[clave]).forEach(function (tam) {
    var delTamano = p.variantes.filter(function (v) { return v.tamano === tam && !v.sugerido; });
    if (!delTamano.length) throw new Error("SABORES_SUGERIDOS: " + clave + " no tiene el tamaño '" + tam + "'");
    SABORES_SUGERIDOS[clave][tam].forEach(function (e) {
      var sabor = typeof e === "string" ? e : e.sabor;
      var fuente = typeof e === "string" ? delTamano : delTamano.filter(function (v) { return v.sabor === e.precioDe; });
      if (!fuente.length) throw new Error("SABORES_SUGERIDOS: " + clave + " " + tam + " no tiene el sabor '" + e.precioDe + "' para copiar precio");
      // Una variante nueva por cada empaque (unidades) distinto de ese tamaño.
      var porUnidades = {};
      fuente.forEach(function (v) { (porUnidades[v.unidades] = porUnidades[v.unidades] || []).push(v); });
      Object.keys(porUnidades).forEach(function (u) {
        var grupo = porUnidades[u];
        var modelo = grupo.filter(function (v) { return v.sabor === "" || v.sabor === baseSabor; })[0];
        if (!modelo) {
          var precios = grupo.map(function (v) { return v.precio; }).filter(function (x, i, a) { return a.indexOf(x) === i; });
          if (precios.length > 1) throw new Error("SABORES_SUGERIDOS: precio ambiguo en " + clave + " " + tam + " (usa precioDe)");
          modelo = grupo[0];
        }
        var ya = p.variantes.some(function (v) { return v.tamano === tam && v.sabor === sabor && v.unidades === modelo.unidades; });
        if (ya) { console.warn("Aviso: sugerido " + clave + " " + tam + " " + sabor + " ya existe: se ignora."); return; }
        var n = variante({ sabor: sabor, tamano: tam, unidades: modelo.unidades, oz: modelo.oz, precio: modelo.precio,
                           desde: modelo.desde, sinPrecio: modelo.sinPrecio, sugerido: true });
        p.variantes.push(n);
        resumenSugeridos.push({ marca: partes[1], tamano: tam, sabor: sabor, precio: n.sinPrecio ? null : n.precio, unidades: n.unidades });
      });
    });
  });
});

/* ---------- 4d) Sabor base "Original" donde el producto tiene sabores ---------- */
productos.forEach(function (p) {
  var tieneSabores = p.variantes.some(function (v) { return v.sabor; });
  if (!tieneSabores) return;
  var baseSabor = SABOR_BASE[p.categoria + "|" + p.nombre] || "Original";
  p.variantes.forEach(function (v) { if (!v.sabor) v.sabor = baseSabor; });
});

/* ---------- 4e) Orden: categorías del catálogo, productos A-Z, tamaños por onzas ---------- */
productos.sort(function (a, b) {
  var c = ORDEN_CATEGORIAS.indexOf(a.categoria) - ORDEN_CATEGORIAS.indexOf(b.categoria);
  if (c) return c;
  return sinAcentos(a.nombre) < sinAcentos(b.nombre) ? -1 : sinAcentos(a.nombre) > sinAcentos(b.nombre) ? 1 : 0;
});
/** Número para ordenar tamaños de menor a mayor ("8–12 oz" → 8, "2 L" → 67.6). null = sin número. */
function ordenTamano(t) {
  if (/^Vidrio/.test(t)) return null;   // el vidrio va después de latas y botellas
  var oz = onzas(t);
  if (oz !== null) return oz;
  var m = /^(\d+(?:\.\d+)?)\s*[–\/]\s*\d+(?:\.\d+)?\s*oz/.exec(t);
  return m ? parseFloat(m[1]) : null;
}
productos.forEach(function (p) {
  var primerIndice = {}, orden = {};
  var baseSabor = SABOR_BASE[p.categoria + "|" + p.nombre] || "Original";
  p.variantes.forEach(function (v, i) {
    v._i = i;
    if (!(v.tamano in primerIndice)) { primerIndice[v.tamano] = i; orden[v.tamano] = ordenTamano(v.tamano); }
  });
  p.variantes.sort(function (a, b) {
    if (a.tamano !== b.tamano) {
      var oa = orden[a.tamano], ob = orden[b.tamano];
      if (oa !== null && ob !== null && oa !== ob) return oa - ob;
      if ((oa === null) !== (ob === null)) return oa === null ? 1 : -1;
      return primerIndice[a.tamano] - primerIndice[b.tamano];
    }
    if ((a.sabor === baseSabor) !== (b.sabor === baseSabor)) return a.sabor === baseSabor ? -1 : 1;   // sabor base primero
    return a._i - b._i;
  });
});

/* ---------- 4f) Ids estables (derivados del nombre) ----------
   Si dos variantes tienen el mismo tamaño+sabor (p. ej. Canada Dry 2 L de 6 y de 8 u.)
   se distinguen por las unidades. */
var idsProducto = {};
productos.forEach(function (p) {
  if (idsProducto[p.id]) throw new Error("Id de producto repetido: " + p.id);
  idsProducto[p.id] = true;
  var usados = {};
  p.variantes.forEach(function (v) {
    var base = p.id.replace(/^P-/, "V-") + (v.tamano ? "-" + slug(v.tamano) : "") + (v.sabor ? "-" + slug(v.sabor) : "");
    var vid = base;
    if (usados[vid]) vid = base + "-" + (v.unidades || "x");
    var n = 2; while (usados[vid]) vid = base + "-" + n++;
    usados[vid] = true; v.id = vid;
  });
});

/* ---------- 4g) Controles: nada de precios inventados ni filas perdidas ---------- */
var preciosFuente = {};
filasUsables.forEach(function (f) { preciosFuente[f.precio] = true; });
var lineasUsadas = {};
productos.forEach(function (p) {
  p.variantes.forEach(function (v) {
    if (v.sinPrecio && v.precio !== 0) throw new Error("Variante sin precio con precio ≠ 0: " + v.id);
    if (!v.sinPrecio && !preciosFuente[v.precio]) throw new Error("Precio que no está en la hoja: " + v.id + " " + v.precio);
    if (v._linea) lineasUsadas[v._linea] = true;
    delete v._linea; delete v._i;
  });
});
var noUsadas = filas.filter(function (f) { return !lineasUsadas[f.linea]; });

var categorias = ORDEN_CATEGORIAS.filter(function (c) { return productos.some(function (p) { return p.categoria === c; }); });

/* =====================================================================
   5) CLIENTES SEMILLA (reales, de los tickets). Teléfonos vacíos: no se inventan.
   ===================================================================== */
var CLIENTES = [
  ["Pizzaria Rising Sun", "528 W Butler St", "Norte"],
  ["Pizzaria Olney", "1624 W Olney Ave", "Norte"],
  ["Arabe", "1204 S 31 St", "Sur"],
  ["Restaurante La 6", "3661 N 6 St", "Norte"],
  ["Luis Cerca Uceta", "2560 S 61 St", "West"],
  ["Pedro", "1917 N 54 St", "West"],
  ["Pizzaria Welsh", "2417 Welsh Rd", "Noreste"],
  ["Chicho", "3501 Frankford Ave", "Noreste"]
];
var FECHA_SEMILLA = "2026-11-12T12:00:00.000Z";
function clienteVacio(id, nombre, direccion, zona) {
  return {
    id: id, nombre: nombre, contacto: "", cargoContacto: "", telefono: "", telefono2: "", email: "",
    direccion: direccion, ciudad: "Philadelphia", estado: "PA", cp: "", zona: zona, tipo: "",
    estadoCliente: "Activo", vendedor: "", diasFijos: [], frecuencia: "Semanal", horaLlamar: "",
    formaContacto: "Llamada", formaPago: "Cheque o efectivo", horaRecibir: "", avisoChofer: "", notas: "",
    preciosEspeciales: {}, creado: FECHA_SEMILLA, actualizado: FECHA_SEMILLA
  };
}
var clientes = [clienteVacio("CL-0000", "Público en general", "", "")];
clientes[0].especial = true;   // no se puede borrar ni desactivar
clientes[0].notas = "Cliente de mostrador (ventas sin cliente registrado).";
CLIENTES.forEach(function (c, i) { clientes.push(clienteVacio("CL-" + (1000 + i), c[0], c[1], c[2])); });

/* =====================================================================
   6) CONFIGURACIÓN POR DEFECTO
   ===================================================================== */
var config = {
  esquema: 1,
  empresa: {
    nombre: "La Popular Distribuidora", telefono: "267 304 3650", email: "thepopulardistributor@gmail.com",
    avisoLegal: "La Popular Distribuidora is an Unregistered Wholesale/ Distributor of The Soda Tax. All Customers are Solely Responsible For The Remittance Of Any And All Taxes Directly To The City Of Phila",
    lineaSoda: ".5cents per Once", pie1: "Pay Your Taxes At www.phillybevtax.com", pie2: "¡Gracias por su compra!"
  },
  // Marca de esta empresa (la app solo trae valores neutros: lo propio de cada empresa vive en su paquete de datos)
  marca: { eslogan: "Distribuidor mayorista", colorPrincipal: "#12263F", colorAcento: "#F0761E", ciudad: "Philadelphia", estado: "PA" },
  impresion: { metodo: "passprnt", papel: "3", copias: 1, corte: "partial",
    puntos: { "3": 576, "4": 832 }, columnas: { "3": 42, "4": 60 }, mostrarFirma: true },
  numeracion: { proximoTicket: 25370, proximoRecibo: 1001, proximoCliente: 1000 + CLIENTES.length, proximaCotizacion: 1 },
  impuestos: { ivaPct: 8, ivaActivo: false, sodaCentavosOz: 1.5, sodaActivo: false },
  vendedores: ["Danny", "Matias", "Carlos R.", "Equipo Norte"],
  vendedorActual: "Matias",
  zonas: ["Norte", "Noreste", "West", "Upper Darby", "Sur", "New Jersey"],
  camiones: [{ id: "CAM-1", nombre: "Camión 1", capacidad: 450 }, { id: "CAM-2", nombre: "Camión 2", capacidad: 650 }],
  // 1 = lunes … 5 = viernes (tabla de reparto real)
  diasPorZona: {
    "Norte": [1, 2, 3, 4, 5], "Noreste": [1, 2, 4, 5], "West": [1, 3, 4, 5],
    "Upper Darby": [1, 3, 5], "Sur": [1, 3, 5], "New Jersey": [2]
  },
  margenPorCaja: 189, // centavos: precio sugerido = costo + $1.89 por caja
  pedidoMinimoCajas: 30,
  tiposCliente: ["Pizzería", "Restaurante", "Deli / Bodega", "Supermercado", "Cafetería", "Food Truck", "Bar / Pub", "Catering", "Otro"],
  categorias: categorias
};

/* =====================================================================
   6b) FOTOS DE REFERENCIA (paquete de datos de la empresa)
   datos-empresas/la-popular/fotos.json = { productos: {id: ruta}, variantes: {id: ruta} }, lo escribe
   herramientas/emparejar-fotos.py. Las fotos son datos de ESTA empresa (como su catálogo), no de la app:
   viajan en su semilla como campo opcional `foto` (producto o variante) y las demás empresas no las tienen.
   ===================================================================== */
var MANIFIESTO_FOTOS = path.join(RAIZ, "datos-empresas", "fotos.json");
// app paths "datos-empresas/la-popular/fotos/<file>" → this folder's datos-empresas/fotos/<file>
function archivoFoto(ruta) { return path.join(RAIZ, "datos-empresas", ruta.replace(/^datos-empresas\/la-popular\//, "")); }
var fotosAplicadas = { productos: 0, variantes: 0 };
if (fs.existsSync(MANIFIESTO_FOTOS)) {
  var mf = JSON.parse(fs.readFileSync(MANIFIESTO_FOTOS, "utf8"));
  var RUTA_FOTO = /^datos-empresas\/[a-z0-9-]+\/fotos\/[A-Za-z0-9._-]+\.(webp|jpe?g|png)$/;
  productos.forEach(function (p) {
    var f = (mf.productos || {})[p.id];
    if (f) { if (!RUTA_FOTO.test(f) || !fs.existsSync(archivoFoto(f))) throw new Error("Foto inválida o inexistente: " + f); p.foto = f; fotosAplicadas.productos++; }
    p.variantes.forEach(function (v) {
      var g = (mf.variantes || {})[v.id];
      if (g) { if (!RUTA_FOTO.test(g) || !fs.existsSync(archivoFoto(g))) throw new Error("Foto inválida o inexistente: " + g); v.foto = g; fotosAplicadas.variantes++; }
    });
  });
  var idsConocidos = {};
  productos.forEach(function (p) { idsConocidos[p.id] = 1; p.variantes.forEach(function (v) { idsConocidos[v.id] = 1; }); });
  Object.keys(mf.productos || {}).concat(Object.keys(mf.variantes || {})).forEach(function (id) {
    if (!idsConocidos[id]) { console.error("Foto para un id que ya no existe en el catálogo: " + id); process.exitCode = 1; }
  });
}

/* =====================================================================
   7) ESCRIBIR ARCHIVO Y RESUMEN
   ===================================================================== */
var totalVariantes = 0, totalSinPrecio = 0, totalDesde = 0, porCategoria = {};
productos.forEach(function (p) {
  var c = porCategoria[p.categoria] = porCategoria[p.categoria] || { productos: 0, variantes: 0, sinPrecio: 0, desde: 0 };
  c.productos++;
  p.variantes.forEach(function (v) {
    totalVariantes++; c.variantes++;
    if (v.sinPrecio) { totalSinPrecio++; c.sinPrecio++; }
    if (v.desde) { totalDesde++; c.desde++; }
  });
});

var salida =
  "/* =====================================================================\n" +
  "   00-datos-semilla.js — GENERADO por herramientas/generar-semilla.js\n" +
  "   NO editar a mano: cambia datos/productos_fuente.txt o las tablas del script y vuelve a correr\n" +
  "   `node herramientas/generar-semilla.js`.\n" +
  "   Catálogo real: " + totalFuente + " filas fuente, " + excluidas.length + " excluidas (latas 12 oz de 35/36 u.),\n" +
  "   " + productos.length + " productos con " + totalVariantes + " variantes (" + totalSinPrecio + " sin precio, " +
  totalDesde + " con precio \"Desde\", " + resumenSugeridos.length + " sabores sugeridos). Precios en centavos POR CAJA.\n" +
  "   Fotos de referencia: " + fotosAplicadas.productos + " productos y " + fotosAplicadas.variantes + " presentaciones (campo `foto`, rutas en datos-empresas/<empresa>/fotos/).\n" +
  "   Estos datos solo se usan la PRIMERA vez (o al borrar todo); después mandan los datos guardados.\n" +
  "   ===================================================================== */\n" +
  "var LP = window.LP = window.LP || {};\n" +
  "LP.semilla = {\n" +
  "  config: " + JSON.stringify(config, null, 2).replace(/\n/g, "\n  ") + ",\n" +
  "  clientes: " + JSON.stringify(clientes).replace(/\},\{/g, "},\n    {") + ",\n" +
  "  productos: [\n    " + productos.map(function (p) { return JSON.stringify(p); }).join(",\n    ") + "\n  ]\n};\n";
fs.writeFileSync(DESTINO, salida);

console.log("Filas fuente: " + totalFuente + " · excluidas: " + excluidas.length);
console.log("Productos: " + productos.length + " · variantes: " + totalVariantes + " · sin precio: " + totalSinPrecio +
  " · desde: " + totalDesde + " · categorías: " + categorias.length);
console.log("Por categoría (productos / variantes / sin precio / desde):");
categorias.forEach(function (c) {
  var x = porCategoria[c];
  console.log("  " + (c + "                          ").slice(0, 26) + x.productos + " / " + x.variantes + " / " + x.sinPrecio + " / " + x.desde);
});
console.log("Filas de la hoja que NO terminaron en ninguna variante (" + noUsadas.length + "):");
noUsadas.forEach(function (f) {
  console.log("  línea " + f.linea + ": " + f.categoria + " / " + f.grupo + " · " + f.nombre + " · " + f.unidades + " u. · $" + (f.precio / 100).toFixed(2) +
    (excluidas.indexOf(f) >= 0 ? "  (excluida: latas de 35/36)" : "  ¡REVISAR!"));
});
console.log("Sabores sugeridos añadidos: " + resumenSugeridos.length + " variantes");
var porMarcaTam = {};
resumenSugeridos.forEach(function (r) {
  var k = r.marca + " | " + (r.tamano || "(único)") + " | " + (r.precio === null ? "sin precio" : "$" + (r.precio / 100).toFixed(2)) + (r.unidades ? " (" + r.unidades + " u)" : "");
  (porMarcaTam[k] = porMarcaTam[k] || []).push(r.sabor);
});
Object.keys(porMarcaTam).forEach(function (k) { console.log("  " + k + ": " + porMarcaTam[k].join(", ")); });
console.log("Fotos de referencia: " + fotosAplicadas.productos + " productos, " + fotosAplicadas.variantes + " presentaciones");
console.log("Escrito: " + path.relative(RAIZ, DESTINO));
if (noUsadas.some(function (f) { return excluidas.indexOf(f) < 0; })) process.exitCode = 1;
