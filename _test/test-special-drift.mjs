/* ============================================================
 * 特殊系统 · 防漂移 / 隔离守卫（v2.0.0：只剩 导演指令 + 上帝模式）
 * ------------------------------------------------------------
 * 守四件事：
 *   ① 脚本产物 = 源（build-scripts --check）
 *   ② 命名空间隔离：脚本里不出现别的项目的键/前缀；本套一律 tsxt_
 *   ③ 世界书提到的标签 = 脚本真正注入的标签（两边不漂移；已删模块不许回潮）
 *   ④ 结构与关键行为存在（导演指令两态生命周期 / 只注入不代发 / 上帝模式）
 * 跑法： node _test/test-special-drift.mjs
 * ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

import { BUILTIN_RULES } from '../ext/rules.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

let pass = 0, fail = 0;
const check = (n, c, e) => c ? (pass++, console.log('  PASS  ' + n))
                            : (fail++, console.log('  FAIL  ' + n + (e ? '  >> ' + e : '')));

const SRC = fs.readFileSync(path.join(ROOT, 'script', '特殊系统.src.js'), 'utf8');
const OUT = fs.readFileSync(path.join(ROOT, 'ext', 'special.js'), 'utf8');
const BOOK_ENTRIES = BUILTIN_RULES.filter((e) => e.scope === 'special');
const BOOK = BOOK_ENTRIES.map((e) => String(e.content || '')).join('\n');

console.log('\n=== 1. 产物 = 源（ST 原生扩展）===');
{
  const srcBody = SRC.slice(SRC.indexOf("  'use strict';"), SRC.lastIndexOf('\n})();')).trim();
  const outBody = OUT.slice(OUT.indexOf("  'use strict';"), OUT.lastIndexOf('\n  return { teardown')).trim();
  check('★★ ext/special.js 包装体逐字等于 script/特殊系统.src.js 主体', srcBody === outBody && srcBody.length > 1000,
    '长度 ' + srcBody.length + ' vs ' + outBody.length);
  let ok = true, msg = '';
  try { execFileSync(process.execPath, [path.join(ROOT, 'ext', 'build-ext.mjs'), '--check'], { stdio: 'pipe' }); }
  catch (e) { ok = false; msg = String((e.stderr || e.stdout || e.message)).slice(0, 120); }
  check('★ ext/build-ext.mjs --check 通过（rules + editor + special + manifest）', ok, msg);
  check('★ ext/special.js 导出 bootSpecial', /export function bootSpecial\(\)/.test(OUT));
}

console.log('\n=== 2. 命名空间隔离 ===');
{
  check('★★ 脚本不含其它项目的键前缀（sjda_ / sjdb_ / tdqn_ / jqzl_ / sys_）',
    !/\b(sjda|sjdb|tdqn|jqzl|sys)_/.test(SRC), '');
  check('★★ 脚本不含别人的 DOM 标记（data-sjda / sjda-panel / sjdb-）',
    !/data-sjda|sjda-panel|sjdb-/.test(SRC), '');
  check('★★ 不再依赖世界基底联动接口（__sjdaApi / __tsxtAfterWorldEdit / sjdaApi）',
    !/__sjdaApi|__tsxtAfterWorldEdit|function sjdaApi/.test(SRC));
  check('★ 注入 key 都是 tsxt_ 前缀',
    /TAG_IN\s*=\s*'tsxt_[a-z]+'/.test(SRC) && /TAG_DIR\s*=\s*'tsxt_[a-z]+'/.test(SRC));
  check('★★★ 导演指令注入改 IN_CHAT d0（贴最后一条消息之后），旧 BEFORE_PROMPT 槽定向清空',
    /const TAG_DIR\s*=\s*'tsxt_dir'/.test(SRC) && /const DIRECTOR_DEPTH\s*=\s*0/.test(SRC)
    && /setExtensionPrompt\(TAG_DIR, beforeBlock\(\), posChat, DIRECTOR_DEPTH/.test(SRC)
    && /TAG_DIR_LEGACY\s*=\s*'tsxt_before'/.test(SRC) && /setExtensionPrompt\(TAG_DIR_LEGACY, ''/.test(SRC));
  const keys = [...SRC.matchAll(/(?:DIRECTOR|DIRECTOR_LAST|GOD)_KEY\s*=\s*'([^']+)'/g)].map((m) => m[1]);
  check('★★ 全部数据键都叫 tsxt_*（3 个）', keys.length === 3 && keys.every((k) => k.startsWith('tsxt_')), JSON.stringify(keys));
  check('★★ 模式 / 保持 / 自动发送已删（无 tsxt_director_mode / sendAsUser / held）',
    !/tsxt_director_mode/.test(SRC) && !/function sendAsUser\(/.test(SRC) && !/\bheld\b/.test(SRC));
  check('★★ 不再出现代发消息接口（/send、sendMessage、triggerSlash、#send_textarea）',
    !/executeSlashCommandsWithOptions|\/send |sendMessage\(|triggerSlash|#send_textarea/.test(SRC));
  check('★ 面板 / 入口 DOM id 都是 tsxt- 前缀',
    /PANEL_ID\s*=\s*'tsxt-panel'/.test(SRC) && /EXT_ITEM_ID\s*=\s*'tsxt-ext-menu-item'/.test(SRC)
    && /EXT_WRAP_ID\s*=\s*'tsxt-ext-menu-wrap'/.test(SRC));
  check('★ 按钮名是「编辑特殊系统」', /BTN_NAME\s*=\s*'编辑特殊系统'/.test(SRC));
  check('★ window 标记是 __tsxtOpen / __tsxtEntryHandler',
    /__tsxtOpen/.test(SRC) && /__tsxtEntryHandler/.test(SRC));
  check('★★ 模板里 class 不串别人的前缀（不含 sjda/sjdb/tdqn/jqzl）',
    !/class="[^"]*(sjda|sjdb|tdqn|jqzl)/.test(SRC));
  const css = SRC.slice(SRC.indexOf('const PANEL_CSS'), SRC.indexOf('function panelRoot'));
  const cssClasses = [...css.matchAll(/\.([a-zA-Z][a-zA-Z0-9_-]*)/g)].map((m) => m[1]);
  check('★★ CSS 里的 class 都是 tsxt*（没有串到 sjda 等）',
    cssClasses.length > 5 && cssClasses.every((n) => n.startsWith('tsxt')), JSON.stringify([...new Set(cssClasses)].filter((n) => !n.startsWith('tsxt')).slice(0, 10)));
}

console.log('\n=== 3. 标签：脚本注入 = 世界书说明（只核对剩余 4 个）===');
{
  check('★ 合并世界书里能滤出特殊系统 2 条', BOOK_ENTRIES.length === 2, String(BOOK_ENTRIES.length));
  const tags = ['special_system', 'director_note', 'god_mode', 'god_mode_off'];
  const missScript = tags.filter((t) => !new RegExp('<\\s*' + t + '\\s*>').test(SRC));
  const missBook = tags.filter((t) => BOOK.indexOf('`<' + t + '>`') < 0);
  check('★★ 4 个标签在脚本里都以 <tag> 出现', missScript.length === 0, missScript.join(','));
  check('★★ 世界书把剩余子块标签都写全了（special_system / director_note / god_mode / god_mode_off）',
    missBook.length === 0, missBook.join(','));
  check('★★ 已删模块（rewrite/truth/empathy/strip/save_to_settings）在脚本与世界书都不许回潮',
    !/<rewrite|<truth|<empathy|<strip|save_to_settings/.test(SRC)
    && !/<rewrite|<truth|<empathy|<strip|save_to_settings/.test(BOOK));
  check('★ 脚本里不再有已删函数（rewriteParts/truthParts/empathyBlock/stripParts/settleHandoff/handoffBlock）',
    !/function (rewriteParts|truthParts|empathyBlock|stripParts|settleHandoff|handoffBlock|pruneHanded|empathySet|stripSet|editAdd)\(/.test(SRC));
}

console.log('\n=== 4. 结构：导演指令单键 oneShotAlive（不删不搬）+ 单按钮注入 + 上帝模式 ===');
{
  check('★★ 导演指令单键：tsxt_director {at,text}（旧 tsxt_director_last 只用于启动清理）',
    /DIRECTOR_KEY\s*=\s*'tsxt_director'/.test(SRC) && /DIRECTOR_LAST_KEY\s*=\s*'tsxt_director_last'/.test(SRC)
    && /function readDirector\(/.test(SRC) && !/function readDirectorLast\(/.test(SRC));
  check('★★★ v2.2 误消费逻辑已删除（无 consumeDirectorIfUsed / 落地不删键）',
    !/consumeDirectorIfUsed/.test(SRC) && !/pruneDirectorLast/.test(SRC));
  check('★★★ 判活 oneShotAlive：at === now，或 at === now - 1 且末尾是 AI（生成中占位 / 重新生成都算活着）',
    /if \(x\.at === now\) return true;/.test(SRC) && /if \(x\.at === now - 1 && lastMsgIsAI\(\)\) return true;/.test(SRC)
    && /function directorAlive\(/.test(SRC));
  check('★★ 只有彻底过期（用户发下一条消息翻篇）才清键：pruneDirector 用 !directorAlive 判定',
    /function pruneDirector\(/.test(SRC) && /if \(d\.text && !directorAlive\(d\)\) writeStore\(DIRECTOR_KEY, null\)/.test(SRC));
  check('★ 注入取 directorActive；重新生成窗口内持续注入',
    /function directorActive\(/.test(SRC) && /function directorBlock\(\)/.test(SRC) && /const d = directorActive\(\)/.test(SRC));
  check('★★ 面板：已生效 · 可重新生成重试 + 保留原文/取消/重新执行覆盖',
    /已生效 · 可重新生成重试/.test(SRC) && /data-tsxt-director-cancel="1"/.test(SRC)
    && /重新执行（覆盖）/.test(SRC));
  check('★★ 导演指令 UI 无 mode / hold / send 按钮',
    !/data-tsxt-director-mode/.test(SRC) && !/data-tsxt-director-hold/.test(SRC)
    && !/data-tsxt-director-send/.test(SRC));
  check('★★ 生成落地事件（MESSAGE_RECEIVED / GENERATION_ENDED）只刷新不消费',
    /hookSave\('MESSAGE_RECEIVED', onGenLanded\)/.test(SRC) && /hookSave\('GENERATION_ENDED', onGenLanded\)/.test(SRC)
    && /const onGenLanded = \(\) => \{[\s\S]*?inject\(\)/.test(SRC) && !/onGenLanded[\s\S]*?writeStore\(DIRECTOR_KEY/.test(SRC));
  check('★★★ 导演文案强祈使：本轮强制执行 + 用户消息不能替代/取消本指令',
    /本轮强制执行/.test(SRC) && /不能替代或取消本指令/.test(SRC) && /不替 <user> 写台词与行动/.test(SRC));
  check('★ 上帝模式：开关 + 关闭后 2 轮纠偏 <god_mode_off>',
    /function godBlock\(/.test(SRC) && /GOD_OFF_TURNS\s*=\s*2/.test(SRC) && /<god_mode_off>/.test(SRC));
}

console.log('\n=== 5. 版本 / 结构 ===');
{
  const v = (SRC.match(/const VERSION\s*=\s*'([\d.]+)'/) || [])[1];
  check('★ VERSION 存在（v2.3.0）', v === '2.3.0', String(v));
  check('★ 脚本是 IIFE（不污染全局）', /^\s*\(\(\) => \{[\s\S]*\}\)\(\);\s*$/.test(SRC.slice(SRC.indexOf('(()'))));
  check('★ 没有使用外部库（无 import / require / fetch）', !/\brequire\(|\bfetch\(|import\s+/.test(SRC));
  check('★ 不写 localStorage（只用 chatMetadata）', !/localStorage/.test(SRC));
}

console.log('\n----------------------------------------');
console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
