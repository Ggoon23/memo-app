import { Suspense, lazy, useEffect, useState } from 'react';
import { Route, Switch } from 'wouter';
import { TabBar } from './components/TabBar.tsx';
import { boot, onUpdateReady, reloadToUpdate } from './lib/boot.ts';
import type { BootState } from './lib/boot.ts';
import { MemoScreen } from './screens/MemoScreen.tsx';

// 첫 화면(메모 탭)만 바로 받고 나머지는 처음 열 때 받는다(계획서 5.2절 2번).
// 화면 주소를 추가하면 server/src/app.ts의 APP_ROUTES에도 넣는다.
const CalendarScreen = lazy(() => import('./screens/CalendarScreen.tsx'));
const GifticonScreen = lazy(() => import('./screens/GifticonScreen.tsx'));
const MoreScreen = lazy(() => import('./screens/MoreScreen.tsx'));
const NewScreen = lazy(() => import('./screens/NewScreen.tsx'));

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

let bootPromise: Promise<BootState> | null = null;

export function App() {
  const [state, setState] = useState<BootState | 'loading'>('loading');
  const [updateReady, setUpdateReady] = useState(false);
  const online = useOnline();

  useEffect(() => {
    bootPromise ??= boot();
    void bootPromise.then(setState);
    return onUpdateReady(() => setUpdateReady(true));
  }, []);

  if (state === 'loading') return null;
  if (state === 'error') {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-(--space-12) p-(--space-24) text-center">
        <p className="text-text-muted">연결이 안 돼요. 인터넷을 확인해 주세요.</p>
        <button
          type="button"
          className="h-11 rounded-md bg-accent px-(--space-20) font-bold text-on-accent"
          onClick={() => location.reload()}
        >
          다시 시도
        </button>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col wide:flex-row-reverse">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {(!online || state === 'offline') && (
          <div className="bg-surface-sunken px-(--space-16) py-(--space-8) pt-[calc(var(--space-8)+env(safe-area-inset-top))] text-center text-[13px] text-text-muted">
            오프라인이에요
          </div>
        )}
        {updateReady && (
          <button
            type="button"
            className="bg-accent-soft px-(--space-16) py-(--space-12) text-center text-[14px] font-medium text-accent"
            onClick={reloadToUpdate}
          >
            새 버전이 있어요 · 새로 고침
          </button>
        )}
        <main className="min-h-0 flex-1 overflow-y-auto">
          <Suspense fallback={null}>
            <Switch>
              <Route path="/" component={MemoScreen} />
              <Route path="/calendar" component={CalendarScreen} />
              <Route path="/gifticons" component={GifticonScreen} />
              <Route path="/more" component={MoreScreen} />
              <Route path="/new" component={NewScreen} />
              <Route component={MemoScreen} />
            </Switch>
          </Suspense>
        </main>
      </div>
      <TabBar />
    </div>
  );
}
