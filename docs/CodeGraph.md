# CodeGraph 代码图谱（本仓库已接入）

[CodeGraph](https://www.npmjs.com/package/codegraph) 把仓库索引成 SQLite 知识图谱（符号 + 调用/引用关系 + 文件），
一次 `codegraph_explore` 就能拿到「相关符号的逐行源码 + 它们之间的调用路径 + 改动影响面（谁依赖它、哪些测试覆盖）」，
代替 grep → 逐个 Read 的循环。

## 索引

```bash
codegraph init     # 首次：建 .codegraph/ 并全量索引（本仓库 343 文件 / 8.4k 节点 / 24k 边，约 1 分钟）
codegraph status   # 看规模、库大小、是否 up to date
codegraph sync     # 手动增量（serve 时文件监听默认开启，一般不用手动）
```

`.codegraph/` 自带 `.gitignore`（`*` + `!.gitignore`），数据库不会进 git。

## 从 DeepSeek Harness 里用

MCP 配置在 `~/.dsh/bundles/codegraph-mcp/cordis.patch.yml`，工具名 `mcp__codegraph__codegraph_explore`。
该 server 以 **per-project 模式**启动（无 `--path`），因此**每次调用都要显式传 projectPath**：

```
codegraph_explore(query: "SAVE_KEY defaultState load save", projectPath: "/Users/zain/Documents/projects/abyss")
```

不传会报 `No CodeGraph project is loaded for this session.` —— 这是刻意设计：宁可报错，也不让它在别的仓库上静默返回本仓库的代码。

若想让本仓库成为默认（省掉 projectPath），在 `cordis.patch.yml` 的 `args` 里加 `--path /Users/zain/Documents/projects/abyss` 并重载 bundle；代价是切到别的仓库时会默认查 abyss。

## CLI（不开 GUI 时）

```bash
codegraph query <名字>      # 找符号
codegraph explore <名字>    # 符号源码 + 调用路径（MCP 工具的等价命令）
codegraph callers/callees <名字>
codegraph impact/affected <名字>   # 改动影响面
```
