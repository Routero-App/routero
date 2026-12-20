# Estilo de código de Routero

Las convenciones que el repo ya sigue. Meta: que lo nuevo parezca escrito por la misma persona. Donde el repo es inconsistente, la
elección está marcada como **(elegida)**: es la convención mayoritaria, no una regla que alguien haya escrito antes.

## 1. Formato (lo hace una herramienta, no tú)

- **Prettier 3.10** para todo el repositorio (`.prettierrc`): 2 espacios, comillas dobles, punto y coma, ancho 120, comas finales
  `es5`. `cd app && npm run format:check` corre en CI; `npm run format` reescribe. Incluye los `.md`.
- `.editorconfig`: UTF-8, LF, línea final. Los `app/legal/*.md` no se tocan ni un byte (su SHA-256 es lo que la gente acepta).
- Excluidos: `supabase/**`, `app/pruebas/datos-prueba/**`, generados y `vendor/` (`.prettierignore`).
- **No hay ESLint.** Los chequeos son TypeScript (`npm run typecheck`, `typecheck:runtime`, `typecheck:pruebas`) y los verificadores
  propios (`verificar-sin-html.js`, `prueba_i18n.js`, `prueba_shell.js`). No se agregan `eslint-disable` ni `@ts-ignore` (regla 1).

## 2. Idioma

| Qué                                         | Idioma                                                                                                                                                        |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identificadores, archivos, tablas, columnas | **Español** (`centavos`, `pantallas`, `ventas`, `21-pos.js`, `exigir_permiso`)                                                                                |
| Textos que ve la persona                    | Inglés y español, **siempre por diccionario** (`LP.t("clave")`, `app/public/js/i18n/en.js` y `es.js`). Inglés es el idioma por defecto                        |
| Comentarios                                 | Mezclados: las cabeceras viejas del runtime en español, lo escrito desde dic en inglés. **(elegida)** inglés para comentarios nuevos, sin traducir los viejos |
| Mensajes de commit                          | Inglés                                                                                                                                                        |
| Documentos en `docs/`                       | Español (salvo `USER_MANUAL.md`, `OPERATOR_MANUAL.md`, `LANZAMIENTO_*`)                                                                                       |
| Errores del servidor                        | Inglés en `raise exception`, con `errcode`; el cliente los traduce                                                                                            |

## 3. Runtime de la app (`app/public/js/`)

- **JavaScript ES2019, scripts clásicos**, no módulos ES. Un solo global `LP`. Comprobado contra ES2019 en
  `tsconfig.runtime.json`.
- **Nombre de archivo = orden de carga:** `NN-tema.js` (`01-almacen.js` … `99-arranque.js`). La lista exacta está en
  `app/src/shell/scripts.ts`; un archivo nuevo se agrega ahí y en su lugar.
- **Forma de un módulo** (casi todos los archivos):

  ```js
  /* ====== NN-tema.js — Qué hace (LP.tema)
     … contrato en pocas líneas … ====== */
  var LP = (window.LP = window.LP || {});

  LP.tema = (function () {
    "use strict";
    var U = LP.util;
    function algo() {}
    return { algo: algo };
  })();
  ```

- `var` y `function` (**(elegida)**: es lo que usa el runtime; `const/let` solo aparecen en archivos de herramientas y pruebas).
- Comentario `/** … */` de una línea arriba de cada función pública; `// @ts-check` + JSDoc en los módulos que ya están en
  `tsconfig.runtime.json`.
- **Dinero en centavos enteros, siempre.** Formato solo con `LP.util.dinero`.
- **UI sin HTML en texto:** DOM (`createElement`, `textContent`, `append`). Lo viejo con `innerHTML` es deuda que solo baja
  (regla 9). Texto de usuarios: `textContent`, nunca marcado.
- Diálogos y avisos: `LP.ui.modal`, `LP.ui.confirmar`, `LP.ui.toast`, `LP.ui.avisoServidor`. Nunca `alert/confirm/prompt`.
- Identificadores, clases y `data-*` del DOM son contrato: los usan las pruebas.

## 4. TypeScript (`app/src/`, `venta/src/`)

- `strict`. Componentes `.tsx` de React que **solo corren al armar** (`unstable_runtimeJS: false`); nada de React llega al navegador.
- Tipos con nombre en español (`DocumentoLegal`, `ConfigLegal`).

## 5. Manejo de errores

- **El servidor decide y avisa:** las funciones SQL validan y hacen `raise exception … using errcode = …`; el cliente muestra el
  error con `LP.ui.avisoServidor` y nunca da por hecho algo que el servidor no confirmó.
- Sin reintentos en bucle ni sondeos (regla 10). La sobrecarga (429/5xx/timeouts) usa `LP.util.crearReintentos` con espera
  creciente, y el siguiente intento lo dispara un evento.
- El botón de una acción en curso queda `aria-busy="true"` y deshabilitado (un segundo toque no guarda dos veces); un error
  no borra lo que la persona escribió y le devuelve el foco al botón. Un diálogo enfoca su `[data-autofocus]` al abrirse, nunca
  con un temporizador (un foco tardío mete lo que se está escribiendo en otro campo).
- Sin `console.log` de datos de la empresa, tokens ni contraseñas.

## 6. Base de datos (`supabase/migrations/`)

- Archivo nuevo `AAAAMMDDNNNNNN_routero_tema.sql`, con un comentario arriba que explica **por qué** y quién lo aprobó si aplica.
- `begin; … commit;`, re-ejecutable cuando se pueda (`if exists`).
- Funciones `security definer set search_path to ''`, nombres calificados (`public.`, `routero_private.`), `revoke` explícito y
  `grant` mínimo.
- Públicas: `public.routero_<verbo>`; internas: `routero_private.<nombre>`.
- Cada migración con su `supabase/pruebas/pruebas_<tema>.sql`.

## 7. Pruebas

- Node: `app/pruebas/prueba_<tema>.js` (o `.test.mjs`), programa independiente que imprime `✓`/`✗` y sale con código ≠ 0.
- Navegador: `app/pruebas/e2e_<tema>.mts` (TypeScript que Node 22 corre directo), registrado en `app/pruebas/grupos.js`.
- Esperas por estado, no por tiempo fijo (las ~260 esperas fijas viejas son deuda).

## 8. Commits

**(elegida)** Inglés, una línea que dice qué cambió para la persona: `Área: qué cambió` (por ejemplo `Account deletion: the
worker token lives only in Vault`). Conviven prefijos tipo `fix(login):`; cualquiera de las dos vale, sin mezclar en un mismo
commit. Todo va a `test`; nunca a `prod` sin Matías.
