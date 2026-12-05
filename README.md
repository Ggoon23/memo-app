# memo-app

두 사람이 같이 쓰는 메모 PWA. 무엇을 어떻게 만들지는 [계획서.md](계획서.md)에 있고, 화면 시안은 계획서 9장의 Figma 파일에 있다.
동작은 계획서가, 겉모습은 Figma가 기준이다.

## 지금 상태: 1단계(뼈대)

| 부분 | 상태 |
|---|---|
| `shared/` 날짜(한국 시간), 수량 파싱, 링크 축약, 초성 검색, 기본 브랜드 | 구현 + 테스트 |
| `server/` DB 스키마 전체와 마이그레이션, 초대코드·세션, 접근 제한 판정(`/api/auth-check`), 동기화, SSE, 항목 생성·수정·삭제, 관리 명령 | 구현 + 테스트 |
| `web/` 초대 페이지, 앱 틀(하단 탭 / 넓은 화면 왼쪽 메뉴), 기기 저장, 동기화, 실시간 신호, 서비스 워커 설정 | 구현, PC 브라우저에서 확인 |
| 메모 탭의 할 일 목록 | 동기화 확인용 최소 구현. 2단계에서 Figma대로 다시 만든다 |
| 장보기, 메모, 후보, 기프티콘, 캘린더, 활동, 알림, 휴지통 | 화면 자리만 있음(계획서 10장 2~6단계). DB 테이블은 이미 있다 |
| `deploy/`, `.github/workflows/deploy.yml` | 작성만 함. **실제 서버에서 돌려 본 적 없다** |

서비스 워커는 빌드 결과물에서만 등록된다. 개발 서버에서는 꺼져 있고, 운영 환경(HTTPS + Caddy)에서 설치와 업데이트 안내가 도는지는 아직 확인하지 못했다.

## 실행

Node 22 이상.

```sh
npm install
npm run admin -- seed "이름1" "이름2"   # 사용자 2명과 초대코드를 만든다. 코드는 이때만 보인다
npm run dev                             # http://localhost:5173
```

- 개발 DB는 `server/data/app.db`. 지우면 처음부터 다시 시작한다.
- `npm test` 테스트, `npm run typecheck` 타입 검사, `npm run build` 빌드.
- 관리 명령: `seed`, `reissue-code "이름"`, `list-sessions`, `revoke-session <id>`.
- 테이블을 바꾸면 `npm run db:generate -w server`로 마이그레이션 파일을 만들어 같이 커밋한다. 서버가 시작할 때 적용된다.

## 구조

```
shared/src   서버와 웹이 같이 쓰는 순수 함수와 타입
server/src   app.ts(라우트) auth.ts(코드·세션) sync.ts(동기화) hub.ts(SSE) db/ cli.ts
web/src      lib/(api, data, live, boot, local) components/ screens/
web/public   invite.html(React와 분리된 초대 페이지), 아이콘
deploy/      Caddyfile, systemd, 백업, DuckDNS
```

## 고칠 때 지킬 것

- 서버에서 목록을 받는 길은 `web/src/lib/data.ts`의 `syncNow` 하나뿐이다. 변경은 캐시를 먼저 고치고 응답의 `updatedAt`만 맞춘다. 다시 조회하지 않는다(계획서 5.2절).
- 화면 주소를 추가하면 `server/src/app.ts`의 `APP_ROUTES`에도 넣는다. 빠지면 세션 없는 사람이 `/invite`로 가지 않고 404를 본다.
- 삭제는 `deleted_at`과 `updated_at`을 함께 올린다. 그래야 변경분 동기화에 잡힌다.
- 색·간격·모서리는 `web/src/styles.css`의 변수만 쓴다. 값을 직접 쓰지 않는다.
- 앱 이름은 TYMO다. 바꾸려면 `web/vite.config.ts`, `web/index.html`, `web/public/invite.html`을 함께 바꾼다. 아이콘은 아직 임시라, 정해지면 `scripts/make-icons.mjs` 대신 실제 아이콘을 넣는다.
