# Territory 测试当前失败基线

> 已归档（2026-12-21）。领地专项记录仅反映当次分批运行。现行说明见[测试基线维护规范](../../agent/测试基线维护规范.md)。以下为历史材料，不作为操作指令或验收依据。

记录时间：2026-12-18。范围：`tests/territory-*.test.ts` 共 154 个文件，按每批 20 个文件执行 `npx tsx --require ./tools/cocos-easing-loader.cjs --test`。

本轮结果：3,122 条用例 / 3,076 通过 / 46 失败。

失败集中在 22 个文件，按原因归类：

| 类别 | 失败文件 | 说明 |
| --- | --- | --- |
| 章节/关卡配置漂移 | `territory-campaign-config.test.ts`、`territory-progress.test.ts`、`territory-chest-open.test.ts`、`territory-idle-reward.test.ts`、`territory-boss-and-random-building.test.ts`、`territory-home-focus.test.ts`、`territory-patrol-chest.test.ts`、`territory-patrol-chests.test.ts`、`territory-async-reward-config.test.ts` | 真表数据与旧断言不一致，属于既有基线 |
| 旧源码守卫 / 注释守卫 | `territory-decoration-bubble.test.ts`、`territory-guide-shake.test.ts`、`territory-monster-info.test.ts`、`territory-page-current-json.test.ts`、`territory-presenter-resource.test.ts`、`territory-hex-recolor.test.ts`、`territory-reward-fx-layer.test.ts`、`territory-chest-bubble.test.ts`、`territory-chest-animation.test.ts`、`territory-tab-return-optimization.test.ts` | 依赖旧文件结构、旧方法文本或旧 Sprite 类型断言 |
| prefab / 面板结构 | `territory-async-player-panel.test.ts`、`territory-monster-box-prefab-refs.test.ts` | prefab 字段与 `panel.open` 相关既有基线 |
| 订阅项守卫 | `territory-cell-subscriptions.test.ts` | 实际监听列表比旧断言多 `reconnectSuccessAndLogin` |

处理顺序：先迁移源码读取型守卫（`tests/helpers/territory-source.ts`），再做拆分；配置与 prefab 基线单独排期，不与拆分提交混合。