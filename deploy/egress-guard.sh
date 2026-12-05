#!/bin/sh
# /usr/local/sbin/egress-guard  (egress-guard.timer가 1분마다 실행)
# 이번 달 인터넷으로 나간 바이트를 더하고, 한도를 넘으면 80/443을 막는다.
# GCP 무료 등급은 월 1GB. 청구 월은 미국 태평양 시간 기준이다.
# 상태 보기: egress-guard status   이번 달 차단 풀기(직접 판단할 때만): egress-guard unblock
set -eu
LIMIT=${EGRESS_LIMIT_BYTES:-900000000}   # 900MB에서 차단
WARN=${EGRESS_WARN_BYTES:-700000000}     # 700MB에서 로그 경고
DIR=/var/lib/egress-guard
MONTH=$(TZ=America/Los_Angeles date +%Y-%m)
FILE=$DIR/$MONTH
mkdir -p "$DIR"

total() { cat "$FILE" 2>/dev/null || echo 0; }

case "${1:-tick}" in
status)
	echo "$MONTH: $(total) bytes / 한도 $LIMIT"
	nft list set inet guard blocked_ports | grep -q elements && echo "상태: 80/443 차단 중" || echo "상태: 열림"
	exit 0 ;;
unblock)
	touch "$FILE.override"
	nft flush set inet guard blocked_ports
	logger -t egress-guard "$MONTH 차단을 직접 풀었다"
	exit 0 ;;
esac

# 카운터를 읽으면서 0으로 되돌린다(재부팅하면 카운터도 0부터 다시 시작한다).
BYTES=$(nft reset counter inet guard egress | sed -n 's/.*bytes \([0-9][0-9]*\).*/\1/p' | head -n 1)
NEW=$(( $(total) + ${BYTES:-0} ))
echo "$NEW" > "$FILE.tmp" && mv "$FILE.tmp" "$FILE"

if [ "$NEW" -ge "$WARN" ] && [ ! -e "$FILE.warned" ]; then
	touch "$FILE.warned"
	logger -t egress-guard "경고: $MONTH 나간 전송량 $NEW bytes"
fi

if [ "$NEW" -ge "$LIMIT" ] && [ ! -e "$FILE.override" ]; then
	if ! nft list set inet guard blocked_ports | grep -q elements; then
		nft add element inet guard blocked_ports '{ 80, 443 }'
		logger -t egress-guard "차단: $MONTH 나간 전송량 $NEW bytes. 다음 달(태평양 시간)에 자동으로 풀린다"
	fi
elif [ "$NEW" -lt "$LIMIT" ]; then
	# 새 달이 되면 합계가 0부터 다시 시작하므로 차단을 푼다.
	nft flush set inet guard blocked_ports
fi
