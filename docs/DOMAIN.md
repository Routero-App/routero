# Own domain: what to change by hand

The code already points to the new domain. What is left can only be done in the dashboards.

- Web app: https://app.routerodispatch.com
- Sales website: https://routerodispatch.com. `www` redirects to the same path on the root (301) through a Cloudflare
  redirect rule: [`DEPLOYMENT.md`](DEPLOYMENT.md) §3
- Support: routero.support@gmail.com (unchanged)

## Supabase for routero-pruebas (Authentication → URL Configuration)

1. **Site URL:** `https://app.routerodispatch.com`
2. **Redirect URLs** (add):
   - `https://app.routerodispatch.com/**`
   - `app.routero://**` (keep it: it is the native app's scheme, `appId` from `app/native-app/identity.json`)

Do the same in the production project when it exists.

## Redirect paths the code uses

- Trying without an account: `/?probar=1` (`15-guest.js`). The address loses the parameter when the person signs in.
- Email confirmation (`signUp`, `app/public/js/15-login.js`): on the web it returns to `origin + pathname` of the current page (root `https://app.routerodispatch.com/`). In the native app it returns to `app.routero://auth`.
- Password recovery (`resetPasswordForEmail`, `app/public/js/15-login.js`): web `https://app.routerodispatch.com/`; native `app.routero://auth`.
- Invitations: there is no link or code; they are matched by the session's email (`routero_invitaciones_pendientes`).

All of them fall under `https://app.routerodispatch.com/**` or `app.routero://**`, so those two patterns are enough.

## Netlify

Netlify is no longer used: the four sites were deleted on Nov 23, 2026 and their `netlify.toml` files were removed from the repository on Nov 25, 2026.
If `https://routero.netlify.app/**` still appears in Supabase's Redirect URLs, remove it.
