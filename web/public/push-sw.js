// 서비스 워커에 붙는 푸시 처리(계획서 8.7절). vite.config.ts의 workbox.importScripts로 불러온다.
// 서버가 보내는 내용: { title, body, url, tag }
self.addEventListener('push', (event) => {
  let data = { title: 'TYMO', body: '', url: '/', tag: undefined };
  try {
    data = { ...data, ...event.data.json() };
  } catch {
    // 내용이 없거나 JSON이 아니면 기본 문구로 보낸다.
  }
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      tag: data.tag,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      data: { url: data.url },
    }),
  );
});

// 알림을 누르면 관련 화면을 연다. 이미 열린 앱이 있으면 그 창을 쓴다.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const w of windows) {
        if (new URL(w.url).origin === self.location.origin) {
          // 열린 창을 옮기지 못하면(이 서비스 워커가 맡지 않은 창) 새로 연다.
          try {
            await w.focus();
            if ('navigate' in w) await w.navigate(url);
            return;
          } catch {
            break;
          }
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
