/**
 * 新手引导步骤表解析，对应 remoteRef/guideStep.json。
 * 与 zcds 的战斗内指南百科无关，只是名字相近。
 * 表是列存 {k,v,c}，这里只做单行转强类型；步骤链是否闭合由 GuideProgress 校验。
 * 保持输入顺序不排序：stepId 是字符串，字典序会把 10-2 排到 2-1 前面，本表执行序等于行序。
 */
import { toCount } from '../../../core/value/Coerce';
import { asRow } from '../../../core/table/RowParse';

/** nextStep 的结束哨兵，不要在代码里手打 'end'。 */
export const GUIDE_STEP_END = 'end';

/**
 * 1-1 战场教学的两步：`4-3` 双指缩放、`4-4` 抽卡与胜负规则。
 *
 * 这两步**没有焦点控件**（不指任何按钮，等的是玩家在世界里做手势 / 点屏），但它们在语义上
 * 属于「对局内」—— 所以对局侧要按它们冻结时钟与入场镜头，引导层也不能按「无战斗焦点」
 * 把整层收掉（`GuideComposition.renderState` 的 phase 校验）。
 * 判据放这里而不是各写一份：两边的口径一旦分叉，表现就是「对话条不出现、镜头也不停」。
 */
export const GUIDE_BATTLE_TUTORIAL_STEPS: readonly string[] = ['4-3', '4-4'];

/** 这一步是不是 1-1 的战场教学步。 */
export function isGuideBattleTutorialStep(stepId: string): boolean {
    return GUIDE_BATTLE_TUTORIAL_STEPS.indexOf(stepId) >= 0;
}

/**
 * 入场镜头要按在全景的步骤 = {@link GUIDE_BATTLE_TUTORIAL_STEPS} **加上 `4-2`**。
 *
 * 为什么多一步：`GuideController.start()` 先把「当前步」推一帧（进战斗那一刻是 `4-2` 进列表），
 * 紧接着才 `notify('battleEntered')` 切到 `4-3`。只认 4-3/4-4 的话，`4-2` 那一帧就会被当成
 * 「没有教学」而放行推镜，下一帧又要拉回全景 —— 玩家看到的就是「刚进来又退出去」。
 * 时钟仍只按 {@link isGuideBattleTutorialStep} 冻，`4-2` 那一步不冻（它本来就在战斗中）。
 */
export const GUIDE_BATTLE_CAMERA_HOLD_STEPS: readonly string[] = ['4-2', '4-3', '4-4'];

/** 这一步要不要把入场镜头按在全景（见 {@link GUIDE_BATTLE_CAMERA_HOLD_STEPS}）。 */
export function isGuideBattleCameraHoldStep(stepId: string): boolean {
    return GUIDE_BATTLE_CAMERA_HOLD_STEPS.indexOf(stepId) >= 0;
}

/**
 * 要「全盘空地一起亮白边」的步骤：只有 `4-4`（点地块抽卡 + 占领全部地块获胜）。
 *
 * 只在 4-4 亮，不跟到 `4-5`：4-5 的焦点已经换成抽到的那张卡（`Battle/DrawnCard`），
 * 两套高亮同时在场会把「该看哪」说糊。`4-3` 也不亮 —— 那一步的注意力在双指手势上。
 */
export const GUIDE_CLAIMABLE_HIGHLIGHT_STEPS: readonly string[] = ['4-4'];

/** 这一步要不要把全盘可占领地块点亮（见 {@link GUIDE_CLAIMABLE_HIGHLIGHT_STEPS}）。 */
export function isGuideClaimableHighlightStep(stepId: string): boolean {
    return GUIDE_CLAIMABLE_HIGHLIGHT_STEPS.indexOf(stepId) >= 0;
}

/**
 * 这一步是不是「只在局内成立」的步：焦点在对局 / 结算页上，或者本身就是战场教学
 * （当前 `4-3`~`4-6`：缩放教学、规则播报、看抽到的卡、结算点确定）。
 *
 * 用途：主界面启动引导时若还停在这些步，说明上次是**在对局里强退 / 结算页直接杀进程**，
 * `BattleComposition.onReturnToMain` 没机会把战斗步了结。这些步的 `completeCond`
 * （`battleZoomed` / `cardRevealFinished` / `backToMap` …）在主界面永远不会再上报，
 * 引导会永久卡死 —— 表现就是「打完 1-1 胜利、退出重登后接不到升级卡牌的引导」
 * （用户 2026-12-07）。判据按焦点前缀 + 教学步推出来，表里增删步骤不用改这里。
 */
export function isGuideBattleOnlyStep(step: GuideStep): boolean {
    return isGuideBattleTutorialStep(step.stepId)
        || step.focusNode.startsWith('Battle/')
        || step.focusNode.startsWith('BattleResult/');
}

/**
 * 步骤触发方式。
 *
 * · `firstLogin` —— 首登进入，整条链唯一的入口；
 * · `prevDone` —— 上一步完成即触发，主链的常规推进方式；
 * · `event` —— **旁支步**：不在 `nextStep` 链上，等业务侧点名播放（`requestGuideEventStep`）
 *   才成为当前步。用于「玩家点某个地块才发生」的一次性演出（如巡逻宝箱救援 `D19`）。
 *
 * 旁支步为什么要单列一类、而不是塞进主链：主链的游标是**线性前缀**（`remoteCursorToData`
 * 拿行下标前缀当已完成集推服务端），而旁支是条件触发、可能永远不触发、也可能在主链走到一半时
 * 被点开。塞进链里会让服务端游标语义崩掉，也会让玩家被「必须先看到宝箱救援」卡住。
 */
export enum GuideTriggerType {
    FirstLogin = 'firstLogin',
    PrevDone = 'prevDone',
    Event = 'event',
}

/** 这一步是不是旁支步（见 {@link GuideTriggerType.Event}）。 */
export function isGuideEventStep(step: { readonly triggerType: GuideTriggerType }): boolean {
    return step.triggerType === GuideTriggerType.Event;
}

/**
 * 遮罩形态：
 * · `full` 全屏半透明（点哪都算点对话条）；
 * · `hole` 挖空高亮焦点（孔内交给原控件）；
 * · `none` **无遮罩**（弱引导）：不压暗、不挡点击、不弹气泡文案，只留光圈与手指动画；
 * · `holeThrough` **挖孔穿透**（弱引导）：压暗 + 挖孔 + 光圈 + 手指**全部照旧**（视觉同 `hole`），
 *   只有孔外那层压暗不再吃点击 —— 玩家能直接点到底下的底栏 / 地块。
 *   用于 `8-1` 收尾：要让玩家**自己**去点任务入口，点错了也得让他切页，不能把整屏锁死。
 * · `holeLock` **挖孔锁屏**（强制引导）：压暗 + 挖孔 + 光圈 + 手指（视觉同 `hole`），孔外照挡，
 *   并且**对话条也不吃点击**（不推进、不收层、不 8s 自动收）—— 这一步只认孔里那个控件。
 *   用于 `5-2` / `5-3` 卡牌升级：那句台词本身就是「点它」的指令，点掉就没人告诉玩家该干什么了。
 */
export enum GuideMaskType {
    Full = 'full',
    Hole = 'hole',
    None = 'none',
    HoleThrough = 'holeThrough',
    HoleLock = 'holeLock',
}

/**
 * 要求的玩家操作；空串 = 该步不要求操作（纯展示）。
 *
 * `pinch`（4-3 战场缩放）只作**记载**：这一类的推进判据是 `completeCond = battleZoomed`
 * （对局侧真缩放过才上报），视图不据此画点击手指 —— 那一步要的是双指手势演示，
 * 不是「点高亮区域」。
 */
export enum GuideRequireAction {
    Click = 'click',
    Drag = 'drag',
    Pinch = 'pinch',
    None = '',
}

/** 一条引导奖励（与 `openGridReward.gridRewards` / `mL` 同一套 resId 口径）。 */
export interface GuideReward {
    readonly resId: number;
    /** 数量。 */
    readonly number: number;
    /** 权重，`10000` = 100%。保留下来是为了以后接随机奖励，当前全是必得。 */
    readonly pro: number;
}

/** 一个引导步骤（`guideStep.json` 一行）。 */
export interface GuideStep {
    /** 步骤号，形如 `'1-1'`；全表唯一，是存档与埋点的稳定键。 */
    readonly stepId: string;
    /** 引导组 id；当前只有一个组（`1`），留着做多段引导扩展。 */
    readonly guideId: number;
    /** 流程名（`苏醒` / `翻第1块地`…），仅用于日志与调试。 */
    readonly flowName: string;
    readonly triggerType: GuideTriggerType;
    readonly maskType: GuideMaskType;
    /**
     * 焦点控件标识，空串表示该步没有焦点控件。
     * 不要当节点路径直接 cc.find，宿主页层级一动就断；业务侧注册锚点名到 Node，引导按名取。
     */
    readonly focusNode: string;
    readonly requireAction: GuideRequireAction;
    /** 台词组 id（`D01`~`D20`，编号留洞），指向多语言表 key；空串 = 该步无台词。 */
    readonly dialogId: string;
    /** 完成事件名；带参用 `name:arg`（如 `cardLevelUp:68001`）。 */
    readonly completeCond: string;
    /** 该步是否允许跳过（当前只有收尾步为真）。 */
    readonly skipAble: boolean;
    /** 该步完成时发放的奖励；空数组 = 不发奖。 */
    readonly rewards: readonly GuideReward[];
    /** 下一步 `stepId`，或 {@link GUIDE_STEP_END}。 */
    readonly nextStep: string;
}

/**
 * 把行对象数组解析成步骤表。缺 stepId 的行静默丢弃，其余字段按类型兜底，
 * 避免策划写错一个字段就让整条引导挂掉。
 */
export function parseGuideSteps(rows: readonly unknown[]): GuideStep[] {
    const out: GuideStep[] = [];
    for (const row of rows) {
        const step = parseStep(row);
        if (step) out.push(step);
    }
    return out;
}

function parseStep(value: unknown): GuideStep | null {
    if (!value || typeof value !== 'object') return null;
    const raw = value as Record<string, unknown>;
    if (typeof raw.stepId !== 'string' || !raw.stepId) return null;
    return {
        stepId: raw.stepId,
        guideId: toCount(raw.guideId, 1),
        flowName: typeof raw.flowName === 'string' ? raw.flowName : '',
        triggerType: toTriggerType(raw.triggerType),
        maskType: toMaskType(raw.maskType),
        focusNode: typeof raw.focusNode === 'string' ? raw.focusNode : '',
        requireAction: toAction(raw.requireAction),
        dialogId: typeof raw.dialogId === 'string' ? raw.dialogId : '',
        completeCond: typeof raw.completeCond === 'string' ? raw.completeCond : '',
        skipAble: toCount(raw.skipAble, 0) === 1,
        // 表里列名叫 `rewardJson`（文档「导表建议」页的列头），代码里收窄成 `rewards`：
        // 它是数组不是字符串，叫 Json 会误导后来的人去做 `JSON.parse`。
        rewards: parseRewards(raw.rewardJson),
        nextStep: typeof raw.nextStep === 'string' && raw.nextStep ? raw.nextStep : GUIDE_STEP_END,
    };
}

/**
 * 触发方式解析。写错 / 写了旧包不认识的值一律退回 `prevDone`（续上一步），
 * **不能**默认成 `event` —— 那样一旦表里写错，这一步就再也不会被链推进、永久卡住。
 */
function toTriggerType(value: unknown): GuideTriggerType {
    if (value === GuideTriggerType.FirstLogin) return GuideTriggerType.FirstLogin;
    if (value === GuideTriggerType.Event) return GuideTriggerType.Event;
    return GuideTriggerType.PrevDone;
}

/**
 * 遮罩形态解析：表里写错 / 写了新值旧包不认识时一律退回 `full`，
 * 宁可多压一层也**不能**静默变成「不挡点击」（那会让强制引导被玩家点穿）。
 */
function toMaskType(value: unknown): GuideMaskType {
    if (value === GuideMaskType.None) return GuideMaskType.None;
    if (value === GuideMaskType.Hole) return GuideMaskType.Hole;
    if (value === GuideMaskType.HoleThrough) return GuideMaskType.HoleThrough;
    if (value === GuideMaskType.HoleLock) return GuideMaskType.HoleLock;
    return GuideMaskType.Full;
}

function toAction(value: unknown): GuideRequireAction {
    if (value === GuideRequireAction.Click) return GuideRequireAction.Click;
    if (value === GuideRequireAction.Drag) return GuideRequireAction.Drag;
    if (value === GuideRequireAction.Pinch) return GuideRequireAction.Pinch;
    return GuideRequireAction.None;
}

function parseRewards(value: unknown): GuideReward[] {
    if (!Array.isArray(value)) return [];
    const out: GuideReward[] = [];
    for (const item of value) {
        const raw = asRow(item);
        if (!raw) continue;
        const resId = toCount(raw.resId);
        const count = toCount(raw.number);
        if (resId <= 0 || count <= 0) continue;
        out.push({
            resId,
            number: count,
            pro: Number.isFinite(Number(raw.pro)) ? Number(raw.pro) : 10000,
        });
    }
    return out;
}
