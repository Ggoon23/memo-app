#!/bin/sh
# DuckDNS 주소 갱신. cron 예: */5 * * * *
# /etc/duckdns.env 에 DUCKDNS_DOMAIN, DUCKDNS_TOKEN 을 둔다(권한 600). 실제 서버에서 아직 돌려 보지 않았다.
set -eu
. /etc/duckdns.env
curl -fsS --max-time 20 "https://www.duckdns.org/update?domains=${DUCKDNS_DOMAIN}&token=${DUCKDNS_TOKEN}&ip=" >/dev/null
