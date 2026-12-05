#!/bin/sh
# /usr/local/sbin/geo-block-update  (geo-block.timer가 부팅 뒤와 매달 한 번 실행)
# 중국·호주 주소 목록을 받아 guard 테이블의 geo_block에 넣는다.
# GCP 무료 1GB에는 이 두 곳으로 나가는 전송량이 들어가지 않는다(1바이트부터 과금).
# 받기에 실패하거나 목록이 이상하면 기존 목록(/etc/nft-geo.nft)을 그대로 둔다.
set -eu
SRC=https://www.ipdeny.com/ipblocks/data/aggregated
OUT=/etc/nft-geo.nft
# 목록에 들어 있으면 안 되는 주소(구글 DNS, KT DNS, LG U+ DNS, GitHub). 들어 있으면 목록을 버린다.
# 인자로 주소를 더 주면 그것도 함께 확인한다(예: 지금 접속한 내 주소).
SENTINELS="8.8.8.8 168.126.63.1 164.124.101.2 140.82.112.3"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

fail() {
	logger -t geo-block "실패: $1. 기존 목록을 유지한다"
	echo "실패: $1" >&2
	exit 1
}

for cc in cn au; do
	curl -fsS --max-time 60 --max-filesize 2000000 "$SRC/$cc-aggregated.zone" -o "$TMP/$cc" || fail "$cc 목록 받기"
done
cat "$TMP/cn" "$TMP/au" > "$TMP/raw"
# 주소/길이(8~32) 형식만 받는다. 다른 줄이 하나라도 있으면 버린다.
grep -E '^[0-9]{1,3}(\.[0-9]{1,3}){3}/([89]|[12][0-9]|3[0-2])$' "$TMP/raw" | sort -u > "$TMP/all" || true
RAW=$(grep -c . "$TMP/raw" || true)
N=$(grep -c . "$TMP/all" || true)
[ "$N" -ge 1000 ] && [ "$N" -le 30000 ] || fail "목록 개수가 이상함($N)"
[ "$RAW" -eq "$N" ] || [ "$((RAW - N))" -le 5 ] || fail "형식이 다른 줄이 많음($((RAW - N)))"

{
	echo '# geo-block-update가 만든 파일. 직접 고치지 않는다.'
	echo 'flush set inet guard geo_block'
	echo 'add element inet guard geo_block {'
	sed 's/$/,/' "$TMP/all"
	echo '}'
} > "$TMP/nft"

# 이전 목록을 남겨 두고 넣어 본 뒤, 들어 있으면 안 되는 주소가 걸리면 되돌린다.
[ -e "$OUT" ] && cp "$OUT" "$TMP/prev"
nft -f "$TMP/nft" || fail "nft 적용"
for ip in $SENTINELS "$@"; do
	if nft get element inet guard geo_block "{ $ip }" >/dev/null 2>&1; then
		if [ -e "$TMP/prev" ]; then nft -f "$TMP/prev"; else nft flush set inet guard geo_block; fi
		fail "막으면 안 되는 주소($ip)가 목록에 있음"
	fi
done
install -m 644 "$TMP/nft" "$OUT"
logger -t geo-block "중국·호주 주소 $N개를 막는다"
echo "중국·호주 주소 $N개를 막는다"
