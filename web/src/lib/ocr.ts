// 기프티콘 사진에서 유효기간 읽기(글자 인식). 폰 안에서만 돌고, 사진은 어디에도 보내지 않는다.
// 인식 프로그램(약 4MB)은 이 기능을 처음 쓸 때 우리 서버에서 한 번만 받는다(vite.config.ts의 ocrAssets가 /ocr/<버전>/에 넣는다).
import { findExpiryDate, todayKST } from '@memo/shared';
import type { Worker } from 'tesseract.js';

declare const __OCR_VERSION__: string;
const BASE = `/ocr/${__OCR_VERSION__}`;
const TIMEOUT_MS = 45_000;

let pending: Promise<Worker> | null = null;

function getWorker(): Promise<Worker> {
  if (!pending) {
    const made = (async () => {
      const { createWorker } = await import('tesseract.js');
      return createWorker('kor', 1, {
        workerPath: `${BASE}/worker.min.js`,
        corePath: BASE,
        langPath: BASE,
        // 보안 설정(CSP)이 blob 스크립트를 막으므로 같은 서버의 파일로 바로 띄운다.
        workerBlobURL: false,
      });
    })();
    pending = made;
    made.catch(() => {
      if (pending === made) pending = null;
    });
  }
  return pending;
}

/** 사진에서 유효기간을 찾는다. 못 찾거나 실패하면 null. */
export async function readExpiryDate(image: Blob): Promise<string | null> {
  const run = (async () => {
    const worker = await getWorker();
    const { data } = await worker.recognize(image);
    return findExpiryDate(data.text, todayKST(Date.now()));
  })();
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), TIMEOUT_MS));
  return Promise.race([run.catch(() => null), timeout]);
}

/** 인식기를 내려 메모리를 돌려준다(등록 화면을 나갈 때). */
export function stopOcr(): void {
  const cur = pending;
  pending = null;
  void cur?.then((w) => w.terminate()).catch(() => {});
}
