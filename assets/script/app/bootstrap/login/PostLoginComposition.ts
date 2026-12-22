import { Node, Prefab, sys } from 'cc';
import { AudioMgr } from '../../../framework/audio/AudioMgr';
import { ControllerBase, type IControllerContext } from '../../../framework/controller/ControllerBase';
import type { ProcedurePreloadContext } from '../../../framework/procedure/ProcedureBase';
import { ProcedureManager } from '../../../framework/procedure/ProcedureManager';
import { cardRepository } from '../../card/CardRepository';
import { PvpHeroService } from '../../card/PvpHeroService';
import { chatRepository } from '../../chat/ChatRepository';
import { friendRepository } from '../../friend/FriendRepository';
import { limitTimeActRepository } from '../../limitTimeAct/LimitTimeActRepository';
import { LAUNCH_UPDATE_WEIGHT, LaunchProgressUI } from '../../loading/LaunchProgressUI';
import { resolvePostLoginIdentity } from '../../loading/PostLoginContract';
import { PostLoginController } from '../../loading/PostLoginController';
import { PostLoginEvent, PostLoginOutput, type PostLoginOutputEvent } from '../../loading/PostLoginEvents';
import { mailRepository } from '../../mail/MailRepository';
import { GameNet } from '../../net/GameNet';
import { resetGuideSessionSync } from '../../guide/application/GuideGateway';
import { resetGameViewClickSession } from '../../main/GameViewClickService';
import { newTreasureRepository } from '../../main/NewTreasureSession';
import { TerritoryChapterInfoRepository, configureTerritoryChapterInfoGateway, configureTerritoryChapterInfoStorage } from '../../territory/application/TerritoryChapterInfoRepository';
import { GameNetTerritoryChapterInfoGateway } from '../../territory/application/TerritoryChapterInfoGateway';
import { TerritoryChapterCellStateRepository, configureTerritoryChapterCellStateGateway } from '../../territory/application/TerritoryChapterCellStateRepository';
import { GameNetTerritoryChapterCellStateGateway } from '../../territory/application/TerritoryChapterCellStateGateway';
import { createTerritoryChapterInfoStorage } from '../../territory/application/TerritorySaveStoreAdapter';

/** 每次进入持有独立控制器，启动遮罩仅在 Main 首屏完成后交给接续流程。 */
export class PostLoginComposition extends ControllerBase {
    private prefab: Prefab | null = null;
    private ui: LaunchProgressUI | null = null;
    private controller: PostLoginController | null = null;
    constructor(context: IControllerContext, private readonly host: Node) { super(context, 'post-login-composition'); }
    async preload(context: ProcedurePreloadContext): Promise<void> {
        const prefab = await this.resources.assets.load('ui/loading/LaunchProgress', Prefab, { scope: context.resources });
        if (context.cancelled) return;
        this.prefab = prefab;
    }
    mount(params?: unknown): void {
        const prefab = this.prefab;
        if (!prefab) throw new Error('LaunchProgress 没有可挂载的预加载资源');
        this.prefab = null;
        try {
            const startRatio = this.takeStartRatio();
            this.createView(prefab);
            const controller = this.createController(startRatio);
            this.controller = controller;
            this.own(() => controller.dispose());
            this.listen(PostLoginEvent.Output, this.onPostLoginOutput);
            void controller.start(params);
        } catch (error) {
            try { this.dispose(); }
            catch (cleanupError) { console.error('[PostLoginComposition] 初始化失败后的清理失败', cleanupError); }
            throw error;
        }
    }
    /** 重建启动 UI 前读取热更留下的实际进度并接管旧实例，返回本次接续起点。 */
    private takeStartRatio(): number {
        const existed = LaunchProgressUI.ensure(this.host);
        if (!existed) return LAUNCH_UPDATE_WEIGHT;
        const startRatio = existed.currentRatio;
        existed.release();
        return startRatio;
    }
    private createView(prefab: Prefab): void {
        const ui = LaunchProgressUI.createFromPrefab(prefab, this.host);
        if (!ui)
            throw new Error('LaunchProgress 缺少有效视图');
        this.ui = ui;
        ui.show();
    }
    private createController(startRatio: number): PostLoginController {
        return new PostLoginController(this.resources, {
            startRatio,
            session: {
                prepare: report => this.resources.sessionAssets.prepare(report),
                bootstrapIdentity: bootstrapPostLoginIdentity,
                refreshAudioSettings: () => AudioMgr.instance.refreshAccountSettings(),
            },
        });
    }
    private onPostLoginOutput(output: PostLoginOutputEvent): void {
        if (this.isDisposed) return;
        switch (output.kind) {
            case PostLoginOutput.Status:
                this.ui?.setStatus(output.message);
                return;
            case PostLoginOutput.Progress:
                this.ui?.setProgress(output.ratio);
                return;
            case PostLoginOutput.Navigate:
                ProcedureManager.navigate(output.route);
                return;
            case PostLoginOutput.Failed:
                console.error('[PostLoginComposition] 登录后资源加载失败', output.error);
                return;
        }
    }
    leave(): void { this.release(this.controller?.mainReady ?? false); }
    dispose(): void { this.release(false); }
    private release(handoff: boolean): void {
        this.releaseInputs();
        this.controller = null;
        const ui = this.ui;
        this.ui = null;
        this.prefab = null;
        try { if (ui && !handoff) ui.release(); }
        finally { super.dispose(); }
    }
}

let chapterInfoWatch: (() => void) | null = null;

function bootstrapPostLoginIdentity(params: unknown): void {
    configureTerritoryChapterInfoStorage(createTerritoryChapterInfoStorage);
    configureTerritoryChapterInfoGateway(() => new GameNetTerritoryChapterInfoGateway());
    configureTerritoryChapterCellStateGateway(() => new GameNetTerritoryChapterCellStateGateway());
    let owner = resolvePostLoginIdentity(params, null);
    if (!owner) {
        try {
            owner = resolvePostLoginIdentity(null, sys.localStorage.getItem('login_session'));
        }
        catch (error) {
            console.warn('[PostLoginComposition] 读取身份缓存失败', error);
        }
    }
    cardRepository.bindHeroSession(new PvpHeroService(GameNet.instance), owner);
    friendRepository.resetSession();
    newTreasureRepository.resetSession();
    chatRepository.reset();
    mailRepository.resetSession();
    limitTimeActRepository.reset();
    resetGuideSessionSync();
    resetGameViewClickSession();
    const cellState = TerritoryChapterCellStateRepository.instance;
    if (!owner) {
        cellState.clear();
        console.warn('[PostLoginComposition] 缺少有效角色身份，跳过章节汇总拉取');
        return;
    }
    const repository = TerritoryChapterInfoRepository.instance;
    repository.bindOwner(owner.roleId, owner.serverId);
    cellState.bindOwner(owner.roleId, owner.serverId);
    if (chapterInfoWatch) chapterInfoWatch();
    chapterInfoWatch = repository.subscribe(() => {
        const chapters = repository.current?.chapters;
        if (chapters && chapters.length) void cellState.syncChapters(chapters);
    });
    // 账号仓库持有共享后台同步，流程退出不清空其快照。
    void repository.refresh()
        .then(() => {
            const chapters = repository.current?.chapters;
            if (chapters && chapters.length) return cellState.syncChapters(chapters);
            return undefined;
        })
        .catch(error => console.warn('[PostLoginComposition] 章节汇总刷新失败', error));
}
