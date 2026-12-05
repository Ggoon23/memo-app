import { Component, Suspense, lazy, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { useLocation } from 'wouter';
import { NewSheet } from './components/NewSheet.tsx';
import { TabBar } from './components/TabBar.tsx';
import { Toaster } from './components/ui.tsx';
import { boot, onUpdateReady, reloadToUpdate } from './lib/boot.ts';
import type { BootState } from './lib/boot.ts';
import { MemoScreen } from './screens/MemoScreen.tsx';

// 첫 화면(메모 탭)만 바로 받고 나머지는 처음 열 때 받는다(계획서 5.2절 2번).
// 화면 주소를 추가하면 server/src/app.ts의 APP_ROUTES에도 넣는다.
function pick<P = object>(load: () => Promise<unknown>, key: string) {
  return lazy(async () => ({ default: (await load() as Record<string, React.ComponentType<P>>)[key]! }));
}

const todo = () => import('./screens/TodoScreens.tsx');
const shopping = () => import('./screens/ShoppingScreens.tsx');
const gift = () => import('./screens/GifticonScreens.tsx');
const more = () => import('./screens/MoreScreens.tsx');

const CalendarScreen = lazy(() => import('./screens/CalendarScreen.tsx'));
const GifticonScreen = lazy(gift);
const MoreScreen = lazy(more);
const TodoArchiveScreen = pick(todo, 'TodoArchiveScreen');
const TodoDetailScreen = pick<{ id: string }>(todo, 'TodoDetailScreen');
const TodoEditScreen = pick<{ id?: string }>(todo, 'TodoEditScreen');
const ShoppingDetailScreen = pick<{ id: string }>(shopping, 'ShoppingDetailScreen');
const NewShoppingScreen = pick(shopping, 'NewShoppingScreen');
const NoteScreen = pick<{ id?: string }>(() => import('./screens/NoteScreen.tsx'), 'NoteScreen');
const GifticonViewScreen = pick<{ id: string }>(gift, 'GifticonViewScreen');
const NewGifticonScreen = pick(gift, 'NewGifticonScreen');
const ActivityScreen = pick(more, 'ActivityScreen');
const TrashScreen = pick(more, 'TrashScreen');
const NotificationsScreen = pick(more, 'NotificationsScreen');
const BrandsScreen = pick(more, 'BrandsScreen');
const CalendarConnectScreen = pick(more, 'CalendarConnectScreen');

type Tab = 'memo' | 'calendar' | 'gifticons' | 'more';

/** 주소 → (어느 탭의 목록, 오른쪽/전체 화면에 열 상세). 폴드 2단에서 목록과 상세를 나란히 놓는다(Figma G1). */
function resolve(loc: string): { tab: Tab; detail: ReactNode | null } {
  let m: RegExpExecArray | null;
  if (loc === '/todo/archive') return { tab: 'memo', detail: <TodoArchiveScreen /> };
  if ((m = /^\/todo\/([^/]+)\/edit$/.exec(loc))) return { tab: 'memo', detail: <TodoEditScreen id={m[1]!} /> };
  if ((m = /^\/todo\/([^/]+)$/.exec(loc))) return { tab: 'memo', detail: <TodoDetailScreen id={m[1]!} /> };
  if ((m = /^\/shopping\/([^/]+)$/.exec(loc))) return { tab: 'memo', detail: <ShoppingDetailScreen id={m[1]!} /> };
  if ((m = /^\/memo\/([^/]+)$/.exec(loc))) return { tab: 'memo', detail: <NoteScreen id={m[1]!} /> };
  if (loc === '/new/todo') return { tab: 'memo', detail: <TodoEditScreen /> };
  if (loc === '/new/shopping') return { tab: 'memo', detail: <NewShoppingScreen /> };
  if (loc === '/new/memo') return { tab: 'memo', detail: <NoteScreen /> };
  if (loc === '/new/gifticon') return { tab: 'gifticons', detail: <NewGifticonScreen /> };
  if (loc.startsWith('/calendar')) return { tab: 'calendar', detail: null };
  if ((m = /^\/gifticons\/([^/]+)$/.exec(loc))) return { tab: 'gifticons', detail: <GifticonViewScreen id={m[1]!} /> };
  if (loc.startsWith('/gifticons')) return { tab: 'gifticons', detail: null };
  if (loc === '/more/activity') return { tab: 'more', detail: <ActivityScreen /> };
  if (loc === '/more/trash') return { tab: 'more', detail: <TrashScreen /> };
  if (loc === '/more/notifications') return { tab: 'more', detail: <NotificationsScreen /> };
  if (loc === '/more/brands') return { tab: 'more', detail: <BrandsScreen /> };
  if (loc === '/more/calendar') return { tab: 'more', detail: <CalendarConnectScreen /> };
  if (loc.startsWith('/more')) return { tab: 'more', detail: null };
  return { tab: 'memo', detail: null };
}

function TabList({ tab }: { tab: Tab }) {
  if (tab === 'calendar') return <CalendarScreen />;
  if (tab === 'gifticons') return <GifticonScreen />;
  if (tab === 'more') return <MoreScreen />;
  return <MemoScreen />;
}

function useOnline(): boolean {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

const WIDE = '(min-width: 700px)';
function useWide(): boolean {
  const [wide, setWide] = useState(() => matchMedia(WIDE).matches);
  useEffect(() => {
    const mq = matchMedia(WIDE);
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return wide;
}

/** 화면 파일을 받지 못했을 때(오프라인에서 처음 여는 화면, 배포 직후) 흰 화면 대신 안내를 보여준다. */
class LoadGuard extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-(--space-12) p-(--space-24) text-center">
        <p className="text-text-muted">화면을 불러오지 못했어요. 인터넷을 확인해 주세요.</p>
        <button type="button" className="h-11 rounded-md bg-accent px-(--space-20) font-bold text-on-accent" onClick={() => window.location.reload()}>
          다시 시도
        </button>
      </div>
    );
  }
}

let bootPromise: Promise<BootState> | null = null;

export function App() {
  const [state, setState] = useState<BootState | 'loading'>('loading');
  const [updateReady, setUpdateReady] = useState(false);
  const online = useOnline();
  const wide = useWide();
  const [location] = useLocation();

  useEffect(() => {
    bootPromise ??= boot();
    void bootPromise.then(setState);
    return onUpdateReady(() => setUpdateReady(true));
  }, []);

  // 첫 화면이 뜬 뒤 한가할 때 나머지 화면 코드를 미리 받아 둔다(탭을 처음 누를 때 멈칫하지 않게). 바코드 인식 코드는 빼고.
  useEffect(() => {
    if (state !== 'ready') return;
    const t = setTimeout(() => {
      for (const load of [todo, shopping, gift, more, () => import('./screens/CalendarScreen.tsx'), () => import('./screens/NoteScreen.tsx')]) {
        void load().catch(() => {});
      }
    }, 2500);
    return () => clearTimeout(t);
  }, [state]);

  // 오프라인으로 시작했으면, 연결이 돌아오거나 앱을 다시 볼 때 다시 시작해 본다.
  useEffect(() => {
    if (state !== 'offline') return;
    const again = () => {
      if (document.visibilityState !== 'visible') return;
      void boot().then((next) => next !== 'error' && setState(next));
    };
    if (online) again();
    document.addEventListener('visibilitychange', again);
    return () => document.removeEventListener('visibilitychange', again);
  }, [state, online]);

  if (state === 'loading') return null;
  if (state === 'error') {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-(--space-12) p-(--space-24) text-center">
        <p className="text-text-muted">연결이 안 돼요. 인터넷을 확인해 주세요.</p>
        <button type="button" className="h-11 rounded-md bg-accent px-(--space-20) font-bold text-on-accent" onClick={() => window.location.reload()}>
          다시 시도
        </button>
      </div>
    );
  }

  const { tab, detail } = resolve(location);
  // 넓은 화면: 목록(360px) + 상세(Figma G1). 캘린더는 넓게 쓴다.
  // 좁은 화면: 상세를 목록 위에 겹쳐 연다. 목록은 그대로 두어 돌아왔을 때 보던 자리가 유지된다. 아래 메뉴는 항상 보인다.
  const twoPane = wide && tab !== 'calendar';
  const covered = !wide && !!detail;

  return (
    <div className="flex h-full flex-col wide:flex-row-reverse">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {(!online || state === 'offline') && (
          <div className="bg-surface-sunken px-(--space-16) py-(--space-8) pt-[calc(var(--space-8)+env(safe-area-inset-top))] text-center text-[13px] text-text-muted">
            오프라인이에요. 연결되면 다시 맞춰요.
          </div>
        )}
        {updateReady && (
          <button type="button" className="bg-accent-soft px-(--space-16) py-(--space-12) text-center text-[14px] font-medium text-accent" onClick={reloadToUpdate}>
            새 버전이 있어요 · 새로 고침
          </button>
        )}
        <LoadGuard key={tab}>
          <div className="relative flex min-h-0 flex-1">
            <main
              key={tab}
              inert={covered}
              className={`scroller ${wide ? (twoPane ? 'w-[360px] shrink-0 border-r border-border' : 'min-w-0 flex-1') : `absolute inset-0 ${covered ? 'invisible' : ''}`}`}
            >
              <Suspense fallback={null}>
                <TabList tab={tab} />
              </Suspense>
            </main>
            {(twoPane || detail) && (
              <section key={location} className={`scroller bg-bg ${wide ? 'min-w-0 flex-1' : 'absolute inset-0'}`} aria-label="상세">
                {detail ? (
                  <div className="screen-in grid min-h-full">
                    <Suspense fallback={null}>{detail}</Suspense>
                  </div>
                ) : (
                  <div className="flex h-full items-center justify-center p-(--space-24) text-[14px] text-text-muted">왼쪽에서 항목을 고르면 여기에 열려요</div>
                )}
              </section>
            )}
          </div>
        </LoadGuard>
      </div>
      <TabBar />
      <NewSheet />
      <Toaster />
    </div>
  );
}
