// v4.6.7：顶栏 tab 按钮 → switchTab 的映射表（16 个按钮原先散落在 bindEvents 里各写一行）。
export const TAB_BUTTONS = [
  'pets', 'prestige', 'achievement', 'offline', 'expedition', 'storyline', 'religion',
  'delve', 'rift-tab', 'bazaar', 'mirror', 'shop', 'tech', 'rp', 'relics', 'policy',
];

export function bindTabButtons(switchTab, doc = document) {
  for (const id of TAB_BUTTONS) {
    doc.getElementById('btn-' + id)?.addEventListener('click', () => switchTab(id));
  }
}
