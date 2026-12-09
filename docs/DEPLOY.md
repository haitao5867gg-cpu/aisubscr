# 零停机发布 / Zero-downtime deploy

日常发布从 [GitHub CI/CD 流程](CICD.md) 发起。本页保留主机部署与应急操作说明。

## 测试站和正式站

每次改动先部署到测试站。记录测试站健康接口返回的完整提交号，验收通过后用同一提交号发布正式站。两套环境分别维护商品、用户、订单、图片、邮件和支付配置。测试站使用新建的测试数据、模拟支付和控制台邮件。

| 环境 | 服务 | 运行版本 | 数据 | 源站端口 |
| --- | --- | --- | --- | --- |
| 测试 | aisubscr-staging.service | /opt/aisubscr-staging-current | /opt/aisubscr-staging-shared | 3001 |
| 正式 | aisubscr.service | /opt/aisubscr-current | /opt/aisubscr-shared | 3000 |

测试站首次初始化使用独立的 Linux 服务账户 aisubscr-staging、独立 Git 检出 /opt/aisubscr-staging、独立发布目录 /opt/aisubscr-staging-releases，以及单独生成的会话密钥。共享目录事先创建空的 staging.db、uploads/ 和 .env，由测试服务账户读写。初次部署会对空库应用迁移，管理员账号和测试商品用测试库单独创建。服务单元见 [deploy/aisubscr-staging.service](../deploy/aisubscr-staging.service)。

```bash
bash /opt/aisubscr-staging/scripts/deploy.sh --environment staging \
  --repo /opt/aisubscr-staging --ref origin/<candidate-branch>
curl -fsS http://127.0.0.1:3001/api/health
```

测试健康接口须返回 environment 为 staging、提交号匹配、ok 与 db 为 true。用测试后台上架商品、修改价格及库存，再用测试用户下单验收。已下单金额按订单原价保存，售罄商品无法下单。

「苹果与谷歌账号管理」只在测试站启用。首次使用前，为测试站的 `.env` 配置独立的 `PAYMENT_ACCOUNT_ENCRYPTION_KEY`，值为 32 个随机字节的十六进制编码，可用 `openssl rand -hex 32` 生成。把原密钥存入运维密码库，恢复测试数据库时沿用原密钥。更换会话密钥无需更换此密钥。

### 小豆支付沙箱

在小豆支付开放平台申请沙箱应用，从「应用凭证」取得沙箱的 Base URL、App ID、平台公钥及其标识，并登记测试环境的商户公钥。若应用启用了来源 IP 校验，在后台登记测试服务器的公网出口 IP。[小豆沙箱接入说明](https://xdfair.cn/docs/integration-guide/)

把商户私钥 PEM 和平台公钥文件放在 `/opt/aisubscr-staging-shared/xiaodou/`。目录权限用 `0700`，私钥权限用 `0600`，属主为 `aisubscr-staging`。平台公钥文件是 JSON 对象，键为平台公钥标识，值为对应的公钥 PEM 字符串。公钥轮换时可同时保留新旧两项。商户密钥标识由商户公钥自动派生。

在测试站的 `.env` 配好五项 `XIAODOU_SANDBOX_*` 变量（见 [配置示例](../.env.example)）并重启测试服务。打开测试订单，选择对应的小豆沙箱渠道，发起支付后可以模拟成功或失败。订单结果由小豆签名的响应或通知确认。支付步骤全程在测试站内完成。

如需验收小豆主动投递，在沙箱应用登记 `https://staging.aisubscr.com/api/payments/notify/xiaodou`。Cloudflare Access 只需对这条回调路径开放访问，站内仍逐笔验签。未开通回调时可在订单页主动核对付款状态。[小豆回调配置说明](https://xdfair.cn/docs/webhook/)

关闭时把 `XIAODOU_SANDBOX_ENABLED` 改为 `false` 并重启测试服务。

测试站可以先通过 SSH 转发访问。把 staging.aisubscr.com 提供给团队前，单独配置 DNS、TLS 和访问认证。反向代理只转发到 127.0.0.1:3001，并为测试响应设置 Cache-Control: private, no-store。

```bash
ssh -N -L 3001:127.0.0.1:3001 aisubscr
```

通过验收并确认发布后，先执行 [正式数据备份](RECOVERY.md)，更新正式 Git 检出，然后用测试过的完整提交号发布。

```bash
bash /opt/aisubscr/scripts/deploy.sh --environment production \
  --repo /opt/aisubscr --ref <tested-commit>
curl -fsS https://aisubscr.com/api/health
```

测试站回滚使用 deploy.sh --environment staging --rollback。正式站回滚使用 deploy.sh --environment production --rollback。数据库或整机恢复参见 [灾备恢复](RECOVERY.md)。


`scripts/deploy.sh` 在新目录里安装依赖并构建，旧进程继续对外服务。构建成功后才切换 `/opt/aisubscr-current` 并重启。健康检查未通过时自动切回上一版。

脚本**不会**执行 `npm run db:seed`、`npm run db:setup`、`npx prisma db seed`、`prisma db push` 或 `prisma migrate reset`，也**不会**删除上传文件或数据库文件。

The same rules in English: the script builds in a new directory while the old process keeps serving, switches a symlink, and switches back when `/api/health` does not report the new commit. It never seeds the database and never deletes uploads.

## 目录 / Layout

```
/opt/aisubscr-shared/.env
/opt/aisubscr-shared/production.db      # 以及旁边的 -wal / -shm
/opt/aisubscr-shared/uploads/           # 原来的 public/uploads
/opt/aisubscr-shared/release.env        # 脚本写入 GIT_COMMIT，不要手改
/opt/aisubscr-releases/<40位 sha>/      # 一次发布一个目录
/opt/aisubscr-current -> 上面的某个发布目录
```

每个发布目录里这三处是符号链接，不是拷贝：

- `.env` → `/opt/aisubscr-shared/.env`
- `prisma/production.db` → `/opt/aisubscr-shared/production.db`
- `public/uploads` → `/opt/aisubscr-shared/uploads`

`DATABASE_URL` 建议写成绝对路径，这样不依赖进程的工作目录：

```
DATABASE_URL="file:/opt/aisubscr-shared/production.db"
```

相对路径 `file:./prisma/production.db` 也能用，因为链接就在发布目录的 `prisma/` 下。SQLite 的 WAL 文件跟真实数据库文件放在一起，不要把 WAL 单独留在旧目录。

## 一次性切换 / One-time cutover

现有服务的工作目录是 `/opt/aisubscr`。先做这一次短暂停机，把数据和 systemd 指到共享目录与符号链接。之后的发布才由 `deploy.sh` 负责。这一步要在服务器上手动做，仓库里的脚本不会改正在运行的机器。

1. 看一眼备份任务。仓库里的 `deploy/backup.sh` 默认备份 `/opt/aisubscr-shared/production.db`。服务器上的 `/usr/local/sbin/aisubscr-backup` 如果还指向旧路径，改到新路径后再继续。
2. 停服务，让 SQLite 写完 WAL：

   ```bash
   systemctl stop aisubscr
   ```

3. 挪走数据（不要复制一半就删掉原文件；`mv` 同一块磁盘上是改名）：

   ```bash
   mkdir -p /opt/aisubscr-shared
   mv /opt/aisubscr/.env /opt/aisubscr-shared/.env
   mv /opt/aisubscr/prisma/production.db /opt/aisubscr-shared/production.db
   mv /opt/aisubscr/prisma/production.db-wal /opt/aisubscr-shared/production.db-wal 2>/dev/null || true
   mv /opt/aisubscr/prisma/production.db-shm /opt/aisubscr-shared/production.db-shm 2>/dev/null || true
   mv /opt/aisubscr/public/uploads /opt/aisubscr-shared/uploads
   ```

4. 把 `DATABASE_URL` 改成上面的绝对路径。确认 `.env` 权限仍是 `0600`，属主是运行服务的用户。
5. 用仓库里的 `deploy/aisubscr.service` 更新 `/etc/systemd/system/aisubscr.service`。关键三项：

   ```
   WorkingDirectory=/opt/aisubscr-current
   EnvironmentFile=/opt/aisubscr-shared/.env
   EnvironmentFile=-/opt/aisubscr-shared/release.env
   ExecStart=/usr/bin/node /opt/aisubscr-current/node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3000
   ```

   `release.env` 前面的 `-` 表示文件还不存在时忽略。`deploy.sh` 会在重启前写上 `GIT_COMMIT`。
6. 先让符号链接指向还没换掉的旧代码，服务可以马上起来：

   ```bash
   ln -s /opt/aisubscr /opt/aisubscr-current
   systemctl daemon-reload
   systemctl start aisubscr
   ```

7. 旧目录里的 `.env`、数据库、上传目录已经挪走。在旧目录补上同样的三条符号链接，否则这次启动读不到它们：

   ```bash
   ln -s /opt/aisubscr-shared/.env /opt/aisubscr/.env
   ln -s /opt/aisubscr-shared/production.db /opt/aisubscr/prisma/production.db
   ln -s /opt/aisubscr-shared/uploads /opt/aisubscr/public/uploads
   systemctl restart aisubscr
   ```

8. 若这台库还没执行过 baseline 的 `migrate resolve`，先按 README「生产数据库升级」做完那一次。`deploy.sh` 不会代跑 `migrate resolve`。

确认 `curl -fsS http://127.0.0.1:3000/api/health` 返回 `"ok":true` 后再做第一次脚本发布。

## 每次发布 / Every release

在服务器的 git 检出里（默认就是仓库根目录）：

```bash
sudo bash scripts/deploy.sh --ref origin/main
```

常用参数：

| 参数 | 作用 |
|------|------|
| `--ref <git-ref>` | 要发布的提交，默认 `HEAD` |
| `--repo <path>` | git 检出目录，默认是脚本所在仓库 |
| `--no-fetch` | 不执行 `git fetch` |
| `--rollback` | 切回上一版并做健康检查。不构建、不迁移、不 seed |
| `--prune-only` | 核对当前版本的健康状态后，按保留规则清理历史发布 |
| `--dry-run` | 与 `--prune-only` 一起使用，预览待清理目录 |

也可以用环境变量改路径：`RELEASES_DIR`、`CURRENT_LINK`、`SHARED_DIR`、`ENV_FILE`、`DB_FILE`、`UPLOADS_DIR`、`SERVICE`、`SERVICE_USER`（默认 `aisubscr`）、`HEALTH_URL`、`KEEP_RELEASES`（默认 `4`）。

脚本一启动就执行 `umask 022`。这台机器上 root 的 umask 是 `0077`，不改的话新目录是 `0700`、文件是 `0600`，服务用户读不到。构建和迁移都结束后、替换符号链接之前，脚本执行 `chown -RP "$SERVICE_USER:"` 把整个发布目录交给服务用户。`-P` 不跟随符号链接，共享的 `.env`、数据库和 `uploads/` 属主不变。回滚时先对上一版做同样的 `chown`，再把符号链接切回去并重启。否则 Next 写 `.next/cache` 会报 `EACCES`。账号必须已存在，名字只能是普通用户名。

The script sets `umask 022` itself because root's umask is `0077`. It chowns the release to `SERVICE_USER` (default `aisubscr`) after the build and before the symlink switch, and chowns the restored release on rollback, without following symlinks into shared data.

脚本顺序：

1. 确认 systemd 的 `WorkingDirectory`、`ExecStart` 和 `EnvironmentFile` 已经指向符号链接和共享文件。不符合就退出，不改动线上进程。
2. `git fetch`（除非 `--no-fetch`），解析出 40 位提交号。
3. 把该提交解包到 `/opt/aisubscr-releases/<sha>/`，接上三条符号链接。
4. 在新目录执行 `npm ci` 和 `npm run build`。这一段旧进程继续监听 3000。
5. `npx prisma migrate status`。没有待执行迁移时**不**停服务。输出里出现尚未应用的迁移时，才 `systemctl stop`，然后只跑 `npx prisma migrate deploy`。
6. `chown -RP` 把发布目录交给 `SERVICE_USER`。然后原子替换 `/opt/aisubscr-current`，写入 `release.env` 的 `GIT_COMMIT`，`systemctl restart`。
7. 最多约 30 秒轮询 `GET /api/health`。`ok` 与 `db` 必须为 `true`，且 `commit` 等于这次的提交号。
8. 健康检查失败：先 `chown` 上一版，再把符号链接和 `release.env` 改回去并重启。迁移本身不会自动回滚（只加列的迁移旧代码仍能读）。
9. 成功后默认保留当前版本和最近三个历史版本。指定回滚版本占一个历史名额，路径写在 `/opt/aisubscr-shared/previous-release`。正在使用、含本地配置或数据的目录受保护。将 `KEEP_RELEASES` 设为 `0` 可以关闭清理。

切回上一版：

```bash
sudo bash scripts/deploy.sh --rollback
```

脚本读 `previous-release`。文件不存在或已经失效时，改用发布目录里除当前以外最新的一个 40 位提交目录。它会 `chown` 那一版、替换符号链接、写入 `release.env`、重启，然后用那一版的提交号做健康检查。健康检查失败就切回刚才还在服务的那一版。这一步不跑 `npm ci`、不构建、不执行迁移，也不删除上传文件或数据库。迁移不会因为 `--rollback` 自动撤销。

非 root 运行时用 `sudo -n systemctl`，需要免密 sudo。同一时间第二份 `deploy.sh` 会因为锁文件退出。

In English, a successful deploy keeps the current release and three earlier releases by default. The rollback target counts toward that history. `deploy.sh --prune-only --dry-run` previews cleanup after checking the current release. `deploy.sh --rollback` switches to the rollback target, restarts the service, and verifies health. The original release is restored if the health check fails.

构建失败、迁移失败时，若服务曾被停下，脚本会把它拉起来并保持旧的符号链接。回滚路径里同样会先 `chown` 正在恢复的那一版。

## 上传文件 / Uploads

`next start` 在启动时记下 `public/` 里已经存在的文件。进程起来之后才放进 `public/uploads` 的图片不在这份清单里，商品图和客服二维码会 404，直到下次部署重启。浏览器里的地址仍然是 `/uploads/...`。`next.config` 在查找静态文件之前把这个路径改写到 `app/api/uploads/file/[...path]/route.ts`，由路由按请求从磁盘读出并流式返回。

目录来自环境变量 `UPLOADS_DIR`，默认 `public/uploads`。生产里这是指向 `/opt/aisubscr-shared/uploads` 的符号链接，所以不设置变量也能读到共享目录。要写绝对路径时，放进 `/opt/aisubscr-shared/.env`：

```
UPLOADS_DIR=/opt/aisubscr-shared/uploads
```

这和 `deploy.sh` 用来接符号链接的 `UPLOADS_DIR` 是同一个路径。应用在运行时读取，不需要为了改这个目录重新构建。

路由拒绝 `..`、反斜杠、空字节、编码后的路径穿越，以及指向目录外的符号链接。只提供 `.webp`、`.png`、`.jpg`、`.jpeg`、`.gif`。`Content-Type` 按扩展名设置，并带 `X-Content-Type-Options: nosniff`。商品图和客服二维码的文件名是 `products/<uuid>.webp` 或 `contact-qr/<uuid>.webp`（UUID，不是内容哈希），同一个 URL 不会改内容，因此缓存为：

```
Cache-Control: public, max-age=31536000, immutable
```

`/uploads/` 不经过中间件，避免被标成 `private, no-store`。`tickets/` 不在这份公开缓存里。工单截图仍写在上传目录的 `tickets/<uuid>.webp`，但 `/uploads/tickets/...` 一律 404。页面使用 `/api/tickets/attachments/<id>`，要登录，并且是工单主人或已启用两步验证的管理员。预览还没挂到工单上的图用 `/api/tickets/uploads/<id>`，只有上传者本人能打开。这两种地址都是 `private, no-store`。

可选：让 nginx 直接读共享目录，少一次 Node 转发。不写这段时，上面的路由仍然生效，商品图和二维码的 `/uploads/...` 地址不用改。如果写了别名，必须单独拒绝 `tickets/`，否则截图会绕过登录检查。服务单元的 `UMask=0077` 会把新文件写成 `0600`，属主是 `aisubscr`，Node 进程读得到，nginx 的用户默认读不到。要用别名，先给 nginx 用户读权限（例如 ACL）。

```nginx
location ^~ /uploads/tickets/ {
    return 404;
}
location /uploads/ {
    alias /opt/aisubscr-shared/uploads/;
    autoindex off;
    add_header X-Content-Type-Options nosniff always;
    add_header Cache-Control "public, max-age=31536000, immutable" always;
}
```

`next start` remembers the `public/` files that existed at process start. Images saved after that 404 until the next restart. The app rewrites `/uploads/...` to a route that streams from `UPLOADS_DIR` (default `public/uploads`) with traversal checks, image extensions only, a matching `Content-Type`, `nosniff`, and an immutable cache. Product and QR names are unique UUIDs. Ticket screenshots stay on that disk but are not part of the public route; nginx must return 404 for `/uploads/tickets/` when it aliases the directory. The nginx `alias` above is an optional faster path for product and QR images.

## 不要做的事 / Do not

- 不要在生产跑 seed 或 `db:setup`。那会重置管理员密码。
- 不要删除 `/opt/aisubscr-shared/uploads` 或 `production.db`。
- 不要在发布目录里放上传文件的实体拷贝。脚本发现这种情况会停止，避免把用户文件清掉。
- 健康检查走的是本机 `127.0.0.1:3000`，不经过页面缓存。`GIT_COMMIT` 必须由 `release.env` 注入，否则 `commit` 为 `null`，脚本会判定失败并切回。

## 经测试站核验的正式发布

升级备份脚本后，每次成功上传会在服务器备份目录写入最近一次远端备份回执。发布前先运行正式备份。使用同一版本内容在测试站完成验收，再执行：

~~~bash
bash /opt/aisubscr/scripts/deploy.sh --environment production --repo /opt/aisubscr --ref origin/main --verify-staging
~~~

该参数比较正式提交和测试站提交的文件树，也会检查正式备份回执是否在最近 26 小时内。合并产生新提交号时，核验仍以已测试的文件内容为准。

在服务器运行 `python3 scripts/recovery.py status --environment production` 可以查看最近一次远端备份。该命令在回执缺失、过期或环境不匹配时返回失败，便于监控。测试站可以用相同命令将环境参数改为 `staging`。

首笔真实交易开放前，确认候选回滚版本也支持正式与模拟模式区分，以及按账号预留库存。涉及真实订单的回滚先暂停收款，再核对在途订单和已付款记录。
