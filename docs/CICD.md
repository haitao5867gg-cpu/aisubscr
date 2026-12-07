# AISubScr 开发与发布

## 功能开发

1. 从 `staging` 建立功能分支，提交后向 `staging` 开 Pull Request。GitHub Actions 执行类型检查、Lint、单元测试、构建和浏览器流程测试。
2. 合并后自动部署到 [测试站](https://staging.aisubscr.com)。Actions 的 **Verify live staging** 通过时，测试域名已返回该提交及正常的数据库状态。
3. 在测试站验收功能。登录使用 Cloudflare 邮箱验证码。测试站的数据库、上传、邮件和付款配置独立，付款使用模拟模式。

## 正式发布

1. 验收后从 `staging` 向 `main` 开发版发布 Pull Request。保持提交内容与刚验收的测试版本一致。合并后等待 `main` 的 CI 通过。
2. 在 [Production release](https://github.com/haitao5867gg-cpu/aisubscr/actions/workflows/production-release.yml) 选择 **Run workflow**，分支选 `main`，操作选 **deploy**。发布负责人在该运行中批准 **production**。
3. 服务器从 GitHub 核对审批、`main` 提交、正在运行的测试版本和完整代码树。它先生成并上传对应环境的加密备份，再运行迁移和切换代码。**Verify live production** 通过时，正式域名已返回目标提交。
4. 正式发布进行中先等它结束，再合并下一批测试功能。若测试站已经切换到不同内容，正式发布会拒绝执行。验收下一版后发起新的发布请求。

## 回滚和故障

- 生产代码回滚走同一个工作流。选择 **rollback**，填入上一版完整提交号并审批。通过 `ssh aisubscr` 执行 `sudo readlink /opt/aisubscr-shared/previous-release` 可查上一版。回滚前会先备份，数据库迁移和已有业务数据保留。
- 服务器部署失败时查 `sudo journalctl -u aisubscr-cd.service -n 100 --no-pager`。测试发布可在修复后重跑该次 CI；正式发布使用新的工作流请求。若构建或数据库迁移失败，旧版本保留。健康检查失败时切回上一版。
- 发布通过健康检查后，每套环境保留当前版本和最近三个历史版本，指定回滚版本占一个历史名额。低于 3 GiB 空间会停止新发布。可用 `deploy.sh --environment staging --prune-only --dry-run` 预览测试站的清理范围，正式站使用 `--environment production`。备份与灾备恢复按 [恢复手册](https://github.com/haitao5867gg-cpu/aisubscr/blob/staging/docs/RECOVERY.md) 执行。

## 发布服务

GitHub 托管 CI。服务器每约三分钟读取 GitHub 工作流状态，发布到本机两个独立运行目录。服务器通过 HTTPS 读取公开的工作流与提交元数据。测试站的 GitHub 环境凭据只用于访问测试健康接口。

重装服务器时，把已审查的 `scripts/cd.py` 和 `scripts/deploy.sh` 安装到 root 所有的 `/usr/local/lib/aisubscr/`，与已配置的 `recovery.py` 同目录。发布目录的父目录由 root 管理，测试发布目录对测试服务组开放遍历权限。运行构建和迁移时使用对应环境的服务账号。

确认测试和正式服务、加密备份任务、GitHub 两个发布环境和分支规则已经配置，再安装 `deploy/aisubscr-cd.service` 与 `deploy/aisubscr-cd.timer`，执行 `sudo systemctl daemon-reload` 和 `sudo systemctl enable --now aisubscr-cd.timer`。凭据轮换时更新 GitHub 的 `staging` 环境中两项健康检查 Secret。
