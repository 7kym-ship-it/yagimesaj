#!/bin/bash
# Test sunucularını aç, bütün testleri çalıştır, sunucuları kapat
cd /home/claude/yagimesaj_dev
node role.mjs 7777 >/tmp/r1.log 2>&1 & R1=$!
node role.mjs 7778 kimlik >/tmp/r2.log 2>&1 & R2=$!
(cd /home/claude/yagimesaj && exec python3 -m http.server 8080 >/tmp/http.log 2>&1) & H=$!
sleep 1.5
F='agent-proxy|accounts.google|If a host|Allowed domains|Use the Read'
for t in test_sifre test_surum test_arama test_silme test_durum test_foto test_bildirim test_uctan_uca test_kurulum test_qr_kamera test_gorsel; do
  printf '%-18s ' "$t"; node $t.mjs 2>&1 | grep -Ev "$F" | tail -1
done
node worker/test_worker.mjs | tail -1 | sed 's/^/test_worker        /'
kill $R1 $R2 $H 2>/dev/null
