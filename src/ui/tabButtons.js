// v4.6.7：顶栏 tab 按钮 → switchTab 的映射表（原先散落在 bindEvents 里各写一行）。
// v5.1.11：'offline' 下线——离线面板整块删除后已无 #tab-offline 面板，隐藏桩按钮一并移除。
export const TAB_BUTTONS = [
  'archive', 'pets', 'prestige', 'achievement', 'expedition', 'storyline', 'religion',
  'delve', 'rift-tab', 'mirror', 'shop', 'tech', 'rp', 'relics', 'policy',
];

export function bindTabButtons(switchTab, doc = document) {
  for (const id of TAB_BUTTONS) {
    doc.getElementById('btn-' + id)?.addEventListener('click', () => switchTab(id));
  }
}
