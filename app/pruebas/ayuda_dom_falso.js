/* Small fake DOM for the Node tests that run js/15-login.js in a vm (no browser, no dependency).
   Elements form a real tree: createElement, append/appendChild/insertBefore/removeChild/remove, attributes, className/classList,
   textContent, isConnected, contains, closest, querySelector(All) with simple selectors (tag, #id, .class, [attr], [attr="v"],
   comma lists, no combinators). innerHTML reads back the tree as markup (tests match on it); setting it still parses tags (only the
   app's remaining HTML-string screens use that; rule 9 debt) into flat children that carry their attributes and inner text.
   Uso: var dom = require("./ayuda_dom_falso"); var body = dom.elemento("body"); ctx.document = dom.documento(body); */
"use strict";

var VACIOS = { input: 1, img: 1, br: 1, hr: 1, meta: 1, link: 1 };

function escAttr(v) {
  return String(v).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

function coincide(el, sel) {
  return sel.split(",").some(function (s) {
    s = s.trim();
    var m = /^([a-z0-9-]*)((?:[#.][\w-]+|\[[^\]]+\]|:not\(:empty\))*)$/i.exec(s);
    if (!m) throw new Error("selector no soportado por el DOM falso: " + s);
    if (m[1] && el.tagName !== m[1].toUpperCase()) return false;
    var partes = m[2].match(/[#.][\w-]+|\[[^\]]+\]/g) || [];
    return partes.every(function (p) {
      if (p[0] === "#") return el.id === p.slice(1);
      if (p[0] === ".") return el.classList.contains(p.slice(1));
      var a = /^\[([\w-]+)(?:="?([^"\]]*)"?)?\]$/.exec(p);
      if (!el.hasAttribute(a[1])) return false;
      return a[2] === undefined || el.getAttribute(a[1]) === a[2];
    });
  });
}

function texto(t) {
  return { nodeType: 3, data: String(t), parentNode: null };
}

function elemento(etiqueta) {
  var el = {
    nodeType: 1,
    tagName: String(etiqueta || "div").toUpperCase(),
    attrs: {},
    childNodes: [],
    parentNode: null,
    style: {},
    listeners: {},
    addEventListener: function (tipo, f) {
      (this.listeners[tipo] = this.listeners[tipo] || []).push(f);
    },
    removeEventListener: function (tipo, f) {
      this.listeners[tipo] = (this.listeners[tipo] || []).filter(function (x) {
        return x !== f;
      });
    },
    focus: function () {},
    setAttribute: function (k, v) {
      this.attrs[k] = String(v);
    },
    getAttribute: function (k) {
      return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
    },
    hasAttribute: function (k) {
      return Object.prototype.hasOwnProperty.call(this.attrs, k);
    },
    removeAttribute: function (k) {
      delete this.attrs[k];
    },
    get children() {
      return this.childNodes.filter(function (n) {
        return n.nodeType === 1;
      });
    },
    get firstChild() {
      return this.childNodes[0] || null;
    },
    get nextSibling() {
      if (!this.parentNode) return null;
      var h = this.parentNode.childNodes;
      return h[h.indexOf(this) + 1] || null;
    },
    get nextElementSibling() {
      if (!this.parentNode) return null;
      var h = this.parentNode.children;
      return h[h.indexOf(this) + 1] || null;
    },
    insertBefore: function (n, ref) {
      if (n.parentNode) n.parentNode.removeChild(n);
      var i = ref ? this.childNodes.indexOf(ref) : -1;
      if (i < 0) this.childNodes.push(n);
      else this.childNodes.splice(i, 0, n);
      n.parentNode = this;
      return n;
    },
    appendChild: function (n) {
      return this.insertBefore(n, null);
    },
    append: function () {
      for (var i = 0; i < arguments.length; i++) {
        var n = arguments[i];
        this.appendChild(typeof n === "object" && n !== null ? n : texto(n));
      }
    },
    replaceChildren: function () {
      this.childNodes.slice().forEach(this.removeChild, this);
      this.append.apply(this, arguments);
    },
    removeChild: function (n) {
      var i = this.childNodes.indexOf(n);
      if (i >= 0) this.childNodes.splice(i, 1);
      n.parentNode = null;
      return n;
    },
    remove: function () {
      if (this.parentNode) this.parentNode.removeChild(this);
    },
    contains: function (n) {
      for (; n; n = n.parentNode) if (n === this) return true;
      return false;
    },
    closest: function (sel) {
      for (var n = this; n && n.nodeType === 1; n = n.parentNode) if (coincide(n, sel)) return n;
      return null;
    },
    get isConnected() {
      var n = this;
      while (n.parentNode) n = n.parentNode;
      return !!n.esRaiz;
    },
    querySelectorAll: function (sel) {
      var r = [];
      (function rec(e) {
        e.children.forEach(function (h) {
          if (coincide(h, sel)) r.push(h);
          rec(h);
        });
      })(this);
      return r;
    },
    querySelector: function (sel) {
      return this.querySelectorAll(sel)[0] || null;
    },
    get textContent() {
      return this.childNodes
        .map(function (n) {
          return n.nodeType === 3 ? n.data : n.textContent;
        })
        .join("");
    },
    set textContent(t) {
      this.childNodes.slice().forEach(this.removeChild, this);
      if (t !== "" && t !== null && t !== undefined) this.appendChild(texto(t));
    },
    get innerHTML() {
      return this.childNodes
        .map(function (n) {
          if (n.nodeType === 3) return n.data.replace(/&/g, "&amp;").replace(/</g, "&lt;");
          var a = Object.keys(n.attrs)
            .map(function (k) {
              return " " + k + (n.attrs[k] === "" ? "" : '="' + escAttr(n.attrs[k]) + '"');
            })
            .join("");
          var t = n.tagName.toLowerCase();
          return "<" + t + a + ">" + (VACIOS[t] ? "" : n.innerHTML + "</" + t + ">");
        })
        .join("");
    },
    /* Legacy HTML strings: every tag becomes a flat child with its attributes and the text right after it. */
    set innerHTML(h) {
      this.childNodes.slice().forEach(this.removeChild, this);
      var re = /<([a-z0-9]+)([^>]*)>([^<]*)/gi,
        m;
      while ((m = re.exec(h))) {
        var n = elemento(m[1]),
          ra = /([\w-]+)(?:="([^"]*)")?/g,
          a;
        while ((a = ra.exec(m[2])))
          n.setAttribute(
            a[1],
            a[2] === undefined
              ? ""
              : a[2]
                  .replace(/&quot;/g, '"')
                  .replace(/&lt;/g, "<")
                  .replace(/&amp;/g, "&")
          );
        if (m[3]) n.appendChild(texto(m[3].replace(/&lt;/g, "<").replace(/&amp;/g, "&")));
        this.appendChild(n);
      }
    },
    insertAdjacentHTML: function (donde, h) {
      var tmp = elemento("div");
      tmp.innerHTML = h;
      var p = this.parentNode,
        self = this;
      tmp.childNodes.slice().forEach(function (n) {
        if (donde === "beforebegin") p.insertBefore(n, self);
        else self.appendChild(n);
      });
    },
  };
  ["id", "type", "className", "name", "placeholder", "autocomplete", "href", "role"].forEach(function (k) {
    var attr = k === "className" ? "class" : k;
    Object.defineProperty(el, k, {
      get: function () {
        return this.getAttribute(attr) || "";
      },
      set: function (v) {
        this.setAttribute(attr, v);
      },
    });
  });
  var valor = null;
  Object.defineProperty(el, "value", {
    get: function () {
      return valor !== null ? valor : this.getAttribute("value") || "";
    },
    set: function (v) {
      valor = String(v);
    },
  });
  ["disabled", "checked", "hidden"].forEach(function (k) {
    Object.defineProperty(el, k, {
      get: function () {
        return this.hasAttribute(k);
      },
      set: function (v) {
        if (v) this.setAttribute(k, "");
        else this.removeAttribute(k);
      },
    });
  });
  el.classList = {
    contains: function (c) {
      return el.className.split(/\s+/).indexOf(c) >= 0;
    },
    add: function (c) {
      if (!this.contains(c)) el.className = (el.className + " " + c).trim();
    },
    remove: function (c) {
      el.className = el.className
        .split(/\s+/)
        .filter(function (x) {
          return x && x !== c;
        })
        .join(" ");
    },
    toggle: function (c, si) {
      if (si === undefined) si = !this.contains(c);
      if (si) this.add(c);
      else this.remove(c);
      return si;
    },
  };
  return el;
}

/* document for the vm: body is the root (isConnected is true for what hangs from it). */
function documento(body) {
  body.esRaiz = true;
  return {
    body: body,
    head: elemento("head"),
    activeElement: body,
    createElement: elemento,
    createElementNS: function (ns, tag) {
      return elemento(tag);
    },
    createTextNode: texto,
    getElementById: function (id) {
      return body.querySelector("#" + id);
    },
  };
}

module.exports = { elemento: elemento, documento: documento, texto: texto };
