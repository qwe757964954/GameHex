import { toCount } from '../../../core/value/Coerce';
import { asRow } from '../../../core/table/RowParse';

export const GUIDE_STEP_END = 'end';

const GUIDE_BATTLE_TUTORIAL_STEPS: readonly string[] = Object.freeze(['4-3', '4-4']);

export function isGuideBattleTutorialStep(stepId: string): boolean {
    return GUIDE_BATTLE_TUTORIAL_STEPS.indexOf(stepId) >= 0;
}

const GUIDE_BATTLE_CAMERA_HOLD_STEPS: readonly string[] = Object.freeze(['4-2', '4-3', '4-4']);

export function isGuideBattleCameraHoldStep(stepId: string): boolean {
    return GUIDE_BATTLE_CAMERA_HOLD_STEPS.indexOf(stepId) >= 0;
}

export const GUIDE_CLAIMABLE_HIGHLIGHT_STEPS: readonly string[] = Object.freeze(['4-4']);

export function isGuideClaimableHighlightStep(stepId: string): boolean {
    return GUIDE_CLAIMABLE_HIGHLIGHT_STEPS.indexOf(stepId) >= 0;
}

export function isGuideBattleOnlyStep(step: GuideStep): boolean {
    return isGuideBattleTutorialStep(step.stepId)
        || step.focusNode.startsWith('Battle/')
        || step.focusNode.startsWith('BattleResult/');
}

export enum GuideTriggerType {
    FirstLogin = 'firstLogin',
    PrevDone = 'prevDone',
    Event = 'event',
}

export function isGuideEventStep(step: { readonly triggerType: GuideTriggerType }): boolean {
    return step.triggerType === GuideTriggerType.Event;
}

export enum GuideMaskType {
    Full = 'full',
    Hole = 'hole',
    None = 'none',
    HoleThrough = 'holeThrough',
    HoleLock = 'holeLock',
}

export enum GuideRequireAction {
    Click = 'click',
    Drag = 'drag',
    Pinch = 'pinch',
    None = '',
}

export interface GuideReward {
    readonly resId: number;
    readonly number: number;
    readonly pro: number;
}

export interface GuideStep {
    readonly stepId: string;
    readonly guideId: number;
    readonly flowName: string;
    readonly triggerType: GuideTriggerType;
    readonly maskType: GuideMaskType;
    readonly focusNode: string;
    readonly requireAction: GuideRequireAction;
    readonly dialogId: string;
    readonly completeCond: string;
    readonly skipAble: boolean;
    readonly rewards: readonly GuideReward[];
    readonly nextStep: string;
}

export function parseGuideSteps(rows: readonly unknown[]): GuideStep[] {
    const out: GuideStep[] = [];
    for (const row of rows) {
        const step = parseStep(row);
        if (step) out.push(step);
    }
    return out;
}

/**
 * 按 `firstLogin → nextStep → end` 拓扑解析主链并校验步骤表完整性。
 * 主链顺序以 `nextStep` 链表为唯一真源，不依赖表格的物理行序（旁支步可与主链交错排布）。
 */
export function resolveGuideMainChain(steps: readonly GuideStep[]): GuideStep[] {
    if (steps.length === 0) throw new Error('guideStep 表为空，无法启动引导');

    const byId = new Map<string, GuideStep>();
    const main: GuideStep[] = [];
    for (const step of steps) {
        if (byId.has(step.stepId)) {
            throw new Error(`guideStep 存在重复步骤号：${step.stepId}`);
        }
        byId.set(step.stepId, step);
        if (isGuideEventStep(step)) {
            if (step.nextStep !== GUIDE_STEP_END) {
                throw new Error(`guideStep 旁支步 ${step.stepId} 的 nextStep 必须是 end`);
            }
            continue;
        }
        main.push(step);
    }

    const entries = main.filter((step) => step.triggerType === GuideTriggerType.FirstLogin);
    if (entries.length !== 1) {
        throw new Error(`guideStep 表需要且只能有 1 个 firstLogin 入口，实际 ${entries.length} 个`);
    }

    const visited = new Set<string>();
    const chain: GuideStep[] = [];
    let cursor: string | null = entries[0].stepId;
    while (cursor && cursor !== GUIDE_STEP_END) {
        const step = byId.get(cursor);
        if (!step) throw new Error(`guideStep.nextStep 指向不存在的步骤：${cursor}`);
        if (isGuideEventStep(step)) throw new Error(`guideStep 主链不能指向旁支步（event）：${cursor}`);
        if (visited.has(cursor)) throw new Error(`guideStep 链上有环：${cursor}`);
        visited.add(cursor);
        chain.push(step);
        cursor = step.nextStep;
    }

    if (visited.size !== main.length) {
        const unreachable = main
            .filter((step) => !visited.has(step.stepId))
            .map((step) => step.stepId);
        throw new Error(`guideStep 有主链步骤不在链上（永远走不到）：${unreachable.join(' / ')}`);
    }

    return chain;
}

/**
 * 解析主链步骤顺序供视图门控计算进度距离；
 * 仅在表元数据缺失或异常时回退为非旁支行序，正式合法性由 `GuideProgress` 构造期把关。
 */
export function resolveGuideMainStepIds(steps: readonly GuideStep[]): string[] {
    try {
        return resolveGuideMainChain(steps).map((step) => step.stepId);
    } catch {
        return steps.filter((step) => !isGuideEventStep(step)).map((step) => step.stepId);
    }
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
        rewards: parseRewards(raw.rewardJson),
        nextStep: typeof raw.nextStep === 'string' && raw.nextStep ? raw.nextStep : GUIDE_STEP_END,
    };
}

function toTriggerType(value: unknown): GuideTriggerType {
    if (value === GuideTriggerType.FirstLogin) return GuideTriggerType.FirstLogin;
    if (value === GuideTriggerType.Event) return GuideTriggerType.Event;
    return GuideTriggerType.PrevDone;
}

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
