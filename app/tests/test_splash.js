/* tests/test_splash.js — The truck door over the start-up decides by DOM events and one deadline: no interval timer, and
   a shut time counted from the first frame on screen (Node, fake DOM and clock). */
"use strict";
var fs = require("fs"),
  path = require("path"),
  vm = require("vm"),
  assert = require("assert");
var CODIGO = fs.readFileSync(path.join(__dirname, "..", "public", "js", "00-splash.js"), "utf8");

function mundo(startHidden) {
  var now = 1000,
    timers = [],
    observers = [];
  var onPage = [],
    reduced = false,
    hidden = !!startHidden,
    waiting = [];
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
    requestAnimationFrame: function (f) {
      if (hidden) waiting.push(f);
      else ctx.setTimeout(f, 16);
    },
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
    comeToFront: function () {
      hidden = false;
      waiting.splice(0).forEach(function (f) {
        ctx.setTimeout(f, 16);
      });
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

check("ready at once, it is still seen shut for a moment, then rolls up", function () {
  var m = mundo();
  m.body.className = "listo";
  m.mutar();
  m.avanzar(600);
  assert.ok(!m.fuera(), "counted from the first frame, not from the script");
  m.avanzar(40);
  assert.ok(m.fuera());
  assert.ok(!m.observadores[0].activo, "observer disconnected");
  m.avanzar(1000);
  assert.equal(m.onPage().length, 0, "removed once it is up");
});

check("ready later than that moment, it opens on the very event", function () {
  var m = mundo();
  m.avanzar(1500);
  m.body.className = "listo";
  m.mutar();
  m.avanzar(0);
  assert.ok(m.fuera());
});

check("in a hidden tab it waits to be seen", function () {
  var m = mundo(true);
  m.body.className = "listo";
  m.mutar();
  m.avanzar(5000);
  assert.ok(!m.fuera());
  m.comeToFront();
  m.avanzar(640);
  assert.ok(m.fuera());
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
    m.avanzar(0);
    assert.ok(m.fuera());
    var e = mundo();
    e.ponerLogin(false);
    e.mutar();
    e.body.className = "error-arranque";
    e.mutar();
    assert.equal(e.onPage().length, 0);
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
    r.avanzar(0);
    assert.ok(r.fuera());
    var m = mundo();
    m.avanzar(5999);
    assert.ok(!m.fuera());
    m.avanzar(2);
    assert.ok(m.fuera());
  }
);

check("after sign-in it comes down all the way, says what is being read and opens", function () {
  var m = mundo();
  m.avanzar(700);
  m.LP.door.open();
  m.avanzar(0);
  assert.ok(m.fuera());
  m.LP.door.close();
  assert.equal(m.onPage().length, 1, "the one on its way up is replaced, never two");
  var second = m.onPage()[0];
  assert.ok(second !== m.first && !second.up());
  m.LP.door.say("400 customers");
  assert.equal(second.line.textContent, "400 customers");
  m.LP.door.open();
  m.avanzar(400);
  assert.ok(!second.up(), "a quick answer doesn't bounce it halfway");
  m.avanzar(100);
  assert.ok(second.up());
  m.avanzar(1000);
  assert.equal(m.onPage().length, 0);
});

check("closing a door that was about to open keeps it shut", function () {
  var m = mundo();
  m.avanzar(100);
  m.LP.door.open();
  m.LP.door.close();
  m.avanzar(3000);
  assert.ok(!m.fuera());
  m.LP.door.open();
  m.avanzar(0);
  assert.ok(m.fuera());
});

check("with reduced motion it does not come down again", function () {
  var m = mundo();
  m.avanzar(700);
  m.LP.door.open();
  m.avanzar(1000);
  m.reduce();
  m.LP.door.close();
  assert.equal(m.onPage().length, 0);
  m.LP.door.say("x"); // with no door there is nobody to say it to
});

console.log("\n" + ok + " ✓");
