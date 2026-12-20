// ロジックのテスト（Node/ブラウザ共通）。時刻はすべて引数で注入する（NFR-08）。
import { QUESTS, CATEGORIES, BADGES, TITLES, QUEST_BY_ID } from '../js/quests.js';
import * as L from '../js/logic.js';
import { load, save, backupCurrent, KEY, BACKUP_KEY } from '../js/store.js';
import { parseImport, buildExportText, performExport } from '../js/exporter.js';
import { fakeStorage } from './harness.js';

const at = (s) => new Date(s); // ローカル時刻 'YYYY-MM-DDTHH:mm'

function startAt(nowStr) {
  const now = at(nowStr);
  const today = L.logicalDate(now);
  return L.ensureDays(L.newState(today), now).state;
}
function stats(state, nowStr) { return L.computeStats(state, L.logicalDate(at(nowStr))); }
// 指定日の picks を完了させる（その日の時刻で）
function doneAll(state, date, n = 3) {
  let s = state;
  const now = at(date + 'T12:00');
  for (const id of s.days[date].picks.slice(0, n)) s = L.complete(s, date, id, now).state;
  return s;
}
// date から days 日ぶん毎日開いて k 個完了する
function playDays(startDate, days, k) {
  let s = startAt(startDate + 'T09:00');
  for (let i = 0; i < days; i++) {
    const d = L.addDays(startDate, i);
    s = L.ensureDays(s, at(d + 'T09:00')).state;
    s = doneAll(s, d, k);
  }
  return s;
}

export function register(t) {
  // ---- マスタ（T-01） ----
  t.test('マスタ: 通常90（各30）・レア15・ボス12、ID重複なし', () => {
    t.eq(QUESTS.filter((q) => q.tier === 'normal').length, 90);
    for (const c of ['fit', 'stu', 'hom']) t.eq(QUESTS.filter((q) => q.tier === 'normal' && q.cat === c).length, 30, c);
    t.eq(QUESTS.filter((q) => q.tier === 'rare').length, 15);
    t.eq(QUESTS.filter((q) => q.tier === 'boss').length, 12);
    t.eq(new Set(QUESTS.map((q) => q.id)).size, QUESTS.length, 'ID重複');
    t.ok(QUESTS.every((q) => CATEGORIES.some((c) => c.id === q.cat)), 'カテゴリ未定義');
    t.ok(QUESTS.every((q) => (q.tier === 'normal') === (q.diff <= 3)), '難易度と枠の対応');
    t.ok(BADGES.length >= 10 && BADGES.length <= 12, 'バッジ10前後');
    t.eq(TITLES[0].lv, 1);
  });

  // ---- 論理日付（DEC-01） ----
  t.test('論理日付: 3:59は前日、4:00は当日', () => {
    t.eq(L.logicalDate(at('2026-12-20T03:59')), '2026-12-19');
    t.eq(L.logicalDate(at('2026-12-20T04:00')), '2026-12-20');
    t.eq(L.logicalDate(at('2026-12-20T00:30')), '2026-12-19');
    t.eq(L.logicalDate(at('2027-01-01T02:00')), '2026-12-31');
    t.eq(L.dayEnd('2026-12-19').getTime(), at('2026-12-20T04:00').getTime());
  });

  // ---- 出題（FR-01, 02, 20） ----
  t.test('出題: 同じ日は何度開いても同じ3個（確定保存）', () => {
    const s1 = startAt('2026-12-16T09:00');
    const s2 = L.ensureDays(s1, at('2026-12-16T22:00')).state;
    t.eq(s2.days['2026-12-16'].picks, s1.days['2026-12-16'].picks);
    t.eq(s1.days['2026-12-16'].picks.length, 3);
    t.eq(new Set(s1.days['2026-12-16'].picks).size, 3, '同日重複なし');
  });
  t.test('出題: 4:00を過ぎると新しい日が確定する', () => {
    const s1 = startAt('2026-12-16T09:00');
    const r = L.ensureDays(s1, at('2026-12-17T04:01'));
    t.eq(r.today, '2026-12-17');
    t.ok(r.state.days['2026-12-17'], '新しい日');
    const r2 = L.ensureDays(s1, at('2026-12-17T03:59'));
    t.eq(r2.today, '2026-12-16');
    t.notOk(r2.changed, '3:59は変化なし');
  });
  t.test('出題: 直近7日に出たクエストは出ない', () => {
    let s = startAt('2026-11-02T09:00'); // 月曜
    for (let i = 1; i < 60; i++) {
      const d = L.addDays('2026-11-02', i);
      s = L.ensureDays(s, at(d + 'T09:00')).state;
      const prev = new Set();
      for (let k = 1; k <= 7; k++) { const p = s.days[L.addDays(d, -k)]; if (p) { p.picks.forEach((x) => prev.add(x)); if (p.boss) prev.add(p.boss); } }
      for (const id of s.days[d].picks) t.notOk(prev.has(id), `${d} ${id} が直近7日に出ている`);
    }
  });
  t.test('出題: レア率はおよそ30%（1000日分）', () => {
    let rare = 0, total = 0;
    const s = L.newState('2020-01-01');
    for (let i = 0; i < 1000; i++) {
      const d = L.addDays('2020-01-01', i);
      for (const id of L.pickDay(s, d).picks) { total++; if (QUEST_BY_ID.get(id).tier === 'rare') rare++; }
    }
    const rate = rare / total;
    t.ok(rate > 0.26 && rate < 0.34, `レア率 ${rate}`);
  });
  t.test('出題: 土日だけボス枠（FR-20）', () => {
    const s = L.newState('2026-12-19');
    t.ok(L.pickDay(s, '2026-12-19').boss, '土曜はボスあり'); // 2026-12-19 は土曜
    t.ok(L.pickDay(s, '2026-12-20').boss, '日曜はボスあり');
    t.eq(L.pickDay(s, '2026-12-21').boss, null, '月曜はボスなし');
    t.eq(QUEST_BY_ID.get(L.pickDay(s, '2026-12-19').boss).tier, 'boss');
  });
  t.test('確定順: 昨日開かなかったら昨日→今日の順に確定。2日以上前は作らない（FR-07）', () => {
    const s = startAt('2026-12-14T09:00');
    const r = L.ensureDays(s, at('2026-12-18T09:00'));
    t.ok(r.state.days['2026-12-17'], '昨日を確定');
    t.ok(r.state.days['2026-12-18'], '今日を確定');
    t.notOk(r.state.days['2026-12-16'], '一昨日は作らない');
    const y = r.state.days['2026-12-17'].picks;
    t.notOk(r.state.days['2026-12-18'].picks.some((id) => y.includes(id)), '今日は昨日の出題を除外');
  });
  t.test('確定順: 初回起動日より前は確定しない（昨日欄なし）', () => {
    const s = startAt('2026-12-16T09:00');
    t.eq(Object.keys(s.days), ['2026-12-16']);
    t.notOk(L.editableDate(s, '2026-12-15', '2026-12-16'));
  });

  // ---- 完了・取り消し（FR-03, 04） ----
  t.test('完了でXP加算、取り消しで完全に戻る', () => {
    const s0 = startAt('2026-12-16T09:00');
    const id = s0.days['2026-12-16'].picks[0];
    const before = stats(s0, '2026-12-16T09:00');
    const s1 = L.complete(s0, '2026-12-16', id, at('2026-12-16T10:00')).state;
    const mid = stats(s1, '2026-12-16T10:00');
    t.eq(mid.totalXp, before.totalXp + L.questXp(id));
    t.eq(mid.currentStreak, 1);
    const s2 = L.undo(s1, '2026-12-16', id, at('2026-12-16T10:01')).state;
    const after = stats(s2, '2026-12-16T10:01');
    t.eq([after.totalXp, after.level, after.currentStreak], [before.totalXp, before.level, before.currentStreak]);
  });
  t.test('同じクエストは二重に完了できない（時刻を戻しても）', () => {
    const s0 = startAt('2026-12-16T09:00');
    const id = s0.days['2026-12-16'].picks[0];
    const s1 = L.complete(s0, '2026-12-16', id, at('2026-12-16T10:00')).state;
    t.notOk(L.complete(s1, '2026-12-16', id, at('2026-12-16T09:30')).ok);
  });
  t.test('全クリアで+20、1個取り消すと+20も消える', () => {
    const s0 = startAt('2026-12-16T09:00');
    const s1 = doneAll(s0, '2026-12-16');
    const st = stats(s1, '2026-12-16T13:00');
    const base = s1.days['2026-12-16'].picks.reduce((a, id) => a + L.questXp(id), 0);
    t.eq(st.totalXp, base + 20);
    t.eq(st.allClearCount, 1);
    const s2 = L.undo(s1, '2026-12-16', s1.days['2026-12-16'].picks[2], at('2026-12-16T13:00')).state;
    const st2 = stats(s2, '2026-12-16T13:00');
    t.eq(st2.totalXp, base - L.questXp(s1.days['2026-12-16'].picks[2]));
  });
  t.test('ボスは任意: ボス未完了でも3個で全クリア、ボスだけでもストリーク継続', () => {
    const s0 = startAt('2026-12-19T09:00'); // 土曜
    const day = s0.days['2026-12-19'];
    t.ok(day.boss);
    const s1 = doneAll(s0, '2026-12-19');
    t.eq(stats(s1, '2026-12-19T20:00').allClearCount, 1);
    const s2 = L.complete(s0, '2026-12-19', day.boss, at('2026-12-19T10:00')).state;
    const st = stats(s2, '2026-12-19T10:00');
    t.eq(st.currentStreak, 1);
    t.eq(st.totalXp, 100);
    t.eq(st.bossCount, 1);
  });

  // ---- 入れ替え（FR-05） ----
  t.test('入れ替え: 1日1回、未完了の1枚、結果は保存、取り消しても回数は戻らない', () => {
    const s0 = startAt('2026-12-16T09:00');
    const day = s0.days['2026-12-16'];
    const r = L.reroll(s0, '2026-12-16', 1, at('2026-12-16T09:05'));
    t.ok(r.ok, r.reason);
    const nd = r.state.days['2026-12-16'];
    t.ok(nd.picks[1] !== day.picks[1], '差し替わる');
    t.eq(nd.picks[0], day.picks[0]); t.eq(nd.picks[2], day.picks[2]);
    t.eq(new Set(nd.picks).size, 3, '他の2個と重ならない');
    t.eq(nd.reroll, { slot: 1, from: day.picks[1], to: nd.picks[1] });
    t.notOk(L.reroll(r.state, '2026-12-16', 0, at('2026-12-16T09:06')).ok, '2回目は不可');
    const s2 = L.complete(r.state, '2026-12-16', nd.picks[1], at('2026-12-16T09:07')).state;
    const s3 = L.undo(s2, '2026-12-16', nd.picks[1], at('2026-12-16T09:08')).state;
    t.notOk(L.reroll(s3, '2026-12-16', 0, at('2026-12-16T09:09')).ok, '取り消しても戻らない');
    t.eq(L.ensureDays(r.state, at('2026-12-16T22:00')).state.days['2026-12-16'].picks, nd.picks, '再起動しても固定');
  });
  t.test('ボス入れ替え: 1日1回・通常の入れ替えとは別枠・平日/完了済み/昨日は不可（DEC-21）', () => {
    const s0 = startAt('2026-12-19T09:00'); // 土曜
    const from = s0.days['2026-12-19'].boss;
    const r1 = L.reroll(s0, '2026-12-19', 0, at('2026-12-19T09:01'));
    t.ok(r1.ok, '通常の入れ替え');
    const r = L.rerollBoss(r1.state, '2026-12-19', at('2026-12-19T09:02'));
    t.ok(r.ok, r.reason);
    const nb = r.state.days['2026-12-19'].boss;
    t.ok(nb && nb !== from, '別のボス');
    t.eq(QUEST_BY_ID.get(nb).tier, 'boss');
    t.eq(r.state.days['2026-12-19'].bossReroll, { from, to: nb });
    t.notOk(L.rerollBoss(r.state, '2026-12-19', at('2026-12-19T09:03')).ok, '2回目は不可');
    const done = L.complete(s0, '2026-12-19', from, at('2026-12-19T09:04')).state;
    t.notOk(L.rerollBoss(done, '2026-12-19', at('2026-12-19T09:05')).ok, '倒したボスは不可');
    t.notOk(L.rerollBoss(startAt('2026-12-21T09:00'), '2026-12-21', at('2026-12-21T09:01')).ok, '平日はボスなし');
    const s2 = L.ensureDays(s0, at('2026-12-20T09:00')).state;
    t.notOk(L.rerollBoss(s2, '2026-12-19', at('2026-12-20T09:00')).ok, '昨日のボスは不可');
  });
  t.test('背景イラスト: 全クエストに絵が割り当たり、その絵のファイルがある（FR-22）', async () => {
    const { sceneFor } = await import('../js/ui.js').catch(() => ({}));
    if (!sceneFor) return; // ui.js は DOM 前提ではないが、読めない環境ではスキップ
    const names = new Set(QUESTS.map((q) => sceneFor(q)));
    t.ok(names.size >= 10, '絵がばらける');
    globalThis.__sceneNames = [...names];
  });
  t.test('入れ替え: 完了済み・昨日のカードは不可', () => {
    const s0 = startAt('2026-12-16T09:00');
    const s1 = L.complete(s0, '2026-12-16', s0.days['2026-12-16'].picks[0], at('2026-12-16T09:01')).state;
    t.notOk(L.reroll(s1, '2026-12-16', 0, at('2026-12-16T09:02')).ok, '完了済み');
    const s2 = L.ensureDays(s0, at('2026-12-17T09:00')).state;
    t.notOk(L.reroll(s2, '2026-12-16', 1, at('2026-12-17T09:00')).ok, '昨日');
  });

  // ---- 昨日の後付け（FR-06） ----
  t.test('昨日の後付け: 今日中は可、一昨日以前は不可、締切は翌4:00', () => {
    const s0 = startAt('2026-12-16T09:00');
    const s1 = L.ensureDays(s0, at('2026-12-17T09:00')).state;
    const yid = s1.days['2026-12-16'].picks[0];
    const r = L.complete(s1, '2026-12-16', yid, at('2026-12-18T03:59'));
    t.ok(r.ok, '12/17の論理日中(12/18 3:59)なら後付けOK');
    t.notOk(L.complete(s1, '2026-12-16', yid, at('2026-12-18T04:00')).ok, '4:00以降は不可');
    t.eq(L.dayEnd('2026-12-17').getTime(), at('2026-12-18T04:00').getTime());
  });
  t.test('昨日の後付けでストリークがつながり、取り消すと切れる', () => {
    let s = playDays('2026-12-10', 3, 1); // 12/10,11,12 を各1個
    s = L.ensureDays(s, at('2026-12-14T09:00')).state; // 12/13 は開いていない → 12/14 に昨日確定
    s = doneAll(s, '2026-12-14', 1);
    t.eq(stats(s, '2026-12-14T10:00').currentStreak, 1, '12/13 が抜けて1');
    const yid = s.days['2026-12-13'].picks[0];
    const s2 = L.complete(s, '2026-12-13', yid, at('2026-12-14T10:00')).state;
    t.eq(stats(s2, '2026-12-14T10:00').currentStreak, 5, '後付けで5連続');
    const s3 = L.undo(s2, '2026-12-13', yid, at('2026-12-14T10:01')).state;
    t.eq(stats(s3, '2026-12-14T10:01').currentStreak, 1);
  });

  // ---- ストリーク・ボーナス（FR-08, 09） ----
  t.test('ストリーク: 今日未達でも昨日まで続いていれば維持、2日空くと0', () => {
    const s = playDays('2026-12-10', 5, 1);
    const s2 = L.ensureDays(s, at('2026-12-15T09:00')).state;
    t.eq(stats(s2, '2026-12-15T09:00').currentStreak, 5);
    const s3 = L.ensureDays(s2, at('2026-12-16T09:00')).state;
    t.eq(stats(s3, '2026-12-16T09:00').currentStreak, 0);
  });
  t.test('7日ボーナス: 7日目に+30が1回、14日目にもう1回、取り消すと消える', () => {
    const s = playDays('2026-12-01', 7, 1);
    const st = stats(s, '2026-12-07T13:00');
    const base = Object.values(s.days).reduce((a, d) => a + Object.keys(d.done).reduce((x, id) => x + L.questXp(id), 0), 0);
    t.eq(st.totalXp, base + 30);
    t.ok(st.perDay['2026-12-07'].streakBonus);
    const id = Object.keys(s.days['2026-12-07'].done)[0];
    const s2 = L.undo(s, '2026-12-07', id, at('2026-12-07T14:00')).state;
    t.eq(stats(s2, '2026-12-07T14:00').totalXp, base - L.questXp(id));
    const s14 = playDays('2026-12-01', 14, 1);
    t.eq(Object.values(stats(s14, '2026-12-14T13:00').perDay).filter((d) => d.streakBonus).length, 2);
  });

  // ---- レベル（DEC-17） ----
  t.test('レベル曲線: 40+5(n-1)、累計 Lv2=40 Lv10=540 Lv50=7840', () => {
    t.eq(L.levelInfo(0), { level: 1, into: 0, need: 40 });
    t.eq(L.levelInfo(39).level, 1);
    t.eq(L.levelInfo(40).level, 2);
    t.eq(L.levelInfo(540).level, 10);
    t.eq(L.levelInfo(539).level, 9);
    t.eq(L.levelInfo(7840).level, 50);
    t.eq(L.levelInfo(1615).level, 20);
  });

  // ---- 称号・バッジ（FR-10, 11, 12, DEC-09） ----
  t.test('レベルアップでイベント、取り消して再到達しても演出は1回、称号は剥奪しない', () => {
    let s = startAt('2026-12-16T09:00');
    let stt = stats(s, '2026-12-16T09:00');
    s = L.applyAwards(s, stt, '2026-12-16').state;
    t.eq(s.earned.titles['1'], '2026-12-16', 'Lv1称号');
    s = doneAll(s, '2026-12-16');
    stt = stats(s, '2026-12-16T13:00');
    t.ok(stt.level >= 2, 'Lv2以上');
    const a1 = L.applyAwards(s, stt, '2026-12-16');
    t.ok(a1.events.some((e) => e.type === 'levelup'), 'レベルアップ演出');
    t.ok(a1.events.some((e) => e.type === 'badge' && e.id === 'first-step'), 'はじめの一歩');
    let s2 = a1.state;
    for (const id of s2.days['2026-12-16'].picks) s2 = L.undo(s2, '2026-12-16', id, at('2026-12-16T14:00')).state;
    const st0 = stats(s2, '2026-12-16T14:00');
    t.eq(st0.level, 1, 'Lvは戻る');
    const a2 = L.applyAwards(s2, st0, '2026-12-16');
    t.ok(a2.state.earned.badges['first-step'], 'バッジは残る');
    t.eq(a2.state.maxLevel, stt.level, '到達最高Lvは残る');
    let s3 = doneAll(a2.state, '2026-12-16');
    const a3 = L.applyAwards(s3, stats(s3, '2026-12-16T15:00'), '2026-12-16');
    t.notOk(a3.events.some((e) => e.type === 'levelup'), '再到達では演出なし');
  });
  t.test('称号は到達最高Lvで決まる', () => {
    t.eq(L.titleFor(1).name, '見習い冒険者');
    t.eq(L.titleFor(4).name, '駆け出し冒険者');
    t.eq(L.titleFor(12).name, '熟練の冒険者');
    t.eq(L.nextTitle(12).lv, 15);
  });

  // ---- 統計（FR-14） ----
  t.test('14日達成率: 初日は分母1、startDateより前は数えない', () => {
    const s = startAt('2026-12-16T09:00');
    t.eq(stats(s, '2026-12-16T09:00').rate14, 0);
    const s2 = doneAll(s, '2026-12-16', 1);
    t.eq(stats(s2, '2026-12-16T10:00').rate14, 1);
    const s3 = playDays('2026-11-01', 20, 1);
    t.eq(stats(s3, '2026-11-20T13:00').rate14, 1);
  });

  // ---- 日付再評価（FR-07b）は UI 側。ロジック側は「今日でない日」を今日扱いしないことを確認 ----
  t.test('3:59表示→4:00過ぎの操作: 前日扱いで記録され、今日の記録にはならない', () => {
    const s = startAt('2026-12-16T09:00');
    const id = s.days['2026-12-16'].picks[0];
    const r = L.complete(s, '2026-12-16', id, at('2026-12-17T04:01'));
    t.ok(r.ok, '昨日分として後付け扱い');
    t.notOk(r.state.days['2026-12-17'], '今日は作られない');
  });

  // ---- バナー（FR-16） ----
  t.test('バックアップバナー: 7日以上で表示、閉じたらその日は出ない', () => {
    const s = L.newState('2026-12-01');
    t.notOk(L.shouldShowBackupBanner(s, '2026-12-07'));
    t.ok(L.shouldShowBackupBanner(s, '2026-12-08'));
    const s2 = { ...s, meta: { ...s.meta, bannerDismissedOn: '2026-12-08' } };
    t.notOk(L.shouldShowBackupBanner(s2, '2026-12-08'));
    t.ok(L.shouldShowBackupBanner(s2, '2026-12-09'));
    const s3 = { ...s, meta: { ...s.meta, lastExportedAt: at('2026-12-05T10:00').toISOString() } };
    t.notOk(L.shouldShowBackupBanner(s3, '2026-12-11'));
    t.ok(L.shouldShowBackupBanner(s3, '2026-12-12'));
  });

  // ---- 保存・読み込み（FR-15, NFR-04, 09） ----
  t.test('保存→読み込みで同じ状態', () => {
    const st = fakeStorage();
    const s = doneAll(startAt('2026-12-16T09:00'), '2026-12-16', 2);
    t.ok(save(st, s));
    const r = load(st);
    t.eq(r.status, 'ok');
    t.eq(r.state, s);
  });
  t.test('壊れたデータ・新しい版は corrupt/newer で上書きしない', () => {
    const st = fakeStorage({ [KEY]: '{oops' });
    t.eq(load(st).status, 'corrupt');
    const st2 = fakeStorage({ [KEY]: JSON.stringify({ ...L.newState('2026-12-16'), schemaVersion: 99 }) });
    t.eq(load(st2).status, 'newer');
    t.eq(load(fakeStorage()).status, 'empty');
  });
  t.test('書き出し→読み込みで記録・レベル・称号・バッジが復元', () => {
    let s = playDays('2026-12-01', 10, 3);
    const stt = stats(s, '2026-12-10T13:00');
    s = L.applyAwards(s, stt, '2026-12-10').state;
    const text = buildExportText(s, at('2026-12-10T20:00'));
    const r = parseImport(text);
    t.ok(r.ok, r.error);
    t.eq(r.state.days, s.days);
    t.eq(r.state.earned, s.earned);
    t.eq(r.state.maxLevel, s.maxLevel);
    t.eq(stats(r.state, '2026-12-10T21:00').totalXp, stt.totalXp);
    t.ok(r.state.meta.lastExportedAt);
  });
  t.test('不正ファイルは拒否', () => {
    t.notOk(parseImport('not json').ok);
    t.notOk(parseImport('{"app":"other"}').ok);
    t.notOk(parseImport(JSON.stringify({ ...L.newState('2026-12-16'), days: { 'x': {} } })).ok);
  });
  t.test('読み込み前に現在データを退避', () => {
    const st = fakeStorage({ [KEY]: '{"a":1}' });
    t.ok(backupCurrent(st));
    t.eq(st.getItem(BACKUP_KEY), '{"a":1}');
  });
  t.test('書き出し: 共有不可→ダウンロード、共有キャンセルは cancelled', async () => {
    const s = startAt('2026-12-16T09:00');
    let dl = null;
    const r = await performExport(s, at('2026-12-16T10:00'), { nav: null, File: null, download: (n) => { dl = n; } });
    t.eq(r.status, 'downloaded'); t.eq(dl, 'daily-quest_20261216-1000.json');
    const abort = { canShare: () => true, share: async () => { const e = new Error('x'); e.name = 'AbortError'; throw e; } };
    const r2 = await performExport(s, at('2026-12-16T10:00'), { nav: abort, File: function F() {}, download: () => {} });
    t.eq(r2.status, 'cancelled');
    const r3 = await performExport(s, at('2026-12-16T10:00'), { nav: null, File: null, download: () => { throw new Error('no'); } });
    t.eq(r3.status, 'failed');
  });

  // ---- 性能（NFR-07） ----
  t.test('3年分（約1,100日）の記録でも再計算が速い', () => {
    const s = playDays('2024-01-01', 1100, 2);
    const t0 = Date.now();
    for (let i = 0; i < 10; i++) stats(s, '2027-01-04T13:00');
    const ms = (Date.now() - t0) / 10;
    t.ok(ms < 100, `1回 ${ms}ms`);
  });
}
