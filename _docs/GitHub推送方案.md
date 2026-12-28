# GitHub 推送方案（本机 / 新会话速查）

> 适用：本机 Windows（Git `2.55.0.windows.3`，默认 schannel 后端）+ Git Bash；仓库 `E:/Projects/世界基底`。
> 2026-12-28 实测：普通 `git push` / `relay.mjs` 自动 push 会报 `schannel CRYPT_E_NO_REVOCATION_CHECK`；下面第 1 节的命令可直接推送成功。

## 1. 直接可用的推送命令（复制即用）

```bash
cd "E:/Projects/世界基底"
GCM_INTERACTIVE=never git -c http.version=HTTP/1.1 -c http.sslBackend=schannel -c http.schannelCheckRevoke=false push origin HEAD:dev
```

- 三个 `-c` 缺一不可：**`http.sslBackend=schannel` 与 `http.schannelCheckRevoke=false` 必须成对给**（只给 `schannelCheckRevoke=false` 仍会报 `CRYPT_E_NO_REVOCATION_CHECK`）；`http.version=HTTP/1.1` 用于避开代理 / HTTP2 下的断流。
- 只推 `dev`（`HEAD:dev`）；**`main` 当前禁推**（用户 2026-12-28 07:53 恢复：未经明确解禁不得向 `main` 推送 / 合并 / 打 tag）。
- 网络默认走环境变量里的代理（`echo "$HTTPS_PROXY"` 查看；端口每个会话 / 每次加速器启动可能变，14178 / 4876 / 11765 都出现过）。代理不稳时可剥离后直连：

```bash
HTTPS_PROXY= HTTP_PROXY= ALL_PROXY= GCM_INTERACTIVE=never git -c http.version=HTTP/1.1 -c http.sslBackend=schannel -c http.schannelCheckRevoke=false push origin HEAD:dev
```

  直连能否通取决于当时网络；先用「诊断」一节的 curl 测代理 / 直连哪个是 200。
- `GCM_INTERACTIVE=never` 防止凭据管理器弹窗把命令挂住（凭据已在本机存好）。

## 2. 标准流程（每轮改完仓库文件）

1. 开工：`node _agents/scripts/relay.mjs status`（确认在 `dev`、与 `origin/dev` 齐平；读 `_agents/HANDOFF.md`）。
2. 改动后跑最小校验（相关 `_test/test-*.mjs`；改提示词 / 世界书再 `node books/build.mjs` + `node ext/build-ext.mjs --check`）。
3. 更新 `_agents/HANDOFF.md`（≤40 行）。
4. `node _agents/scripts/relay.mjs checkpoint "<中文摘要>"` —— **它内部的 `git add -A && git commit` 通常成功，只是自动 push 可能报 TLS 错**；输出里找 `[dev xxxxxxx] ...` 与 `[错误] git push ... 失败`。
5. 补推：用第 1 节命令；然后验证 `git status -sb` 显示 `## dev...origin/dev`（没有 `[ahead N]`）。
6. 不要强推、不要 `rebase` 改写已推送的 `dev` 历史（酒馆「更新」`git pull` 会冲突）。

## 3. 诊断（复制即用）

```bash
cd "E:/Projects/世界基底"
git status -sb                                  # 看分支 / [ahead N]
echo "HTTPS_PROXY=$HTTPS_PROXY"                 # 当前代理端口（每个会话可能变）
curl --ssl-no-revoke -sS -m 10 -o /dev/null -w "via proxy: %{http_code}\n" -x "$HTTPS_PROXY" https://github.com
curl --ssl-no-revoke -sS -m 10 --noproxy '*' -o /dev/null -w "direct:    %{http_code}\n" https://github.com
git -c http.version=HTTP/1.1 -c http.sslBackend=schannel -c http.schannelCheckRevoke=false ls-remote origin refs/heads/dev
```

- curl 测「网络 + 代理」能否到 GitHub；`--ssl-no-revoke` 只是绕 curl 自己的证书吊销检查，git 侧不能只靠它。
- `ls-remote` 返回远端 `dev` 的 commit hash = git 链路 OK；与 `git rev-parse HEAD` 对照即可判断是否需要 push。
- 本机 curl / git 报吊销检查错是**本机到 CRL / OCSP 的网络（代理 / 校园网）不通**，不是仓库或权限问题。

## 4. 报错 → 原因 → 处理

| 报错（节选） | 原因 | 处理 |
|---|---|---|
| `schannel: next InitializeSecurityContext failed: CRYPT_E_NO_REVOCATION_CHECK (0x80092012)` | Git 用 schannel 做证书吊销检查，但本机到 CRL / OCSP 不通；且默认 / 单独 `http.schannelCheckRevoke=false` 不生效 | 用第 1 节完整命令（**必须同时带 `-c http.sslBackend=schannel -c http.schannelCheckRevoke=false`**） |
| `CONNECT tunnel failed, response 502` / `Empty reply from server` / `schannel: server closed abruptly (missing close_notify)` | 本地代理（`$HTTPS_PROXY`）不稳 / 到 GitHub 断链 | 重试；或剥离代理直连（`HTTPS_PROXY= HTTP_PROXY= ALL_PROXY=`）；先用诊断 curl 确认代理 / 直连哪个是 200 |
| `Failed to connect to github.com:443 after ... ms: Could not connect to server` | 直连不通，或代理端口变了 | `echo "$HTTPS_PROXY"` 看当前端口；走代理或等网络恢复 |
| `SSL certificate problem: unable to get local issuer certificate` / `OpenSSL verify result: unable to get local issuer certificate (20)` | 用了 `-c http.sslBackend=openssl`（本机 OpenSSL 证书链不完整） | 换回第 1 节 schannel 命令；**不要用 openssl 后端** |
| `fatal: Authentication failed` / `could not read Username` | 凭据失效 / 需交互 | 交互终端完成一次 GitHub 登录（Git Credential Manager），或配置 PAT；**不要把 token 写进仓库 / 文档** |
| `[rejected] ... (non-fast-forward)` / `fetch first` | 远端 `dev` 有新提交（另一会话 / 设备推过） | 先 `git fetch origin dev` 看差异，合并 / 对齐后再推；**禁止 `--force` / `rebase` 改写 `dev` 历史** |
| `relay.mjs` 报 `[错误] git push ... 失败`，但 `git log` 有新提交 | 只是自动 push 失败，本地 commit 已成功 | 用第 1 节命令补推 |
| `build-ext --check` / `test-drift` 报产物或行尾不一致 | 文件被写成 CRLF（切换分支 / 编辑器） | 本仓库已设本地 `core.autocrlf=false`；把工作区 CRLF 文本转回 LF（遍历 `git ls-files`），重建产物；不要提交纯行尾改动 |

## 5. 可选：一次配置，让新会话普通 `git push` 也能过

当前**未改**全局 git 配置。如果希望新会话不需要每次带 `-c`（本机全局，影响所有仓库，可随时 `git config --global --unset <key>` 撤销）：

```bash
git config --global http.sslBackend schannel
git config --global http.schannelCheckRevoke false
git config --global http.version HTTP/1.1
```

> 说明：`schannelCheckRevoke=false` 关闭 HTTPS 证书吊销检查（这正是绕过 `CRYPT_E_NO_REVOCATION_CHECK` 的根因），会降低对中间人证书吊销的校验；`http.version=HTTP/1.1` 是代理兼容。若是代理 `502` / `Empty reply` 这类链路问题，全局配置也救不了——仍需诊断 curl + 重试 / 直连 / 换网。

## 6. 给新会话的最小提示（可直接贴）

```text
先跑 node _agents/scripts/relay.mjs status；推送若报 schannel / CRYPT_E_NO_REVOCATION_CHECK 或 502，按 _docs/GitHub推送方案.md 第 1 节命令补推（必须同时带 -c http.sslBackend=schannel -c http.schannelCheckRevoke=false）；main 禁推，只推 dev。
```

## 7. 本次定位记录（2026-12-28 08:41）

- 现场：`dev` 本地 ahead 2（`3af12a2` v5.3.0、`103456a` 文档），`push origin HEAD:dev` 失败，报 `schannel ... CRYPT_E_NO_REVOCATION_CHECK`；环境 `HTTPS_PROXY=http://127.0.0.1:11765`（新端口）。
- 实测：curl（代理 / 直连）加 `--ssl-no-revoke` 均 200；git 仅加 `-c http.schannelCheckRevoke=false` 仍失败；`-c http.sslBackend=openssl` 报证书链失败；**`-c http.version=HTTP/1.1 -c http.sslBackend=schannel -c http.schannelCheckRevoke=false` 成功**，已把 `39450c3..3af12a2` 推上 `origin/dev`。
- 结论：新聊天「推不了」不是仓库 / 权限问题，而是本机 schannel 吊销检查 + 每次会话代理端口变化；用第 1 节命令（或第 5 节全局配置）即可。
