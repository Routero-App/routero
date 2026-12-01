/* Account deletion page (published as legal/eliminar-cuenta.html). Formerly hand-written HTML; now rendered from this component
   by herramientas/generar-legales.js, like the four legal documents. The page works without the app: the form is wired up by
   public/legal/eliminar-cuenta.js (which reads #correo, #clave, #confirmacion, #solicitar, #resultado, #limpiar and #politica). */
import { renderToStaticMarkup } from "react-dom/server";

const ESTILO_BORRADO =
  "main{max-width:720px;margin:32px auto;padding:20px}label{display:block;margin-top:16px}input{width:100%;min-height:44px}button{margin-top:20px;min-height:44px}";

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
        <main>
          <h1>Eliminar mi cuenta de Routero</h1>
          <p>
            Puede solicitarlo desde esta página sin instalar la app ni aceptar condiciones nuevas. Inicie sesión para
            comprobar su identidad. Si olvidó la contraseña, use{" "}
            <a href="../index.html">Olvidé mi contraseña en Routero</a>.
          </p>
          <p>
            Se eliminarán su acceso y perfil. Si es el único miembro de una empresa, esa empresa y todos sus clientes,
            productos, ventas, cobros, rutas y fotos también se eliminarán. En empresas compartidas debe quedar otra
            persona con permisos de gestión; asigne esos permisos en Equipo antes de solicitar el borrado. El historial
            comercial de otros negocios se conserva sin su identidad de cuenta.
          </p>
          <p>
            El proceso empieza al aceptar la solicitud y puede reintentarse si el servidor falla; aceptar no significa
            que el borrado haya terminado. La evidencia legal mínima se separa de los datos de uso ordinario y se
            elimina al vencer la política aprobada. Las copias de seguridad del proveedor tienen un ciclo separado,
            pendiente de documentar antes del lanzamiento.
          </p>
          <p id="politica" role="status">
            Consultando política de conservación…
          </p>
          <p>
            En este dispositivo se borrarán todas las copias locales de empresas Routero y los cambios sin enviar,
            también los de otras cuentas. Guarde antes los respaldos que necesite. Otros dispositivos deberán cerrar
            sesión y limpiar sus copias locales.
          </p>
          <form id="borrado-form">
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
          <button className="btn" id="limpiar" hidden>
            Reintentar limpieza del dispositivo
          </button>
          <p>
            <a href="privacidad.html">Política de privacidad</a> · <a href="../index.html">Volver a Routero</a>
          </p>
        </main>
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
