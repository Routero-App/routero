# Sabores sugeridos (investigados en la web, 12 nov 2026)

Sabores **extra** de marcas que La Popular ya vende. No están en `productos_fuente.txt` ni en los PDF del catálogo, pero se consiguen fácil hoy en EE.UU.
Criterio para incluirlos: sabor de línea permanente que aparece en el sitio oficial de la marca o en mayoristas y cadenas grandes (Costco/Costco Business, Sam's, Walmart, H-E-B, Staples). No se incluyó nada de temporada, de edición limitada, regional ni descontinuado.

- Viven en la tabla `SABORES_SUGERIDOS` de `privado/la-popular/herramientas/generar-semilla.js`. Para quitar un sabor, borra la palabra y vuelve a correr `node privado/la-popular/herramientas/generar-semilla.js` (desde la raíz del repositorio).
- **Precio heredado** = el precio de esa marca + tamaño en la hoja; nunca se inventa. Si hay dos empaques (6/8 pk), se crea una variante por empaque.
- En la app llevan `sugerido: true`. Conviene confirmar con Sun Wholesale que el proveedor los tiene antes de ofrecerlos.

Total: **134 variantes sugeridas** en 28 productos.

| Marca | Tamaño | Sabores añadidos | Precio heredado | Fuente (URL) |
|---|---|---|---|---|
| Coca-Cola | Latas 12 oz | Cherry Zero, Vanilla Zero, Diet Cherry, Caffeine Free Diet | $16.19 | https://www.coca-cola.com/us/en/brands/coca-cola/products/coca-cola-flavors · https://www.coca-cola.com/us/en/brands/diet-coke/products |
| Coca-Cola | Botellas 20 oz | Cherry Zero, Diet Cherry | $29.95 | (mismas) |
| Coca-Cola | Botellas 2 L | Cherry Zero, Caffeine Free Diet | $19.99 | (mismas) |
| Sprite | Latas 12 oz | Zero Sugar, Cherry | $16.19 | https://coca-cola.com/us/en/brands/sprite/products |
| Sprite | Botellas 20 oz | Zero Sugar, Cherry | $29.95 | (misma) |
| Sprite | Botellas 2 L | Zero Sugar | $19.99 | (misma) |
| Fanta | Latas 12 oz | Zero Sugar Orange | $16.19 (precio de Fanta Orange) | https://www.coca-cola.com/us/en/brands/fanta/products |
| Fanta | Botellas 20 oz | Grape, Berry (Azul), Peach, Zero Sugar Orange | $29.95 | (misma) |
| Fanta | Botellas 2 L | Zero Sugar Orange | $19.99 | (misma) |
| Dr Pepper | Latas 12 oz | Zero Sugar, Cherry, Cherry Zero Sugar | $16.19 | https://www.bevindustry.com/articles/94040-dr-pepper-launches-dr-pepper-zero-sugar · https://www.walmart.com/ip/Dr-Pepper-Cherry-Soda-12-fl-oz-cans-12-pack/5279365637 · https://www.walmart.com/ip/695052050 |
| Dr Pepper | Botellas 20 oz | Zero Sugar | $29.95 | https://www.bevindustry.com/articles/94040-dr-pepper-launches-dr-pepper-zero-sugar |
| Dr Pepper | Botellas 2 L | Zero Sugar | $19.99 | (misma) |
| Pepsi | Latas 12 oz | Cherry Zero, Diet Cherry, Caffeine Free (en la app "Cherry" = Wild Cherry) | $17.15 | https://www.pepsi.com/ |
| Mountain Dew | Latas 12 oz | Diet, Zero Sugar, Code Red, Baja Blast, Voltage | $17.15 | https://en.wikipedia.org/wiki/List_of_Mountain_Dew_flavors_and_varieties · https://www.foodnavigator.com/Article/2024/01/04/mountain-dew-baja-blast-splashes-into-new-year-with-year-round-availability-but-will-it-undercut-lto-appeal/ |
| Mountain Dew | Botellas 20 oz | Diet, Zero Sugar, Code Red, Baja Blast, Voltage | $28.25 | (mismas) |
| Mountain Dew | Botellas 2 L | Diet, Code Red, Baja Blast | $17.99 | (mismas) |
| Crush | Latas 12 oz | Pineapple, Peach, Watermelon, Zero Sugar Orange | $17.15 | https://www.crushsoda.com/ |
| Sunkist | Latas 12 oz | Zero Sugar Orange, Strawberry, Pineapple, Peach | $14.99 | https://www.sunkistsoda.com/ |
| 7 Up | Latas 12 oz | Zero Sugar, Cherry | $14.99 | https://www.walmart.com/c/kp/cherry-7up · https://heb.com/product-detail/7up-zero-sugar-cherry-soda-12-pk-cans/619242 |
| A&W Root Beer | Latas 12 oz | Zero Sugar | $14.99 | https://www.walmart.com/ip/17619868 |
| Jarritos | Vidrio | Mandarin, Grapefruit, Guava, Mango, Mexican Cola | $27.49 | https://www.jarritos.com/flavors |
| Jarritos | Botellas 1.5 L | Mandarin, Grapefruit | $14.89 | (misma) |
| Brisk | Latas 12 oz | Strawberry Melon, Mango Fiesta, Blood Orange | $17.15 | https://www.drinkbrisk.com/ |
| Arizona | Lata 22 oz | Green Tea, Arnold Palmer, Mucho Mango, Fruit Punch, Watermelon | $18.39 | https://www.walmart.com/ip/Arizona-Green-Tea-24-23-5-Ounce-cans/195834019 · https://www.walmart.com/ip/Arizona-Fruit-Punch-23-Fl-Oz-Pack-Of-24/1621690608 · https://ebay.com/itm/187069652817 |
| Snapple | 16 oz | Peach Tea, Lemon Tea, Kiwi Strawberry, Mango Madness, Apple, Raspberry Tea | $23.89 | https://www.snapple.com/products |
| Starbucks Frappuccino | 13.7 oz | Mocha, Coffee, Caramel | $37.69 | https://www.walmart.com/ip/1543589652 · https://www.walmart.com/ip/Starbucks-Frappuccino-Coffee-Drink-Coffee-13-7-Fl-Oz-Bottles-12-Pack/5068697756 · https://www.walmart.com/ip/Starbucks-Frappuccino-Coffee-Drink-Caramel-13-7-fl-oz-Bottles-12-Pack/3054695070 |
| Gatorade | 20 oz | Fruit Punch, Lemon-Lime, Orange, Cool Blue, Glacier Freeze, Fierce Grape | $24.49 | https://www.gatorade.com/drinks/gatorade-thirst-quencher |
| Gatorade | 28 oz | Fruit Punch, Lemon-Lime, Orange, Cool Blue | $29.19 | (misma) |
| Powerade | 20 oz | Mountain Berry Blast, Fruit Punch, Grape, Lemon Lime, Orange | $19.89 | https://powerade.com/products/powerade |
| Powerade | 28 oz | Mountain Berry Blast, Fruit Punch, Grape, Lemon Lime, Orange | $20.49 | (misma) |
| Monster | 16 oz | Mango Loco, Pipeline Punch, Pacific Punch | $44.59 (fila "Monster" = sabores; no la de Green) | https://www.costcobusinessdelivery.com/p/-/monster-juice-energy-drink-mango-loco-16-fl-oz-24-ct/100328828 · https://www.walmart.com/ip/seort/703323599 |
| Red Bull | 8 oz | Sugarfree, Zero, Red Edition, Yellow Edition, Coconut Edition | $39.99 | https://www.redbull.com/us-en/energydrink |
| Red Bull | 12 oz | Sugarfree, Zero, Red Edition, Yellow Edition, Coconut Edition | $58.39 | (misma) |
| Red Bull | 16 oz | Sugarfree | $42.89 | (misma) |
| Celsius Sparkling | 12 oz | Kiwi Guava, Fuji Apple Pear, Orange, Wild Berry | $21.25 | https://brookshires.com/sm/pickup/rsid/8/product/celsius-energy-drink-kiwi-guava-sparkling-id-00889392010145 · https://brookshires.com/sm/pickup/rsid/8/product/celsius-energy-drink-fuji-apple-pear-sparkling-id-00889392010176 · https://www.staples.com/celsius-sugar-free-kiwi-guava-orange-wild-berry-variety-pack-sparkling-energy-drink-12-fl-oz-12-cans-carton-00097/product_24622729 |
| Doritos | (único) | Nacho Cheese, Cool Ranch | $20.39 | https://www.costcobusinessdelivery.com/p/-/doritos-tortilla-chips-nacho-cheese-1-oz-50-ct/11034402 · https://www.costco.com/p/-/doritos-tortilla-chips-cool-ranch-1-oz-50-count/4000179939 |
| Takis | Pequeño 2 oz · Mediano · Grande 9 oz | Fuego, Blue Heat, Nitro | $31.39 · $31.39 · $49.89 | https://www.wikiwand.com/en/articles/Takis |
| Skittles | 36 ct | Wild Berry, Tropical | $33.39 | https://www.costco.com/p/-/skittles-bite-size-candy-wild-berry-217-oz-36-count/100415925 · https://www.costco.com/skittles-tropical-full-size-chewy-candy,-2.17-oz,-36-count.product.100450730.html |
| Starburst | 24 ct | FaveREDs | $29.89 | https://www.costcobusinessdelivery.com/p/-/starburst-chewy-candy-favereds-207-oz-24-ct/11328593 |
| Sour Patch Kids | (único) | Watermelon | $21.89 | https://www.costcobusinessdelivery.com/p/-/sour-patch-kids-soft-chewy-candy-watermelon-2-oz-24-ct/10186266 |
| Extra Gum | (único) | Spearmint, Peppermint, Polar Ice | $13.69 | https://www.walmart.com/ip/Extra-Polar-Ice-Gum-15-piece-pks-10-ct-Gum-that-you-like-most/498090089 · https://www.desertcart.sg/products/1477993-extra-spearmint-sugarfree-gum-15-piece-10-packs |
| Halls | (único) | Mentho-Lyptus, Cherry, Honey Lemon | $15.39 | https://www.walmart.com/ip/109235282 · https://www.walmart.com/ip/seort/36781404 · https://www.costcobusinesscentre.ca/p/-/halls-mentho-lyptus-honey-lemon-cough-drops-20-packs-of-9/100329301 |

**A revisar:**
- **Sabores sin "sabor base":** en Gatorade, Powerade, Doritos, Takis, Celsius, Snapple, Halls, Extra y Sour Patch, la fila original de la hoja no dice sabor, así que la app la muestra como "Original". Puede ser un surtido.
- **Tamaño de lata de Arizona:** la "Big Can" hoy se vende como 22–23.5 oz.
- **Gatorade 28 oz:** la página oficial no dice qué sabores vienen en 28 oz. Se pusieron los 4 más comunes.
- **Red Bull:** las *Editions* que se añadieron no están marcadas como de temporada en el sitio oficial (la Winter Edition sí lo está y se descartó).

## Descartados y por qué
- **De temporada o edición limitada:**
  - Coca-Cola Holiday Creamy Vanilla y Cherry Float.
  - Sprite Winter Spiced Cranberry.
  - Red Bull Winter Edition y Summer Edition.
  - Dr Pepper Blackberry, marcado "Limited Edition" en Walmart.
- **Descontinuado:** Mountain Dew Major Melon, descontinuado en EE.UU. en 2025.
- **Regional:** Mountain Dew LiveWire.
- **Nuevos o con vigencia dudosa:**
  - Sprite Chill, Sprite Lymonade, Sprite + Tea.
  - Pepsi Prebiotic y Pepsi Vanilla/Cherry & Cream.
  - Fanta Piña Colada (solo en 20 oz).
  - Takis Churro Charge (temporada 2024).
- **Ya cubiertos por el catálogo PDF:** Canada Dry (la hoja de 1 pág. ya trae Zero, Cranberry, Blackberry, Cherry, Fruit Splash…).
- **El nombre del producto ya es el sabor:** Schweppes Ginger Ale y Seagram's Ginger Ale.
- **La línea que vendemos tiene futuro dudoso:** Prime Energy 12 oz. No se añadió.
- **El sitio oficial no mostró los sabores o no cargó:** Vitamin Water (solo muestra 2 productos), Body Armor, Calypso, Electrolit, Monster (sitio oficial), 7UP/A&W (sitio oficial), Cheetos, Lay's, Pringles.
- **No investigados en esta pasada, por falta de una fuente clara y rápida:** Hawaiian Punch, Welch's, Everfresh, Tropicana, Minute Maid, Mistic, Maltas, Yoo-hoo, Alani, C4, Bang, Rip It, Trident, Mike and Ike, Airheads.
- **El tamaño no está confirmado para ese formato:** Crush, Sunkist, 7 Up, A&W y Brisk solo se añadieron en latas; Dr Pepper Cherry no se añadió en 20 oz ni en 2 L.
