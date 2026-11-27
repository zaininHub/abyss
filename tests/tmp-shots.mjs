import { launchBrowser, prepPage, gotoAndSettle, baseSeed } from './chapters/_boot.mjs';
const browser = await launchBrowser();
const { page } = await prepPage(browser, { save: baseSeed({ chapter: '3', prestige: 5, prestigePoints: 3, es: 30, dm: 500, pt: 200, _riftSeen: true, riftsSealed: 1, resDiscovered: { rp: true, pt: true, dm: true, es: true } }) });
await gotoAndSettle(page);
for (const [tab, file] of [['relics', '/tmp/abyss-relics.png'], ['pets', '/tmp/abyss-pets.png']]) {
  await page.evaluate(t => { const b = document.getElementById('btn-' + t); if (b) b.click(); }, tab);
  await new Promise(r => setTimeout(r, 600));
  await page.screenshot({ path: file, fullPage: false });
  console.log(file, await page.evaluate(() => document.querySelector('.tab-pane.active, .tab-pane:not([style*="none"])')?.id || '?'));
}
await browser.close();
