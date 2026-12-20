// 起動・ルーティング・操作。状態の変更は logic.js の純関数を通し、毎回 save する。
import * as L from './logic.js';
import { QUEST_BY_ID, BADGES } from './quests.js';
import { load, save, backupCurrent, KEY, BACKUP_KEY } from './store.js';
import { performExport, buildExportText, parseImport, downloadText, exportFileName } from './exporter.js';
import * as V from './ui.js';

const storage = window.localStorage;
// 動作確認用: localhost でのみ ?now=2026-12-20T03:59 で時計をずらせる（公開版では無効）
const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);
const offset = (() => { if (!isLocal) return 0; const p = new URLSearchParams(location.search).get('now'); const t = p ? Date.parse(p) : NaN; return Number.isFinite(t) ? t - Date.now() : 0; })();
const now = () => new Date(Date.now() + offset);

const $app = document.getElementById('app');
const $hud = document.getElementById('hud');
const $modal = document.getElementById('modal-root');
const $toasts = document.getElementById('toasts');

let state = null, stats = null, today = null, blocked = false;
const ui = { calMonth: null, selDay: null, yOpen: false, justDone: null, dump: null };
let lastPct = null;
let pendingConfirm = null;
const modalQueue = [];

// ---------- 保存・再計算 ----------
function persist() {
  if (!save(storage, state)) toast('⚠️ 保存できませんでした。空き容量を確認してください');
}
function recompute() {
  stats = L.computeStats(state, today);
  const a = L.applyAwards(state, stats, today);
  state = a.state;
  return a.events;
}
function refresh() {
  const e = L.ensureDays(state, now());
  state = e.state;
  if (today !== e.today) { ui.selDay = null; ui.calMonth = null; }
  today = e.today;
  const events = recompute();
  persist();
  render();
  handleEvents(events);
}
// FR-07b: 操作の前に論理日付を確認。変わっていたら記録せず画面を更新
function dateChanged() {
  if (L.logicalDate(now()) !== today) {
    refresh();
    toast('🌅 日付が変わったので、新しいクエストに更新しました');
    return true;
  }
  return false;
}

// ---------- 描画 ----------
function route() { const r = (location.hash || '#/home').replace('#/', ''); return ['home', 'history', 'achievements', 'settings'].includes(r) ? r : 'home'; }
function render() {
  if (blocked) return;
  document.body.classList.toggle('reduce-motion', !!state.settings.reduceMotion);
  $hud.innerHTML = V.hud(state, stats);
  const bar = $hud.querySelector('.xpbar > i');
  const pct = Number(bar.dataset.pct);
  if (lastPct === null || state.settings.reduceMotion) bar.style.width = pct + '%';
  else { bar.style.width = lastPct + '%'; requestAnimationFrame(() => requestAnimationFrame(() => { bar.style.width = pct + '%'; })); }
  lastPct = pct;
  const r = route();
  const ctx = { state, stats, today, now: now(), ui, showBanner: L.shouldShowBackupBanner(state, today) };
  $app.innerHTML = r === 'history' ? V.history(ctx) : r === 'achievements' ? V.achievements(ctx) : r === 'settings' ? V.settings(ctx) : V.home(ctx);
  document.querySelectorAll('.tab').forEach((a) => {
    const on = a.dataset.tab === r;
    a.classList.toggle('on', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  ui.justDone = null;
}

// ---------- トースト・モーダル ----------
function toast(msg, opt = {}) {
  const el = document.createElement('div');
  el.className = 'toast ' + (opt.cls || '');
  el.innerHTML = `<span>${V.esc(msg)}</span>${opt.undo ? '<button class="t-undo">取り消す</button>' : ''}`;
  if (opt.undo) el.querySelector('.t-undo').addEventListener('click', () => { el.remove(); opt.undo(); });
  $toasts.append(el);
  // 4件を超えたら古いものから消す。ただし取り消しボタン付きは後回し
  while ($toasts.children.length > 4) {
    const old = [...$toasts.children].find((c) => !c.querySelector('.t-undo')) || $toasts.firstChild;
    old.remove();
  }
  setTimeout(() => el.remove(), opt.ms || (opt.undo ? 5000 : 3000));
}
function showModal(html) {
  if ($modal.innerHTML) { modalQueue.push(html); return; }
  $modal.innerHTML = html;
  const b = $modal.querySelector('.btn.primary, .btn.danger, .btn');
  if (b) b.focus();
}
function closeModal() {
  $modal.innerHTML = '';
  pendingConfirm = null;
  if (modalQueue.length) showModal(modalQueue.shift());
}
function confirmBox(title, body, okLabel, onYes, danger) {
  showModal(V.confirmModal(title, body, okLabel, danger));
  pendingConfirm = onYes;
}
function handleEvents(events) {
  for (const ev of events) {
    if (ev.type === 'levelup') showModal(V.levelUpModal(ev));
    if (ev.type === 'badge') {
      const b = BADGES.find((x) => x.id === ev.id);
      if (b) toast(`${b.icon} バッジ「${b.name}」を獲得！`, { cls: 'badge-toast', ms: 4000 });
    }
  }
}

// ---------- 操作 ----------
function doComplete(date, qid) {
  if (dateChanged()) return;
  const before = stats.totalXp;
  const r = L.complete(state, date, qid, now());
  if (!r.ok) { toast(r.reason); return; }
  state = r.state;
  const events = recompute();
  persist();
  ui.justDone = qid;
  render();
  const q = QUEST_BY_ID.get(qid);
  toast(`+${stats.totalXp - before} XP 「${q ? q.title : ''}」クリア！`, { undo: () => doUndo(date, qid, true) });
  handleEvents(events);
}
function doUndo(date, qid, fromToast) {
  if (dateChanged()) return;
  const r = L.undo(state, date, qid, now());
  if (!r.ok) { if (!fromToast) toast(r.reason); return; }
  state = r.state;
  recompute();
  persist();
  render();
  toast('↩️ 完了を取り消しました');
}
function doReroll(slot) {
  if (dateChanged()) return;
  const day = state.days[today];
  const q = QUEST_BY_ID.get(day.picks[slot]);
  confirmBox('クエストを入れ替えますか？', `「${V.esc(q ? q.title : '')}」を別のクエストに入れ替えます。<br>入れ替えは<b>1日1回</b>だけで、元には戻せません。`, '入れ替える', () => {
    if (dateChanged()) return;
    const r = L.reroll(state, today, slot, now());
    if (!r.ok) { toast(r.reason); return; }
    state = r.state;
    recompute();
    persist();
    const nq = QUEST_BY_ID.get(r.state.days[today].picks[slot]);
    ui.justDone = nq ? nq.id : null;
    render();
    toast(`🎲 「${nq ? nq.title : ''}」に入れ替えました`);
  });
}
// 埋め込み表示（プレビュー等の iframe）では共有・ダウンロードが無効なので、本文表示に切り替える
const framed = (() => { try { return window.self !== window.top; } catch (e) { return true; } })();
function doRerollBoss() {
  if (dateChanged()) return;
  const q = QUEST_BY_ID.get(state.days[today].boss);
  confirmBox('ボスを入れ替えますか？', `「${V.esc(q ? q.title : '')}」を別のボスに入れ替えます。<br>ボスの入れ替えは<b>1日1回</b>だけで、元には戻せません。`, '入れ替える', () => {
    if (dateChanged()) return;
    const r = L.rerollBoss(state, today, now());
    if (!r.ok) { toast(r.reason); return; }
    state = r.state;
    recompute();
    persist();
    const nq = QUEST_BY_ID.get(state.days[today].boss);
    ui.justDone = nq ? nq.id : null;
    render();
    toast(`🎲 ボス「${nq ? nq.title : ''}」が現れた！`);
  });
}
async function doExport() {
  const r = await performExport(state, now(), framed ? { nav: null, File: null, download: () => { throw new Error('framed'); } } : {});
  if (r.status === 'shared' || r.status === 'downloaded') {
    state = { ...state, meta: { ...state.meta, lastExportedAt: now().toISOString() } };
    persist();
    render();
    toast(r.status === 'shared' ? '💾 書き出しました' : `💾 ${r.fileName} を保存しました`);
  } else if (r.status === 'failed') {
    ui.dump = r.text; render();
    toast('保存できなかったので中身を表示しました。コピーして保存してください');
  }
}
function doImport(file) {
  const reader = new FileReader();
  reader.onload = () => {
    const r = parseImport(String(reader.result));
    if (!r.ok) { toast('⚠️ 読み込めません: ' + r.error, { ms: 5000 }); return; }
    const n = Object.keys(r.state.days).length;
    confirmBox('データを読み込みますか？', `今のデータを<b>置き換え</b>ます（${n}日分の記録）。<br>念のため、今のデータは端末内に退避してから置き換えます。`, '置き換える', () => {
      backupCurrent(storage);
      state = r.state;
      lastPct = null;
      refresh();
      toast('📂 読み込みました');
    }, true);
  };
  reader.onerror = () => toast('⚠️ ファイルを読めませんでした');
  reader.readAsText(file);
}
function doReset() {
  confirmBox('すべてのデータを消しますか？', '記録・レベル・称号・バッジがすべて消えます。<b>元に戻せません。</b>', '次へ', () => {
    setTimeout(() => confirmBox('本当に消しますか？', '書き出していないデータは復元できません。', 'すべて消す', () => {
      try { storage.removeItem(KEY); storage.removeItem(BACKUP_KEY); } catch (e) { /* 次の保存で上書き */ }
      state = L.newState(L.logicalDate(now()));
      state.meta.introSeen = true;
      lastPct = null;
      ui.dump = null;
      refresh();
      location.hash = '#/home';
      toast('🗑 データを消しました');
    }, true), 0);
  }, true);
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  switch (act) {
    case 'done': doComplete(el.dataset.date, el.dataset.qid); break;
    case 'undo': doUndo(el.dataset.date, el.dataset.qid); break;
    case 'reroll': doReroll(Number(el.dataset.slot)); break;
    case 'reroll-boss': doRerollBoss(); break;
    case 'goto-settings': location.hash = '#/settings'; break;
    case 'dismiss-banner': state = { ...state, meta: { ...state.meta, bannerDismissedOn: today } }; persist(); render(); break;
    case 'cal-prev': case 'cal-next': {
      const [y, m] = (ui.calMonth || today.slice(0, 7)).split('-').map(Number);
      const d = new Date(y, m - 1 + (act === 'cal-next' ? 1 : -1), 1);
      ui.calMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      ui.selDay = null; render(); break;
    }
    case 'sel-day': ui.selDay = ui.selDay === el.dataset.date ? null : el.dataset.date; render(); break;
    case 'export': doExport(); break;
    case 'dump': ui.dump = ui.dump ? null : buildExportText(state, now()); render(); break;
    case 'copy-dump': {
      const text = ui.dump || '';
      const done = () => toast('📋 コピーしました。メモ等に貼り付けて保存してください');
      const fallback = () => { const t = document.querySelector('textarea.dump'); if (t) { t.focus(); t.select(); } toast('全選択しました。長押しでコピーしてください'); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback); else fallback();
      break;
    }
    case 'intro': showModal(V.introModal()); break;
    case 'close-intro':
      state = { ...state, meta: { ...state.meta, introSeen: true } }; persist(); closeModal(); break;
    case 'close-modal': if (e.target === el || el.tagName === 'BUTTON') closeModal(); break;
    case 'confirm-yes': { const f = pendingConfirm; closeModal(); if (f) f(); break; }
    case 'confirm-no': closeModal(); break;
    case 'reset': doReset(); break;
    case 'err-download': { const t = document.querySelector('textarea.dump'); if (t) downloadText('daily-quest_rescue.json', t.value); break; }
    default: break;
  }
});
document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset.act === 'reduce-motion') {
    state = { ...state, settings: { ...state.settings, reduceMotion: el.checked } }; persist(); render();
  }
  if (el.dataset.act === 'import' && el.files && el.files[0]) { doImport(el.files[0]); el.value = ''; }
});
document.addEventListener('toggle', (e) => { if (e.target.matches && e.target.matches('details.yday')) ui.yOpen = e.target.open; }, true);
window.addEventListener('hashchange', () => { if (!blocked) { render(); window.scrollTo(0, 0); } });
document.addEventListener('visibilitychange', () => { if (!blocked && document.visibilityState === 'visible' && L.logicalDate(now()) !== today) refresh(); });
setInterval(() => {
  if (blocked || document.visibilityState !== 'visible') return;
  if (L.logicalDate(now()) !== today) { refresh(); return; }
  const el = document.getElementById('deadline-left');
  if (el) el.textContent = V.remainText(L.dayEnd(today) - now());
}, 30000);

// ---------- 起動 ----------
function boot() {
  const r = load(storage);
  if (r.status === 'corrupt' || r.status === 'newer') {
    blocked = true;
    $hud.innerHTML = '';
    $app.innerHTML = V.errorPage(r.error, r.raw);
    return;
  }
  state = r.status === 'ok' ? r.state : L.newState(L.logicalDate(now()));
  refresh();
  if (!state.meta.introSeen) showModal(V.introModal());
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}
boot();
