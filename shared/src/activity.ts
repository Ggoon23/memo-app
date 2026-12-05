// 계획서 8.6절: 활동 기록과 묶기.
// 같은 사람이 같은 종류의 행동을 같은 대상 묶음에 2분 안에 이어서 하면 새 행을 만들지 않고 마지막 행을 고친다.
// 같은 메모의 수정은 10분에 한 건으로 합친다.

export type ActivityAction =
  | 'create' | 'update' | 'complete' | 'uncomplete' | 'delete' | 'restore'
  | 'check' | 'use' | 'unuse' | 'finish' | 'reopen'
  | 'candidate_add' | 'candidate_check' | 'candidate_choose';

export type ActivityEntity = 'todo' | 'note' | 'shopping_list' | 'shopping_item' | 'gifticon' | 'candidate';

/** summary 열에 JSON으로 저장한다. 화면 문장은 formatActivity가 만든다. */
export interface ActivitySummary {
  /** 대상 이름들. 묶이면 앞에서 3개까지만 둔다. */
  titles: string[];
  /** 상위 대상 이름(예: 후보가 달린 할 일 제목, 살 것이 든 장보기 제목) */
  context?: string;
  /** 후보 확정처럼 결과가 있는 행동의 결과 이름 */
  result?: string;
}

export interface ActivityRowLike {
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  parentId: string | null;
  count: number;
  summary: string;
  updatedAt: number;
}

export interface ActivityInput {
  actorId: string;
  action: ActivityAction;
  entityType: ActivityEntity;
  entityId: string;
  parentId: string | null;
  title: string;
  context?: string;
  result?: string;
}

export const GROUP_WINDOW_MS = 2 * 60 * 1000;
export const NOTE_EDIT_WINDOW_MS = 10 * 60 * 1000;
const MAX_TITLES = 3;

export function parseSummary(summary: string): ActivitySummary {
  try {
    const v = JSON.parse(summary) as Partial<ActivitySummary>;
    return { titles: Array.isArray(v.titles) ? v.titles.map(String) : [], context: v.context, result: v.result };
  } catch {
    return { titles: [summary] };
  }
}

export function buildSummary(input: Pick<ActivityInput, 'title' | 'context' | 'result'>): string {
  const s: ActivitySummary = { titles: [input.title] };
  if (input.context) s.context = input.context;
  if (input.result) s.result = input.result;
  return JSON.stringify(s);
}

export type GroupDecision =
  | { kind: 'new' }
  /** 마지막 행에 합친다. count와 summary를 이 값으로 바꾼다. */
  | { kind: 'merge'; count: number; summary: string }
  /** 같은 대상의 반복(메모 수정). 시각만 올린다. */
  | { kind: 'touch' };

/** 마지막 활동 행(같은 사람의 가장 최근 행)과 새 활동을 보고 어떻게 기록할지 정한다. */
export function decideGrouping(last: ActivityRowLike | null | undefined, next: ActivityInput, now: number): GroupDecision {
  if (!last || last.actorId !== next.actorId || last.action !== next.action || last.entityType !== next.entityType) {
    return { kind: 'new' };
  }
  const age = now - last.updatedAt;
  if (age < 0) return { kind: 'new' };

  // 같은 대상을 다시 고친 경우: 메모는 10분, 그 밖은 2분 안이면 한 건으로 둔다.
  if (last.entityId === next.entityId) {
    const windowMs = next.entityType === 'note' && next.action === 'update' ? NOTE_EDIT_WINDOW_MS : GROUP_WINDOW_MS;
    if (age > windowMs) return { kind: 'new' };
    if (next.action === 'candidate_choose') {
      // 확정을 바꾸면 결과를 새 값으로 고친다.
      const prev = parseSummary(last.summary);
      return { kind: 'merge', count: last.count, summary: JSON.stringify({ ...prev, result: next.result }) };
    }
    return { kind: 'touch' };
  }

  // 다른 대상: 같은 상위 묶음(같은 장보기, 같은 할 일의 후보)이거나, 상위가 없는 같은 종류면 묶는다.
  if (age > GROUP_WINDOW_MS) return { kind: 'new' };
  if ((last.parentId ?? null) !== (next.parentId ?? null)) return { kind: 'new' };
  // 상위 없는 수정·체크는 대상마다 따로 둔다(서로 다른 메모 수정이 한 줄로 합쳐지면 헷갈린다).
  // 기프티콘 사용·사용 취소도 따로 둔다(하나만 되돌릴 때 그 줄만 지울 수 있게).
  if (next.parentId == null && (next.action === 'update' || next.action === 'candidate_check' || next.action === 'candidate_choose' || next.action === 'use' || next.action === 'unuse')) {
    return { kind: 'new' };
  }
  const prev = parseSummary(last.summary);
  const titles = prev.titles.length < MAX_TITLES ? [...prev.titles, next.title] : prev.titles;
  return { kind: 'merge', count: last.count + 1, summary: JSON.stringify({ ...prev, titles }) };
}

const ENTITY_LABEL: Record<string, string> = {
  todo: '할 일',
  note: '메모',
  shopping_list: '장보기',
  shopping_item: '살 것',
  gifticon: '기프티콘',
  candidate: '후보',
};

const ACTION_LABEL: Record<string, string> = {
  create: '추가',
  update: '수정',
  complete: '완료',
  uncomplete: '완료 취소',
  delete: '삭제',
  restore: '복원',
  check: '담음',
  use: '사용',
  unuse: '사용 취소',
  finish: '끝',
  reopen: '다시 열기',
  candidate_add: '추가',
  candidate_check: '체크',
  candidate_choose: '확정',
};

function titleList(titles: string[], count: number): string {
  const shown = titles.slice(0, MAX_TITLES).map((t) => t || '(제목 없음)');
  const rest = count - shown.length;
  return rest > 0 ? `${shown.join(', ')} 외 ${rest}개` : shown.join(', ');
}

/**
 * 화면 문장(사람 이름 뒤). 예:
 * - '살 것 5개 추가 · 우유, 계란 30구, 대파 외 2개'
 * - '할 일 완료 · 세탁소 가기'
 * - '후보 확정 · 여행지 → 가평'
 */
export function formatActivity(row: { action: string; entityType: string; count: number; summary: string }): string {
  const s = parseSummary(row.summary);
  const what = ENTITY_LABEL[row.entityType] ?? '항목';
  const verb = ACTION_LABEL[row.action] ?? row.action;
  const n = row.count > 1 ? ` ${row.count}개` : '';

  switch (row.action) {
    case 'candidate_add':
      return `후보${n} 추가 · ${s.context ? `${s.context}: ` : ''}${titleList(s.titles, row.count)}`;
    case 'candidate_check':
      return `후보 체크 · ${s.context ?? titleList(s.titles, row.count)}`;
    case 'candidate_choose':
      return `후보 확정 · ${s.context ?? ''}${s.result ? ` → ${s.result}` : ''}`;
    case 'finish':
      return `장보기 끝 · ${titleList(s.titles, row.count)}`;
    case 'reopen':
      return `장보기 다시 열기 · ${titleList(s.titles, row.count)}`;
    default:
      return `${what}${n} ${verb} · ${titleList(s.titles, row.count)}`;
  }
}

/** '준호님이 살 것 5개 추가 · …' */
export function activitySentence(actorName: string, row: { action: string; entityType: string; count: number; summary: string }): string {
  return `${actorName}님이 ${formatActivity(row)}`;
}
