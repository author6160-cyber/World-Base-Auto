#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const SCRIPT_DIR = path.dirname(SCRIPT_PATH);
const COMMIT_PREFIX_RE = /^(wip|feat|fix|docs|chore|refactor|test|style|perf|build|ci)(\([^)]+\))?:/i;
const MAX_HANDOFF_LINES = 40;

const DEFAULT_CONFIG = {
  workBranch: 'dev',
  protectedBranches: ['main', 'master'],
  handoffFile: '_agents/HANDOFF.md',
  remote: 'origin',
};

const FALLBACK_PROTOCOL_TEMPLATE = `# 单 Agent Git 检查点与交接规范（PROTOCOL）

> 本文件是 \`{{PROJECT_NAME}}\` 仓库的动态开发与推送规范源，修改本文件无需重装全局 Skill。

## 分支规范
1. \`{{MAIN_BRANCH}}\` 为受保护稳定分支，严禁直接推送未验收的 \`wip\` 改动。
2. \`{{WORK_BRANCH}}\` 为日常开发工作分支，严禁对其执行 \`git push --force\` 或 \`rebase\` 改写已推送历史。

## 四条硬纪律
1. 开工先同步：\`node _agents/scripts/relay.mjs status\` → 读 \`_agents/HANDOFF.md\` → \`node _agents/scripts/relay.mjs start\`。
2. 小步原子推进：每完成可验证子单元即打 \`checkpoint\`。
3. 先推再回：改完受跟踪文件 → 最小校验 → 更新 \`_agents/HANDOFF.md\`（≤ 40 行）→ \`node _agents/scripts/relay.mjs checkpoint "<摘要>"\`。
4. 收尾归零：合入 \`{{MAIN_BRANCH}}\` 前将 \`_agents/HANDOFF.md\` 重置为空闲状态并推送。

## 双聊天兼容（可选）
- 若使用 \`.ai-handoff/\` 做单任务本地交接，须将其加入 \`.git/info/exclude\`，严禁提交进仓库。
- 仅修改被忽略文件或纯问答回合不执行提交推送。
- 更新日期：{{DATE}}
`;

const FALLBACK_HANDOFF_TEMPLATE = `# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 \`checkpoint\` 提交顺手更新；合回 \`{{MAIN_BRANCH}}\` 前重置为空闲状态。

- **活跃分支**：\`{{WORK_BRANCH}}\`（空闲，与 \`{{MAIN_BRANCH}}\` 同步）
- **当前目标**：无进行中任务
- **当前状态**：\`空闲\`
- **最近更新**：{{DATE}}

## 已完成（对应 commit）
- 无

## 下一步最小动作（Next Action）
- 等待用户下发下一项开发任务；开工前先运行 \`node _agents/scripts/relay.mjs status\` 与 \`start\`。

## 已拍板决策与避坑（勿推翻）
- \`{{MAIN_BRANCH}}\` 保持保护禁推，日常改动只推 \`{{WORK_BRANCH}}\`。
`;

function runGitIn(cwd, args, { allowFail = false, inheritStdio = false } = {}) {
  try {
    const out = execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: inheritStdio ? 'inherit' : ['ignore', 'pipe', 'pipe'],
    });
    return { ok: true, stdout: typeof out === 'string' ? out.trimEnd() : '', stderr: '' };
  } catch (err) {
    const stdout = typeof err.stdout === 'string' ? err.stdout.trimEnd() : '';
    const stderr = typeof err.stderr === 'string' ? err.stderr.trimEnd() : '';
    if (allowFail) {
      return { ok: false, stdout, stderr, status: err.status ?? 1 };
    }
    const detail = stderr || stdout || err.message;
    throw new Error(`git ${args.join(' ')} 失败: ${detail}`);
  }
}

function parseGlobalArgs(argv) {
  let repoArg = null;
  let remoteArg = null;
  let i = 0;

  while (i < argv.length) {
    const token = argv[i];
    if (token === '--repo') {
      if (i + 1 >= argv.length) {
        throw new Error('参数 --repo 缺少路径值。');
      }
      repoArg = argv[i + 1];
      i += 2;
      continue;
    }
    if (token.startsWith('--repo=')) {
      repoArg = token.slice('--repo='.length);
      i += 1;
      continue;
    }
    if (token === '--remote') {
      if (i + 1 >= argv.length) {
        throw new Error('参数 --remote 缺少远端名称。');
      }
      remoteArg = argv[i + 1];
      i += 2;
      continue;
    }
    if (token.startsWith('--remote=')) {
      remoteArg = token.slice('--remote='.length);
      i += 1;
      continue;
    }
    break;
  }

  return {
    repoArg,
    remoteArg,
    cmd: argv[i],
    rest: argv.slice(i + 1),
  };
}

function resolveRepoRoot(repoArg) {
  if (repoArg) {
    const targetDir = path.resolve(repoArg);
    if (!fs.existsSync(targetDir)) {
      throw new Error(`指定的 --repo 路径不存在: ${targetDir}`);
    }
    const res = runGitIn(targetDir, ['rev-parse', '--show-toplevel'], { allowFail: true });
    if (!res.ok || !res.stdout.trim()) {
      throw new Error(`指定路径不是 Git 仓库: ${targetDir}（请先执行 git init）`);
    }
    return path.resolve(res.stdout.trim());
  }

  const cwdRes = runGitIn(process.cwd(), ['rev-parse', '--show-toplevel'], { allowFail: true });
  if (cwdRes.ok && cwdRes.stdout.trim()) {
    return path.resolve(cwdRes.stdout.trim());
  }

  const scriptRepoCandidate = path.resolve(SCRIPT_DIR, '..', '..');
  if (fs.existsSync(path.join(scriptRepoCandidate, '.git'))) {
    const fallbackRes = runGitIn(scriptRepoCandidate, ['rev-parse', '--show-toplevel'], { allowFail: true });
    if (fallbackRes.ok && fallbackRes.stdout.trim()) {
      return path.resolve(fallbackRes.stdout.trim());
    }
  }

  throw new Error('当前目录不在任何 Git 仓库内。请切换到目标仓库根目录，或通过 --repo <路径> 指定（新项目请先 git init）。');
}

function loadConfig(repoRoot, remoteOverride) {
  const configPath = path.join(repoRoot, '_agents', 'relay.config.json');
  let fileCfg = {};
  if (fs.existsSync(configPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        fileCfg = parsed;
      } else {
        console.warn(`[警告] ${configPath} 不是有效的 JSON 对象，已忽略并使用默认配置。`);
      }
    } catch (err) {
      console.warn(`[警告] 读取 ${configPath} 失败（${err.message}），已使用默认配置。`);
    }
  }

  const workBranch =
    typeof fileCfg.workBranch === 'string' && fileCfg.workBranch.trim()
      ? fileCfg.workBranch.trim()
      : DEFAULT_CONFIG.workBranch;

  const protectedList = Array.isArray(fileCfg.protectedBranches) && fileCfg.protectedBranches.length > 0
    ? fileCfg.protectedBranches.map((b) => String(b).trim()).filter(Boolean)
    : DEFAULT_CONFIG.protectedBranches;

  const handoffFile =
    typeof fileCfg.handoffFile === 'string' && fileCfg.handoffFile.trim()
      ? fileCfg.handoffFile.trim().replace(/\\/g, '/')
      : DEFAULT_CONFIG.handoffFile;

  const remote =
    remoteOverride && remoteOverride.trim()
      ? remoteOverride.trim()
      : typeof fileCfg.remote === 'string' && fileCfg.remote.trim()
        ? fileCfg.remote.trim()
        : DEFAULT_CONFIG.remote;

  return {
    repoRoot,
    workBranch,
    protectedBranches: new Set(protectedList),
    protectedList,
    handoffFile,
    handoffAbs: path.join(repoRoot, handoffFile),
    remote,
  };
}

function makeGit(ctx) {
  return (args, opts) => runGitIn(ctx.repoRoot, args, opts);
}

function hasRemote(git, remote) {
  return git(['remote', 'get-url', remote], { allowFail: true }).ok;
}

function getCurrentBranch(git) {
  const res = git(['symbolic-ref', '--short', '-q', 'HEAD'], { allowFail: true });
  return res.ok && res.stdout ? res.stdout.trim() : null;
}

function refExists(git, ref) {
  return git(['show-ref', '--verify', '--quiet', ref], { allowFail: true }).ok;
}

function getDirtyStatus(git) {
  return git(['status', '--porcelain']).stdout;
}

function hasAiHandoffEntry(porcelainOutput) {
  if (!porcelainOutput) return false;
  const lines = porcelainOutput.split(/\r?\n/).filter(Boolean);
  return lines.some((line) => {
    if (/^\s*\S+\s+"?\.ai-handoff(\/|$)/.test(line)) {
      return true;
    }
    const rawPath = line.slice(3);
    const candidates = rawPath.includes(' -> ') ? rawPath.split(' -> ') : [rawPath];
    return candidates.some((p) => {
      const cleaned = p.trim().replace(/^"(.*)"$/, '$1').replace(/\\/g, '/');
      return cleaned === '.ai-handoff' || cleaned.startsWith('.ai-handoff/');
    });
  });
}

function ensureAllBranchesFetchRefspec(git, remote) {
  if (!hasRemote(git, remote)) {
    return false;
  }
  const refspecRes = git(['config', '--get-all', `remote.${remote}.fetch`], { allowFail: true });
  const targetRefspec = `+refs/heads/*:refs/remotes/${remote}/*`;
  const lines = (refspecRes.stdout || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (!lines.includes(targetRefspec)) {
    git(['config', '--replace-all', `remote.${remote}.fetch`, targetRefspec], { allowFail: true });
    console.log(`[同步修复] 检测到单分支克隆，已自动放开 ${remote} 全分支 fetch 配置。`);
  }
  return true;
}

function formatTimestamp() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return (
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  );
}

function formatDate() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function countLines(text) {
  if (!text) return 0;
  const normalized = text.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines.length;
}

function detectMainBranch(git, remote, explicitMain) {
  if (explicitMain && explicitMain.trim()) {
    return explicitMain.trim();
  }
  if (hasRemote(git, remote)) {
    const sym = git(['symbolic-ref', '--short', '-q', `refs/remotes/${remote}/HEAD`], { allowFail: true });
    if (sym.ok && sym.stdout.trim()) {
      const prefix = `${remote}/`;
      return sym.stdout.trim().startsWith(prefix)
        ? sym.stdout.trim().slice(prefix.length)
        : sym.stdout.trim();
    }
  }
  if (refExists(git, 'refs/heads/main') || refExists(git, `refs/remotes/${remote}/main`)) {
    return 'main';
  }
  if (refExists(git, 'refs/heads/master') || refExists(git, `refs/remotes/${remote}/master`)) {
    return 'master';
  }
  return 'main';
}

function resolveBaseRef(git, ctx) {
  const detectedMain = detectMainBranch(git, ctx.remote, null);
  const candidates = [
    `refs/remotes/${ctx.remote}/${detectedMain}`,
    `refs/heads/${detectedMain}`,
    `refs/remotes/${ctx.remote}/main`,
    'refs/heads/main',
    `refs/remotes/${ctx.remote}/master`,
    'refs/heads/master',
  ];
  const shortNames = [
    `${ctx.remote}/${detectedMain}`,
    detectedMain,
    `${ctx.remote}/main`,
    'main',
    `${ctx.remote}/master`,
    'master',
  ];
  for (let i = 0; i < candidates.length; i++) {
    if (refExists(git, candidates[i])) {
      return shortNames[i];
    }
  }
  return 'HEAD';
}

function loadTemplate(filename, fallback) {
  const templatePath = path.resolve(SCRIPT_DIR, '..', 'references', filename);
  if (fs.existsSync(templatePath)) {
    return fs.readFileSync(templatePath, 'utf8').replace(/\r\n/g, '\n');
  }
  return fallback;
}

function renderTemplate(template, vars) {
  return template
    .replace(/\{\{PROJECT_NAME\}\}/g, vars.projectName)
    .replace(/\{\{MAIN_BRANCH\}\}/g, vars.mainBranch)
    .replace(/\{\{WORK_BRANCH\}\}/g, vars.workBranch)
    .replace(/\{\{DATE\}\}/g, vars.date);
}

function printPushFailureHint(stderrAndStdout, remote) {
  if (/CRYPT_E_NO_REVOCATION_CHECK/i.test(stderrAndStdout)) {
    console.error(
      `[Windows 提示] 检测到 schannel 证书吊销检查失败，可尝试手动补推：\n` +
      `  GCM_INTERACTIVE=never git -c http.version=HTTP/1.1 -c http.sslBackend=schannel -c http.schannelCheckRevoke=false push -u ${remote} HEAD`
    );
  }
}

function printHelp() {
  console.log(`通用单 Agent Git 检查点与交接辅助脚本（无外部依赖，支持双聊天协作）

用法:
  node _agents/scripts/relay.mjs [--repo <path>] [--remote <name>] <command> [args]

命令:
  init [--branch <dev>] [--main <main>] [--force]
      在目标 Git 仓库中初始化 _agents/PROTOCOL.md、_agents/HANDOFF.md 与 _agents/scripts/relay.mjs
      若工作分支不是 dev 或主分支不在 [main, master] 中，会自动写入 _agents/relay.config.json

  status
      拉取远端状态（如已配置），检查当前分支、脏文件、.ai-handoff/ 忽略卫生、ahead/behind、其他远端分支、最近提交与 HANDOFF 摘要

  start [branch-name]
      从干净工作区切换或创建工作分支（默认使用配置中的 workBranch，即 dev；禁止直接切到受保护分支）

  checkpoint "<message>" [--allow-main] [--allow-ai-handoff]
      暂存并提交全部改动（无约定前缀时自动补 wip: ），然后推送到远端；默认拦截未忽略的 .ai-handoff/ 文件

  rescue
      将当前脏工作区备份提交并推送到 rescue/<timestamp> 分支（如远端存在），无论成败都会切回原分支
`);
}

function cmdInit(ctx, rawArgs) {
  let workBranchArg = null;
  let mainBranchArg = null;
  let force = false;

  for (let i = 0; i < rawArgs.length; i++) {
    const arg = rawArgs[i];
    if (arg === '--force') {
      force = true;
    } else if (arg === '--branch') {
      if (i + 1 >= rawArgs.length) throw new Error('参数 --branch 缺少分支名。');
      workBranchArg = rawArgs[++i];
    } else if (arg.startsWith('--branch=')) {
      workBranchArg = arg.slice('--branch='.length);
    } else if (arg === '--main') {
      if (i + 1 >= rawArgs.length) throw new Error('参数 --main 缺少分支名。');
      mainBranchArg = rawArgs[++i];
    } else if (arg.startsWith('--main=')) {
      mainBranchArg = arg.slice('--main='.length);
    } else {
      throw new Error(`init 未知参数: ${arg}`);
    }
  }

  const git = makeGit(ctx);
  const projectName = path.basename(ctx.repoRoot);
  const mainBranch = detectMainBranch(git, ctx.remote, mainBranchArg);
  const workBranch = (workBranchArg && workBranchArg.trim()) ? workBranchArg.trim() : 'dev';
  const date = formatDate();

  if (workBranch === mainBranch) {
    throw new Error(`工作分支不能与主分支同名（均为 "${workBranch}"）。`);
  }

  const agentsDir = path.join(ctx.repoRoot, '_agents');
  const scriptsDir = path.join(agentsDir, 'scripts');
  fs.mkdirSync(scriptsDir, { recursive: true });

  const vars = { projectName, mainBranch, workBranch, date };
  const created = [];
  const skipped = [];

  const destScript = path.join(scriptsDir, 'relay.mjs');
  if (path.resolve(SCRIPT_PATH) === path.resolve(destScript)) {
    skipped.push('_agents/scripts/relay.mjs（已是目标脚本）');
  } else if (fs.existsSync(destScript) && !force) {
    skipped.push('_agents/scripts/relay.mjs（已存在，跳过；加 --force 可覆盖）');
  } else {
    const scriptContent = fs.readFileSync(SCRIPT_PATH, 'utf8').replace(/\r\n/g, '\n');
    fs.writeFileSync(destScript, scriptContent, 'utf8');
    if (process.platform !== 'win32') {
      fs.chmodSync(destScript, 0o755);
    }
    created.push('_agents/scripts/relay.mjs');
  }

  const protocolDest = path.join(agentsDir, 'PROTOCOL.md');
  if (fs.existsSync(protocolDest) && !force) {
    skipped.push('_agents/PROTOCOL.md（已存在，跳过；加 --force 可覆盖）');
  } else {
    const tpl = loadTemplate('PROTOCOL.template.md', FALLBACK_PROTOCOL_TEMPLATE);
    fs.writeFileSync(protocolDest, renderTemplate(tpl, vars), 'utf8');
    created.push('_agents/PROTOCOL.md');
  }

  const handoffDest = path.join(agentsDir, 'HANDOFF.md');
  if (fs.existsSync(handoffDest) && !force) {
    skipped.push('_agents/HANDOFF.md（已存在，跳过；加 --force 可覆盖）');
  } else {
    const tpl = loadTemplate('HANDOFF.template.md', FALLBACK_HANDOFF_TEMPLATE);
    fs.writeFileSync(handoffDest, renderTemplate(tpl, vars), 'utf8');
    created.push('_agents/HANDOFF.md');
  }

  const needConfig = workBranch !== 'dev' || !['main', 'master'].includes(mainBranch);
  if (needConfig) {
    const cfgDest = path.join(agentsDir, 'relay.config.json');
    if (fs.existsSync(cfgDest) && !force) {
      skipped.push('_agents/relay.config.json（已存在，跳过；加 --force 可覆盖）');
    } else {
      const protectedBranches = Array.from(new Set([mainBranch, 'main', 'master']));
      const cfgObj = {
        workBranch,
        protectedBranches,
        handoffFile: '_agents/HANDOFF.md',
        remote: ctx.remote,
      };
      fs.writeFileSync(cfgDest, JSON.stringify(cfgObj, null, 2) + '\n', 'utf8');
      created.push('_agents/relay.config.json');
    }
  }

  console.log(`已在仓库初始化 git-agent-relay: ${ctx.repoRoot}`);
  console.log(`项目名: ${projectName} | 主分支: ${mainBranch} | 工作分支: ${workBranch} | 远端: ${ctx.remote}`);

  if (created.length > 0) {
    console.log('\n已写入:');
    for (const item of created) console.log(`- ${item}`);
  }
  if (skipped.length > 0) {
    console.log('\n已跳过:');
    for (const item of skipped) console.log(`- ${item}`);
  }

  const currentBranch = getCurrentBranch(git);
  console.log('\n下一步:');
  console.log('1. 按需补充 _agents/PROTOCOL.md 第四节（项目专属构建/测试/网络说明）。');
  if (!currentBranch || ctx.protectedBranches.has(currentBranch)) {
    console.log(`2. 运行 git checkout -b ${workBranch} 将新建的 _agents/ 带到工作分支（不要直接提交到 "${currentBranch || '当前分离头'}"）。`);
    console.log('3. 运行 node _agents/scripts/relay.mjs checkpoint "chore: 初始化 git-agent-relay" 完成首次提交。');
  } else {
    console.log('2. 运行 node _agents/scripts/relay.mjs checkpoint "chore: 初始化 git-agent-relay" 完成首次提交。');
  }
}

function cmdStatus(ctx) {
  const git = makeGit(ctx);
  console.log(`仓库根目录: ${ctx.repoRoot}`);

  const remoteConfigured = hasRemote(git, ctx.remote);
  if (remoteConfigured) {
    ensureAllBranchesFetchRefspec(git, ctx.remote);
    const fetchRes = git(['fetch', ctx.remote, '--prune'], { allowFail: true });
    if (!fetchRes.ok) {
      console.warn(`[警告] git fetch ${ctx.remote} --prune 失败，以下为本地缓存状态：${fetchRes.stderr || fetchRes.stdout}`);
    }
  } else {
    console.log(`[提示] 尚未配置远端 ${ctx.remote}（本地仓库模式），跳过远端拉取与对比。`);
  }

  const branch = getCurrentBranch(git);
  if (!branch) {
    const headRes = git(['rev-parse', '--short', 'HEAD'], { allowFail: true });
    const head = headRes.ok ? headRes.stdout.trim() : '无提交';
    console.warn(`[警告] 当前处于分离头指针（detached HEAD @ ${head}）`);
  } else {
    console.log(`当前分支: ${branch}`);
    if (ctx.protectedBranches.has(branch)) {
      console.warn(`[警告] 当前位于保护分支 "${branch}"！开始开发前请先运行 node _agents/scripts/relay.mjs start ${ctx.workBranch} 切到开发分支。`);
    }
  }

  const shortStatus = git(['status', '--short']).stdout;
  console.log('\n工作区状态:');
  console.log(shortStatus ? shortStatus : '(clean)');

  const porcelain = getDirtyStatus(git);
  if (hasAiHandoffEntry(porcelain)) {
    console.warn(
      '\n[警告] 检测到未忽略的 .ai-handoff/ 文件！该目录用于双聊天本地交接，请先将其加入 .git/info/exclude：\n' +
      '  POSIX:      printf \'\\n.ai-handoff/\\n\' >> .git/info/exclude\n' +
      '  PowerShell: Add-Content .git\\info\\exclude "`n.ai-handoff/"'
    );
  }

  if (branch && remoteConfigured) {
    const remoteRef = `refs/remotes/${ctx.remote}/${branch}`;
    if (refExists(git, remoteRef)) {
      const hasUpstream = git(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], { allowFail: true }).ok;
      if (!hasUpstream) {
        git(['branch', '--set-upstream-to', `${ctx.remote}/${branch}`, branch], { allowFail: true });
      }
      const counts = git(['rev-list', '--left-right', '--count', `${ctx.remote}/${branch}...HEAD`]).stdout.trim();
      const [behindStr, aheadStr] = counts.split(/\s+/);
      const behind = Number(behindStr ?? 0);
      const ahead = Number(aheadStr ?? 0);
      console.log(`\n与 ${ctx.remote}/${branch} 对比: ahead ${ahead} / behind ${behind}`);
      if (behind > 0 && ahead > 0) {
        console.warn(`[警告] 分支已分叉（ahead ${ahead}, behind ${behind}）！请先停下向用户确认，勿直接强推。`);
      } else if (behind > 0) {
        console.warn(`[警告] 本地落后远端 ${behind} 个提交！请先同步（git pull --ff-only）后再改代码。`);
      }
    } else {
      console.log(`\n与 ${ctx.remote}/${branch} 对比: 远端尚无同名分支（首次 checkpoint 时将自动创建）`);
    }

    const refsOut = git([
      'for-each-ref',
      '--sort=-committerdate',
      '--format=%(refname:short) | %(objectname:short) | %(committerdate:relative) | %(subject)',
      `refs/remotes/${ctx.remote}`,
    ]).stdout;
    const activeRemote = refsOut
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .filter((line) => {
        const refName = line.split(' | ')[0];
        if (refName === ctx.remote || refName === `${ctx.remote}/HEAD`) return false;
        const shortName = refName.startsWith(`${ctx.remote}/`) ? refName.slice(ctx.remote.length + 1) : refName;
        return !ctx.protectedBranches.has(shortName);
      });

    console.log('\n其他远端分支（活跃/备份）:');
    if (activeRemote.length === 0) {
      console.log('(无其他远端分支)');
    } else {
      for (const line of activeRemote) {
        console.log(`- ${line}`);
      }
    }
  }

  console.log('\n最近 5 条提交:');
  const logRes = git(['log', '-n', '5', '--oneline'], { allowFail: true });
  console.log(logRes.ok && logRes.stdout ? logRes.stdout : '(无提交记录)');

  if (fs.existsSync(ctx.handoffAbs)) {
    const content = fs.readFileSync(ctx.handoffAbs, 'utf8');
    const lineCount = countLines(content);
    const metaLines = content
      .split(/\r?\n/)
      .filter((line) => line.trim().startsWith('- **'));
    console.log(`\n${ctx.handoffFile} 摘要（${lineCount} 行）:`);
    console.log(metaLines.length > 0 ? metaLines.join('\n') : '(未找到元数据字段)');
    if (lineCount > MAX_HANDOFF_LINES) {
      console.warn(`[警告] ${ctx.handoffFile} 当前为 ${lineCount} 行，已超过 ${MAX_HANDOFF_LINES} 行上限，建议精简。`);
    }
  } else {
    console.log(`\n[提示] 未找到 ${ctx.handoffFile}`);
  }
}

function cmdStart(ctx, branchName) {
  const git = makeGit(ctx);
  const target = (branchName && branchName.trim()) ? branchName.trim() : ctx.workBranch;

  if (ctx.protectedBranches.has(target)) {
    console.error(`错误: 不允许用 start 切到保护分支 "${target}"，请使用默认 "${ctx.workBranch}" 分支或 wip/<任务名> 分支。`);
    process.exit(1);
  }

  const dirty = getDirtyStatus(git);
  if (dirty) {
    console.error('错误: 工作区存在未提交改动，已中止切换。请先提交 checkpoint、执行 rescue 备份，或手动清理后再重试。');
    console.error(dirty);
    process.exit(1);
  }

  const remoteConfigured = hasRemote(git, ctx.remote);
  if (remoteConfigured) {
    ensureAllBranchesFetchRefspec(git, ctx.remote);
    const fetchRes = git(['fetch', ctx.remote, '--prune'], { allowFail: true });
    if (!fetchRes.ok) {
      console.warn(`[警告] git fetch ${ctx.remote} --prune 失败，将基于本地引用操作：${fetchRes.stderr || fetchRes.stdout}`);
    }
  }

  const localExists = refExists(git, `refs/heads/${target}`);
  const remoteExists = remoteConfigured && refExists(git, `refs/remotes/${ctx.remote}/${target}`);

  if (localExists) {
    git(['checkout', target], { inheritStdio: true });
    if (remoteExists) {
      git(['pull', '--ff-only', ctx.remote, target], { inheritStdio: true });
    }
    console.log(`\n已切换到本地分支 "${target}"${remoteExists ? ' 并完成 fast-forward 同步' : ''}。`);
  } else if (remoteExists) {
    git(['checkout', '-b', target, '--track', `${ctx.remote}/${target}`], { inheritStdio: true });
    console.log(`\n已从远端 ${ctx.remote}/${target} 检出并跟踪分支 "${target}"。`);
  } else {
    const hasCommits = git(['rev-parse', '--verify', 'HEAD'], { allowFail: true }).ok;
    if (hasCommits) {
      const baseRef = resolveBaseRef(git, ctx);
      git(['checkout', '-b', target, baseRef], { inheritStdio: true });
      console.log(`\n已基于 ${baseRef} 新建分支 "${target}"。`);
    } else {
      git(['checkout', '-b', target], { inheritStdio: true });
      console.log(`\n已创建首个孤儿分支 "${target}"（仓库尚无提交）。`);
    }
  }

  console.log(`提醒: 动手改代码前请先更新 ${ctx.handoffFile} 中的「活跃分支 / 当前目标 / 当前状态」。`);
}

function cmdCheckpoint(ctx, rawArgs) {
  const git = makeGit(ctx);
  let allowMain = false;
  let allowAiHandoff = false;
  const messageParts = [];

  for (const arg of rawArgs) {
    if (arg === '--allow-main') {
      allowMain = true;
    } else if (arg === '--allow-ai-handoff') {
      allowAiHandoff = true;
    } else {
      messageParts.push(arg);
    }
  }

  const rawMessage = messageParts.join(' ').trim();
  if (!rawMessage) {
    console.error('错误: 请提供提交摘要，例如: node _agents/scripts/relay.mjs checkpoint "完成 XX 校验"');
    process.exit(1);
  }

  const branch = getCurrentBranch(git);
  if (!branch) {
    console.error('错误: 当前处于分离头指针（detached HEAD），请先切到工作分支后再执行 checkpoint。');
    process.exit(1);
  }
  if (ctx.protectedBranches.has(branch) && !allowMain) {
    console.error(`错误: 禁止直接向保护分支 "${branch}" 提交 wip checkpoint！请先切到工作分支（或仅在明确需要时加 --allow-main）。`);
    process.exit(1);
  }

  const dirty = getDirtyStatus(git);
  if (dirty) {
    if (!allowAiHandoff && hasAiHandoffEntry(dirty)) {
      console.error(
        '错误: 检测到未忽略的 .ai-handoff/ 文件，已中止 checkpoint 以免污染仓库历史！\n' +
        '请先将 .ai-handoff/ 加入 .git/info/exclude：\n' +
        '  POSIX:      printf \'\\n.ai-handoff/\\n\' >> .git/info/exclude\n' +
        '  PowerShell: Add-Content .git\\info\\exclude "`n.ai-handoff/"\n' +
        '如确需强制提交该目录，请显式添加 --allow-ai-handoff。'
      );
      process.exit(1);
    }

    const handoffTouched = dirty
      .split(/\r?\n/)
      .some((line) => line.replace(/\\/g, '/').includes(ctx.handoffFile));
    if (!handoffTouched) {
      console.warn(`[提醒] ${ctx.handoffFile} 本轮未修改，请确认是否需要同步更新交接进度。`);
    }

    if (fs.existsSync(ctx.handoffAbs)) {
      const lineCount = countLines(fs.readFileSync(ctx.handoffAbs, 'utf8'));
      if (lineCount > MAX_HANDOFF_LINES) {
        console.warn(`[提醒] ${ctx.handoffFile} 当前为 ${lineCount} 行（建议控制在 ${MAX_HANDOFF_LINES} 行以内）。`);
      }
    }

    const finalMessage = COMMIT_PREFIX_RE.test(rawMessage) ? rawMessage : `wip: ${rawMessage}`;
    git(['add', '-A'], { inheritStdio: true });
    git(['commit', '-m', finalMessage], { inheritStdio: true });
  } else {
    console.log('工作区无新改动，跳过 commit，直接尝试推送现有提交...');
  }

  const shortHash = git(['rev-parse', '--short', 'HEAD']).stdout.trim();

  if (!hasRemote(git, ctx.remote)) {
    console.log(`\n[提示] 本地已提交（${branch} @ ${shortHash}），但尚未配置远端 ${ctx.remote}，已跳过 push。`);
    return;
  }

  ensureAllBranchesFetchRefspec(git, ctx.remote);
  const pushRes = git(['push', '-u', ctx.remote, 'HEAD'], { allowFail: true });
  if (pushRes.stdout) process.stdout.write(pushRes.stdout + '\n');
  if (pushRes.stderr) process.stderr.write(pushRes.stderr + '\n');

  if (!pushRes.ok) {
    console.error(`\n[提示] 本地提交已保存（${branch} @ ${shortHash}），但推送到 ${ctx.remote} 失败！请排查网络或凭据后手动补推。`);
    printPushFailureHint(`${pushRes.stderr}\n${pushRes.stdout}`, ctx.remote);
    process.exit(1);
  }

  console.log(`\n已推送：${branch} @ ${shortHash}`);
}

function cmdRescue(ctx) {
  const git = makeGit(ctx);
  const dirty = getDirtyStatus(git);
  if (!dirty) {
    console.log('工作区很干净，无需 rescue 备份。');
    return;
  }

  const prevBranch = getCurrentBranch(git);
  const prevHeadRes = git(['rev-parse', 'HEAD'], { allowFail: true });
  if (!prevBranch && !prevHeadRes.ok) {
    console.error('错误: 当前仓库尚无任何提交，无法创建 rescue 分支。请先手动提交或备份文件。');
    process.exit(1);
  }

  const prevRef = prevBranch ?? prevHeadRes.stdout.trim();
  const label = prevBranch ?? `detached-${prevRef.slice(0, 7)}`;
  const rescueBranch = `rescue/${formatTimestamp()}`;
  const remoteConfigured = hasRemote(git, ctx.remote);
  let pushFailed = false;

  git(['checkout', '-b', rescueBranch], { inheritStdio: true });
  try {
    git(['add', '-A'], { inheritStdio: true });
    git(['commit', '-m', `wip: emergency rescue from ${label}`], { inheritStdio: true });

    if (remoteConfigured) {
      const pushRes = git(['push', '-u', ctx.remote, rescueBranch], { allowFail: true });
      if (pushRes.stdout) process.stdout.write(pushRes.stdout + '\n');
      if (pushRes.stderr) process.stderr.write(pushRes.stderr + '\n');
      if (!pushRes.ok) {
        pushFailed = true;
        console.error(`[警告] 备份分支 ${rescueBranch} 推送到 ${ctx.remote} 失败，已保留在本地，请稍后手动推送。`);
        printPushFailureHint(`${pushRes.stderr}\n${pushRes.stdout}`, ctx.remote);
      }
    } else {
      console.log(`[提示] 未配置远端 ${ctx.remote}，备份分支 ${rescueBranch} 仅保存在本地。`);
    }
  } finally {
    const backRes = git(['checkout', prevRef], { allowFail: true, inheritStdio: true });
    if (!backRes.ok) {
      console.error(`[警告] 无法自动切回 ${label}，请手动执行 git checkout ${prevRef}`);
    }
  }

  console.log(`\n已将脏工作区备份至分支: ${rescueBranch}${remoteConfigured && !pushFailed ? `（已推送 ${ctx.remote}）` : '（仅本地）'}`);
  console.log(`已切回: ${label}（当前工作区已恢复干净）`);
  if (prevBranch && remoteConfigured) {
    console.log('\n如需把当前分支强制对齐远端最新进度，请运行:');
    console.log(`  git fetch ${ctx.remote} && git reset --hard ${ctx.remote}/${prevBranch}`);
  }

  if (pushFailed) {
    process.exit(1);
  }
}

function main() {
  try {
    const { repoArg, remoteArg, cmd, rest } = parseGlobalArgs(process.argv.slice(2));
    if (!cmd || cmd === '-h' || cmd === '--help' || cmd === 'help') {
      printHelp();
      return;
    }

    const repoRoot = resolveRepoRoot(repoArg);
    const ctx = loadConfig(repoRoot, remoteArg);

    switch (cmd) {
      case 'init':
        cmdInit(ctx, rest);
        break;
      case 'status':
        cmdStatus(ctx);
        break;
      case 'start':
        cmdStart(ctx, rest[0]);
        break;
      case 'checkpoint':
        cmdCheckpoint(ctx, rest);
        break;
      case 'rescue':
        cmdRescue(ctx);
        break;
      default:
        console.error(`未知子命令: ${cmd}\n`);
        printHelp();
        process.exit(1);
    }
  } catch (err) {
    console.error(`[错误] ${err.message}`);
    process.exit(1);
  }
}

main();
