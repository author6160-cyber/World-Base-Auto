/* ============================================================
 * 脚本构建（v3.1.0：世界基底 + 特殊系统 —— 共用世界书，脚本分开）
 * ------------------------------------------------------------
 * 历史：v2.18 起曾在**一份源 + 条件编译**下同时产出扮演版与上帝版
 *       （标记 /* @god-start *\/ … /* @god-end *\/）。
 *       v2.22.0 上帝版整体隔离封存 → 那套标记与双产物一并下线。
 *
 * 现在的形态：两个脚本各自一份源、各自一份产物（脚本分开；共用一本世界书 + 同一份设定存储）：
 *   源：script/编辑器.src.js    → 产物：世界基底-自动-设定编辑器脚本.js（世界基底面板）
 *   源：script/特殊系统.src.js  → 产物：特殊系统-面板脚本.js（特殊系统面板）
 *
 * 为什么还留着这个脚本而不是直接改产物：
 *   `_test/test-drift.mjs` / `test-special-drift.mjs` 靠 `--check` 守「产物 = 源」。
 *   改了源忘了重新生成，测试会直接报错，不会让仓库里躺着一份旧脚本。
 *
 * 用法：
 *   node script/build-scripts.mjs          生成两份产物
 *   node script/build-scripts.mjs --check  只比对（不一致就非零退出）
 * ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const JOBS = [
  { src: '编辑器.src.js', out: '世界基底-自动-设定编辑器脚本.js' },
  { src: '特殊系统.src.js', out: '特殊系统-面板脚本.js' },
];
const check = process.argv.includes('--check');

let bad = false;
for (const job of JOBS) {
  const SRC = path.join(__dirname, job.src);
  const OUT = path.join(ROOT, job.out);
  const src = fs.readFileSync(SRC, 'utf8');

  /* 守卫：封存后的源里不该再出现条件编译标记 —— 出现说明有人把旧版粘回来了。 */
  const marks = (src.match(/@god-(start|end)|@roleplay-(start|end)/g) || []);
  if (marks.length) {
    console.error('✗ ' + job.src + ' 里出现了条件编译标记（' + marks.join('、') + '）—— 双版构建已下线，请删掉这些行。');
    process.exit(1);
  }

  const old = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : null;
  const lines = src.split('\n').length;

  if (old === src) {
    console.log(path.basename(OUT) + '：产物 = 源（' + lines + ' 行）');
  } else if (check) {
    console.error('✗ 产物与源不一致（改了源忘了 build）：' + path.basename(OUT));
    bad = true;
  } else {
    fs.writeFileSync(OUT, src, 'utf8');
    console.log('写入 ' + path.basename(OUT) + '（' + lines + ' 行）');
  }
}
if (bad) process.exit(1);
