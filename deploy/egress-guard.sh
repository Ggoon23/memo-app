#!/bin/sh
# /usr/local/sbin/egress-guard  (egress-guard.timer가 1분마다 실행)
# 인터넷으로 나간 바이트를 하루·월 단위로 더하고, 한도를 넘으면 80/443을 막는다.
# GCP 무료 등급은 월 1GB. 청구 월은 미국 태평양 시간 기준이다.
#  - 월 한도(850MB): 다음 달까지 막는다. SSH 새 연결도 분당 6개로 줄인다.
#  - 하루 한도(100MB): 다음 날까지 막는다. 누가 일부러 전송량을 태워도 하루치만 잃는다.
#    둘이 쓰는 평소 사용량은 하루 몇 MB다.
# 상태 보기: egress-guard status   차단 풀기(직접 판단할 때만): egress-guard unblock
set -eu
LIMIT=${EGRESS_LIMIT_BYTES:-850000000}
WARN=${EGRESS_WARN_BYTES:-600000000}
DAY_LIMIT=${EGRESS_DAY_LIMIT_BYTES:-100000000}
DIR=/var/lib/egress-guard
MONTH=$(TZ=America/Los_Angeles date +%Y-%m)
DAY=$(TZ=America/Los_Angeles date +%Y-%m-%d)
FILE=$DIR/$MONTH
DAYFILE=$DIR/day-$DAY
mkdir -p "$DIR"

total() { cat "$1" 2>/dev/null || echo 0; }
blocked() { nft list set inet guard "$1" | grep -q elements; }

case "${1:-tick}" in
status)
	echo "이번 달 $MONTH: $(total "$FILE") bytes / 한도 $LIMIT"
	echo "오늘 $DAY: $(total "$DAYFILE") bytes / 한도 $DAY_LIMIT"
	blocked blocked_ports && echo "상태: 80/443 차단 중" || echo "상태: 열림"
	exit 0 ;;
unblock)
	touch "$FILE.override" "$DAYFILE.override"
	nft flush set inet guard blocked_ports
	nft flush set inet guard ssh_tight
	logger -t egress-guard "$DAY 차단을 직접 풀었다"
	exit 0 ;;
esac

# 새 달의 첫 실행이면 두 번째 잠금(hardcap)도 0부터 다시 센다.
[ -e "$FILE" ] || nft reset quota inet guard hardcap >/dev/null 2>&1 || true

# 카운터를 읽으면서 0으로 되돌린다(재부팅하면 카운터도 0부터 다시 시작한다).
BYTES=$(nft reset counter inet guard egress | sed -n 's/.*bytes \([0-9][0-9]*\).*/\1/p' | head -n 1)
NEW=$(( $(total "$FILE") + ${BYTES:-0} ))
echo "$NEW" > "$FILE.tmp" && mv "$FILE.tmp" "$FILE"
DAYNEW=$(( $(total "$DAYFILE") + ${BYTES:-0} ))
echo "$DAYNEW" > "$DAYFILE.tmp" && mv "$DAYFILE.tmp" "$DAYFILE"
find "$DIR" -name 'day-*' -mtime +3 -delete

if [ "$NEW" -ge "$WARN" ] && [ ! -e "$FILE.warned" ]; then
	touch "$FILE.warned"
	logger -t egress-guard "경고: $MONTH 나간 전송량 $NEW bytes"
fi

MONTH_OVER=0
DAY_OVER=0
[ "$NEW" -ge "$LIMIT" ] && [ ! -e "$FILE.override" ] && MONTH_OVER=1
[ "$DAYNEW" -ge "$DAY_LIMIT" ] && [ ! -e "$DAYFILE.override" ] && DAY_OVER=1

if [ "$MONTH_OVER" = 1 ] || [ "$DAY_OVER" = 1 ]; then
	if ! blocked blocked_ports; then
		nft add element inet guard blocked_ports '{ 80, 443 }'
		logger -t egress-guard "차단: 오늘 $DAYNEW bytes, 이번 달 $NEW bytes. 한도 아래로 돌아오는 날(태평양 시간)에 자동으로 풀린다"
	fi
else
	# 새 날·새 달이 되면 합계가 0부터 다시 시작하므로 차단을 푼다.
	nft flush set inet guard blocked_ports
fi

if [ "$MONTH_OVER" = 1 ]; then
	blocked ssh_tight || nft add element inet guard ssh_tight '{ 22 }'
else
	nft flush set inet guard ssh_tight
fi
