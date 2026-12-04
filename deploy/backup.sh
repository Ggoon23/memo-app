#!/bin/sh
# 매일 새벽 SQLite 온라인 백업(계획서 4.5절). cron 예: 0 19 * * *  (UTC 19시 = 한국 04시)
# 실제 서버에서 아직 돌려 보지 않았다. 서버 밖 사본(Cloud Storage)은 무료 조건을 확인한 뒤 붙인다.
set -eu
DB=/srv/data/app.db
OUT=/srv/backup
STAMP=$(TZ=Asia/Seoul date +%Y%m%d)
mkdir -p "$OUT"
sqlite3 "$DB" ".backup '$OUT/app-$STAMP.db'"
gzip -f "$OUT/app-$STAMP.db"
# 서버에는 최근 7일분만 둔다.
find "$OUT" -name 'app-*.db.gz' -mtime +7 -delete
