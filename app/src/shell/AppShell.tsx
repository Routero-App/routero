/* Pure React/TSX shell chrome for Routero: persistent user-collapsible sidebar, header bar, main content slot, footer, and mobile bottom bar. */
export function AppShell() {
  return (
    <div id="app" className="app">
      <aside id="barra" className="barra" aria-label="Main menu" data-i18n-attr="aria-label:idx.menu">
        <div className="marca">
          <div className="marca-fila">
            <div className="marca-identidad">
              <div className="marca-nombre">ROUTERO</div>
              <div className="marca-sub"></div>
            </div>
            <button
              type="button"
              id="btn-ocultar-barra"
              className="btn-barra-toggle"
              aria-controls="barra"
              aria-expanded="true"
              aria-label="Hide menu"
              title="Hide menu"
              data-i18n-attr="aria-label:idx.ocultarBarra,title:idx.ocultarBarra"
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="3" y="4" width="18" height="16" rx="2" />
                <line x1="9" y1="4" x2="9" y2="20" />
                <polyline points="15 9 12 12 15 15" />
              </svg>
            </button>
          </div>
        </div>
        <nav id="nav-lateral" className="nav-lateral"></nav>
        <div id="barra-pie" className="barra-pie">
          <button type="button" id="vendedor-actual" className="vendedor-actual"></button>
        </div>
      </aside>
      <div id="cajon-fondo" className="cajon-fondo"></div>

      <main id="principal" className="principal">
        <header className="encabezado">
          <div className="enc-izquierda">
            <button
              type="button"
              id="btn-mostrar-barra"
              className="btn-mostrar-barra"
              aria-controls="barra"
              aria-expanded="false"
              aria-label="Show menu"
              title="Show menu"
              data-i18n-attr="aria-label:idx.mostrarBarra,title:idx.mostrarBarra"
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="3" y="4" width="18" height="16" rx="2" />
                <line x1="9" y1="4" x2="9" y2="20" />
                <polyline points="13 9 16 12 13 15" />
              </svg>
            </button>
            <div className="enc-textos">
              <div className="enc-titulo-fila">
                <h1 id="titulo">Routero</h1>
                <span id="enc-ayuda-slot" className="enc-ayuda-slot"></span>
              </div>
              <p id="subtitulo" className="sub"></p>
            </div>
          </div>
          <div className="enc-derecha">
            <div id="acciones-encabezado" className="acciones-encabezado"></div>
            <div id="chip-estado" className="chip-estado"></div>
          </div>
        </header>
        <p id="plan-aviso" className="tarjeta" role="status" hidden></p>
        <div id="contenido" className="contenido" tabIndex={-1}></div>
        <footer className="legal-footer" aria-label="Routero documents" data-i18n-attr="aria-label:idx.docs">
          <a href="legal/terminos.html" target="_blank" rel="noopener" data-legal-doc="terminos" data-i18n="idx.term">
            Terms
          </a>{" "}
          ·{" "}
          <a
            href="legal/privacidad.html"
            target="_blank"
            rel="noopener"
            data-legal-doc="privacidad"
            data-i18n="idx.priv"
          >
            Privacy
          </a>{" "}
          ·{" "}
          <a href="legal/cookies.html" target="_blank" rel="noopener" data-legal-doc="cookies" data-i18n="idx.cook">
            Cookies
          </a>{" "}
          ·{" "}
          <a
            href="legal/reembolsos.html"
            target="_blank"
            rel="noopener"
            data-legal-doc="reembolsos"
            data-i18n="idx.reem"
          >
            Refunds
          </a>
        </footer>
      </main>

      <nav
        id="barra-inferior"
        className="barra-inferior"
        aria-label="Quick menu"
        data-i18n-attr="aria-label:idx.rapido"
      ></nav>
    </div>
  );
}
