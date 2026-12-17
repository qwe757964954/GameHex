/**
 * 新手引导步骤机，纯 TS，不 import cc。
 * 负责定位当前步、推进和跳过；奖励发放、幂等与到账由服务端处理。
 * 本类不读表、不加载资源、不派发事件。
 */

import { GUIDE_STEP_END, type GuideStep, GuideTriggerType, isGuideEventStep } from './GuideStepConfig';

/** 某一步的台词断点：播到第几句、对话条是否已收起。 */
export interface GuideDialogProgress {
    readonly stepId: string;
    readonly index: number;
    readonly dialogClosed: boolean;
}

/** 可持久化的引导进度快照。存 `stepId` 字符串而不是下标 —— 表插行/删行不会让存档错位。 */
export interface GuideProgressData {
    /** 当前未完成的步；空串 = 引导已结束。 */
    readonly currentStepId: string;
    readonly completedSteps: readonly string[];
    /** 仅兼容旧存档，不再新增，不代表服务端已发奖。 */
    readonly grantedSteps: readonly string[];
    /** 是否由「跳过」结束。 */
    readonly skipped: boolean;
    /**
     * 已经播过的**旁支步**（`triggerType=event`）。
     *
     * 与 `completedSteps` 分开存的原因：旁支不参与主链推进，也不该进服务端游标前缀
     * （`remoteCursorToData` 把「行前缀」当「已完成前缀」）。这里只为「只播一次」服务。
     */
    readonly playedEventSteps?: readonly string[];
    /**
     * 每一步的台词断点（`GuideDialogProgress`）。切 Tab 会销毁页面、重建组合层与
     * `GuideDialogView`，视图实例内的记录会跟着丢；不存进这里，回到同一步就会从第一句重念
     * （用户 2026-12-15：`6-1` 的 `D12` 在卡牌页播一次，回领地页又播一次）。
     */
    readonly dialogProgress?: readonly GuideDialogProgress[];
    /**
     * 正在播但还没播完的旁支步（`detached`）。
     *
     * 旁支跨页会重建步骤机（例：激活领地格 332 后切到英雄页点「队伍编辑」）：
     * 不落盘的话新页面只恢复主链游标，旁支的光圈 / 手指再也回不来。
     * 播完（或主链结束 / 跳过）时写空串清掉。
     */
    readonly pendingEventStepId?: string;
}

/** `complete()` 的结果：完成了哪一步、下一个未完成步是谁。 */
export interface GuideCompletion {
    readonly step: GuideStep;
    /** 下一个未完成步；`null` = 整条引导完成。 */
    readonly next: GuideStep | null;
}

export class GuideProgress {
    private readonly steps: readonly GuideStep[];
    /** 主链步（不含 `event` 旁支），表序；游标前缀与链校验都只认这一串。 */
    private readonly mainSteps: readonly GuideStep[];
    private readonly byId: Map<string, GuideStep>;
    private readonly completed = new Set<string>();
    private readonly granted = new Set<string>();
    /** 已播过的旁支步，见 {@link GuideProgressData.playedEventSteps}。 */
    private readonly playedEvents = new Set<string>();
    /** 各步台词断点（stepId → index / dialogClosed），见 {@link GuideProgressData.dialogProgress}。 */
    private readonly dialogProgress = new Map<string, { index: number; dialogClosed: boolean }>();
    /** 当前步；`null` = 已结束（正常完成或跳过）。 */
    private cursor: string | null = null;
    /** 正在播的旁支步；非空时压过 {@link cursor} 成为 {@link current}。 */
    private detached: string | null = null;
    private skippedFlag = false;

    /**
     * @param steps 已解析且按行序排好的步骤表，不要在这里再排序。
     * @param saved 上次存档，传入即恢复进度。
     * @throws 表为空、缺 firstLogin 入口、nextStep 指向不存在的步、链上有环、旁支步排在主链之前。
     *   调用方必须 try/catch 并降级成本次不引导。
     */
    constructor(steps: readonly GuideStep[], saved?: GuideProgressData) {
        if (steps.length === 0) throw new Error('guideStep 表为空，无法启动引导');

        this.steps = steps;
        this.mainSteps = steps.filter((step) => !isGuideEventStep(step));
        this.byId = new Map(steps.map((step) => [step.stepId, step]));
        this.assertChainCloses();

        if (saved) this.restore(saved);
        else this.cursor = this.firstIncompleteStepId();
    }

    /** 当前步；旁支播放期间返回旁支步，`null` = 已结束（完成或跳过）。 */
    get current(): GuideStep | null {
        const id = this.detached ?? this.cursor;
        return id ? this.byId.get(id) ?? null : null;
    }

    /** 主链游标（不受旁支影响）；`null` = 主链已走完。 */
    get mainCursor(): GuideStep | null {
        return this.cursor ? this.byId.get(this.cursor) ?? null : null;
    }

    /** 是否已经结束（主链走到 `end` 或跳过了，且当前没有旁支在播）。 */
    get isFinished(): boolean {
        return this.cursor === null && this.detached === null;
    }

    /** 是否由跳过结束（表现层据此决定要不要给「跳过后续奖励」的提示）。 */
    get wasSkipped(): boolean {
        return this.skippedFlag;
    }

    /** 当前步是否允许跳过 —— 读表里的 `skipAble`，当前只有收尾步为真。 */
    get canSkip(): boolean {
        const step = this.current;
        return step !== null && step.skipAble && !this.skippedFlag;
    }

    /** 已完成的步（含跳过时一次性标记的）。 */
    get completedSteps(): readonly string[] {
        return Array.from(this.completed);
    }

    /** 旧版奖励标记，只用于存档兼容，不作为到账或补发依据。 */
    get grantedSteps(): readonly string[] {
        return Array.from(this.granted);
    }

    /**
     * 进入一个旁支步（`triggerType=event`）。
     *
     * @returns `true` = 已成为当前步（或本来就在播这一步）；`false` = 不是旁支步 / 已经播过。
     *   播过一次就不再播，「只播第一次」的口径由这里守（用户 12-07 拍板）。
     */
    enterEvent(stepId: string): boolean {
        const step = this.byId.get(stepId);
        if (!step || !isGuideEventStep(step)) return false;
        if (this.playedEvents.has(stepId)) return false;
        this.detached = stepId;
        return true;
    }

    /**
     * 这一条旁支步是否已经播过。
     *
     * 供业务侧在**动手之前**问一句：已经播过就别推镜头 / 别做前置演出，
     * 否则只能等 {@link enterEvent} 挡回来再补救，玩家会看到无意义的镜头晃动。
     */
    hasPlayedEvent(stepId: string): boolean {
        return this.playedEvents.has(stepId);
    }

    /** 某一步的台词断点；没有记录返回 `undefined`（＝从第一句开始）。 */
    dialogProgressOf(stepId: string): { readonly index: number; readonly dialogClosed: boolean } | undefined {
        return this.dialogProgress.get(stepId);
    }

    /**
     * 记下某一步台词播到哪儿（翻到下一句 / 收起对话条 / 收层）。
     *
     * @returns 是否真的变了 —— 调用方据此决定要不要落盘，重画或重复上报不写盘。
     */
    noteDialogProgress(stepId: string, index: number, dialogClosed: boolean): boolean {
        const safeIndex = Number.isFinite(index) && index > 0 ? Math.floor(index) : 0;
        const old = this.dialogProgress.get(stepId);
        if (old && old.index === safeIndex && old.dialogClosed === dialogClosed) return false;
        // 重新插入到末尾：Map 的插入序就是「最近活跃」序，超 8 条时从最前面丢。
        this.dialogProgress.delete(stepId);
        this.dialogProgress.set(stepId, { index: safeIndex, dialogClosed });
        this.trimDialogProgress();
        return true;
    }

    private trimDialogProgress(): void {
        // 只留最近 8 步：旁支链最多两层，更早的步不会再回来。
        while (this.dialogProgress.size > 8) {
            const oldest = this.dialogProgress.keys().next().value;
            if (oldest === undefined) break;
            this.dialogProgress.delete(oldest);
        }
    }

    /**
     * 完成当前步并推进。重复或非当前步返回 null。
     *
     * 旁支步走另一条路：只记进 `playedEvents`，**不**推进主链、**不**进 `completed`
     * （`completed` 是服务端游标前缀的来源，掺进旁支会让游标语义崩）。
     * 返回的 `next` 是收尾后的主链当前步，可能为 `null`（主链早已走完）。
     */
    complete(stepId: string): GuideCompletion | null {
        const step = this.byId.get(stepId);
        if (!step) return null;
        if (this.detached === stepId) {
            this.playedEvents.add(stepId);
            this.detached = null;
            this.dialogProgress.delete(stepId);
            return { step, next: this.mainCursor };
        }
        if (this.cursor !== stepId) return null;
        if (this.completed.has(stepId)) return null;

        this.completed.add(stepId);
        this.dialogProgress.delete(stepId);

        const next = step.nextStep === GUIDE_STEP_END ? null : this.byId.get(step.nextStep) ?? null;
        this.cursor = next ? next.stepId : null;
        // 配置热更可能在链中插入新步，旧档却已完成了它后面的步；
        // 完成插入步后必须越过这些已完成后继，否则会停在已完成步上再也推不动。
        this.advanceOverCompleted();
        // 整段引导走完 ⇒ 台词断点一起作废：重来一遍要从第一句念起。
        if (this.cursor === null && this.detached === null) this.dialogProgress.clear();
        // 用主链游标而不是 `this.current`：旁支若正在播（玩家点了别的地块），
        // `current` 会返回旁支步，这里要的是主链推进结果。
        return { step, next: this.mainCursor };
    }

    /** 跳过当前游标后连续已完成的步，只停在第一个未完成步或结束。 */
    private advanceOverCompleted(): void {
        while (this.cursor) {
            const step = this.byId.get(this.cursor);
            if (!step) {
                this.cursor = null;
                return;
            }
            if (!this.completed.has(this.cursor)) return;
            this.cursor = step.nextStep === GUIDE_STEP_END ? null : step.nextStep;
        }
    }

    /**
     * 从当前步起跳过整条引导，剩余步骤全部标记完成。
     * force 为 true 时忽略当前步 skipAble，仅用于调试或运营强推。
     */
    skip(force = false): void {
        if (!force && !this.canSkip) return;
        let cursor = this.cursor;
        // 构造期已校验链表无环，这里按链走即可。
        while (cursor) {
            const step = this.byId.get(cursor);
            if (!step) break;
            if (!this.completed.has(cursor)) {
                this.completed.add(cursor);
            }
            cursor = step.nextStep === GUIDE_STEP_END ? null : step.nextStep;
        }

        this.cursor = null;
        // 跳过整条引导时旁支一起收掉：主链都作废了，再播救援对话没有意义。
        this.detached = null;
        this.skippedFlag = true;
        this.dialogProgress.clear();
    }

    /** 导出存档。`currentStepId` 用空串表示已结束（JSON 友好，不用 `null`）。 */
    toSave(): GuideProgressData {
        return {
            currentStepId: this.cursor ?? '',
            completedSteps: Array.from(this.completed),
            grantedSteps: Array.from(this.granted),
            skipped: this.skippedFlag,
            playedEventSteps: Array.from(this.playedEvents),
            pendingEventStepId: this.detached ?? '',
            dialogProgress: Array.from(this.dialogProgress, ([stepId, record]) => ({
                stepId, index: record.index, dialogClosed: record.dialogClosed,
            })),
        };
    }

    private restore(saved: GuideProgressData): void {
        for (const id of saved.completedSteps ?? []) {
            // 旁支步不进 `completed`（老档 / 手改档可能带进来），否则会被当成主链进度。
            const step = this.byId.get(id);
            if (step && !isGuideEventStep(step)) this.completed.add(id);
        }
        for (const id of saved.grantedSteps ?? []) {
            if (this.byId.has(id)) this.granted.add(id);
        }
        for (const id of saved.playedEventSteps ?? []) {
            const step = this.byId.get(id);
            if (step && isGuideEventStep(step)) this.playedEvents.add(id);
        }
        // 旁支在播标记：切页 / 重登后接着播同一步（上一次已播过的不再恢复）。
        const pendingEvent = saved.pendingEventStepId;
        if (pendingEvent && this.byId.has(pendingEvent) && this.isEventId(pendingEvent)
            && !this.playedEvents.has(pendingEvent)) {
            this.detached = pendingEvent;
        }
        for (const item of saved.dialogProgress ?? []) {
            if (!item || !this.byId.has(item.stepId)) continue;
            const index = Number.isFinite(item.index) && item.index > 0 ? Math.floor(item.index) : 0;
            this.dialogProgress.set(item.stepId, { index, dialogClosed: item.dialogClosed === true });
        }
        this.trimDialogProgress();
        this.skippedFlag = saved.skipped === true;

        const savedId = saved.currentStepId;
        // 存档里的步可能已被删表（策划改结构）⇒ 不卡死，从下一个未完成的步继续。
        this.cursor = savedId && this.byId.has(savedId) && !this.completed.has(savedId) && !this.isEventId(savedId)
            ? savedId
            : this.firstIncompleteStepId();
        if (this.cursor === null && this.detached === null) this.dialogProgress.clear();
    }

    private isEventId(stepId: string): boolean {
        const step = this.byId.get(stepId);
        return !!step && isGuideEventStep(step);
    }

    private firstIncompleteStepId(): string | null {
        for (const step of this.mainSteps) {
            if (!this.completed.has(step.stepId)) return step.stepId;
        }
        return null;
    }

    /**
     * 链校验：从唯一 firstLogin 入口顺 nextStep 走到底，必须覆盖**主链**全部步且无环。
     *
     * 旁支步（`event`）不参与这条链，但有两个额外约束：
     * · `nextStep` 必须是 `end` —— 旁支不接主链，写了别的值说明配置意图矛盾；
     * · 必须排在主链最后一步**之后** —— `remoteCursorToData` 拿「行前缀」当「已完成前缀」，
     *   旁支插在中间会被算成已完成，服务端游标就此错位。
     *
     * 行序还必须与链序一致：`firstIncompleteStepId` 与 `remoteCursorToData`
     * 都把「主链行前缀」当成「已完成前缀」，两者错位会跳过中间步或把未完成步当成已完成。
     */
    private assertChainCloses(): void {
        const main = this.mainSteps;
        const entries = main.filter((step) => step.triggerType === GuideTriggerType.FirstLogin);
        if (entries.length !== 1) {
            throw new Error(`guideStep 表需要且只能有 1 个 firstLogin 入口，实际 ${entries.length} 个`);
        }

        const visited = new Set<string>();
        const chain: string[] = [];
        let cursor: string | null = entries[0].stepId;
        while (cursor && cursor !== GUIDE_STEP_END) {
            const step: GuideStep | undefined = this.byId.get(cursor);
            if (!step) throw new Error(`guideStep.nextStep 指向不存在的步骤：${cursor}`);
            if (isGuideEventStep(step)) throw new Error(`guideStep 主链不能指向旁支步（event）：${cursor}`);
            if (visited.has(cursor)) throw new Error(`guideStep 链上有环：${cursor}`);
            visited.add(cursor);
            chain.push(cursor);
            cursor = step.nextStep;
        }

        if (visited.size !== main.length) {
            const unreachable = main
                .filter((step) => !visited.has(step.stepId))
                .map((step) => step.stepId);
            throw new Error(`guideStep 有主链步骤不在链上（永远走不到）：${unreachable.join(' / ')}`);
        }

        for (let i = 0; i < main.length; i += 1) {
            if (main[i].stepId !== chain[i]) {
                throw new Error(
                    `guideStep 行序与 nextStep 链不一致：第 ${i + 1} 行是 ${main[i].stepId}，链上应为 ${chain[i] ?? '(无)'}`,
                );
            }
        }

        // 旁支步位置与收尾校验（见方法注释）。
        const lastMainIndex = this.steps.findIndex((step) => step.stepId === chain[chain.length - 1]);
        for (let i = 0; i < this.steps.length; i += 1) {
            const step = this.steps[i];
            if (!isGuideEventStep(step)) continue;
            if (step.nextStep !== GUIDE_STEP_END) {
                throw new Error(`guideStep 旁支步 ${step.stepId} 的 nextStep 必须是 end`);
            }
            if (i < lastMainIndex) {
                throw new Error(`guideStep 旁支步 ${step.stepId} 必须排在主链最后一步（${chain[chain.length - 1]}）之后`);
            }
        }
    }
}
