# Estado del plan de Routero (memoria entre sesiones)

**Cada sesión empieza aquí.** Cuando Matías escribe "sigue": leer este archivo y [`RETRATO.md`](RETRATO.md), tomar la primera
sesión de "Qué sigue" que no esté bloqueada, hacerla entera y, al terminar, actualizar este archivo en el mismo commit (qué se hizo,
evidencia, qué quedó esperando). Una sola sesión cambiando código a la vez; todo a `test`, nunca a `prod` sin su orden.

Fuente de las ideas: [`prompts-routero.md`](prompts-routero.md) (20 prompts, P1–P20 en el orden del archivo). Son ideas, no tareas:
el triaje de abajo decide qué entra.

Última actualización: 20 dic 2026, prueba de `.claude/settings.json` y sesión S1b (acceso de desarrollador, plan).

## Qué sigue (en este orden)

| #   | Sesión                                  | Prompts             | Por qué en este lugar                                                                                                    | Esfuerzo |
| --- | --------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------ | -------- |
| S1  | Configuración y reglas duras            | P2, P4, P5, P6      | Sostiene todo lo demás y abarata cada sesión siguiente. Permisos: primero plan, Matías aprueba (ver abajo)               | 1 corta  |
| S2  | Romper Routero (dinero, datos, cuentas) | P11 + resto de P9   | Lo que puede costar plata o datos va antes que lo cosmético. Incluye retirar "Borrar todo" y los 2 recorridos inestables | 2        |
| S3  | Lanzamiento: lo aburrido que falta      | P12 (+ base de P19) | La web ya tiene 404, sitemap, robots, tarjeta social y 9 páginas de preguntas; faltan correos, medición y Search Console | 1        |
| S4  | Pulido de interfaz                      | P13 (+ revisar P14) | Cosmético: después de S2. Teclado, teléfono de 360 px y movimiento reducido en todo lo que toque                         | 1        |

Detalle de cada sesión:

- **S1b hecha (plan).** Queda esperando que Matías apruebe y aplique los cambios de acceso ("Esperando a Matías", punto 0).
  Mientras Luis y Leo sigan como Admin, S2 puede empezar igual: no depende de esto.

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
| P10 | Acceso de desarrollador   | Hecho (plan)   | S1b, 20 dic: Luis y Leo ya tienen acceso. Plan privado; los cambios los aprueba y hace Matías              | —        |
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

| Fecha      | Sesión | Qué                                                                                                                                                                                                                          | Evidencia                                                                                                                                                                                   |
| ---------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-20 | S0     | Retrato (`RETRATO.md`), triaje y este archivo; `prompts-routero.md` al repo                                                                                                                                                  | este commit                                                                                                                                                                                 |
| 2026-12-20 | S0     | Regla dura de secretos en CI: `app/herramientas/verificar-sin-secretos.js` + `app/pruebas/prueba_sin_secretos.js` (6 pruebas). Rechaza archivos de credenciales y valores con forma de secreto en todo lo que está en git    | Probada con un `.env.local` y una clave falsa de Stripe agregados a git a propósito: 2 hallazgos, salida 1, sin mostrar valores; después limpio                                             |
| 2026-12-20 | S1     | `AGENTS.md` más corto sin perder reglas (8,9 → 8,5 KB): el detalle de la regla 9 vive en `verificar-sin-html.js` y la lista de scripts en `herramientas/LEEME.md`                                                            | `node herramientas/verificar.js`                                                                                                                                                            |
| 2026-12-20 | S1     | Inventario de lo que carga cada sesión (abajo, "Configuración de Claude")                                                                                                                                                    | —                                                                                                                                                                                           |
| 2026-12-20 | —      | Prueba de las reglas `deny` de `.claude/settings.json`: no se cargan en sesiones de la nube (arrancan fuera del repo). Sin cambio de patrón                                                                                  | 4 intentos seguros, los 4 pasaron; `.env` falso borrado                                                                                                                                     |
| 2026-12-20 | S1b    | Acceso de desarrollador (P10): tabla de acceso mínimo, desarrollo sin datos reales, secretos por nombre, protecciones que faltan, registros, salida en 10 min y chequeo de 15 min. Solo lectura: no se cambió ningún permiso | Archivo privado `acceso-desarrolladores/plan-acceso-luis-leo-2026-12-20.md` en los archivos del proyecto (no en el repo, que es público). API: `prod` sin protección, 0 rulesets, 0 equipos |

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
verdad es la de GitHub (punto 2 de "Esperando a Matías"). **Probado el 20 dic (sesión nueva): no bloquea nada en
las sesiones de la nube.** Con un `.env` falso, Read y `cat .env` lo leyeron, y `git push --dry-run origin test:prod` y
`git push --dry-run -f origin test` corrieron (dry-run: no cambian nada). La causa no es el patrón: esas sesiones arrancan en
`/home/user` y clonan el repo después, así que el `.claude/settings.json` del repo nunca se carga. Sirve para quien abra `claude`
en la raíz de su clon (Luis, Leo, Matías en el PC); ahí falta probarlo una vez. Por eso la barrera real de `prod` es el ruleset de
GitHub. Revertir: borrar `.claude/settings.json` y hacer commit.

Regla para lo que entre después: una skill, plugin o conector se queda solo si sirve a Routero al menos una vez por semana, viene
de una fuente oficial revisada (hooks y scripts leídos) y su costo de contexto está anotado en esta tabla. Repetir esta revisión
una vez al mes o cuando se instale algo.

## Esperando a Matías

0. **Acceso de Luis y Leo (S1b)**, plan aprobado el 20 dic: repo público por ahora; todos a `test`; a `prod` solo Matías, o
   Claude con su autorización; nunca ramas nuevas (regla 3 de `AGENTS.md`). Pasos en el plan privado, sección "Decisiones":
   - 2FA obligatoria en la organización `Routero-App`: la hace Matías.
   - Luis **Write**, Leo **Triage** y los 3 rulesets (`prod`: solo admin actualiza, sin borrar ni forzar; `test`: sin borrar ni
     forzar; todas las ramas: no se crean ramas nuevas, solo admin): Matías dijo "ponlos". La API del proxy rechaza esas
     escrituras (403), así que se hacen en el navegador con su sesión de GitHub. Estado al cerrar: ver "Hecho".
   - **Mañana (21 dic):** Supabase: organización aparte para `routero-pruebas` y después invitar a Luis y Leo como Developer
     (hoy pruebas comparte organización Free con producción y el rol abarca las dos).
   - **Después:** Cloudflare, rol **Workers Platform (Read-only)**.
1. ~~Escaneo de secretos y protección al hacer push~~: Matías los activó el 20 dic; verificado por API (`enabled` los dos).
2. **Regla de `prod`** (sigue sin protección, verificado hoy): Settings → Rules → Rulesets → New branch ruleset → nombre `prod` →
   Enforcement: Active → Target: Include by pattern `prod` → marcar "Restrict updates", "Restrict deletions" y "Block force pushes" → Bypass list: solo Matías → Create.
   Otro igual para `test` sin "Restrict updates". Con Luis y Leo como Admin, un ruleset no los frena: va después del punto 0.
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
