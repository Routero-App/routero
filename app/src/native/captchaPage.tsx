/* The CAPTCHA page the store apps show in a frame (published as native/captcha.html). Rendered from TSX by
   herramientas/generate-legal.js; its script is public/native/captcha.js. */
import { completePage } from "../legal/deleteAccount";

const CAPTCHA_SCRIPTS = ["../js/routero-config.js", "captcha.js"];

function CaptchaPage() {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <meta name="robots" content="noindex" />
        <title>Routero</title>
        <style dangerouslySetInnerHTML={{ __html: "body{margin:0;overflow:hidden}" }} />
      </head>
      <body>
        <div id="captcha"></div>
        {CAPTCHA_SCRIPTS.map((src) => (
          <script key={src} src={src}></script>
        ))}
      </body>
    </html>
  );
}

export function captchaPage(): string {
  return completePage(<CaptchaPage />);
}
