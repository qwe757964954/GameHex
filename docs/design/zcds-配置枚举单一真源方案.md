# zcds 配置枚举单一真源方案

> 状态：在用（2026-12-02 核对）。剩余表侧事项见 §6。

## 1. 问题

zcds 过去把配置表的取值域在代码里手写一份：`ZCCardType`、`ZCModifierDomain`、`ZCControlKind`、`ZCStatId` 等 20 余个符号，每个都与某张表的某列一一镜像。两份定义靠人工同步，已经出现实测漂移：

| 类型 | 实测 |
| --- | --- |
| 表里有、代码没有 | `pvpCard.type = 6`（主角行，编译期按 `ZC_CAPTAIN_UNIT_ID` 排除，但枚举本身缺这个值）；`pvpAttrMap.sourceUnit = text` 下混入 `bannerCritRate`，与文本覆盖属性不是同一语义 |
| 代码有、表里没用 | `pvpAttrMap.domain` 表里只有 `unit/skill`，代码有 `building/economy/status`；`operation` 表里没有 `multiply`；`sourceUnit` 表里没有 `basisPoint/ratio` |
| 代码有、表里没用 | `pvpStatus.refreshPolicy` 表里 64 行全是 `refresh`，代码有 `refresh/extend/keep`；`pvpSkillPlan.progressionMode` 表里没有 `branch` |
| 同名不同义 | `pvpSkillPlan.stateMode` 全表 `none`，`pvpSkillBinding.stateMode` 全表 `counter`，代码用一个 `ZCSkillStateMode` 同时覆盖两张表 |
| 两套表示 | 卡牌职业/阵营在 `pvpCard.traits` 是中文（射手/花果），美术表 `cardUiArtClass/Camp` 是英文 id，中间靠 `CardLineupTypes` 手写映射 |
| 三份白名单 | 技能 `behaviorKey` 同时存在于表、`ZCSkillBehaviors.ZC_SKILL_BEHAVIORS`、`validate_skill_pipeline.mjs` 的 `LEGACY_RUNTIME_SCRIPTS` |

结果是改表不生效、改代码不知道表里有没有、新增取值静默走默认分支。

## 2. 真源规则

先分清两类枚举，避免把运行时状态机也塞进表：

| 类别 | 判据 | 真源 | 例子 |
| --- | --- | --- | --- |
| 配置枚举 | 取值由策划在表里填，代码只消费 | 配置表 | `ZCCardType`、`ZCControlKind`、`ZCStatId`、`ZCSkillTrigger` |
| 运行时枚举 | 代码内部状态、事件、表现分类，表里没有对应列 | 代码 | `ZCStatusEffectKind`、`ZCSkillTargetMode`、`ZCModifierSourceKind`、`ZCBattlePhase` |

配置枚举的链路固定为：

```
策划表（Excel）
  └─ npm run config:export            # eSon 导出
       assets/remoteRef/*.json
       └─ tools/config/gen_config_enums.mjs
            assets/script/app/generated/refGen/ZCConfigEnums.ts   # 生成物，禁止手改
            └─ 业务模块 re-export（ZCCombatCatalog / ZCStatSchema / ...）
                 └─ 消费方 import 路径不变
```

真源约束由 `tools/config/config_enums.json`（登记单）声明，校验器保证两边不漂：

- 表里出现的每个值都必须在登记单里有 `key/value`，否则 `config:validate` 失败；
- 登记单里表未使用的值标 `reserved: true`，表示代码已支持、等策划配置；
- 新增枚举值只改表 + 登记单，不改业务代码；业务代码需要新处理分支时，由 Schema/注册表校验显式报错。

登记单常驻工程内，不新增策划枚举表。职责按维护人拆开：策划只改业务表的取值；程序维护 `key/label`、`reserved` 扩展和来源过滤规则。表里出现未登记值时脚本报错，并打印可直接粘贴的登记条目，不会静默进入代码。

### 2.1 枚举值优先用数字

判定型、分派型枚举一律用数字 id：状态硬控、修改器域/运算/单位、技能触发/状态机/升级推进、战斗事件类型。这些值在结算闸门和事件流里每帧比较，数字更省，也不会因为表里英文拼写不一致而静默走默认分支。

标识型枚举保留字符串：

- `ZCStatId`、`ZCTextStatId`：属性名同时是 modifier 记录的 key、日志字段和配置列名，改数字会丢掉跨端对齐能力。
- `ZCCardRarity`、`ZCAttackTrait`、`ZCCampTrait`：值就是美术资源后缀（`rarity_gold`）和受击特效路径（`<职业>受击`），字符串即资源键。

新增字符串枚举必须在登记单写 `stringReason`，否则 `config:validate` 直接失败；判定型枚举标 `numericCandidate: true` 进入迁移排期。

## 3. 登记单格式

`tools/config/config_enums.json`：

```json
{
  "enums": {
    "ZCCardType": {
      "summary": "卡牌类型",
      "type": "number",
      "sources": [
        { "table": "pvpCard", "field": "type", "exclude": [{ "field": "id", "value": "1001" }] },
        { "table": "pvpTile", "field": "eligibleCardTypes" }
      ],
      "array": "ZC_CARD_TYPES",
      "labels": "ZC_CARD_TYPE_NAMES",
      "values": [{ "key": "Mine", "value": 1, "label": "金矿" }]
    }
  }
}
```

`sources[].where` 圈定行子集，`exclude` 排除已知独立行，`ignoreValues` 排除不属于本枚举的值。表格式同时支持 `{k,v}` 压缩列存与行对象数组。

## 4. 操作流程

1. 策划加值：只改业务表。跑 `npm run config:export` 时若出现未登记取值，脚本会列出「表名.字段 = 值」和一行待补条目；程序补 `key/label` 后重跑即可，不需要策划同步第二张表。
2. 只改登记单后重生成：`npm run config:enums`。
3. 提交前校验：`npm run config:validate`（含 `gen_config_enums.mjs --check`）。
4. 新增一个配置枚举：登记单加 `enums` 项 → 生成 → 在所属业务模块 `import` 后原路径 `export`，消费方零改动。
5. 不要把生成物复制进业务文件，也不要新增第二份 `as const` 数组。

## 5. 本轮改造

生成物 `assets/script/app/generated/refGen/ZCConfigEnums.ts` 覆盖 18 个配置枚举：

`ZCCardType`、`ZCCardRarity`、`ZCAttackTrait`、`ZCCampTrait`、`ZCPvpTileType`、`ZCSkillTrigger`、`ZCCombatEventType`、`ZCControlKind`、`ZCStatusBasis`、`ZCStatusRefreshPolicy`、`ZCStatOperation`、`ZCSourceUnit`、`ZCModifierDomain`、`ZCSkillStateMode`、`ZCSkillProgressionMode`、`ZCTextStatId`、`ZCNeutralResourceType`、`ZCStatId`。

业务侧只删定义、保留导出路径：

| 文件 | 保留符号 |
| --- | --- |
| `zcds/model/ZCCombatCatalog.ts` | `ZCCardType`、`ZCCardRarity`、`ZCAttackTrait`、`ZCCampTrait`、`ZCSkillTrigger`、`ZCCombatEventType` |
| `zcds/model/ZCStatSchema.ts` | `ZCStatId`、`ZCTextStatId`、`ZCModifierDomain`、`ZCStatOperation`、`ZCSourceUnit`、`ZCSkillStateMode`、`ZCSkillProgressionMode` |
| `zcds/model/ZCStatusEffect.ts` | `ZCControlKind`、`ZCStatusBasis`、`ZCStatusRefreshPolicy` |
| `zcds/model/ZCPvpTileRules.ts` | `ZCPvpTileType`、`ZC_PVP_TILE_TYPES` |
| `zcds/model/ZCNeutralResourceGroup.ts` | `ZCNeutralResourceType` |

护栏：`tests/config-enum-single-source.test.ts` 断言表值全部登记、生成物与登记单逐字一致、卡牌维度数组是同一引用。

## 6. 表侧待办（需要策划确认，未单侧修改）

1. 不新增枚举表。枚举定义留在 `tools/config/config_enums.json`，与代码同库维护；策划只改业务表。集中枚举表会让同一取值在业务表和枚举表各写一遍，加值要改两处，反而更容易漂。
2. `pvpAttrMap` 清理 41 行空 `statId` 占位行，或明确标 `enabled = 0`。
3. `stateMode` 统一语义：`pvpSkillPlan` 与 `pvpSkillBinding` 要么合并成一列，要么改成两个不同名字段。
4. `pvpAttrMap.sourceUnit = text` 拆分：文本覆盖（`type/model/attackType`）与 buff 名称（`bannerCritRate`）分开。
5. 卡牌职业/阵营把中文 traits 改为英文 id，`name` 列作为 label；影响 `pvpCounter/pvpBond` 与受击特效路径，需单独排期。
6. 技能 `behaviorKey` 由表显式引用行为注册表，删除 `validate_skill_pipeline.mjs` 里的第二份 `LEGACY_RUNTIME_SCRIPTS`。
7. 判定型枚举数值化，按批改表、登记单和测试断言，代码逻辑不动（符号常量不变）：
   - 第一批：`pvpStatus.control`、`periodicBasis`、`refreshPolicy`
   - 第二批：`pvpAttrMap.domain`、`operation`、`sourceUnit`
   - 第三批：`pvpSkillPlan.stateMode`、`progressionMode`、`pvpSkillBinding.trigger`、`pvpSkill.mode`

## 7. 未纳入本轮

- `ZCSkillBehaviors.ZC_SKILL_BEHAVIORS`：这是代码能力注册表（每个 key 对应实现），不能由表生成；后续做"表 ↔ 注册表"双向校验即可。
- `ZCEffectCatalog`：表现资源目录，等特效表统一后再迁。
- `ZCMapConfig` 的地图内联常量：属于关卡数据，不走枚举链路。
