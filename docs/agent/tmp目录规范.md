# tmp 临时目录规范

> 状态：在用（2026-12-17 核对）。守卫：`npm run verify:tmp-hygiene`（已接入 `npm run verify:guards`）。

`tmp/` 是本地临时产物目录（Git / SVN 均忽略），只放**运行中的任务目录**与**固定工具的活路径**。禁止把一次性脚本、日志、截图、备份直接落在 `tmp/` 根目录。

## 1. 根目录白名单（不得清理/改名）

| 条目 | 用途 | 依据 |
| --- | --- | --- |
| `tmp/verify/` | 验证基线快照，**目录内仅允许** `baseline.json`、`baseline-accept.log`、`function-body-layout-baseline.json`；其余临时日志给 24h 宽限，超时守卫报错 | `tools/verify/verify.mjs`；`baseline.json` 为相对基线零新增判据，删掉即失效 |
| `tmp/pbgen/` | 协议静态模块生成输出 | `tools/proto/gen_static_module.mjs` |
| `tmp/svn-staged.txt` | SVN 暂存清单 | `tools/dev/svn-stage.mjs`、`verify.mjs --staged` |
| `tmp/asset-reuse-report.json` | 资源复用审计输出 | `tools/verify/audit_asset_reuse.py`、`update_asset_reuse_allowlist.py` |
| `tmp/image-usage-audit.json` | 图片引用审计输出 | `tools/verify/audit_image_usage.py` |
| `tmp/gen_seven_day.mjs` | 被用例条件读取的生成器（存在时） | `seven-day.test.ts` |

临时豁免（被在用设计文档引用，到期后守卫报错要求清理）：

| 条目 | 到期 | 引用 |
| --- | --- | --- |
| `tmp/asset-dup-report.mjs`、`tmp/asset-dups.json`、`tmp/merge-common-batch2.mjs`、`tmp/merge-common-batch4.mjs`、`tmp/repoint-tybg.mjs` | 2026-12-24 | `docs/design/工程资源复用与冗余治理方案.md`、`docs/design/面板标题栏与按钮公共化清单.md` |

## 2. 任务目录约定

| 用途 | 路径 | 保留期 |
| --- | --- | --- |
| 单次任务脚手架 | `tmp/<task>-YYYYMMDD/`（示例 `tmp/review-20261217/`） | 任务结束即删，最长 14 天 |
| 备份快照 | `tmp/_bak-YYYYMMDD-<topic>/` | 任务结束即删，最长 14 天 |
| 日志/截图/中间脚本 | 放进对应 `tmp/<task>-YYYYMMDD/`，不落 `tmp/` 根目录 | 随任务目录 |

## 3. 清理口径与安全红线

- 根目录散落文件与非规范命名目录：24 小时宽限期，超时由守卫报错。宽限期内也应尽快归入任务目录或删除。
- 任务目录 / 备份目录：超过 14 天视为违规，需清理或把仍有价值的证据归档到 `docs/`、`outputs/`。
- 执行前将工作区根、允许的清理目录与每个候选路径规范化为绝对路径，逐级核对实际位置和路径段边界。拒绝上级跳转、根目录本身、受保护条目及穿越链接的路径。清单仅作候选，执行前重新核对，无法确认就跳过。
- 清理前先落清单（到 `outputs/hygiene-audit-YYYYMMDD/`），按「白名单 + 当天活跃 + 文档/工具引用」保留，其余按批次删除；并行任务写入中的当天文件不碰。
- 遇到 junction / symlink（如历史 `tmp/baseline/node_modules`、`tmp/wall-config-edit/node_modules`）只删除链接本身，**禁止**跟随进入目标目录，更不得删除仓库 `node_modules` 或运行时缓存。
- 不得删除 `tmp/verify/baseline.json`、`tmp/pbgen/`、`tmp/svn-staged.txt` 与当日仍在写入的暂存文件。

## 4. 防回流

- 守卫：`node tools/check-tmp-hygiene.mjs`（`npm run verify:tmp-hygiene`），检查白名单与基线存在、任务目录命名与 14 天保留期、根目录散件 24h 宽限；已接入 `tools/verify/run-guards.mjs`。
- 首次治理（2026-12-17）：`tmp/` 从 1,407 项 / 19,113 文件 / 829.6 MB 收敛到 276 项 / 1,730 文件 / 69.4 MB；删除陈旧条目 1,132 项（17,384 文件 / 760.3 MB），清单与脚本见 `outputs/hygiene-audit-20261217/`（`tmp-inventory-before.csv`、`tmp-cleanup-result.csv`、`cleanup-tmp.ps1`）。