import assert from 'node:assert/strict';
import { launchBrowser, prepPage, baseSeed, gotoAndSettle } from './chapters/_boot.mjs';

const browser = await launchBrowser();
try {
  const { page, errs } = await prepPage(browser, { save: baseSeed({
    chapter: '2', _taskChapter: 2, startedAt: Date.now() - 2e6,
    allTimeEp: 2e7, chEpStart: 0, runEarned: 2e7, prestige: 2,
    tasks: { done: { 2: { ch2_guide1: true } }, cleared: {}, rewarded: {} },
  }) });
  await gotoAndSettle(page);
  await page.evaluate(() => document.querySelector('#btn-archive').click());
  const toggle = '[aria-controls="prg-tasks-done"]';
  for (const width of [1440, 390]) {
    await page.setViewport({ width, height: 900 });
    const summary = await page.$eval('#prg-task-summary', el => [el.clientWidth, el.scrollWidth]);
    assert.ok(summary[0] > 0 && summary[1] <= summary[0] + 1, `${width}px: ${summary}`);
    await page.focus(toggle);
    for (const key of ['Enter', 'Space']) {
      await page.keyboard.press(key);
      assert.equal(await page.$eval(toggle, el => el.getAttribute('aria-expanded')), String(key === 'Enter'));
    }
  }
  assert.deepEqual(errs, []);
} finally {
  await browser.close();
}
