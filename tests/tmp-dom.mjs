import { launchBrowser, prepPage, gotoAndSettle, baseSeed } from './chapters/_boot.mjs';
const browser = await launchBrowser();
const { page } = await prepPage(browser, { save: baseSeed({ chapter: '3', prestige: 5, prestigePoints: 3, es: 30, dm: 500, pt: 200, _riftSeen: true, riftsSealed: 1, resDiscovered: { rp: true, pt: true, dm: true, es: true } }) });
await gotoAndSettle(page);
const out = await page.evaluate(() => {
  const t = document.getElementById('tab-relics');
  return {
    html: t ? t.innerHTML.replace(/\s+/g, ' ').slice(0, 1800) : 'no tab',
    selects: t ? t.querySelectorAll('select').length : -1,
    petsText: document.getElementById('tab-pets')?.innerText?.replace(/\s+/g, ' ').slice(0, 600),
  };
});
console.log(JSON.stringify(out, null, 1));
await browser.close();
