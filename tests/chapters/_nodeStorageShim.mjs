// v5.2.8：Node 侧 localStorage 桩。
//
// 为什么需要：分章节测试要在 Node 里 import `src/state.js`（只为拿 defaultState() 的
//   「本局重置默认值」，避免在测试里复制一份键值表）。而 state.js 模块顶层会执行 load()，
//   它在浏览器里读 localStorage、在 Node 里没有 → 打印「[存档] 读取失败，已备份到
//   abyss_idle_v2_broken_backup」并回落默认档（功能正确但噪音大，还会生成垃圾备份）。
//   这个文件必须在 import state.js **之前**执行（ESM 按 import 顺序求值），只提供最小桩。
const store = new Map();
const shim = {
  getItem: (k) => (store.has(String(k)) ? store.get(String(k)) : null),
  setItem: (k, v) => { store.set(String(k), String(v)); },
  removeItem: (k) => { store.delete(String(k)); },
  clear: () => store.clear(),
  key: (i) => Array.from(store.keys())[i] ?? null,
  get length() { return store.size; },
};
if (typeof globalThis !== 'undefined' && !globalThis.localStorage) {
  Object.defineProperty(globalThis, 'localStorage', { value: shim, configurable: true });
}
