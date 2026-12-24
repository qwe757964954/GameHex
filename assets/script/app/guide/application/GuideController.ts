import { ControllerBase, type IControllerContext } from '../../../framework/controller/ControllerBase';
import { EventMgr } from '../../../framework/event/EventMgr';
import { devLog } from '../../../framework/log/DevLog';
import { CardLineupEvent } from '../../card/CardLineupEvents';
import { GuideDebugEvent, GuideEvent, GuideUpdateResult, type GuideOutputEvent, type IGuideAdvancePayload, type IGuideCompletePayload, type IGuideDialogProgressPayload, type IGuideViewState, GuideOutput } from './GuideEvents';
import { guideClickTraceOnce } from './GuideClickProbe';
import type { IGuideGateway } from './GuideGateway';
import type { GuideProgress } from '../model/GuideProgress';
import { type GuideSaveStore, restoreGuideProgress, remoteCursorToData } from '../model/GuideSaveStore';
import type { GuideSyncOutbox } from '../model/GuideSyncOutbox';
import type { GuideStep } from '../model/GuideStepConfig';
import { GuideMaskType, GuideRequireAction, isGuideEventStep } from '../model/GuideStepConfig';

export type { IGuideViewState };

export interface IGuideControllerOptions {
    readonly store: GuideSaveStore;
    readonly outbox?: GuideSyncOutbox;
    readonly steps: readonly GuideStep[];
    readonly gateway?: IGuideGateway;
    readonly clock?: {
        readonly now?: () => number;
    };
}

export class GuideController extends ControllerBase {
    private progress: GuideProgress | null = null;
    private firstRun = false;
    private flushing = false;
    private flushQueued = false;
    private remoteSettled = false;
    private settleRemote: (() => void) | null = null;
    private readonly remoteReady = new Promise<void>(resolve => {
        this.settleRemote = resolve;
    });

    constructor(context: IControllerContext, private readonly options: IGuideControllerOptions) {
        super(context, 'guide');
        if (options.gateway) this.own(() => options.gateway.dispose());
    }

    get currentStepId(): string {
        return this.progress?.current?.stepId ?? '';
    }

    get mainStepId(): string {
        return this.progress?.mainCursor?.stepId ?? '';
    }

    get isFinished(): boolean {
        return this.progress === null || this.progress.isFinished;
    }

    whenRemoteSettled(): Promise<void> {
        return this.remoteReady;
    }

    private markRemoteSettled(): void {
        if (this.remoteSettled) return;
        this.remoteSettled = true;
        const settle = this.settleRemote;
        this.settleRemote = null;
        settle?.();
    }

    start(): boolean {
        if (this.progress) return true;
        try {
            const saved = this.options.store.load();
            const progress = restoreGuideProgress(this.options.store, this.options.steps, saved);
            if (!progress) {
                this.markRemoteSettled();
                return false;
            }
            this.progress = progress;
            this.firstRun = saved === null;
            this.own(() => this.markRemoteSettled());

            this.listen(GuideDebugEvent.ForceSkip, this.onForceSkip);
            this.listen(GuideEvent.Complete, this.onCompleteReported);
            this.listen(GuideEvent.Advance, this.onAdvance);
            this.listen(GuideEvent.DialogProgress, this.onDialogProgress);
            this.listen(CardLineupEvent.HeroUpgraded, this.onHeroUpgraded);
            if (this.options.gateway) {
                void this.options.gateway.load()
                    .then(cursor => this.adoptRemoteCursor(cursor))
                    .catch(error => this.report(error))
                    .then(() => this.flushOutbox())
                    .finally(() => this.markRemoteSettled());
            } else {
                this.markRemoteSettled();
            }
            devLog(`[Guide] 启动 · step=${progress.current?.stepId ?? '(结束)'} · firstRun=${this.firstRun} · completed=${progress.completedSteps.length}`);
            this.publish();
            return true;
        } catch (error) {
            this.report(error);
            return false;
        }
    }

    notify(cond: string, arg?: string | number): boolean {
        const progress = this.progress;
        if (!progress) return false;
        const step = progress.current;
        const key = arg === undefined ? cond : `${cond}:${arg}`;
        if (!step) {
            guideClickTraceOnce('complete:no-step', 'complete 落空', { got: key, why: '引导未启动或已结束' });
            return false;
        }

        if (step.completeCond !== key) {
            guideClickTraceOnce(`complete:${step.stepId}:${key}`, 'complete 落空', {
                got: key, step: step.stepId, expect: step.completeCond, focus: step.focusNode || '-',
            });
            return false;
        }

        return this.completeStep(step);
    }

    private completeStep(step: GuideStep): boolean {
        const progress = this.progress;
        if (!progress) return false;
        const result = progress.complete(step.stepId);
        if (!result) return false;

        const eventStep = isGuideEventStep(step);
        devLog(`[Guide] 完成 ${step.stepId}(${step.flowName}) → ${result.next?.stepId ?? '(结束)'}`);
        this.persist();
        if (!eventStep) this.syncProgress(step.stepId);
        this.publish(step.stepId, eventStep);
        return true;
    }

    enterEvent(stepId: string): boolean {
        const progress = this.progress;
        if (!progress) return false;
        if (!progress.enterEvent(stepId)) return false;
        this.persist();
        devLog(`[Guide] 旁支进入 · step=${stepId} · 主链=${this.mainStepId || '(已结束)'}`);
        this.publish();
        return true;
    }

    hasPlayedEvent(stepId: string): boolean {
        return this.progress?.hasPlayedEvent(stepId) ?? false;
    }

    skipAll(): boolean {
        const progress = this.progress;
        if (!progress || progress.isFinished) return false;
        try {
            progress.skip(true);
            devLog('[Guide] 强制跳过整条引导');
            this.persist();
            this.syncProgress(this.options.steps[this.options.steps.length - 1].stepId);
            this.publish();
            return true;
        } catch (error) {
            this.report(error);
            return false;
        }
    }

    skip(): boolean {
        const progress = this.progress;
        if (!progress || !progress.canSkip) return false;
        try {
            progress.skip();
            devLog('[Guide] 跳过剩余步骤');
            this.persist();
            this.syncProgress(this.options.steps[this.options.steps.length - 1].stepId);
            this.publish();
            return true;
        } catch (error) {
            this.report(error);
            return false;
        }
    }

    persist(): void {
        if (!this.progress) return;
        try {
            this.options.store.save(this.progress.toSave(), this.now());
        } catch (error) {
            console.error(`[Guide] 存档写入失败 · step=${this.progress.current?.stepId ?? '(结束)'}`, error);
            this.report(error);
        }
    }

    private publish(completedStepId?: string, detachedEnded?: boolean): void {
        if (this.isDisposed) return;
        const progress = this.progress;
        const step = progress?.current ?? null;
        const dialogProgress = step ? progress.dialogProgressOf(step.stepId) : undefined;
        const state: IGuideViewState = step
            ? {
                stepId: step.stepId,
                flowName: step.flowName,
                maskType: step.maskType,
                focusNode: step.focusNode,
                dialogId: step.dialogId,
                requireAction: step.requireAction,
                completeCond: step.completeCond,
                ...(dialogProgress ? { dialogProgress } : {}),
                isFirstRun: this.firstRun,
                finished: false,
                skipped: false,
            }
            : {
                stepId: '',
                flowName: '',
                maskType: GuideMaskType.Full,
                focusNode: '',
                dialogId: '',
                requireAction: GuideRequireAction.None,
                completeCond: '',
                isFirstRun: this.firstRun,
                finished: true,
                skipped: progress?.wasSkipped ?? false,
            };

        EventMgr.instance.emit(GuideEvent.Output, {
            kind: GuideOutput.Render,
            state,
            completedStepId,
            detachedEnded,
        } satisfies GuideOutputEvent);
    }

    private readonly onForceSkip = (): void => {
        this.skipAll();
    };

    private readonly onDialogProgress = (payload: IGuideDialogProgressPayload): void => {
        const progress = this.progress;
        if (!progress || !payload?.stepId || payload.stepId !== progress.current?.stepId) return;
        if (progress.noteDialogProgress(payload.stepId, payload.index, payload.dialogClosed)) this.persist();
    };

    private readonly onAdvance = (payload: IGuideAdvancePayload): void => {
        if (payload.stepId !== this.currentStepId) return;
        if (this.notify('click')) return;
        const step = this.progress?.current;
        if (!step || step.requireAction !== GuideRequireAction.Pinch) return;
        devLog(`[Guide] 手势步 ${step.stepId} 保底放行 · 等满 2.5s 后玩家点击`);
        this.completeStep(step);
    };

    private adoptRemoteCursor(cursor: CmdFunctionGuideInfo | null): void {
        if (this.isDisposed) return;
        if (!cursor) {
            this.pushLocalProgress();
            return;
        }
        try {
            const steps = this.options.steps;
            const remote = remoteCursorToData(cursor, steps);
            if (remote && this.options.store.applyRemoteCursor(cursor, steps, this.now())) {
                const progress = restoreGuideProgress(this.options.store, steps);
                if (!progress) return;
                this.progress = progress;
                this.firstRun = false;
                this.options.outbox?.prune(remote.completedSteps);
                devLog(`[Guide] 远端校正 · step=${progress.current?.stepId ?? '(结束)'}`);
                this.publish();
                return;
            }
            const localCompleted = this.progress?.completedSteps.length ?? 0;
            if (remote && localCompleted > remote.completedSteps.length) {
                this.pushLocalProgress();
            }
        } catch (error) {
            this.report(error);
        }
    }

    private pushLocalProgress(): void {
        const progress = this.progress;
        if (!progress) return;
        const completed = new Set(progress.completedSteps);
        let lastCompleted = '';
        for (const step of progress.mainChainSteps) {
            if (completed.has(step.stepId)) lastCompleted = step.stepId;
        }
        if (!lastCompleted) return;
        const outbox = this.options.outbox;
        if (!outbox) {
            const gateway = this.options.gateway;
            if (gateway) void gateway.update(lastCompleted).catch(error => this.report(error));
            return;
        }
        outbox.push(lastCompleted, this.now());
    }

    private syncProgress(stepId: string): void {
        const gateway = this.options.gateway;
        if (!gateway) return;
        try {
            const outbox = this.options.outbox;
            if (!outbox) {
                void gateway.update(stepId).catch(error => this.report(error));
                return;
            }
            outbox.push(stepId, this.now());
            this.flushOutbox();
        } catch (error) {
            this.report(error);
        }
    }

    private flushOutbox(): void {
        const gateway = this.options.gateway;
        const outbox = this.options.outbox;
        if (!gateway || !outbox) return;
        if (this.flushing) {
            this.flushQueued = true;
            return;
        }
        this.flushing = true;
        this.flushQueued = false;
        void this.drainOutbox(gateway, outbox)
            .catch(error => this.report(error))
            .finally(() => {
                this.flushing = false;
                if (!this.flushQueued) return;
                this.flushQueued = false;
                this.flushOutbox();
            });
    }

    private async drainOutbox(gateway: IGuideGateway, outbox: GuideSyncOutbox): Promise<void> {
        while (!this.isDisposed) {
            const head = outbox.head();
            if (!head) return;
            const result = await gateway.update(head.stepId);
            if (this.isDisposed) return;
            if (result === GuideUpdateResult.Retry) return;
            if (result === GuideUpdateResult.Invalid) console.warn(`[Guide] 待发项无法上报，已丢弃 · step=${head.stepId}`);
            outbox.ack(head.stepId);
        }
    }

    private readonly onCompleteReported = (payload: IGuideCompletePayload): void => {
        if (!payload || typeof payload.cond !== 'string' || !payload.cond) return;
        this.notify(payload.cond, payload.arg);
    };

    private readonly onHeroUpgraded = (payload: { readonly heroId?: number }): void => {
        const heroId = Number(payload?.heroId);
        if (!Number.isSafeInteger(heroId) || heroId <= 0) return;
        this.notify('cardLevelUp', heroId);
    };

    private now(): number {
        return this.options.clock?.now?.() ?? Date.now();
    }

    private report(error: unknown): void {
        if (!this.isDisposed) {
            EventMgr.instance.emit(GuideEvent.Output, { kind: GuideOutput.Failed, error } satisfies GuideOutputEvent);
        }
        console.warn('[GuideController]', error);
    }
}
