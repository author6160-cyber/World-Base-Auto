/* ============================================================
 * 世界基底（自动） · 原生扩展防漂移与仓库整洁守卫（v6.5.0）
 * ------------------------------------------------------------
 * 当前仓库形态 = 纯 SillyTavern 原生扩展（index.js / style.css / ext/* / books/*）
 *   + 编辑器模块化源码 script/src/*（由 ext/build-ext.mjs 组装为 script/编辑器.src.js 与 ext/editor.js）
 *   （旧工具卡 / 重复根产物 / 离线桌面编辑器已移除）。
 * 本守卫确保：
 *   1. ext/build-ext.mjs --check 与 books/build.mjs --check 通过（产物对齐单一真源）
 *   2. 全部源/产物/核心文档文件纯 LF（含 script/src/*、世界书 JSON、构建脚本、README / CHANGELOG）
 *   3. script/编辑器.src.js 语法合法、无旧条件编译标记与废弃表头
 *   4. DEFAULT_CATS 在编辑器源码与 _test/check-world.mjs 中完全一致
 *   5. 已清理的旧根产物不再回潮；废弃分支 / 版本口径声明常驻
 *   6. v6.5.0 回潮守卫：index.js 不再出现硬编码 2800 / 5 条 / 3.2.0；09-panel.css 括号与 @media 闭合
 *
 * 跑法： node _test/test-drift.mjs
 * ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { CAT_DEFAULT_PROMPTS } from '../ext/rules.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

let pass = 0, fail = 0;
const check = (n, c, e) => c ? (pass++, console.log('  PASS  ' + n))
                            : (fail++, console.log('  FAIL  ' + n + (e ? '  >> ' + e : '')));

console.log('\n=== 1. 单一真源 → 原生扩展产物一致性 ===');
{
  let ok = true, msg = '';
  try { execFileSync(process.execPath, [path.join(ROOT, 'ext', 'build-ext.mjs'), '--check'], { stdio: 'pipe' }); }
  catch (e) { ok = false; msg = String(e.stderr || e.stdout || e.message).slice(0, 200); }
  check('★★ ext/build-ext.mjs --check 通过（rules.js / editor.js / manifest.json）', ok, msg);
  let okBooks = true, msgBooks = '';
  try { execFileSync(process.execPath, [path.join(ROOT, 'books', 'build.mjs'), '--check'], { stdio: 'pipe' }); }
  catch (e) { okBooks = false; msgBooks = String(e.stderr || e.stdout || e.message).slice(0, 200); }
  check('★★ books/build.mjs --check 通过（世界书产物与 books/frag 同步）', okBooks, msgBooks);
}

console.log('\n=== 2. 行尾一致性（严禁混用 CRLF 与 LF）===');
{
  const fragFiles = fs.readdirSync(path.join(ROOT, 'books', 'frag'))
    .filter((f) => f.endsWith('.md'))
    .map((f) => path.join('books', 'frag', f));
  const subDir = path.join(ROOT, 'books', 'sub');
  const subFiles = fs.existsSync(subDir)
    ? fs.readdirSync(subDir).filter((f) => f.endsWith('.md')).map((f) => path.join('books', 'sub', f))
    : [];
  const srcFiles = fs.readdirSync(path.join(ROOT, 'script', 'src'))
    .map((f) => path.join('script', 'src', f));
  const checkFiles = [
    'manifest.json',
    'package.json',
    'index.js',
    'style.css',
    'books/build.mjs',
    'books/世界基底-自动-世界书.json',
    'ext/build-ext.mjs',
    'ext/shared.js',
    'script/编辑器.src.js',
    'ext/rules.js',
    'ext/editor.js',
    '_test/run-all.mjs',
    '.github/workflows/ci.yml',
    'README.md',
    'CHANGELOG.md',
    '经验库/README.md',
    ...srcFiles,
    ...fragFiles,
    ...subFiles,
  ];
  for (const rel of checkFiles) {
    const raw = fs.readFileSync(path.join(ROOT, rel));
    const crlf = (raw.toString('latin1').match(/\r\n/g) || []).length;
    const lf = raw.toString('latin1').split('\n').length - 1 - crlf;
    check('★ ' + rel + ' 纯 LF（CRLF=' + crlf + ' / LF=' + lf + '）', crlf === 0, '检测到 CRLF=' + crlf);
  }
}

console.log('\n=== 3. 源码合法性与无废弃残留 ===');
{
  const editorSrc = fs.readFileSync(path.join(ROOT, 'script', '编辑器.src.js'), 'utf8');
  const checkWorldSrc = fs.readFileSync(path.join(ROOT, '_test', 'check-world.mjs'), 'utf8');

  let editorOk = true, editorErr = '';
  try { new Function(editorSrc); } catch (e) { editorOk = false; editorErr = e.message; }
  check('★★ script/编辑器.src.js 语法合法', editorOk, editorErr);

  for (const [label, src] of [['编辑器源', editorSrc]]) {
    check('★ ' + label + ' 无条件编译标记（@god-start/@roleplay-start）',
      !/@god-(start|end)|@roleplay-(start|end)/.test(src));
    check('★ ' + label + ' 无已废弃表头（【世界基底 · 当前设定】）',
      !src.includes('【世界基底 · 当前设定】'));
  }

  const pickEditorCats = (src) => {
    const m = src.match(/const\s+CAT_DEFS\s*=\s*(\[[\s\S]*?\n  \]);\s*\n\s*const\s+CAT_NAMES/);
    if (!m) throw new Error('编辑器找不到 CAT_DEFS');
    return new Function('return ' + m[1])().map((d) => d.name);
  };
  const pickCheckCats = (src) => {
    const m = src.match(/const\s+CAT_NAMES\s*=\s*(\[[^\]]*\])\s*;/);
    if (!m) throw new Error('check-world 找不到 CAT_NAMES');
    return new Function('return ' + m[1])();
  };
  const catsEditor = pickEditorCats(editorSrc);
  const catsCheck = pickCheckCats(checkWorldSrc);
  check('★★ 固定 8 类（CAT_DEFS 派生）在编辑器源码与 check-world.mjs 中完全一致',
    JSON.stringify(catsEditor) === JSON.stringify(catsCheck),
    JSON.stringify(catsEditor) + ' vs ' + JSON.stringify(catsCheck));
  check('★★ 固定 8 类恰好 8 个且顺序锁死',
    JSON.stringify(catsEditor) === JSON.stringify(['世界规则', '地理环境', '律法制度', '势力组织', '角色', '器物', '历史', '力量体系']),
    JSON.stringify(catsEditor));
}

console.log('\n=== 3b. 分类默认提示词：编辑器源码与 ext/rules.js 一致（防漂移） ===');
{
  const editorSrc2 = fs.readFileSync(path.join(ROOT, 'script', '编辑器.src.js'), 'utf8');
  const m = editorSrc2.match(/const CAT_DEFAULT_PROMPTS = (\{[\s\S]*?\n  \});/);
  let got = null;
  try { got = m ? new Function('return ' + m[1])() : null; } catch (e) { got = null; }
  check('★★ 编辑器 CAT_DEFAULT_PROMPTS 与 ext/rules.js 导出逐项一致',
    !!got && JSON.stringify(got) === JSON.stringify(CAT_DEFAULT_PROMPTS),
    got ? Object.keys(got).join(',') : 'parse failed');
}

console.log('\n=== 4. 已退役旧根产物不再回潮 ===');
{
  const retired = [
    '世界基底-自动-工具卡.png',
    '世界基底-自动-工具卡.json',
    '世界基底-自动-工具卡.miora',
    '桌面编辑器文档',
    '桌面编辑器.html',
    '_test/test-desktop.mjs',
    '世界基底-自动-设定编辑器脚本.js',
    '特殊系统-面板脚本.js',
    '世界基底-自动-世界书.json',
    '世界基底-自动-卡内正则.json',
    '_card',
  ];
  for (const rel of retired) {
    check('★ 已移除：' + rel, !fs.existsSync(path.join(ROOT, rel)));
  }
}

console.log('\n=== 5. 废弃分支 / 版本口径声明常驻（防再把 archive/v4、archive/v5 当成当前主线）===');
{
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  const expReadme = fs.readFileSync(path.join(ROOT, '经验库', 'README.md'), 'utf8');
  check('★★ README 写明 archive/v4、archive/v5 已废弃（DEPRECATED）且与当前主线不是同一套架构',
    /已废弃/.test(readme) && /DEPRECATED/.test(readme) && /archive\/v4/.test(readme) && /archive\/v5/.test(readme) && /不是同一套架构/.test(readme));
  check('★ README 写明当前主线在 v3.2 基线上重建并重新编号（v4.0.x / v5.0.0）',
    /v3\.2/.test(readme) && /重新编号/.test(readme) && /v4\.0\.x/.test(readme) && /v5\.0\.0/.test(readme));
  check('★ 经验库 README 含版本号口径（v2/v1 指 sjda_base schema 版本）+ 已废弃声明',
    /版本号口径/.test(expReadme) && /schema/.test(expReadme) && /已废弃/.test(expReadme));
}

console.log('\n=== 6. v6.5.0 回潮与 CSS 括号守卫 ===');
{
  const idx = fs.readFileSync(path.join(ROOT, 'index.js'), 'utf8');
  check('★ index.js 不回潮硬编码 2800 / 5 条常驻规则 / 3.2.0 文案',
    !/2800/.test(idx) && !/5 条/.test(idx) && !/3\.2\.0/.test(idx));
  const css = fs.readFileSync(path.join(ROOT, 'script', 'src', '09-panel.css'), 'utf8');
  const openBr = (css.match(/\{/g) || []).length;
  const closeBr = (css.match(/\}/g) || []).length;
  let badMedia = false, mediaN = 0;
  let pos = 0;
  while ((pos = css.indexOf('@media', pos)) >= 0) {
    mediaN++;
    const brace = css.indexOf('{', pos);
    if (brace < 0) { badMedia = true; break; }
    let d = 0, j = brace, closed = false;
    for (; j < css.length; j++) {
      if (css[j] === '{') d++;
      else if (css[j] === '}') { d--; if (d === 0) { closed = true; break; } }
    }
    if (!closed || d !== 0) badMedia = true;
    pos = j + 1;
  }
  check('★★ 09-panel.css 括号配对平衡且每个 @media 块闭合', openBr > 0 && openBr === closeBr && !badMedia && mediaN > 0,
    'open=' + openBr + ' close=' + closeBr + ' media=' + mediaN + ' bad=' + badMedia);
  const need = ['.sjda-catcfgrow', '.sjda-catcfghead', '.sjda-trashmain', '.sjda-forcebadge', '.sjda-tplold', '.sjda-nextbeat'];
  check('★ 09-panel.css 补齐缺失样式（分类配置 / 回收站 / 徽标 / 旧模板）',
    need.every((x) => css.includes(x)), need.filter((x) => !css.includes(x)).join(','));
  check('★★ 剧情引擎已移除：06-plot-engine.js 不存在、构建清单不含它', !fs.existsSync(path.join(ROOT, 'script', 'src', '06-plot-engine.js')) && !fs.readFileSync(path.join(ROOT, 'ext', 'build-ext.mjs'), 'utf8').includes('06-plot-engine.js'));
  const srcAll = fs.readdirSync(path.join(ROOT, 'script', 'src')).filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(path.join(ROOT, 'script', 'src', f), 'utf8')).join('\n');
  check('★★ script/src 不再引用剧情引擎符号（plotBriefBlock / readPlot / plotSyncFloor / plotSplit / plotPageHtml / plotAtParse）',
    !/\b(plotBriefBlock|readPlot|writePlot|plotSyncFloor|plotSplit|plotPageHtml|plotAtParse|plotApplyAt|plotTickRounds)\b/.test(srcAll));
  const v611CssNeed = ['.sjda-kpi-grid', '.sjda-cfgcard', '.sjda-setcard', '.sjda-plothint', '.sjda-georow-sub'];
  check('★ v6.11.0 核心 UI 样式类存在（KPI 网格 / 配置卡 / 设置卡 / 混写提示 / 地理引导线）',
    v611CssNeed.every((x) => css.includes(x)), v611CssNeed.filter((x) => !css.includes(x)).join(','));
  const hostCss = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
  check('★ v6.11.0 宿主 style.css 包含悬浮球 #sjda-fab 样式', hostCss.includes('#sjda-fab'));
}

console.log('\n=== 7. v6.20.0 工程化与单源共享守卫 ===');
{
  const sharedPath = path.join(ROOT, 'ext', 'shared.js');
  const sharedSrc = fs.existsSync(sharedPath) ? fs.readFileSync(sharedPath, 'utf8') : '';
  check('★★ ext/shared.js 存在且零 import 依赖、无 export default / export { }',
    !!sharedSrc && !/^\s*import\s+/m.test(sharedSrc) && !/^\s*export\s+default\b/m.test(sharedSrc) && !/^\s*export\s*\{/m.test(sharedSrc));

  const idx = fs.readFileSync(path.join(ROOT, 'index.js'), 'utf8');
  check('★★ index.js 从 ./ext/shared.js 导入共享纯函数且不再手抄 scanInputTags 实现',
    /from\s+['"]\.\/ext\/shared\.js['"]/.test(idx) && !/export\s+function\s+scanInputTags\b/.test(idx) && !/export\s+function\s+stripWorldEdit\b/.test(idx));

  const f01 = fs.readFileSync(path.join(ROOT, 'script', 'src', '01-schema.js'), 'utf8');
  const f04 = fs.readFileSync(path.join(ROOT, 'script', 'src', '04-story-inject.js'), 'utf8');
  check('★★ 01-schema.js 与 04-story-inject.js 不再手抄重复纯函数',
    /normCatsMapWith\(/.test(f01) && !/function\s+stripWorldEditForScan\b/.test(f04) && !/function\s+scanInputTags\b/.test(f04));

  check('★★ 模块拆分完成：旧 10-subapi.js 已移除，拆分模块齐全',
    !fs.existsSync(path.join(ROOT, 'script', 'src', '10-subapi.js'))
    && ['09b-panel-actions.js', '10-subapi-org.js', '10a-subapi-mgr.js', '11-sheets-export.js', '11b-panel-events.js']
      .every((f) => fs.existsSync(path.join(ROOT, 'script', 'src', f))));

  const booksBuild = fs.readFileSync(path.join(ROOT, 'books', 'build.mjs'), 'utf8');
  check('★ books/build.mjs 复用 ext/build-ext.mjs 的 buildRulesArtifacts',
    /buildRulesArtifacts/.test(booksBuild) && /from\s+['"]\.\.\/ext\/build-ext\.mjs['"]/.test(booksBuild));

  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  check('★★ package.json / run-all.mjs / ci.yml 齐全且版本号与 manifest.json 一致',
    pkg.type === 'module'
    && pkg.private === true
    && pkg.version === manifest.version
    && fs.existsSync(path.join(ROOT, '_test', 'run-all.mjs'))
    && fs.existsSync(path.join(ROOT, '.github', 'workflows', 'ci.yml')),
    `pkg=${pkg.version} manifest=${manifest.version}`);
}

console.log('\n=== 8. v6.21.0 文档精简与发版口径守卫 ===');
{
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  const readmeBytes = Buffer.byteLength(readme, 'utf8');
  check('★★ README.md UTF-8 字节数 ≤ 15360（实际 ' + readmeBytes + ' B）',
    readmeBytes <= 15360, 'bytes=' + readmeBytes);
  check('★ README.md 链接 CHANGELOG.md 且包含 npm run test:strict',
    /CHANGELOG\.md/.test(readme) && readme.includes('npm run test:strict'));
  check('★★ README.md 不再包含已退役文件名 桌面编辑器.html / test-desktop.mjs',
    !readme.includes('桌面编辑器.html') && !readme.includes('test-desktop.mjs'));

  const changelogPath = path.join(ROOT, 'CHANGELOG.md');
  const changelog = fs.existsSync(changelogPath) ? fs.readFileSync(changelogPath, 'utf8') : '';
  const needVersions = ['v6.21.0', 'v6.20.0', 'v6.19.0', 'v6.18.0', 'v6.8.0', 'v6.7.1', 'v4.0.0'];
  const missingVersions = needVersions.filter((v) => !changelog.includes(v));
  check('★★ CHANGELOG.md 存在且包含全部关键里程碑版本',
    !!changelog && missingVersions.length === 0,
    missingVersions.length ? 'missing=' + missingVersions.join(',') : 'CHANGELOG.md missing');
}

console.log('\n----------------------------------------');
console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
