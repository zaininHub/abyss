// 宗教系统专项 playout（v4.6.28 用户指令：宗教单独完整测试）
//
// 与分章自动玩家的差别：分章 AI 不点宗教（orgs/buildings/pages 全零），宗教全链路
// 只有真人档会走到——本脚本用真实浏览器 + 真实帧系统 + 真实 DOM 事件委托点击，
// 从「ch6 宗教已解锁」起步，把宗教九大系统全部走一遍：
//   显形门 → 残页链 → 朝圣者编制 → 发源地建筑 → 组织升级 → 对决(组合拳) →
//   战线推进(拍点加成) → 封存-同步-回忆 → 大世界设施 → 长挂机稳定性
//
// 纪律与分章一致：只走产品真实入口（DOM 点击走 bindReligionPanel 的事件委托、
//   资源产出靠真实帧 tick、不直接写 S 伪造动作结果；种子只提供「进度起点」）。
// 用法：node tests/religion/religion-playout.mjs [--report 路径]
import { writeFileSync } from 'node:fs';
import { launchBrowser, prepPage, gotoAndSettle, sleep, gameUrl, TICKS_PER_DAY } from '../chapters/_boot.mjs';

const args = process.argv.slice(2);
const argOf = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const REPORT = argOf('--report', 'tests/religion/religion-playout-report.json');

const R = { steps: [], errors: [], final: null };
async function step(page, name, fn) {
  const epBefore = await page.evaluate(() => window.S ? Math.round(window.S.ep) : -1).catch(() => -1);
  try {
    const out = await fn();
    const epAfter = await page.evaluate(() => Math.round(window.S.ep)).catch(() => -1);
    R.steps.push({ name, ok: true, out, ep: [epBefore, epAfter] });
    console.log(`  ✓ ${name} [ep ${epBefore.toExponential(1)}→${epAfter.toExponential(1)}]${out ? ' · ' + JSON.stringify(out) : ''}`);
    return out;
  } catch (e) {
    R.steps.push({ name, ok: false, err: String(e.message || e) });
    R.errors.push(`${name}: ${e.message || e}`);
    console.log(`  ✗ ${name} · ${e.message || e}`);
    return null;
  }
}

const browser = await launchBrowser();
// 种子：ch6 发展档——宗教已解锁、圣所 25 级（0.25 FP/s 恰达中土显形门）、资源充足。
//   _taskChapter 故意不给：让 syncTasks 章切换基线块自己落 ch6 起点（顺带覆盖基线路径）。
const seed = JSON.stringify({
  _version: 6, chapter: '6', storyline: 'default',
  ep: 6e8, rp: 1e9, es: 500, dm: 0, pt: 0,
  upgrades: { cache: 70 }, buildings: {}, tech: { ai_core: true },
  cultists: [], faith: 0,
  religion: { unlocked: true, temple: 25, seal: 1 },
  prestige: 25, prestigePoints: 0, _crewUnlocked: true,
  resDiscovered: { ep: true, cps: true, run: true, tide: true, faith: true },
  lastSeen: Date.now(), startTime: Date.now(),
});
const { page, errs } = await prepPage(browser, { save: seed });
await gotoAndSettle(page);
await sleep(400);
// 页面侧瑞士军刀（一次注入，全程复用）
await page.evaluate(() => {
  window.__R = {
    tick(days) {
      const n = Math.max(1, Math.round(days * 60));
      for (let i = 0; i < n; i++) { window.__vt += 10000; window.__simT += 10000; window.__tick(window.__simT); }
      return window.S.faith;
    },
    tab(name) {
      const q = window.__qa, n = name || 'religion';
      q.sim.switchTab('shop'); q.sim.switchTab(n); q.sim.render();
      return true;
    },
    click(sel) {
      const el = document.querySelector(sel);
      if (!el) throw new Error('DOM 未找到 ' + sel);
      const dis = el.disabled || el.classList.contains('btn-off');
      el.click();
      return { clicked: true, wasDisabled: !!dis };
    },
    has(sel) { return !!document.querySelector(sel); },
    text(sel) { const el = document.querySelector(sel); return el ? el.textContent.trim().slice(0, 80) : null; },
  };
});

// ── 阶段 1：建账与显形门 ──────────────────────────────────────────────
await step(page, '1a 宗教面板可渲染（已解锁态）', async () => {
  await page.evaluate(() => window.__R.tab('religion'));
  if (!await page.evaluate(() => window.__R.has('#religion-panel'))) throw new Error('面板未渲染');
  const body = await page.evaluate(() => document.querySelector('#religion-panel').textContent.slice(0, 120));
  if (!/总览/.test(body)) throw new Error('头部页签不符: ' + body);
  return { head: body.slice(0, 40) };
});
await step(page, '1b 显形门：temple25 → 中土残页显形（暗线播报→gateMet）', async () => {
  await page.evaluate(() => window.__R.tick(2)); // 2 游戏天：产 FP + 节拍钟 + 显形判定
  const s = await page.evaluate(() => {
    const chron = window.S.religion.chron || {};
    const line = chron.lines && chron.lines.zhongtu;
    return { gateMet: !!(line && line.gateMet), feedN: (chron.feed || []).length,
      rumor: (chron.feed || []).map(f => f.txt).join('|').slice(0, 100) };
  });
  if (!s.gateMet) throw new Error('temple25 未显形: ' + JSON.stringify(s));
  return s;
});
await step(page, '1c 暗线不泄漏条件（feed 无数字/产速/门槛字样）', async () => {
  const bad = await page.evaluate(() => {
    const feed = ((window.S.religion.chron || {}).feed || []).map(f => f.txt).join('|');
    return /产速|FP\/s|0\.25|门槛|条件|需求/.test(feed);
  });
  if (bad) throw new Error('暗线播报泄漏条件字样');
  return { clean: true };
});

// ── 阶段 2：残页链（DOM 点击购买 ×3）──────────────────────────────────
await step(page, '2 残页链 3/3：节拍等待 + 顺序购买 + 组织指派（玄门）', async () => {
  await page.evaluate(() => { window.S.religion._tab = 'zhongtu'; window.__R.tab('religion'); window.S.faith = 5000; });
  const bought = [];
  for (const idx of [0, 1, 2]) {
    let ok = false;
    for (let guard = 0; guard < 260 && !ok; guard++) { // 每页上限 260 游戏天（节拍 45/120/192 → 整链约 1 游戏年 + 富余）
      const r = await page.evaluate(i => {
        const el = document.querySelector(`[data-chron-relic="zhongtu"][data-chron-idx="${i}"]`);
        if (!el) return { found: false };
        el.click();
        return { found: true, clicked: true };
      }, idx).catch(() => ({ found: false }));
      if (r && r.found) {
        ok = true; bought.push(idx);
        // v5.2.0 起寻访是「付 FP 起任务 + 游戏天推进」：点完要等它到点，页面数才 +1。
        //   旧脚本在点击后立刻跳出，第三页（3 天）永远停在 2 → 后续组织/建筑全部懒在那。
        for (let w = 0; w < 30; w++) {
          const done = await page.evaluate(i => {
            const line = window.S.religion.chron.lines.zhongtu;
            return (line.pages || 0) > i;
          }, idx);
          if (done) break;
          await page.evaluate(() => window.__R.tick(1));
        }
      }
      await page.evaluate(() => window.__R.tick(1));
    }
    if (!ok) throw new Error(`第 ${idx + 1} 页 260 天内不可寻访（节拍/资源卡死）`);
  }
  const s = await page.evaluate(() => {
    const line = window.S.religion.chron.lines.zhongtu;
    return { pages: line.pages, org: line.org || null };
  });
  if (s.pages !== 3) throw new Error('pages!=3: ' + JSON.stringify(s));
  if (s.org !== 'xuanmen') throw new Error('组织未指派: ' + s.org);
  return { ...s, bought };
});

// ── 阶段 3/4：发源地建筑 + 组织升级（开工-完工制）────────────────────
await step(page, '3 听雪廊开工→3 天完工→orgLive', async () => {
  await page.evaluate(() => { window.S.faith = Math.max(window.S.faith, 6000); });
  await page.evaluate(() => { window.S.religion._tab = 'zhongtu'; window.__R.tab('religion'); window.__R.click('[data-building-build="xuelang"]'); });
  await page.evaluate(() => window.__R.tick(3.2));
  const s = await page.evaluate(() => {
    const b = (window.S.religion.buildings || {}).xuelang || {};
    return { lv: b.lv || 0, building: !!b.startedAt && b.startedAt === undefined ? true : !!b.startedAt && false, done: !b.startedAt };
  });
  if (s.lv < 1) throw new Error('听雪廊未完工: ' + JSON.stringify(s));
  const live = await page.evaluate(() => {
    const fc = window.__qa; // orgLive 走模块导出，经 UI 侧效验：驻扎面板应出现「堂口」
    return document.querySelector('#religion-panel').textContent.includes('堂口');
  });
  if (!live) throw new Error('orgLive 后 UI 未出现堂口');
  return s;
});
await step(page, '5a 招募宗室线程至槽满（lv0 槽=3）', async () => {
  // v4.6.66：招募改 FP 消耗——备足 FP（3 名约 300+405+547=1252）
  await page.evaluate(() => { window.S.faith = Math.max(window.S.faith, 3000); });
  for (let i = 0; i < 3; i++) {
    await page.evaluate(() => { window.S.religion._tab = 'zhongtu'; window.__R.tab('religion'); });
    await page.evaluate(() => window.__R.tick(0.02));
    const r2 = await page.evaluate(() => {
      const el = document.querySelector('#religion-panel [data-duty-recruit="xuanmen"]');
      if (!el) return { err: '招募按钮不存在' };
      el.click();
      return { n: (window.S.cultists || []).filter(c => c.org === 'xuanmen').length };
    });
    if (r2 && r2.err) throw new Error(r2.err);
    if (r2.n < i + 1) throw new Error('招募未落账: ' + r2.n);
  }
  const n = await page.evaluate(() => (window.S.cultists || []).filter(c => c.org === 'xuanmen').length);
  if (n !== 3) throw new Error('宗室线程 != 3（lv0 槽）: ' + n);
  return { pilgrims: n, note: '槽位=3+2×堂口lv' };
});
await step(page, '4 组织升级 lv1（驻扎 3≥3 + 5 天工期）', async () => {
  await page.evaluate(() => { window.S.religion._tab = 'zhongtu'; window.__R.tab('religion'); });
  const r = await page.evaluate(() => {
    const el = document.querySelector('[data-org-upg="xuanmen"]');
    if (!el) return { err: '扩充按钮不存在' };
    const cls = el.className;
    el.click();
    return { cls };
  });
  if (r.err) throw new Error(r.err);
  await page.evaluate(() => window.__R.tick(5.2)); // 5 天工期 + 0.2 缓冲
  await page.evaluate(() => { window.__R.tab('shop'); window.__R.tab('religion'); });
  const st = await page.evaluate(() => ({ lv: (window.S.religion.orgs.xuanmen || {}).lv, building: !!(window.S.religion.orgs.xuanmen || {}).startedAt }));
  if (st.lv !== 1) throw new Error('堂口未升级 lv=0 ' + JSON.stringify(st));
  return { ...st, slotsNow: 5 };
});
await step(page, '5a2 补招至 5（lv1 槽=5）', async () => {
  for (let i = 0; i < 2; i++) {
    await page.evaluate(() => { window.S.religion._tab = 'zhongtu'; window.__R.tab('religion'); });
    await page.evaluate(() => window.__R.tick(0.02));
    await page.evaluate(() => {
      const el = document.querySelector('#religion-panel [data-duty-recruit="xuanmen"]');
      if (!el) throw new Error('招募按钮不存在');
      el.click();
    });
    await page.evaluate(() => window.__R.tick(0.02));
  }
  const n = await page.evaluate(() => (window.S.cultists || []).filter(c => c.org === 'xuanmen').length);
  if (n !== 5) throw new Error('宗室线程 != 5（lv1 槽）: ' + n);
  return { pilgrims: n };
});
await step(page, '5b 宗室运行真实发生（FP 扣账 + 忠诚度产出）', async () => {
  // 备足 FP（5 线程 0.5 FP/s × 1 游戏天=1440s 需 720）——FP 不足会触发断供，测不出产出
  await page.evaluate(() => { window.S.faith = 4000; });
  const f0 = await page.evaluate(() => window.S.faith);
  const l0 = await page.evaluate(() => ((window.S.religion.orgs || {}).xuanmen || {}).loyalty || 0);
  await page.evaluate(() => window.__R.tick(1)); // 1 天运行
  const s = await page.evaluate(([f0, l0]) => ({
    duty: (window.S.cultists || []).filter(c => c.org === 'xuanmen' && !c.off).length,
    faithNet: Math.round(window.S.faith - f0),
    loyaltyGain: Math.round((((window.S.religion.orgs || {}).xuanmen || {}).loyalty || 0) - l0),
    dutyLedger: window.S.religion.duty ? { state: window.S.religion.duty.state, days: +window.S.religion.duty.days.toFixed(2), off: window.S.religion.duty.off, supplyDays: +(window.S.religion.duty.supplyDays || 0).toFixed(2) } : null,
    faithNow: Math.round(window.S.faith),
  }), [f0, l0]);
  console.log('    [5b dump]', JSON.stringify(s.dutyLedger), 'f0=', f0, 'faithNow=', s.faithNow, 'loyaltyGain=', s.loyaltyGain);
  if (s.duty !== 5) throw new Error('宗室线程 != 5: ' + JSON.stringify(s));
  if (s.loyaltyGain <= 0) throw new Error('忠诚度无产出');
  if (s.dutyLedger.state === 'dead') throw new Error('1 天运行即断供（FP 备量不足？）');
  return s;
});
await step(page, '5c 停供/召回开关真实生效', async () => {
  await page.evaluate(() => { window.S.religion._tab = 'zhongtu'; window.__R.tab('religion'); window.__R.click('[data-org-toggle="xuanmen"]'); });
  await page.evaluate(() => window.__R.tick(0.05));
  const off = await page.evaluate(() => { const d = window.S.religion.duty; return d && d.off && d.off.xuanmen ? 1 : 0; });
  await page.evaluate(() => { window.S.religion._tab = 'zhongtu'; window.__R.tab('religion'); window.__R.click('[data-org-toggle="xuanmen"]'); }); // 再开
  await page.evaluate(() => window.__R.tick(0.05));
  if (off !== 1) throw new Error('停供未生效 off=' + off);
  return { offToggle: true };
});

// ── 阶段 6：对决组合拳 ────────────────────────────────────────────────
await step(page, '6a 投喂筹码（一次清空忠诚，v4.6.68）', async () => {
  await page.evaluate(() => { window.S.religion._tab = 'zhongtu'; window.__R.tab('religion'); window.S.religion.orgs.xuanmen.loyalty = Math.max(window.S.religion.orgs.xuanmen.loyalty || 0, 900); });
  await page.evaluate(() => { window.S.religion._tab = 'zhongtu'; window.__R.tab('religion'); window.__R.click('[data-org-feed="xuanmen"]'); });
  await page.evaluate(() => window.__R.tick(0.02));
  const chips = await page.evaluate(() => ((window.S.religion.orgs || {}).xuanmen || {}).chips || 0);
  const loy = await page.evaluate(() => ((window.S.religion.orgs || {}).xuanmen || {}).loyalty || 0);
  if (chips < 100) throw new Error('筹码未到账 chips=' + chips);
  if (loy > 1) throw new Error('忠诚未清空 loy=' + loy);
  return { chips, loy };
});
await step(page, '6b 贴线触发对决：胜方烧 25% + 冷却 10 天', async () => {
  // v4.6.66：筹码收益含发源地建筑加成（xuelang lv1 → chipMult 1.35），烧 25% 期望按实收筹码算
  const chipsBefore = await page.evaluate(() => (((window.S.religion.orgs || {}).xuanmen || {}).chips) || 0);
  await page.evaluate(() => { window.S.religion.rivalry = { zhongtu: { diff: 309 } }; });
  await page.evaluate(() => window.__R.tick(0.2));
  const s = await page.evaluate(() => {
    const r = window.S.religion.rivalry.zhongtu, o = window.S.religion.orgs;
    return { wins: (o.xuanmen || {}).wins,
      chipsAfter: (o.xuanmen || {}).chips, coolUntil: r.coolUntil, days: window.S.religion.duty.days,
      diff: r.diff, feed: (window.S.religion.chron.feed || []).map(f => f.txt).slice(-1)[0] };
  });
  if (!s.wins) throw new Error('对决未发生: ' + JSON.stringify(s));
  if (!(s.coolUntil > s.days)) throw new Error('冷却未写');
  if (Math.abs(s.chipsAfter - chipsBefore * 0.75) > 0.01) throw new Error(`胜方筹码未按 25% 烧 chipsBefore=${chipsBefore} chipsAfter=${s.chipsAfter}`);
  return s;
});
await step(page, '6c 冷却期内不二场（diff 贴线也不触发）', async () => {
  await page.evaluate(() => { window.S.religion.rivalry.zhongtu.diff = 309; });
  await page.evaluate(() => window.__R.tick(2));
  const wins = await page.evaluate(() => (window.S.religion.orgs.xuanmen || {}).wins || 0);
  if (wins !== 1) throw new Error('冷却期内二次对决 wins=' + wins);
  return { cooledOk: true };
});

// ── 阶段 7：战线推进（只耗 FP）───────────────────────────────────────
await step(page, '7 战步 s1 推进：只消耗 FP、不发 EP', async () => {
  await page.evaluate(() => { window.S.faith = Math.max(window.S.faith, 10000); });
  await page.evaluate(() => { window.S.religion._tab = 'zhongtu'; window.__R.tab('religion'); window.__qa.sim.render(); });
  const ep0 = await page.evaluate(() => window.S.ep);
  const info = await page.evaluate(() => {
    window.S.religion._tab = 'zhongtu'; window.__R.tab('religion');
    const el = document.querySelector('[data-chron-step="zhongtu"][data-chron-stepid="s1"]');
    if (!el) return { err: 's1 按钮不存在' };
    const cls = el.className;
    window.S.faith = Math.max(window.S.faith, 10000);
    const ep0 = window.S.ep, faith0 = window.S.faith;
    el.click();
    const line = window.S.religion.chron.lines.zhongtu;
    return { cls, epGot: Math.round(window.S.ep - ep0), faithPaid: Math.round(faith0 - window.S.faith),
      s1: (line.steps.era1 || {}).s1, eraState: line.eraState,
      feed: (window.S.religion.chron.feed || []).slice(-1).map(f => f.txt)[0],
      faith: Math.round(window.S.faith) };
  });
  if (info.err) throw new Error(info.err);
  await page.evaluate(() => window.__R.tick(0.05));
  const s = { s1: info.s1, paid: info.faithPaid, got: info.epGot, info };
  if (s.s1 !== 'done') throw new Error('s1 未完成: ' + JSON.stringify(s));
  if (s.paid !== 5000) throw new Error('FP 消耗应为 stepCost(500)=5000: ' + s.paid);
  if (s.got !== 0) throw new Error('推进不应发 EP: ' + s.got);
  return s;
});

// ── 阶段 8：封存 → 同步 → 二纪 dormant → 回忆 ─────────────────────────
await step(page, '8a 进新章（末章 8 之后）触发封存', async () => {
  await page.evaluate(() => { window.S.chapter = '9'; }); // 模拟推进（真实推进由主线做，此处只验宗教侧反应）
  await page.evaluate(() => window.__R.tick(0.2));
  const st = await page.evaluate(() => window.S.religion.chron.lines.zhongtu.eraState);
  if (st !== 'sealed') throw new Error('未封存 eraState=' + st);
  return { eraState: st };
});
await step(page, '8b 一键同步：补发剧情 + eraAfterSync 开二纪（ch9<12 → dormant）', async () => {
  await page.evaluate(() => { window.S.religion._tab = 'zhongtu'; window.__R.tab('religion'); window.__R.click('[data-chron-sync="zhongtu"]'); });
  await page.evaluate(() => window.__R.tick(0.1));
  const s = await page.evaluate(() => {
    const line = window.S.religion.chron.lines.zhongtu;
    return { eraState: line.eraState, eraIdx: line.eraIdx, s3: (line.steps.era1 || {}).s3,
      z2s1: (line.steps.era2 || {}).z2s1 };
  });
  if (s.eraState !== 'dormant') throw new Error('二纪应为 dormant(ch9<12): ' + JSON.stringify(s));
  if (s.s3 !== 'synced' || s.z2s1 !== 'pending') throw new Error('纪切换落账错: ' + JSON.stringify(s));
  return s;
});
await step(page, '8c 历史纪回忆：era2 玩完后重开节拍（pending 恢复）', async () => {
  // ch13 → era2 激活 → 推进 z2s1 → ch14 封存 → 同步 → era2 成为历史纪（synced）→ 回忆
  await page.evaluate(() => { window.S.chapter = '13'; window.S.faith = Math.max(window.S.faith, 45000); });
  await page.evaluate(() => window.__R.tick(0.2));
  await page.evaluate(() => { window.S.religion._tab = 'zhongtu'; window.__R.tab('religion'); window.__R.click('[data-chron-step="zhongtu"][data-chron-stepid="z2s1"]'); });
  await page.evaluate(() => window.__R.tick(0.1));
  await page.evaluate(() => { window.S.chapter = '14'; });
  await page.evaluate(() => window.__R.tick(0.2));
  await page.evaluate(() => { window.S.religion._tab = 'zhongtu'; window.__R.tab('religion'); window.__R.click('[data-chron-sync="zhongtu"]'); });
  await page.evaluate(() => window.__R.tick(0.1));
  await page.evaluate(() => { window.S.faith = Math.max(window.S.faith, 45000); window.S.religion._tab = 'zhongtu'; window.__R.tab('religion'); });
  const r = await page.evaluate(() => {
    const el = document.querySelector('[data-chron-recap="zhongtu"]:not([data-chron-era])');
    if (!el) return { err: '当前纪回忆按钮不存在（synced 横幅未渲染）' };
    el.click();
    return { ok: true };
  });
  if (r.err) throw new Error(r.err);
  await page.evaluate(() => window.__R.tick(0.1));
  const s = await page.evaluate(() => {
    const line = window.S.religion.chron.lines.zhongtu;
    return { z2s1: (line.steps.era2 || {}).z2s1, eraIdx: line.eraIdx };
  });
  if (s.z2s1 !== 'pending') throw new Error('回忆未重开 z2s1=' + JSON.stringify(s));
  return s;
});

// ── 阶段 9：大世界设施 ────────────────────────────────────────────────
await step(page, '9 修道工坊购买 + stepWorld 真实产 FP', async () => {
  // v4.6.64：宗室运行吃 FP——测世界产线时暂挂宗室 + 腾空 FP，隔离净流
  await page.evaluate(() => {
    window.S.religion._tab = 'overview'; window.__R.tab('religion');
    window.S.ep = Math.max(window.S.ep, 1e20);
    window.S.religion.duty.off.xuanmen = true; // 暂时停用宗室，避免掩盖世界产出
    window.S.faith = 100;
  });
  const f0 = await page.evaluate(() => window.S.faith);
  await page.evaluate(() => { window.S.religion._tab = 'overview'; window.__R.tab('religion'); window.__R.click('[data-world-buy="workshop"]'); });
  await page.evaluate(() => window.__R.tick(1));
  const s = await page.evaluate(f0 => {
    const owned = (window.S.religion.world || {}).workshop || 0;
    return { owned, faithGrew: window.S.faith > f0,
      feed: (window.S.religion.chron.feed || []).slice(-1).map(f => f.txt)[0] };
  }, f0);
  await page.evaluate(() => { window.S.religion.duty.off.xuanmen = false; }); // 恢复宗室
  if (s.owned < 1) throw new Error('工坊未购得: ' + JSON.stringify(s));
  if (!s.faithGrew) throw new Error('stepWorld 无产出');
  return s;
});

// ── 阶段 10：长挂机稳定性（30 游戏天真实 tick）────────────────────────
await step(page, '10 长挂机 30 天：零报错 + 账本健康', async () => {
  await page.evaluate(() => window.__R.tick(30));
  const s = await page.evaluate(() => {
    const rel = window.S.religion, chron = rel.chron || {};
    return {
      faith: Math.round(rel.faith), dutyDays: Math.round((rel.duty || {}).days || 0),
      pilgrims: (window.S.cultists || []).filter(c => c.org).length,
      feedLen: (chron.feed || []).length,
      lockOk: !!(chron.lines && chron.lines.zhongtu),
      dead: rel.dead || 0,
    };
  });
  if (s.feedLen > 200) throw new Error('feed 超 200 未截断: ' + s.feedLen);
  if (!s.lockOk) throw new Error('chron 账本损坏');
  return s;
});

// 终态
R.final = await page.evaluate(() => ({
  chapter: window.S.chapter, faith: Math.round(window.S.religion.faith),
  errors: (window.__stats || {}).errors || [],
}));
R.pageErrors = errs;
writeFileSync(REPORT, JSON.stringify(R, null, 2));
console.log(`\n宗教专项 playout：${R.steps.filter(s => s.ok).length}/${R.steps.length} 步通过 · pageError ${errs.length} · 报告 ${REPORT}`);
await browser.close();
if (R.errors.length || errs.length) process.exit(1);
