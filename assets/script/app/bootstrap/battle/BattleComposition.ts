import { Prefab, type Node } from 'cc';
import { bundleForPath } from '../../../core/asset/BundleCatalog';
import { GameRoute } from '../../../core/runtime/GameRoute';
import { FW } from '../../../framework/FW';
import { AudioMgr } from '../../../framework/audio/AudioMgr';
import { ControllerBase, type IControllerContext, type IControllerResources } from '../../../framework/controller/ControllerBase';
import type { ProcedurePreloadContext } from '../../../framework/procedure/ProcedureBase';
import { ProcedureManager } from '../../../framework/procedure/ProcedureManager';
import { GAME_AUDIO } from '../../ResConst';
import { BattleResultService } from '../../battle/BattleResultService';
import { ZC_BATTLE_TYPE_ITEM_BATTLE } from '../../battle/BattleStartModel';
import { BATTLE_RESULT_LOSE, BATTLE_RESULT_WIN, finishBattle } from '../../battle/BattleStartService';
import { Toast } from '../../common/Toast';
import { reportBattleGuideSettled } from '../../guide/application/GuideEvents';
import { GameNet } from '../../net/GameNet';
import { resolveCmdGoodsEntries } from '../../common/RewardEntries';
import { ZCGame } from '../../zcds/ZCGame';
import type { IZCBattleMountedRuntime, IZCBattleRuntimeOptions, ZCBattleController } from '../../zcds/application/ZCBattleController';
import { buildZCBattleReturnParams } from '../../zcds/application/ZCBattleEntryBuilder';
import { ZC_BATTLE_EVENTS, type IZCBattleShowTip } from '../../zcds/application/ZCBattleEvents';
import { createZCBattleSession } from '../../zcds/application/ZCBattlePreparation';
import type { IZCBattleRuntimeServices } from '../../zcds/application/ZCBattleRuntimeContract';
import { GUIDE_TUTORIAL_LEVEL_ID, ZCBattleRuntimeController } from '../../zcds/application/ZCBattleRuntimeController';
import { type IZCBattleSettlementServices, ZCBattleSettlementController } from '../../zcds/application/ZCBattleSettlementController';
import type { IZCGameEntry, ZCGameEntryParams } from '../../zcds/application/ZCGameEntry';
import { GuideComposition } from '../guide/GuideComposition';
import { BattlePopupHost } from './BattlePopupHost';

/** Cocos 运行期、资源服务、弹窗托管和存档适配器只在组合边界装配。 */
export class BattleComposition extends ControllerBase {
    private readonly controller: ZCBattleController<ZCGame>;
    private readonly runtimeAssembly: IZCBattleRuntimeOptions<ZCGame> = {
        createRuntime: (entry, resources) => this.createMountedRuntime(entry, resources),
    };
    private returnParams: ReturnType<typeof buildZCBattleReturnParams>;
    get current(): ZCGame | null { return this.controller.current; }
    constructor(private readonly context: IControllerContext, private readonly host: Node, params?: ZCGameEntryParams) {
        super(context, 'battle-composition');
        this.resources.sessionAssets.pauseWarmup?.();
        this.controller = params?.session ?? createZCBattleSession(context, { owner: this.scope, params });
        this.own(this.controller.scope.defer(() => this.releaseInputs()));
        this.listen(ZC_BATTLE_EVENTS.RETURN_TO_MAIN, this.onReturnToMain);
        this.listen(ZC_BATTLE_EVENTS.SHOW_TIP, this.onShowTip);
    }

    preload(params: ZCGameEntryParams | undefined, context: ProcedurePreloadContext): Promise<void> {
        return this.controller.adopt(params, context);
    }

    mount(): void {
        this.controller.mount(this.runtimeAssembly);
        void AudioMgr.instance.playMusic(GAME_AUDIO.battleMusic);
        this.own(() => AudioMgr.instance.stopMusic());
    }

    private createMountedRuntime(entry: IZCGameEntry, resources: IControllerResources): IZCBattleMountedRuntime<ZCGame> {
        const view = this.host.addComponent(ZCGame);
        try {
            const controller = this.createRuntimeController(view, entry, resources);
            return {
                runtime: view,
                start: (gameEntry, scopedResources) => controller.start(gameEntry, scopedResources),
                dispose() {
                    try {
                        controller.dispose();
                    } finally {
                        view.dispose();
                    }
                },
            };
        } catch (error) {
            try {
                view.dispose();
            } catch (cleanupError) {
                console.error('[BattleComposition] 装配失败后的视图清理失败', cleanupError);
            }
            throw error;
        }
    }

    private createRuntimeController(view: ZCGame, entry: IZCGameEntry, resources: IControllerResources): ZCBattleRuntimeController {
        BattleResultService.ensureListening();
        this.returnParams = buildZCBattleReturnParams(entry);
        const popups = this.createPopupHost(resources);
        const settlement = this.createSettlementController(entry, resources, popups);
        try {
            const runtime = new ZCBattleRuntimeController(this.context, view, settlement,
                this.createRuntimeServices(view, resources, popups), this.controller.phase);
            if (entry.pveContext?.levelId === GUIDE_TUTORIAL_LEVEL_ID) {
                const guide = new GuideComposition(this.context, this.host, 'battle');
                // 1-1 首次进入要在引导开口前把入场镜头按在全景（4-3 缩放教学 / 4-4 规则播报）。
                // 老账号重打 1-1 时 `whenStarted()` 落定 false ⇒ 立刻放行，照常入场。
                runtime.expectBattleTutorial(guide.whenStarted());
                this.own(() => guide.dispose());
            }
            return runtime;
        } catch (error) {
            try {
                settlement.dispose();
            } catch (cleanupError) {
                console.error('[BattleComposition] 装配失败后的结算清理失败', cleanupError);
            }
            popups.dispose();
            throw error;
        }
    }

    private createPopupHost(resources: IControllerResources): BattlePopupHost {
        const popups = new BattlePopupHost(
            victory => playBattleOutcomeAudio(resources, victory),
            error => console.warn('[BattleComposition] 弹窗流程失败', error),
        );
        resources.scope.defer(() => popups.dispose());
        return popups;
    }

    private createClock(view: ZCGame): IZCBattleRuntimeServices['clock'] {
        return {
            schedule(callback, seconds) {
                view.scheduleOnce(callback, seconds);
                return () => view.unschedule(callback);
            },
        };
    }

    private createRuntimeServices(
        view: ZCGame,
        resources: IControllerResources,
        popups: BattlePopupHost,
    ): IZCBattleRuntimeServices {
        const loadPrefab = (path: string) =>
            resources.assets.load(path, Prefab, { scope: resources.scope, bundle: bundleForPath(path) });
        return {
            audio: {
                playSound(key) {
                    void AudioMgr.instance.playSound(key, resources.scope);
                },
            },
            art: {
                loadUnitPrefab: loadPrefab,
                loadEffectPrefab: loadPrefab,
            },
            dialogs: popups.runtimeDialogs,
            clock: this.createClock(view),
            //  屏幕中央飘字（2026-11-26 第 56 批集火提示）。装配在这里而不是控制器里 import：
            //  `common/Toast` 顶层依赖 `cc`，而 application 层要能被 node 用例直接 import。
            feedback: { toast(message) { Toast.show(message); } },
            failed(error) {
                console.warn('[BattleComposition] 对局运行期失败', error);
            },
        };
    }

    private createSettlementController(
        entry: IZCGameEntry,
        resources: IControllerResources,
        popups: BattlePopupHost,
    ): ZCBattleSettlementController {
        return new ZCBattleSettlementController(this.context, this.createSettlementServices(resources, popups),
            { hasPveContext: !!entry.pveContext && entry.battleType !== ZC_BATTLE_TYPE_ITEM_BATTLE });
    }

    private createSettlementServices(
        resources: IControllerResources,
        popups: BattlePopupHost,
    ): IZCBattleSettlementServices {
        return {
            results: BATTLE_RESULTS,
            rewards: {
                async loadRewards(result) {
                    if (!result.goods.length) return [];
                    const entries = await resolveCmdGoodsEntries(result.goods, resources.configs);
                    return entries.map((reward) => ({ resId: reward.resId, amount: reward.number }));
                },
            },
            rank: popups.settlementRank,
            flow: BATTLE_FLOW,
            failed(error) {
                console.warn('[BattleComposition] 结算失败', error);
            },
        };
    }

    private onReturnToMain(): void {
        if (!this.controller.current) return;
        // 🔴 不能只报 `backToMap`：玩家「跳过战斗 / 提前返回」时可能连抽卡演出都没看完
        //    （`cardRevealFinished` 不上报），引导会永久停在 5-3、回主界面后什么都不显示
        //    —— 用户 2026-11-24「打完 1-1 出来没引导升级卡牌」。离开对局即把战斗步一并了结，
        //    表序与命中规则见 `reportBattleGuideSettled`。
        reportBattleGuideSettled();
        ProcedureManager.navigate(GameRoute.Main, this.returnParams);
    }

    private onShowTip({ message }: IZCBattleShowTip): void {
        if (!this.controller.current) return;
        FW.showTip(message);
    }

    dispose(): void {
        try {
            this.controller.dispose();
        } finally {
            super.dispose();
        }
    }
}

// 无会话状态的适配器复用既有服务；资源、弹窗与时钟适配器在每局绑定真实 scope/宿主。
const BATTLE_RESULTS: IZCBattleSettlementServices['results'] = {
    waitResult(type, caller) {
        return BattleResultService.waitForBattleResult(type, undefined, caller);
    },
    finish(request, caller) {
        return finishBattle(request.elapsedSeconds, request.localVictory ? BATTLE_RESULT_WIN : BATTLE_RESULT_LOSE,
            request.commands, request.statistics, caller);
    },
    cancelRequests(caller) {
        GameNet.instance.removeCaller(caller);
        BattleResultService.cancelWait(caller);
    },
};
const BATTLE_FLOW: IZCBattleSettlementServices['flow'] = {
    watchSwitch(callback) { return ProcedureManager.onSwitchSettled(callback); },
};

function playBattleOutcomeAudio(resources: IControllerResources, victory: boolean): void {
    const audio = AudioMgr.instance;
    audio.stopMusic();
    void audio.playSound(victory ? GAME_AUDIO.victory : GAME_AUDIO.defeat, resources.scope);
}
