"use strict";
/* Minification of the sales website's output without dependencies (Node built-ins only).
   Only whitespace and comments are removed: strings, url(...) and the markup structure are kept as they are.
     minCSS(css)   → comments out, whitespace collapsed, no spaces next to { } ; , > ( ) ! (and after :), no ";" before "}"
     minHTML(html) → comments out (not conditional ones nor email_off), no indentation, no blank lines; pages with <pre>/<textarea> untouched */
const NO_SPACE_AFTER = "{};,>(:",
  NO_SPACE_BEFORE = "{};,>)!";

function minCSS(css) {
  let out = "",
    i = 0,
    space = false;
  const n = css.length;
  while (i < n) {
    const c = css[i];
    if (c === "/" && css[i + 1] === "*") {
      const f = css.indexOf("*/", i + 2);
      i = f < 0 ? n : f + 2;
      space = true;
      continue;
    }
    if (/\s/.test(c)) {
      space = true;
      i++;
      continue;
    }
    if (space && out && !NO_SPACE_AFTER.includes(out[out.length - 1]) && !NO_SPACE_BEFORE.includes(c)) out += " ";
    space = false;
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && css[j] !== c) {
        if (css[j] === "\\") j++;
        j++;
      }
      out += css.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    if (c === "}" && out[out.length - 1] === ";") out = out.slice(0, -1);
    out += c;
    i++;
  }
  return out + "\n";
}

function minHTML(html) {
  if (/<(pre|textarea)\b/i.test(html)) return html;
  return html
    .replace(/<!--(?!\[if|\/?email_off-->)[\s\S]*?-->/g, "")
    .replace(/^[ \t]+/gm, "")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{2,}/g, "\n");
}

module.exports = { minCSS, minHTML };
