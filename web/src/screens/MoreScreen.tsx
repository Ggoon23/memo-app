// 더보기 탭. 뼈대 단계: 내 정보와 로그아웃만 있다. 활동, 휴지통, 알림 설정, 브랜드 관리, 캘린더 연결은 뒤 단계에서 붙인다.
import { Screen } from '../components/Screen.tsx';
import { api, goInvite } from '../lib/api.ts';
import { useMe } from '../lib/data.ts';

const LATER = ['활동', '휴지통', '알림 설정', '브랜드 후보 관리', '구글 캘린더 연결'];

export default function MoreScreen() {
  const me = useMe();
  const logout = async () => {
    if (!confirm('로그아웃할까요? 다시 들어오려면 초대코드가 필요해요.')) return;
    await api('/api/logout', { method: 'POST', body: {} }).catch(() => {});
    await goInvite();
  };
  return (
    <Screen title="더보기">
      {me && (
        <p className="mb-(--space-16) text-[14px] text-text-muted">
          {me.me.name}
          {me.partner ? ` · ${me.partner.name}와 함께 쓰는 중` : ''}
        </p>
      )}
      <ul className="mb-(--space-16) overflow-hidden rounded-md bg-surface">
        {LATER.map((label) => (
          <li
            key={label}
            className="flex min-h-13 items-center justify-between border-b border-border px-(--space-16) text-text-muted last:border-b-0"
          >
            {label}
            <span className="text-[12px]">준비 중</span>
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="h-12 rounded-md bg-surface text-[16px] font-medium text-danger"
        onClick={() => void logout()}
      >
        로그아웃
      </button>
    </Screen>
  );
}
