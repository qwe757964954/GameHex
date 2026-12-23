import { GUIDE_STEP_END, type GuideStep, GuideTriggerType, isGuideEventStep } from './GuideStepConfig';

export interface GuideDialogProgress {
    readonly stepId: string;
    readonly index: number;
    readonly dialogClosed: boolean;
}

export interface GuideProgressData {
    readonly currentStepId: string;
    readonly completedSteps: readonly string[];
    readonly grantedSteps: readonly string[];
    readonly skipped: boolean;
    readonly playedEventSteps?: readonly string[];
    readonly dialogProgress?: readonly GuideDialogProgress[];
    readonly pendingEventStepId?: string;
}

const DIALOG_PROGRESS_LIMIT = 8;

export interface GuideCompletion {
    readonly step: GuideStep;
    readonly next: GuideStep | null;
}

export class GuideProgress {
    private readonly steps: readonly GuideStep[];
    private readonly mainSteps: readonly GuideStep[];
    private readonly byId: Map<string, GuideStep>;
    private readonly completed = new Set<string>();
    private readonly granted = new Set<string>();
    private readonly playedEvents = new Set<string>();
    private readonly dialogProgress = new Map<string, { index: number; dialogClosed: boolean }>();
    private cursor: string | null = null;
    private detached: string | null = null;
    private skippedFlag = false;

    constructor(steps: readonly GuideStep[], saved?: GuideProgressData) {
        if (steps.length === 0) throw new Error('guideStep 表为空，无法启动引导');

        this.steps = steps;
        this.mainSteps = steps.filter((step) => !isGuideEventStep(step));
        this.byId = new Map(steps.map((step) => [step.stepId, step]));
        this.assertChainCloses();

        if (saved) this.restore(saved);
        else this.cursor = this.firstIncompleteStepId();
    }

    get current(): GuideStep | null {
        const id = this.detached ?? this.cursor;
        return id ? this.byId.get(id) ?? null : null;
    }

    get mainCursor(): GuideStep | null {
        return this.cursor ? this.byId.get(this.cursor) ?? null : null;
    }

    get isFinished(): boolean {
        return this.cursor === null && this.detached === null;
    }

    get wasSkipped(): boolean {
        return this.skippedFlag;
    }

    get canSkip(): boolean {
        const step = this.current;
        return step !== null && step.skipAble && !this.skippedFlag;
    }

    get completedSteps(): readonly string[] {
        return Array.from(this.completed);
    }

    get grantedSteps(): readonly string[] {
        return Array.from(this.granted);
    }

    enterEvent(stepId: string): boolean {
        const step = this.byId.get(stepId);
        if (!step || !isGuideEventStep(step)) return false;
        if (this.playedEvents.has(stepId)) return false;
        this.detached = stepId;
        return true;
    }

    hasPlayedEvent(stepId: string): boolean {
        return this.playedEvents.has(stepId);
    }

    dialogProgressOf(stepId: string): { readonly index: number; readonly dialogClosed: boolean } | undefined {
        return this.dialogProgress.get(stepId);
    }

    noteDialogProgress(stepId: string, index: number, dialogClosed: boolean): boolean {
        const safeIndex = Number.isFinite(index) && index > 0 ? Math.floor(index) : 0;
        const old = this.dialogProgress.get(stepId);
        if (old && old.index === safeIndex && old.dialogClosed === dialogClosed) return false;
        this.dialogProgress.delete(stepId);
        this.dialogProgress.set(stepId, { index: safeIndex, dialogClosed });
        this.trimDialogProgress();
        return true;
    }

    private trimDialogProgress(): void {
        while (this.dialogProgress.size > DIALOG_PROGRESS_LIMIT) {
            const oldest = this.dialogProgress.keys().next().value;
            if (oldest === undefined) break;
            this.dialogProgress.delete(oldest);
        }
    }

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
        this.advanceOverCompleted();
        if (this.cursor === null && this.detached === null) this.dialogProgress.clear();
        return { step, next: this.mainCursor };
    }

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

    skip(force = false): void {
        if (!force && !this.canSkip) return;
        let cursor = this.cursor;
        while (cursor) {
            const step = this.byId.get(cursor);
            if (!step) break;
            if (!this.completed.has(cursor)) {
                this.completed.add(cursor);
            }
            cursor = step.nextStep === GUIDE_STEP_END ? null : step.nextStep;
        }

        this.cursor = null;
        this.detached = null;
        this.skippedFlag = true;
        this.dialogProgress.clear();
    }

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
