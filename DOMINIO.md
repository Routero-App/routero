# Dominio propio: qué cambiar a mano

El código ya apunta al dominio nuevo. Falta lo que solo se hace en los paneles.

- App web: https://app.routerodispatch.com
- Web de venta: https://routerodispatch.com (`www` redirige a la raíz)
- Soporte: routero.support@gmail.com (sin cambios)

## Supabase de routero-pruebas (Authentication → URL Configuration)

1. **Site URL:** `https://app.routerodispatch.com`
2. **Redirect URLs** (añadir):
   - `https://app.routerodispatch.com/**`
   - `https://routero.netlify.app/**` (mantener solo hasta terminar la mudanza; luego quitar)
   - `app.routero://**` (mantener: es el esquema de la app nativa, `appId` de `app-nativa/identidad.json`)

Repita lo mismo en el proyecto de producción cuando exista.

## Rutas de redirección que usa el código

- Confirmación de correo (`signUp`, `js/15-login.js`): en la web vuelve a `origin + pathname` de la página actual (raíz `https://app.routerodispatch.com/`), con `?invitacion=<código>` si se registró con una invitación. En la app nativa vuelve a `app.routero://auth`.
- Recuperar contraseña (`resetPasswordForEmail`, `js/15-login.js`): web `https://app.routerodispatch.com/`; nativa `app.routero://auth`.
- Enlace de invitación (se arma en la app, no pasa por Supabase): `https://app.routerodispatch.com/#/invitacion/<código>`.

Todas caen bajo `https://app.routerodispatch.com/**` o `app.routero://**`, así que esos dos patrones bastan.

## Dejado con la URL vieja a propósito

- `routero.netlify.app` en Supabase (arriba), temporal.
- `netlify.toml` de la raíz: lo migra otro agente (Cloudflare Pages).
- `LEEME.md` menciona `<nombre>.netlify.app` como ejemplo genérico de Netlify Drop.
