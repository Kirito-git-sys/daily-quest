// 簡易テスト枠(ブラウザ/Node共通)。DOM非依存。
export function createRunner() {
  const tests = [];
  const t = {
    test(name, fn) { tests.push({ name, fn }); },
    eq(actual, expected, msg = '') {
      const a = JSON.stringify(actual), e = JSON.stringify(expected);
      if (a !== e) throw new Error(`${msg} 期待=${e} 実際=${a}`.trim());
    },
    ok(cond, msg = '条件が偽') { if (!cond) throw new Error(msg); },
    notOk(cond, msg = '条件が真') { if (cond) throw new Error(msg); },
  };
  async function run() {
    const results = [];
    for (const { name, fn } of tests) {
      try { await fn(); results.push({ name, pass: true }); }
      catch (e) { results.push({ name, pass: false, error: e && e.message ? e.message : String(e) }); }
    }
    return results;
  }
  return { t, run };
}

// localStorage の代用(Node/テスト用)。failSet=true で setItem が例外を投げる
export function fakeStorage(initial = {}) {
  const m = new Map(Object.entries(initial));
  return {
    failSet: false,
    getItem(k) { return m.has(k) ? m.get(k) : null; },
    setItem(k, v) { if (this.failSet) throw new Error('QuotaExceededError'); m.set(k, String(v)); },
    removeItem(k) { m.delete(k); },
    keys() { return [...m.keys()]; },
  };
}
