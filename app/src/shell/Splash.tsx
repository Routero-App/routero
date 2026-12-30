/* Pure React/TSX splash markup & CSS and loading screen for Routero shell. */
export const SPLASH_STYLE: string = `
    #splash { position: fixed; top: 0; left: 0; width: 100%; height: 100%; z-index: 5000; background: #ffffff;
      display: -webkit-flex; display: flex; -webkit-flex-direction: column; flex-direction: column; -webkit-align-items: center; align-items: center;
      -webkit-justify-content: center; justify-content: center; pointer-events: none;
      transition: opacity .3s ease; -webkit-transition: opacity .3s ease; }
    #splash.sp-fuera { opacity: 0; }
    .sp-logo { width: 44vmin; height: 44vmin; max-width: 300px; max-height: 300px; overflow: visible;
      -webkit-animation: sp-salto 1.5s ease-out both; animation: sp-salto 1.5s ease-out both; }
    .sp-p { transform-box: fill-box; -webkit-transform-origin: 50% 50%; transform-origin: 50% 50%; }
    .sp-a { -webkit-animation: sp-a .6s cubic-bezier(.2,.9,.3,1.15) .00s both; animation: sp-a .6s cubic-bezier(.2,.9,.3,1.15) .00s both; }
    .sp-b { -webkit-animation: sp-b .6s cubic-bezier(.2,.9,.3,1.15) .07s both; animation: sp-b .6s cubic-bezier(.2,.9,.3,1.15) .07s both; }
    .sp-d { -webkit-animation: sp-d .6s cubic-bezier(.2,.9,.3,1.15) .14s both; animation: sp-d .6s cubic-bezier(.2,.9,.3,1.15) .14s both; }
    .sp-e { -webkit-animation: sp-e .6s cubic-bezier(.2,.9,.3,1.15) .21s both; animation: sp-e .6s cubic-bezier(.2,.9,.3,1.15) .21s both; }
    .sp-b2 { -webkit-animation: sp-b .6s cubic-bezier(.2,.9,.3,1.15) .07s both; animation: sp-b .6s cubic-bezier(.2,.9,.3,1.15) .07s both; }
    .sp-c { -webkit-animation: sp-c .7s ease-out .55s both; animation: sp-c .7s ease-out .55s both; }
    .sp-nombre { margin: 18px 0 0; font: 800 30px/1 "Bricolage Grotesque", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      letter-spacing: -0.04em; color: #12263F; -webkit-animation: sp-texto .5s ease-out .8s both; animation: sp-texto .5s ease-out .8s both; }
    @-webkit-keyframes sp-a { 0% { -webkit-transform: translate(-300px,-300px) rotate(-25deg); opacity: 0; } 100% { -webkit-transform: none; opacity: 1; } }
    @keyframes sp-a { 0% { transform: translate(-300px,-300px) rotate(-25deg); opacity: 0; } 100% { transform: none; opacity: 1; } }
    @-webkit-keyframes sp-b { 0% { -webkit-transform: translate(300px,-300px) rotate(25deg); opacity: 0; } 100% { -webkit-transform: none; opacity: 1; } }
    @keyframes sp-b { 0% { transform: translate(300px,-300px) rotate(25deg); opacity: 0; } 100% { transform: none; opacity: 1; } }
    @-webkit-keyframes sp-d { 0% { -webkit-transform: translate(-300px,300px) rotate(25deg); opacity: 0; } 100% { -webkit-transform: none; opacity: 1; } }
    @keyframes sp-d { 0% { transform: translate(-300px,300px) rotate(25deg); opacity: 0; } 100% { transform: none; opacity: 1; } }
    @-webkit-keyframes sp-e { 0% { -webkit-transform: translate(300px,300px) rotate(-25deg); opacity: 0; } 100% { -webkit-transform: none; opacity: 1; } }
    @keyframes sp-e { 0% { transform: translate(300px,300px) rotate(-25deg); opacity: 0; } 100% { transform: none; opacity: 1; } }
    @-webkit-keyframes sp-c { 0% { -webkit-transform: scale(0) rotate(-270deg); opacity: 0; } 55% { -webkit-transform: scale(1.25) rotate(12deg); opacity: 1; } 80% { -webkit-transform: scale(.94) rotate(-4deg); } 100% { -webkit-transform: none; opacity: 1; } }
    @keyframes sp-c { 0% { transform: scale(0) rotate(-270deg); opacity: 0; } 55% { transform: scale(1.25) rotate(12deg); opacity: 1; } 80% { transform: scale(.94) rotate(-4deg); } 100% { transform: none; opacity: 1; } }
    @-webkit-keyframes sp-salto { 0%,62% { -webkit-transform: none; } 78% { -webkit-transform: translateY(-5vmin) scale(1.06); } 92% { -webkit-transform: scale(.97,.95); } 100% { -webkit-transform: none; } }
    @keyframes sp-salto { 0%,62% { transform: none; } 78% { transform: translateY(-5vmin) scale(1.06); } 92% { transform: scale(.97,.95); } 100% { transform: none; } }
    @-webkit-keyframes sp-texto { 0% { opacity: 0; -webkit-transform: translateY(10px); } 100% { opacity: 1; -webkit-transform: none; } }
    @keyframes sp-texto { 0% { opacity: 0; transform: translateY(10px); } 100% { opacity: 1; transform: none; } }
    @media (prefers-reduced-motion: reduce) {
      .sp-logo, .sp-p { -webkit-animation: none; animation: none; }
      .sp-nombre { -webkit-animation: none; animation: none; }
      #splash { -webkit-animation: sp-aparece .2s ease-out both; animation: sp-aparece .2s ease-out both; transition-duration: .15s; }
    }
    html[data-a11y-movimiento] .sp-logo, html[data-a11y-movimiento] .sp-p { -webkit-animation: none; animation: none; }
    html[data-a11y-movimiento] .sp-nombre { -webkit-animation: none; animation: none; }
    html[data-a11y-movimiento] #splash { -webkit-animation: none; animation: none; transition-duration: .01s; }
    @-webkit-keyframes sp-aparece { from { opacity: 0; } to { opacity: 1; } }
    @keyframes sp-aparece { from { opacity: 0; } to { opacity: 1; } }
  `;

export function SplashScreen() {
  return (
    <div id="splash" role="presentation">
      <svg className="sp-logo" viewBox="10 0 720 720" aria-hidden="true" focusable="false">
        <g className="sp-p sp-b">
          <g stroke="#ffffff" strokeWidth="22" strokeLinejoin="round" fill="#ffffff">
            <path d="M372,20 L485,20 A205,205 0 0 1 485,430 L372,430 Z" />
          </g>
          <g fill="#F39A45">
            <path d="M372,20 L485,20 A205,205 0 0 1 485,430 L372,430 Z" />
          </g>
          <g stroke="#F39A45" strokeWidth="7" strokeLinejoin="round" fill="#fff">
            <path d="M488,150 L555,182 L555,258 L488,222 Z" />
            <path d="M555,182 L622,150 L622,222 L555,258 Z" />
            <path d="M488,150 L555,118 L622,150 L555,182 Z" />
          </g>
          <path d="M521,134 L588,166" stroke="#F39A45" strokeWidth="7" strokeLinecap="round" fill="none" />
        </g>
        <g className="sp-p sp-a">
          <g stroke="#ffffff" strokeWidth="22" strokeLinejoin="round" fill="#ffffff">
            <path d="M40,82 Q40,20 102,20 L350,20 L350,366 L40,366 Z" />
            <path d="M340,96 C366,100 366,112 384,112 L384,146 C366,146 366,158 340,162 Z" />
            <circle cx="408" cy="129" r="47" />
          </g>
          <g fill="#2BA5A9">
            <path d="M40,82 Q40,20 102,20 L350,20 L350,366 L40,366 Z" />
            <path d="M340,96 C366,100 366,112 384,112 L384,146 C366,146 366,158 340,162 Z" />
            <circle cx="408" cy="129" r="47" />
          </g>
          <g fill="#fff">
            <path d="M100,224 Q101,186 138,176 L170,196 L202,176 Q238,186 240,224 Z" />
            <ellipse cx="170" cy="120" rx="35" ry="42" />
          </g>
          <path
            d="M139,112 Q146,90 172,92 Q196,92 202,112"
            fill="none"
            stroke="#2BA5A9"
            strokeWidth="7"
            strokeLinecap="round"
          />
        </g>
        <g className="sp-p sp-d">
          <g stroke="#ffffff" strokeWidth="22" strokeLinejoin="round" fill="#ffffff">
            <path d="M40,366 L350,366 L350,700 L102,700 Q40,700 40,638 Z" />
            <path d="M128,380 C150,376 144,352 146,336 L174,336 C176,352 170,376 192,380 Z" />
            <circle cx="160" cy="322" r="42" />
          </g>
          <g fill="#17707B">
            <path d="M40,366 L350,366 L350,700 L102,700 Q40,700 40,638 Z" />
            <path d="M128,380 C150,376 144,352 146,336 L174,336 C176,352 170,376 192,380 Z" />
            <circle cx="160" cy="322" r="42" />
          </g>
          <g fill="none" stroke="#fff" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="160" cy="572" r="58" strokeWidth="15" />
            <path d="M102,566 Q130,556 150,566 M218,566 Q190,556 170,566" strokeWidth="16" />
            <path d="M160,576 L160,626" strokeWidth="16" />
          </g>
          <circle cx="160" cy="574" r="17" fill="#fff" />
        </g>
        <g className="sp-p sp-e">
          <g stroke="#ffffff" strokeWidth="22" strokeLinejoin="round" fill="#ffffff">
            <path d="M350,440 L566,440 L700,626 Q714,656 700,676 Q688,700 662,700 L380,700 Q350,700 350,670 Z" />
            <path d="M364,524 C346,528 350,540 332,540 L332,572 C350,572 346,584 364,588 Z" />
            <circle cx="326" cy="556" r="44" />
          </g>
          <g fill="#F0761E">
            <path d="M350,440 L566,440 L700,626 Q714,656 700,676 Q688,700 662,700 L380,700 Q350,700 350,670 Z" />
            <path d="M364,524 C346,528 350,540 332,540 L332,572 C350,572 346,584 364,588 Z" />
            <circle cx="326" cy="556" r="44" />
          </g>
          <g fill="none" stroke="#fff" strokeLinecap="round" strokeLinejoin="round">
            <path
              d="M559,566 C556,540 500,538 500,568 C500,598 560,590 560,626 C560,658 504,656 500,630"
              strokeWidth="16"
            />
            <path d="M530,536 L530,664" strokeWidth="13" />
          </g>
        </g>
        <g className="sp-p sp-b2">
          <g stroke="#ffffff" strokeWidth="22" strokeLinejoin="round" fill="#ffffff">
            <path d="M462,420 C486,424 480,440 480,450 L512,450 C512,440 506,424 530,420 Z" />
            <circle cx="496" cy="476" r="34" />
          </g>
          <g fill="#F39A45">
            <path d="M462,420 C486,424 480,440 480,450 L512,450 C512,440 506,424 530,420 Z" />
            <circle cx="496" cy="476" r="34" />
          </g>
        </g>
        <g className="sp-p sp-c">
          <g stroke="#ffffff" strokeWidth="22" strokeLinejoin="round" fill="#ffffff">
            <rect x="275" y="280" width="190" height="160" rx="38" />
          </g>
          <g fill="#ffffff">
            <rect x="275" y="280" width="190" height="160" rx="38" />
          </g>
          <path
            fill="#17707B"
            fillRule="evenodd"
            d="M331,314 H378 C402,314 417,329 417,349 C417,365 408,376 393,380 L419,406 H388 L366,383 H354 V406 H331 Z M354,334 V363 H375 C386,363 392,358 392,348.5 C392,339 386,334 375,334 Z"
          />
        </g>
      </svg>
      <p className="sp-nombre">Routero</p>
    </div>
  );
}

export function LoadingScreen() {
  return (
    <div id="cargando" className="cargando">
      <div className="cargando-logo">ROUTERO</div>
      <p data-i18n="idx.carga">Loading data…</p>
    </div>
  );
}
