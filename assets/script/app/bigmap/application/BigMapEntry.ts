import { createZCBattleSession } from '../../zcds/application/ZCBattlePreparation';
import { director, instantiate, Node, Prefab, SpriteFrame, UIOpacity, UITransform, view } from 'cc';
import { ResourceScope } from '../../../core/asset/ResourceScope';
import type { GameContext } from '../../../core/runtime/GameContext';
import type { ConfigService } from '../../../core/config/ConfigService';
import { GameRoute } from '../../../core/runtime/GameRoute';
import { EventMgr } from '../../../framework/event/EventMgr';
import { ProcedureManager } from '../../../framework/procedure/ProcedureManager';
//常驻弹窗根节点名：世界页要插到它下面，否则 Toast / CmdTips 全被地图盖住。
import { POPUP_ROOT_NAME } from '../../../framework/ui/PopupDef';
import { readRoleRow } from '../../main/MainRoleRow';
import { HeadArt } from '../../HeadArt';
import { spriteFramePath } from '../../ArtPaths';
import { toIdString } from '../../net/RequestGuard';
import { TerritoryChapterInfoRepository } from '../../territory/application/TerritoryChapterInfoRepository';
import { loadBigMapConfig } from './BigMapConfigLoader';
import { loadBigMapLayout } from './BigMapLayoutLoader';
import { NpcBigMapRankProvider } from './NpcBigMapRankProvider';
import { RemoteBigMapRankProvider } from './RemoteBigMapRankProvider';
import { BigMapModel } from './BigMapModel';
import { BigMapController } from './BigMapController';
import { BIGMAP_BATTLE_READY, type IBigMapBattleReady } from './BigMapEvents';
import { BIGMAP_STATE_SLOT, createMemoryBigMapStorage, type IBigMapSaveOwner } from './BigMapSaveKeys';
import { BIGMAP_BUNDLE } from '../../../core/asset/BundleCatalog';

import { BigMapCampRepository } from './BigMapCampRepository';
import { GameNetBigMapCampGateway } from './GameNetBigMapCampGateway';
import { BigMapSlgRepository } from './BigMapSlgRepository';
import { GameNetBigMapSlgGateway } from './GameNetBigMapSlgGateway';
import { BigMapPage } from '../view/BigMapPage';
import type { MainTabHost } from '../../main/MainTabHost';
import { withBigMapLayoutWorldSize, type IBigMapLayout } from '../model/BigMapLayout';
import type { IBigMapConfig } from '../model/BigMapTypes';
//顶栏资源数量走背包（`CmdItem` 缓存）：SLG 资源在服务端就是道具 18501~18505。
import { readItemCounts } from '../../card/ItemBag';

/**
 *页面宿主 prefab（只装 `UITransform` + 四边 `Widget` + `UIOpacity` + `BigMapPage`，没有视觉节点）。
 *
 *以前这里是 `new Node` + 四个 `addComponent`：四边对齐、透明度、layer、页面组件全散在代码里，
 *Inspector 里既看不见也调不了。搬到 prefab 后这些配置在编辑器可读可改，
 *代码只留「尺寸 / 位置 / 父子」—— 那三件必须运行时算（依赖宿主尺寸与 HUD 高度）。
 */
const BIGMAP_PAGE_HOST_PREFAB = 'ui/BigMapPageHost';

/**
 *大世界入口（唯一一处把「配置 / 存档 / 冒险进度 / 页面」接起来的地方）。
 *
 *为什么单独放一层：`view/BigMapPage` 只接收展示快照，不知道配置从哪来、冒险进度
 *存在哪。这里做三件脏活：
 *1. 用 `ConfigService` 读 12 张 `bigmap*` 表并解析成强类型配置；
 *2. 用领地存档（`TerritorySaveStore`）取「冒险已通关章节」——用户要求建筑解锁只来自它；
 *3. 建一个全屏节点把 `BigMapPage` 挂上去，并把「关掉自己」的回调交回去。
 *
 *页面用 `director.getScene()` 的 Canvas 做父节点（而不是主界面 Content），
 *这样它是一层覆盖页，切 tab 不会把大世界连带销毁。
 */
export class BigMapEntry {
    private static instance: BigMapEntry | null = null;

    private root: Node | null = null;
    private controller: BigMapController | null = null;
    private saveOwner: IBigMapSaveOwner | null = null;
    private configCache: IBigMapConfig | null = null;
    /** `undefined` = 还没加载过；`null` = 加载过但没有可用布局。两者必须区分，否则会反复读盘。 */
    private layoutCache: IBigMapLayout | null | undefined = undefined;
    private get context(): GameContext {
        const manager = ProcedureManager.instance;
        if (!manager) throw new Error('BigMapEntry requires the configured application context');
        return manager.context;
    }
    private opening = false;
    private sessionScope: ResourceScope | null = null;
    private stopBattleSwitch: (() => void) | null = null;
    /** 主界面宿主：只在页面挂进 MainRoot 时持有，用来协调底栏显隐。 */
    private navigationHost: MainTabHost | null = null;
    private navHiddenByPage = false;
    private navVisibleBeforeHide = true;
    /** 关闭回调（宿主注入；`close()` 时回调一次，用于把底栏高亮切回去）。 */
    private onCloseCallback: (() => void) | null = null;
    /** 挂进宿主页时临时把 TopHud 提到最上层，关掉时还原它原来的兄弟序号。 */
    private hudRestore: { node: Node; index: number } | null = null;

    static shared(): BigMapEntry {
        if (!BigMapEntry.instance) BigMapEntry.instance = new BigMapEntry();
        return BigMapEntry.instance;
    }

    get isOpen(): boolean {
        return !!this.root && this.root.isValid;
    }

    /**
     *打开大世界页面。重复调用不会叠两层。
     *
     *挂法：
     *- 给 `parent` 且它就是 `navigation.node`（主界面）：挂进 MainRoot、排在 `BottomNav` 之前，
     *  底栏保持原位。建造面板全屏盖住底栏时由页面通知这里临时收起底栏，关页恢复。
     *- 给其它 `parent`：挂在宿主页里，并让出 `topInset` / `bottomInset`。
     *- 不给 `parent`：挂 Canvas 下做全屏覆盖页（预览 / 无主界面场景）。
     */
    async open(configs: ConfigService, options?: {
        parent?: Node | null;
        topInset?: number;
        bottomInset?: number;
        navigation?: MainTabHost | null;
        onClose?: (() => void) | null;
    }): Promise<void> {
        const owner = this.readSaveOwner();
        if ((this.isOpen || this.opening) && !this.isSaveOwnerCurrent(this.saveOwner)) this.close();
        if (this.isOpen || this.opening) return;
        this.opening = true;
        this.saveOwner = owner;
        const scope = new ResourceScope('bigmap-session');
        this.sessionScope = scope;
        const alive = (): boolean => {
            //不校验「必须有角色」：无角色是离线预览 / 编辑器链路，页面照常打开但不会创建网关。
            return !scope.disposed && this.isSaveOwnerCurrent(owner);
        };
        try {
            const sourceConfig = await this.ensureConfig(configs);
            if (!alive()) {
                scope.dispose();
                return;
            }
            const layout = await this.ensureLayout(sourceConfig);
            if (!alive()) {
                scope.dispose();
                return;
            }
            const config = layout
                ? withBigMapLayoutWorldSize(sourceConfig, layout)
                : sourceConfig;
            const host = options?.parent && options.parent.isValid ? options.parent : null;
            const canvas = host ? null : this.findCanvas();
            if (!host && !canvas) {
                console.warn('[BigMapEntry] 找不到 Canvas，无法打开大世界');
                scope.dispose();
                return;
            }
            const size = view.getVisibleSize();
            const root = await this.instantiatePageHost();
            //实例化是异步的：期间页面可能已被关掉 / 换了存档，那就要销毁刚建的节点，别泄漏。
            if (!alive()) {
                root.destroy();
                scope.dispose();
                return;
            }
            const transform = root.getComponent(UITransform);
            const navigation = options?.navigation;
            const onMainRoot = !!host && !!navigation?.isValid && host === navigation.node;
            if (host) {
                //宿主页里：宽度占满，顶部让出主界面 HUD、底部让出菜单栏，剩下的中间区域给地图。
                const hostSize = host.getComponent(UITransform)?.contentSize;
                const hostHeight = hostSize?.height || size.height;
                const hudNode = host.getChildByName('TopHud');
                const hudHeight = hudNode?.getComponent(UITransform)?.height ?? 0;
                //HUD 是「顶部对齐」的一块：它的下沿到画布顶的距离就是必须让出的高度。
                const hudBottom = hudNode ? hudNode.position.y - hudHeight / 2 : hostHeight / 2;
                const top = Math.max(Math.max(0, options?.topInset ?? 0), Math.max(0, hostHeight / 2 - hudBottom));
                const bottom = Math.max(0, options?.bottomInset ?? 0);
                const width = hostSize?.width || size.width;
                const height = Math.max(1, hostHeight - top - bottom);
                transform.setContentSize(width, height);
                root.setPosition(0, (bottom - top) / 2, 0);
                if (onMainRoot) {
                    //主界面：与 Content 同级、排在 BottomNav 之前；底栏不用搬。
                    navigation.mountOverlay(root);
                } else {
                    root.setParent(host);
                    //大世界要盖住主城页里的地图/入口列/宝箱栏，但不能盖住顶部 HUD：
                    //新节点默认是最后一个（最上层），所以把 TopHud 提到最上层，关掉时还原。
                    if (hudNode) {
                        this.hudRestore = { node: hudNode, index: hudNode.getSiblingIndex() };
                        hudNode.setSiblingIndex(host.children.length - 1);
                    }
                }
            } else {
                transform.setContentSize(size.width, size.height);
                //四边对齐在 prefab 的 `cc.Widget` 上（flags=45 / ALWAYS），这里不再补组件。
                root.setParent(canvas);
                // 常驻 `Popup` 节点必须永远压在所有页面之上（Toast / LoadingPopup / 各类弹窗
                //全挂它下面）。世界页是后加的，默认拿到 Canvas 的最后一个兄弟序号，
                //正好把 Popup 盖住 —— 服务端回的 `CmdTips`（例如「章节尚未通关」）就弹不出来，
                //表现为「请求发了、服务端有提示、界面一片安静」（2026-10-26 反馈）。
                //插到 Popup 之前即可，不用改 Popup 自己的序号 —— 关页后顺序依旧正常。
                const popupRoot = canvas.getChildByName(POPUP_ROOT_NAME);
                if (popupRoot) root.setSiblingIndex(popupRoot.getSiblingIndex());
            }

            //在线 / 离线只认这一个判定：据点与基地仓库同时创建、同时缺席，
            //避免「基地走本地、据点走服务器」的半联机态。
            const online = owner !== null;
            const campRepository = online ? new BigMapCampRepository(new GameNetBigMapCampGateway(alive, scope), Date.now, scope) : undefined;
            const slgRepository = online ? new BigMapSlgRepository(
                new GameNetBigMapSlgGateway(alive, scope),
                config, () => Math.floor(Date.now() / 1000), undefined, scope,
            ) : undefined;
            const model = new BigMapModel({
                config,
                layout,
                //端上不再落盘：联机基地由服务端权威，离线 / 预览只保留会话内存档。
                storage: createMemoryBigMapStorage(),
                saveKey: BIGMAP_STATE_SLOT,
                //每次取实时值：玩家在冒险里推了一章，回到大世界立刻能看到新解锁的建筑。
                adventureChapter: () => this.readAdventureChapter(),
                //联机态顶栏数量从背包读（`SlgGameInfo` 没有余额字段）；
                //离线 / 预览态没有背包，Presenter 会退回内存状态里的资源值。
                itemCounts: () => readItemCounts(),
                now: () => Math.floor(Date.now() / 1000),
                rankProvider: owner ? new RemoteBigMapRankProvider(owner.roleId,
                    alive, undefined, scope) : new NpcBigMapRankProvider(config),
                campRepository,
                canRequestBattle: owner !== null,
                slgRepository,
                selfRoleId: owner?.roleId ?? '',
                scope,
            });

            const controller = new BigMapController(model, { context: this.context, campRepository, slgRepository, scope });
            //Graphics 在 onEnable 中初始化材质。准备期间保持节点激活，避免提前绘制
            //缓存空材质并在原生 UIModelProxy.activeSubModels 中崩溃；用透明度隐藏成品前的页面。
            const opacity = root.getComponent(UIOpacity);
            opacity.opacity = 0;
            const page = root.getComponent(BigMapPage);
            const navigationHeight = navigation?.isValid ? navigation.navBarHeight : 0;
            this.root = root;
            this.controller = controller;
            EventMgr.instance.on(BIGMAP_BATTLE_READY, this.onBattleReady, this);
            controller.start();
            this.onCloseCallback = options?.onClose ?? null;
            //基地写操作由 serverBaseReady 拦截；同步回包不应挡住世界浏览，更不能等到缺包超时才亮页。
            // `initialize()` 失败时不会 reject（`request` 内部把异常吞成 null），
            //所以只看 `.catch` 是收不到信号的 —— 必须看返回值。
            void controller.initialize().then((ok) => {
                if (ok || !alive() || !root.isValid) return;
                console.warn('[BigMapEntry] 基地信息同步失败：build / game / action 至少一项没回来，'
                    + '建造与升级会一直提示「正在同步基地信息」（先看上面有没有「SLG 请求被拦下」的告警）');
            }).catch((error: unknown) => {
                if (alive() && root.isValid) {
                    console.warn('[BigMapEntry] 基地信息同步失败', error);
                }
            });
            //冒险章节集合是登录后并行拉的，世界页可能开在它前面 —— 那会儿建筑解锁只能按
            //兜底的「第 1 章」算。回包到达后补一次刷新，否则通关了却建不了（2026-10-26 用户反馈）。
            if (!TerritoryChapterInfoRepository.instance.current) {
                void TerritoryChapterInfoRepository.instance.refresh().then(() => {
                    if (!alive() || !root.isValid) return;
                    this.controller?.refreshUnlockContext();
                });
            }
            await page.initialize(controller.snapshot, controller.resources, layout?.background ?? '', navigationHeight, async (pageScope) => {
                const role = readRoleRow();
                if (!role || pageScope.disposed) return null;
                const resolver = await HeadArt.loadHeadArtResolver(configs);
                if (pageScope.disposed) return null;
                return HeadArt.loadHeadFrame(toIdString(role.img), (name, root) => (
                    controller.resources.assets.load(spriteFramePath(root, name), SpriteFrame, { scope: pageScope })
                ), resolver);
            });
            if (scope.disposed || !root.isValid) {
                scope.dispose();
                return;
            }
            if (!this.isSaveOwnerCurrent(owner)) {
                this.close();
                return;
            }
            if (onMainRoot && navigation?.isValid) {
                //底栏留在 MainRoot：只在建造面板全屏盖住它时临时收起，关页 / 关面板恢复。
                this.navigationHost = navigation;
                page.setDockVisibilityListener(this.onDockVisibility);
            }
            opacity.opacity = 255;
        } catch (error) {
            if (this.sessionScope === scope) this.close();
            else scope.dispose();
            throw error;
        } finally {
            if (this.sessionScope === scope) this.opening = false;
        }
    }

    private onBattleReady({ battle, battleType }: IBigMapBattleReady): void {
        const controller = this.controller;
        const saveOwner = this.saveOwner;
        if (!controller || !saveOwner || !this.root?.isValid || !this.isSaveOwnerCurrent(saveOwner)) {
            controller?.cancelEnteringBattle();
            return;
        }
        try {
            const session = createZCBattleSession(this.context, {
                owner: controller.scope,
                params: { battle, slgBattleType: battleType, selfRoleId: saveOwner.roleId },
            });
            // 战场资源就绪前保留世界页，避免提前露出底下的主界面。
            this.stopBattleSwitch?.();
            this.stopBattleSwitch = ProcedureManager.onSwitchSettled(entered => {
                this.stopBattleSwitch?.();
                this.stopBattleSwitch = null;
                if (!this.isSaveOwnerCurrent(saveOwner)) return;
                if (entered) this.close();
                else controller.cancelEnteringBattle();
            });
            ProcedureManager.navigate(GameRoute.Battle, { battle, slgBattleType: battleType, session, selfRoleId: saveOwner.roleId });
        } catch (error) {
            this.stopBattleSwitch?.();
            this.stopBattleSwitch = null;
            controller.cancelEnteringBattle();
            console.error('[BigMapEntry] 战斗交接失败', error);
        }
    }

    /** 建造面板显隐：面板全屏盖住底栏时收起导航，收起面板 / 关页时按原状态恢复。 */
    private readonly onDockVisibility = (visible: boolean): void => {
        const host = this.navigationHost;
        if (!host?.isValid || !host.navBar?.isValid) return;
        if (visible) {
            if (this.navHiddenByPage) return;
            this.navHiddenByPage = true;
            this.navVisibleBeforeHide = host.navBar.active;
            host.setNavBarVisible(false);
            return;
        }
        this.restoreNavBar();
    };

    private restoreNavBar(): void {
        if (!this.navHiddenByPage) return;
        this.navHiddenByPage = false;
        const host = this.navigationHost;
        if (host?.isValid) host.setNavBarVisible(this.navVisibleBeforeHide);
    }

    close(): void {
        const scope = this.sessionScope;
        this.sessionScope = null;
        EventMgr.instance.offTarget(this);
        this.controller?.resources.sessionAssets.pauseWarmup?.();
        this.opening = false;
        this.restoreNavBar();
        this.navigationHost = null;
        this.stopBattleSwitch?.();
        this.stopBattleSwitch = null;
        this.controller?.dispose();
        scope?.dispose();
        if (this.root?.isValid) this.root.destroy();
        this.root = null;
        this.controller = null;
        this.saveOwner = null;
        const hud = this.hudRestore;
        this.hudRestore = null;
        if (hud && hud.node.isValid) hud.node.setSiblingIndex(hud.index);
        //关掉后通知宿主（主界面用它把底栏高亮切回真正的 tab）。
        const callback = this.onCloseCallback;
        this.onCloseCallback = null;
        callback?.();
    }

    /** 配置解析一次就够（12 张表 + 世界生成都挺贵），后续开关复用。 */
    private async ensureConfig(configs: ConfigService): Promise<IBigMapConfig> {
        if (!this.configCache) this.configCache = await loadBigMapConfig(configs);
        return this.configCache;
    }

    /**
     *策划布局：有就用，没有就 null（Presenter 那边回退种子生成）。
     *
     *结果缓存到会话结束：布局跟客户端版本一起发（`assets/resources/config/bigmap-maps/`），
     *不会在运行期变，不必每次开页面都读一遍。
     */
    private async ensureLayout(config: IBigMapConfig): Promise<IBigMapLayout | null> {
        if (this.layoutCache !== undefined) return this.layoutCache;
        this.layoutCache = await loadBigMapLayout(this.context.assets, config);
        return this.layoutCache;
    }

    /**
     *冒险进度（建筑 / 城池 / 野怪解锁的唯一依据）—— 服务端章节集合。
     *
     *真源是 `ChapterInfo.chapters`（`TerritoryChapterInfoRepository`）：`[1,2,3]` = 账号能进到第 3 章。
     *「能进第 N 章」与配置里的 `unlockChapter = N` 是同一口径（第 N 章的资源田 / 科技树…），
     *所以直接取集合里最大那一章。
     *
     *服务端快照还没到 / 任何异常都退回第 1 章，绝不让大世界因为读进度失败打不开。
     */
    private readAdventureChapter(): number {
        try {
            return (TerritoryChapterInfoRepository.instance.current?.chapters ?? [])
                .reduce((max, chapter) => Math.max(max, chapter), 1);
        } catch (error) {
            console.warn('[BigMapEntry] 读取冒险进度失败，按第 1 章处理', error);
            return 1;
        }
    }

    private readSaveOwner(): IBigMapSaveOwner | null {
        const role = readRoleRow();
        if (!role) return null;
        const roleId = toIdString(role.id).trim();
        const serverId = toIdString(role.selectServerId).trim();
        return roleId && serverId && roleId !== '0' && serverId !== '0' ? { roleId, serverId } : null;
    }

    private isSaveOwnerCurrent(owner: IBigMapSaveOwner | null): boolean {
        const current = this.readSaveOwner();
        return owner?.roleId === current?.roleId && owner?.serverId === current?.serverId;
    }

    /**
     *实例化页面宿主 prefab。
     *
     * 必须走 `AssetService` 而不是 `assetManager.loadBundle(BIGMAP_BUNDLE)`：bundle 的远程
     *url 与 version 只有 `CocosAssetService` 会从热更 manifest（`CocosBundleRegistry`）解析。
     *`bigmap` 在 manifest 里是 `onDemand`（`tools/hotupdate/build_hotupdate.mjs` 默认只把
     *`remoteRef` 设为 startup），热更后第一次进大世界时它必然是未加载状态 —— 只传 bundle
     *名会落到 Creator 构建期地址，拿到旧包或 404，且全程零报错。
     *
     *这里是 `bigmap` bundle 的首个加载点（页面与地图 prefab 都在里面），所以这一处的口径
     *决定了热更是否真正生效；代价只是把「建节点」从同步变成异步，调用点因此补了一次
     *`revision` 校验（见 `open()`）。
     */
    private async instantiatePageHost(): Promise<Node> {
        const prefab = await this.context.assets.load(BIGMAP_PAGE_HOST_PREFAB, Prefab, { bundle: BIGMAP_BUNDLE });
        return instantiate(prefab);
    }

    private findCanvas(): Node | null {
        const scene = director.getScene();
        if (!scene) return null;
        return scene.getChildByName('Canvas') ?? scene.children[0] ?? null;
    }
}
