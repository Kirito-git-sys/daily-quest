// 描画（HTML文字列を返すだけ。状態は変えない）。操作は data-act 属性で main.js が受ける。
import { QUEST_BY_ID, CATEGORY_BY_ID, TITLES, BADGES } from './quests.js';
import { XP_BY_DIFF, addDays, dayEnd, parseDate, titleFor, nextTitle, xpToNext } from './logic.js';
import { hashStr } from './rng.js';

// クエストの背景イラスト（img/*.svg、FR-22）。カテゴリ／レア／ボスごとに数枚あり、クエストIDで決まった1枚を使う。
// クエストに img: 'xxx' を書けばその絵を固定で使える。新カテゴリで絵が無いときは共通の絵を使う。
export const SCENES = {
  fit: ['fit-dawn', 'fit-sea', 'fit-forest'],
  stu: ['stu-stars', 'stu-tower', 'stu-milkyway'],
  hom: ['hom-cottage', 'hom-hills', 'hom-village'],
  rare: ['rare-aurora', 'rare-nebula'],
  boss: ['boss-dragon', 'boss-volcano'],
};
export function sceneFor(q) {
  if (q.img) return q.img;
  const list = q.tier === 'boss' ? SCENES.boss : q.tier === 'rare' ? SCENES.rare : (SCENES[q.cat] || SCENES.hom);
  return list[hashStr(q.id) % list.length];
}

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DOW = ['日', '月', '火', '水', '木', '金', '土'];
export const md = (s) => { const d = parseDate(s); return `${d.getMonth() + 1}/${d.getDate()}`; };
const mdw = (s) => { const d = parseDate(s); return `${d.getMonth() + 1}/${d.getDate()}（${DOW[d.getDay()]}）`; };
const stars = (diff) => '★'.repeat(diff);

export function remainText(ms) {
  if (ms <= 0) return '締切を過ぎました';
  const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000);
  return h > 0 ? `あと${h}時間${m}分` : `あと${m}分`;
}

// ---------- HUD ----------
export function hud(state, stats) {
  const t = titleFor(state.maxLevel);
  const pct = Math.min(100, Math.round((stats.into / stats.need) * 100));
  return `
  <div class="hud-row">
    <div class="lv" aria-label="レベル${stats.level}"><div><small>Lv</small><b>${stats.level}</b></div></div>
    <div class="hud-main">
      <div class="title-name">${esc(t.name)}</div>
      <div class="xpbar" role="progressbar" aria-label="次のレベルまで" aria-valuemin="0" aria-valuemax="${stats.need}" aria-valuenow="${stats.into}"><i data-pct="${pct}"></i></div>
      <div class="xptext">${stats.into} / ${stats.need} XP ・ 次のレベルまで あと${stats.need - stats.into}</div>
    </div>
    <div class="streak" aria-label="連続${stats.currentStreak}日"><b>🔥${stats.currentStreak}</b><span>日連続</span></div>
  </div>`;
}

// ---------- カード ----------
function card(o) {
  const q = QUEST_BY_ID.get(o.qid);
  if (!q) return '';
  const cat = CATEGORY_BY_ID.get(q.cat) || { name: q.cat, icon: '❔', color: '#888' };
  const cls = ['card', q.tier === 'rare' ? 'rare' : '', q.tier === 'boss' ? 'boss' : '', o.done ? 'done' : '', o.justDone ? 'just-done' : ''].join(' ');
  const tag = q.tier === 'rare' ? '<span class="tag rare">✨レア</span>' : q.tier === 'boss' ? '<span class="tag boss">週末ボス・任意</span>' : '';
  const act = o.done
    ? `<span class="checked" aria-hidden="true">✓</span>${o.editable ? `<button class="undo-btn" data-act="undo" data-date="${o.date}" data-qid="${q.id}" aria-label="${esc(q.title)} の完了を取り消す">取り消す</button>` : ''}`
    : (o.editable ? `<button class="done-btn" data-act="done" data-date="${o.date}" data-qid="${q.id}" aria-label="${esc(q.title)} を完了にする">完了</button>` : '');
  const reroll = !o.canReroll ? ''
    : q.tier === 'boss'
      ? '<button class="reroll-btn" data-act="reroll-boss">🎲 ボスを入れ替え（あと1回）</button>'
      : `<button class="reroll-btn" data-act="reroll" data-slot="${o.slot}">🎲 入れ替え（あと1回）</button>`;
  return `
  <article class="${cls}" style="--cat:${cat.color};background-image:var(--ov),url(img/${sceneFor(q)}.svg)" data-qid="${q.id}">
    <div class="q-meta"><span class="q-cat">${cat.icon} ${esc(cat.name)}</span><span class="q-stars" aria-label="難易度${q.diff}">${stars(q.diff)}</span>${tag}<span class="q-xp">+${XP_BY_DIFF[q.diff]}XP</span>${o.late ? '<span class="late">後付け</span>' : ''}</div>
    <div class="q-title">${esc(q.title)}</div>
    ${q.detail ? `<div class="q-detail">${esc(q.detail)}</div>` : ''}
    ${reroll}
    <div class="q-act">${act}</div>
  </article>`;
}

function dayCards(state, date, opts) {
  const day = state.days[date];
  const canReroll = opts.isToday && !day.reroll;
  let html = day.picks.map((qid, slot) => card({
    qid, slot, date, done: !!day.done[qid], editable: true, justDone: opts.justDone === qid,
    canReroll: canReroll && !day.done[qid], late: !opts.isToday && day.done[qid] && day.done[qid] >= dayEnd(date).toISOString(),
  })).join('');
  if (day.boss) {
    html += card({ qid: day.boss, slot: -1, date, done: !!day.done[day.boss], editable: true, justDone: opts.justDone === day.boss, canReroll: opts.isToday && !day.bossReroll && !day.done[day.boss] });
  }
  return html;
}

// ---------- ホーム ----------
export function home(ctx) {
  const { state, stats, today, now, ui } = ctx;
  const day = state.days[today];
  const doneCount = day.picks.filter((id) => day.done[id]).length;
  const banner = ctx.showBanner
    ? `<div class="banner" role="status"><span>💾 しばらく書き出していません。データ消失に備えて書き出しを。</span><button class="go" data-act="goto-settings">書き出す</button><button class="x" data-act="dismiss-banner" aria-label="今日は閉じる">✕</button></div>`
    : '';
  const rerollNote = day.reroll ? '<p class="muted" style="font-size:13px;margin:8px 2px 0">🎲 今日の入れ替えは使用済み</p>' : '';
  const bossNote = day.bossReroll ? '<p class="muted" style="font-size:13px;margin:4px 2px 0">🎲 今日のボス入れ替えは使用済み</p>' : '';
  const all = doneCount === day.picks.length && day.picks.length > 0
    ? `<div class="allclear">👑 本日のクエスト全クリア！ +20XP ボーナス${day.boss && !day.done[day.boss] ? '<br><span style="font-size:13px;font-weight:400">余力があれば週末ボスにも挑もう</span>' : ''}</div>`
    : '';
  const y = addDays(today, -1);
  let yhtml = '';
  if (state.days[y] && y >= state.startDate) {
    const yd = state.days[y];
    const ydone = yd.picks.filter((id) => yd.done[id]).length;
    const left = yd.picks.length - ydone + (yd.boss && !yd.done[yd.boss] ? 1 : 0);
    yhtml = `
    <details class="yday" ${ui.yOpen ? 'open' : ''} data-act="toggle-y">
      <summary>昨日 ${mdw(y)} のクエスト <span class="pill ${left === 0 ? 'ok' : ''}">${ydone}/${yd.picks.length}</span></summary>
      <div class="yday-body">
        <p class="deadline">付け忘れはここで記録できます。締切 ${md(addDays(today, 1))} 4:00（<span id="deadline-left">${remainText(dayEnd(today) - now)}</span>）。入れ替えはできません。</p>
        <div class="cards">${dayCards(state, y, { isToday: false, justDone: ui.justDone })}</div>
      </div>
    </details>`;
  }
  return `
  ${banner}
  <h2>今日のクエスト <span class="note">${mdw(today)}</span></h2>
  <div class="cards">${dayCards(state, today, { isToday: true, justDone: ui.justDone })}</div>
  ${rerollNote}
  ${bossNote}
  ${all}
  ${yhtml}`;
}

// ---------- 履歴 ----------
export function history(ctx) {
  const { state, stats, today, ui } = ctx;
  const month = ui.calMonth || today.slice(0, 7);
  const [Y, M] = month.split('-').map(Number);
  const first = new Date(Y, M - 1, 1);
  const daysIn = new Date(Y, M, 0).getDate();
  const cells = [];
  for (let i = 0; i < 7; i++) cells.push(`<div class="dow ${i === 0 ? 'sun' : i === 6 ? 'sat' : ''}">${DOW[i]}</div>`);
  for (let i = 0; i < first.getDay(); i++) cells.push('<div class="day empty" aria-hidden="true"></div>');
  for (let dd = 1; dd <= daysIn; dd++) {
    const d = `${month}-${String(dd).padStart(2, '0')}`;
    const rec = state.days[d];
    const pd = stats.perDay[d];
    const cls = ['day'];
    let label = `${M}月${dd}日`;
    let inner = `<span>${dd}</span>`;
    if (d > today) cls.push('future');
    else if (!rec) cls.push('norec');
    if (rec && pd) {
      cls.push('c' + pd.count);
      inner += `<span class="marks" aria-hidden="true">${'◆'.repeat(pd.count)}${'◇'.repeat(Math.max(0, rec.picks.length - pd.count))}</span>`;
      if (pd.bossDone) inner += '<span class="bossmark" aria-hidden="true">🐉</span>';
      label += ` ${pd.count}個達成${pd.bossDone ? '・ボス討伐' : ''}`;
    }
    if (d === today) cls.push('today');
    if (d === ui.selDay) cls.push('sel');
    cells.push(rec
      ? `<button class="${cls.join(' ')}" data-act="sel-day" data-date="${d}" aria-label="${label}">${inner}</button>`
      : `<div class="${cls.join(' ')}" aria-label="${label}">${inner}</div>`);
  }
  const startMonth = state.startDate.slice(0, 7);
  const prevOk = month > startMonth;
  const nextOk = month < today.slice(0, 7);
  let detail = '';
  if (ui.selDay && state.days[ui.selDay]) {
    const day = state.days[ui.selDay];
    const ids = [...day.picks, ...(day.boss ? [day.boss] : [])];
    const pd = stats.perDay[ui.selDay];
    detail = `<div class="panel daydetail"><b>${mdw(ui.selDay)}</b> <span class="muted">${pd.xp}XP${pd.allClear ? '・全クリア' : ''}${pd.streakBonus ? '・連続ボーナス' : ''}</span>
      <ul>${ids.map((id) => { const q = QUEST_BY_ID.get(id); const ok = !!day.done[id]; return `<li class="${ok ? 'ok' : ''}"><span class="st">${ok ? '✓' : '・'}</span><span>${q ? `${(CATEGORY_BY_ID.get(q.cat) || {}).icon || ''} ${esc(q.title)}${q.detail ? '：' + esc(q.detail) : ''} <span class="muted">${stars(q.diff)}</span>` : esc(id)}</span></li>`; }).join('')}</ul>
      ${day.reroll ? '<p class="muted" style="font-size:13px;margin:8px 0 0">🎲 この日は入れ替えを使いました</p>' : ''}</div>`;
  }
  const rate = stats.rate14 === null ? '—' : Math.round(stats.rate14 * 100) + '%';
  return `
  <h2>記録</h2>
  <div class="stats">
    <div class="stat"><b>${rate}</b><span>直近14日の達成率</span></div>
    <div class="stat"><b>${stats.completions}</b><span>累計クリア</span></div>
    <div class="stat"><b>${stats.longestStreak}</b><span>最長連続（日）</span></div>
  </div>
  <div class="cal-head">
    <button class="cal-nav" data-act="cal-prev" ${prevOk ? '' : 'disabled'} aria-label="前の月">‹</button>
    <b>${Y}年${M}月</b>
    <button class="cal-nav" data-act="cal-next" ${nextOk ? '' : 'disabled'} aria-label="次の月">›</button>
  </div>
  <div class="cal">${cells.join('')}</div>
  <p class="legend">◆＝クリアした数（3個中）・🐉＝ボス討伐。日付をタップで内容を表示。</p>
  ${detail}`;
}

// ---------- 実績 ----------
export function achievements(ctx) {
  const { state } = ctx;
  const t = titleFor(state.maxLevel);
  const nt = nextTitle(state.maxLevel);
  const got = Object.keys(state.earned.badges).length;
  return `
  <div class="panel cur-title">
    <div class="crown" aria-hidden="true">👑</div>
    <div class="muted">いまの称号</div>
    <b>${esc(t.name)}</b>
    <div class="muted" style="font-size:14px;margin-top:4px">${nt ? `次の称号「${esc(nt.name)}」は Lv${nt.lv}` : 'すべての称号を獲得！'}</div>
  </div>
  <h2>バッジ <span class="note">${got} / ${BADGES.length}</span></h2>
  <div class="badges">${BADGES.map((b) => {
    const d = state.earned.badges[b.id];
    return `<div class="badge ${d ? 'got' : 'lock'}"><span class="ico" aria-hidden="true">${b.icon}</span><b>${d ? esc(b.name) : '？？？'}</b><small>${esc(b.cond)}${d ? `<br>${md(d)} 獲得` : ''}</small></div>`;
  }).join('')}</div>
  <h2>称号</h2>
  <ul class="titles">${TITLES.map((x) => {
    const own = x.lv <= state.maxLevel;
    return `<li class="${own ? '' : 'lock'} ${x.lv === t.lv ? 'now' : ''}"><span>${own ? '🏅' : '🔒'} ${own ? esc(x.name) : '？？？'}</span><span class="muted">Lv${x.lv}</span></li>`;
  }).join('')}</ul>`;
}

// ---------- 設定 ----------
export function settings(ctx) {
  const { state, ui } = ctx;
  const last = state.meta.lastExportedAt ? new Date(state.meta.lastExportedAt) : null;
  return `
  <h2>表示</h2>
  <div class="panel set-list">
    <label class="row"><span>演出を減らす<br><span class="muted" style="font-size:13px">アニメーションを止めます（iPhoneの「視差効果を減らす」にも従います）</span></span>
      <span class="switch"><input type="checkbox" data-act="reduce-motion" ${state.settings.reduceMotion ? 'checked' : ''} aria-label="演出を減らす"><i></i></span></label>
  </div>
  <h2>バックアップ</h2>
  <div class="panel set-list">
    <p class="muted" style="margin:0;font-size:14px">iPhoneでは長く使わないとデータが消えることがあります。ときどき書き出して「ファイル」などに保存してください。<br>最終書き出し: ${last ? `${last.getMonth() + 1}/${last.getDate()} ${last.getHours()}:${String(last.getMinutes()).padStart(2, '0')}` : 'まだありません'}</p>
    <button class="btn primary block" data-act="export">💾 書き出す（JSON）</button>
    <button class="linkbtn" data-act="dump">うまく保存できないときは：中身を表示してコピー</button>
    ${ui.dump ? `<textarea class="dump" readonly aria-label="書き出しデータ">${esc(ui.dump)}</textarea><button class="btn block" data-act="copy-dump">📋 コピーする</button>` : ''}
    <label class="btn block" style="display:flex;align-items:center;justify-content:center;cursor:pointer">📂 読み込む（今のデータを置き換え）<input type="file" accept="application/json,.json" data-act="import" class="sr"></label>
  </div>
  <h2>その他</h2>
  <div class="panel set-list">
    <button class="btn block" data-act="intro">❔ 遊び方</button>
    <button class="btn danger block" data-act="reset">🗑 すべてのデータを消す</button>
    <p class="muted" style="margin:0;font-size:13px">デイリークエスト v1 ・ データはこの端末の中だけに保存され、外部には送信されません。<br>クエストを増やしたいときは、開発担当（Claude）に「〇〇のクエストを追加して」と頼んでください。</p>
  </div>`;
}

// ---------- モーダル ----------
export function introModal() {
  return `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="m-t"><div class="modal-box">
    <h3 id="m-t">⚔️ デイリークエストへようこそ</h3>
    <ul>
      <li>毎日 <b>3つのクエスト</b> が出ます（朝4時に入れ替わり）。</li>
      <li>やったら <b>「完了」</b>。経験値（XP）がたまってレベルが上がります。★が多いほど高XP。</li>
      <li>✨<b>レア</b>（100XP）がときどき混ざります。土日は🐉<b>週末ボス</b>（100XP・任意）も登場。</li>
      <li>3つ全部で <b>+20XP</b>、7日連続ごとに <b>+30XP</b>。1つでもやれば連続記録は続きます。</li>
      <li>どうしても無理なクエストは1日1回 <b>🎲入れ替え</b>。付け忘れは翌日の「昨日」欄で記録できます。</li>
    </ul>
    <p class="muted" style="font-size:14px">📱 iPhoneでは Safari の共有ボタン →「ホーム画面に追加」で、アプリのように使えます。Safariで記録したデータはホーム画面版に引き継がれないので、追加してから使い始めるのがおすすめです。</p>
    <div class="modal-actions"><button class="btn primary" data-act="close-intro">はじめる</button></div>
  </div></div>`;
}

export function levelUpModal(ev) {
  return `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="lu-t" data-act="close-modal"><div class="modal-box levelup">
    <div class="lu-label" id="lu-t">LEVEL UP!</div>
    <div class="lu-lv">Lv ${ev.to}</div>
    ${ev.titles.length ? `<div class="lu-title">新しい称号 <b>「${esc(ev.titles[ev.titles.length - 1])}」</b> を手に入れた！</div>` : ''}
    <div class="muted" style="margin-top:8px;font-size:14px">次のレベルまで ${xpToNext(ev.to)} XP</div>
    <div class="modal-actions"><button class="btn primary" data-act="close-modal">つづける</button></div>
  </div></div>`;
}

export function confirmModal(title, body, okLabel, danger = false) {
  return `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="c-t"><div class="modal-box">
    <h3 id="c-t">${esc(title)}</h3>
    <p style="margin:0">${body}</p>
    <div class="modal-actions"><button class="btn" data-act="confirm-no">やめる</button><button class="btn ${danger ? 'danger' : 'primary'}" data-act="confirm-yes">${esc(okLabel)}</button></div>
  </div></div>`;
}

export function errorPage(err, raw) {
  return `<div class="panel errbox">
    <h2 style="margin-top:0">⚠️ データを読み込めませんでした</h2>
    <p>${esc(err)}</p>
    <p class="muted" style="font-size:14px">データを守るため、上書きせずに止めています。下の内容をコピーして保存し、開発担当（Claude）に相談してください。</p>
    <textarea class="dump" readonly aria-label="保存データ">${esc(raw || '')}</textarea>
    <button class="btn block" data-act="err-download" style="margin-top:8px">💾 この内容をファイルに保存</button>
  </div>`;
}
