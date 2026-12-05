// 기프티콘: 목록(E1), 등록(E2~E4), 크게 보기와 사용 완료(E5, E6). 계획서 8.4절.
import { diffDays, gifticonDday, gifticonSections, groupDigits, isDateString, kstDate, searchBrands, todayKST } from '@memo/shared';
import type { GifticonComment, SyncGifticon } from '@memo/shared';
import { Calendar, Check, ImagePlus, Camera, ScanBarcode, Search, Sun, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { GifticonCard } from '../components/cards.tsx';
import { ActionSheet, BackBar, BottomSheet, Chip, EditBar, EmptyState, IconButton, PageHeader, SectionLabel } from '../components/ui.tsx';
import {
  addGifticonComment, barcodeExists, createGifticon, deleteGifticon, deleteGifticonComment, editGifticon, markGifticonUsed, unuseGifticon,
} from '../lib/actions.ts';
import { FORMAT_LABEL, detectBarcode, keepScreenOn, makeImages, renderBarcode } from '../lib/barcode.ts';
import { readExpiryDate, stopOcr } from '../lib/ocr.ts';
import type { BarcodeFormat } from '../lib/barcode.ts';
import { newId, queryClient, useData } from '../lib/data.ts';
import { clearDraft, useDraft } from '../lib/draft.ts';
import { ago, monthDay, untilLabel, useNow } from '../lib/format.ts';
import { go, goBack } from '../lib/nav.ts';
import { USED_GIFTICONS_KEY, useBrands, useUsedGifticons } from '../lib/queries.ts';
import { toast } from '../lib/toast.ts';
import { usePeople } from '../lib/users.ts';

function matches(q: string, g: SyncGifticon) {
  if (!q) return true;
  const n = q.toLowerCase();
  return g.name.toLowerCase().includes(n) || g.brand.toLowerCase().includes(n);
}

// ── 목록(E1) ──

export default function GifticonScreen() {
  const data = useData();
  const now = useNow();
  const today = todayKST(now);
  const [tab, setTab] = useState<'usable' | 'used'>('usable');
  const [q, setQ] = useState<string | null>(null);
  const all = Object.values(data.gifticons).filter((g) => matches(q ?? '', g));
  const s = gifticonSections(all, today);
  const usableCount = Object.values(data.gifticons).filter((g) => g.usedAt == null).length;
  const used = useUsedGifticons(tab === 'used');
  const usedRows = (used.data?.pages.flatMap((p) => p.rows) ?? []).filter((g) => matches(q ?? '', g));

  const card = (g: SyncGifticon, soon: boolean, faded = false) => (
    <GifticonCard
      key={g.id}
      brand={g.brand}
      name={g.name}
      until={untilLabel(g.expiresOn)}
      dday={gifticonDday(g.expiresOn, today)}
      soon={soon}
      faded={faded}
      thumbName={g.thumbName}
      onOpen={() => go(`/gifticons/${g.id}`)}
    />
  );

  return (
    <div className="mx-auto flex min-h-full w-full max-w-[640px] flex-col">
      <PageHeader
        title="기프티콘"
        right={
          <IconButton label={q == null ? '검색' : '검색 닫기'} onClick={() => setQ(q == null ? '' : null)}>
            {q == null ? <Search size={24} strokeWidth={1.8} /> : <X size={24} strokeWidth={1.8} />}
          </IconButton>
        }
      />
      {q != null && (
        <div className="px-(--space-16) pb-(--space-8)">
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름이나 브랜드로 찾기" aria-label="찾기" className="w-full rounded-md bg-surface-sunken px-(--space-16) py-(--space-12) text-[15px] outline-none placeholder:text-text-muted" />
        </div>
      )}
      <nav className="flex gap-(--space-8) px-(--space-20) py-(--space-8)" aria-label="보기">
        <Chip active={tab === 'usable'} onClick={() => setTab('usable')}>사용 가능 {usableCount}</Chip>
        <Chip active={tab === 'used'} onClick={() => setTab('used')}>사용함 {data.counts.usedGifticons}</Chip>
      </nav>
      <div className="flex flex-col gap-(--space-12) px-(--space-16) pt-(--space-8) pb-(--space-24)">
        {tab === 'usable' ? (
          <>
            {s.soon.length + s.later.length + s.expired.length === 0 && (
              <EmptyState title={q ? '찾는 기프티콘이 없어요' : '기프티콘이 없어요'} hint={q ? undefined : '아래 + 버튼으로 사진을 골라 등록해 보세요'} />
            )}
            {s.soon.length > 0 && (
              <>
                <SectionLabel>7일 이내 만료</SectionLabel>
                {s.soon.map((g) => card(g, true))}
              </>
            )}
            {s.later.length > 0 && (
              <>
                <SectionLabel>그 외</SectionLabel>
                {s.later.map((g) => card(g, false))}
              </>
            )}
            {s.expired.length > 0 && (
              <>
                <SectionLabel>만료됨</SectionLabel>
                {s.expired.map((g) => card(g, false, true))}
              </>
            )}
          </>
        ) : (
          <>
            {used.isPending && <p className="text-[13px] text-text-muted">불러오는 중…</p>}
            {used.isError && <p className="text-[13px] text-danger">불러오지 못했어요</p>}
            {used.data && usedRows.length === 0 && <EmptyState title="사용한 기프티콘이 없어요" />}
            {usedRows.map((g) => (
              <GifticonCard
                key={g.id}
                brand={g.brand}
                name={g.name}
                until={`${g.usedAt ? monthDay(kstDate(g.usedAt)) : ''} 사용`}
                dday="사용함"
                soon={false}
                faded
                thumbName={g.thumbName}
                onOpen={() => go(`/gifticons/${g.id}`)}
              />
            ))}
            {used.hasNextPage && (
              <button type="button" className="min-h-11 text-[14px] font-medium text-accent" onClick={() => void used.fetchNextPage()}>더 보기</button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// ── 크게 보기(E5)와 사용 완료(E6) ──

function findUsed(id: string): SyncGifticon | undefined {
  const pages = queryClient.getQueryData<{ pages: { rows: SyncGifticon[] }[] }>(USED_GIFTICONS_KEY)?.pages ?? [];
  for (const p of pages) for (const r of p.rows) if (r.id === id) return r;
  return undefined;
}

/** 댓글: 금액권 잔액처럼 쓰면서 바뀌는 내용을 적어 둔다. 두 사람 모두 쓰고 지울 수 있다. */
function Comments({ list, onAdd, onDelete }: { list: GifticonComment[]; onAdd: (text: string) => void; onDelete: (c: GifticonComment) => void }) {
  const people = usePeople();
  const now = useNow();
  const [text, setText] = useState('');
  const submit = () => {
    const t = text.trim();
    if (!t) return;
    onAdd(t);
    setText('');
  };
  return (
    <section aria-label="댓글" className="flex w-full flex-col gap-(--space-8)">
      <SectionLabel>댓글{list.length > 0 ? ` ${list.length}` : ''}</SectionLabel>
      {list.map((c) => (
        <div key={c.id} className="flex items-start gap-(--space-8) rounded-md bg-surface-sunken py-(--space-8) pr-(--space-4) pl-(--space-12)">
          <div className="flex min-w-0 flex-1 flex-col leading-[1.45]">
            <span className="text-[12px] text-text-muted">
              <b style={{ color: people.color(c.by) }}>{people.name(c.by)}</b> · {ago(c.at, now)}
            </span>
            <span className="text-[15px] break-words whitespace-pre-wrap">{c.text}</span>
          </div>
          <button type="button" aria-label="댓글 삭제" onClick={() => onDelete(c)} className="flex size-9 shrink-0 items-center justify-center text-text-muted">
            <X size={16} aria-hidden />
          </button>
        </div>
      ))}
      <form
        className="flex gap-(--space-8)"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={300}
          enterKeyHint="send"
          placeholder="예: 5,000원 쓰고 15,000원 남음"
          aria-label="댓글 쓰기"
          className="h-12 min-w-0 flex-1 rounded-md border border-border bg-surface-sunken px-(--space-12) text-[16px] outline-none focus:border-accent"
        />
        <button type="submit" disabled={!text.trim()} className="h-12 shrink-0 rounded-md bg-accent px-(--space-16) text-[15px] font-bold text-on-accent disabled:opacity-40">
          등록
        </button>
      </form>
    </section>
  );
}

export function GifticonViewScreen({ id }: { id: string }) {
  const data = useData();
  const people = usePeople();
  const local = data.gifticons[id];
  const [snapshot, setSnapshot] = useState<SyncGifticon | undefined>(() => local ?? findUsed(id));
  useEffect(() => {
    if (local) setSnapshot(local);
  }, [local]);
  const g = local ?? snapshot;
  const [justUsed, setJustUsed] = useState(false);
  const usedNow = justUsed || g?.usedAt != null;
  const [view, setView] = useState<'barcode' | 'photo'>('barcode');
  const [svg, setSvg] = useState<string | null | 'loading'>('loading');
  const [awake, setAwake] = useState(false);
  const [menu, setMenu] = useState(false);
  const [edit, setEdit] = useState(false);
  const today = todayKST(useNow());

  useEffect(() => keepScreenOn(setAwake), []);
  useEffect(() => {
    let alive = true;
    if (!g?.barcodeValue) {
      setSvg(null);
      return;
    }
    void renderBarcode(g.barcodeValue, g.barcodeFormat).then((s) => alive && setSvg(s), () => alive && setSvg(null));
    return () => {
      alive = false;
    };
  }, [g?.barcodeValue, g?.barcodeFormat]);

  if (!g) {
    return (
      <div className="flex min-h-full flex-col">
        <BackBar onBack={() => goBack('/gifticons')} />
        <div className="p-(--space-16)"><EmptyState title="삭제된 기프티콘이에요" hint="휴지통에서 복원할 수 있어요" /></div>
      </div>
    );
  }

  const canDraw = svg !== null;
  const showPhoto = view === 'photo' || !canDraw;
  const dd = gifticonDday(g.expiresOn, today);
  const soon = diffDays(g.expiresOn, today) <= 7;

  return (
    <div className="mx-auto flex min-h-full w-full max-w-[640px] flex-col bg-surface">
      <BackBar
        onBack={() => goBack('/gifticons')}
        onMenu={() => setMenu(true)}
        right={
          awake ? (
            <span className="flex items-center gap-(--space-4) rounded-full bg-accent-soft px-(--space-12) py-(--space-4) text-[12px] font-bold text-accent">
              <Sun size={14} aria-hidden /> 화면 켜짐 유지 중
            </span>
          ) : undefined
        }
      />
      <div className="flex flex-1 flex-col items-center gap-(--space-16) px-(--space-20) pb-(--space-16)">
        {canDraw && (
          <div className="flex gap-(--space-8)">
            <Chip active={view === 'barcode'} onClick={() => setView('barcode')}>바코드</Chip>
            <Chip active={view === 'photo'} onClick={() => setView('photo')}>원본 사진</Chip>
          </div>
        )}
        <div className="flex w-full flex-col items-center gap-(--space-12) rounded-lg border border-border bg-white p-(--space-20)">
          {showPhoto ? (
            g.imageName ? (
              <img src={`/files/${g.imageName}`} alt={`${g.name} 원본 사진`} className="max-h-[60vh] w-full rounded-sm object-contain" />
            ) : (
              <p className="py-(--space-24) text-text-muted">사진이 없어요</p>
            )
          ) : svg === 'loading' ? (
            <div className="h-[120px]" />
          ) : (
            <>
              <div
                className={g.barcodeFormat === 'qr_code' ? 'aspect-square w-[60%] [&>svg]:size-full' : 'h-[120px] w-full [&>svg]:size-full'}
                dangerouslySetInnerHTML={{ __html: svg ?? '' }}
              />
              <p className="font-mono text-[18px] font-medium tracking-[0.12em] text-black">{groupDigits(g.barcodeValue ?? '')}</p>
              <p className="text-[12px] text-text-muted">{FORMAT_LABEL[(g.barcodeFormat ?? 'code_128') as BarcodeFormat]}</p>
            </>
          )}
        </div>
        <div className="flex flex-col items-center gap-[2px] text-center">
          <p className="text-[13px] text-text-muted">{g.brand}</p>
          <h1 className="text-[22px] font-bold leading-[1.4]">{g.name}</h1>
          <p className="flex items-center gap-(--space-8) text-[14px] text-text-muted">
            {untilLabel(g.expiresOn)}
            <span className={`rounded-full px-(--space-8) py-[1px] text-[12px] font-bold ${soon ? 'bg-warn-bg text-warn-text' : 'bg-surface-sunken text-text-muted'}`}>{dd}</span>
          </p>
          {g.memo && <p className="text-[14px] text-text-muted">메모: {g.memo}</p>}
        </div>
        {!showPhoto && (
          <p className="flex items-center gap-(--space-4) text-[12px] text-text-muted">
            <Sun size={14} aria-hidden /> 인식이 안 되면 화면 밝기를 올려주세요
          </p>
        )}
        <Comments
          list={g.comments ?? []}
          onAdd={(text) => {
            const c: GifticonComment = { id: newId(), by: people.me?.id ?? '', at: Date.now(), text };
            const before = g.comments ?? [];
            // 사용함 목록의 기프티콘은 기기 목록에 없어서 화면의 사본을 직접 고친다.
            if (!local) setSnapshot({ ...g, comments: [...before, c] });
            void addGifticonComment(g.id, c).then((ok) => {
              if (local) return;
              if (!ok) setSnapshot((s) => (s ? { ...s, comments: (s.comments ?? []).filter((x) => x.id !== c.id) } : s));
              else void queryClient.invalidateQueries({ queryKey: USED_GIFTICONS_KEY });
            });
          }}
          onDelete={(c) => {
            if (!local) setSnapshot({ ...g, comments: (g.comments ?? []).filter((x) => x.id !== c.id) });
            void deleteGifticonComment(g.id, c.id).then((ok) => {
              if (local) return;
              if (!ok) setSnapshot((s) => (s ? { ...s, comments: [...(s.comments ?? []), c].sort((a, b) => a.at - b.at) } : s));
              else void queryClient.invalidateQueries({ queryKey: USED_GIFTICONS_KEY });
            });
          }}
        />
        <div className="flex-1" />
        {usedNow ? (
          <button
            type="button"
            onClick={() => {
              if (justUsed) return;
              void unuseGifticon(g.id).then((ok) => ok && goBack('/gifticons'));
            }}
            className="min-h-[52px] w-full rounded-md bg-surface-sunken text-[17px] font-bold text-text-muted"
          >
            {justUsed ? '사용 완료됨' : '사용 취소'}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              setJustUsed(true);
              void markGifticonUsed(g.id, () => setJustUsed(false)).then((ok) => !ok && setJustUsed(false));
            }}
            className="min-h-[52px] w-full rounded-md bg-accent text-[17px] font-bold text-on-accent"
          >
            사용 완료
          </button>
        )}
        <p className="text-[12px] text-text-muted">등록: {people.name(g.createdBy)} · {monthDay(kstDate(g.createdAt))}</p>
      </div>
      <ActionSheet
        open={menu}
        onClose={() => setMenu(false)}
        actions={[
          { label: '정보 고치기', run: () => setEdit(true) },
          {
            label: '삭제', danger: true, run: () => {
              if (!confirm('이 기프티콘을 삭제할까요? 30일 동안 휴지통에 있어요.')) return;
              void deleteGifticon(g.id);
              void queryClient.invalidateQueries({ queryKey: USED_GIFTICONS_KEY });
              goBack('/gifticons');
            },
          },
        ]}
      />
      {edit && <GifticonEditSheet g={g} onClose={() => setEdit(false)} onSaved={(next) => setSnapshot({ ...g, ...next })} />}
    </div>
  );
}

function GifticonEditSheet({ g, onClose, onSaved }: { g: SyncGifticon; onClose: () => void; onSaved: (next: Partial<SyncGifticon>) => void }) {
  const [name, setName] = useState(g.name);
  const [brand, setBrand] = useState(g.brand);
  const [expiresOn, setExpiresOn] = useState(g.expiresOn);
  const [memo, setMemo] = useState(g.memo ?? '');
  const [barcode, setBarcode] = useState(g.barcodeValue ?? '');
  const ok = name.trim() && brand.trim() && isDateString(expiresOn);
  return (
    <BottomSheet open onClose={onClose} title="기프티콘 정보 고치기">
      <Field label="이름"><input value={name} onChange={(e) => setName(e.target.value)} className={INPUT} /></Field>
      <Field label="브랜드"><input value={brand} onChange={(e) => setBrand(e.target.value)} className={INPUT} /></Field>
      <Field label="유효기간"><input type="date" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} className={INPUT} /></Field>
      <Field label="바코드 번호"><input value={barcode} onChange={(e) => setBarcode(e.target.value)} inputMode="numeric" className={INPUT} /></Field>
      <Field label="메모"><input value={memo} onChange={(e) => setMemo(e.target.value)} className={INPUT} /></Field>
      <button
        type="button"
        disabled={!ok}
        onClick={() => {
          const v = barcode.replace(/\s+/g, '') || null;
          const fields = {
            name: name.trim(), brand: brand.trim(), expiresOn, memo: memo.trim() || null, barcodeValue: v,
            ...(v && v !== g.barcodeValue && !g.barcodeFormat ? { barcodeFormat: 'code_128' } : {}),
          };
          void editGifticon(g.id, fields);
          onSaved(fields);
          onClose();
        }}
        className="mt-(--space-8) min-h-12 rounded-md bg-accent text-[16px] font-bold text-on-accent disabled:opacity-40"
      >
        저장
      </button>
    </BottomSheet>
  );
}

// ── 등록(E2, E3, E4) ──

const INPUT = 'min-h-12 w-full rounded-md border border-border bg-bg px-(--space-16) text-[16px] outline-none focus:border-accent focus:border-[1.5px]';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-(--space-8)">
      <span className="text-[13px] text-text-muted">{label}</span>
      {children}
    </label>
  );
}

interface GifticonDraft {
  barcodeValue: string;
  barcodeFormat: BarcodeFormat | null;
  name: string;
  brand: string;
  expiresOn: string;
  memo: string;
}

const EMPTY: GifticonDraft = { barcodeValue: '', barcodeFormat: null, name: '', brand: '', expiresOn: '', memo: '' };

/** 고른 사진과 줄인 이미지는 저장소에 못 넣으므로 모듈 안에 둔다(폴드로 화면이 다시 그려져도 남는다). */
/** 사진을 고른 순번. 늦게 끝난 앞 사진의 결과를 버리는 데 쓴다. */
let pickTurn = 0;
let picked: { fileName: string; image: Blob; thumb: Blob; width: number; height: number; preview: string; status: 'detecting' | 'found' | 'missing'; expiry: 'reading' | 'found' | 'missing'; expiryDate?: string } | null = null;

export function NewGifticonScreen() {
  const [draft, setDraft] = useDraft<GifticonDraft>('gifticon:new', EMPTY);
  const [photo, setPhoto] = useState(picked);
  const [busy, setBusy] = useState(false);
  const [brandFocus, setBrandFocus] = useState(false);
  const [zoom, setZoom] = useState(false);
  const brands = useBrands();
  const gallery = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const set = (p: Partial<GifticonDraft>) => setDraft((d) => ({ ...d, ...p }));
  const setPicked = (next: typeof picked) => {
    picked = next;
    setPhoto(next);
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    // 바코드를 찾는 동안 사진을 다시 고르거나 화면을 나가면, 늦게 끝난 앞의 결과는 버린다.
    const turn = ++pickTurn;
    try {
      const imgs = await makeImages(file);
      if (turn !== pickTurn) return;
      if (picked) URL.revokeObjectURL(picked.preview);
      // 미리보기는 줄인 본 사진으로 크게 보여준다(보면서 이름과 유효기간을 적을 수 있게).
      setPicked({ fileName: file.name, ...imgs, preview: URL.createObjectURL(imgs.image), status: 'detecting', expiry: 'reading' });
      // 줄이기 전 원본으로 찾는다.
      const found = await detectBarcode(file).catch(() => null);
      if (turn !== pickTurn) return;
      if (found) set({ barcodeValue: found.value, barcodeFormat: found.format });
      setPicked(picked ? { ...picked, status: found ? 'found' : 'missing' } : null);
      // 유효기간 읽기(글자 인식). 틀릴 수 있으므로 비어 있을 때만 채우고, 확인하라고 알린다.
      const date = await readExpiryDate(imgs.image);
      if (turn !== pickTurn) return;
      if (date) setDraft((d) => (d.expiresOn ? d : { ...d, expiresOn: date }));
      setPicked(picked ? { ...picked, expiry: date ? 'found' : 'missing', ...(date ? { expiryDate: date } : {}) } : null);
    } catch {
      toast('사진을 열지 못했어요. 다른 사진을 골라 주세요');
    }
  };

  const leave = () => {
    pickTurn++;
    stopOcr();
    if (picked) URL.revokeObjectURL(picked.preview);
    picked = null;
    clearDraft('gifticon:new');
    goBack('/gifticons');
  };

  const valid = !!photo && draft.name.trim() && draft.brand.trim() && isDateString(draft.expiresOn);
  const save = async () => {
    if (!photo) return toast('사진을 먼저 골라 주세요');
    if (!draft.name.trim() || !draft.brand.trim() || !isDateString(draft.expiresOn)) return toast('이름, 브랜드, 유효기간을 넣어 주세요');
    const value = draft.barcodeValue.replace(/\s+/g, '');
    setBusy(true);
    try {
      if (value && (await barcodeExists(value)) && !confirm('같은 바코드 번호의 기프티콘이 이미 있어요. 그래도 등록할까요?')) return;
      await createGifticon({
        name: draft.name, brand: draft.brand, expiresOn: draft.expiresOn, memo: draft.memo,
        barcodeValue: value || null, barcodeFormat: value ? draft.barcodeFormat ?? 'code_128' : null,
        image: photo.image, thumb: photo.thumb,
      });
      void queryClient.invalidateQueries({ queryKey: ['brands'] });
      leave();
    } catch {
      toast('저장하지 못했어요');
    } finally {
      setBusy(false);
    }
  };

  const suggestions = useMemo(() => {
    const q = draft.brand.trim();
    if (!q || !brands.data) return [];
    return searchBrands(q, brands.data, 5);
  }, [draft.brand, brands.data]);
  const showSuggest = brandFocus && draft.brand.trim().length > 0;

  return (
    <div className="mx-auto flex min-h-full w-full max-w-[640px] flex-col">
      <EditBar title="기프티콘 등록" onCancel={leave} onSave={() => void save()} saveDisabled={!valid || busy} saveLabel={busy ? '저장 중' : '저장'} />
      {zoom && photo && (
        <button type="button" onClick={() => setZoom(false)} aria-label="크게 보기 닫기" className="fixed inset-0 z-50 flex items-center justify-center overflow-auto bg-black/90 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
          <img src={photo.preview} alt="고른 기프티콘 사진" className="max-h-full w-full object-contain" />
        </button>
      )}
      <input ref={gallery} type="file" accept="image/*" hidden onChange={(e) => void onFile(e.target.files?.[0])} />
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => void onFile(e.target.files?.[0])} />
      <div className="flex flex-col gap-(--space-16) px-(--space-20) pb-(--space-24)">
        {photo ? (
          // 아래 칸을 채우는 동안에도 사진이 보이도록 위에 붙여 둔다. 누르면 화면 가득 보인다.
          <div className="sticky top-[env(safe-area-inset-top)] z-20 -mx-(--space-20) flex flex-col gap-(--space-4) bg-bg px-(--space-20) pb-(--space-8)">
            <button type="button" onClick={() => setZoom(true)} aria-label="사진 크게 보기" className="overflow-hidden rounded-md bg-surface-sunken">
              <img src={photo.preview} alt="고른 기프티콘 사진" className="mx-auto max-h-[34vh] w-full object-contain" />
            </button>
            <div className="flex items-center justify-between">
              <span className="text-[12px] text-text-muted">사진을 누르면 크게 보여요</span>
              <button type="button" onClick={() => gallery.current?.click()} className="min-h-9 px-(--space-4) text-[14px] font-bold text-accent">다시 선택</button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-(--space-12)">
            <button type="button" onClick={() => gallery.current?.click()} className="flex min-h-28 flex-col items-center justify-center gap-(--space-8) rounded-md bg-surface-sunken text-[15px] font-medium">
              <ImagePlus size={26} strokeWidth={1.8} aria-hidden /> 사진 고르기
            </button>
            <button type="button" onClick={() => camera.current?.click()} className="flex min-h-28 flex-col items-center justify-center gap-(--space-8) rounded-md bg-surface-sunken text-[15px] font-medium">
              <Camera size={26} strokeWidth={1.8} aria-hidden /> 사진 찍기
            </button>
          </div>
        )}
        {photo?.status === 'detecting' && <p className="rounded-md bg-surface-sunken px-(--space-16) py-(--space-12) text-[14px] text-text-muted">바코드를 찾는 중…</p>}
        {photo?.status === 'found' && (
          <p className="flex items-center gap-(--space-8) rounded-md bg-accent-soft px-(--space-16) py-(--space-12) text-[14px] font-medium text-accent">
            <Check size={18} strokeWidth={2.5} aria-hidden /> 바코드를 찾았어요. 번호가 맞는지 확인해 주세요
          </p>
        )}
        {photo?.status === 'missing' && (
          <p className="rounded-md bg-warn-bg px-(--space-16) py-(--space-12) text-[14px] font-medium text-warn-text">바코드를 찾지 못했어요. 번호를 직접 입력해 주세요</p>
        )}
        {photo?.expiry === 'reading' && photo.status !== 'detecting' && (
          <p className="rounded-md bg-surface-sunken px-(--space-16) py-(--space-12) text-[14px] text-text-muted">유효기간을 읽는 중… 처음에는 조금 걸려요</p>
        )}
        {photo?.expiry === 'found' && photo.expiryDate === draft.expiresOn && (
          <p className="flex items-center gap-(--space-8) rounded-md bg-accent-soft px-(--space-16) py-(--space-12) text-[14px] font-medium text-accent">
            <Check size={18} strokeWidth={2.5} aria-hidden /> 유효기간을 채웠어요. 사진과 맞는지 꼭 확인해 주세요
          </p>
        )}
        {photo?.expiry === 'missing' && <p className="px-(--space-4) text-[13px] text-text-muted">유효기간은 읽지 못했어요. 사진을 보고 직접 넣어 주세요</p>}
        <Field label="바코드 번호">
          <span className="relative flex items-center">
            <input
              value={draft.barcodeValue}
              onChange={(e) => set({ barcodeValue: e.target.value })}
              inputMode="numeric"
              placeholder="없으면 비워 두세요"
              className={`${INPUT} pr-28`}
            />
            <span className="pointer-events-none absolute right-(--space-16) flex items-center gap-(--space-4) text-[12px] text-text-muted">
              <ScanBarcode size={18} aria-hidden /> {draft.barcodeFormat ? FORMAT_LABEL[draft.barcodeFormat] : ''}
            </span>
          </span>
        </Field>
        <Field label="이름">
          <input value={draft.name} onChange={(e) => set({ name: e.target.value })} placeholder="예: 아이스 아메리카노 T" className={INPUT} />
        </Field>
        <div className="relative flex flex-col gap-(--space-8)">
          <label htmlFor="brand" className="text-[13px] text-text-muted">브랜드</label>
          <input
            id="brand"
            value={draft.brand}
            onChange={(e) => set({ brand: e.target.value })}
            onFocus={() => setBrandFocus(true)}
            onBlur={() => setTimeout(() => setBrandFocus(false), 150)}
            autoComplete="off"
            role="combobox"
            aria-expanded={showSuggest}
            aria-controls="brand-list"
            placeholder="예: 스타벅스"
            className={INPUT}
          />
          {showSuggest && (
            <ul id="brand-list" role="listbox" className="absolute top-full z-10 mt-(--space-4) w-full overflow-hidden rounded-md border border-border bg-surface shadow-lg">
              {suggestions.map((b, i) => (
                <li key={b.id} role="option" aria-selected={i === 0}>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      set({ brand: b.name });
                      setBrandFocus(false);
                    }}
                    className={`flex min-h-12 w-full items-center justify-between px-(--space-16) text-left text-[16px] ${i === 0 ? 'bg-accent-soft' : ''}`}
                  >
                    <Highlight text={b.name} q={draft.brand.trim()} />
                    {b.lastUsedAt && <span className="rounded-full bg-surface px-(--space-8) py-[2px] text-[11px] text-text-muted">최근 사용</span>}
                  </button>
                </li>
              ))}
              <li role="option" aria-selected={false}>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setBrandFocus(false)}
                  className="flex min-h-12 w-full items-center px-(--space-16) text-left text-[15px] text-text-muted"
                >
                  "{draft.brand.trim()}" 그대로 사용
                </button>
              </li>
            </ul>
          )}
        </div>
        <Field label="유효기간">
          <span className="relative flex items-center">
            <input type="date" value={draft.expiresOn} onChange={(e) => set({ expiresOn: e.target.value })} className={`${INPUT} pr-12 [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-0 [&::-webkit-calendar-picker-indicator]:size-full [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-0`} />
            <Calendar size={18} aria-hidden className="pointer-events-none absolute right-(--space-16) text-text-muted" />
          </span>
        </Field>
        <Field label="메모">
          <input value={draft.memo} onChange={(e) => set({ memo: e.target.value })} placeholder="선택 사항" className={INPUT} />
        </Field>
      </div>
    </div>
  );
}

/** 입력한 글자와 같은 부분을 강조(E4). 초성 검색이면 그대로 둔다. */
function Highlight({ text, q }: { text: string; q: string }) {
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (!q || i < 0) return <span>{text}</span>;
  return (
    <span>
      {text.slice(0, i)}
      <b className="text-accent">{text.slice(i, i + q.length)}</b>
      {text.slice(i + q.length)}
    </span>
  );
}
