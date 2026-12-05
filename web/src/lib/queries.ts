// 화면을 열 때만 받는 데이터(계획서 5.2절 10~12번). 목록 데이터는 data.ts의 동기화로만 받는다.
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type {
  ActivityRow, BrandInfo, CalendarEventInfo, CalendarSourceStatus, ItemDetail, Page, PastListsPage,
  SettingsResponse, SyncGifticon, SyncItem, TrashRow,
} from '@memo/shared';
import { BRANDS_KEY, detailKey, fetchDetail } from './actions.ts';
import { api } from './api.ts';

/** 항목 상세(본문 전체, 후보, 체크). 상세 화면을 열 때 받고, detail 신호가 오면 다시 받는다(live.ts). */
export function useItemDetail(id: string | null) {
  return useQuery<ItemDetail>({
    queryKey: detailKey(id ?? ''),
    queryFn: () => fetchDetail(id!),
    enabled: !!id,
    // 다시 열 때는 최신을 받는다(다른 사람이 바꿨을 수 있다). 화면을 보는 동안은 신호로만 갱신.
    refetchOnMount: 'always',
    gcTime: 5 * 60 * 1000,
  });
}

function usePaged<T>(key: readonly unknown[], path: string, enabled = true) {
  return useInfiniteQuery<Page<T>>({
    queryKey: key,
    queryFn: ({ pageParam }) => api<Page<T>>(pageParam == null ? path : `${path}${path.includes('?') ? '&' : '?'}before=${pageParam}`),
    initialPageParam: null as number | null,
    getNextPageParam: (last) => last.nextBefore ?? undefined,
    enabled,
    refetchOnMount: 'always',
    gcTime: 60 * 1000,
  });
}

export const ARCHIVE_KEY = ['archive'] as const;
export const useArchive = () => usePaged<SyncItem>(ARCHIVE_KEY, '/api/items/archive');

export const PAST_LISTS_KEY = ['pastLists'] as const;
export function usePastLists(enabled: boolean) {
  return useInfiniteQuery<PastListsPage>({
    queryKey: PAST_LISTS_KEY,
    queryFn: ({ pageParam }) => api<PastListsPage>(pageParam == null ? '/api/shopping-lists/past' : `/api/shopping-lists/past?before=${pageParam}`),
    initialPageParam: null as number | null,
    getNextPageParam: (last) => last.nextBefore ?? undefined,
    enabled,
    refetchOnMount: 'always',
    gcTime: 60 * 1000,
  });
}

export const USED_GIFTICONS_KEY = ['usedGifticons'] as const;
export const useUsedGifticons = (enabled: boolean) => usePaged<SyncGifticon>(USED_GIFTICONS_KEY, '/api/gifticons/used', enabled);

export const ACTIVITY_KEY = ['activity'] as const;
export const useActivity = (enabled = true) => usePaged<ActivityRow>(ACTIVITY_KEY, '/api/activity', enabled);

export const TRASH_KEY = ['trash'] as const;
export const useTrash = () => usePaged<TrashRow>(TRASH_KEY, '/api/trash');

/** 브랜드 후보 전체(수 KB)를 한 번 받아 기기에서 검색한다. brands 신호가 오면 다시 받는다. */
export function useBrands(enabled = true) {
  return useQuery<BrandInfo[]>({ queryKey: BRANDS_KEY, queryFn: () => api<BrandInfo[]>('/api/brands'), enabled });
}

export const calendarKey = (month: string) => ['calendar', month] as const;
/** 보고 있는 달만 받고 5분 동안 다시 받지 않는다(계획서 5.2절 11번). */
export function useCalendarMonth(month: string) {
  return useQuery<CalendarEventInfo[]>({
    queryKey: calendarKey(month),
    queryFn: () => api<CalendarEventInfo[]>(`/api/calendar?month=${month}`),
    staleTime: 5 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
    refetchOnMount: true,
  });
}

export const CALENDAR_SOURCE_KEY = ['calendarSource'] as const;
export const useCalendarSource = () =>
  useQuery<CalendarSourceStatus>({ queryKey: CALENDAR_SOURCE_KEY, queryFn: () => api('/api/calendar/source'), refetchOnMount: 'always' });

export const SETTINGS_KEY = ['settings'] as const;
export const useSettings = () => useQuery<SettingsResponse>({ queryKey: SETTINGS_KEY, queryFn: () => api('/api/settings'), refetchOnMount: 'always' });
