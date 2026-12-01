# Editar contenido sin cambiar el diseño

La web se genera desde registros JSON. No necesitas modificar los componentes de `src/sitio/` ni las hojas de estilo para actualizar una función, pregunta, guía, solución, captura o novedad.

## Desde la interfaz de GitHub

1. Abre [venta/contenido](https://github.com/VBonsai7/routero/tree/test/venta/contenido).
2. Entra en la colección y abre el registro. Pulsa el lápiz para editar. Para uno nuevo, usa **Add file → Create new file** y copia la estructura de un registro de esa colección.
3. Cambia los textos `en` y `es`, los títulos/descripciones de SEO y el estado. Conserva las claves entre comillas y la sintaxis JSON. Cada archivo se llama exactamente `<slug>.json`.
4. Guarda con **Commit directly to the `test` branch** (sin pull request). Las pruebas revisan traducciones, estados, imágenes, enlaces y accesibilidad; Cloudflare lo publica en la vista previa de `test`.
5. Se publica cuando Matías pasa `test` a `prod`. No edites directamente `prod`.

## Qué archivo cambiar

| Colección  | Ejemplo                                | Resultado                                                     |
| ---------- | -------------------------------------- | ------------------------------------------------------------- |
| Funciones  | `features/pos.json`                    | Producto y resumen de portada                                 |
| Preguntas  | `questions/trial.json`                 | Preguntas frecuentes                                          |
| Capturas   | `demos/pos.json`                       | Demo y galería de inicio; `pos` también aparece en la portada |
| Guías      | `guides/first-sale.json`               | Índice de Recursos y página de la guía                        |
| Soluciones | `solutions/food-and-beverage.json`     | Índice de Soluciones y página individual                      |
| Novedades  | `announcements/editorial-example.json` | Recursos cuando se publique un anuncio verificado             |

La portada destaca las funciones `pos`, `del`, `pay` y `off`. Otras funciones siguen apareciendo en Producto. Los slugs identifican enlaces: evita cambiar uno publicado sin una redirección revisada por el equipo técnico.

## Publicar, programar o retirar

- `draft`: se valida el registro, pero no aparece públicamente.
- `published`: aparece si está dentro de sus fechas.
- `archived`: se retira de las páginas públicas.
- `publishAt` / `expiresAt`: opcionales, UTC con formato `2026-12-01T14:00:00Z`. Las fechas se evalúan al construir/publicar el sitio. Para que un contenido aparezca o desaparezca exactamente a una hora, hay que ejecutar un nuevo build; no se ha creado una tarea programada automática.
- `order`: número para ordenar dentro de la colección.

Ejemplo de una novedad nueva:

```json
{
  "slug": "nombre-de-la-novedad",
  "status": "draft",
  "order": 1,
  "title": { "en": "Verified update title", "es": "Título de la novedad verificada" },
  "summary": { "en": "Describe the verified change.", "es": "Describe el cambio verificado." },
  "seo": {
    "en": { "title": "Update | Routero", "description": "A short description of the update." },
    "es": { "title": "Novedad | Routero", "description": "Una descripción breve de la novedad." }
  },
  "publishAt": "",
  "expiresAt": ""
}
```

## Imágenes, SEO y seguridad

Las capturas usan rutas locales de `venta/public/img/`, con imagen y `alt` en ambos idiomas, ancho y alto. Usa solo material propio o con derechos verificados y datos inventados. Los textos se tratan como texto, no como HTML ejecutable.

Los campos SEO de guías y soluciones se usan en sus páginas individuales. Las funciones, preguntas y capturas se reutilizan dentro de páginas compartidas. Canonical, idiomas equivalentes, sitemap y CSS versionado se generan automáticamente.

Nunca pegues correos de visitantes, solicitudes de soporte, listas de clientes, contraseñas ni tarjetas en estos registros. Son contenido editorial que podría publicarse. Los formularios preparan correos privados y no escriben registros aquí.

Los precios se generan del esquema de `supabase/migrations/`: **no edites a mano `datos/planes.json`**. No publiques cambios legales, precios definitivos o cobros sin el proceso específico del proyecto.

La edición usa los permisos existentes de GitHub. No es un CMS con permisos por carpeta: alguien con escritura en el repositorio puede modificar otros archivos. El propietario administra el acceso y la revisión.

## Comprobación local opcional

```text
cd venta && npm ci            # una vez: instala Next.js
npm run dev                   # vista previa (next dev) mientras editas contenido/
node build.js --salida dist   # sitio completo (next build + carpeta publicada)
node venta/pruebas/prueba_contenido_web.js
node venta/pruebas/prueba_sitio_cache.js
python venta/pruebas/e2e_sitio_venta.py --capturas
```
