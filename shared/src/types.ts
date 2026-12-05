// 서버와 프론트가 같이 쓰는 응답 타입. 계획서 6.2, 6.3절.

export type ItemType = 'todo' | 'shopping' | 'note';

export interface UserInfo {
  id: string;
  name: string;
  color: string;
}

export interface MeResponse {
  me: UserInfo;
  partner: UserInfo | null;
  hasUnreadActivity: boolean;
}

/** 목록용 항목. 긴 글은 싣지 않는다(계획서 5.2절 10번). */
export interface SyncItem {
  id: string;
  type: ItemType;
  listId: string | null;
  title: string;
  /** 메모만: 본문 앞 200자 */
  bodyPreview: string | null;
  /** 할 일만: 설명이 있는지 */
  hasBody: boolean;
  /** 할 일만: 후보 개수 */
  candidateCount: number;
  /** 할 일만: 확정된 후보 이름 */
  chosenLabel: string | null;
  done: boolean;
  doneAt: number | null;
  dueDate: string | null;
  quantity: number;
  pinned: boolean;
  createdBy: string;
  updatedBy: string;
  createdAt: number;
  updatedAt: number;
}

export interface SyncShoppingList {
  id: string;
  title: string;
  shopDate: string | null;
  finishedAt: number | null;
  createdBy: string;
  updatedBy: string;
  createdAt: number;
  updatedAt: number;
}

/** 기프티콘 댓글(금액권 잔액 같은 것을 적어 둔다). */
export interface GifticonComment {
  id: string;
  /** 쓴 사람 id */
  by: string;
  at: number;
  text: string;
}

export interface SyncGifticon {
  id: string;
  name: string;
  brand: string;
  thumbName: string | null;
  imageName: string | null;
  barcodeValue: string | null;
  barcodeFormat: string | null;
  expiresOn: string;
  memo: string | null;
  /** 오래된 것부터. 예전에 저장해 둔 기기 캐시에는 없을 수 있다. */
  comments?: GifticonComment[];
  usedAt: number | null;
  usedBy: string | null;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
}

export interface SyncResponse {
  /** 다음 요청에 넣을 값 */
  cursor: number;
  /** true면 전체 데이터다. 기기 캐시를 통째로 바꾼다. */
  full: boolean;
  items: SyncItem[];
  shoppingLists: SyncShoppingList[];
  gifticons: SyncGifticon[];
  /** 변경분 응답에서만: 삭제됐거나 활성 범위에서 빠진 행 */
  removed: { items: string[]; shoppingLists: string[]; gifticons: string[] };
  counts: { archivedTodos: number; usedGifticons: number };
}

/** SSE 신호 종류. 계획서 6.3절. */
export type ChangeTopic = 'items' | 'lists' | 'gifticons' | 'brands' | 'calendar' | 'activity' | `detail:${string}`;

export const NOTE_PREVIEW_LENGTH = 200;

// ── 상세와 페이지 응답(계획서 6.2절) ─────────────────────────

export type CandidateKind = 'text' | 'date';

export interface CandidateInfo {
  id: string;
  kind: CandidateKind;
  label: string;
  dateValue: string | null;
  linkUrl: string | null;
  note: string | null;
  position: number;
  createdBy: string;
  /** 체크한 사람 id */
  checkedBy: string[];
}

/** GET /api/items/:id */
export interface ItemDetail {
  item: SyncItem;
  /** 할 일의 설명, 메모의 본문 전체 */
  body: string | null;
  chosenCandidateId: string | null;
  candidates: CandidateInfo[];
}

/** 30개씩 받는 목록. nextBefore가 null이면 끝이다. */
export interface Page<T> {
  rows: T[];
  nextBefore: number | null;
}

/** GET /api/shopping-lists/past */
export interface PastListsPage extends Page<SyncShoppingList> {
  /** 이 묶음들에 든 살 것 */
  items: SyncItem[];
}

export interface ActivityRow {
  id: string;
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  parentId: string | null;
  summary: string;
  count: number;
  createdAt: number;
  updatedAt: number;
  /** 대상이 아직 남아 있는지(누르면 그 화면으로 갈 수 있는지) */
  exists: boolean;
}

export type TrashType = 'item' | 'list' | 'gifticon';

export interface TrashRow {
  type: TrashType;
  id: string;
  /** item이면 todo, shopping, note */
  itemType: ItemType | null;
  title: string;
  deletedAt: number;
  deletedBy: string;
}

export interface BrandInfo {
  id: string;
  name: string;
  isPreset: boolean;
  hidden: boolean;
  lastUsedAt: number | null;
}

export interface SettingsResponse {
  notifyActivity: boolean;
  /** 만료 며칠 전에 알릴지. 예: [7, 3, 1] */
  notifyGifticonDays: number[];
  /** 웹 푸시 구독에 쓰는 공개 키. 서버에 키가 없으면 null */
  vapidPublicKey: string | null;
}

export interface CalendarEventInfo {
  id: string;
  sourceUserId: string;
  title: string;
  startDate: string;
  startTime: string | null;
  endDate: string;
  endTime: string | null;
  allDay: boolean;
}

/** GET /api/calendar/source. 주소는 돌려주지 않는다. */
export interface CalendarSourceStatus {
  connected: boolean;
  lastSyncedAt: number | null;
  lastError: string | null;
}

/** 변경 응답(계획서 5.2절 8번) */
export interface MutationResult {
  id: string;
  updatedAt: number;
}
