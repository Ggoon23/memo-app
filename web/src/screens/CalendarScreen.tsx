// 캘린더(Figma D2). 색: 할 일·장보기는 만든 사람, 구글 일정은 공통 초록(제목이 사람 이름으로 시작하면 그 사람 색).
import { addDays, formatLongDate, hasTodoDetail, todayKST } from '@memo/shared';
import type { CalendarEventInfo } from '@memo/shared';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { IconButton, SectionLabel } from '../components/ui.tsx';
import { useData, useMe } from '../lib/data.ts';
import { useNow } from '../lib/format.ts';
import { go } from '../lib/nav.ts';
import { useCalendarMonth } from '../lib/queries.ts';
import { peopleOf } from '../lib/users.ts';

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];

interface Entry {
  key: string;
  date: string;
  /** 정렬용: 종일은 '', 시간 일정은 'HH:MM' */
  time: string;
  title: string;
  /** '14:00 – 15:00'. 종일이면 빈 글 */
  when: string;
  /** '할 일', '장보기'. 구글 일정이면 빈 글 */
  kind: string;
  /** 만든 사람 이름. 구글 일정은 빈 글(누구 캘린더인지 따로 적지 않는다) */
  who: string;
  /** CSS 색. 할 일·장보기는 만든 사람 색, 구글 일정은 공통 초록(제목이 사람 이름으로 시작하면 그 사람 색) */
  color: string;
  open?: () => void;
}

function monthOf(date: string) {
  return date.slice(0, 7);
}

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

function googleEntries(events: CalendarEventInfo[], colorOf: (title: string) => string): Entry[] {
  const out: Entry[] = [];
  for (const e of events) {
    // 여러 날에 걸친 일정은 날마다 넣는다(최대 62일).
    let d = e.startDate;
    for (let i = 0; i < 62 && d <= e.endDate; i++, d = addDays(d, 1)) {
      const first = d === e.startDate;
      const last = d === e.endDate;
      const when = e.allDay || (!first && !last)
        ? ''
        : first && last
          ? `${e.startTime ?? ''}${e.endTime ? ` – ${e.endTime}` : ''}`
          : first ? `${e.startTime ?? ''}부터` : `${e.endTime ?? ''}까지`;
      out.push({ key: `${e.id}:${d}`, date: d, time: e.allDay || !first ? '' : e.startTime ?? '', title: e.title, when, kind: '', who: '', color: colorOf(e.title) });
    }
  }
  return out;
}

/** 달력 한 칸에 보여줄 일정 수. 넘으면 '+n'으로 줄인다. */
const CELL_MAX = 3;

export default function CalendarScreen() {
  const now = useNow();
  const today = todayKST(now);
  const me = useMe();
  const people = useMemo(() => peopleOf(me), [me]);
  const data = useData();
  const [month, setMonth] = useState(() => monthOf(today));
  const [selected, setSelected] = useState(today);
  const cur = useCalendarMonth(month);
  // 달력 칸에는 앞뒤 달의 며칠도 보이므로 세 달을 받는다(달마다 5분 동안 다시 받지 않는다).
  const prev = useCalendarMonth(shiftMonth(month, -1));
  const next = useCalendarMonth(shiftMonth(month, 1));
  const touch = useRef<{ x: number; y: number } | null>(null);

  const entries = useMemo(() => {
    const list: Entry[] = googleEntries([...(prev.data ?? []), ...(cur.data ?? []), ...(next.data ?? [])], (title) => {
      // 제목이 'Tg 병원'처럼 사람 이름으로 시작하면 그 사람 색, 아니면 공통 초록.
      const t = title.trimStart().toLowerCase();
      const owner = [people.me, people.partner].find((u) => u != null && t.startsWith(u.name.toLowerCase()));
      return owner ? people.color(owner.id) : 'var(--color-accent)';
    });
    for (const i of Object.values(data.items)) {
      if (i.type !== 'todo' || i.done || !i.dueDate) continue;
      list.push({
        key: `t:${i.id}`, date: i.dueDate, time: '', title: i.title, when: '', kind: '할 일', who: people.name(i.createdBy), color: people.color(i.createdBy),
        open: () => go(hasTodoDetail(i) ? `/todo/${i.id}` : `/todo/${i.id}/edit`),
      });
    }
    for (const l of Object.values(data.shoppingLists)) {
      if (l.finishedAt != null || !l.shopDate) continue;
      list.push({
        key: `s:${l.id}`, date: l.shopDate, time: '', title: l.title, when: '', kind: '장보기', who: people.name(l.createdBy), color: people.color(l.createdBy),
        open: () => go(`/shopping/${l.id}`),
      });
    }
    // 같은 일정이 두 달 응답에 겹칠 수 있다.
    const seen = new Set<string>();
    return list
      .filter((e) => (seen.has(e.key) ? false : (seen.add(e.key), true)))
      .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  }, [prev.data, cur.data, next.data, data.items, data.shoppingLists, me]);

  const byDate = useMemo(() => {
    const m = new Map<string, Entry[]>();
    for (const e of entries) m.set(e.date, [...(m.get(e.date) ?? []), e]);
    return m;
  }, [entries]);

  // 달력 칸: 그 달 1일이 든 주의 일요일부터 6주 또는 필요한 만큼
  const first = `${month}-01`;
  const start = addDays(first, -new Date(first + 'T00:00:00Z').getUTCDay());
  const last = addDays(`${shiftMonth(month, 1)}-01`, -1);
  const days: string[] = [];
  for (let d = start; d <= last || days.length % 7 !== 0; d = addDays(d, 1)) days.push(d);

  const [y, m] = month.split('-').map(Number);
  const dayList = byDate.get(selected) ?? [];
  const move = (delta: number) => {
    const nm = shiftMonth(month, delta);
    setMonth(nm);
    setSelected(monthOf(today) === nm ? today : `${nm}-01`);
  };

  return (
    <div
      className="mx-auto flex min-h-full w-full max-w-[640px] flex-col"
      onTouchStart={(e) => (touch.current = { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY })}
      onTouchEnd={(e) => {
        const s = touch.current;
        touch.current = null;
        if (s == null) return;
        const dx = e.changedTouches[0]!.clientX - s.x;
        const dy = e.changedTouches[0]!.clientY - s.y;
        // 위아래로 넘기다 비스듬히 움직인 것은 달 넘기기로 보지 않는다.
        if (Math.abs(dx) > 70 && Math.abs(dx) > 2 * Math.abs(dy)) move(dx < 0 ? 1 : -1);
      }}
    >
      <header className="flex items-center gap-(--space-16) px-(--space-20) pt-[calc(var(--space-20)+env(safe-area-inset-top))] pb-(--space-8)">
        <h1 className="flex-1 text-[26px] font-bold leading-[1.4]">{y}년 {m}월</h1>
        <IconButton label="이전 달" onClick={() => move(-1)}>
          <ChevronLeft size={22} />
        </IconButton>
        <IconButton label="다음 달" onClick={() => move(1)}>
          <ChevronRight size={22} />
        </IconButton>
      </header>
      <div className="grid grid-cols-7 px-(--space-4)" role="grid" aria-label={`${y}년 ${m}월`}>
        {WEEK.map((w, i) => (
          <span key={w} className={`py-(--space-8) text-center text-[12px] font-medium ${i === 0 ? 'text-danger' : 'text-text-muted'}`}>
            {w}
          </span>
        ))}
        {days.map((d, i) => {
          const inMonth = monthOf(d) === month;
          const isToday = d === today;
          const isSel = d === selected;
          const list = byDate.get(d) ?? [];
          // 일정 이름을 칸 안에 바로 보여준다(누르지 않아도 보이게). 길면 잘린다.
          const shown = list.length > CELL_MAX ? list.slice(0, CELL_MAX - 1) : list;
          return (
            <button
              key={d}
              type="button"
              aria-label={`${formatLongDate(d)}${list.length ? `, 일정 ${list.length}개: ${list.map((e) => e.title).join(', ')}` : ''}`}
              aria-pressed={isSel}
              onClick={() => (inMonth ? setSelected(d) : (setMonth(monthOf(d)), setSelected(d)))}
              className={`flex min-h-[86px] min-w-0 flex-col items-stretch gap-[2px] border-t border-border px-[2px] pt-(--space-4) pb-[2px] ${isSel ? 'bg-accent-soft' : ''} ${inMonth ? '' : 'opacity-40'}`}
            >
              <span
                className={`mx-auto flex size-6 shrink-0 items-center justify-center rounded-full text-[13px] ${
                  isToday ? 'bg-accent font-bold text-on-accent' : isSel ? 'font-bold text-accent' : i % 7 === 0 ? 'text-danger' : ''
                }`}
              >
                {Number(d.slice(8))}
              </span>
              {shown.map((e) => (
                <span
                  key={e.key}
                  className="overflow-hidden rounded-[3px] px-[3px] text-left text-[10px] leading-[15px] font-medium whitespace-nowrap text-on-accent"
                  style={{ background: e.color }}
                >
                  {e.title}
                </span>
              ))}
              {list.length > shown.length && <span className="text-left text-[10px] leading-[14px] text-text-muted">+{list.length - shown.length}</span>}
            </button>
          );
        })}
      </div>
      <div className="flex flex-col gap-(--space-12) border-t border-border px-(--space-16) pt-(--space-16) pb-(--space-24)">
        <SectionLabel>
          {formatLongDate(selected)}
          {selected === today ? ' · 오늘' : ''}
        </SectionLabel>
        {cur.isError && <p className="text-[13px] text-danger">구글 캘린더 일정을 불러오지 못했어요</p>}
        {dayList.length > 0 ? dayList.map((e) => <EntryCard key={e.key} e={e} />) : <p className="text-[14px] text-text-muted">일정이 없어요</p>}
      </div>
    </div>
  );
}

function EntryCard({ e }: { e: Entry }) {
  // 할 일·장보기는 만든 사람과 종류를, 시간이 있는 일정은 시간을 붙인다. 구글 종일 일정은 제목만.
  const sub = [e.who, e.when, e.kind].filter(Boolean).join(' · ');
  return (
    <button
      type="button"
      disabled={!e.open}
      onClick={e.open}
      className="flex items-stretch gap-(--space-12) rounded-md bg-surface px-(--space-16) py-(--space-12) text-left"
    >
      <span aria-hidden className="w-1 shrink-0 rounded-full" style={{ background: e.color }} />
      <span className="flex min-w-0 flex-col leading-[1.4]">
        <span className="break-words text-[15px] font-bold">{e.title}</span>
        {sub && <span className="text-[12px] text-text-muted">{sub}</span>}
      </span>
    </button>
  );
}
