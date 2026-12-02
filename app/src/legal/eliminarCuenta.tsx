/* Account deletion page (published as legal/eliminar-cuenta.html). Rendered from TSX by herramientas/generar-legales.js. */
import { renderToStaticMarkup } from "react-dom/server";

const ESTILO_BORRADO =
  ".ec-env{max-width:740px;margin:32px auto;padding:0 20px 48px}" +
  ".ec-top{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:20px}" +
  ".ec-marca{font-weight:800;font-size:1.15rem;letter-spacing:-0.02em;color:var(--barra);text-decoration:none}" +
  ".ec-tarjeta{background:var(--sup);border:1px solid var(--borde);border-radius:16px;padding:32px;box-shadow:var(--sombra)}" +
  ".ec-tarjeta h1{margin:0 0 16px;font-size:1.7rem;line-height:1.2;letter-spacing:-0.025em}" +
  ".ec-tarjeta p{color:var(--texto-2);line-height:1.65;margin:0 0 14px}" +
  ".ec-aviso{background:var(--fondo);border:1px solid var(--borde);border-radius:10px;padding:12px 16px;font-weight:600;color:var(--texto);margin:18px 0}" +
  ".ec-form{margin-top:20px;padding-top:20px;border-top:1px solid var(--borde)}" +
  ".ec-form label{display:block;font-weight:600;font-size:0.92rem;margin-top:14px;margin-bottom:6px}" +
  ".ec-form input{width:100%;min-height:44px}" +
  ".ec-form button{margin-top:20px;min-height:46px}" +
  ".ec-pie{margin-top:24px;padding-top:16px;border-top:1px solid var(--borde);font-size:0.9rem;color:var(--texto-3)}" +
  "@media(max-width:600px){.ec-env{margin:16px auto;padding:0 12px 32px}.ec-tarjeta{padding:20px}}";

const SCRIPTS_BORRADO = [
  "../js/vendor/supabase.js",
  "../js/routero-config.js",
  "../js/17-borrado-local.js",
  "eliminar-cuenta.js",
];

function PaginaEliminarCuenta() {
  return (
    <html lang="es">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <meta name="referrer" content="no-referrer" />
        <title>Eliminar mi cuenta · Routero</title>
        <link rel="stylesheet" href="../css/app.css" />
        <style dangerouslySetInnerHTML={{ __html: ESTILO_BORRADO }} />
      </head>
      <body>
        <div className="ec-env">
          <div className="ec-top">
            <a className="ec-marca" href="../index.html">
              Routero
            </a>
            <a className="btn btn-secundario btn-chico" href="../index.html">
              Volver a Routero
            </a>
          </div>
          <main className="ec-tarjeta">
            <h1>Eliminar mi cuenta de Routero</h1>
            <p>
              Puede solicitarlo desde esta página sin instalar la app ni aceptar condiciones nuevas. Inicie sesión para
              comprobar su identidad. Si olvidó la contraseña, use{" "}
              <a href="../index.html">Olvidé mi contraseña en Routero</a>.
            </p>
            <p>
              Se eliminarán su acceso y perfil. Si es el único miembro de una empresa, esa empresa y todos sus clientes,
              productos, ventas, cobros, rutas y fotos también se eliminarán. En empresas compartidas debe quedar otra
              persona con permisos de gestión; asigne esos permisos en Equipo antes de solicitar el borrado. El
              historial comercial de otros negocios se conserva sin su identidad de cuenta.
            </p>
            <p>
              El proceso empieza al aceptar la solicitud y puede reintentarse si el servidor falla; aceptar no significa
              que el borrado haya terminado. La evidencia legal mínima se separa de los datos de uso ordinario y se
              elimina al vencer la política aprobada. Las copias de seguridad del proveedor tienen un ciclo separado,
              pendiente de documentar antes del lanzamiento.
            </p>
            <p id="politica" className="ec-aviso" role="status">
              Consultando política de conservación…
            </p>
            <p>
              En este dispositivo se borrarán todas las copias locales de empresas Routero y los cambios sin enviar,
              también los de otras cuentas. Guarde antes los respaldos que necesite. Otros dispositivos deberán cerrar
              sesión y limpiar sus copias locales.
            </p>
            <form id="borrado-form" className="ec-form">
              <label htmlFor="correo">Correo de su cuenta</label>
              <input id="correo" type="email" autoComplete="username" required />
              <label htmlFor="clave">Contraseña</label>
              <input id="clave" type="password" autoComplete="current-password" required />
              <label htmlFor="confirmacion">Escriba ELIMINAR MI CUENTA</label>
              <input id="confirmacion" autoComplete="off" spellCheck="false" required />
              <button className="btn btn-peligro" id="solicitar" type="submit">
                Solicitar eliminación
              </button>
            </form>
            <p id="resultado" role="status" aria-live="polite"></p>
            <button className="btn btn-secundario" id="limpiar" hidden>
              Reintentar limpieza del dispositivo
            </button>
            <p className="ec-pie">
              <a href="privacidad.html">Política de privacidad</a> · <a href="terminos.html">Términos</a> ·{" "}
              <a href="../index.html">Volver a Routero</a>
            </p>
          </main>
        </div>
        {SCRIPTS_BORRADO.map((src) => (
          <script key={src} src={src}></script>
        ))}
      </body>
    </html>
  );
}

/* The complete page, as served. */
export function paginaEliminarCuenta(): string {
  return "<!doctype html>\n" + renderToStaticMarkup(<PaginaEliminarCuenta />) + "\n";
}
