#!/bin/sh
# Um dump por dia em /backups, guardando os 14 mais novos. Só apaga antigo depois de um dump bom.
set -eu
umask 077
. /run/unistore.env
export PGPASSWORD="$POSTGRES_PASSWORD"
until pg_isready -q -h unistore_banco -U unistore -d unistore; do sleep 3; done
while true; do
  arq="/backups/unistore-$(date +%F).dump"
  pg_dump -h unistore_banco -U unistore -d unistore -Fc -f "$arq.tmp"
  mv "$arq.tmp" "$arq"
  echo "backup ok: $arq"
  ls -1t /backups/unistore-*.dump | tail -n +15 | xargs -r rm -f
  sleep 86400
done
