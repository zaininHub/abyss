// v4.6.9：模块级「日志/toast/局部刷新」注入集中到一处。
// 各业务模块不直接 import 主循环的 log/toast（避免循环依赖），由 bootstrap 在启动时注入。
import { setToastFn } from '../modules/shop.js';
import { setWageLogFn, setWageToastFn } from '../modules/wages.js';
import { setVehicleLogFn } from '../modules/vehicles.js';
import { setAiLogFn, setAiUiRefreshFn } from '../modules/ai.js';
import { setRelicsLogFn, setRelicsToastFn } from '../modules/relics.js';
import { setProjectLogFn } from '../modules/projects.js';
import { setReligionLogFn, setReligionToastFn } from '../modules/religions.js';
import { setDelveLogFn, setDelveToastFn } from '../modules/delve.js';
import { setCollapseHooks } from '../modules/economy.js';
import { setBazaarLogFn, setBazaarToastFn } from '../modules/bazaar.js';
import { setPetDeathNotify } from '../modules/pets.js'; // v4.6.30：饿死通知

export function wireModules({ log, toast, refreshShopItem, refreshV21Item, showCollapseChoice }) {
  setToastFn(toast);
  setWageLogFn(log);
  setWageToastFn(toast);
  setVehicleLogFn(log);
  setAiLogFn(log);
  setRelicsLogFn(log);
  setRelicsToastFn(toast);
  setAiUiRefreshFn(pick => {
    if (pick.kind === 'upgrade') refreshShopItem(pick.u);
    else if (pick.kind === 'building') refreshV21Item(pick.b);
  });
  setProjectLogFn(log);
  setReligionLogFn(log);
  setReligionToastFn(toast);
  setDelveLogFn(log);
  setCollapseHooks(log, toast, showCollapseChoice);
  setDelveToastFn(toast);
  setBazaarLogFn(log);
  setBazaarToastFn(toast);
  setPetDeathNotify(log, toast); // v4.6.30：异兽饿死 → 日志 + 弹提示
}
