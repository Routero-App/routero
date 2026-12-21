# Prompt adaptado a Routero

Construye sobre la web existente de Routero, un SaaS de ventas, órdenes, clientes y reparto para múltiples distribuidoras de Estados Unidos. La Popular es un piloto, no la identidad pública del producto.

Diseña mobile-first para alguien que visita por primera vez. Acción principal: Prueba gratis. Mantén el acceso a la app separado del sitio comercial. Usa azul intenso, turquesa y lima con alto contraste; no uses degradados morados ni naranjas.

Páginas: Inicio, Producto, Cómo empezar, Soluciones, Precios, Recursos, Preguntas, Demo y Contacto, con documentos legales enlazados. Inglés por defecto y español equivalente.

En la primera pantalla muestra Routero, qué hace, para quién es, las condiciones de la prueba y el botón. Cómo empezar debe explicar dispositivos, internet inicial y trabajo sin conexión, datos de ejemplo/importación, impresión, permisos y qué sucede tras crear una cuenta.

Crea colecciones de funciones, preguntas, demostraciones, guías, soluciones y anuncios. Conserva planes/precios como catálogo estructurado generado del esquema de `supabase/migrations/`. Permite editar un registro sin editar las plantillas. Cada registro necesita slug, estado, orden, títulos/resúmenes y SEO en ambos idiomas; las imágenes necesitan alt y las guías secciones. Excluye borradores, publicaciones futuras y contenido vencido.

Incluye contacto, solicitud de demo y soporte privado. Solicita solo correo/mensaje y nombre o empresa opcional. Incluye dos casillas independientes con enlaces: términos y privacidad. Según la decisión de Matías, prepara borradores para routero.support@gmail.com que el visitante revisa y envía desde su aplicación de correo. Explica esa dependencia y ofrece el correo como alternativa. Nunca simules envío, guardes solicitudes en el sitio ni publiques solicitudes privadas.

No cobres tarjetas en la web. Mantén el cobro apagado hasta que se configure el proveedor alojado y se cumplan las condiciones existentes del proyecto. No cambies los precios, documentos legales de borrador ni acceso a Supabase como parte de este trabajo.

Usa tipografía legible, foco visible, labels, controles táctiles, textos alternativos y captions. Cualquier video futuro debe tener subtítulos o transcripción.

Documenta navegación, colecciones/campos, roles editoriales reales, integraciones, SEO, pruebas móviles y fases. Explica claramente que la edición actual usa registros JSON/GitHub, no un CMS con permisos propios; los roles de la app son independientes.

Verifica la separación entre contenido público y datos privados, las solicitudes privadas, el pago alojado y la reutilización de registros antes de publicar.

Matías ha autorizado adaptar este ejemplo y construirlo: no se requiere una aprobación adicional del plan. Lee README.md y docs/CONTRIBUTING.md, trabaja directo en la rama `test` (sin ramas ni PR), valida el build, las pruebas y la vista previa en navegador externo, y deja el resultado listo en el dominio existente.
