# Cookies y almacenamiento / Cookies and storage

Versión: {{version}}. BORRADOR. Contacto: {{correoPrivacidad}}.

## Español

### Qué utiliza esta versión
El código de Routero revisado no instala cookies de analítica ni publicidad. Usa tecnologías equivalentes necesarias para la app: Supabase Auth conserva sesión y recuperación de acceso; localStorage conserva preferencias y datos de sesión/perfil; IndexedDB conserva datos de negocio y operaciones pendientes; el service worker conserva los archivos de la app y fotos vistas para trabajar sin conexión. Algunos nombres técnicos heredados del piloto permanecen por compatibilidad y no implican seguimiento publicitario.

### Duración y terceros
La sesión termina al cerrar sesión o al vencer/revocarse sus credenciales según la configuración de Auth. Preferencias, datos offline y cachés pueden persistir hasta que se reemplacen o borren; cerrar sesión no garantiza eliminar registros comerciales de un dispositivo compartido. No borre almacenamiento con ventas pendientes sin respaldar o sincronizar. Los proveedores de hosting y autenticación pueden aplicar medidas técnicas de seguridad; sus configuraciones deben revisarse en el entorno de producción. Una imagen externa o un servicio abierto voluntariamente puede aplicar su propia política.

### Consentimiento y control
Para el uso inicial en Estados Unidos, esta versión no activa un banner de “aceptar todo”: solo habilita almacenamiento funcional para el servicio y no incorpora seguimiento opcional. Esta es una decisión basada en las funciones revisadas, no una exención general de las leyes estatales. Leer privacidad o aceptar términos no autoriza cookies opcionales. Antes de añadir analítica, publicidad o tecnologías no esenciales se revisarán los estados y países atendidos y se implementarán opciones independientes de aceptación y rechazo, sin activación previa cuando corresponda.

Puede administrar o borrar cookies y almacenamiento en su navegador; algunas funciones, el inicio de sesión y el trabajo offline dejarán de funcionar. No hay categorías opcionales activas para aceptar ni datos vendidos por medio de ellas. Las señales de privacidad exigibles deberán respetarse si se introduce un tratamiento relevante.

## English

The reviewed Routero code does not install analytics or advertising cookies. Functional equivalents support the service: Supabase authentication/session recovery, localStorage preferences and permissions, IndexedDB business records and pending operations, and service-worker app/image caches for offline use. Legacy storage names are compatibility identifiers, not advertising tracking.

Session duration depends on logout, expiry, revocation and Auth settings. Preferences, offline data and caches may persist until replaced or removed; logout does not guarantee business records are erased from a shared device. Do not clear pending transactions without backup or synchronization. Hosting/authentication security settings require production verification. External images and voluntarily opened third-party services have their own policies.

For this initial US-only feature set, no “accept all” banner is enabled because optional tracking is not enabled. This is a feature-based assessment, not a blanket legal exemption. Terms acceptance and privacy acknowledgement never authorize optional tracking. Before adding analytics, advertising or nonessential storage, review applicable jurisdictions and provide independent choices and prior consent where required.

Browser controls can remove or block storage, affecting login and offline work. There are no active optional categories to accept. Legally required privacy signals must be honored if relevant processing is introduced. Contact: {{correoPrivacidad}}.
