# Revisión legal de Routero — 19 de noviembre de 2026

> Nota, 26 nov 2026: las rutas de este informe son anteriores a la reorganización del repositorio (la app está hoy en `app/`, la web de venta en `venta/`; ver `README.md`). Los archivos de migración citados se consolidaron en un solo archivo, `supabase/migrations/20261125000500_routero_esquema.sql` (las migraciones citadas son su historia; los nombres de función y tabla se encuentran buscándolos en ese archivo). El informe no se reescribió.

## Decisiones confirmadas por Matías

Operación en Estados Unidos, a nombre de una persona natural. Mercados iniciales:
Nueva Jersey, Nueva York, Pensilvania y estados cercanos aún por delimitar.
Acceso inicial estimado USD 100 y planes de USD 30–50 mensuales con funciones
distintas: **no son precios finales**. No habilitar pagos con estas estimaciones.

Nombre legal completo, correo público de privacidad/soporte, dirección comercial
y estado del operador: **pendientes por petición expresa de Matías**.
No sustituirlos por datos del piloto ni inventar correos. Se conservan los espacios
en `legal/config.json`. No hace falta publicar SSN ni pedirlo a los usuarios.

## Qué se implementa y qué queda por cerrar

| Área                  | Medida o hallazgo                                                                                                    | Pendiente antes del lanzamiento                                                                                                     |
| --------------------- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Documentos            | Términos, privacidad, cookies y reembolsos en español e inglés, versiones y SHA-256                                  | Completar operador; revisión de abogado de NJ/NY/PA; aprobar textos definitivos                                                     |
| Aceptación            | Casillas separadas, sin marcar, enlaces a cada documento; privacidad es lectura, no marketing                        | Publicar versiones finales mediante migración NUEVA y activar vigencia                                                              |
| Evidencia             | Usuario Auth, empresa autorizada, contexto, ambas decisiones, método y hash; fecha del servidor; idempotencia y RLS  | Política aprobada de conservación, exportación probatoria y eliminación legal controlada                                            |
| Identidad             | Alta inicial se distingue de correo confirmado; eventos autenticados posteriores                                     | Verificar configuración de confirmación de email y condiciones del proveedor                                                        |
| Offline               | Fecha del dispositivo declarada; registro pendiente se conserva antes del cambio y luego recibe fecha del servidor   | Supervisar pendientes; la hora local no prueba fecha de aceptación en servidor                                                      |
| Formularios           | Cuenta/login/invitación y ficha de cliente: dos controles del usuario que opera                                      | Aplicar el componente a futuros formularios públicos/contacto/checkout antes de publicarlos                                         |
| Recuperación/derechos | No se condicionan a aceptar condiciones nuevas                                                                       | Canal de privacidad operativo y procedimiento de identidad proporcional                                                             |
| Cookies               | Sin analítica/publicidad en el código revisado; localStorage/IndexedDB/caché funcionales                             | Revisar cookies y cabeceras reales de Netlify/Supabase en producción; revisar antes de añadir terceros                              |
| Datos                 | Nombre visible de cuenta opcional; no documento/SSN/fecha completa/tarjeta; campos adicionales de cliente opcionales | Inventario de datos del servidor, plazos, respaldo, dispositivos compartidos y borrado                                              |
| Imágenes              | 300 fotos de catálogo tienen origen en PDF pero no licencia acreditada; logo y SVG requieren acreditar autoría       | Obtener permisos/cesión/licencias o sustituir; no reutilizar fotos del piloto en marketing                                          |
| Cobros                | No hay checkout ni cargos nuevos                                                                                     | Fijar planes, impuestos, precio inicial vs recurrente, renovación, consentimientos específicos, cancelación simple y confirmaciones |
| Reembolsos            | Borrador sin imponer “no reembolsos” ni una garantía comercial inventada                                             | Elegir plazo voluntario, tratamiento del acceso inicial, periodos usados y circuito de incidencias                                  |
| Proveedores           | Netlify, Supabase; Google/WhatsApp/mapas/impresión solo según función                                                | Contratos/DPA, subencargados, regiones, transferencias, controles, retención y respuesta a incidentes                               |
| Seguridad             | Aislamiento y permisos existentes, autenticación y evidencias mínimas                                                | Programa documentado de seguridad, revisión de dependencias, vulnerabilidades, respaldos y simulacro de brecha                      |
| Accesibilidad         | Etiquetas, enlaces, foco y contraste básicos en nuevas pantallas                                                     | Auditoría WCAG y obligaciones de accesibilidad según servicio/usuarios                                                              |

El negocio cliente suele ser responsable/controlador de sus clientes. Routero
debe asumir sus obligaciones como proveedor/encargado en un **acuerdo de
tratamiento de datos**, pendiente de revisión contractual. El cliente no puede
liberar a Routero de toda responsabilidad por escribir una casilla.
No atribuir la aceptación del empleado al titular tercero de una ficha comercial.

## Fuentes oficiales revisadas

No se concluye que todas las leyes estatales sean aplicables por igual. Número de
empresas no equivale a número de personas cuyos datos se procesan. Los contextos
B2B y de consumidor y los umbrales requieren evaluación; no declarar exención
solo por ser un SaaS para negocios.

- FTC, minimización, seguridad y retención: https://www.ftc.gov/business-guidance/resources/protecting-personal-information-guide-business
- FTC, aplicaciones y privacidad: https://www.ftc.gov/business-guidance/resources/marketing-your-mobile-app-get-it-right-start
- ROSCA, consentimiento expreso de cobros recurrentes y cancelación sencilla: https://uscode.house.gov/us/usc/119-118/t15/s8403/
- La regla federal ampliada “click to cancel” de 2024 fue anulada; no citarla como vigente. El Federal Register del 12 feb 2026 restableció el texto anterior: https://www.govinfo.gov/content/pkg/FR-2026-02-12/html/2026-02866.htm
- Nueva York, GBL 527-a, texto vigente revisado 7 nov 2025: https://www.nysenate.gov/legislation/laws/GBS/527-A
- Nueva York, SHIELD Act (incluye credenciales y salvaguardas razonables): https://ag.ny.gov/resources/organizations/data-breach-reporting/shield-act
- Nueva Jersey, privacidad: ley y FAQ oficial. 100.000 consumidores, o 25.000 más ingresos/descuento por venta de datos; exclusiones/contextos y obligaciones del encargado: https://pub.njleg.state.nj.us/Bills/2022/PL23/266_.HTM y https://www.njconsumeraffairs.gov/ocp/Pages/NJ-Data-Privacy-Law-FAQ.aspx
- Nueva Jersey, opción online para iniciar cancelación de suscripción contratada online: https://pub.njleg.state.nj.us/Bills/2022/AL23/241_.PDF
- Pensilvania, notificación de brechas y modificaciones de 2024: https://legis.state.pa.us/WU01/LI/LI/US/HTM/2005/0/0094..HTM y https://www.palegis.us/statutes/unconsolidated/law-information?ActNum=033.&SessInd=0&SessYr=2024
- Pensilvania HB78 figura como proyecto en la ficha legislativa consultada; no tratar un proyecto como ley promulgada: https://www.palegis.us/legislation/bills/2025/hb0078

Siguientes validaciones por alcance: Connecticut/Delaware/Maryland u otros
“alrededores” al definirlos; normas fiscales y registro del negocio; leyes de
firmas electrónicas y conservación; menores; comunicaciones comerciales si se
añaden; accesibilidad; obligaciones de marketplaces Apple/Google cuando se publiquen
apps nativas. SIC/Colombia no se asume autoridad principal para esta operación US;
evaluar por separado si se atienden titulares u operaciones sujetos a Colombia.

## Publicación y límites de esta entrega

Inspección HTTP puntual de la página raíz pública el 19 nov: respuesta 200,
HTTPS/HSTS y sin cabecera Set-Cookie en ESA respuesta. Esto no evalúa todas las
peticiones de Auth/integraciones ni equivale a una auditoría de cookies completa.
Se agregan en Netlify no-referrer, nosniff y restricciones de APIs que la app no
requiere (micrófono/geolocalización); cámara solo del propio origen.

Revisión técnica posterior: las capturas se vinculan al actor al marcar, se
revalidan tras esperas/modales y no se atribuyen a otra cuenta. El formulario sin
empresa registra su aceptación antes de crear/unirse. Los rechazos permanentes
de evidencia se conservan y se muestran, sin bloquear cambios independientes.

Cada documento se puede guardar en texto antes de aceptar. La exportación de
evidencias incorpora los cuatro textos exactos: términos, privacidad y los anexos
de cookies/reembolsos. El aviso de cookies se conserva como información; no se
registra como consentimiento para seguimiento. El servidor marca si las versiones
eran vigentes al recibir el evento; un pendiente offline de una versión anterior
puede conservarse como evidencia histórica, sin hacerlo pasar por aceptación de
una versión nueva. Las altas exigen aceptación vigente. Una sesión que cambió de
usuario no puede atribuir la captura anterior al nuevo usuario.

Revisión de Terra: conservar y poder reproducir registros cuando la ley lo exige
(E-SIGN, 15 USC 7001(d)-(e)); analizar por separado los avisos legalmente requeridos
por escrito a consumidores bajo 7001(c), sin suponer que se aplica a todo B2B.
Fuentes: https://uscode.house.gov/us/usc/119-124/t15/s7001/ y
https://www.copyright.gov/engage/photographers/.
Origen en PDF no demuestra licencia del fotógrafo ni permiso sobre marcas.

`ROUTERO_COMERCIAL=1 node build.js` debe FALLAR mientras falten datos y decisiones.
El build ordinario permite revisar el borrador sin certificar cumplimiento.
Los borradores no pueden activarse como documentos vigentes del servidor ni
registrarse como contratos definitivos. No se ejecutan migraciones remotas.

Este documento es una revisión de producto y técnica con fuentes oficiales,
no una certificación de cumplimiento de todas las leyes ni sustituto de una
revisión jurídica de hechos, contratos y operación real.

## Eliminación de cuenta/empresa preparada (21 nov)

Ver ELIMINAR_CUENTA.md: confirmación escrita, último gestor, proceso recuperable Storage/Auth y limpieza local. No hay plazo legal por omisión: se exige configurar evidencia_dias y fundamento aprobados antes de aceptar solicitudes. La evidencia mínima se separa del uso ordinario y vence; el mantenimiento programado elimina la vencida. Se conserva un registro operativo mínimo de la solicitud completada durante 30 días (plazo técnico declarado).

Siguen pendientes: aprobar qué categorías justifican retención y por cuánto tiempo; ciclo de respaldos/restauraciones; atención de derechos sobre datos de otros negocios/texto libre; canal de privacidad. No se habilita ni certifica el lanzamiento por añadir esta función. No se ejecutaron borrados reales en esta entrega.
