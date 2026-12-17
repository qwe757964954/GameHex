/**
 * 新手引导控制器，串起步骤机、存档和业务完成事件。
 * 只订阅完成事件、推进步骤、上报进度、落盘并输出 IGuideViewState；奖励由服务端发放和推送。
 * completeCond 严格相等匹配；不碰节点，也不直连业务模块。
 */

import { ControllerBase, type IControllerContext } from '../../../framework/controller/ControllerBase';
import { EventMgr } from '../../../framework/event/EventMgr';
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
    /** 上报待发队列；省略时退化为直接发送（预览 / 单测），退出即丢。 */
    readonly outbox?: GuideSyncOutbox;
    /** 已解析的步骤表（`parseGuideSteps` 的结果，行序即执行序）。 */
    readonly steps: readonly GuideStep[];
    readonly gateway?: IGuideGateway;
    /** 时间源，默认 `Date.now`（单测注入固定值）。 */
    readonly clock?: {
        readonly now?: () => number;
    };
}

export class GuideController extends ControllerBase {
    private progress: GuideProgress | null = null;
    private firstRun = false;
    /** 补发循环在途标记；避免并发 drain 打乱顺序。 */
    private flushing = false;
    /** 在途期间又有新推进；本轮结束后再扫一遍队列，避免最后一项要等下次启动。 */
    private flushQueued = false;

    constructor(context: IControllerContext, private readonly options: IGuideControllerOptions) {
        super(context, 'guide');
        if (options.gateway) this.own(() => options.gateway.dispose());
    }

    /** 当前步 id；空串 = 未启动或已结束。调试 / 埋点用。 */
    get currentStepId(): string {
        return this.progress?.current?.stepId ?? '';
    }

    /**
     * 主链当前步 id（旁支在播时也返回主链游标）。空串 = 主链已走完。
     *
     * 组合层的 HUD 门控（4-6 / 7-1）必须按主链判：旁支步 id 不在 `stepOrder` 里，
     * `stepDistance` 会把它当成「已通过」，从而提前解锁常驻 HUD。
     */
    get mainStepId(): string {
        return this.progress?.mainCursor?.stepId ?? '';
    }

    get isFinished(): boolean {
        return this.progress === null || this.progress.isFinished;
    }

    /**
     * 启动：读存档、恢复步骤机、发布首个状态。返回 false 表示本次不做引导，不抛出。
     */
    start(): boolean {
        if (this.progress) return true;
        try {
            const saved = this.options.store.load();
            const progress = restoreGuideProgress(this.options.store, this.options.steps, saved);
            if (!progress) return false;
            this.progress = progress;
            this.firstRun = saved === null;

            // 订阅放在确认要跑引导之后：启动失败提前 return，不会重复挂监听。
            // 联调逃生口：GuideDebugEvent.ForceSkip 可跳过整条引导。
            this.listen(GuideDebugEvent.ForceSkip, this.onForceSkip);
            // 完成判定两路：通用通道和卡牌升级事件。
            this.listen(GuideEvent.Complete, this.onCompleteReported);
            this.listen(GuideEvent.Advance, this.onAdvance);
            this.listen(GuideEvent.DialogProgress, this.onDialogProgress);
            this.listen(CardLineupEvent.HeroUpgraded, this.onHeroUpgraded);
            if (this.options.gateway) {
                // 本地存档先出首帧；查询回来只做「远端更靠后」的校正，再补发积压的待发项。
                void this.options.gateway.load()
                    .then(cursor => this.adoptRemoteCursor(cursor))
                    .catch(error => this.report(error))
                    .then(() => this.flushOutbox());
            }
            console.log(`[Guide] 启动 · step=${progress.current?.stepId ?? '(结束)'} · firstRun=${this.firstRun} · completed=${progress.completedSteps.length}`);
            this.publish();
            return true;
        } catch (error) {
            this.report(error);
            return false;
        }
    }

    /**
     * 业务侧上报某件事完成。命中当前步的 completeCond 才推进，返回是否真的推进了一步。
     */
    notify(cond: string, arg?: string | number): boolean {
        const progress = this.progress;
        if (!progress) return false;
        const step = progress.current;
        const key = arg === undefined ? cond : `${cond}:${arg}`;
        if (!step) {
            // 探针⑥：引导已经走完（或根本没启动）时业务仍在上报 —— 这一条全是落空。
            guideClickTraceOnce('complete:no-step', 'complete 落空', { got: key, why: '引导未启动或已结束' });
            return false;
        }

        if (step.completeCond !== key) {
            // 探针⑥：上报了，但与当前步的判据不等。这是「业务点了、引导一动不动」最常见的断点，
            // 原先是一行日志都没有的静默 return。按 `step|cond` 去重，避免连点刷屏。
            guideClickTraceOnce(`complete:${step.stepId}:${key}`, 'complete 落空', {
                got: key, step: step.stepId, expect: step.completeCond, focus: step.focusNode || '-',
            });
            return false;
        }

        return this.completeStep(step);
    }

    /**
     * 完成当前步的共同收尾：推进步骤机、存档、上报（旁支步除外）、发布视图状态。
     *
     * `notify` 与双指步的保底放行（见 {@link onAdvance}）共用这一段 —— 两条路只是「凭什么算完成」
     * 不同，完成之后的账必须一模一样，否则保底放的这一步会漏存档或漏上报。
     */
    private completeStep(step: GuideStep): boolean {
        const progress = this.progress;
        if (!progress) return false;
        const result = progress.complete(step.stepId);
        if (!result) return false;

        const eventStep = isGuideEventStep(step);
        console.log(`[Guide] 完成 ${step.stepId}(${step.flowName}) → ${result.next?.stepId ?? '(结束)'}`);
        this.persist();
        // 旁支步不上报服务端：它不是主链进度，推上去会让「行前缀 = 已完成前缀」的游标算歪。
        if (!eventStep) this.syncProgress(step.stepId);
        this.publish(step.stepId, eventStep);
        return true;
    }

    /**
     * 进入一个旁支步（`triggerType=event`），供「点某个地块才播」的一次性演出使用。
     *
     * @returns `true` = 已开始（或本来就在播这一步）；`false` = 不是旁支步 / 已经播过 / 未启动。
     *   播过就永久不再播，语义是「只播第一次」，由 `GuideProgress.playedEvents` 存。
     */
    enterEvent(stepId: string): boolean {
        const progress = this.progress;
        if (!progress) return false;
        if (!progress.enterEvent(stepId)) return false;
        // 进入即落盘：旁支跨页（切 Tab 重建步骤机）要靠存档里的 `pendingEventStepId` 续播。
        this.persist();
        console.log(`[Guide] 旁支进入 · step=${stepId} · 主链=${this.mainStepId || '(已结束)'}`);
        this.publish();
        return true;
    }

    /**
     * 这一条旁支步是否已经播过（存档里的 `playedEventSteps`，跨会话有效）。
     *
     * 业务侧要在推镜头 / 播前置演出**之前**问，见 `isGuideEventStepPlayed`。
     */
    hasPlayedEvent(stepId: string): boolean {
        return this.progress?.hasPlayedEvent(stepId) ?? false;
    }

    /**
     * 强制跳过整条引导，忽略 skipAble，上报进度并落盘。
     */
    skipAll(): boolean {
        const progress = this.progress;
        if (!progress || progress.isFinished) return false;
        try {
            progress.skip(true);
            console.log('[Guide] 强制跳过整条引导');
            this.persist();
            this.syncProgress(this.options.steps[this.options.steps.length - 1].stepId);
            this.publish();
            return true;
        } catch (error) {
            this.report(error);
            return false;
        }
    }

    /** 请求跳过当前步及之后全部。不可跳（`skipAble=0`）时返回 `false`。 */
    skip(): boolean {
        const progress = this.progress;
        if (!progress || !progress.canSkip) return false;
        try {
            progress.skip();
            console.log('[Guide] 跳过剩余步骤');
            this.persist();
            this.syncProgress(this.options.steps[this.options.steps.length - 1].stepId);
            this.publish();
            return true;
        } catch (error) {
            this.report(error);
            return false;
        }
    }

    /** 主动落盘（例如切后台前）。正常情况下 `notify` / `skip` 已自动写过。 */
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

    /**
     * 视图侧推进了当前步的台词（翻下一句 / 收起对话条 / 收层）：记进步骤机并落盘。
     *
     * 🔴 落盘是跨页恢复的唯一来源：切 Tab 会销毁页面、重建组合层与 `GuideDialogView`，
     * 只记在视图实例里就会回到同一步从第一句重念（用户 2026-12-15：`6-1` 的 `D12`
     * 在卡牌页播一次，回领地页又播一次）。
     */
    private readonly onDialogProgress = (payload: IGuideDialogProgressPayload): void => {
        const progress = this.progress;
        if (!progress || !payload?.stepId || payload.stepId !== progress.current?.stepId) return;
        if (progress.noteDialogProgress(payload.stepId, payload.index, payload.dialogClosed)) this.persist();
    };

    private readonly onAdvance = (payload: IGuideAdvancePayload): void => {
        if (payload.stepId !== this.currentStepId) return;
        if (this.notify('click')) return;
        // 视图侧的保底出口（`4-3` 双指步，用户 2026-12-08 第 4 条）。
        //
        // 那一步的判据是 `battleZoomed`，只有玩家**真的**双指捏过（对局侧上报）才推进 ——
        // 视图发来的 `Advance` 打不中 `click`，于是不捏合就永久卡死。视图只在等满 2.5s
        // 之后才发这个事件（见 `GuideDialogView.armPinchSkip`），能走到这儿就是
        // 「玩家已经点掉最后一句 + 等够了」⇒ 按完成处理。
        //
        // 判据限定在手势步：别的步的 `Advance` 打不中就该老实等着（它们各自有业务事件）。
        const step = this.progress?.current;
        if (!step || step.requireAction !== GuideRequireAction.Pinch) return;
        console.log(`[Guide] 手势步 ${step.stepId} 保底放行 · 等满 2.5s 后玩家点击`);
        this.completeStep(step);
    };

    /**
     * 远端校正：只有远端更靠后才采用。重建步骤机而不是就地改游标，
     * 保证状态全部来自合并后的存档（本地 completed / skipped 仍是并集来源）。
     */
    private adoptRemoteCursor(cursor: CmdFunctionGuideInfo | null): void {
        if (this.isDisposed) return;
        if (!cursor) {
            // 服务端还没有游标（0/0 或本次没查到）：把本地已完成的最后一步补推上去，
            // 否则老玩家换设备后本地为空，会被判成新玩家从头再走一遍。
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
                // 远端已有进度 ⇒ 不是首次进入，避免把老账号重新判成新玩家。
                this.firstRun = false;
                // 只裁掉远端已确认的完成步：progress 的完成集是本地/远端并集，
                // 非前缀存档下可能含尚未上报成功的本地项，不能拿它整份 prune。
                this.options.outbox?.prune(remote.completedSteps);
                console.log(`[Guide] 远端校正 · step=${progress.current?.stepId ?? '(结束)'}`);
                this.publish();
                return;
            }
            // 远端落后于本地（本地走过更多）：把最后完成步补推。
            // 待发队列若因旧版本 / 清缓存丢失，这一步能让服务端重新追上，否则会永久卡在旧游标。
            const localCompleted = this.progress?.completedSteps.length ?? 0;
            if (remote && localCompleted > remote.completedSteps.length) {
                this.pushLocalProgress();
            }
        } catch (error) {
            this.report(error);
        }
    }

    /**
     * 迁移：把本地进度补推给服务端。游标按「最后已完成步」解释，
     * 推最后一步就等价于推整条已完成前缀，不必逐步重放。
     * 用当前步骤机过滤后的完成集，避免把旧表已删除的 stepId 推给服务端。
     */
    private pushLocalProgress(): void {
        const progress = this.progress;
        if (!progress) return;
        const completed = new Set(progress.completedSteps);
        // 合并存档的完成集顺序不保证是链序，必须按 steps 行序取最靠后的一项。
        let lastCompleted = '';
        for (const step of this.options.steps) {
            if (completed.has(step.stepId)) lastCompleted = step.stepId;
        }
        if (!lastCompleted) return;
        const outbox = this.options.outbox;
        if (!outbox) {
            // 预览 / 单测没有持久化队列，和 syncProgress 一样退化为直接发送。
            const gateway = this.options.gateway;
            if (gateway) void gateway.update(lastCompleted).catch(error => this.report(error));
            return;
        }
        outbox.push(lastCompleted, this.now());
    }

    private syncProgress(stepId: string): void {
        const gateway = this.options.gateway;
        if (!gateway) return;
        // 上报是推进之后的副作用；失败只报告，不能把已经完成的本地状态和展示一起中断。
        try {
            const outbox = this.options.outbox;
            if (!outbox) {
                // 预览 / 单测没有持久化队列，退回直接发送；退出即丢，不用于正式链路。
                void gateway.update(stepId).catch(error => this.report(error));
                return;
            }
            outbox.push(stepId, this.now());
            this.flushOutbox();
        } catch (error) {
            this.report(error);
        }
    }

    /** 串行补发待发项；退出后队列留在存储里，下次会话继续。 */
    private flushOutbox(): void {
        const gateway = this.options.gateway;
        const outbox = this.options.outbox;
        if (!gateway || !outbox) return;
        if (this.flushing) {
            // 本轮结束后再扫一遍；否则在途期间的新推进要等下一次外部推进或下次启动。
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
            // await 回来宿主可能已释放：队列不丢，下次启动再发。
            if (this.isDisposed) return;
            if (result === GuideUpdateResult.Retry) return;
            if (result === GuideUpdateResult.Invalid) console.warn(`[Guide] 待发项无法上报，已丢弃 · step=${head.stepId}`);
            outbox.ack(head.stepId);
        }
    }

    /** 通用通道：业务侧 `reportGuideComplete(cond, arg?)`。 */
    private readonly onCompleteReported = (payload: IGuideCompletePayload): void => {
        if (!payload || typeof payload.cond !== 'string' || !payload.cond) return;
        this.notify(payload.cond, payload.arg);
    };

    /**
     * 卡牌升级成功转成 cardLevelUp:<heroId>，直接订阅卡牌既有事件，不改业务侧。
     */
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
