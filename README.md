# Routero

App de ventas y reparto (PWA en HTML/CSS/JavaScript puro). Piloto: **La Popular · Ventas** 1.2.1-piloto. Se publica en Cloudflare Pages: la app en https://app.routerodispatch.com y la web de venta en https://routerodispatch.com (ver [`DESPLIEGUE.md`](DESPLIEGUE.md)).

- **Empieza aquí:** [`CONTRIBUIR.md`](CONTRIBUIR.md)
- Guía completa del código: [`LEEME.md`](LEEME.md) · Supabase: [`SUPABASE.md`](SUPABASE.md) · Sheets/Drive: [`integraciones/LEEME.md`](integraciones/LEEME.md)
- Apps de Google Play / App Store (Capacitor + Codemagic): [`app-nativa/TIENDAS.md`](app-nativa/TIENDAS.md)
- Esquema multiempresa en diseño: [`routero-v1/`](routero-v1/) (SQL v1 + pruebas; no aplicado al proyecto del piloto)
- Manuals (English): [`docs/USER_MANUAL.md`](docs/USER_MANUAL.md) for customer companies · [`docs/OPERATOR_MANUAL.md`](docs/OPERATOR_MANUAL.md) for the Routero operator (internal)
- Contexto y decisiones: bitácora de Notion "Bitácora Claude ↔ ChatGPT – La Popular".

## Cómo trabajar
1. Dos ramas: `prod` es lo publicado y `test` es donde todos trabajan, con commits directos y sin pull requests. Cuando Matías decide publicar, `test` pasa a `prod` (`git push origin test:prod`). Detalle en [`CONTRIBUIR.md`](CONTRIBUIR.md).
2. Antes de cada push a `test`: `node pruebas/correr.js` en verde y `node build.js` sin errores. GitHub corre además las pruebas SQL y de navegador en cada push (`.github/workflows/pruebas.yml`).
3. Base de datos: probar en un proyecto Supabase de pruebas, nunca en el del piloto (`dmvcnhnuklhkujtlykjv`). Cada cambio de esquema es un archivo nuevo en `supabase/migrations/`.
4. Nunca subir claves secretas (service_role, OAuth de Google). En el código solo va la clave *publishable*.
5. Anotar en la bitácora de Notion lo que se hizo.

## Reparto actual
- **Luis (@frywl):** login y roles, bases de datos multiempresa, retoques de interfaz.
- **Matías:** decisiones, pruebas con La Popular, publicación.
