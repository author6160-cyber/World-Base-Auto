#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..', '..');
const HANDOFF_REL = '_agents/HANDOFF.md';
const HANDOFF_ABS = path.join(REPO_ROOT, HANDOFF_REL);
const PROTECTED_BRANCHES = new Set(['main', 'master']);
const COMMIT_PREFIX_RE = /^(wip|feat|fix|docs|chore|refactor|test|style|perf)(\([^)]+\))?:/i;

function git(args, { allowFail = false, inheritStdio = false } = {}) {
  try {
    const out = execFileSync('git', args, {
      cwd: REPO_ROOT,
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

function getCurrentBranch() {
  const res = git(['symbolic-ref', '--short', '-q', 'HEAD'], { allowFail: true });
  return res.ok && res.stdout ? res.stdout.trim() : null;
}

function refExists(ref) {
  return git(['show-ref', '--verify', '--quiet', ref], { allowFail: true }).ok;
}

function getDirtyStatus() {
  return git(['status', '--porcelain']).stdout;
}

function ensureAllBranchesFetchRefspec() {
  if (!git(['remote', 'get-url', 'origin'], { allowFail: true }).ok) {
    return;
  }
  const refspecRes = git(['config', '--get-all', 'remote.origin.fetch'], { allowFail: true });
  const targetRefspec = '+refs/heads/*:refs/remotes/origin/*';
  const lines = (refspecRes.stdout || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (!lines.includes(targetRefspec)) {
    git(['config', '--replace-all', 'remote.origin.fetch', targetRefspec], { allowFail: true });
    console.log('[同步修复] 检测到单分支克隆，已自动放开 origin 全分支 fetch 配置。');
  }
}

function formatTimestamp() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return (
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  );
}

function printHelp() {
  console.log(`多 Agent Git 接力辅助脚本（无外部依赖）

用法:
  node _agents/scripts/relay.mjs status
      拉取远端状态，检查当前分支、脏文件、ahead/behind、活跃远端分支、最近提交与 HANDOFF 摘要

  node _agents/scripts/relay.mjs start [branch-name]
      从干净工作区切换或创建工作分支（默认 dev，禁止直接指定 main/master）

  node _agents/scripts/relay.mjs checkpoint "<message>" [--allow-main]
      暂存并提交全部改动（无约定前缀时自动补 wip: ），然后推送到 origin

  node _agents/scripts/relay.mjs rescue
      将当前脏工作区备份提交并推送到 rescue/<timestamp> 分支，再切回原分支
`);
}

function cmdStatus() {
  console.log(`仓库根目录: ${REPO_ROOT}`);

  ensureAllBranchesFetchRefspec();

  const fetchRes = git(['fetch', 'origin', '--prune'], { allowFail: true });
  if (!fetchRes.ok) {
    console.warn(`[警告] git fetch origin --prune 失败，以下为本地缓存状态：${fetchRes.stderr || fetchRes.stdout}`);
  }

  const branch = getCurrentBranch();
  if (!branch) {
    const head = git(['rev-parse', '--short', 'HEAD']).stdout.trim();
    console.warn(`[警告] 当前处于分离头指针（detached HEAD @ ${head}）`);
  } else {
    console.log(`当前分支: ${branch}`);
    if (PROTECTED_BRANCHES.has(branch)) {
      console.warn(`[警告] 当前位于保护分支 "${branch}"！开始开发前请先运行 node _agents/scripts/relay.mjs start dev 切到开发分支。`);
    }
  }

  const shortStatus = git(['status', '--short']).stdout;
  console.log('\n工作区状态:');
  console.log(shortStatus ? shortStatus : '(clean)');

  if (branch) {
    const remoteRef = `refs/remotes/origin/${branch}`;
    if (refExists(remoteRef)) {
      const hasUpstream = git(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], { allowFail: true }).ok;
      if (!hasUpstream) {
        git(['branch', '--set-upstream-to', `origin/${branch}`, branch], { allowFail: true });
      }
      const counts = git(['rev-list', '--left-right', '--count', `origin/${branch}...HEAD`]).stdout.trim();
      const [behindStr, aheadStr] = counts.split(/\s+/);
      const behind = Number(behindStr ?? 0);
      const ahead = Number(aheadStr ?? 0);
      console.log(`\n与 origin/${branch} 对比: ahead ${ahead} / behind ${behind}`);
      if (behind > 0 && ahead > 0) {
        console.warn(`[警告] 分支已分叉（ahead ${ahead}, behind ${behind}）！请先停下向用户确认，勿直接强推。`);
      } else if (behind > 0) {
        console.warn(`[警告] 本地落后远端 ${behind} 个提交！请先同步（git pull --ff-only）后再改代码。`);
      }
    } else {
      console.log(`\n与 origin/${branch} 对比: 远端尚无同名分支（首次 checkpoint 时将自动创建）`);
    }
  }

  const refsOut = git([
    'for-each-ref',
    '--sort=-committerdate',
    '--format=%(refname:short) | %(objectname:short) | %(committerdate:relative) | %(subject)',
    'refs/remotes/origin',
  ]).stdout;
  const activeRemote = refsOut
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => {
      const refName = line.split(' | ')[0];
      return refName !== 'origin' && refName !== 'origin/HEAD' && refName !== 'origin/main' && refName !== 'origin/master';
    });

  console.log('\n其他远端分支（活跃/备份）:');
  if (activeRemote.length === 0) {
    console.log('(无其他远端分支)');
  } else {
    for (const line of activeRemote) {
      console.log(`- ${line}`);
    }
  }

  console.log('\n最近 5 条提交:');
  console.log(git(['log', '-n', '5', '--oneline']).stdout || '(无提交记录)');

  if (fs.existsSync(HANDOFF_ABS)) {
    const content = fs.readFileSync(HANDOFF_ABS, 'utf8');
    const metaLines = content
      .split(/\r?\n/)
      .filter((line) => line.trim().startsWith('- **'));
    console.log(`\n${HANDOFF_REL} 摘要:`);
    console.log(metaLines.length > 0 ? metaLines.join('\n') : '(未找到元数据字段)');
  } else {
    console.log(`\n[提示] 未找到 ${HANDOFF_REL}`);
  }
}

function cmdStart(branchName) {
  const target = branchName || 'dev';
  if (PROTECTED_BRANCHES.has(target)) {
    console.error(`错误: 不允许用 start 切到保护分支 "${target}"，请使用默认 dev 分支或 wip/<任务名> 分支。`);
    process.exit(1);
  }

  const dirty = getDirtyStatus();
  if (dirty) {
    console.error('错误: 工作区存在未提交改动，已中止切换。请先提交 checkpoint、执行 rescue 备份，或手动清理后再重试。');
    console.error(dirty);
    process.exit(1);
  }

  ensureAllBranchesFetchRefspec();

  const fetchRes = git(['fetch', 'origin', '--prune'], { allowFail: true });
  if (!fetchRes.ok) {
    console.warn(`[警告] git fetch origin --prune 失败，将基于本地引用操作：${fetchRes.stderr || fetchRes.stdout}`);
  }

  const localExists = refExists(`refs/heads/${target}`);
  const remoteExists = refExists(`refs/remotes/origin/${target}`);

  if (localExists) {
    git(['checkout', target], { inheritStdio: true });
    if (remoteExists) {
      git(['pull', '--ff-only', 'origin', target], { inheritStdio: true });
    }
    console.log(`\n已切换到本地分支 "${target}"${remoteExists ? ' 并完成 fast-forward 同步' : ''}。`);
  } else if (remoteExists) {
    git(['checkout', '-b', target, '--track', `origin/${target}`], { inheritStdio: true });
    console.log(`\n已从远端 origin/${target} 检出并跟踪分支 "${target}"。`);
  } else {
    const baseRef = refExists('refs/remotes/origin/main')
      ? 'origin/main'
      : refExists('refs/heads/main')
        ? 'main'
        : 'HEAD';
    git(['checkout', '-b', target, baseRef], { inheritStdio: true });
    console.log(`\n已基于 ${baseRef} 新建分支 "${target}"。`);
  }

  console.log(`提醒: 动手改代码前请先更新 ${HANDOFF_REL} 中的「活跃分支 / 当前目标 / 当前状态」。`);
}

function cmdCheckpoint(rawArgs) {
  let allowMain = false;
  const messageParts = [];
  for (const arg of rawArgs) {
    if (arg === '--allow-main') {
      allowMain = true;
    } else {
      messageParts.push(arg);
    }
  }
  const rawMessage = messageParts.join(' ').trim();
  if (!rawMessage) {
    console.error('错误: 请提供提交摘要，例如: node _agents/scripts/relay.mjs checkpoint "完成 XX 校验"');
    process.exit(1);
  }

  const branch = getCurrentBranch();
  if (!branch) {
    console.error('错误: 当前处于分离头指针（detached HEAD），请先切到工作分支后再执行 checkpoint。');
    process.exit(1);
  }
  if (PROTECTED_BRANCHES.has(branch) && !allowMain) {
    console.error(`错误: 禁止直接向保护分支 "${branch}" 提交 wip checkpoint！请先切到工作分支（或仅在明确需要时加 --allow-main）。`);
    process.exit(1);
  }

  const dirty = getDirtyStatus();
  if (dirty) {
    const handoffTouched = dirty
      .split('\n')
      .some((line) => line.includes(HANDOFF_REL));
    if (!handoffTouched) {
      console.warn(`[提醒] ${HANDOFF_REL} 本轮未修改，请确认是否需要同步更新交接进度。`);
    }

    const finalMessage = COMMIT_PREFIX_RE.test(rawMessage) ? rawMessage : `wip: ${rawMessage}`;
    git(['add', '-A'], { inheritStdio: true });
    git(['commit', '-m', finalMessage], { inheritStdio: true });
  } else {
    console.log('工作区无新改动，跳过 commit，直接尝试推送现有提交...');
  }

  ensureAllBranchesFetchRefspec();
  git(['push', '-u', 'origin', 'HEAD'], { inheritStdio: true });
  const shortHash = git(['rev-parse', '--short', 'HEAD']).stdout.trim();
  console.log(`\n已推送：${branch} @ ${shortHash}`);
}

function cmdRescue() {
  const dirty = getDirtyStatus();
  if (!dirty) {
    console.log('工作区很干净，无需 rescue 备份。');
    return;
  }

  const prevBranch = getCurrentBranch();
  const prevRef = prevBranch ?? git(['rev-parse', 'HEAD']).stdout.trim();
  const label = prevBranch ?? `detached-${prevRef.slice(0, 7)}`;
  const rescueBranch = `rescue/${formatTimestamp()}`;

  git(['checkout', '-b', rescueBranch], { inheritStdio: true });
  git(['add', '-A'], { inheritStdio: true });
  git(['commit', '-m', `wip: emergency rescue from ${label}`], { inheritStdio: true });
  git(['push', '-u', 'origin', rescueBranch], { inheritStdio: true });
  git(['checkout', prevRef], { inheritStdio: true });

  console.log(`\n已将脏工作区备份并推送到分支: ${rescueBranch}`);
  console.log(`已切回: ${label}（当前工作区已恢复干净）`);
  if (prevBranch) {
    console.log('\n如需把当前分支强制对齐远端最新进度，请运行:');
    console.log(`  git fetch origin && git reset --hard origin/${prevBranch}`);
  }
}

function main() {
  const [, , cmd, ...rest] = process.argv;
  if (!cmd || cmd === '-h' || cmd === '--help' || cmd === 'help') {
    printHelp();
    return;
  }

  try {
    switch (cmd) {
      case 'status':
        cmdStatus();
        break;
      case 'start':
        cmdStart(rest[0]);
        break;
      case 'checkpoint':
        cmdCheckpoint(rest);
        break;
      case 'rescue':
        cmdRescue();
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
