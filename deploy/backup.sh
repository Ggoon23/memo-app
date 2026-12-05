#!/bin/sh
# /usr/local/bin/memo-backup. backup.timer가 매일 한국 시간 04시에 실행한다(계획서 4.5절).
# SQLite 온라인 백업이라 앱을 멈추지 않는다. 서버에는 최근 7일분만 둔다.
# 서버 밖 사본(Cloud Storage)은 무료 조건과 전송량을 확인한 뒤 붙인다.
set -eu
DB=/srv/data/app.db
OUT=/srv/backup
STAMP=$(TZ=Asia/Seoul date +%Y%m%d)
mkdir -p "$OUT"
sqlite3 "$DB" ".backup '$OUT/app-$STAMP.db'"
gzip -f "$OUT/app-$STAMP.db"
find "$OUT" -name 'app-*.db.gz' -mtime +7 -delete
