// v3.14.6 暂停（模拟离线）期间快照管理：纯 Node 静态断言
//
// 语义：暂停时把侧栏存档菜单 #save-pop 整体搬进暂停弹框 #pause-save-mount（事件绑定随节点走），
//       恢复时 hidePauseModal 归位到「💾 存档」按钮之后；CSS 在挂载点内把下拉转为静态铺开。
// 覆盖：挂载点存在、搬家/归位双向逻辑、CSS 静态铺开规则、弹框滚动兜底、恢复统一走 settlePause。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(join(ROOT, p), 'utf8');

console.log('[pause-snap] v3.14.6 暂停期间快照管理');

test('P1 index.html：暂停弹框含快照管理挂载点，且位于恢复按钮之后（离线面板 v5.1.11 已下线）', () => {
  const html = read('index.html');
  const iResume = html.indexOf('id="pause-resume"');
  const iMount = html.indexOf('id="pause-save-mount"');
  assert.ok(iResume > 0 && iMount > iResume, '挂载点须位于恢复按钮之后');
  assert.match(html, /快照管理/, '挂载点需有玩家可读标题');
  // v5.1.11：离线面板（#tab-offline / #offline-panel）整块删除
  assert.ok(!html.includes('id="tab-offline"'), '暂停弹框不再挂离线面板');
  // v4.7.x 反馈：挂载点只留标题——「（存/读/覆盖…；读取或清档将放弃本次离线结算）」提示文案已删
  assert.ok(!html.includes('放弃本次离线结算'), '快照管理标题后的提示文案须已删除');
});

test('P1b 暂停界面快照管理隐藏清档按钮（挂载点内 CSS 隐藏，侧栏保留）', () => {
  const css = read('src/style.css');
  const seg = css.slice(css.indexOf('#pause-save-mount .snap-reset'));
  assert.ok(css.includes('#pause-save-mount .snap-reset'), '须有挂载点内隐藏 .snap-reset 的规则');
  assert.match(seg, /display:\s*none/, '挂载点内清档按钮 display:none');
  // 侧栏存档菜单本体仍保留清档按钮（仅暂停界面隐藏）
  const html = read('index.html');
  assert.match(html, /id="clear-game"[^>]*>⊗ 清档</, '侧栏存档菜单的清档按钮须保留');
});

test('P2 main.js：showPauseModal 搬入（记原位 + in-pause + 强制刷新）', () => {
  const js = read('src/main.js');
  const seg = js.slice(js.indexOf('function showPauseModal'), js.indexOf('function hidePauseModal'));
  assert.match(seg, /pop\._saveMenuHome = pop\.parentElement/, '搬入前须记住原位父节点');
  assert.match(seg, /pop\.classList\.add\('in-pause'\)/, '搬入须挂 in-pause 类');
  assert.match(seg, /mount\.appendChild\(pop\)/, '须整体搬入挂载点');
  assert.match(seg, /renderSaveList\(true\)/, '搬入后强制重建快照列表');
  assert.match(seg, /settlePause\(\)/, '恢复按钮统一走 settlePause（内部含 hidePauseModal 归位）');
});

test('P3 main.js：hidePauseModal 归位（移除 in-pause + 插回存档按钮之后 + 清引用）', () => {
  const js = read('src/main.js');
  const seg = js.slice(js.indexOf('function hidePauseModal'), js.indexOf('// 每秒刷新暂停时长与预计收入'));
  assert.match(seg, /classList\.remove\('in-pause'\)/, '归位须移除 in-pause');
  assert.match(seg, /homeBtn\.after\(pop\)/, '默认插回「💾 存档」按钮之后（原位）');
  assert.match(seg, /_saveMenuHome = null/, '归位后清引用，防重复归位');
});

test('P4 style.css：挂载点内下拉转静态铺开，搬回侧栏后失配恢复 hover 语义', () => {
  const css = read('src/style.css');
  assert.match(css, /#pause-save-mount \.save-menu-pop/, '须有挂载点内规则');
  const seg = css.slice(css.indexOf('#pause-save-mount .save-menu-pop'));
  assert.match(seg, /display:\s*flex/, '挂载点内强制展开（默认 display:none）');
  assert.match(seg, /position:\s*static/, '取消绝对定位下拉');
  assert.match(seg, /box-shadow:\s*none/, '去悬浮阴影（弹框内为静态区块）');
  assert.match(seg, /max-height:\s*38vh/, '限高防列表过长撑爆弹框');
});

test('P5 回归护栏：暂停弹框可滚动 + settlePause 内含 hidePauseModal（归位唯一出口）', () => {
  const css = read('src/style.css');
  const iBox = css.indexOf('.modal-box {');
  assert.match(css.slice(iBox), /overflow-y:\s*auto/, 'modal-box 需可滚动容纳快照区');
  const js = read('src/main.js');
  assert.match(js, /hidePauseModal\(\);\s*\/\/[\s\S]*?shiftAbsoluteClocks|function settlePause[\s\S]*?hidePauseModal\(\)/, 'settlePause 须调用 hidePauseModal');
});
