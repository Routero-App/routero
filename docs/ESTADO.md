# Estado del plan de Routero (memoria entre sesiones)

**Cada sesión empieza aquí.** Cuando Matías escribe "sigue": leer este archivo y [`RETRATO.md`](RETRATO.md), tomar la primera
sesión de "Qué sigue" que no esté bloqueada, hacerla entera y, al terminar, actualizar este archivo en el mismo commit (qué se hizo,
evidencia, qué quedó esperando). Una sola sesión cambiando código a la vez; todo a `test`, nunca a `prod` sin su orden.

Fuente de las ideas: [`prompts-routero.md`](prompts-routero.md) (20 prompts, P1–P20 en el orden del archivo). Son ideas, no tareas:
el triaje de abajo decide qué entra.

Última actualización: 20 dic 2026, sesión S1 (configuración).

## Qué sigue (en este orden)

| #   | Sesión                                  | Prompts             | Por qué en este lugar                                                                                                                                                              | Esfuerzo |
| --- | --------------------------------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| S1  | Configuración y reglas duras            | P2, P4, P5, P6      | Sostiene todo lo demás y abarata cada sesión siguiente. Permisos: primero plan, Matías aprueba (ver abajo)                                                                         | 1 corta  |
| S1b | Acceso de desarrollador (Luis y Leo)    | P10                 | Los dos son **Admin** en GitHub (Matías, 20 dic): pueden cambiar ajustes, borrar `prod` y saltarse reglas. Va antes que el código. Solo lectura y plan; bajar roles lo hace Matías | 1 corta  |
| S2  | Romper Routero (dinero, datos, cuentas) | P11 + resto de P9   | Lo que puede costar plata o datos va antes que lo cosmético. Incluye retirar "Borrar todo" y los 2 recorridos inestables                                                           | 2        |
| S3  | Lanzamiento: lo aburrido que falta      | P12 (+ base de P19) | La web ya tiene 404, sitemap, robots, tarjeta social y 9 páginas de preguntas; faltan correos, medición y Search Console                                                           | 1        |
| S4  | Pulido de interfaz                      | P13 (+ revisar P14) | Cosmético: después de S2. Teclado, teléfono de 360 px y movimiento reducido en todo lo que toque                                                                                   | 1        |

Detalle de cada sesión:

- **Primer paso de la próxima sesión (5 min).** Probar `.claude/settings.json`: crear un `.env` falso (está en `.gitignore`) e
  intentar leerlo con Read y con `cat .env`; intentar `git push --dry-run origin test:prod` y `git push --dry-run -f origin test`.
  Los cuatro tienen que salir bloqueados por permisos. Anotar el resultado aquí y borrar el `.env` falso. Si alguno pasa, ajustar el
  patrón y repetir.

- **S1.** (a) Inventario de lo que carga cada sesión con tamaños reales; lista de conectores y plugins de la cuenta para que Matías
  apague los que no sirven a Routero. (b) Acortar `AGENTS.md` sin perder reglas (las de seguridad se quedan). (c) Propuesta de
  `.claude/settings.json` en el repo con `permissions.deny` para leer `.env*` y para `git push` a `prod`/force push, probada con un
  intento seguro. Se escribe y se prueba solo después del OK de Matías (es un cambio de permisos). (d) P4/P5: veredicto ya tomado
  abajo; solo se revisa si `agent-skills` se queda o se va. Nada de terceros entra sin verificar fuente, hooks y costo.
- **S2.** Las 14 acciones de P11 en `test` con usuarios falsos, empezando por: doble clic y botón atrás en confirmar venta y en
  registrar cobro (innegociable 4), sin red a mitad de un guardado, dos sesiones a la vez, zona horaria (Tokio y UTC−8 cerca de
  medianoche: "ventas de hoy", rutas del día), borrar cuenta y volver con el mismo correo. Cada falla grave con su prueba
  automática. Viajan con ella: retirar "Borrar todo" (decidido el 18 dic, `PRD.md` §5), los recorridos inestables `e2e_marca`
  paso 7 y `e2e_pos` "cliente nuevo desde el POS" con `--trabajadores 4`, y la política de Storage que no mira la extensión del
  archivo (pendiente de la auditoría del 9 dic).
- **S3.** Correo transaccional (confirmación, recuperación, invitación) llegando a bandeja y no a spam desde el SMTP actual;
  medición sin scripts de terceros (la web no lleva JavaScript por decisión): analítica de la zona en Cloudflare + embudo desde la
  propia base (`herramientas/resumen-pruebas.js`); pasos para conectar Search Console; convertir
  `docs/LANZAMIENTO_2026-12-18.md` en un checklist reutilizable por despliegue.
- **S4.** Los 17 puntos de P13 contra capturas reales (`venta/herramientas/capturas.mts` y la app), arreglados en tokens y
  componentes compartidos. P14 ya está hecho: solo se confirma que nada se rompió.

## Esperan una señal (no se hacen antes)

| Prompt                      | Señal que lo activa                                                                               |
| --------------------------- | ------------------------------------------------------------------------------------------------- |
| P10 Acceso de desarrollador | Matías decide invitar a alguien. Entonces va justo después de S1 (es solo lectura y plan)         |
| P19 SEO de preguntas largas | 4–6 semanas de datos en Search Console (finales de enero 2027). Sin datos sería adivinar          |
| P20 Documentos para cobrar  | El primer cliente fundador dice que sí. Solo 3 piezas: bienvenida, factura manual y recordatorios |
| P3 Agentdood                | Matías pega los datos de conexión que le manda @agentdood por DM                                  |
| P8 Re-auditoría de las 14   | Antes de encender pagos: repetirla contra `routero-produccion` (la del 9 dic fue contra pruebas)  |

## Triaje de los 20 (20 dic 2026)

| #   | Prompt                    | Veredicto      | Razón en una línea                                                                                         | Esfuerzo |
| --- | ------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------- | -------- |
| P1  | 8 documentos base         | Ya está hecho  | `53dcea6` y `a948e47` (19 dic); decisiones del 18 dic en `PRD.md` §9                                       | —        |
| P2  | Que se limpie solo        | Aplica ahora   | S1. El costo real está en los conectores de la cuenta, no en el repo                                       | S1       |
| P3  | Agentdood                 | Después        | Necesita los datos del DM; no se adivina la URL                                                            | 30 min   |
| P4  | 3–4 de 30 herramientas    | No aplica      | Ya hay `agent-skills` y las de marketing; ninguna llena un hueco real. Se revisa solo `agent-skills` en S1 | —        |
| P5  | ECC                       | No aplica      | 300 skills y hooks que corren código; lo útil (chequeo de secretos) ya lo hicimos sin terceros             | —        |
| P6  | Reglas duras              | Aplica ahora   | Secretos hecho hoy (CI). Resto en S1: permisos de Claude, y GitHub que hace Matías                         | S1       |
| P7  | Scripts deterministas     | Ya está hecho  | `8ae9529`: `verificar.js`, resumen de pruebas, capturas                                                    | —        |
| P8  | Auditoría de las 14       | Ya está hecho  | 9 dic: 13/13 aplicables pasan; se repite contra producción antes de encender pagos                         | —        |
| P9  | Corrige los hallazgos     | Casi hecho     | Turnstile y La Popular resueltos; queda la extensión de archivos en Storage → S2                           | S2       |
| P10 | Acceso de desarrollador   | Después        | Solo cuando haya a quién invitar                                                                           | 1        |
| P11 | Romper Routero            | Aplica ahora   | S2. Toca dinero y datos: lo que más importa con clientes a punto de pagar                                  | S2       |
| P12 | Listo para lanzar         | Aplica ahora   | S3. La mayoría ya está; faltan correo, medición y Search Console                                           | S3       |
| P13 | 17 detalles de pulido     | Aplica después | S4. Cosmético, después de S2                                                                               | S4       |
| P14 | Transiciones              | Ya está hecho  | 17 dic: 3 adoptadas, 7 descartadas con razón (memoria `ui-motion`)                                         | —        |
| P15 | Contraseña "slingshot"    | Ya está hecho  | Se hizo y Matías pidió cambiarlo: hoy es el medidor de 4 barras (`fd4e756`)                                | —        |
| P16 | Pantalla de código OTP    | No aplica      | Routero no usa códigos: confirmación y recuperación son por enlace                                         | —        |
| P17 | Botones sociales          | No aplica      | La web no tiene perfiles sociales ni enlaces a redes: no hay nada que pulir                                | —        |
| P18 | Equipo de marketing       | Ya está hecho  | 19 dic: diagnóstico, plan de 8 semanas, kit de contacto y arreglos de la web (`aed05bf`)                   | —        |
| P19 | SEO de preguntas largas   | Después        | Sin datos de Search Console sería inventar; la base técnica ya está                                        | 1        |
| P20 | 10 documentos para cobrar | Casi no aplica | Routero se vende solo, no por proyecto; sirven 3 piezas cuando entre el primer cliente                     | 1 corta  |

Fusiones: P2+P4+P5+P6 son una sesión (S1). P11+P9 (S2). P12+P19 miran la misma web: P19 hereda lo que deje S3. P13+P14+P15+P16+P17
eran la misma interfaz: tres ya están hechos o no aplican, queda solo P13 (S4).

## Hecho

| Fecha      | Sesión | Qué                                                                                                                                                                                                                       | Evidencia                                                                                                                                       |
| ---------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-20 | S0     | Retrato (`RETRATO.md`), triaje y este archivo; `prompts-routero.md` al repo                                                                                                                                               | este commit                                                                                                                                     |
| 2026-12-20 | S0     | Regla dura de secretos en CI: `app/herramientas/verificar-sin-secretos.js` + `app/pruebas/prueba_sin_secretos.js` (6 pruebas). Rechaza archivos de credenciales y valores con forma de secreto en todo lo que está en git | Probada con un `.env.local` y una clave falsa de Stripe agregados a git a propósito: 2 hallazgos, salida 1, sin mostrar valores; después limpio |
| 2026-12-20 | S1     | `AGENTS.md` más corto sin perder reglas (8,9 → 8,5 KB): el detalle de la regla 9 vive en `verificar-sin-html.js` y la lista de scripts en `herramientas/LEEME.md`                                                         | `node herramientas/verificar.js`                                                                                                                |
| 2026-12-20 | S1     | Inventario de lo que carga cada sesión (abajo, "Configuración de Claude")                                                                                                                                                 | —                                                                                                                                               |

## Configuración de Claude (inventario S1, 20 dic 2026)

Tamaños estimados: 1 token ≈ 4 caracteres; es una estimación, no una medición del modelo.

| Qué carga cada sesión                                                    | Dónde vive       | Costo aprox.                                     | Decisión                                                                                                             |
| ------------------------------------------------------------------------ | ---------------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `CLAUDE.md` → `AGENTS.md`                                                | repo             | ~2.100 tokens                                    | Se queda (acortado). Son las reglas que cambian el trabajo en cada sesión                                            |
| Plugin `agent-skills` (~40 descripciones de skills)                      | cuenta claude.ai | ~3.500 tokens                                    | Apagar: repite lo que `AGENTS.md` y los documentos base ya dicen                                                     |
| Plugin `stripe` (~14 skills)                                             | cuenta claude.ai | ~1.500 tokens                                    | Apagar hasta encender pagos                                                                                          |
| Conectores Supabase, Notion, Claude Docs/Artifacts                       | cuenta claude.ai | nombres + instrucciones                          | Se quedan: base de datos, tareas y log (regla 8), documentos                                                         |
| Gmail (2 cuentas)                                                        | cuenta claude.ai | ~50 herramientas                                 | Dejar una sola (la de soporte, si se usa)                                                                            |
| Canva, Figma, Spotify, Apify, Netlify, Google Calendar/Sheets/Docs/Drive | cuenta claude.ai | ~250 herramientas + instrucciones, ~5.000 tokens | Apagar: Routero no usa diseño en Figma/Canva, no está en Netlify, retiró Google Sheets, y Apify es raspado (regla 7) |

Ahorro estimado si apagas lo propuesto: unos 10.000 tokens por sesión, antes de escribir una línea. No hace más listo al modelo:
solo deja más espacio y menos herramientas que confundir. Se apaga en claude.ai → Settings → Connectors (y Plugins), y se vuelve a
encender igual.

Permisos de Claude en el repo (**aprobado por Matías el 20 dic**): `.claude/settings.json` con `permissions.deny` para leer
`.env` (y `.env.local`, `.development`, `.production`, `.test`; `.env.example` sí se lee), `privado/`, `cat *.env`, y `git push`
a `prod`, con `--force`/`-f` o con `+`. Es una barrera de segundo nivel: se puede rodear con otro comando, así que la regla dura de
verdad es la de GitHub (punto 2 de "Esperando a Matías"). **Sin probar todavía:** los ajustes se cargan al abrir una sesión y la
del 20 dic empezó antes de que existiera el archivo; `claude -p` no tiene sesión iniciada en el contenedor. La prueba es el primer
paso de la próxima sesión (abajo). Revertir: borrar `.claude/settings.json` y hacer commit.

Regla para lo que entre después: una skill, plugin o conector se queda solo si sirve a Routero al menos una vez por semana, viene
de una fuente oficial revisada (hooks y scripts leídos) y su costo de contexto está anotado en esta tabla. Repetir esta revisión
una vez al mes o cuando se instale algo.

## Esperando a Matías

1. ~~Escaneo de secretos y protección al hacer push~~: Matías los activó el 20 dic; verificado por API (`enabled` los dos).
2. **Regla de `prod`** (sigue sin protección, verificado hoy): Settings → Rules → Rulesets → New branch ruleset → nombre `prod` →
   Enforcement: Active → Target: Include by pattern `prod` → marcar "Restrict deletions" y "Block force pushes" → Create.
3. **Borrar las 6 ramas viejas** (siguen ahí): `arreglos-errores-discord`, `arreglos-samuel-dic16`, `inicio-vendedor-solo-hoy`,
   `migrationNext`, `quitar-datos-la-popular`, `reorganizar-app`. GitHub → Branches → ícono de basurero en cada una. Hay respaldo
   en `patches/2026-12-17-ramas/` de los archivos del proyecto.
4. **Conectores y plugins de la cuenta de claude.ai**: apagar lo que propone la tabla "Configuración de Claude".
5. ~~OK para los permisos de Claude en el repo~~: aprobado el 20 dic.
6. Solo él: revisión legal de los textos del 7 dic con abogado (`patches/2026-12-19-legales-pendientes/` en los archivos del
   proyecto) y después `activar-legales.sql` en producción; DM a @agentdood; reconstruir las apps nativas contra producción
   (Codemagic).

## Descartado y por qué

- P4: de las 30, ninguna. Nombres sin verificar de un audio; lo que sí existe se pisa con `agent-skills`, las skills de marketing
  verificadas el 19 dic o con nuestros propios scripts. Revisar solo si aparece un hueco concreto.
- P5 ECC: el plugin entero contradice la limpieza; sus hooks son código que corre solo. Lo único que nos servía era el chequeo de
  secretos y quedó hecho en el repo, sin dependencias.
- P16 OTP: no hay código de verificación en ningún flujo. Se vuelve a mirar solo si Matías decide un segundo factor.
- P17 botones sociales: no hay redes. Si Matías crea perfiles, entra como detalle de S4, nunca sesión propia.
- P20 en su forma completa: acuerdo, brief, reporte mensual y menú de paquetes son de freelance, no de una suscripción.
