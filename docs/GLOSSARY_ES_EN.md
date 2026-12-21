# Spanish → English glossary of Routero's code

On Dec 21 2026 the code was translated from Spanish to English with **no behavior change**: identifiers in every language, file
and folder names with their imports, module API names under `LP`, comments in every language, test file names and the base
documents. User-visible text (both dictionaries in `app/public/js/i18n/`, emails, legal texts, the sales website's content) was
not touched. This page is the vocabulary to use from now on, and the list of what was kept in Spanish on purpose.

## 1. Vocabulary

Use these words for new code. The left column is how the old code (and the stored data) says it.

| Spanish       | English       |
| ------------- | ------------- |
| `abierto`     | `open`        |
| `abrir`       | `open`        |
| `acciones`    | `actions`     |
| `activo`      | `active`      |
| `actual`      | `current`     |
| `alto`        | `height`      |
| `ancho`       | `width`       |
| `aplicar`     | `apply`       |
| `archivo`     | `file`        |
| `aviso`       | `notice`      |
| `ayuda`       | `help`        |
| `ayudas`      | `hints`       |
| `bajo`        | `low`         |
| `barra`       | `bar`         |
| `bloque`      | `block`       |
| `borrador`    | `draft`       |
| `borrar`      | `remove`      |
| `boton`       | `button`      |
| `buscar`      | `search`      |
| `busqueda`    | `query`       |
| `cab`         | `header`      |
| `cabecera`    | `header`      |
| `caja`        | `box`         |
| `cajas`       | `boxes`       |
| `cajon`       | `drawer`      |
| `cambiar`     | `change`      |
| `cambios`     | `changes`     |
| `camion`      | `truck`       |
| `campo`       | `field`       |
| `campos`      | `fields`      |
| `carga`       | `load`        |
| `cargar`      | `load`        |
| `catalogo`    | `catalog`     |
| `cerrar`      | `close`       |
| `chofer`      | `driver`      |
| `clave`       | `key`         |
| `cliente`     | `customer`    |
| `clientes`    | `customers`   |
| `cobrar`      | `collect`     |
| `cobros`      | `collections` |
| `corto`       | `short`       |
| `costo`       | `cost`        |
| `crear`       | `create`      |
| `datos`       | `data`        |
| `deshacer`    | `undo`        |
| `dia`         | `day`         |
| `dias`        | `days`        |
| `editar`      | `edit`        |
| `elegir`      | `choose`      |
| `empresa`     | `company`     |
| `enlazar`     | `bind`        |
| `equipo`      | `team`        |
| `errores`     | `errors`      |
| `estado`      | `state`       |
| `existencias` | `stock`       |
| `falso`       | `fake`        |
| `favor`       | `credit`      |
| `fecha`       | `date`        |
| `fila`        | `row`         |
| `filas`       | `rows`        |
| `fin`         | `end`         |
| `final`       | `end`         |
| `firma`       | `signature`   |
| `flota`       | `fleet`       |
| `foto`        | `photo`       |
| `grupo`       | `group`       |
| `guardar`     | `save`        |
| `guia`        | `guide`       |
| `hasta`       | `until`       |
| `historial`   | `history`     |
| `icono`       | `icon`        |
| `idioma`      | `language`    |
| `inicio`      | `home`        |
| `insignia`    | `badge`       |
| `inventario`  | `inventory`   |
| `leer`        | `read`        |
| `linea`       | `line`        |
| `lineas`      | `lines`       |
| `lista`       | `list`        |
| `mapa`        | `map`         |
| `marca`       | `brand`       |
| `mes`         | `month`       |
| `modales`     | `modals`      |
| `mostrar`     | `show`        |
| `movimientos` | `movements`   |
| `nodo`        | `node`        |
| `nombre`      | `name`        |
| `normalizar`  | `normalize`   |
| `oculta`      | `hidden`      |
| `oferta`      | `offer`       |
| `pagina`      | `page`        |
| `pago`        | `payment`     |
| `pagos`       | `payments`    |
| `papel`       | `paper`       |
| `parada`      | `stop`        |
| `pedir`       | `request`     |
| `pendiente`   | `pending`     |
| `perfil`      | `profile`     |
| `pintar`      | `paint`       |
| `precio`      | `price`       |
| `producto`    | `product`     |
| `productos`   | `products`    |
| `propio`      | `own`         |
| `quitar`      | `remove`      |
| `recibo`      | `receipt`     |
| `refrescar`   | `refresh`     |
| `registrar`   | `register`    |
| `registro`    | `record`      |
| `resumen`     | `summary`     |
| `ruta`        | `route`       |
| `saldo`       | `balance`     |
| `servidor`    | `server`      |
| `sesion`      | `session`     |
| `sincronizar` | `sync`        |
| `sistema`     | `system`      |
| `subir`       | `upload`      |
| `tarjeta`     | `card`        |
| `texto`       | `text`        |
| `tiene`       | `has`         |
| `titulo`      | `title`       |
| `totales`     | `totals`      |
| `ultimo`      | `last`        |
| `usuario`     | `user`        |
| `vacio`       | `empty`       |
| `variante`    | `variant`     |
| `variantes`   | `variants`    |
| `vender`      | `sell`        |
| `venta`       | `sale`        |
| `ventas`      | `sales`       |
| `visibles`    | `visible`     |
| `vista`       | `view`        |
| `zona`        | `zone`        |

Fixed domain terms: `empresa` = company, `cliente` = customer, `venta` = sale, `abono`/`pago` = payment, `cobro` = collection,
`recibo` = receipt, `presentación`/`variante` = variant (presentation in the UI), `ruta` = route, `parada` = stop, `camión` =
truck, `chofer` = driver, `despacho` = dispatch, `vendedor` = salesperson, `dueño` = owner, `perfil` = profile, `permiso` =
permission, `alcance` = scope, `plan`/`suscripción` = plan/subscription, `prueba gratis` = free trial, `prueba` (test file) =
test, `recorrido` = walkthrough, `semilla` = seed, `marca` = brand, `personalización` = customization.

## 2. Folders

| Before                      | Now                           |
| --------------------------- | ----------------------------- |
| `app/pruebas/`              | `app/tests/`                  |
| `app/pruebas/datos-prueba/` | `app/tests/test-data/`        |
| `app/pruebas/recorrido/`    | `app/tests/walkthrough/`      |
| `venta/pruebas/`            | `venta/tests/`                |
| `supabase/pruebas/`         | `supabase/tests/`             |
| `supabase/pruebas/carga/`   | `supabase/tests/load/`        |
| `app/datos/`                | `app/data/`                   |
| `app/auditoria/`            | `app/audit/`                  |
| `app/app-nativa/`           | `app/native-app/`             |
| `app/app-nativa/capturas/`  | `app/native-app/screenshots/` |
| `venta/contenido/`          | `venta/content/`              |
| `venta/datos/`              | `venta/data/`                 |
| `venta/src/sitio/`          | `venta/src/site/`             |
| `docs/archivo/`             | `docs/archive/`               |
| `docs/imagenes/`            | `docs/images/`                |
| `docs/auditoria/`           | `docs/audit/`                 |
| `docs/modernizacion/`       | `docs/modernization/`         |

## 3. Files

Renamed with every import and reference. Paths are relative to their folder (after the folder rename above).

| Before                                      | Now                                     |
| ------------------------------------------- | --------------------------------------- |
| `00-datos-ejemplo.js`                       | `00-sample-data.js`                     |
| `00-datos-semilla.js`                       | `00-seed-data.js`                       |
| `00-plantillas-datos.js`                    | `00-template-data.js`                   |
| `01-almacen.js`                             | `01-store.js`                           |
| `02-preferencias.js`                        | `02-preferences.js`                     |
| `04-sync-entidad.js`                        | `04-entity-sync.js`                     |
| `05-marca.js`                               | `05-brand.js`                           |
| `05-personalizar.js`                        | `05-customization.js`                   |
| `05-plantillas.js`                          | `05-templates.js`                       |
| `06-permisos.js`                            | `06-permissions.js`                     |
| `07-fotos.js`                               | `07-photos.js`                          |
| `08-fotos-storage.js`                       | `08-photo-storage.js`                   |
| `09-legal-documentos.js`                    | `09-legal-documents.js`                 |
| `10-guia.js`                                | `10-guide.js`                           |
| `11-comunes.js`                             | `11-common.js`                          |
| `12-impresion-sistema.js`                   | `12-system-printing.js`                 |
| `12-impresion.js`                           | `12-printing.js`                        |
| `13-lista.js`                               | `13-list.js`                            |
| `14-asistente.js`                           | `14-wizard.js`                          |
| `15-clave.js`                               | `15-password.js`                        |
| `16-perfiles.js`                            | `16-profiles.js`                        |
| `17-borrado-local.js`                       | `17-local-wipe.js`                      |
| `17-cuenta.js`                              | `17-account.js`                         |
| `17-nativo.js`                              | `17-native.js`                          |
| `18-accesibilidad.js`                       | `18-accessibility.js`                   |
| `18-suscripciones.js`                       | `18-subscriptions.js`                   |
| `19-facturacion.js`                         | `19-billing.js`                         |
| `20-inicio.js`                              | `20-home.js`                            |
| `22-ventas.js`                              | `22-sales.js`                           |
| `23-clientes.js`                            | `23-customers.js`                       |
| `24-catalogo.js`                            | `24-catalog.js`                         |
| `25-inventario.js`                          | `25-inventory.js`                       |
| `26-entregas.js`                            | `26-deliveries.js`                      |
| `27-pagos.js`                               | `27-payments.js`                        |
| `28-campos.js`                              | `28-fields.js`                          |
| `28-personalizar.js`                        | `28-customize.js`                       |
| `29-importar.js`                            | `29-import.js`                          |
| `30-reportes.js`                            | `30-reports.js`                         |
| `99-arranque.js`                            | `99-boot.js`                            |
| `ARQUITECTURA.md`                           | `ARCHITECTURE.md`                       |
| `CARACTERISTICAS_Y_ATRIBUTOS_2026-12-03.md` | `FEATURES_AND_ATTRIBUTES_2026-12-03.md` |
| `COBROS.md`                                 | `PAYMENTS.md`                           |
| `CONTRIBUIR.md`                             | `CONTRIBUTING.md`                       |
| `DESPLIEGUE.md`                             | `DEPLOYMENT.md`                         |
| `DOMINIO.md`                                | `DOMAIN.md`                             |
| `EDITAR_CONTENIDO.md`                       | `EDITING_CONTENT.md`                    |
| `ELIMINAR_CUENTA.md`                        | `DELETE_ACCOUNT.md`                     |
| `ESTADO.md`                                 | `STATUS.md`                             |
| `FACTURACION.md`                            | `BILLING.md`                            |
| `FICHA_TIENDAS.md`                          | `STORE_LISTING.md`                      |
| `FOTOS_STORAGE.md`                          | `PHOTO_STORAGE.md`                      |
| `INFORME.md`                                | `REPORT.md`                             |
| `LANZAMIENTO_2026-12-18.md`                 | `LAUNCH_2026-12-18.md`                  |
| `LEEME.md`                                  | `README.md`                             |
| `LEGAL_PENDIENTES.md`                       | `PENDING_LEGAL.md`                      |
| `PARA_APP.md`                               | `FOR_APP.md`                            |
| `PLAN_WEB.md`                               | `WEB_PLAN.md`                           |
| `PRUEBAS.md`                                | `TESTING.md`                            |
| `REGLAS_OBSERVADAS_2026-12-03.md`           | `OBSERVED_RULES_2026-12-03.md`          |
| `RESULTADOS.md`                             | `RESULTS.md`                            |
| `RETRATO.md`                                | `OVERVIEW.md`                           |
| `REVISION.md`                               | `REVIEW.md`                             |
| `RUTA_CHOFER.md`                            | `DRIVER_ROUTE.md`                       |
| `SEGURIDAD_2026-11-23.md`                   | `SECURITY_2026-11-23.md`                |
| `SUSCRIPCIONES.md`                          | `SUBSCRIPTIONS.md`                      |
| `SYNC_CAMPOS_2026-12-03.md`                 | `SYNC_FIELDS_2026-12-03.md`             |
| `SYNC_COMPACTO.md`                          | `COMPACT_SYNC.md`                       |
| `TIENDAS.md`                                | `STORES.md`                             |
| `accesibilidad.css`                         | `accessibility.css`                     |
| `ajustes.css`                               | `settings.css`                          |
| `antes-de-publicar.js`                      | `before-publishing.js`                  |
| `armazon.tsx`                               | `frame.tsx`                             |
| `auditar-imagenes.js`                       | `audit-images.js`                       |
| `ayuda_dom_falso.js`                        | `helper_fake_dom.js`                    |
| `ayuda_i18n.js`                             | `helper_i18n.js`                        |
| `ayuda_pagina.js`                           | `helper_page.js`                        |
| `ayuda_pagina.mts`                          | `helper_page.mts`                       |
| `ayuda_servidor.mts`                        | `helper_server.mts`                     |
| `ayuda_sync_entidad.js`                     | `helper_entity_sync.js`                 |
| `cabeceras.js`                              | `headers.js`                            |
| `candidate_fix_zona_empresa.sql`            | `candidate_fix_company_zone.sql`        |
| `capturas.mts`                              | `screenshots.mts`                       |
| `capturas_tiendas.mts`                      | `store_screenshots.mts`                 |
| `carga.js`                                  | `load.js`                               |
| `colecciones.ts`                            | `collections.ts`                        |
| `config-entorno.js`                         | `env-config.js`                         |
| `contexto.tsx`                              | `context.tsx`                           |
| `correr.js`                                 | `run.js`                                |
| `cuerpo.tsx`                                | `body.tsx`                              |
| `datos.ts`                                  | `data.ts`                               |
| `delta_llaves.sql`                          | `delta_keys.sql`                        |
| `documentos.ts`                             | `documents.ts`                          |
| `e2e_accesibilidad.mts`                     | `e2e_accessibility.mts`                 |
| `e2e_avisos.mts`                            | `e2e_notices.mts`                       |
| `e2e_ayuda_catalogo.mts`                    | `e2e_catalog_help.mts`                  |
| `e2e_campos.mts`                            | `e2e_fields.mts`                        |
| `e2e_clave.mts`                             | `e2e_password.mts`                      |
| `e2e_eliminar_cuenta.mts`                   | `e2e_delete_account.mts`                |
| `e2e_empresa_vacia.mts`                     | `e2e_empty_company.mts`                 |
| `e2e_facturacion.mts`                       | `e2e_billing.mts`                       |
| `e2e_fotos.mts`                             | `e2e_photos.mts`                        |
| `e2e_fotos_storage.mts`                     | `e2e_photo_storage.mts`                 |
| `e2e_guia.mts`                              | `e2e_guide.mts`                         |
| `e2e_idioma.mts`                            | `e2e_language.mts`                      |
| `e2e_importar.mts`                          | `e2e_import.mts`                        |
| `e2e_impresion_sistema.mts`                 | `e2e_system_printing.mts`               |
| `e2e_login_crear.mts`                       | `e2e_login_create.mts`                  |
| `e2e_marca.mts`                             | `e2e_brand.mts`                         |
| `e2e_movimiento.mts`                        | `e2e_motion.mts`                        |
| `e2e_perfiles.mts`                          | `e2e_profiles.mts`                      |
| `e2e_personalizar.mts`                      | `e2e_customize.mts`                     |
| `e2e_plantillas.mts`                        | `e2e_templates.mts`                     |
| `e2e_precio_sin_lista.mts`                  | `e2e_price_without_list.mts`            |
| `e2e_reportes.mts`                          | `e2e_reports.mts`                       |
| `e2e_sitio_venta.mts`                       | `e2e_sales_site.mts`                    |
| `e2e_suscripciones.mts`                     | `e2e_subscriptions.mts`                 |
| `e2e_sync_compacto.mts`                     | `e2e_compact_sync.mts`                  |
| `e2e_vacios.mts`                            | `e2e_empty_states.mts`                  |
| `eliminarCuenta.tsx`                        | `deleteAccount.tsx`                     |
| `envoltura.ts`                              | `wrapper.ts`                            |
| `escribir-cabeceras.js`                     | `write-headers.js`                      |
| `experiencia.tsx`                           | `experience.tsx`                        |
| `facturacion.css`                           | `billing.css`                           |
| `generar-iconos.py`                         | `generate-icons.py`                     |
| `generar-legales.js`                        | `generate-legal.js`                     |
| `generar-plantillas.js`                     | `generate-templates.js`                 |
| `generar-play.js`                           | `generate-play.js`                      |
| `generar-recursos.js`                       | `generate-resources.js`                 |
| `grupos.js`                                 | `groups.js`                             |
| `html-pendiente.json`                       | `html-debt.json`                        |
| `i18n_permitidos.json`                      | `i18n_allowed.json`                     |
| `identidad.json`                            | `identity.json`                         |
| `idioma_es.mts`                             | `language_es.mts`                       |
| `imagenes.json`                             | `images.json`                           |
| `minificar.js`                              | `minify.js`                             |
| `paginas.tsx`                               | `pages.tsx`                             |
| `piezas.tsx`                                | `pieces.tsx`                            |
| `pos_ayuda.mts`                             | `pos_help.mts`                          |
| `preparar-nativo.js`                        | `prepare-native.js`                     |
| `preparar-web.js`                           | `prepare-web.js`                        |
| `prompts-routero.md`                        | `routero-prompts.md`                    |
| `prueba_accesibilidad.js`                   | `test_accessibility.js`                 |
| `prueba_avisos_servidor.js`                 | `test_server_notices.js`                |
| `prueba_barra_lateral.test.mjs`             | `test_sidebar.test.mjs`                 |
| `prueba_bases.js`                           | `test_bases.js`                         |
| `prueba_bases_pg.js`                        | `test_bases_pg.js`                      |
| `prueba_bases_sync.js`                      | `test_bases_sync.js`                    |
| `prueba_build.mts`                          | `test_build.mts`                        |
| `prueba_busqueda_campos.js`                 | `test_field_search.js`                  |
| `prueba_campos.js`                          | `test_fields.js`                        |
| `prueba_catalogo_borrar.js`                 | `test_catalog_delete.js`                |
| `prueba_config_tabs.test.mjs`               | `test_config_tabs.test.mjs`             |
| `prueba_contenido_web.js`                   | `test_web_content.js`                   |
| `prueba_csp.js`                             | `test_csp.js`                           |
| `prueba_doble_toque.js`                     | `test_double_tap.js`                    |
| `prueba_eliminar_cuenta.js`                 | `test_delete_account.js`                |
| `prueba_eliminar_cuenta_stripe.js`          | `test_delete_account_stripe.js`         |
| `prueba_empresa_vacia.js`                   | `test_empty_company.js`                 |
| `prueba_facturacion.js`                     | `test_billing.js`                       |
| `prueba_fotos.js`                           | `test_photos.js`                        |
| `prueba_fotos_storage.js`                   | `test_photo_storage.js`                 |
| `prueba_genericos.js`                       | `test_generic_code.js`                  |
| `prueba_grupos.js`                          | `test_groups.js`                        |
| `prueba_guia.js`                            | `test_guide.js`                         |
| `prueba_i18n.js`                            | `test_i18n.js`                          |
| `prueba_importar.js`                        | `test_import.js`                        |
| `prueba_impresion_sistema.js`               | `test_system_printing.js`               |
| `prueba_inicio_dashboard.test.mjs`          | `test_home_dashboard.test.mjs`          |
| `prueba_legal.js`                           | `test_legal.js`                         |
| `prueba_legal_paginas.js`                   | `test_legal_pages.js`                   |
| `prueba_logica.js`                          | `test_logic.js`                         |
| `prueba_login_reenviar.js`                  | `test_login_resend.js`                  |
| `prueba_login_regresiones.js`               | `test_login_regressions.js`             |
| `prueba_logo.js`                            | `test_logo.js`                          |
| `prueba_marca.js`                           | `test_brand.js`                         |
| `prueba_medianoche.js`                      | `test_midnight.js`                      |
| `prueba_nativo.js`                          | `test_native.js`                        |
| `prueba_perfiles.js`                        | `test_profiles.js`                      |
| `prueba_permisos.js`                        | `test_permissions.js`                   |
| `prueba_personalizar.js`                    | `test_customize.js`                     |
| `prueba_plantillas.js`                      | `test_templates.js`                     |
| `prueba_plantillas_sql.js`                  | `test_templates_sql.js`                 |
| `prueba_precio_especial.js`                 | `test_special_price.js`                 |
| `prueba_preferencias_claves.js`             | `test_preference_keys.js`               |
| `prueba_recibo.js`                          | `test_receipt.js`                       |
| `prueba_reintentos.js`                      | `test_retries.js`                       |
| `prueba_reportes.js`                        | `test_reports.js`                       |
| `prueba_resumen_pruebas_pg.js`              | `test_trial_summary_pg.js`              |
| `prueba_ruta_chofer.js`                     | `test_driver_route.js`                  |
| `prueba_ruta_web.js`                        | `test_web_route.js`                     |
| `prueba_seguridad_adversaria.js`            | `test_adversarial_security.js`          |
| `prueba_shell.js`                           | `test_shell.js`                         |
| `prueba_sin_html.js`                        | `test_no_html.js`                       |
| `prueba_sin_prueba.js`                      | `test_no_trial.js`                      |
| `prueba_sin_secretos.js`                    | `test_no_secrets.js`                    |
| `prueba_sitio_cache.js`                     | `test_site_cache.js`                    |
| `prueba_splash.js`                          | `test_splash.js`                        |
| `prueba_stripe.js`                          | `test_stripe.js`                        |
| `prueba_suscripciones.js`                   | `test_subscriptions.js`                 |
| `prueba_sync_compacto.js`                   | `test_compact_sync.js`                  |
| `prueba_sync_compacto_pg.js`                | `test_compact_sync_pg.js`               |
| `prueba_sync_entidad.js`                    | `test_entity_sync.js`                   |
| `prueba_sync_entidad_pg.js`                 | `test_entity_sync_pg.js`                |
| `pruebas_bases.sql`                         | `test_bases.sql`                        |
| `pruebas_borrado_evento.sql`                | `test_event_deletion.sql`               |
| `pruebas_campos.sql`                        | `test_fields.sql`                       |
| `pruebas_campos_identidad.sql`              | `test_identity_fields.sql`              |
| `pruebas_catalogo_borrar.sql`               | `test_catalog_delete.sql`               |
| `pruebas_catalogo_chofer.sql`               | `test_driver_catalog.sql`               |
| `pruebas_chatgpt.sql`                       | `test_chatgpt.sql`                      |
| `pruebas_claude.sql`                        | `test_claude.sql`                       |
| `pruebas_costos_cascade.sql`                | `test_costs_cascade.sql`                |
| `pruebas_datos_completos.sql`               | `test_complete_data.sql`                |
| `pruebas_despacho_abonos.sql`               | `test_dispatch_credits.sql`             |
| `pruebas_eliminar_cuenta.sql`               | `test_delete_account.sql`               |
| `pruebas_en_camino.sql`                     | `test_on_the_way.sql`                   |
| `pruebas_entrega_evidencia.sql`             | `test_delivery_evidence.sql`            |
| `pruebas_facturacion.sql`                   | `test_billing.sql`                      |
| `pruebas_fotos_storage.sql`                 | `test_photo_storage.sql`                |
| `pruebas_hallazgos.sql`                     | `test_findings.sql`                     |
| `pruebas_hardening_defensivo.sql`           | `test_defensive_hardening.sql`          |
| `pruebas_importar_piloto.sql`               | `test_pilot_import.sql`                 |
| `pruebas_indices.sql`                       | `test_indexes.sql`                      |
| `pruebas_invitacion_correo.sql`             | `test_email_invitation.sql`             |
| `pruebas_legal.sql`                         | `test_legal.sql`                        |
| `pruebas_llave_unica.sql`                   | `test_unique_key.sql`                   |
| `pruebas_login.sql`                         | `test_login.sql`                        |
| `pruebas_logo_storage.sql`                  | `test_logo_storage.sql`                 |
| `pruebas_panel.sql`                         | `test_panel.sql`                        |
| `pruebas_perfiles.sql`                      | `test_profiles.sql`                     |
| `pruebas_personalizacion.sql`               | `test_customization.sql`                |
| `pruebas_personalizacion_ruta.sql`          | `test_route_customization.sql`          |
| `pruebas_precio_especial.sql`               | `test_special_price.sql`                |
| `pruebas_preferencias.sql`                  | `test_preferences.sql`                  |
| `pruebas_prueba_disponible.sql`             | `test_trial_available.sql`              |
| `pruebas_prueba_unica.sql`                  | `test_single_trial.sql`                 |
| `pruebas_rls_initplan.sql`                  | `test_rls_initplan.sql`                 |
| `pruebas_seguridad.sql`                     | `test_security.sql`                     |
| `pruebas_seguridad_2.sql`                   | `test_security_2.sql`                   |
| `pruebas_seguridad_3.sql`                   | `test_security_3.sql`                   |
| `pruebas_sin_borrar_todo.sql`               | `test_no_delete_all.sql`                |
| `pruebas_sin_piloto.sql`                    | `test_no_pilot.sql`                     |
| `pruebas_sondeo.sql`                        | `test_light_poll.sql`                   |
| `pruebas_stripe.sql`                        | `test_stripe.sql`                       |
| `pruebas_suscripciones.sql`                 | `test_subscriptions.sql`                |
| `pruebas_sync_compacto.sql`                 | `test_compact_sync.sql`                 |
| `pruebas_sync_plan.sql`                     | `test_sync_plan.sql`                    |
| `pruebas_v2.sql`                            | `test_v2.sql`                           |
| `recibo.js`                                 | `receipt.js`                            |
| `recibo_visual.mts`                         | `receipt_visual.mts`                    |
| `recorrido_local.mts`                       | `walkthrough_local.mts`                 |
| `recorrido_routero.mts`                     | `walkthrough_routero.mts`               |
| `render-next.js`                            | `render-next.js`                        |
| `resumen-pruebas.js`                        | `trial-summary.js`                      |
| `resumen-pruebas.sql`                       | `trial-summary.sql`                     |
| `revision_visual.mts`                       | `visual_review.mts`                     |
| `semilla_la_popular.mts`                    | `seed_la_popular.mts`                   |
| `servidor_pages.mts`                        | `pages_server.mts`                      |
| `sql-activar-legales.js`                    | `sql-activate-legal.js`                 |
| `textos.ts`                                 | `texts.ts`                              |
| `tipos.ts`                                  | `types.ts`                              |
| `verificar-lanzamiento.js`                  | `verify-launch.js`                      |
| `verificar-sin-html.js`                     | `verify-no-html.js`                     |
| `verificar-sin-secretos.js`                 | `verify-no-secrets.js`                  |
| `verificar-sitio-publicado.js`              | `verify-published-site.js`              |
| `verificar.js`                              | `verify.js`                             |
| `verificar_esquema.sh`                      | `verify_schema.sh`                      |

## 4. Kept in Spanish on purpose

Each of these is stored data, a contract with something outside the code, or a rename that could not be proven safe in one night.
Changing one needs its own migration or Matías's OK.

| What                                                                  | Examples                                                                         | Why it stays                                                                                                                                                    |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Database: tables, columns, functions, RPCs, `jsonb` keys, enum values | `ventas`, `precio_centavos`, `routero_aplicar`, `propias_dia`, `datos.nombre`    | Stored data on two live projects; renaming means migrations on real data (needs approval, rule 6)                                                               |
| Client data keys that mirror the database                             | `LP.datos` collections, `venta.lineas`, `config.personalizacion.campos`          | Sent to and read from the server as is                                                                                                                          |
| Permission keys and profile templates                                 | `ruta:ver_propias`, `config:respaldo`, `dueno`, `despacho`                       | Stored in `perfiles.permisos` and `routero_private.permisos_catalogo`                                                                                           |
| Migrations and Edge Function names                                    | `20261205000800_routero_invitacion_por_correo.sql`, `crear-checkout`             | An applied migration is never edited; function names are deployed URLs                                                                                          |
| Business template ids and seed ids                                    | `app/data/plantillas/*.json` ids                                                 | Persisted in companies created from them                                                                                                                        |
| `sessionStorage` keys, test hooks on `window`                         | `LP_SIN_LOGIN`, `LP_IDIOMA_INICIAL`                                              | Read across reloads and set by the tests and the build                                                                                                          |
| Public URLs and published file names                                  | `iconos/`, `legal/terminos.html`, `sitio.css`, `dist/sitio/`, `?crear=1`         | Linked from emails, the sales website, the native app and search engines                                                                                        |
| CSS classes, ids and `data-*` attributes                              | `.btn-primario`, `#capa-modales`, `.pestanas`                                    | Built dynamically from strings in many places and selected by the tests; deferred as its own batch                                                              |
| Some names under `LP` (module API)                                    | `LP.ui.confirmar`, `LP.ui.avisoServidor`, `LP.util.dinero`, `LP.pantallas`       | The same spelling also appears as a string (dictionary key, data key or DOM name), so the rename could not be proven safe automatically; left for a later batch |
| CLI flags, test group names and npm script names                      | `--grupo`, `--trabajadores`, `humo`, `completo`, `typecheck:pruebas`             | Called by CI, Codemagic and people's habits; renaming them is a workflow change (needs approval)                                                                |
| CI workflow file and job names                                        | `.github/workflows/pruebas.yml`, "Recorridos en Chrome"                          | Referenced by GitHub settings and rulesets                                                                                                                      |
| Top-level folders `app/`, `venta/`, `herramientas/`                   | `venta/`, `app/herramientas/`                                                    | Cloudflare Pages build settings and scripts point at them                                                                                                       |
| The legal sources and the test company's data                         | `app/legal/*.md`, `app/tests/test-data/datos-empresas/`                          | The legal hash is what users accepted; the data folder name is part of the photo paths                                                                          |
| User-visible text                                                     | `app/public/js/i18n/es.js`, the sales website's Spanish pages                    | Spanish is a full product language                                                                                                                              |
| Historic documents                                                    | `docs/archive/`, `docs/audit/`, `docs/routero-prompts.md`, `docs/modernization/` | Records of what happened; they are not rewritten                                                                                                                |

## 5. Exported module names (TypeScript and ES modules, 2026-12-21)

Renamed with the TypeScript language service, so every import, re-export and JSX use followed. CommonJS callers (`S.x`, `font.x`, `require()` destructuring) were updated by a second pass.

| Module                                         | Spanish                | English                |
| ---------------------------------------------- | ---------------------- | ---------------------- |
| `app/native-app/scripts/store_screenshots.mts` | `armarNeutro`          | `buildNeutral`         |
| `app/src/legal/deleteAccount.tsx`              | `paginaEliminarCuenta` | `deleteAccountPage`    |
| `app/src/legal/documents.ts`                   | `TIPOS`                | `TYPES`                |
| `app/src/legal/documents.ts`                   | `TipoLegal`            | `LegalType`            |
| `app/src/legal/documents.ts`                   | `NOMBRES`              | `NAMES`                |
| `app/src/legal/documents.ts`                   | `ConfigLegal`          | `LegalConfig`          |
| `app/src/legal/documents.ts`                   | `DocumentoLegal`       | `LegalDocument`        |
| `app/src/legal/documents.ts`                   | `Segmento`             | `Segment`              |
| `app/src/legal/documents.ts`                   | `Linea`                | `Line`                 |
| `app/src/legal/documents.ts`                   | `Bloque`               | `Block`                |
| `app/src/legal/documents.ts`                   | `DocumentosLegales`    | `LegalDocuments`       |
| `app/src/legal/documents.ts`                   | `DatosLegales`         | `LegalData`            |
| `app/src/legal/documents.ts`                   | `segmentos`            | `segments`             |
| `app/src/legal/documents.ts`                   | `bloques`              | `blocks`               |
| `app/src/legal/documents.ts`                   | `leerConfig`           | `readConfig`           |
| `app/src/legal/documents.ts`                   | `leerDocumento`        | `readDocument`         |
| `app/src/legal/documents.ts`                   | `leerDocumentos`       | `readDocuments`        |
| `app/src/legal/documents.ts`                   | `EntradaManifiesto`    | `ManifestEntry`        |
| `app/src/legal/documents.ts`                   | `manifiesto`           | `manifest`             |
| `app/src/legal/documents.ts`                   | `scriptLegales`        | `legalScript`          |
| `app/src/legal/render.tsx`                     | `PaginaLegal`          | `LegalPage`            |
| `app/src/legal/render.tsx`                     | `paginaLegal`          | `legalPage`            |
| `app/src/pages/404.tsx`                        | `RutaDesconocida`      | `UnknownRoute`         |
| `app/src/pages/_document.tsx`                  | `Documento`            | `AppDocument`          |
| `app/src/pages/index.tsx`                      | `Inicio`               | `Index`                |
| `app/src/shell/Splash.tsx`                     | `ESTILO_SPLASH`        | `SPLASH_STYLE`         |
| `app/src/shell/scripts.ts`                     | `SCRIPT_PREFERENCIAS`  | `PREFERENCES_SCRIPT`   |
| `app/src/shell/scripts.ts`                     | `SCRIPT_ACCESIBILIDAD` | `ACCESSIBILITY_SCRIPT` |
| `app/src/shell/scripts.ts`                     | `SCRIPT_SPLASH`        | `SPLASH_SCRIPT`        |
| `app/tests/e2e_csp.mts`                        | `SITIO`                | `SITE`                 |
| `app/tests/e2e_csp.mts`                        | `EMPRESA`              | `COMPANY`              |
| `app/tests/e2e_csp.mts`                        | `ESCUCHA`              | `LISTEN`               |
| `app/tests/e2e_csp.mts`                        | `reconstruirLocal`     | `rebuildLocal`         |
| `app/tests/e2e_csp.mts`                        | `asegurarSitio`        | `ensureSite`           |
| `app/tests/e2e_delete_account.mts`             | `Falso`                | `Fake`                 |
| `app/tests/e2e_delete_account.mts`             | `correr`               | `run`                  |
| `app/tests/e2e_delete_account.mts`             | `publica`              | `isPublic`             |
| `app/tests/e2e_login.mts`                      | `RAIZ`                 | `ROOT`                 |
| `app/tests/e2e_login.mts`                      | `escapar`              | `escapeText`           |
| `app/tests/e2e_login.mts`                      | `Usuario`              | `User`                 |
| `app/tests/e2e_login.mts`                      | `Membresia`            | `Membership`           |
| `app/tests/e2e_login.mts`                      | `Llamada`              | `Call`                 |
| `app/tests/e2e_login.mts`                      | `Falso`                | `Fake`                 |
| `app/tests/e2e_login.mts`                      | `Nuevo`                | `NewContext`           |
| `app/tests/e2e_login.mts`                      | `nuevo`                | `newContext`           |
| `app/tests/e2e_login.mts`                      | `entrar`               | `signIn`               |
| `app/tests/e2e_login.mts`                      | `productoReal`         | `realProduct`          |
| `app/tests/e2e_login.mts`                      | `TEXTOS_REENVIO`       | `RESEND_TEXTS`         |
| `app/tests/e2e_login.mts`                      | `redirectDe`           | `redirectOf`           |
| `app/tests/e2e_login.mts`                      | `reenviarCorreo`       | `resendEmail`          |
| `app/tests/e2e_login.mts`                      | `correr`               | `run`                  |
| `app/tests/e2e_subscriptions.mts`              | `Suscripciones`        | `Subscriptions`        |
| `app/tests/e2e_subscriptions.mts`              | `correr`               | `run`                  |
| `app/tests/helper_page.mts`                    | `RAIZ_INDEX`           | `INDEX_ROOT`           |
| `app/tests/helper_page.mts`                    | `rutaIndex`            | `indexPath`            |
| `app/tests/helper_server.mts`                  | `tipoDe`               | `typeOf`               |
| `app/tests/helper_server.mts`                  | `Servidor`             | `Server`               |
| `app/tests/helper_server.mts`                  | `archivoDe`            | `fileOf`               |
| `app/tests/helper_server.mts`                  | `escuchar`             | `listen`               |
| `app/tests/helper_server.mts`                  | `servirArchivo`        | `serveFile`            |
| `app/tests/helper_server.mts`                  | `servidorEstatico`     | `staticServer`         |
| `app/tests/language_es.mts`                    | `IDIOMA_ES`            | `LANGUAGE_ES`          |
| `app/tests/pages_server.mts`                   | `RAIZ`                 | `ROOT`                 |
| `app/tests/pages_server.mts`                   | `SITIO`                | `SITE`                 |
| `app/tests/pages_server.mts`                   | `Reglas`               | `Rules`                |
| `app/tests/pages_server.mts`                   | `leerHeaders`          | `readHeaders`          |
| `app/tests/pages_server.mts`                   | `cabecerasPublicadas`  | `publishedHeaders`     |
| `app/tests/pages_server.mts`                   | `cabecerasFuente`      | `sourceHeaders`        |
| `app/tests/pages_server.mts`                   | `coincide`             | `matches`              |
| `app/tests/pages_server.mts`                   | `servidor`             | `server`               |
| `app/tests/pos_help.mts`                       | `abrirPago`            | `openPayment`          |
| `app/tests/pos_help.mts`                       | `elegirMetodo`         | `chooseMethod`         |
| `app/tests/pos_help.mts`                       | `editarLinea`          | `editLine`             |
| `app/tests/seed_la_popular.mts`                | `SEMILLA`              | `SEED`                 |
| `app/tests/seed_la_popular.mts`                | `FOTOS`                | `PHOTOS`               |
| `app/tests/seed_la_popular.mts`                | `fotoPrivada`          | `privatePhoto`         |
| `app/tests/seed_la_popular.mts`                | `rutasFotos`           | `photoPaths`           |
| `app/tests/walkthrough/_base.mts`              | `SALIDA`               | `OUTPUT`               |
| `app/tests/walkthrough/_base.mts`              | `Evento`               | `WalkthroughEvent`     |
| `app/tests/walkthrough/_base.mts`              | `Paso`                 | `Step`                 |
| `app/tests/walkthrough/_base.mts`              | `Recorrido`            | `Walkthrough`          |
| `app/tests/walkthrough/_base.mts`              | `abrirLocal`           | `openLocal`            |
| `app/tests/walkthrough/_base.mts`              | `controles`            | `controls`             |
| `supabase/functions/_shared/borrado.mjs`       | `procesar`             | `processDeletion`      |
| `supabase/functions/_shared/borrado.mjs`       | `crearHandler`         | `createHandler`        |
| `supabase/functions/_shared/stripe.mjs`        | `leerCuerpoAcotado`    | `readBoundedBody`      |
| `supabase/functions/_shared/stripe.mjs`        | `formulario`           | `formEncode`           |
| `supabase/functions/_shared/stripe.mjs`        | `verificarFirma`       | `verifySignature`      |
| `supabase/functions/_shared/stripe.mjs`        | `firmar`               | `sign`                 |
| `supabase/functions/_shared/stripe.mjs`        | `resumirEvento`        | `summarizeEvent`       |
| `supabase/functions/_shared/stripe.mjs`        | `sesionCheckout`       | `checkoutSession`      |
| `supabase/functions/_shared/stripe.mjs`        | `llamarStripe`         | `callStripe`           |
| `supabase/functions/_shared/stripe.mjs`        | `consultarStripe`      | `queryStripe`          |
| `supabase/functions/_shared/stripe.mjs`        | `completarResumen`     | `completeSummary`      |
| `supabase/functions/_shared/stripe.mjs`        | `borrarEnStripe`       | `deleteInStripe`       |
| `supabase/functions/_shared/stripe.mjs`        | `crearHandlerPersona`  | `createPersonHandler`  |
| `supabase/functions/_shared/stripe.mjs`        | `crearHandlerWebhook`  | `createWebhookHandler` |
| `venta/src/pages/404.tsx`                      | `NoEncontrada`         | `NotFound`             |
| `venta/src/pages/[[...ruta]].tsx`              | `Pagina`               | `SitePage`             |
| `venta/src/site/body.tsx`                      | `Cuerpo`               | `PageBody`             |
| `venta/src/site/collections.ts`                | `TIPOS`                | `TYPES`                |
| `venta/src/site/collections.ts`                | `validar`              | `validate`             |
| `venta/src/site/collections.ts`                | `leerColecciones`      | `readCollections`      |
| `venta/src/site/context.tsx`                   | `EstadoPagina`         | `PageState`            |
| `venta/src/site/context.tsx`                   | `ProveedorPagina`      | `PageProvider`         |
| `venta/src/site/context.tsx`                   | `usarPagina`           | `usePage`              |
| `venta/src/site/context.tsx`                   | `usarAyudas`           | `useHelpers`           |
| `venta/src/site/data.ts`                       | `cargar`               | `load`                 |
| `venta/src/site/experience.tsx`                | `Producto`             | `Product`              |
| `venta/src/site/experience.tsx`                | `InicioRapido`         | `QuickStart`           |
| `venta/src/site/experience.tsx`                | `Soluciones`           | `Solutions`            |
| `venta/src/site/experience.tsx`                | `Recursos`             | `Resources`            |
| `venta/src/site/experience.tsx`                | `Demostracion`         | `DemoPage`             |
| `venta/src/site/experience.tsx`                | `Detalle`              | `Detail`               |
| `venta/src/site/experience.tsx`                | `Contacto`             | `Contact`              |
| `venta/src/site/frame.tsx`                     | `Documento`            | `SiteFrame`            |
| `venta/src/site/legal.ts`                      | `leerDocumento`        | `readDocument`         |
| `venta/src/site/pages.tsx`                     | `Precios`              | `Pricing`              |
| `venta/src/site/pages.tsx`                     | `NoEncontrada`         | `NotFound`             |
| `venta/src/site/pieces.tsx`                    | `Correo`               | `Email`                |
| `venta/src/site/pieces.tsx`                    | `Telefono`             | `Phone`                |
| `venta/src/site/pieces.tsx`                    | `BandaCTA`             | `CtaBand`              |
| `venta/src/site/pieces.tsx`                    | `Oferta`               | `Offer`                |
| `venta/src/site/pieces.tsx`                    | `Recibo`               | `Receipt`              |
| `venta/src/site/pieces.tsx`                    | `Captura`              | `Screenshot`           |
| `venta/src/site/pieces.tsx`                    | `ConNodos`             | `WithNodes`            |
| `venta/src/site/render.tsx`                    | `renderizarPagina`     | `renderPage`           |
| `venta/src/site/render.tsx`                    | `carpetaReferencia`    | `referenceFolder`      |
| `venta/src/site/render.tsx`                    | `escribirReferencia`   | `writeReference`       |
| `venta/src/site/texts.ts`                      | `IDIOMAS`              | `LANGUAGES`            |
| `venta/src/site/texts.ts`                      | `ARCHIVO_LEGAL`        | `LEGAL_FILE`           |
| `venta/src/site/texts.ts`                      | `ruta`                 | `route`                |
| `venta/src/site/texts.ts`                      | `traducir`             | `translate`            |
| `venta/src/site/texts.ts`                      | `partirEn`             | `splitAt`              |
| `venta/src/site/texts.ts`                      | `dinero`               | `money`                |
| `venta/src/site/texts.ts`                      | `Ayudas`               | `Helpers`              |
| `venta/src/site/texts.ts`                      | `crearAyudas`          | `createHelpers`        |
| `venta/src/site/texts.ts`                      | `registrarRutas`       | `registerRoutes`       |
| `venta/src/site/types.ts`                      | `Idioma`               | `Language`             |
| `venta/src/site/types.ts`                      | `Diccionario`          | `Dictionary`           |
| `venta/src/site/types.ts`                      | `Bilingue`             | `Bilingual`            |
| `venta/src/site/types.ts`                      | `ConfigVenta`          | `SalesConfig`          |
| `venta/src/site/types.ts`                      | `ConfigLegal`          | `LegalConfig`          |
| `venta/src/site/types.ts`                      | `IdPlan`               | `PlanId`               |
| `venta/src/site/types.ts`                      | `Planes`               | `Plans`                |
| `venta/src/site/types.ts`                      | `Paso`                 | `Step`                 |
| `venta/src/site/types.ts`                      | `Registro`             | `Entry`                |
| `venta/src/site/types.ts`                      | `Funcion`              | `Feature`              |
| `venta/src/site/types.ts`                      | `Guia`                 | `Guide`                |
| `venta/src/site/types.ts`                      | `TipoColeccion`        | `CollectionType`       |
| `venta/src/site/types.ts`                      | `Contenido`            | `Content`              |
| `venta/src/site/types.ts`                      | `ClaveLegal`           | `LegalKey`             |
| `venta/src/site/types.ts`                      | `Bloque`               | `Block`                |
| `venta/src/site/types.ts`                      | `DocumentoLegal`       | `LegalDocument`        |
| `venta/src/site/types.ts`                      | `Cuerpo`               | `BodyBlock`            |
| `venta/src/site/types.ts`                      | `PaginaDef`            | `PageDef`              |
| `venta/src/site/types.ts`                      | `Contexto`             | `PageContext`          |
| `venta/src/site/types.ts`                      | `Datos`                | `Data`                 |
| `venta/src/site/wrapper.ts`                    | `completar`            | `complete`             |
| `venta/src/types.ts`                           | `PropsPagina`          | `PageProps`            |
| `venta/src/types.ts`                           | `ParametrosRuta`       | `RouteParams`          |
| `app/src/legal/documents.ts`                   | `segmentos`            | `toSegments`           |
| `app/src/legal/documents.ts`                   | `bloques`              | `toBlocks`             |
| `app/src/legal/documents.ts`                   | `manifiesto`           | `buildManifest`        |
| `app/tests/e2e_login.mts`                      | `RAIZ`                 | `APP_ROOT`             |
| `app/tests/e2e_login.mts`                      | `Falso`                | `FakeServer`           |
| `app/tests/e2e_login.mts`                      | `nuevo`                | `newSession`           |
| `app/tests/helper_server.mts`                  | `Servidor`             | `ServerInfo`           |
| `app/tests/helper_server.mts`                  | `escuchar`             | `listenOn`             |
| `app/tests/pages_server.mts`                   | `servidor`             | `pagesServer`          |
| `app/tests/walkthrough/_base.mts`              | `Recorrido`            | `WalkthroughRun`       |
| `app/tests/walkthrough/_base.mts`              | `controles`            | `uiControls`           |
| `supabase/functions/_shared/stripe.mjs`        | `firmar`               | `signPayload`          |
| `venta/src/site/data.ts`                       | `cargar`               | `loadData`             |
| `venta/src/site/experience.tsx`                | `Contacto`             | `ContactPage`          |
| `venta/src/site/texts.ts`                      | `ruta`                 | `routeFor`             |
| `venta/src/site/types.ts`                      | `Idioma`               | `Lang`                 |
| `venta/src/site/wrapper.ts`                    | `completar`            | `fillWrapper`          |
