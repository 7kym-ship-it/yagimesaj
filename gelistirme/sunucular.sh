#!/bin/bash
# kullanım: ./sunucular.sh <test.mjs>  → sunucuları aç, testi çalıştır, kapat
cd /home/claude/yagimesaj_dev
node role.mjs 7777 >/tmp/r1.log 2>&1 & R1=$!
node role.mjs 7778 kimlik >/tmp/r2.log 2>&1 & R2=$!
(cd /home/claude/yagimesaj && exec python3 -m http.server 8080 >/tmp/http.log 2>&1) & H=$!
sleep 1.5
node "$@" 2>&1 | grep -Ev 'agent-proxy|accounts.google|If a host|Allowed domains|Use the Read'
kill $R1 $R2 $H 2>/dev/null
