# UI 统一进出场动效 · 实现说明

> 状态：实现说明（最后核对 2026-11-20，增补 §7 卡牌升级详情时间轴动效）。

> 对应需求（2026-11-18）：
>
> > 游戏 UI 统一动效制作
> > 1. 所有的 2 级 3 级界面打开增加界面切换动效；
> > 2. 所有的弹窗增加一个统一的打开关闭过渡动画；
> > 3. 回到【章节地图】各模块的 UI 平滑进入的动画效果。

本工程 2 级 / 3 级界面**全部是 `PopupBase` 子类**（联盟、商店、卡牌、邮件、排行、活动等 60+ 个，
经 `PopupManager` 统一加载与入栈），所以需求 1 与需求 2 落在**同一处**：弹窗框架的打开 / 关闭链路。
需求 3 单独落在主城页（`ArenaRoot`）的模块级入场。

---

## 1. 一句话结构

| 关注点 | 归属 | 说明 |
| --- | --- | --- |
| 过渡曲线（起止值 / 缓动 / 时长） | `framework/ui/UIMotion.ts` | 纯函数、零 `cc`，可单测；视图不写时间常量 |
| 把曲线写进节点 | `framework/ui/UIMotionPlayer.ts` | 判定档位 → `startedAt` 逐帧采样 → 写 `UIOpacity` / 缩放 / 位置 |
| 打开即起播、关闭先播离场再销毁 | `framework/ui/PopupManager.ts` | 唯一的接线点，业务弹窗不用写任何代码 |
| 谁来播、能不能播 | `framework/ui/PopupBase.ts` | `motionEnabled`（默认 `true`），子类可关 |
| 章节地图各模块的节奏表 | `app/main/MainHudMotion.ts` | `MAIN_HUD_INTRO_PLAN` 纯参数 + 进度公式 |
| 章节地图模块入场的执行者 | `app/main/MainHudIntro.ts` | 运行时挂在页面根，按模块名找节点 |
| 起播时机 | `app/main/MainPage.ts` → `onTerritoryPresented` | 地图首帧就绪（`TerritoryViewEvent.Presented`）才播 |

**全程不建 tween。** 弹窗实例会进缓存池、主城页每次切 tab 都重建，tween 在节点停用 / 回收后仍会跑完，
回调里访问到的已是别人的节点（同 `docs/章节地图动画与点击反馈实现说明.md` 的口径）。
这里一律 `startedAt` + `schedule(step, 0)`，**静止时完全不进函数**。

---

## 2. 曲线参数（唯一真源 `UIMotion.ts`）

| | 进场 · 面板档 | 进场 · 整屏档 | 关闭（两档同值） |
| --- | --- | --- | --- |
| 时长 | 0.28s | 0.24s | 0.16s |
| 缓动 | `out-back`（带过冲） | `out-cubic` | `in-quad`（加速离场） |
| 透明度 | 0 → 1 | 0 → 1 | 1 → 0 |
| 缩放 | 0.92 → 1 | 0.96 → 1 | 1 → 0.94 |
| 纵向位移 | −18px → 0（从下方浮起） | 0（不做位移） | 0 → −10px |

三条口径：

1. **关闭永远比进场短、比进场急**：玩家已经做了决定，动画只负责收尾，不能让人等。
2. **整页缩放必须收敛**（0.96 而不是 0.92）：整页缩太多会把页面边缘缩进屏幕、露出底下那一页，
   看起来像「页面没铺满」而不是「在切换」。整页也**不做位移** —— 整页平移同样会露底。
3. **透明度单独 clamp**：`out-back` 在中后段会顶过 1，直接乘 255 会写出 285（非法值）。
   `uiMotionSample` 里对透明度单独 `clamp01`，过冲只允许作用在缩放上。

### 档位判定（`uiMotionKindOf`）

根节点自身、**或任一直接子节点**铺满设计分辨率 90% ⇒ `screen`；否则 `panel`。

为什么不只看根节点：本工程不少大页 prefab 的根节点是随手给的 `100×100`，
整屏尺寸靠子节点上的 `Widget` 撑开（联盟系列 14 个弹窗里 13 个如此）。
只看根节点会把整屏大页判成小面板 ⇒ 整页被缩到 0.92、边缘露底。

为什么不看「有没有全屏底图」：`Chat` 这类对话框同样带一张 720×1280 的 `Mask`，
与整屏页在结构上分不开。两档都只是「淡入 + 缩放」，判错也不穿帮。

---

## 3. 接线（业务弹窗零改动）

```
open:   PopupManager._openNew
          node.active = true
          UIMotionPlayer.playEnter(node)      ← 此刻还没渲染过一帧，写起始帧不会闪
          popup._internalOpen(...)            ← 业务 onOpen 照旧

close:  PopupManager.close
          出栈 → onClose → 资源释放            ← 全部同步做完（业务侧「已关闭」）
          UIMotionPlayer.playExit(node, () => 销毁 / 回收)
          this._exiting += 1                  ← 淡出期间仍占着最上面几个兄弟位
```

两点必须记住：

- **「业务已关闭」与「画面上还在淡出」是两件事**。`close()` 返回后 `get / has / count` 已经看不到它了，
  只有节点的视觉寿命被延后 0.16s。不要在 `close()` 之后还指望能拿到节点上的引用。
- **`_baseSiblingIndex()` 要扣掉 `_exiting`**：漏了这一步，刚露出来的下层弹窗会被排到淡出层之上，
  离场就变成「直接被盖掉」（动画白做，且没有任何报错）。

### 显式关掉的清单（`motionEnabled = false`）

| 页面 | 为什么 |
| --- | --- |
| `Toast` | 瞬时提示，1.6s 的存活期里塞两段过渡会和下一条抢拍 |
| `LoadingPopup` | 它的意义是「立刻让玩家知道在等」，淡入把这层意义抹掉 |
| `CommonTips` | `initStandalone` 场景（不走 `PopupManager`），显式关掉以免将来挪回去时行为突变 |
| `ZCGuidePanel` | 引导按「面板出现」推台词与焦点孔，整页淡入会让 `active` 与「看得见」错开 0.24s |
| `HeroObtainPage` | 自带整套入场编排（底图 / 放射光 / 标题 / 英雄各走各的曲线），再叠一层会拉长一倍 |

---

## 4. 章节地图（`ArenaRoot`）的模块入场

节奏表 `MAIN_HUD_INTRO_PLAN`（`name` 必须是 `ArenaRoot.prefab` 的**直接子节点名**，
`tests/main-hud-intro.test.ts` 会拿 prefab 对一遍，改名即红）：

| 模块 | 延迟 | 时长 | 起始偏移 | 起始缩放 |
| --- | --- | --- | --- | --- |
| `EntranceLayer` | 0.06 | 0.32s | −18px | 1 |
| `TopHud` | 0.10 | 0.32s | +40px（从上落下） | 1 |
| `BottomHud` | 0.14 | 0.32s | −40px（从下升起） | 1 |
| `OSRankEntry` | 0.18 | 0.30s | 0 | 0.72（弹出来） |
| `BeginGame` | 0.22 | 0.30s | 0 | 0.80 |
| `ChestBar` | 0.26 | 0.30s | −24px | 1（默认收起，播放时跳过） |

- **延迟一律递增**，相邻只差 40~60ms：差得再多就变成「一件一件出现」，像卡了。
- 收起的模块（未解锁的宝箱入口 / 快速寻敌）**跳过**：它们自己在解锁那一刻有生成动画，抢着淡入会「先虚一下再弹出来」。
- 收尾与打断**逐项复位**（位置 / 缩放 / 透明度全量写回）。切 tab、进战斗、`active=false` 都不能把 HUD 留在半透明。
- 🔴 **位置由 `Widget` 决定的模块（`TopHud` / `BottomHud` / 宝箱栏）不许写「挂载时抓的快照」**：
  挂在 `ArenaRoot` 上的 `MainHudLayout` 才是它们的真源，入场每一帧都用 `Widget.updateAlignment()`
  现问落点再叠偏移（`MainHudIntro.placeAt`）。原因见下一节「为什么不能写快照」。

### 为什么不能写快照（2026-12-04「新手引导结束，UI 适配会偏高」）

`ArenaRoot` 的 `Widget` 是 `ALWAYS`：它要到**第一帧 `update()`** 才把 prefab 的设计高 1280 撑到
实际可见高（720×1598 的手机差 318）。而入场预备发生在同一帧更早的 `start()`，
那一拍量到的 `BottomHud` 还在「1280 的底边」（−510）。用这个数复位，底栏就永远悬在
`BottomNav` 上方 `(可见高 − 1280) / 2 = 159px`，下面空出一段地图 —— 截图里的「偏高」。

两处一起改才闭合：

- `MainHudLayout.applyLayout()` 在根节点 `SIZE_CHANGED`（= 撑好的那一刻）后 `realignChildren()`，
  把所有直接子节点的 `Widget` 重算一遍；
- `MainHudIntro` 收尾 / 打断都走 `placeAt(item, 0)`，有 `Widget` 就现算落点，没有才用快照。

顺带一条口径：`BottomHud` 的 `Widget` 是 `ON_WINDOW_RESIZE`（只对齐一次），**不要**为了省事改成
`ALWAYS`——那会让入场的 −40px 位移每帧被对齐覆盖，底栏变成只淡入不升起。

### 起播时机

`MainTerritoryMap` 首帧渲染成功后派发的 `TerritoryViewEvent.Presented`，不是 `onLoad`：

- 登录首屏时 `ArenaRoot` 是在登录图底下**预挂载**的，`onLoad` 起播等于在遮挡物后面演完；
- 切 tab 回来时 prefab 才刚 `instantiate`、地图数据还没到，`onLoad` 起播只能看到「先亮一下再淡」。

没有地图宿主的场景（测试桩 / 预览）没人发 `presented`，`MainPage.start()` 里延后一帧补一次。

---

## 5. 怎么改 / 怎么扩

| 想做的事 | 改哪里 |
| --- | --- |
| 调快慢、加大/减小幅度 | `UIMotion.ts` 的 `UI_MOTION_*` 常量（改一处，界面与弹窗同时生效） |
| 让某个弹窗不做过渡 | 子类写一行 `motionEnabled = false`（理由写进注释） |
| 主城新增一个模块要跟进场 | 在 `MAIN_HUD_INTRO_PLAN` 里加一行（名字必须是 `ArenaRoot` 直接子节点） |
| 主城入场整体更快/更晚 | 改对应行的 `delay` / `seconds`，保持 `delay` 递增 |

---

## 6. 验证

| 用例 | 钉住什么 |
| --- | --- |
| `tests/ui-motion.test.ts` | 曲线参数（进场从全透明起、关闭更短更急）、过冲只作用在缩放、进度边界、播放器起播/收尾/打断、档位判定、管理器接线与延迟销毁 |
| `tests/main-hud-intro.test.ts` | 节奏表对得上 prefab 真实节点、延迟递增、方向正确、播放器逐项复位、`presented` 触发 |

```
npx tsx --test tests/ui-motion.test.ts tests/main-hud-intro.test.ts
```

`tests/popup-lifecycle.test.ts` 里 `UIMotionPlayer` 被桩成「播不上」，让关闭链路走同步销毁 / 回收，
继续守住原有的生命周期与实例池语义 —— 过渡是否真的逐帧跑由上面两个文件负责。

---

## 7. 卡牌升级详情时间轴动效（CardUpgradedTimeline，2026-11-20）

对应需求：「增加升级详情界面的 UI 表现动画」，由 5 阶段串联成一条严格的时间轴：

1. **① 入场（Entrance）**：从上到下逐块从屏幕外滑到各自设计坐标，块间错峰间隔 `ENTRANCE_STAGGER = 0.1s`，单块时长 `0.55s`，滑移距离统一 `1500px`（五块分别为：Header / 立绘与影子 / 等级 / 属性 / 增益）。
2. **② 角色升级特效（Fx）**：**与刷光 / 角色本体叠色同一拍起播**（2026-11-25 用户口径「光效需要等待本体叠颜色同步播放」，原来挂在「立绘落位」那拍）。特效本身在 2026-11-25 从 15 帧序列帧（`007-2-run_loop_05..19`）换成了美术新交的 spine `ddz_cj_nextlevel`：资源在 `assets/resources/skel/ddz_cj_nextlevel/`，只有一条同名动画、时长 `1.0s`、`loop = false`（只播一次），`CardUpgradeFx.prefab` 是单节点 `sp.Skeleton`（scale 1.4 烘在预制里，落位见 `FX_DROP_PX`）。
3. **③ 等级数字跳动（Level Pop）**：特效起播 0.35s 后开始跳动，先放大至峰值切成新等级文字，再回弹复位。
4. **④ 进度条刷光 + 换档** 与 **⑤ 属性数值刷光**：
   - 🔴 **硬约束**：「所有的刷光动画同步」。
   - `CardUpgradedTimeline.ts` 中**只有一个 `shineProgressAt`**，进度条与属性区共用同一个 `0→1` 扫过进度，严禁各自分开计算。刷光结束后属性数值直接切换。
   - **换档三段（2026-11-24）**：满格 → 顿一拍 `PROGRESS_HOLD` → **清空归零** `PROGRESS_RESET` → **绿色从左往右涨** `PROGRESS_GROW` 到下一级比例。
     用户的说法是「升级进度满了切换新的进度条，新的进度条首先是空的，绿色部分再按箭头方向从左往右涨」——
     所以**不是**「从满格退回下一级」（那是绿条从右往左缩，读作被扣掉），而是「这一档吃干净、新的一档从零开始攒」。
     归零那一拍数量文字同步切成 `0/need`（`progressZeroTextOf`），涨格结束才换成真实值；
     条与文字的宽度锚点在 prefab 里是 `anchorX = 0`（`ProgressFill`），所以改 `width` 天然自左向右长。
     `to >= from`（满级 / 没有可消耗空间）时不演换档，避免读成「升级把进度条洗了一遍」。
   - 🔴 **属性框那条光带的中心只能取「入场前的 home 坐标」（2026-12-04 实证）**：`ensureShines` 由「刷光贴图到位」触发，`image/showReward/shine` 常被同图集其它页面先加载过 ⇒ `assets.load` 一两个帧就 resolve，此刻 `Stats/LeftFrame` 还在入场途中（第 0 帧整块在 `ENTRANCE_TRAVEL = 1500px` 外）。中心若按那一刻的 `node.position` 定死，整段就扫在框外，读起来是「属性框没有刷光」；进度条那条中心写死 `(0, 0)`，所以同一个 bug 在它身上不显形。取值走 `homePositionOf(node)`（= `collectEntranceBlocks` 在 `onInit` 抓的块坐标，与 `heroHome` 同一套口径）。

### 架构与生命周期约束

- **纯函数、零引擎依赖**：所有时序、缓动曲线与归一化进度在 `assets/script/app/card/CardUpgradedTimeline.ts` 中计算，可独立单测。
- **全程不建 tween**：`CardUpgradedPage` 节点进对象池复用，采用 `startedAt` + 逐帧调度采样。关闭或销毁时直接停止，杜绝 tween 回调访问已回收节点的风险。
- **关联资源**：预制体 `assets/bundles/main-pages/ui/card/CardUpgradeFx.prefab`。

### 验证

```powershell
npx tsx --test tests/card-upgraded-animation.test.ts tests/card-upgraded-layout.test.ts
```

## 8. 阵容页队力变化提示（CardLineupPowerFx，2026-12-04）

对应需求：「更换阵容（点击保存后）全队攻击力变化的提示没做 —— 当前攻击力 + 变化攻击力合并、数字跳动，展示加成后的攻击力，然后关闭提示」。

- **只有值真的变了才演**：`LineupPowerFeedback.sync()` 拿上次落定值比对；首帧 / 读表刷新 / 同值重刷一律直接落值（否则一进页就在跳）。`sync(undefined)` 写 `--` 并清基线，之后拿到真值算「首次落定」，同样不演。
- **数字跳动**：`lineupPowerTickFx`（`LINEUP_POWER_TICK_SECONDS = 0.55`）单峰弹跳 `1 + 0.15`，滚动走 `cubicOut` —— 数字先冲到新值、弹跳才落定；起止缩放恒 1，不需要额外归位帧。
- **变化量提示**：`PowerDeltaLabel` 挂在 `TopBar/Ribbon` 下（飘带上方，默认 `active = false`），`lineupPowerDeltaFx` 0.12s 淡入 → 保持到 66% → 淡出归 0，全程上浮 12px。涨绿（`126,226,90`）/ 跌珊瑚红（`255,106,90`），描边与队力数字同为深棕 3px。
- **「关闭提示」= 曲线自己收**：窗口结束那帧 `finishDelta()` 把节点 `active = false` 并把位置 / 颜色归位，复用时不带半透明残影。
- **不进每帧常驻**：`update` 第一行判 `powerFeedback.isPlaying`，没在播直接返回。

> ⚠️ 与资源栏（`MainResBarFeedback`）**同构但不共用常量**：那边是 20 号小字的资源格（0.46s / 弹跳 18%），这里是 24 号金色大字压在飘带上，弹跳再大就糊、时长要够看清四位数在滚。

### 验证

```powershell
npx tsx --require ./tmp/cc-shim.cjs --test tests/card-lineup-power-feedback.test.ts tests/card-lineup-ui-regression.test.ts tests/card-lineup-loading.test.ts
```

## 9. 卡库可升级箭头抖动（`CardLineupCard`，2026-12-07）

对应需求：「能升级的箭头做个上下位移的抖动动画提示玩家，位移距离大约 15px」。

- **时间轴不另写**：直接借 `framework/ui/IdleShake`（晃 0.3s ⇒ 停 3s ⇒ 再晃，无限循环），与领地体力气泡、主城宝箱入口同一份曲线。视图只决定写哪条通道 —— 这里是**节点 y**。
- **只往上抬**：`Math.abs(uiIdleShakeFactor(...)) * CARD_UPGRADE_ARROW_SHAKE_PX`。因子有正有负，直接乘 15 会往下抖：箭头在 y=−88、半高 16、卡框半高 115，往下 15 的底边 −119 **探出卡框**；取绝对值只走 0→15→0。
- **基准只抓一次**：`arrowHomeY` 在第一次显形时从 prefab 位置取，之后一直当基准。每拍重读 `upgradeArrow.position.y` 会把误差叠起来（抖的就是这个 y）。
- **静止段不写节点**：曲线在 3s 静止段恒 0，`update` 里再比一次「偏移没变就 return」；卡库是虚拟列表，可见槽位全在同时跑。
- **显隐翻面归零**：`applyUpgradeArrowShake(active)` 在 `false ↔ true` 时才重置相位并把节点放回原位；同一张卡的数据刷新（碎片数变、仍可升）**不重置**，否则列表一刷箭头就弹回原地重新抖一遍。

### 验证

```powershell
npx tsx --require ./tmp/cc-shim.cjs --test tests/card-lineup-loading.test.ts tests/card-lineup-ui-regression.test.ts
```

行为守卫在 `card-lineup-loading`（峰值接近 15、绝不为负、停表回原位、刷新不重置、复亮从 0 号相位起表），几何与源码守卫在 `card-lineup-ui-regression`（常量 15、只走 y、用共用曲线、抬起不越框）。
