#!/bin/sh
# DuckDNS 주소 갱신. duckdns.timer가 부팅 때와 하루 한 번 실행한다.
# /etc/duckdns.env 에 DUCKDNS_DOMAIN, DUCKDNS_TOKEN 을 둔다(권한 600).
set -eu
. /etc/duckdns.env
curl -fsS --max-time 20 "https://www.duckdns.org/update?domains=${DUCKDNS_DOMAIN}&token=${DUCKDNS_TOKEN}&ip=" >/dev/null
