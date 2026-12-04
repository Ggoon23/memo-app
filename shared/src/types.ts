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
