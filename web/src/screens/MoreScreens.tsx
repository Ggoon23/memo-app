// 더보기(F1), 활동(F2), 브랜드 후보 관리(F3), 휴지통, 알림 설정, 구글 캘린더 연결(시안 없음, 계획서 8.5~8.8절).
import { activitySentence, diffDays, kstDate, todayKST } from '@memo/shared';
import type { ActivityRow, BrandInfo, TrashRow } from '@memo/shared';
import { Activity, Bell, ChevronRight, Eye, EyeOff, Link as LinkIcon, Search, Tag, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { ActivityItem } from '../components/cards.tsx';
import { Avatar, BackBar, Chip, EmptyState, PageHeader, SectionLabel, Toggle } from '../components/ui.tsx';
import { hideBrand, markActivitySeen, purgeTrash, resetBrands, restoreTrash, showBrand } from '../lib/actions.ts';
import { api, goInvite } from '../lib/api.ts';
import { queryClient, setMe, useMe } from '../lib/data.ts';
import { ago, monthDay, stamp } from '../lib/format.ts';
import { go, goBack } from '../lib/nav.ts';
import {
  CALENDAR_SOURCE_KEY, SETTINGS_KEY, TRASH_KEY, useActivity, useBrands, useCalendarSource, useSettings, useTrash,
} from '../lib/queries.ts';
import { toast } from '../lib/toast.ts';
import { usePeople } from '../lib/users.ts';
import type { People } from '../lib/users.ts';

// ── 활동 한 줄 ──

function activityText(row: ActivityRow, people: People): { head: string; sub: string } {
  const sentence = activitySentence(people.name(row.actorId), row);
  const cut = sentence.indexOf(' · ');
  const head = cut < 0 ? sentence : sentence.slice(0, cut);
  const rest = cut < 0 ? '' : sentence.slice(cut + 3);
  return { head, sub: rest ? `${rest} · ${ago(row.updatedAt)}` : ago(row.updatedAt) };
}

/** 활동을 누르면 대상 화면으로 간다(남아 있을 때만). */
function activityTarget(row: ActivityRow): string | null {
  if (!row.exists) return null;
  switch (row.entityType) {
    case 'todo': return `/todo/${row.entityId}`;
    case 'note': return `/memo/${row.entityId}`;
    case 'shopping_list': return `/shopping/${row.entityId}`;
    case 'shopping_item': return row.parentId ? `/shopping/${row.parentId}` : null;
    case 'gifticon': return `/gifticons/${row.entityId}`;
    case 'candidate': return row.parentId ? `/todo/${row.parentId}` : null;
    default: return null;
  }
}

function Group({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-px overflow-hidden rounded-md bg-border">{children}</div>;
}

function MenuRow({ icon, label, value, badge, onClick }: { icon: ReactNode; label: string; value?: string; badge?: number; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-[54px] items-center gap-(--space-16) bg-surface px-(--space-16) text-left">
      <span aria-hidden className="text-text">{icon}</span>
      <span className="flex-1 text-[16px]">{label}</span>
      {badge ? <span className="rounded-full bg-danger px-[7px] text-[12px] font-bold leading-5 text-on-accent">{badge}</span> : null}
      {value && <span className="text-[14px] text-text-muted">{value}</span>}
      <ChevronRight size={20} aria-hidden className="text-text-muted" />
    </button>
  );
}

// ── 더보기(F1) ──

export default function MoreScreen() {
  const me = useMe();
  const people = usePeople();
  // 새 활동 2건 미리보기: 빨간 점이 켜져 있을 때만 받는다.
  const unread = !!me?.hasUnreadActivity;
  const activity = useActivity(unread);
  const fresh = (activity.data?.pages[0]?.rows ?? []).filter((r) => r.actorId !== me?.me.id).slice(0, 2);
  const perm = typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
  const logout = async () => {
    if (!confirm('로그아웃할까요? 다시 들어오려면 초대코드가 필요해요.')) return;
    // 로그아웃한 기기로 알림이 계속 가지 않게 이 기기의 구독을 먼저 지운다.
    await dropPushSubscription().catch(() => {});
    await api('/api/logout', { method: 'POST', body: {} }).catch(() => {});
    await goInvite();
  };
  return (
    <div className="mx-auto flex min-h-full w-full max-w-[640px] flex-col">
      <PageHeader title="더보기" />
      <div className="flex flex-col gap-(--space-12) px-(--space-16) pt-(--space-8) pb-(--space-24)">
        {me && (
          <div className="flex items-center gap-(--space-16) rounded-md bg-surface p-(--space-16)">
            <span className="flex -space-x-2">
              <span className="rounded-full ring-2 ring-surface"><Avatar userId={me.me.id} size={40} /></span>
              {me.partner && <span className="rounded-full ring-2 ring-surface"><Avatar userId={me.partner.id} size={40} /></span>}
            </span>
            <span className="flex flex-col leading-[1.4]">
              <span className="text-[17px] font-bold">{[me.me.name, me.partner?.name].filter(Boolean).join(' · ')}</span>
              <span className="text-[13px] text-text-muted">나는 {me.me.name}로 로그인됨</span>
            </span>
          </div>
        )}
        {unread && fresh.length > 0 && (
          <>
            <SectionLabel right={<button type="button" onClick={() => go('/more/activity')} className="min-h-8 text-[13px] font-bold text-accent">전체 보기</button>}>
              새 활동 {fresh.length}
            </SectionLabel>
            <Group>
              {fresh.map((r) => {
                const t = activityText(r, people);
                const to = activityTarget(r);
                return <ActivityItem key={r.id} actorId={r.actorId} head={t.head} sub={t.sub} unread onOpen={() => go(to ?? '/more/activity')} />;
              })}
            </Group>
          </>
        )}
        <SectionLabel>설정</SectionLabel>
        <Group>
          <MenuRow icon={<Activity size={22} strokeWidth={1.8} />} label="활동 내역" badge={unread ? Math.max(fresh.length, 1) : undefined} onClick={() => go('/more/activity')} />
          <MenuRow icon={<Trash2 size={22} strokeWidth={1.8} />} label="휴지통" onClick={() => go('/more/trash')} />
          <MenuRow icon={<Bell size={22} strokeWidth={1.8} />} label="알림 설정" value={perm === 'granted' ? '켜짐' : perm === 'denied' ? '막힘' : '꺼짐'} onClick={() => go('/more/notifications')} />
          <MenuRow icon={<Tag size={22} strokeWidth={1.8} />} label="브랜드 후보 관리" onClick={() => go('/more/brands')} />
          <MenuRow icon={<LinkIcon size={22} strokeWidth={1.8} />} label="구글 캘린더 연결" onClick={() => go('/more/calendar')} />
        </Group>
        <button type="button" onClick={() => void logout()} className="min-h-11 self-start text-[14px] text-text-muted">
          로그아웃
        </button>
      </div>
    </div>
  );
}

// ── 활동(F2) ──

export function ActivityScreen() {
  const people = usePeople();
  const me = useMe();
  const activity = useActivity();
  const rows = activity.data?.pages.flatMap((p) => p.rows) ?? [];
  // 화면을 열 때의 '마지막으로 본 시각' 이후 상대 활동에 점을 찍는다. 열면 읽음 처리한다.
  const [unreadIds] = useState(() => new Set<string>());
  const [seenSent, setSeenSent] = useState(false);
  useEffect(() => {
    if (seenSent || !activity.data) return;
    setSeenSent(true);
    if (me?.hasUnreadActivity) {
      // 첫 페이지에서 상대 활동 중 맨 위 연속 구간을 새 것으로 본다.
      for (const r of activity.data.pages[0]?.rows ?? []) {
        if (r.actorId === me.me.id) continue;
        unreadIds.add(r.id);
        if (unreadIds.size >= 20) break;
      }
      void markActivitySeen().then(() => setMe({ ...me, hasUnreadActivity: false }), () => {});
    }
  }, [activity.data, me, seenSent, unreadIds]);

  const today = todayKST();
  const groups = useMemo(() => {
    const m = new Map<string, ActivityRow[]>();
    for (const r of rows) {
      const d = kstDate(r.updatedAt);
      m.set(d, [...(m.get(d) ?? []), r]);
    }
    return [...m.entries()];
  }, [rows]);

  return (
    <div className="mx-auto flex min-h-full w-full max-w-[640px] flex-col">
      <BackBar title="활동" onBack={() => goBack('/more')} />
      <div className="flex flex-col gap-(--space-12) px-(--space-16) pb-(--space-24)">
        {activity.isPending && <p className="text-[13px] text-text-muted">불러오는 중…</p>}
        {activity.isError && <p className="text-[13px] text-danger">불러오지 못했어요</p>}
        {activity.data && rows.length === 0 && <EmptyState title="아직 활동이 없어요" />}
        {groups.map(([date, list]) => {
          const n = diffDays(today, date);
          return (
            <section key={date} className="flex flex-col gap-(--space-12)">
              <SectionLabel>{n === 0 ? '오늘' : n === 1 ? '어제' : monthDay(date)}</SectionLabel>
              <Group>
                {list.map((r) => {
                  const t = activityText(r, people);
                  const to = activityTarget(r);
                  return <ActivityItem key={r.id} actorId={r.actorId} head={t.head} sub={t.sub} unread={unreadIds.has(r.id)} onOpen={to ? () => go(to) : undefined} />;
                })}
              </Group>
            </section>
          );
        })}
        {activity.hasNextPage && (
          <button type="button" className="min-h-11 text-[14px] font-medium text-accent" onClick={() => void activity.fetchNextPage()}>더 보기</button>
        )}
        <p className="text-[12px] text-text-muted">내 활동은 빨간 점 계산에서 빠집니다. 30일 지난 기록은 자동으로 정리됩니다.</p>
      </div>
    </div>
  );
}

// ── 브랜드 후보 관리(F3) ──

export function BrandsScreen() {
  const brands = useBrands();
  const [q, setQ] = useState('');
  const list = brands.data ?? [];
  const custom = list.filter((b) => !b.isPreset).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  const presets = list.filter((b) => b.isPreset && (!q || b.name.toLowerCase().includes(q.toLowerCase())));
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['brands'] });
  const run = (p: Promise<unknown>) => p.then(refresh, () => toast('저장하지 못했어요'));
  const used = (b: BrandInfo) => (b.lastUsedAt ? `최근 사용 ${monthDay(kstDate(b.lastUsedAt))}` : null);
  return (
    <div className="mx-auto flex min-h-full w-full max-w-[640px] flex-col">
      <BackBar title="브랜드 후보 관리" onBack={() => goBack('/more')} />
      <div className="flex flex-col gap-(--space-12) px-(--space-16) pb-(--space-24)">
        <p className="text-[13px] text-text-muted">기프티콘 등록할 때 뜨는 브랜드 후보예요. 지워도 이미 등록한 기프티콘은 그대로예요.</p>
        {brands.isPending && <p className="text-[13px] text-text-muted">불러오는 중…</p>}
        <SectionLabel>직접 추가한 브랜드 {custom.length}</SectionLabel>
        {custom.length > 0 ? (
          <Group>
            {custom.map((b) => (
              <BrandRow key={b.id} name={b.name} sub={used(b)}>
                <button
                  type="button"
                  onClick={() => confirm(`"${b.name}"을(를) 후보에서 지울까요?`) && run(hideBrand(b.id))}
                  className="flex min-h-8 items-center gap-(--space-4) rounded-full border border-border px-(--space-12) text-[13px] font-medium text-danger"
                >
                  <Trash2 size={14} aria-hidden /> 삭제
                </button>
              </BrandRow>
            ))}
          </Group>
        ) : (
          <p className="text-[13px] text-text-muted">목록에 없는 브랜드로 기프티콘을 등록하면 여기에 추가돼요</p>
        )}
        <SectionLabel>기본 브랜드 {list.filter((b) => b.isPreset).length}</SectionLabel>
        <label className="flex items-center gap-(--space-8) rounded-md bg-surface-sunken px-(--space-16) py-(--space-8)">
          <Search size={18} aria-hidden className="text-text-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="브랜드 검색" className="min-h-8 flex-1 bg-transparent text-[15px] outline-none placeholder:text-text-muted" />
        </label>
        <Group>
          {presets.map((b) => (
            <BrandRow key={b.id} name={b.name} sub={b.hidden ? '숨김' : used(b)} muted={b.hidden}>
              {b.hidden ? (
                <button type="button" onClick={() => run(showBrand(b.id))} className="flex min-h-8 items-center gap-(--space-4) rounded-full bg-accent-soft px-(--space-12) text-[13px] font-bold text-accent">
                  <Eye size={14} aria-hidden /> 보이기
                </button>
              ) : (
                <button type="button" onClick={() => run(hideBrand(b.id))} className="flex min-h-8 items-center gap-(--space-4) rounded-full bg-surface-sunken px-(--space-12) text-[13px] font-medium text-text-muted">
                  <EyeOff size={14} aria-hidden /> 숨기기
                </button>
              )}
            </BrandRow>
          ))}
        </Group>
        <button type="button" onClick={() => confirm('숨긴 기본 브랜드를 모두 다시 보일까요?') && run(resetBrands())} className="min-h-11 text-[14px] font-bold text-accent">
          기본 목록 복원
        </button>
      </div>
    </div>
  );
}

function BrandRow({ name, sub, muted, children }: { name: string; sub: string | null; muted?: boolean; children: ReactNode }) {
  return (
    <div className="flex min-h-[60px] items-center gap-(--space-12) bg-surface px-(--space-16) py-(--space-8)">
      <span className="flex flex-1 flex-col leading-[1.4]">
        <span className={`text-[16px] ${muted ? 'text-text-muted' : ''}`}>{name}</span>
        {sub && <span className="text-[12px] text-text-muted">{sub}</span>}
      </span>
      {children}
    </div>
  );
}

// ── 휴지통(시안 없음) ──

const TYPE_LABEL: Record<string, string> = { todo: '할 일', shopping: '살 것', note: '메모', list: '장보기', gifticon: '기프티콘' };

export function TrashScreen() {
  const trash = useTrash();
  const people = usePeople();
  const rows = trash.data?.pages.flatMap((p) => p.rows) ?? [];
  const [gone, setGone] = useState<string[]>([]);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: TRASH_KEY });
  const today = todayKST();
  const label = (r: TrashRow) => TYPE_LABEL[r.type === 'item' ? r.itemType ?? '' : r.type] ?? '항목';
  return (
    <div className="mx-auto flex min-h-full w-full max-w-[640px] flex-col">
      <BackBar title="휴지통" onBack={() => goBack('/more')} />
      <div className="flex flex-col gap-(--space-12) px-(--space-16) pb-(--space-24)">
        <p className="text-[13px] text-text-muted">삭제한 지 30일이 지나면 완전히 지워져요.</p>
        {trash.isPending && <p className="text-[13px] text-text-muted">불러오는 중…</p>}
        {trash.isError && <p className="text-[13px] text-danger">불러오지 못했어요</p>}
        {trash.data && rows.length === 0 && <EmptyState title="휴지통이 비어 있어요" />}
        {rows.length > 0 && (
          <Group>
            {rows.filter((r) => !gone.includes(`${r.type}:${r.id}`)).map((r) => {
              const left = Math.max(0, 30 - diffDays(today, kstDate(r.deletedAt)));
              const key = `${r.type}:${r.id}`;
              return (
                <div key={key} className="flex items-center gap-(--space-12) bg-surface px-(--space-16) py-(--space-12)">
                  <span className="flex min-w-0 flex-1 flex-col leading-[1.4]">
                    <span className="text-[12px] text-text-muted">{label(r)} · {people.name(r.deletedBy)}님이 삭제</span>
                    <span className="truncate text-[15px]">{r.title || '제목 없음'}</span>
                    <span className="text-[12px] text-text-muted">{left}일 뒤 완전 삭제</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setGone((g) => [...g, key]);
                      void restoreTrash(r.type, r.id).then(() => toast('복원했어요'), () => {
                        setGone((g) => g.filter((x) => x !== key));
                        toast('복원하지 못했어요');
                      });
                    }}
                    className="min-h-9 rounded-full bg-accent-soft px-(--space-12) text-[13px] font-bold text-accent"
                  >
                    복원
                  </button>
                  <button
                    type="button"
                    aria-label="지금 완전 삭제"
                    onClick={() => {
                      if (!confirm(`"${r.title || label(r)}"을(를) 지금 완전히 지울까요? 되돌릴 수 없어요.`)) return;
                      setGone((g) => [...g, key]);
                      void purgeTrash(r.type, r.id).then(refresh, () => {
                        setGone((g) => g.filter((x) => x !== key));
                        toast('지우지 못했어요');
                      });
                    }}
                    className="-mr-2 flex size-11 items-center justify-center text-danger"
                  >
                    <Trash2 size={18} />
                  </button>
                </div>
              );
            })}
          </Group>
        )}
        {trash.hasNextPage && (
          <button type="button" className="min-h-11 text-[14px] font-medium text-accent" onClick={() => void trash.fetchNextPage()}>더 보기</button>
        )}
      </div>
    </div>
  );
}

// ── 알림 설정(시안 없음) ──

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

const DAY_OPTIONS = [7, 3, 1];

/** 이 기기의 푸시 구독. 서비스 워커가 아직 없으면(오프라인으로 시작한 경우 등) 기다리지 않고 null. */
async function currentPushSubscription(): Promise<PushSubscription | null> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ?? null;
}

async function dropPushSubscription(): Promise<void> {
  const sub = await currentPushSubscription();
  if (!sub) return;
  await api('/api/push/subscribe', { method: 'DELETE', body: { endpoint: sub.endpoint } }).catch(() => {});
  await sub.unsubscribe();
}

export function NotificationsScreen() {
  const settings = useSettings();
  const [perm, setPerm] = useState(() => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission));
  const [busy, setBusy] = useState(false);
  // 권한만 있고 구독이 없으면 알림이 오지 않는다. 실제 구독이 있는지로 "켜짐"을 정한다.
  const [subscribed, setSubscribed] = useState(false);
  useEffect(() => {
    void currentPushSubscription().then((sub) => setSubscribed(!!sub), () => {});
  }, []);
  const on = perm === 'granted' && subscribed;
  const s = settings.data;
  const isIos = /iPhone|iPad/.test(navigator.userAgent);
  const standalone = matchMedia('(display-mode: standalone)').matches;

  const save = async (patch: Partial<{ notifyActivity: boolean; notifyGifticonDays: number[] }>) => {
    if (!s) return;
    queryClient.setQueryData(SETTINGS_KEY, { ...s, ...patch });
    try {
      await api('/api/settings', { method: 'PUT', body: patch });
    } catch {
      queryClient.setQueryData(SETTINGS_KEY, s);
      toast('저장하지 못했어요');
    }
  };

  const enable = async () => {
    if (!s?.vapidPublicKey) return toast('서버에 알림 설정이 아직 안 되어 있어요');
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return toast('이 기기에서는 알림을 쓸 수 없어요');
    setBusy(true);
    try {
      const p = await Notification.requestPermission();
      setPerm(p);
      if (p !== 'granted') return;
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(s.vapidPublicKey) }));
      const json = sub.toJSON();
      await api('/api/push/subscribe', { method: 'POST', body: { endpoint: json.endpoint, keys: { p256dh: json.keys?.p256dh, auth: json.keys?.auth } } });
      setSubscribed(true);
      toast('알림을 켰어요');
    } catch {
      toast('알림을 켜지 못했어요');
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    setBusy(true);
    try {
      await dropPushSubscription();
      setSubscribed(false);
      toast('이 기기의 알림을 껐어요');
    } catch {
      toast('알림을 끄지 못했어요');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-full w-full max-w-[640px] flex-col">
      <BackBar title="알림 설정" onBack={() => goBack('/more')} />
      <div className="flex flex-col gap-(--space-12) px-(--space-16) pb-(--space-24)">
        <div className="flex flex-col gap-(--space-12) rounded-md bg-surface p-(--space-16)">
          <p className="text-[15px]">
            이 기기 알림: <b>{on ? '켜짐' : perm === 'denied' ? '막힘' : perm === 'unsupported' ? '지원 안 함' : '꺼짐'}</b>
          </p>
          {isIos && !standalone && <p className="text-[13px] text-warn-text">iPhone은 홈 화면에 추가한 앱에서만 알림을 받을 수 있어요(iOS 16.4 이상).</p>}
          {perm === 'denied' && <p className="text-[13px] text-text-muted">기기 설정에서 이 앱의 알림을 허용해 주세요.</p>}
          {!on ? (
            <button type="button" disabled={busy || perm === 'unsupported' || perm === 'denied'} onClick={() => void enable()} className="min-h-12 rounded-md bg-accent text-[16px] font-bold text-on-accent disabled:opacity-40">
              알림 켜기
            </button>
          ) : (
            <div className="flex gap-(--space-8)">
              <button type="button" disabled={busy} onClick={() => void enable()} className="min-h-11 flex-1 rounded-md bg-surface-sunken text-[14px] font-medium">다시 연결</button>
              <button type="button" disabled={busy} onClick={() => void disable()} className="min-h-11 flex-1 rounded-md bg-surface-sunken text-[14px] font-medium text-danger">이 기기 알림 끄기</button>
            </div>
          )}
        </div>
        {s && (
          <>
            <SectionLabel>받을 알림</SectionLabel>
            <div className="flex flex-col gap-px overflow-hidden rounded-md bg-border">
              <div className="flex min-h-[60px] items-center gap-(--space-12) bg-surface px-(--space-16)">
                <span className="flex flex-1 flex-col leading-[1.4]">
                  <span className="text-[16px]">상대의 활동</span>
                  <span className="text-[12px] text-text-muted">2분 동안 모아서 한 번에 보내요</span>
                </span>
                <Toggle on={s.notifyActivity} onChange={(v) => void save({ notifyActivity: v })} label="상대의 활동 알림" />
              </div>
              <div className="flex flex-col gap-(--space-12) bg-surface px-(--space-16) py-(--space-12)">
                <span className="flex flex-col leading-[1.4]">
                  <span className="text-[16px]">기프티콘 만료</span>
                  <span className="text-[12px] text-text-muted">고른 날 오전 10시에 알려요</span>
                </span>
                <div className="flex gap-(--space-8)">
                  {DAY_OPTIONS.map((d) => {
                    const on = s.notifyGifticonDays.includes(d);
                    return (
                      <Chip
                        key={d}
                        active={on}
                        onClick={() => void save({ notifyGifticonDays: on ? s.notifyGifticonDays.filter((x) => x !== d) : [...s.notifyGifticonDays, d].sort((a, b) => b - a) })}
                      >
                        {d}일 전
                      </Chip>
                    );
                  })}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ── 구글 캘린더 연결(시안 없음, 계획서 8.5절) ──

const ICAL_PREFIX = 'https://calendar.google.com/calendar/ical/';

export function CalendarConnectScreen() {
  const source = useCalendarSource();
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const s = source.data;
  const valid = url.trim().startsWith(ICAL_PREFIX);
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: CALENDAR_SOURCE_KEY });
    void queryClient.invalidateQueries({ queryKey: ['calendar'] });
  };
  const connect = async () => {
    setBusy(true);
    try {
      await api('/api/calendar/source', { method: 'PUT', body: { icalUrl: url.trim() } });
      setUrl('');
      toast('연결했어요. 일정을 가져오는 데 조금 걸릴 수 있어요');
      refresh();
    } catch {
      toast('연결하지 못했어요. 주소를 확인해 주세요');
    } finally {
      setBusy(false);
    }
  };
  const disconnect = async () => {
    if (!confirm('구글 캘린더 연결을 끊을까요? 가져온 일정도 지워져요.')) return;
    await api('/api/calendar/source', { method: 'DELETE' }).then(refresh, () => toast('끊지 못했어요'));
  };
  return (
    <div className="mx-auto flex min-h-full w-full max-w-[640px] flex-col">
      <BackBar title="구글 캘린더 연결" onBack={() => goBack('/more')} />
      <div className="flex flex-col gap-(--space-12) px-(--space-16) pb-(--space-24)">
        {s?.connected && (
          <div className="flex flex-col gap-(--space-8) rounded-md bg-surface p-(--space-16)">
            <p className="text-[15px] font-bold text-accent">연결됨</p>
            <p className="text-[13px] text-text-muted">{s.lastSyncedAt ? `마지막으로 가져온 시각: ${stamp(s.lastSyncedAt)}` : '아직 가져오는 중이에요'}</p>
            {s.lastError && <p className="text-[13px] text-danger">가져오기 실패: {s.lastError}</p>}
            <button type="button" onClick={() => void disconnect()} className="min-h-11 self-start text-[14px] text-danger">연결 끊기</button>
          </div>
        )}
        <div className="flex flex-col gap-(--space-12) rounded-md bg-surface p-(--space-16)">
          <p className="text-[15px] font-bold">{s?.connected ? '다른 주소로 바꾸기' : '내 구글 캘린더 연결하기'}</p>
          <ol className="list-decimal pl-5 text-[13px] leading-[1.6] text-text-muted">
            <li>컴퓨터에서 구글 캘린더 → 설정 → 내 캘린더 설정에서 캘린더를 고릅니다.</li>
            <li>"캘린더 통합"의 <b>iCal 형식의 비공개 주소</b>를 복사합니다.</li>
            <li>아래에 붙여 넣습니다. 15분마다 일정을 읽어 와요(읽기만 해요).</li>
          </ol>
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder={`${ICAL_PREFIX}…`}
            inputMode="url"
            autoComplete="off"
            aria-label="iCal 비공개 주소"
            className="min-h-12 rounded-md border border-border bg-bg px-(--space-12) text-[14px] outline-none focus:border-accent"
          />
          {url.trim() && !valid && <p className="text-[12px] text-danger">{ICAL_PREFIX}로 시작하는 주소만 쓸 수 있어요</p>}
          <button type="button" disabled={!valid || busy} onClick={() => void connect()} className="min-h-12 rounded-md bg-accent text-[16px] font-bold text-on-accent disabled:opacity-40">
            연결하기
          </button>
          <p className="text-[12px] text-text-muted">주소를 아는 사람은 일정을 볼 수 있어요. 서버에만 저장하고 화면에는 다시 보여주지 않아요. 유출되면 구글 캘린더 설정에서 주소를 재설정할 수 있어요.</p>
        </div>
      </div>
    </div>
  );
}

