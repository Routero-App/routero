/* Pure React/TSX splash markup & CSS and loading screen for Routero shell. */
export const SPLASH_STYLE: string = `
    #splash { position: fixed; top: 0; left: 0; width: 100%; height: 100%; z-index: 5000; overflow: hidden; box-sizing: border-box;
      background: #E3E9EF repeating-linear-gradient(to top, transparent 0, transparent 54px, #C4D4DF 54px, #C4D4DF 57px);
      border-bottom: 8px solid #12263F; color: #12263F; text-align: center; pointer-events: none;
      display: flex; flex-direction: column; align-items: center;
      justify-content: center;
      will-change: transform; transition: transform .35s cubic-bezier(.3,0,.3,1); }
    #splash.sp-fuera { transform: translateY(-100%); transition: transform .9s cubic-bezier(.5,0,.3,1); }
    .sp-placa { display: block; background: #ffffff; border-radius: 28px; padding: 20px; line-height: 0; }
    .sp-logo { width: 26vmin; height: 26vmin; min-width: 104px; min-height: 104px; max-width: 180px; max-height: 180px; }
    .sp-nombre { margin: 14px 0 0; padding: 4px 12px; background: #E3E9EF; font: 800 34px/1 "Bricolage Grotesque", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      letter-spacing: -0.04em; }
    .sp-linea { margin: 10px 0 0; min-height: 24px; padding: 0 12px; font: 500 16px/24px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
    .sp-linea:not(:empty) { background: #E3E9EF; }
    .sp-manija { position: absolute; left: 50%; bottom: 22px; bottom: calc(22px + env(safe-area-inset-bottom)); width: 72px; height: 12px; margin-left: -36px; border-radius: 6px; background: #12263F; }
    @media (prefers-reduced-motion: reduce) {
      #splash { transition: none; }
      #splash.sp-fuera { transition: none; transform: none; opacity: 0; }
    }
    html[data-a11y-movimiento] #splash { transition: none; }
    html[data-a11y-movimiento] #splash.sp-fuera { transition: none; transform: none; opacity: 0; }
  `;

export function SplashScreen() {
  return (
    <div id="splash" aria-hidden="true">
      <span className="sp-placa">
        <svg className="sp-logo" viewBox="10 0 720 720" aria-hidden="true" focusable="false">
          <g>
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
          <g>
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
          <g>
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
          <g>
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
          <g>
            <g stroke="#ffffff" strokeWidth="22" strokeLinejoin="round" fill="#ffffff">
              <path d="M462,420 C486,424 480,440 480,450 L512,450 C512,440 506,424 530,420 Z" />
              <circle cx="496" cy="476" r="34" />
            </g>
            <g fill="#F39A45">
              <path d="M462,420 C486,424 480,440 480,450 L512,450 C512,440 506,424 530,420 Z" />
              <circle cx="496" cy="476" r="34" />
            </g>
          </g>
          <g>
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
      </span>
      <p className="sp-nombre">Routero</p>
      <p className="sp-linea" />
      <span className="sp-manija" />
    </div>
  );
}

export function LoadingScreen() {
  return (
    <div id="cargando" className="cargando">
      <div className="cargando-logo">Routero</div>
      <p data-i18n="idx.carga">Loading data…</p>
    </div>
  );
}
