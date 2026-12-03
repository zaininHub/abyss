// v1.3 模块 C：线程薪资四态状态机（主循环 tick 驱动；v2.8.1 参数调长：欠薪 60s 休眠 / 休眠 30min 流失预警 / 恢复缓冲 60s / 补偿门槛 60s）
// 状态表（v2.5.2/3 参数）：
//   ok      满薪运行（绿）  EP ≥ 30s 薪资，无惩罚
//   debt    欠薪降效（黄）  EP < 30s 薪资，产出 ×debtMult，薪资按余额比例扣（可扣至 0）
//   dormant 强制休眠（橙）  连续欠薪 ≥60s，产出 ×0.3 温和产出，保命成本 = 薪资 ×keepCostMult
//   losing  流失预警（红）  休眠 ≥1800s，每 60s loseChancePerMin 概率流失 1 线程
// 恢复：EP ≥ 3min 薪资；休眠/流失恢复经「欠薪（缓冲 60s）→ 满薪」，欠薪直接恢复（30s/3min 双阈值天然防抖）
// 转机：休眠或流失预警持续 ≥60s 后恢复，触发补偿 buff（产出 ×restBonusMult 持续 restBonusSec，默认 ×1.5/120s）
import { S } from '../state.js';
import { BALANCE } from '../data/balance.js';
import { staffSalaryPerSec, wageDebtMult, wageKeepCostMult, wageLoseChance, fmt } from './economy.js';
import { crewPush } from './crew.js'; // v3.1.0 反馈③：班组流水（状态切换写入班组事件）
import { ledgerTake, ledgerPeek } from '../core/flowEngine.js'; // v4.6.25 反馈③：扣薪并入帧内流水，与产出同帧互抵
import { shapeMoodPlan, MOOD_RANK } from '../data/shapes.js'; // v4.1.0 异形心境参数包（纯数据，不读宗教状态机）

let logFn = null;
let toastFn = null;
export function setWageLogFn(fn, st = S) { logFn = fn; }
export function setWageToastFn(fn, st = S) { toastFn = fn; }
function wlog(msg, cls, st = S) { if (logFn) logFn(`[薪资] ${msg}`, cls); }

function resetWageState(w, st = S) {
  w.state = 'ok'; w.debtSec = 0; w.dormantSec = 0; w.bufferSec = 0; w.loseTimer = 0; w.transition = 0;
}

export function tickWages(dt, st = S) {
  const w = st.wageState;
  if (!w) return;
  const W = BALANCE.thread.wages;

  // 无线程：一切归位
  if (st.cultists.length === 0) {
    if (w.state !== 'ok') { resetWageState(w); }
    return;
  }

  const salary = staffSalaryPerSec(st);          // 每秒薪资
  const warnLine = salary * W.warnSec;           // 黄线：10s 薪资
  const recoverLine = salary * W.recoverSec;     // 恢复线：60s 薪资

  // ---- 扣薪 ----
  // v4.6.25 反馈③：扣薪不再直扣余额，而是记入帧内流水——与同帧产出互抵，
  //   帧尾 settleResources 按「净变化」一次性落账。此前帧中瞬扣会把 EP 打到 0，
  //   触发 debt → dormant → 产出归零的死锁（ch4 实测 D3 起购买冻结、班组流失）。
  //   阈值判断（warnLine/recoverLine）用「余额 + 帧内净水位」评估，语义与旧直扣一致。
  const epNow = (st.ep || 0) + ledgerPeek('ep');
  if (w.state === 'ok' || w.state === 'debt') {
    // 满薪/欠薪：按余额比例扣（可扣至 0）
    ledgerTake('ep', Math.min(epNow, salary * dt));
  } else {
    // 休眠/流失预警：只扣保命成本
    ledgerTake('ep', Math.min(epNow, salary * wageKeepCostMult() * dt));
  }
  // v4.3.23 反馈①：领导津贴独立实扣段删除——津贴机制下线，领导消耗并入普通薪资
  //  （staffSalaryPerSec 内领导按同产出同口径计薪，跟随薪资四态状态机）。

  // ---- 状态迁移 ----
  if (w.state === 'ok') {
    const epView = (st.ep || 0) + ledgerPeek('ep');
    if (epView < warnLine) {
      // v2.8.7：状态转换需要时间——EP 跌破黄线后维持 5s 过渡再进入欠薪，避免瞬间切换
      w.transition = (w.transition || 0) + dt;
      if (w.transition >= W.transitionSec) {
        w.state = 'debt'; w.debtSec = 0; w.bufferSec = 0; w.transition = 0;
        wlog(`EP 余额不足（低于 ${W.warnSec}s 薪资），线程欠薪降效：产出 ×${wageDebtMult()}`, 'bad');
        crewPush('班组进入欠薪降效——线程产出下滑，尽快回血', 'bad'); // v3.1.0 反馈③
      }
    } else {
      w.transition = 0;
    }
  }

  if (w.state === 'debt') {
    const epView2 = (st.ep || 0) + ledgerPeek('ep');
    if (epView2 >= recoverLine) {
      if (w.bufferSec > 0) {
        // 休眠恢复缓冲期：倒计时结束后回到满薪
        w.bufferSec = Math.max(0, w.bufferSec - dt);
        if (w.bufferSec <= 0 && epView2 >= recoverLine) {
          resetWageState(w);
          wlog('恢复缓冲结束，线程回到满薪运行', 'good');
          crewPush('班组恢复满薪运行', 'good'); // v3.1.0 反馈③
        }
      } else {
        // v2.8.7：常规欠薪恢复同样走 5s 过渡（不瞬间回满薪）
        w.transition = (w.transition || 0) + dt;
        if (w.transition >= W.transitionSec) {
          resetWageState(w);
          wlog('EP 回到安全线（≥60s 薪资），线程恢复满薪', 'good');
          crewPush('EP 回到安全线，班组恢复满薪', 'good'); // v3.1.0 反馈③
        }
      }
    } else if (epView2 < recoverLine && w.bufferSec <= 0) {
      // v2.8.7：只要未达恢复线即持续累计欠薪（原仅 <warnLine 才累计——中间态倒计时卡住）
      w.transition = 0;
      w.debtSec += dt;
      if (w.debtSec >= W.dormantAfterSec) {
        w.state = 'dormant'; w.dormantSec = 0; w.loseTimer = 0;
        wlog(`连续欠薪 ${W.dormantAfterSec}s，线程强制休眠：产出 ×0，仅扣保命成本（×${wageKeepCostMult()}）`, 'bad');
        crewPush('班组被迫强制休眠——产出归零，只扣保命成本', 'bad'); // v3.1.0 反馈③
      }
    } else if (w.bufferSec > 0 && epView2 < warnLine) {
      // 缓冲期内资金再度告急：取消缓冲，回到普通欠薪
      w.bufferSec = 0;
    }
  }

  // v2.5.6 review：休眠补偿（dormant/losing 恢复共用）——持续 ≥30s 后恢复即触发
  function grantRestBonus(w, st = S) {
    if ((w.dormantSec || 0) >= 60) { // v2.8.1：补偿门槛 30s→60s（转换节奏放缓后同步）
      st.restBonusMult = W.restBonusMult || 1.5;
      st.restBonusUntil = Date.now() + (W.restBonusSec || 60) * 1000;
      wlog(`休眠 ${Math.round(w.dormantSec)}s 后恢复：获得休眠补偿，产出 ×${st.restBonusMult} 持续 ${W.restBonusSec || 120}s`, 'good');
      if (toastFn) toastFn('😴 休眠补偿：恢复后产出 ×1.5（120s）');
    }
  }

  if (w.state === 'dormant') {
    const epView2 = (st.ep || 0) + ledgerPeek('ep');
    if (epView2 >= recoverLine) {
      grantRestBonus(w);
      w.state = 'debt'; w.debtSec = 0; w.bufferSec = W.bufferSec;
      wlog(`EP 回到安全线，休眠缓解：${W.bufferSec}s 缓冲后恢复满薪`, 'good');
      crewPush('EP 回到安全线，班组从休眠中缓解', 'good'); // v3.1.0 反馈③
    } else {
      w.dormantSec += dt;
      if (w.dormantSec >= W.loseAfterSec) {
        w.state = 'losing'; w.loseTimer = 0;
        wlog(`休眠持续 ${W.loseAfterSec}s，进入流失预警：每 60s ${Math.round(wageLoseChance() * 100)}% 概率流失 1 线程`, 'bad');
        crewPush('班组进入流失预警——再不回血就要有人离开', 'bad'); // v3.1.0 反馈③
        if (toastFn) toastFn('⚠️ 流失预警：线程可能流失！');
      }
    }
  }

  if (w.state === 'losing') {
    const epView2 = (st.ep || 0) + ledgerPeek('ep');
    if (epView2 >= recoverLine) {
      // v2.5.6 review：流失预警恢复同样触发休眠补偿（转机一致，dormantSec 在预警期持续累计）
      grantRestBonus(w);
      w.state = 'debt'; w.debtSec = 0; w.bufferSec = W.bufferSec;
      wlog(`EP 回到安全线，休眠缓解：${W.bufferSec}s 缓冲后恢复满薪`, 'good');
      crewPush('EP 回到安全线，班组从休眠中缓解', 'good'); // v3.1.0 反馈③
    } else {
      w.dormantSec += dt;
      w.loseTimer += dt;
      if (w.loseTimer >= 60) {
        w.loseTimer -= 60; // 流失后计数重置，下次判定仍在 60s 后
        if (Math.random() < wageLoseChance() && st.cultists.length > 0) {
          const lost = st.cultists.pop();
          // v4.3.11 反馈③：记录流失名单（本局，尾部最新），供「离职礼盒召回」按名字带回；
          //   run 级数据挂 wageState（本局重置键）不新增顶层字段
          if (!Array.isArray(w.lostLog)) w.lostLog = [];
          w.lostLog.push({ name: lost.name, at: Date.now() });
          if (w.lostLog.length > 20) w.lostLog.shift(); // 只留最近 20 名，防长局膨胀
          if (st.cultists.length === 0) resetWageState(w);
          wlog(`线程【${lost.name}】在休眠中流失（余额 ${fmt(st.ep)} EP）`, 'bad');
          crewPush(`【${lost.name}】在休眠中流失了${lost.earned ? `（累计贡献 ${fmt(lost.earned)} EP）` : ''}`, 'bad'); // v3.1.0 反馈③：个人档案式流失记录
          if (toastFn) toastFn(`线程【${lost.name}】流失了！`);
        }
      }
    }
  }

  // ---- 个体 mood（与四态正交叠加） ----
  // v4.1.0 异形：组织异形显形时改写心境游走（data/shapes.js 提供纯参数包，本文件不读宗教状态机）。
  // 基础行为保持逐字一致：timer 到期后进入「每帧 10% 判定」的重掷窗，掷中才重置 30~90s。
  if (w.state === 'ok') {
    const plan = shapeMoodPlan(st);
    // 圣库/约印的「复薪归还」：欠薪跌落的线程在回到满薪当帧修复（圣库=归还巅峰，约印=托底高效）
    if (plan.memoryBest || plan.floor) {
      for (const c of st.cultists) {
        if (plan.memoryBest && c.mood === '死锁' && c._shapeBest) c.mood = c._shapeBest; // 复薪归还：死锁→曾达最佳
        if (plan.floor && (MOOD_RANK[c.mood] || 0) < MOOD_RANK['高效']) c.mood = '高效'; // 约印托底：低于高效拉回高效
        if (plan.memoryBest && (c.mood === '超频' || c.mood === '优化')) c._shapeBest = c.mood; // 记忆登记（择优保存）
      }
    }
    if (plan.kind === 'sync') {
      // 信条：全员同拍——按队首非「超频」线程的时钟判定一次，全队共变同一心境
      const lead = st.cultists.find(c => c.mood !== '超频');
      if (lead && lead.moodTimer <= 0 && Math.random() < plan.chance) {
        const mood = plan.pool[Math.floor(Math.random() * plan.pool.length)];
        for (const c of st.cultists) {
          if (c.mood === '超频') continue;
          c.mood = mood;
          c.moodTimer = 30 + Math.random() * 60;
        }
      }
    } else {
      for (const c of st.cultists) {
        c.moodTimer -= dt;
        if (c.moodTimer > 0 || c.mood === '超频') continue;
        const chance = (plan.huntLow && (MOOD_RANK[c.mood] || 0) <= MOOD_RANK['正常']) ? plan.huntLow : plan.chance;
        if (Math.random() >= chance) continue;
        let pool = plan.floor ? plan.floorPool : plan.pool;
        if (plan.ratchet) {
          pool = pool.filter(m => (MOOD_RANK[m] || 0) > (MOOD_RANK[c.mood] || 0));
          if (pool.length === 0) continue; // 已在最高处，无可掷
        }
        c.mood = pool[Math.floor(Math.random() * pool.length)];
        c.moodTimer = 30 + Math.random() * 60;
      }
    }
  } else {
    // 欠薪及以下：正常/阻塞线程死锁（与 v2.1 语义一致）
    for (const c of st.cultists) {
      if (c.mood === '正常' || c.mood === '阻塞') c.mood = '死锁';
    }
  }
}
