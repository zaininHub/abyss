import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const pets = readFileSync(new URL('../src/modules/pets.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');

test('v4.6.27 浮动异兽使用可访问的同行挂件结构，而非裸 emoji 圆点', () => {
  assert.match(pets, /<button class="pet-item/);
  assert.match(pets, /data-pet-float=/);
  assert.match(pets, /pet-aura/);
  assert.match(pets, /pet-orbit/);
  assert.match(pets, /pet-meta/);
  assert.match(pets, /同行中/);
});

test('v4.6.27 浮动异兽 UI 有独立头像、状态信息与休战状态', () => {
  for (const selector of ['.pet-aura', '.pet-orbit', '.pet-icon', '.pet-meta', '.pet-float .pet-item.starving']) {
    assert.ok(css.includes(selector), `缺少 ${selector} 样式`);
  }
  assert.match(css, /width:\s*34px/);
  assert.match(css, /height:\s*34px/);
  assert.match(css, /\.pet-meta \{ display:none; \}/);
  assert.match(css, /pointer-events:\s*none/);
});
