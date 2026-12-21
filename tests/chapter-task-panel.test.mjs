import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage ||= { getItem: () => null };
const { defaultState, S } = await import('../src/state.js');
const { renderPrestige } = await import('../src/modules/prestige.js');

function panel(chapter = 2) {
  Object.assign(S, defaultState(), {
    chapter: String(chapter), _taskChapter: chapter, chEpStart: 0, allTimeEp: 18e6,
    tasks: { done: {}, cleared: {}, rewarded: {} },
  });
  const nodes = new Map();
  function querySelector(selector) {
    if (!nodes.has(selector)) nodes.set(selector, { style: {}, querySelector });
    return nodes.get(selector);
  }
  const root = { querySelector, addEventListener() {} };
  return { root, get: querySelector, render: () => renderPrestige(root) };
}

test('任务链只推荐当前一步，隐藏及未解锁任务不泄露名称，产出与数量缺口独立显示', () => {
  const { root, get, render } = panel();
  render();
  assert.match(root.innerHTML, /role="status"/);
  assert.match(root.innerHTML, /<button [^>]+aria-expanded="false" aria-controls="prg-tasks-done"/);
  assert.match(get('#prg-task-summary').textContent, /还差 5 项任务.*3 项引导/);
  assert.match(get('#prg-status').textContent, /本局产出还差 .* EP/);
  const rows = get('#prg-tasks-pending').innerHTML;
  assert.equal(rows.match(/下一步/g).length, 1);
  assert.match(rows, /aria-label="前往异兽：孵化协议"/);
  assert.doesNotMatch(rows, /喂下第一口|满仓的孵化器|data-task-guide="ch2_guide2"/);
  assert.match(get('#prg-task-ch2_daily1-num').textContent, /还差 5.50M/);
  S.pets = { one: { level: 1 } };
  render();
  assert.match(get('#prg-tasks-pending').innerHTML, /前往异兽：喂下第一口/);
  S.pets = {};
  render();
  assert.match(get('#prg-tasks-done').innerHTML, /✓ 孵化协议[\s\S]*已完成.*奖励 10 PT/);
});

test('隐藏任务也计入晋升，但缺引导时提示重写不换章；全清后不再提示下一步', () => {
  const { get, render } = panel();
  S.allTimeEp = S.runEarned = 28e6;
  S.pets = { one: { level: 1 } };
  S._petActs = { feed: 1, care: 2 };
  render();
  assert.match(get('#prg-task-summary').textContent, /晋升任务达标.*1 项引导/);
  assert.match(get('#prg-note').textContent, /留在本章/);
  assert.match(get('#prg-tasks-done').innerHTML, /✓ 满仓的孵化器/);
  S.pets.two = { level: 1 };
  render();
  assert.equal(get('#prg-tasks-pending').innerHTML, '');
  assert.match(get('#prg-note').textContent, /晋升加成 \+15%/);
});

test('旧章任务没有引导或奖励时不显示空操作，已记录完成不会因余额回落而撤销', () => {
  const { get, render } = panel(15);
  render();
  assert.doesNotMatch(get('#prg-tasks-pending').innerHTML, /data-task-guide|奖励/);
  S.faith = 60;
  render();
  S.faith = 0;
  render();
  assert.match(get('#prg-tasks-done').innerHTML, /已完成/);
  assert.equal(get('#prg-task-summary').textContent, '晋升任务达标');
});
