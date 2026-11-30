// v4.6.10：编译器神殿代码雨（背景粒子）从 main.js 抽出。
// 只在拥有 compiler_temple 时绘制；标签页隐藏时跳过（省 CPU/电池）。
const CHARS = '01<>/\\{}[]=+*#%&αβγδεθλμπΣΩ§¶†‡';
const FONT = 18;

export function createCodeRain({ getS }) {
  let started = false;
  let timer = null;

function ensure() {
  const canvas = document.getElementById('code-rain');
  if (!canvas) return;
  const S = getS();
  const owned = (S.upgrades && S.upgrades.compiler_temple) >= 1;
  if (!owned) {
    canvas.style.display = 'none';
    if (timer) { clearInterval(timer); timer = null; }
    started = false;
    return;
  }
  if (started) return;
  started = true;
  canvas.style.display = '';
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  const ctx = canvas.getContext('2d');
  const CHARS = '01<>/\\{}[]=+*#%&αβγδεθλμπΣΩ§¶†‡';
  const COLS = Math.floor(canvas.width / 10); // v2.8.26：列距 16→10——1440 宽 144 列，字符雨密度再翻倍（上一轮截图仍被用户判定「没有」）
  // v2.9.1 impeccable：列速随机化（0.22~0.48）——同屏字符流速参差，破除整齐感，更接近 Matrix 真实雨幕
  const drops = new Array(COLS).fill(0).map(() => ({ y: Math.random() * -80, v: 0.22 + Math.random() * 0.26 }));
  const drops2 = new Array(COLS).fill(0).map(() => ({ y: Math.random() * -80 + 40, v: 0.22 + Math.random() * 0.26 })); // 双层雨：每列两串字符错位下落，同屏字符 ×2
  const FONT = 18; // 18px 配合 10px 列距——字符紧凑成流
  // resize 重设画布尺寸
  window.addEventListener('resize', () => { canvas.width = window.innerWidth; canvas.height = window.innerHeight; });
  timer = setInterval(() => {
    if (!started) return;
    if (document.hidden) return; // v2.9.0 优化⑤：标签页隐藏时跳过绘制（节省 CPU/电池，回归前台无缝续绘）
    ctx.fillStyle = 'rgba(8,6,14,0.10)'; // 拖尾加深——字符尾迹连成光流
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.font = 'bold ' + FONT + 'px monospace';
    for (let i = 0; i < COLS; i++) {
      const ch = CHARS[Math.floor(Math.random() * CHARS.length)];
      const d = drops[i];
      const y = d.y * FONT;
      // v2.9.1 impeccable：偶发紫色「故障」字符（~2%）——破除纯青单调，呼应深渊紫主题
      const glitch = Math.random() < 0.02;
      ctx.fillStyle = glitch ? 'rgba(163,113,247,1)' : 'rgba(102, 255, 224, 1)';
      ctx.fillText(ch, i * 10, y);
      ctx.fillStyle = 'rgba(230, 255, 250, 1)'; // 列首白光
      ctx.fillText(ch, i * 10, y - FONT);
      d.y += d.v;
      if (y > canvas.height && Math.random() > 0.972) d.y = 0;
      const d2 = drops2[i];
      const y2 = d2.y * FONT;
      ctx.fillStyle = 'rgba(80, 220, 200, 0.95)';
      ctx.fillText(CHARS[Math.floor(Math.random() * CHARS.length)], i * 10, y2);
      d2.y += d2.v;
      if (y2 > canvas.height && Math.random() > 0.972) d2.y = 0;
    }
  }, 60);
}

  return { ensure, get started() { return started; }, stop() { started = false; if (timer) { clearInterval(timer); timer = null; } } };
}
