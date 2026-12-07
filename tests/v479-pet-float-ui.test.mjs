import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const pets = readFileSync(new URL('../src/modules/pets.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');

test('v4.8.7 浮动异兽改为与面板一致的紧凑徽记，不再使用霓虹圆环', () => {
  assert.match(pets, /<button class="pet-item/);
  assert.match(pets, /data-pet-float=/);
  assert.match(pets, /pet-icon/);
  assert.match(pets, /pet-meta/);
  assert.match(pets, /同行中/);
  assert.doesNotMatch(pets, /pet-aura|pet-orbit/);
});

test('v4.8.7 浮动异兽有独立头像、状态信息、休战状态与方角细边样式', () => {
  for (const selector of ['.pet-icon', '.pet-meta', '.pet-float .pet-item.starving']) {
    assert.ok(css.includes(selector), `缺少 ${selector} 样式`);
  }
  assert.match(css, /border-radius:\s*7px/);
  assert.match(css, /width:\s*32px/);
  assert.match(css, /height:\s*32px/);
  assert.match(css, /\.pet-meta \{ display:none; \}/);
  assert.match(css, /pointer-events:\s*none/);
});

test('v4.8.7 浮动异兽点击互动已恢复：冒粒子 + 影猫点击彩蛋', () => {
  assert.match(pets, /pet-spark/);
  assert.match(pets, /closest\('\[data-pet-float\]'\)/);
  assert.match(pets, /checkEasterEggs\('pet_click', S\)/);
});
