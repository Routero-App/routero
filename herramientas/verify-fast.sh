#!/usr/bin/env bash
# Every step of verify.js, in three lanes at once: about 80 s instead of 120 s on 4 cores. Usage: bash herramientas/verify-fast.sh
# The site tests run in a temporary copy: app/tests/test_csp.js also builds venta/ and two builds in one folder collide.
set -u; cd "$(git rev-parse --show-toplevel)" || exit 1
C=$(mktemp -d); cp -a . "$C/r" || exit 1
node herramientas/verify.js --solo node-app >"$C/1" 2>&1 & a=$!
(cd "$C/r" && node herramientas/verify.js --solo node-venta) >"$C/2" 2>&1 & b=$!
node herramientas/verify.js --solo tipos-runtime,tipos-pruebas,tipos-venta,formato,sin-html >"$C/3" 2>&1 & c=$!
s=0; wait $a || s=1; wait $b || s=1; wait $c || s=1
node herramientas/verify.js --solo build,tipos >"$C/4" 2>&1 || s=1
sed -n '/== Summary/,$p' "$C"/[1-4]; rm -rf "$C/r"
[ $s = 0 ] && echo "CHECK OK" || echo "CHECK FAILED"; exit $s
