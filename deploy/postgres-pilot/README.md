# 月读空间 PostgreSQL 隔离试点

试点入口为 [https://192.3.99.214](https://192.3.99.214)。部署目录为 `/srv/tsukuyomi-pg-pilot`。本目录的脚本面向这台试点机。验证数据来自合成账号、文章、Room 对话和账务事件。

## 运行结构

| 组件 | 进程或容器 | 数据 |
| --- | --- | --- |
| HTTPS、游戏和 Live2D 资源 | `tsu-pg-pilot-edge` | 公共媒体、构建产物、独立 IP 证书 |
| 主站 API | `tsukuyomi-pg-pilot-web` | PostgreSQL 17 的 `site_trial`、独立上传目录 |
| 数据库 | `tsukuyomi-pg-pilot-db` | Docker 私有网络及持久卷 |
| Room 后台任务 | `tsukuyomi-pg-pilot-worker` | 同一主库中的队列、租约和索引状态 |
| 语义检索 | `tsukuyomi-pg-pilot-vector` | 本地 ONNX 模型、SQLite 向量库、Unix 套接字 |
| 官方 API 及钱包桥 | `tsukuyomi-pg-pilot-gateway`、`tsukuyomi-pg-pilot-relay` | 网关自己的 SQLite 库和主密钥，站内余额使用主站 PostgreSQL |
| 主站与网关共享回环地址 | `tsukuyomi-pg-pilot-net` | 供两个进程独立重启的网络命名空间 |

主站和 worker 使用 `site_runtime`。导入和测试模板使用另一个角色。站内试点管理员凭据保存在服务器的 `secrets/admin`，SSH 管理员可在本机读取。证书续期由 `tsukuyomi-pilot-certificate.timer` 管理。

## 数据迁移

`scripts/import-postgres.cjs` 接收一致的 SQLite 快照路径，目标由 `DATABASE_URL` 指定。它要求源库具有 001 至 061 的完整迁移记录，检查 SQLite 完整性与外键，并在一个 PostgreSQL 事务中装入空库。核对范围包括原列值、历史行顺序、自增序列、外键，以及文章搜索派生字段的生成。源库增加迁移后，主站启动检查会要求相应的 PostgreSQL 迁移。

主站保留原有同步数据库调用约定。每个 Node 进程使用一条 libpq 连接。钱包使用整型最小单位和幂等键，事务使用可串行化隔离。单实例长查询仍可能延迟同一进程的其他请求。

## 复核

试点服务器的 `ops` 目录保存原始输出。与本次发布关联的汇总见本目录的 [verification.json](verification.json)。

- `restore-rehearsal.sh` 把合成业务库备份到独立文件，恢复到新库，比较结构、所有权、序列和全部行。
- `import-retry.sh` 验证导入中途失败时的回滚、空库上的重试及已有目标库保护。
- `compare-load.sh` 在同一批合成数据上比较 SQLite 和 PostgreSQL 的四进程读写。每次操作读取近期 Room 消息并提交当日访问。
- `test-files.sh` 按测试文件创建临时 PostgreSQL 库，使用限制外部连接的 Docker 内部网络。服务容器在测试结束后销毁，临时测试库随后删除。
- `memory-roundtrip.cjs` 使用真的本地模型和后台进程进行记忆写入、检索、账号隔离和删除验证。
- `browser-routes.cjs` 需要 Playwright Chromium 和一个结果 JSON 输出路径。`browser-actions.cjs` 从标准输入读取试点管理员密码，测试登录、收藏、上传下载、钱包桥和管理终端。两者都只允许向试点域发出浏览器请求。
- `restart-rehearsal.py` 会重启试点数据库和 API。它通过真实文章查询检查恢复，并验证重启前提交的数据。其他验收测试应在这一演练结束后运行。

## 国内上线前的验证范围

本轮完成的是隔离环境验证。国内切换需要使用国内侧的一致快照重新迁移、逐行核对并复算余额与冻结额，还需用实际网关配置检验回调和依赖。切换前需停止所有旧库写入者，包括 API、后台任务和定时任务。开放 PostgreSQL 写入前可以回到冻结的 SQLite 快照。开放写入后，需要保留新交易并核对增量再回切，直接恢复旧快照会丢失期间的新数据。本轮验证覆盖逻辑备份恢复。跨机故障转移和按时间点恢复需要各自的演练。

## 国内正式运行

2026 年 12 月 4 日，国内受限测试站完成 QQ 授权、支付宝支付及签名通知、付费 AI 和 Room 记忆验收。正式站于北京时间 23:35:46 开放 PostgreSQL 用户流量。停写快照覆盖 99 张业务表、480,688 行和 103 个外键。49,027 条有效记忆均能对应原有向量。正式数据库备份已恢复到独立数据库并完成钱包对账。

国内 PostgreSQL 实例通过 Unix 套接字服务。Room 的本地 ONNX 模型和 sqlite-vec 索引、官方 AI 网关的独立账库仍由各自的服务管理。生产站使用每次部署前的原生备份命令 `SITE_PG_BACKUP_COMMAND`，每日备份由 `tsu-cn-pg-backup.timer` 运行。友链监测的空环境进程通过 `/etc/tsukuyomi-space-cli/postgresql.env` 获取站点运行角色配置，该文件限站点服务账号和管理员读取。
