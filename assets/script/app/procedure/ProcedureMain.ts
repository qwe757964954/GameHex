import { instantiate, Node, Prefab, UIOpacity, Vec3 } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { AudioMgr } from '../../framework/audio/AudioMgr';
import { GAME_AUDIO } from '../ResConst';
import { ProcedureBase, type ProcedurePreloadContext } from '../../framework/procedure/ProcedureBase';
import { LaunchProgressUI } from '../loading/LaunchProgressUI';
import { MainTab, MainTabHost } from '../main/MainTabHost';
import { MAIN_LOADING_EVENTS, type IMainLoadingProgress } from '../main/MainLoadingEvents';

import { MainTabsComposition } from '../bootstrap/main/MainTabsComposition';
import type { ITerritoryMapCamera } from '../territory/model/TerritoryMapZoom';

const MAIN_ROOT_URL = 'ui/main/MainRoot';
/** MainRoot prefab 加载完成的进度节点（其余进度在主城首屏渲染完成后一次到 1）。 */
const MAIN_ROOT_PROGRESS = 0.3;

interface IMainEntryParams {
    readonly initialTab?: number | 'territory' | 'world';
    readonly reopenRankMatch?: boolean;
    readonly slgReturnHexId?: number;
    /**
     * 章节局结算返回时带上的「回来先看哪一格」+ 它所属章节。
     *
     * 只在领地 tab 首次渲染时消费一次（居中 → 看清那颗格子的通关翻转）；
     * 普通进主界面不传。跨章节的存局不生效，页面会回落到初始点位。
     */
    readonly focusChapterId?: number;
    readonly focusCellId?: number;
    /** 从领地战斗返回时要恢复的相机位置（进战斗前快照，随回城参数带回）。 */
    readonly territoryCamera?: ITerritoryMapCamera;
}

/**
 * 主界面流程。
 *
 * 生命周期：
 *   onPreload  登录预加载阶段就加载并实例化 MainRoot，挂到常驻 host、置于登录图（LaunchProgress）之下，
 *              等待主城页在登录图下完成真实首帧渲染，保证登录图移除时屏幕上直接是完整主城。
 *   onEnter    仅移除登录图（登录流程的节点），不做任何挂载/渲染，因此没有遮挡或干等。
 *   onLeave    销毁主界面节点。
 *
 * MainPage 点击「开始游戏」后按 GameRoute 进入匹配流程。
 */
export class ProcedureMain extends ProcedureBase {
    public static __cname: string = 'ProcedureMain';

    /** 当前主界面节点实例（登录预加载阶段提前挂载，切出时销毁）。 */
    private mainNode: Node | null = null;
    private mainComposition: MainTabsComposition | null = null;
    private reopenRankMatch = false;

    /** 无登录图遮挡的返回流程：保持节点激活以准备首屏，正式进入时再显示。 */
    private mainOpacity: UIOpacity | null = null;

    async onPreload(params?: IMainEntryParams, context?: ProcedurePreloadContext): Promise<void> {
        if (context && context.cancelled) return;
        if (this.mainNode) {
            this.reportProgress(1, '主界面已就绪');
            return;
        }
        this.reportProgress(0, '正在加载主界面…');
        let node: Node | null = null;
        try {
            const prefab = await this.assets.load(MAIN_ROOT_URL, Prefab, { scope: context ? context.resources : undefined });
            if (context && context.cancelled) return;
            this.reportProgress(MAIN_ROOT_PROGRESS, '正在准备主城…');

            node = instantiate(prefab);
            this.mainNode = node;
            this.reopenRankMatch = params?.reopenRankMatch === true;
            const tabHost = node.getComponent(MainTabHost);
            if (tabHost && params && params.initialTab !== undefined) {
                // 章节战斗结束回到主城地图；领地已成为底部主 tab。
                tabHost.defaultTab = params.initialTab === 'territory' ? MainTab.Territory
                    : params.initialTab === 'world' ? MainTab.World : params.initialTab;
            }
            // 必须赶在 `setParent`（各 tab 页 onLoad / 首屏渲染）之前落到宿主上：
            // 领地页在首屏 `renderAll` 里就消费这份焦点，晚一步相机已经回初始点位了。
            if (tabHost && params?.focusCellId !== undefined) {
                tabHost.focusCellId = {
                    chapterId: params.focusChapterId ?? 0,
                    cellId: params.focusCellId,
                };
            }
            if (tabHost && params?.territoryCamera) {
                tabHost.returnCamera = params.territoryCamera;
            }
            if (tabHost) this.mainComposition = new MainTabsComposition({
                assets: this.assets, configs: this.configs, sessionAssets: this.sessionAssets,
            }, tabHost, params?.slgReturnHexId);
            const launchCover = LaunchProgressUI.ensure(this.host);
            if (!launchCover) {
                // 战斗仍是当前流程；挂载前隐藏整个外壳，避免异步子页尚未就绪时盖住战斗。
                this.mainOpacity = node.getComponent(UIOpacity) ?? node.addComponent(UIOpacity);
                this.mainOpacity.opacity = 0;
            }
            node.setParent(this.host);
            node.setPosition(Vec3.ZERO);
            // MainRoot 后挂载会渲染在登录图之上，把登录图重新置顶盖住，主城在其下完成首帧渲染。
            if (launchCover && this.host) {
                launchCover.node.setSiblingIndex(this.host.children.length - 1);
            }
            // 等待主城在登录图下真实渲染就绪；ready 信号丢失时由宿主 8s 兜底 resolve。
            this.mainComposition?.start();
            if (tabHost) await tabHost.whenFirstScreenReady;
            if (this.mainNode !== node) return;
            if (context && context.cancelled) {
                this.destroyMainNode();
                return;
            }
            this.reportProgress(1, '主界面加载完成');
            this.log('MainRoot 登录预加载阶段已挂载并就绪');
        } catch (error) {
            if (node && this.mainNode === node) this.destroyMainNode();
            if (!context || !context.cancelled) {
                const message = error instanceof Error ? error.message : String(error);
                EventMgr.instance.emit(MAIN_LOADING_EVENTS.FAILED, `主界面加载失败：${message}`);
            }
            throw error;
        }
    }

    private reportProgress(ratio: number, message: string): void {
        EventMgr.instance.emit(MAIN_LOADING_EVENTS.PROGRESS, { ratio, message } satisfies IMainLoadingProgress);
    }

    onEnter(): void {
        // 首屏准备完成且旧流程已退出，同步显示，避免「外壳先闪、内容再补齐」。
        if (this.mainOpacity) this.mainOpacity.opacity = 255;
        // 主城已在登录图下渲染好，直接移除登录图，屏幕上即完整主城（无遮挡、无干等）。
        const launchUi = LaunchProgressUI.ensure(this.host);
        if (launchUi) launchUi.release();
        const tabHost = this.mainNode ? this.mainNode.getComponent(MainTabHost) : null;
        if (tabHost) tabHost.activateBackgroundWarmup();
        if (this.reopenRankMatch) {
            this.reopenRankMatch = false;
            this.mainComposition?.reopenRankMatch();
        }
        void AudioMgr.instance.playMusic(GAME_AUDIO.chapterMusic);
        this.log('进入主界面流程');
    }

    /** 销毁主界面节点并清空加载引用（取消/离开/失败兜底）。 */
    private destroyMainNode(): void {
        const composition = this.mainComposition;
        const node = this.mainNode;
        this.mainComposition = null;
        this.reopenRankMatch = false;
        this.mainNode = null;
        this.mainOpacity = null;
        try { composition?.dispose(); }
        finally { if (node?.isValid) node.destroy(); }
    }

    protected onDestroy(): void {
        try { this.destroyMainNode(); }
        finally { super.onDestroy(); }
    }

    onPreloadCancelled(): void {
        this.destroyMainNode();
    }

    onLeave(): void {
        AudioMgr.instance.stopMusic();
        this.destroyMainNode();
        this.releaseResourceScope();
        this.log('离开主界面流程');
    }
}
