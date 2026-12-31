/* Small fake DOM for the Node tests that run js/15-login.js in a vm (no browser, no dependency).
   Elements form a real tree: createElement, append/appendChild/insertBefore/removeChild/remove, attributes, className/classList,
   textContent, isConnected, contains, closest, querySelector(All) with simple selectors (tag, #id, .class, [attr], [attr="v"],
   comma lists, no combinators). innerHTML only reads back the tree as markup (tests match on it): the app never writes it (rule 9).
   Uso: var dom = require("./helper_fake_dom"); var body = dom.elemento("body"); ctx.document = dom.documento(body); */
"use strict";
var fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");

var VACIOS = { input: 1, img: 1, br: 1, hr: 1, meta: 1, link: 1 };

function escAttr(v) {
  return String(v).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function matches(el, sel) {
  return sel.split(",").some(function (s) {
    s = s.trim();
    var m = /^([a-z0-9-]*)((?:[#.][\w-]+|\[[^\]]+\]|:not\(:empty\))*)$/i.exec(s);
    if (!m) throw new Error("selector not supported by the fake DOM: " + s);
    if (m[1] && el.tagName !== m[1].toUpperCase()) return false;
    var parts = m[2].match(/[#.][\w-]+|\[[^\]]+\]/g) || [];
    return parts.every(function (p) {
      if (p[0] === "#") return el.id === p.slice(1);
      if (p[0] === ".") return el.classList.contains(p.slice(1));
      var a = /^\[([\w-]+)(?:="?([^"\]]*)"?)?\]$/.exec(p);
      if (!el.hasAttribute(a[1])) return false;
      return a[2] === undefined || el.getAttribute(a[1]) === a[2];
    });
  });
}

function text(t) {
  return { nodeType: 3, data: String(t), parentNode: null };
}

function element(label) {
  var el = {
    nodeType: 1,
    tagName: String(label || "div").toUpperCase(),
    attrs: {},
    childNodes: [],
    parentNode: null,
    style: {},
    listeners: {},
    addEventListener: function (type, f) {
      (this.listeners[type] = this.listeners[type] || []).push(f);
    },
    removeEventListener: function (type, f) {
      this.listeners[type] = (this.listeners[type] || []).filter(function (x) {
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
    toggleAttribute: function (k, yes) {
      if (yes) this.attrs[k] = "";
      else delete this.attrs[k];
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
        this.appendChild(typeof n === "object" && n !== null ? n : text(n));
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
      for (var n = this; n && n.nodeType === 1; n = n.parentNode) if (matches(n, sel)) return n;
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
          if (matches(h, sel)) r.push(h);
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
      if (t !== "" && t !== null && t !== undefined) this.appendChild(text(t));
    },
    get innerHTML() {
      return this.childNodes
        .map(function (n) {
          if (n.nodeType === 3) return n.data.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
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
  var value = null;
  Object.defineProperty(el, "value", {
    get: function () {
      return value !== null ? value : this.getAttribute("value") || "";
    },
    set: function (v) {
      value = String(v);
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
    toggle: function (c, yes) {
      if (yes === undefined) yes = !this.contains(c);
      if (yes) this.add(c);
      else this.remove(c);
      return yes;
    },
  };
  return el;
}

/* document for the vm: body is the root (isConnected is true for what hangs from it). */
function doc(body) {
  body.esRaiz = true;
  return {
    body: body,
    head: element("head"),
    activeElement: body,
    createElement: element,
    createElementNS: function (ns, tag) {
      return element(tag);
    },
    createTextNode: text,
    getElementById: function (id) {
      return body.querySelector("#" + id);
    },
  };
}

/* What dom() (js/02-util.js) accepts as content, read back as markup: a node, a text or a list of them. */
function markup(content) {
  var box = element("div");
  (function add(c) {
    if (Array.isArray(c)) c.forEach(add);
    else if (c !== null && c !== undefined && c !== false) box.append(c);
  })(content);
  return box.innerHTML;
}

/* The real dom() of js/02-util.js building on the given document, for the files that find it as a page global. */
function realDom(document) {
  var ctx = { console: console, document: document, LP: {} };
  ctx.window = ctx;
  vm.createContext(ctx);
  require("./helper_i18n").preparar(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../public/js/02-util.js"), "utf8"), ctx);
  return ctx.LP.util.dom;
}

module.exports = { dom: realDom, elemento: element, documento: doc, texto: text, marcado: markup };
