// 端末内保存（NFR-04, NFR-09）。localStorage の1キーに JSON で保存する。
// 壊れたデータ・新しすぎるスキーマ版は上書きせず、呼び出し側でエラー画面を出す。
import { SCHEMA_VERSION } from './logic.js';

export const KEY = 'daily-quest:v1';
export const BACKUP_KEY = 'daily-quest:backup-before-import';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isObj = (o) => o !== null && typeof o === 'object' && !Array.isArray(o);

// 形式チェックと既定値の補完。戻り値 { ok, state?, error?, newer? }
export function validateState(o) {
  if (!isObj(o)) return { ok: false, error: 'データの形式が正しくありません' };
  if (o.app !== 'daily-quest') return { ok: false, error: 'デイリークエストのデータではありません' };
  if (!Number.isInteger(o.schemaVersion) || o.schemaVersion < 1) return { ok: false, error: 'スキーマ版が不正です' };
  if (o.schemaVersion > SCHEMA_VERSION) return { ok: false, newer: true, error: 'このアプリより新しい版のデータです。アプリを更新してください' };
  if (typeof o.startDate !== 'string' || !DATE_RE.test(o.startDate)) return { ok: false, error: '開始日が不正です' };
  if (!isObj(o.days)) return { ok: false, error: '記録が不正です' };
  for (const [d, day] of Object.entries(o.days)) {
    if (!DATE_RE.test(d) || !isObj(day)) return { ok: false, error: `記録が不正です（${d}）` };
    if (!Array.isArray(day.picks) || day.picks.length > 3 || !day.picks.every((x) => typeof x === 'string')) return { ok: false, error: `出題が不正です（${d}）` };
    if (!(day.boss === null || day.boss === undefined || typeof day.boss === 'string')) return { ok: false, error: `ボスが不正です（${d}）` };
    if (!isObj(day.done) || !Object.values(day.done).every((x) => typeof x === 'string')) return { ok: false, error: `完了記録が不正です（${d}）` };
    if (!(day.reroll === null || day.reroll === undefined || isObj(day.reroll))) return { ok: false, error: `入れ替え記録が不正です（${d}）` };
    if (!(day.bossReroll === null || day.bossReroll === undefined || isObj(day.bossReroll))) return { ok: false, error: `ボス入れ替え記録が不正です（${d}）` };
  }
  const earned = isObj(o.earned) ? o.earned : {};
  const state = {
    schemaVersion: SCHEMA_VERSION,
    app: 'daily-quest',
    startDate: o.startDate,
    days: Object.fromEntries(Object.entries(o.days).map(([d, day]) => [d, {
      picks: [...day.picks], boss: day.boss ?? null, reroll: day.reroll ?? null, bossReroll: day.bossReroll ?? null, done: { ...day.done },
    }])),
    earned: { titles: isObj(earned.titles) ? { ...earned.titles } : {}, badges: isObj(earned.badges) ? { ...earned.badges } : {} },
    maxLevel: Number.isInteger(o.maxLevel) && o.maxLevel >= 1 ? o.maxLevel : 1,
    settings: { reduceMotion: !!(o.settings && o.settings.reduceMotion) },
    meta: {
      lastExportedAt: o.meta && typeof o.meta.lastExportedAt === 'string' ? o.meta.lastExportedAt : null,
      bannerDismissedOn: o.meta && typeof o.meta.bannerDismissedOn === 'string' ? o.meta.bannerDismissedOn : null,
      introSeen: !!(o.meta && o.meta.introSeen),
    },
  };
  return { ok: true, state };
}

// 戻り値 status: 'empty' | 'ok' | 'corrupt' | 'newer'。corrupt/newer のとき raw を返す（退避用）
export function load(storage) {
  let raw;
  try { raw = storage.getItem(KEY); } catch (e) { return { status: 'corrupt', raw: null, error: '保存領域を読めません' }; }
  if (raw === null || raw === undefined) return { status: 'empty' };
  let o;
  try { o = JSON.parse(raw); } catch (e) { return { status: 'corrupt', raw, error: '保存データが壊れています' }; }
  const v = validateState(o);
  if (v.ok) return { status: 'ok', state: v.state };
  return { status: v.newer ? 'newer' : 'corrupt', raw, error: v.error };
}

export function save(storage, state) {
  try { storage.setItem(KEY, JSON.stringify(state)); return true; } catch (e) { return false; }
}

export function backupCurrent(storage) {
  try {
    const raw = storage.getItem(KEY);
    if (raw !== null) storage.setItem(BACKUP_KEY, raw);
    return true;
  } catch (e) { return false; }
}
