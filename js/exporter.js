// 書き出し・読み込み（FR-15）。外部への自動送信はしない（共有シート／ダウンロードはボタン操作時のみ）。
import { validateState } from './store.js';

const pad = (n) => String(n).padStart(2, '0');
export function exportFileName(now) {
  return `daily-quest_${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.json`;
}

export function buildExportText(state, now) {
  const data = { ...state, meta: { ...state.meta, lastExportedAt: now.toISOString() }, exportedAt: now.toISOString() };
  return JSON.stringify(data, null, 2);
}

export function downloadText(fileName, text, doc = globalThis.document) {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = doc.createElement('a');
  a.href = url; a.download = fileName; a.style.display = 'none';
  doc.body.append(a);
  a.click();
  setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 1000);
}

// 共有シート → 未対応・失敗時ダウンロード → それも失敗なら 'failed'（呼び出し側が本文表示）
// 戻り値 status: 'shared' | 'downloaded' | 'cancelled' | 'failed'
export async function performExport(state, now, deps = {}) {
  const nav = 'nav' in deps ? deps.nav : globalThis.navigator;
  const FileCtor = 'File' in deps ? deps.File : globalThis.File;
  const download = deps.download || downloadText;
  const fileName = exportFileName(now);
  const text = buildExportText(state, now);
  if (nav && typeof nav.canShare === 'function' && typeof nav.share === 'function' && FileCtor) {
    try {
      const file = new FileCtor([text], fileName, { type: 'application/json' });
      if (nav.canShare({ files: [file] })) {
        await nav.share({ files: [file], title: 'デイリークエストの書き出し' });
        return { status: 'shared', fileName, text };
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return { status: 'cancelled', fileName, text };
    }
  }
  try {
    download(fileName, text);
    return { status: 'downloaded', fileName, text };
  } catch (e) {
    return { status: 'failed', fileName, text };
  }
}

// 読み込み: JSON解析 → 検証。戻り値 { ok, state?, error? }
export function parseImport(text) {
  let o;
  try { o = JSON.parse(text); } catch (e) { return { ok: false, error: 'JSONとして読めません' }; }
  const v = validateState(o);
  if (!v.ok) return { ok: false, error: v.error };
  return { ok: true, state: v.state };
}
