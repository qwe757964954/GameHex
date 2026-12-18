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
const MAIN_ROOT_PROGRESS = 0.3;

interface IMainEntryParams {
    readonly initialTab?: number | 'territory' | 'world';
    readonly reopenRankMatch?: boolean;
    readonly slgReturnHexId?: number;
    readonly focusChapterId?: number;
    readonly focusCellId?: number;
    readonly territoryCamera?: ITerritoryMapCamera;
}

export class ProcedureMain extends ProcedureBase {
    public static __cname: string = 'ProcedureMain';

    private mainNode: Node | null = null;
    private mainComposition: MainTabsComposition | null = null;
    private reopenRankMatch = false;
    private mainOpacity: UIOpacity | null = null;

    async onPreload(params?: IMainEntryParams, context?: ProcedurePreloadContext): Promise<void> {
        if (!context) throw new Error('主界面流程缺少 ProcedurePreloadContext');
        if (context.cancelled) return;
        this.destroyMainNode();
        this.reportProgress(0, '正在加载主界面…');
        let node: Node | null = null;
        try {
            const prefab = await this.assets.load(MAIN_ROOT_URL, Prefab, { scope: context.resources });
            if (context.cancelled) return;
            this.reportProgress(MAIN_ROOT_PROGRESS, '正在准备主城…');

            node = instantiate(prefab);
            this.mainNode = node;
            this.reopenRankMatch = params?.reopenRankMatch === true;
            const tabHost = node.getComponent(MainTabHost);
            if (!tabHost) throw new Error('MainRoot 缺少 MainTabHost 组件');
            if (params && params.initialTab !== undefined) {
                tabHost.defaultTab = params.initialTab === 'territory' ? MainTab.Territory
                    : params.initialTab === 'world' ? MainTab.World : params.initialTab;
            }
            if (params?.focusCellId !== undefined) {
                tabHost.focusCellId = {
                    chapterId: params.focusChapterId ?? 0,
                    cellId: params.focusCellId,
                };
            }
            if (params?.territoryCamera) {
                tabHost.returnCamera = params.territoryCamera;
            }
            const composition = new MainTabsComposition({
                assets: this.assets, configs: this.configs, sessionAssets: this.sessionAssets,
            }, tabHost, params?.slgReturnHexId);
            this.mainComposition = composition;
            const launchCover = LaunchProgressUI.ensure(this.host);
            if (!launchCover) {
                this.mainOpacity = node.getComponent(UIOpacity) ?? node.addComponent(UIOpacity);
                this.mainOpacity.opacity = 0;
            }
            node.setParent(this.host);
            node.setPosition(Vec3.ZERO);
            if (launchCover) launchCover.node.setSiblingIndex(this.host.children.length - 1);
            composition.start();
            await tabHost.whenFirstScreenReady;
            if (this.mainNode !== node) return;
            if (context.cancelled) {
                this.destroyMainNode();
                return;
            }
            this.reportProgress(1, '主界面加载完成');
            this.log('MainRoot 登录预加载阶段已挂载并就绪');
        } catch (error) {
            if (node && this.mainNode === node) this.destroyMainNode();
            if (!context.cancelled) {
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
        if (this.mainOpacity) this.mainOpacity.opacity = 255;
        const launchUi = LaunchProgressUI.ensure(this.host);
        if (launchUi) launchUi.release();
        const tabHost = this.mainNode ? this.mainNode.getComponent(MainTabHost) : null;
        if (tabHost) tabHost.activateBackgroundWarmup();
        if (this.reopenRankMatch) {
            this.reopenRankMatch = false;
            if (!this.mainComposition) throw new Error('主界面组合尚未创建，无法恢复排位赛');
            this.mainComposition.reopenRankMatch();
        }
        void AudioMgr.instance.playMusic(GAME_AUDIO.chapterMusic);
        this.log('进入主界面流程');
    }

    private destroyMainNode(): void {
        const composition = this.mainComposition;
        const node = this.mainNode;
        this.mainComposition = null;
        this.reopenRankMatch = false;
        this.mainNode = null;
        this.mainOpacity = null;
        try {
            if (composition) composition.dispose();
        } finally {
            if (node && node.isValid) node.destroy();
        }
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
        try {
            this.destroyMainNode();
        } finally {
            this.releaseResourceScope();
        }
        this.log('离开主界面流程');
    }
}
