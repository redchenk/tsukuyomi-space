# Room 的 pgvector 检索

登录用户的 Room 记忆继续从登录身份取账号。Mem0 调用本机 BGE-small-zh-v1.5 ONNX 模型生成 512 维向量。向量服务用事务内的账号上下文和显式账号条件执行精确余弦检索，业务服务在组装回复之前复核原文归属、版本及已撤销的事实。公共资料使用独立的表，向量候选与中文、日文、英文关键词的 FTS5/BM25 候选合并。角色资料可使用经版本复核且允许展示的站内角色条目。

## 安装和迁移

1. 给数据库服务器和恢复环境安装匹配 PostgreSQL 主版本的 pgvector。国内环境使用 PostgreSQL 17.12 和 pgvector 0.8.7。以管理员身份对目标业务库运行 `backend/local-memory/pgvector.sql`。
2. 为本机向量服务创建独立的 LOGIN 角色。以管理员授予下列权限。业务网站和 worker 通过既有 Unix socket 调用向量服务，只有该服务和导入工具需要连接向量库的凭据。

```sql
CREATE ROLE room_vector LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
GRANT USAGE ON SCHEMA room_search TO room_vector;
GRANT SELECT(id, user_id) ON public.room_memories TO room_vector;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA room_search TO room_vector;
```

3. 用数据库既有凭据管理方式为该角色设置认证。在向量服务的受保护环境中配置 `ROOM_VECTOR_DSN`。安装现有 Python 运行时依赖，再运行 `python -m pip install --no-deps --require-hashes -r backend/local-memory/requirements-pgvector.lock`。
4. 保持旧检索在线，用同一服务账号、模型和 SQLite 路径运行 `python backend/local-memory/import_pgvector.py`。指定 `ROOM_LOCAL_VECTOR_DB` 和 `SITE_KNOWLEDGE_DB` 可选择测试实例。导入先记录增量，再在一致快照中复制源数据，逐账号回读验证浮点字节和元数据，再追平增量。中断后使用相同的数据库重跑。两个集合均通过核对后，给向量服务和网站配置 `ROOM_VECTOR_BACKEND=pgvector` 并重启对应服务。
5. 在业务服务环境运行 `node scripts/backfill-room-style.cjs`，从已有聊天的用户原话补录明确的长期表达偏好。在测试站环境中设置 `ROOM_VECTOR_PYTHON` 为向量服务的 Python 路径，运行 `node scripts/verify-room-pgvector-chat.cjs`。它创建并清理两个合成账号，覆盖跨 125 个回合的改写召回、偏好取代、账号隔离和失败重放。通过 Unix socket 请求 `/health` 可检查实际存储后端和模型，`/knowledge/status` 可检查待索引数量。

## 持久化、恢复和回退

pgvector 保存全部语义向量。SQLite 保存兼容副本、变更队列以及公共全文索引。每次增删都在同一个 SQLite 事务中登记，PG 写失败后可重放。业务库删除记忆时，外键同步删除 PG 分块。持久化清理队列随后删除旧索引副本，即使账号的 worker 任务已被清除。公共知识搜索在推理繁忙时仍可返回关键词结果，接口的 `mode` 显示实际路径。

备份整个 PostgreSQL 业务库，保留同版本的向量服务、站内知识源文件和扩展镜像。恢复到独立数据库后，可用下列命令从同一 MVCC 快照重建两个本地文件。设置 `DATABASE_URL` 和 `ROOM_VECTOR_DSN` 分别指向还原库的业务账号和向量账号，使用向量服务的 Python 运行时。目标目录必须是新目录。

```sh
python backend/local-memory/restore_pgvector.py /private/recovery/room-indexes
```

恢复工具逐账号读取 PG 向量并重建私人兼容索引。公共部分使用同一数据库快照重放正式索引器的选文和分块规则，重新生成 FTS5 索引，按分块 ID 和来源版本装回已有向量。输出包含私人分块数、成功复用的公共向量数和仍需后台生成的公共分块数。将服务的两个 SQLite 路径指向恢复结果并验证用户归属、删除、角色资料和公共问答后再开放读取。

临时回退时将向量服务和网站的 `ROOM_VECTOR_BACKEND` 改为 `sqlite-vec`，重启后检查健康接口并复测检索。保留变更队列，恢复 pgvector 后即可追平。
