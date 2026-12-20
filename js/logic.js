// ゲームロジック（純関数・DOM非依存）。現在時刻 now は必ず引数で受け取る（NFR-08）。
// 状態は変更せず、新しい状態を返す。XP・レベル・ストリークは保存せず computeStats で再計算する（DEC-12）。
import { QUESTS, QUEST_BY_ID, TITLES, BADGES } from './quests.js';
import { seeded } from './rng.js';

export const SCHEMA_VERSION = 1;
export const DAY_START_HOUR = 4;          // DEC-01 午前4時区切り
export const SLOTS = 3;                   // U-07
export const RARE_RATE = 0.3;             // DEC-20
export const EXCLUDE_DAYS = 7;            // 直近7論理日は出さない
export const XP_BY_DIFF = { 1: 10, 2: 20, 3: 40, 4: 100 };
export const ALL_CLEAR_BONUS = 20;        // DEC-10
export const STREAK_BONUS = 30;           // DEC-10
export const STREAK_BONUS_EVERY = 7;
export const BACKUP_REMIND_DAYS = 7;      // FR-16

// ---------- 日付 ----------
const pad = (v) => String(v).padStart(2, '0');
export const fmtDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export function parseDate(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}
export function addDays(s, n) {
  const d = parseDate(s);
  return fmtDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
}
export function daysBetween(a, b) { // b - a（日数）
  return Math.round((parseDate(b) - parseDate(a)) / 86400000);
}
// 論理日付 = 現在時刻から4時間引いたローカル日付
export function logicalDate(now) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours() - DAY_START_HOUR, now.getMinutes());
  return fmtDate(d);
}
// その論理日付の締切（翌日の4:00）
export function dayEnd(s) {
  const d = parseDate(s);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, DAY_START_HOUR, 0, 0, 0);
}
export const isWeekend = (s) => { const w = parseDate(s).getDay(); return w === 0 || w === 6; };

// ---------- 状態 ----------
const clone = (o) => JSON.parse(JSON.stringify(o));

export function newState(today) {
  return {
    schemaVersion: SCHEMA_VERSION,
    app: 'daily-quest',
    startDate: today,
    days: {},
    earned: { titles: {}, badges: {} },
    maxLevel: 1,
    settings: { reduceMotion: false },
    meta: { lastExportedAt: null, bannerDismissedOn: null, introSeen: false },
  };
}

// ---------- 出題 ----------
const activeOf = (tier) => QUESTS.filter((q) => q.tier === tier && q.active);

// date の直前 window 日に出題された id
function recentIds(state, date, window) {
  const set = new Set();
  for (let k = 1; k <= window; k++) {
    const d = state.days[addDays(date, -k)];
    if (!d) continue;
    d.picks.forEach((id) => set.add(id));
    if (d.boss) set.add(d.boss);
  }
  return set;
}

function draw(pool, exclude, rng) {
  const cand = pool.filter((q) => !exclude.has(q.id));
  if (!cand.length) return null;
  return cand[Math.floor(rng() * cand.length)].id;
}

// 1枠ぶん抽選。候補が尽きたら除外日数を 7→0 と緩め、それでも無ければもう一方の枠種から
function drawSlot(state, date, rng, taken, tier) {
  const pools = tier === 'boss' ? [activeOf('boss')] : (rng() < RARE_RATE ? [activeOf('rare'), activeOf('normal')] : [activeOf('normal'), activeOf('rare')]);
  for (const pool of pools) {
    for (let w = EXCLUDE_DAYS; w >= 0; w--) {
      const ex = recentIds(state, date, w);
      taken.forEach((id) => ex.add(id));
      const id = draw(pool, ex, rng);
      if (id) return id;
    }
  }
  return null;
}

export function pickDay(state, date) {
  const rng = seeded('dq|' + date);
  const taken = new Set();
  const picks = [];
  for (let i = 0; i < SLOTS; i++) {
    const id = drawSlot(state, date, rng, taken, 'normal');
    if (id) { picks.push(id); taken.add(id); }
  }
  const boss = isWeekend(date) ? drawSlot(state, date, seeded('dq|' + date + '|boss'), taken, 'boss') : null;
  return { picks, boss, reroll: null, bossReroll: null, done: {} };
}

// 起動・復帰時: 昨日（未確定かつ startDate 以降）→ 今日 の順に確定（FR-07）
export function ensureDays(state, now) {
  const today = logicalDate(now);
  const s = clone(state);
  if (!s.startDate) s.startDate = today;
  let changed = false;
  const y = addDays(today, -1);
  if (y >= s.startDate && !s.days[y]) { s.days[y] = pickDay(s, y); changed = true; }
  if (!s.days[today]) { s.days[today] = pickDay(s, today); changed = true; }
  return { state: s, today, changed };
}

// ---------- 操作 ----------
export function editableDate(state, date, today) {
  if (!state.days[date]) return false;
  if (date === today) return true;
  return date === addDays(today, -1) && date >= state.startDate;
}

const inDay = (day, qid) => day.picks.includes(qid) || day.boss === qid;

export function complete(state, date, qid, now) {
  const today = logicalDate(now);
  if (!editableDate(state, date, today)) return { ok: false, reason: 'この日はもう記録できません' };
  const day = state.days[date];
  if (!inDay(day, qid)) return { ok: false, reason: 'その日のクエストではありません' };
  if (day.done[qid]) return { ok: false, reason: 'すでに完了しています' };
  const s = clone(state);
  s.days[date].done[qid] = now.toISOString();
  return { ok: true, state: s };
}

export function undo(state, date, qid, now) {
  const today = logicalDate(now);
  if (!editableDate(state, date, today)) return { ok: false, reason: 'この日はもう変更できません' };
  const day = state.days[date];
  if (!day.done[qid]) return { ok: false, reason: '完了していません' };
  const s = clone(state);
  delete s.days[date].done[qid];
  return { ok: true, state: s };
}

// 入れ替え（FR-05）: 今日・未完了・1日1回。ボス枠は対象外
export function reroll(state, date, slot, now) {
  const today = logicalDate(now);
  if (date !== today || !state.days[date]) return { ok: false, reason: '入れ替えできるのは今日のクエストだけです' };
  const day = state.days[date];
  if (day.reroll) return { ok: false, reason: '今日の入れ替えは使い切りました' };
  const from = day.picks[slot];
  if (!from) return { ok: false, reason: 'クエストがありません' };
  if (day.done[from]) return { ok: false, reason: '完了したクエストは入れ替えできません' };
  const taken = new Set(day.picks);
  if (day.boss) taken.add(day.boss);
  const to = drawSlot(state, date, seeded('dq|' + date + '|reroll|' + slot), taken, 'normal');
  if (!to) return { ok: false, reason: '入れ替え先が見つかりません' };
  const s = clone(state);
  s.days[date].picks[slot] = to;
  s.days[date].reroll = { slot, from, to };
  return { ok: true, state: s };
}

// ボスの入れ替え（DEC-21）: 今日・未完了・ボス枠で1日1回（通常枠の入れ替えとは別枠）
export function rerollBoss(state, date, now) {
  const today = logicalDate(now);
  if (date !== today || !state.days[date]) return { ok: false, reason: '入れ替えできるのは今日のボスだけです' };
  const day = state.days[date];
  if (!day.boss) return { ok: false, reason: '今日はボスがいません' };
  if (day.bossReroll) return { ok: false, reason: '今日のボス入れ替えは使い切りました' };
  if (day.done[day.boss]) return { ok: false, reason: 'たおしたボスは入れ替えできません' };
  const taken = new Set(day.picks);
  taken.add(day.boss);
  const to = drawSlot(state, date, seeded('dq|' + date + '|reroll|boss'), taken, 'boss');
  if (!to) return { ok: false, reason: '入れ替え先が見つかりません' };
  const s = clone(state);
  s.days[date].bossReroll = { from: day.boss, to };
  s.days[date].boss = to;
  return { ok: true, state: s };
}

// ---------- 再計算 ----------
export const xpToNext = (lv) => 40 + 5 * (lv - 1);   // DEC-17
export function levelInfo(totalXp) {
  let lv = 1, rem = totalXp;
  while (rem >= xpToNext(lv)) { rem -= xpToNext(lv); lv++; }
  return { level: lv, into: rem, need: xpToNext(lv) };
}
export const questXp = (id) => { const q = QUEST_BY_ID.get(id); return q ? XP_BY_DIFF[q.diff] : 0; };

export function computeStats(state, today) {
  const dates = Object.keys(state.days).sort();
  const perDay = {};
  const streakAt = {};
  let totalXp = 0, completions = 0, rareCount = 0, bossCount = 0, allClearCount = 0, longestStreak = 0;
  const byCat = {};
  for (const d of dates) {
    const day = state.days[d];
    const doneIds = Object.keys(day.done).filter((id) => inDay(day, id));
    let xp = 0;
    for (const id of doneIds) {
      xp += questXp(id);
      const q = QUEST_BY_ID.get(id);
      if (q) {
        if (q.tier === 'boss') bossCount++;
        else { byCat[q.cat] = (byCat[q.cat] || 0) + 1; if (q.tier === 'rare') rareCount++; }
      }
    }
    completions += doneIds.length;
    const pickDone = day.picks.filter((id) => day.done[id]).length;
    const allClear = day.picks.length === SLOTS && pickDone === SLOTS;
    if (allClear) { xp += ALL_CLEAR_BONUS; allClearCount++; }
    const active = doneIds.length > 0;
    const st = active ? (streakAt[addDays(d, -1)] || 0) + 1 : 0;
    streakAt[d] = st;
    const streakBonus = active && st % STREAK_BONUS_EVERY === 0;
    if (streakBonus) xp += STREAK_BONUS;
    if (st > longestStreak) longestStreak = st;
    totalXp += xp;
    perDay[d] = { count: pickDone, bossDone: !!(day.boss && day.done[day.boss]), allClear, streak: st, streakBonus, xp };
  }
  const y = addDays(today, -1);
  const currentStreak = perDay[today] && perDay[today].streak > 0 ? perDay[today].streak : (streakAt[y] || 0);
  // 直近14日の達成日割合（startDate より前は数えない）
  let from = addDays(today, -13);
  if (state.startDate && from < state.startDate) from = state.startDate;
  let n = 0, act = 0;
  for (let d = from; d <= today; d = addDays(d, 1)) { n++; if (streakAt[d] > 0) act++; }
  const rate14 = n > 0 ? act / n : null;
  return { totalXp, ...levelInfo(totalXp), completions, byCat, rareCount, bossCount, allClearCount, longestStreak, currentStreak, perDay, rate14 };
}

// ---------- 称号・バッジ（剥奪しない DEC-09） ----------
export function titleFor(maxLevel) {
  let t = TITLES[0];
  for (const x of TITLES) if (x.lv <= maxLevel) t = x;
  return t;
}
export function nextTitle(maxLevel) {
  return TITLES.find((x) => x.lv > maxLevel) || null;
}

// stats から新しく得た称号・バッジ・レベルアップを反映。events は演出用
export function applyAwards(state, stats, today) {
  const s = clone(state);
  const events = [];
  if (stats.level > s.maxLevel) {
    const before = s.maxLevel;
    s.maxLevel = stats.level;
    const newTitles = TITLES.filter((t) => t.lv > before && t.lv <= stats.level).map((t) => t.name);
    events.push({ type: 'levelup', from: before, to: stats.level, titles: newTitles });
  }
  for (const t of TITLES) {
    if (t.lv <= s.maxLevel && !s.earned.titles[t.lv]) s.earned.titles[t.lv] = today;
  }
  for (const bd of BADGES) {
    if (!s.earned.badges[bd.id] && bd.test(stats)) {
      s.earned.badges[bd.id] = today;
      events.push({ type: 'badge', id: bd.id });
    }
  }
  const changed = JSON.stringify(s.earned) !== JSON.stringify(state.earned) || s.maxLevel !== state.maxLevel;
  return { state: s, events, changed };
}

// ---------- バナー（FR-16） ----------
export function shouldShowBackupBanner(state, today) {
  if (state.meta.bannerDismissedOn === today) return false;
  const base = state.meta.lastExportedAt ? fmtDate(new Date(state.meta.lastExportedAt)) : state.startDate;
  return daysBetween(base, today) >= BACKUP_REMIND_DAYS;
}
