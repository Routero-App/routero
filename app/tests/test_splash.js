/* tests/test_splash.js — The truck door over the start-up decides by DOM events and one deadline: no interval timer, no minimum
   wait (Node, fake DOM and clock). */
"use strict";
var fs = require("fs"),
  path = require("path"),
  vm = require("vm"),
  assert = require("assert");
var CODIGO = fs.readFileSync(path.join(__dirname, "..", "public", "js", "00-splash.js"), "utf8");

function mundo() {
  var now = 1000,
    timers = [],
    observers = [];
  var onPage = [],
    reduced = false;
  function door() {
    var line = { textContent: "" },
      classes = {};
    var d = {
      parentNode: {
        removeChild: function () {
          d.parentNode = null;
          onPage = onPage.filter(function (x) {
            return x !== d;
          });
        },
      },
      classList: {
        add: function (c) {
          classes[c] = true;
        },
        remove: function (c) {
          delete classes[c];
        },
      },
      up: function () {
        return !!classes["sp-fuera"];
      },
      line: line,
      querySelector: function () {
        return line;
      },
      cloneNode: function () {
        var other = door();
        other.parentNode = null;
        return other;
      },
    };
    return d;
  }
  var first = door();
  onPage.push(first);
  var body = {
    className: "",
    appendChild: function (d) {
      d.parentNode = {
        removeChild: function () {
          d.parentNode = null;
          onPage = onPage.filter(function (x) {
            return x !== d;
          });
        },
      };
      onPage.push(d);
    },
  };
  var login = null;
  var ctx = {
    setInterval: function () {
      throw new Error("setInterval is not allowed in the splash");
    },
    clearInterval: function () {},
    setTimeout: function (f, ms) {
      timers.push({ f: f, en: now + ms, vivo: true });
      return timers.length - 1;
    },
    clearTimeout: function (i) {
      if (timers[i]) timers[i].vivo = false;
    },
    Date: {
      now: function () {
        return now;
      },
    },
    MutationObserver: function (f) {
      var o = {
        f: f,
        activo: false,
        observe: function () {
          o.activo = true;
        },
        disconnect: function () {
          o.activo = false;
        },
      };
      observers.push(o);
      return o;
    },
    addEventListener: function () {},
    matchMedia: function () {
      return { matches: reduced };
    },
    document: {
      documentElement: {
        hasAttribute: function () {
          return false;
        },
      },
      body: body,
      getElementById: function (id) {
        return id === "splash" ? onPage[0] || null : id === "login" ? login : null;
      },
    },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(CODIGO, ctx);
  return {
    LP: ctx.LP,
    first: first,
    onPage: function () {
      return onPage;
    },
    reduce: function () {
      reduced = true;
    },
    body: body,
    observadores: observers,
    avanzar: function (ms) {
      var end = now + ms;
      for (;;) {
        var s = timers
          .filter(function (t) {
            return t.vivo && t.en <= end;
          })
          .sort(function (a, b) {
            return a.en - b.en;
          })[0];
        if (!s) break;
        s.vivo = false;
        now = Math.max(now, s.en);
        s.f();
      }
      now = end;
    },
    mutar: function () {
      observers.forEach(function (o) {
        if (o.activo) o.f();
      });
    },
    ponerLogin: function (loading) {
      login = {
        hasAttribute: function () {
          return !!loading;
        },
      };
    },
    fuera: function () {
      return first.up();
    },
  };
}

var ok = 0;
function check(n, f) {
  f();
  ok++;
  console.log("✓ " + n);
}

check("it rolls up on the very event that says the app is ready, with no minimum wait", function () {
  var m = mundo();
  assert.ok(!m.fuera(), "closed at start-up");
  m.body.className = "listo";
  m.mutar();
  assert.ok(m.fuera(), "no wait");
  assert.ok(!m.observadores[0].activo, "observer disconnected");
  m.avanzar(450);
  assert.equal(m.onPage().length, 0, "removed once it is up");
});

check(
  "a login that is only loading keeps it down; a login with something to do, or a start-up error, opens it",
  function () {
    var m = mundo();
    m.ponerLogin(true);
    m.mutar();
    m.avanzar(700);
    assert.ok(!m.fuera());
    m.ponerLogin(false);
    m.mutar();
    assert.ok(m.fuera());
    var e = mundo();
    e.body.className = "error-arranque";
    e.mutar();
    assert.ok(e.fuera());
  }
);

check(
  "with nothing drawn it leaves after 6 s; over a login that is still reading it stays until there is an answer",
  function () {
    var r = mundo();
    r.ponerLogin(true);
    r.avanzar(9000);
    assert.ok(!r.fuera());
    r.ponerLogin(false);
    r.mutar();
    assert.ok(r.fuera());
    var m = mundo();
    m.avanzar(5999);
    assert.ok(!m.fuera());
    m.avanzar(2);
    assert.ok(m.fuera());
  }
);

check("after sign-in it comes down again, says what is being read and opens", function () {
  var m = mundo();
  m.LP.door.open();
  m.LP.door.close();
  assert.equal(m.onPage().length, 1, "the one on its way up is replaced, never two");
  var second = m.onPage()[0];
  assert.ok(second !== m.first && !second.up());
  m.LP.door.close();
  assert.equal(m.onPage()[0], second, "closing a closed door does nothing");
  m.LP.door.say("400 customers");
  assert.equal(second.line.textContent, "400 customers");
  m.avanzar(460);
  assert.equal(m.onPage()[0], second, "the first one's removal does not take the second away");
  m.LP.door.open();
  assert.ok(second.up());
  m.avanzar(450);
  assert.equal(m.onPage().length, 0);
});

check("with reduced motion it does not come down again", function () {
  var m = mundo();
  m.LP.door.open();
  m.avanzar(450);
  m.reduce();
  m.LP.door.close();
  assert.equal(m.onPage().length, 0);
  m.LP.door.say("x"); // with no door there is nobody to say it to
});

console.log("\n" + ok + " ✓");
