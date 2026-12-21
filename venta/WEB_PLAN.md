# Routero: web para quien llega por primera vez

## Objetivo y alcance

Convertir routerodispatch.com en una web comercial mobile-first para distribuidoras de Estados Unidos. Acción principal: **Prueba gratis**, que abre la creación de cuenta en app.routerodispatch.com. Acción secundaria: ver pantallas y solicitar una demo. La app y sus datos empresariales no forman parte de este cambio.

Matías autorizó adaptar el ejemplo y construirlo. También eligió recibir formularios como borradores de correo dirigidos a routero.support@gmail.com: el visitante revisa y envía desde su aplicación de correo. No hay envío automático.

## Páginas y navegación

| Página       | Ruta en inglés                                                   | Función                                                                             |
| ------------ | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Inicio       | /                                                                | Producto, destinatario, prueba de 7 días y botón antes del contenido secundario     |
| Producto     | /product/                                                        | Funciones agrupadas en ventas, reparto y gestión                                    |
| Cómo empezar | /get-started/                                                    | Dispositivos, conexión inicial, datos de ejemplo, configuración, impresión y equipo |
| Soluciones   | /solutions/                                                      | Alimentos y bebidas, suministros y equipos pequeños; cada registro tiene su página  |
| Precios      | /pricing/                                                        | Planes y límites existentes, como propuesta; no activa cobros                       |
| Recursos     | /resources/                                                      | Guías y novedades publicadas                                                        |
| Preguntas    | /faq/                                                            | Respuestas editables por registro                                                   |
| Demo         | /demo/                                                           | Capturas reales con datos inventados y solicitud de demo                            |
| Contacto     | /contact/                                                        | Contacto general y solicitud privada de soporte                                     |
| Legales      | /legal/terms/, /legal/privacy/, /legal/refunds/, /legal/cookies/ | Documentos existentes y su estado de borrador                                       |

Cada página tiene equivalente /es/. La cabecera muestra Producto, Cómo empezar, Precios y Recursos. Soluciones, Demo, Contacto, Preguntas y documentos legales se alcanzan desde el pie; la demo también está en la portada. La acción de prueba gratis está en cabecera, portada y cierres.

## Colecciones y campos

Un archivo JSON por registro en venta/content/<colección>/<slug>.json. Se edita o agrega ese archivo sin modificar HTML, CSS ni las plantillas.

| Colección     | Campos específicos                                               | Reutilización                                    |
| ------------- | ---------------------------------------------------------------- | ------------------------------------------------ |
| features      | group: sales/delivery/management                                 | Inicio y Producto                                |
| questions     | title = pregunta; summary = respuesta                            | Preguntas                                        |
| demos         | image por idioma, alt por idioma, width, height                  | Galería de demo                                  |
| guides        | steps con title/body por idioma                                  | Recursos y página individual                     |
| solutions     | steps con title/body por idioma                                  | Soluciones y página individual                   |
| announcements | publishAt, expiresAt                                             | Recursos, solo cuando haya novedades verificadas |
| planes        | Catálogo existente generado del esquema (`supabase/migrations/`) | Precios y comparación; no se cambia a mano       |

Todos los registros tienen slug, status (draft/published/archived), order, title y summary en en/es, y seo.en/es con title y description. publishAt y expiresAt son opcionales, en UTC ISO (por ejemplo 2026-12-01T14:00:00Z). Los borradores, futuros, vencidos y archivados no salen en las páginas ni en el sitemap. El build falla ante traducciones incompletas, slugs inválidos, fechas inválidas o imágenes sin texto alternativo.

No se inventan testimonios, clientes, estadísticas ni novedades. El anuncio incluido es un ejemplo en borrador, no público.

## Edición, roles y permisos

| Rol de trabajo        | Actividad                                                     | Acceso                                                      |
| --------------------- | ------------------------------------------------------------- | ----------------------------------------------------------- |
| Visitante             | Leer y preparar una solicitud por correo                      | Solo web pública; sin acceso editorial ni datos de empresas |
| Editor de contenido   | Agregar o modificar un JSON y confirmarlo en `test` (sin PR)  | Acceso al repositorio que le conceda el propietario         |
| Revisor/publicador    | Revisar textos, traducciones y pruebas; pasar `test` a `prod` | Propietario o persona autorizada en GitHub                  |
| Administrador técnico | Plantillas, configuración, integraciones y permisos           | Administración del repositorio y Cloudflare                 |

La edición implementada está en GitHub/archivos JSON, no en un panel CMS con usuarios nuevos. Estas son responsabilidades del flujo editorial: no son una separación de permisos por carpeta. Una persona con permiso de escritura en el repositorio puede modificar código; el propietario debe revisar los PR. No se conceden accesos, ni se cambian reglas de seguridad automáticamente. Un panel CMS con permisos restringidos requeriría elegir y conectar un proveedor de identidad/CMS.

Los roles de dueño, despacho, vendedor y chofer de la **app** siguen siendo independientes de los roles editoriales de la web.

## Formularios, privacidad y evidencias

- Contacto: correo y mensaje obligatorios; nombre/empresa opcional.
- Demo: correo y qué quiere ver obligatorios; nombre/empresa opcional.
- Soporte privado: correo y mensaje obligatorios; nombre/empresa opcional.
- Sin teléfono, dirección, tarjeta, contraseña, archivos adjuntos ni listas de clientes.
- Cada formulario tiene dos casillas separadas, sin premarcar: lectura de términos y permiso de usar correo/mensaje para responder, con sus enlaces.
- Se incluyen propósito, idioma, versión/estado de los documentos y página de origen en el borrador.
- El sitio no guarda solicitudes, no crea una base de leads y no las publica. El visitante elige enviarlas; luego existen en su correo y en el buzón destinatario.
- No hay mensaje falso de éxito ni promesa de entrega. Es necesario tener una aplicación/gestor de correo configurado; se ofrece la dirección como alternativa.
- No hay consentimiento de marketing. Los documentos siguen marcados como borrador; estas confirmaciones no activan un contrato o pago.
- El correo recibido conserva fecha, remitente y valores declarados. Esto no es un registro inmutable ni prueba de consentimiento del servidor: el visitante puede editar el borrador. La app mantiene su mecanismo propio de evidencia para cuentas; este cambio no lo reemplaza.
- Política de retención y acceso al buzón: debe administrarla el operador, fuera del generador público. Nunca se debe copiar una solicitud a las colecciones de contenido.

## Integraciones externas

| Integración                   | Estado                                                                                               |
| ----------------------------- | ---------------------------------------------------------------------------------------------------- |
| App Routero / registro        | Enlace a APP_URL; sin duplicar usuarios ni datos                                                     |
| Correo                        | mailto a SOPORTE; elegido por Matías; requiere aplicación de correo                                  |
| GitHub                        | Fuente, revisión y publicación por las ramas `test` y `prod` (sin PR)                                |
| Cloudflare Pages              | Hosting existente; dos proyectos, app y web comercial separados                                      |
| Pago alojado                  | Apagado; Stripe Checkout conserva la integración existente, apagada, descrita en `venta/PAYMENTS.md` |
| CMS externo / CRM / analítica | No incorporados ni necesarios para esta versión                                                      |

Los datos de tarjeta nunca se solicitan ni se almacenan aquí. Al habilitar pagos en el futuro, se requiere un proveedor alojado configurado y el flujo aprobado de PAYMENTS.md; no se simula un checkout.

## SEO por página y registro

Cada página incluye título, descripción, canonical, hreflang en/es/x-default y metadatos Open Graph/Twitter. Las guías y soluciones usan los campos SEO del registro. Las colecciones sin página individual contribuyen al contenido de su índice; sus campos SEO quedan preparados para una futura página individual. Imágenes con alt en ambos idiomas; capturas con descripción visible. No se añaden videos sin subtítulos o transcripción.

Sitemap solo con páginas publicables. Los documentos legales en borrador conservan noindex. Los JSON editoriales, borradores y formularios privados no se copian al directorio público.

## Plan de pruebas móviles

- 360, 390 y 768 px: navegación, lectura, CTA inicial, tablas desplazables y cero desborde horizontal.
- Portada 390 × 844: prueba gratis completa dentro de la primera pantalla.
- Recorrido en/es de todas las páginas: enlaces, idioma equivalente, títulos, canonical y hreflang.
- Teclado: salto al contenido, foco visible, recorrido de formularios y casillas independientes.
- Validación nativa: correo inválido, mensaje vacío, casilla omitida y caso válido. La prueba no envía correos reales.
- Axe WCAG A/AA, contraste, zoom y movimiento reducido. Campos de al menos 16 px para evitar zoom forzado en iPhone.
- Capturas y textos alternativos; no se incrustan videos sin alternativa textual.
- Sin scripts, peticiones a terceros, cookies ni persistencia de formularios.
- Regresión de caché: nombres CSS por hash de contenido.
- Revisión en navegador externo además del navegador integrado; comprobar tanto en frío como recargando una pestaña existente.
- Prueba manual final de apertura del gestor de correo en iOS, Android y escritorio: el usuario debe confirmar que el borrador contiene los datos y enviarlo por su cuenta.

## Orden de construcción

1. Modelo de contenido, validación y reglas de publicación.
2. Navegación, portada y recorrido de inicio.
3. Producto, soluciones y guías generadas por registros.
4. Demo, contacto y soporte mediante borradores de correo.
5. SEO, privacidad, accesibilidad, caché y pruebas.
6. Push a `test`, vista previa, correcciones y publicación en el dominio existente.

## Revisión de separación

- Contenido público: colecciones editoriales revisadas y publicadas.
- Datos privados: empresas/cuentas de la app y correos de solicitudes, fuera del sitio estático.
- Pagos: proveedor alojado externo, actualmente deshabilitado.
- Registros reutilizables: funciones, guías, soluciones, preguntas, capturas y anuncios.
- Ningún diseño de iglesia, donación, oración ni equipo pastoral forma parte de Routero.
