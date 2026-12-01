# Dominio propio: qué cambiar a mano

El código ya apunta al dominio nuevo. Falta lo que solo se hace en los paneles.

- App web: https://app.routerodispatch.com
- Web de venta: https://routerodispatch.com (`www` redirige a la raíz)
- Soporte: routero.support@gmail.com (sin cambios)

## Supabase de routero-pruebas (Authentication → URL Configuration)

1. **Site URL:** `https://app.routerodispatch.com`
2. **Redirect URLs** (añadir):
   - `https://app.routerodispatch.com/**`
   - `app.routero://**` (mantener: es el esquema de la app nativa, `appId` de `app/app-nativa/identidad.json`)

Repita lo mismo en el proyecto de producción cuando exista.

## Rutas de redirección que usa el código

- Confirmación de correo (`signUp`, `app/public/js/15-login.js`): en la web vuelve a `origin + pathname` de la página actual (raíz `https://app.routerodispatch.com/`), con `?invitacion=<código>` si se registró con una invitación. En la app nativa vuelve a `app.routero://auth`.
- Recuperar contraseña (`resetPasswordForEmail`, `app/public/js/15-login.js`): web `https://app.routerodispatch.com/`; nativa `app.routero://auth`.
- Enlace de invitación (se arma en la app, no pasa por Supabase): `https://app.routerodispatch.com/#/invitacion/<código>`.

Todas caen bajo `https://app.routerodispatch.com/**` o `app.routero://**`, así que esos dos patrones bastan.

## Netlify

Netlify ya no se usa: los cuatro sitios se borraron el 23 nov 2026 y sus `netlify.toml` se quitaron del repositorio el 25 nov 2026.
Si en Supabase todavía aparece `https://routero.netlify.app/**` en Redirect URLs, quítelo.
