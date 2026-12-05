// 기프티콘 바코드: 원본 사진에서 찾기, 번호로 다시 그리기, 이미지 줄이기(계획서 8.4절).
// 바코드 라이브러리는 이 파일이 처음 쓰일 때만 받는다(동적 import).

export type BarcodeFormat = 'code_128' | 'qr_code' | 'ean_13' | 'itf' | 'pdf417';
export const FORMAT_LABEL: Record<BarcodeFormat, string> = {
  code_128: 'Code128', qr_code: 'QR', ean_13: 'EAN-13', itf: 'ITF', pdf417: 'PDF417',
};
const FORMATS: BarcodeFormat[] = ['code_128', 'qr_code', 'ean_13', 'itf', 'pdf417'];

interface DetectorLike {
  detect(source: ImageBitmapSource): Promise<{ rawValue: string; format: string }[]>;
}
declare global {
  interface Window {
    BarcodeDetector?: {
      new (opts: { formats: string[] }): DetectorLike;
      getSupportedFormats(): Promise<string[]>;
    };
  }
}

/** 바코드 인식에 넘길 최대 크기. 원본이 이보다 크면 인식 속도를 위해 이만큼만 줄인다. */
const DETECT_MAX = 2400;

function canvasFrom(bitmap: ImageBitmap, max: number): HTMLCanvasElement {
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bitmap.width * scale);
  c.height = Math.round(bitmap.height * scale);
  c.getContext('2d')!.drawImage(bitmap, 0, 0, c.width, c.height);
  return c;
}

/** 사진에서 바코드를 찾는다. 못 찾으면 null. */
export async function detectBarcode(file: Blob): Promise<{ value: string; format: BarcodeFormat } | null> {
  const bitmap = await createImageBitmap(file);
  try {
    // Android Chrome: 내장 인식기
    if (window.BarcodeDetector) {
      try {
        const supported = await window.BarcodeDetector.getSupportedFormats();
        const formats = FORMATS.filter((f) => supported.includes(f));
        if (formats.length > 0) {
          const found = await new window.BarcodeDetector({ formats }).detect(bitmap);
          const hit = found.find((b) => FORMATS.includes(b.format as BarcodeFormat) && b.rawValue);
          if (hit) return { value: hit.rawValue.trim(), format: hit.format as BarcodeFormat };
        }
      } catch {
        // 내장 인식기가 실패하면 라이브러리로 다시 해 본다.
      }
    }
    // iOS Safari 등: zxing
    const zx = await import('@zxing/library');
    const map: Partial<Record<number, BarcodeFormat>> = {
      [zx.BarcodeFormat.CODE_128]: 'code_128',
      [zx.BarcodeFormat.QR_CODE]: 'qr_code',
      [zx.BarcodeFormat.EAN_13]: 'ean_13',
      [zx.BarcodeFormat.ITF]: 'itf',
      [zx.BarcodeFormat.PDF_417]: 'pdf417',
    };
    const hints = new Map<number, unknown>([
      [zx.DecodeHintType.POSSIBLE_FORMATS, Object.keys(map).map(Number)],
      [zx.DecodeHintType.TRY_HARDER, true],
    ]);
    const reader = new zx.MultiFormatReader();
    reader.setHints(hints);
    for (const max of [DETECT_MAX, 1200]) {
      try {
        const canvas = canvasFrom(bitmap, max);
        const source = new zx.HTMLCanvasElementLuminanceSource(canvas);
        const result = reader.decode(new zx.BinaryBitmap(new zx.HybridBinarizer(source)));
        const format = map[result.getBarcodeFormat()];
        if (format) return { value: result.getText().trim(), format };
      } catch {
        // 이 크기에서 못 찾음
      }
    }
    return null;
  } finally {
    bitmap.close();
  }
}

/** 번호를 SVG 문자열로 그린다. 그릴 수 없는 형식이면 null(원본 사진만 보여준다). */
export async function renderBarcode(value: string, format: string | null): Promise<string | null> {
  if (format === 'qr_code') {
    const qrcode = (await import('qrcode-generator')).default;
    const qr = qrcode(0, 'M');
    qr.addData(value);
    qr.make();
    return qr.createSvgTag({ cellSize: 8, margin: 0, scalable: true });
  }
  const jsFormat = format === 'ean_13' ? 'EAN13' : format === 'itf' ? 'ITF' : format === 'code_128' || format == null ? 'CODE128' : null;
  if (!jsFormat) return null;
  const JsBarcode = (await import('jsbarcode')).default;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  try {
    JsBarcode(svg, value.replace(/\s+/g, ''), { format: jsFormat, displayValue: false, margin: 0, height: 120, width: 2.4, background: '#ffffff', lineColor: '#000000' });
  } catch {
    return null;
  }
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.removeAttribute('style');
  return svg.outerHTML;
}

// ── 이미지 줄이기 ──

async function toJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('jpeg'))), 'image/jpeg', quality));
}

/** 본 이미지(긴 변 1600px, 500KB 이하)와 썸네일(긴 변 200px, 30KB 이하)을 만든다. 원본은 올리지 않는다. */
export async function makeImages(file: Blob): Promise<{ image: Blob; thumb: Blob; width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  try {
    const main = canvasFrom(bitmap, 1600);
    let image = await toJpeg(main, 0.85);
    for (const q of [0.75, 0.65, 0.55, 0.45, 0.35]) {
      if (image.size <= 500 * 1024) break;
      image = await toJpeg(main, q);
    }
    const small = canvasFrom(bitmap, 200);
    let thumb = await toJpeg(small, 0.75);
    for (const q of [0.6, 0.45, 0.3]) {
      if (thumb.size <= 30 * 1024) break;
      thumb = await toJpeg(small, q);
    }
    return { image, thumb, width: main.width, height: main.height };
  } finally {
    bitmap.close();
  }
}

// ── 화면 켜짐 유지(크게 보기) ──

interface WakeLockSentinelLike {
  release(): Promise<void>;
  addEventListener(type: 'release', fn: () => void): void;
}

/** 화면이 꺼지지 않게 한다. 앱이 다시 보이면 다시 건다. 지원하지 않으면 조용히 넘어간다. 해제 함수를 돌려준다. */
export function keepScreenOn(onChange: (on: boolean) => void): () => void {
  const wl = (navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<WakeLockSentinelLike> } }).wakeLock;
  if (!wl) return () => {};
  let sentinel: WakeLockSentinelLike | null = null;
  let stopped = false;
  const acquire = async () => {
    if (stopped || document.visibilityState !== 'visible') return;
    try {
      const got = await wl.request('screen');
      // 기다리는 사이 화면을 나갔으면 바로 놓는다.
      if (stopped) return void got.release().catch(() => {});
      sentinel = got;
      onChange(true);
      sentinel.addEventListener('release', () => onChange(false));
    } catch {
      onChange(false);
    }
  };
  const onVis = () => document.visibilityState === 'visible' && void acquire();
  document.addEventListener('visibilitychange', onVis);
  void acquire();
  return () => {
    stopped = true;
    document.removeEventListener('visibilitychange', onVis);
    void sentinel?.release().catch(() => {});
  };
}
