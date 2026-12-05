# AISubScr 备份与灾备恢复

正式数据和测试数据各自生成加密快照。每份快照包含 SQLite 数据库、服务器本地上传目录和代码提交号。GitHub 私有备份仓库按环境保存 age 密文。收款、登录和邮件所需的 .env 与密钥由团队通过自己的密码库独立保管。原有 SESSION_SECRET 同时用于解密管理员双因素验证信息，恢复时优先取回原值。

## 设置备份

在可信的运维电脑上分别为正式和测试环境生成 age 恢复密钥。把恢复密钥保存在服务器之外，服务器只安装相应的加密公钥。确认团队成员能在主机丢失后访问代码仓库、备份仓库、恢复密钥和应用配置。

```bash
umask 077
age-keygen -o recovery-production.agekey
age-keygen -y recovery-production.agekey > backup-production.recipients
```

服务器需要 Python 3、age 和 Git。将 recovery.py 安装到 /usr/local/lib/aisubscr/recovery.py，将公钥安装到 /etc/aisubscr/backup-production.recipients、/etc/aisubscr/backup-staging.recipients。

在服务器为备份任务生成单独的 SSH 密钥，把公钥添加到私有备份仓库的 Deploy keys 并授予写入权限。用该密钥分别检出 snapshots-production 和 snapshots-staging 分支。两个检出应只供 root 操作，并各自配置 Git 作者。使用 GitHub 官方主机公钥验证连接。

在 root 专用 /etc/aisubscr/backup-production.env 与 /etc/aisubscr/backup-staging.env 中分别配置 AISUBSCR_BACKUP_REPO、AISUBSCR_BACKUP_GIT_CHECKOUT 和仅用于连接备份仓库的 GIT_SSH_COMMAND。安装 deploy/aisubscr-backup@.service 与 deploy/aisubscr-backup@.timer 后启用所需的定时器。

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now aisubscr-backup@production.timer
sudo systemctl start aisubscr-backup@production.service
sudo systemctl status aisubscr-backup@production.service
```

每天 03:00 UTC 生成一次快照。正式发布前额外运行一次对应服务，并确认 GitHub 的对应分支出现该次快照。上传失败时，密文仍留在 /var/backups/aisubscr/ 下。持有备份仓库写权限的运维电脑也可以上传已生成的密文。

```bash
python3 scripts/recovery.py upload \
  --github-repo haitao5867gg-cpu/aisubscr-backups /path/to/backup.tar.gz.age
```

定时任务将快照作为独立提交保存在对应的备份分支。超过 GitHub 单个 Git 文件上限时，可以使用上面的手动命令上传为私有 Release 附件。主机上的快照和 GitHub 上的历史快照由团队按实际保留需求管理。

## 原服务器损坏时恢复到新服务器

1. 在运维电脑上从私有备份仓库选择对应环境分支，下载所需时间的 age 文件。恢复点决定可找回的数据范围，快照之后的订单和库存变动需要核对。
2. 通过密钥登录初始化新主机，安装 Node 22、npm、git、Python 3、age、SQLite 和 nginx。建立应用服务账户及发布目录。恢复时仅在可信设备上使用恢复密钥。
3. 用 recovery.py 恢复到空目录。工具校验快照环境、加密完整性与 SQLite 完整性，并拒绝覆盖已有目录。正式站使用 production，测试站使用 staging。
4. 根据快照 manifest.json 的 commit 取回对应代码版本。通过密码库恢复 .env 和所需配置。把恢复出的数据库和 uploads/ 放入对应共享目录，校验文件权限，然后安装该环境的 systemd 服务。
5. 先启动源站并核对健康接口、管理员登录、保存商品和库存，以及备份时间点的订单与上传文件。接入 nginx 和 TLS，验证新源站后再切换 Cloudflare 到新主机。
6. 验证线上健康接口和买家流程。重新配置备份公钥和新主机的专用部署密钥，跑一次备份确认新主机的定时备份可接续。

```bash
git clone --single-branch --branch snapshots-production \
  https://github.com/haitao5867gg-cpu/aisubscr-backups.git ./recovery-download
python3 scripts/recovery.py restore --environment production \
  --identity /path/to/recovery-production.agekey \
  --destination ./recovered-production ./recovery-download/snapshots/<snapshot>.tar.gz.age
```

练习恢复时使用测试数据和新目录，并依次核对数据库、上传文件和版本提交号。应用版本回滚走 [部署说明](DEPLOY.md)。要将现有正式数据库恢复到过去的快照，先保留当前状态，核对可能丢失的变更，经项目负责人确认后再切换。
