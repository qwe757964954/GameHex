import {
    _decorator,
    Button,
    CCInteger,
    Component,
    Node,
    UIOpacity,
    UITransform,
    Vec3,
} from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { FW } from '../../framework/FW';
import { TabButton } from '../common/TabButton';
import type { FeatureLockState } from './FeatureUnlock';
import type { ITerritoryMapCamera } from '../territory/model/TerritoryMapZoom';
import { FEATURE_LOCKED_TIP } from './MainFeatureKeys';
import { MainTabEvent } from './MainTabEvents';
import { mainTabItem } from './MainTabItems';
import { isMainTabLocked, MainTab } from './MainTabModel';
export { isMainTabLocked, MainTab, mainTabFeatureUrl } from './MainTabModel';

const { ccclass, property } = _decorator;

/** 兜底：首屏 ready 信号丢失（章节加载失败等）时，最多等待此时长后强制结束，避免 onPreload 永久卡死。 */
const FIRST_SCREEN_FALLBACK_SECONDS = 8;

/** 主界面节点宿主；导航决策与资源归属由 MainTabController 管理。 */
@ccclass('MainTabHost')
export class MainTabHost extends Component {
    @property({ type: Node, tooltip: 'BottomNav：底部七格导航容器' })
    navBar: Node = null!;

    @property({ type: Node, tooltip: 'BottomNav/RedDotLayer：红点置顶容器' })
    redDotLayer: Node = null!;

    @property({ type: UITransform, tooltip: 'BottomNav 的 UITransform：提供底栏高度' })
    private navBarTransform: UITransform = null!;

    @property({ type: UIOpacity, tooltip: 'BottomNav 的 UIOpacity：进战斗过场推出淡出' })
    navBarOpacity: UIOpacity = null!;

    @property({ type: TabButton, tooltip: 'BottomNav/Hero：英雄页签（过场及飞入奖励定位）' })
    heroTabButton: TabButton = null!;

    @property({ type: Node, tooltip: 'Content：页面容器，切 tab 时把子页实例挂到这里' })
    content: Node = null!;

    // 必须 CCInteger：Cocos 3.8 的 @property 不认裸 Number，prefab 每次都 warn。
    @property({
        type: CCInteger,
        tooltip: '初始选中的 tab：0商店 1英雄 2角色 3冒险(主城) 4挑战 5联盟 6世界',
    })
    defaultTab = MainTab.Territory as number;

    /**
     * 领地页「回来先看这格」的一次性口令；取走即置 null，避免下次切 tab 又把相机拽回去。
     */
    focusCellId: { readonly chapterId: number; readonly cellId: number } | null = null;

    /**
     * 领地战斗返回时要恢复的相机位置（章节 + 倍率 + 滚动偏移）；与 {@link focusCellId}
     * 同一套口令：取走即置 null，只在回城那一次有效。
     */
    returnCamera: ITerritoryMapCamera | null = null;

    /** 七格视图，按 x 从左到右排好。 */
    private readonly navItems: TabButton[] = [];

    /** `open` 表算出的底栏锁态（页签 → 锁 / 提示）；空 = 表还没到，回落静态名单。 */
    private featureLocks: ReadonlyMap<number, FeatureLockState> = new Map();

    /**
     * 解锁弹窗演示期间「按住不放」的页签（tab → 持有计数）。
     * 功能数据已经解锁，但底栏要等图标飞到目标图标那一拍才放行：之前继续按锁着渲染（置灰 + 挂锁），
     * 放行时 `TabButton.setEnabled(true)` 才会播「置灰变亮 + 锁抖动消失」（≤0.5s）。
     */
    private readonly heldFeatureUnlocks = new Map<number, number>();

    /**
     * 首屏（默认页）真实渲染就绪的 Promise：MainRoot 在登录预加载阶段提前挂载、在登录图下完成渲染后 resolve。
     * ProcedureMain 在 onPreload 等待它，确保登录图移除时下面已是完整主城。
     */
    private firstScreenReadyResolve!: () => void;
    private readonly firstScreenReady = new Promise<void>((resolve) => {
        this.firstScreenReadyResolve = resolve;
    });

    /** 首屏真实渲染就绪的等待（ProcedureMain 在登录预加载挂载后 await）。 */
    get whenFirstScreenReady(): Promise<void> {
        return this.firstScreenReady;
    }

    onLoad(): void {
        // 兜底：首屏 ready 信号丢失时强制结束等待，避免登录预加载永久卡死。
        this.scheduleOnce(this.onFirstScreenFallback, FIRST_SCREEN_FALLBACK_SECONDS);

        this.navItems.length = 0;
        this.navItems.push(...this.navBar
            .getComponentsInChildren(TabButton)
            .slice()
            .sort((a, b) => a.node.position.x - b.node.position.x));

        for (const button of this.navItems) {
            const tab = button.tabType;
            // 未开放的格子保持可见但压暗 + 挂锁；点击照接，锁格弹提示、不派发切页。
            // 走统一同步：若启动前已按住解锁目标（等弹窗飞行），这里也不能提前点亮。
            this.syncTabEnabled(button);
            button.node.on(Button.EventType.CLICK, this.onTabButtonClick, this);
        }
    }

    /**
     * 底栏点击：锁着的格子**不派发切页**，改弹「解锁条件」提示。
     *
     * 为什么绑 `node` 而不走 `TabButton.bindSelect`：后者在禁用态直接 return，
     * 锁格点了会毫无反应 —— 玩家只会以为界面卡了。
     */
    private onTabButtonClick(button?: Button): void {
        const node = button?.node;
        if (!node) return;
        const item = this.navItems.find(entry => entry.node === node);
        if (item) this.onTabClicked(item.tabType);
    }

    private onTabClicked(tab: number): void {
        if (tab < 0) return;
        const lock = this.featureLocks.get(tab);
        if (lock?.locked) {
            FW.showTip(lock.tip || FEATURE_LOCKED_TIP);
            return;
        }
        // 解锁动画还没落地（弹窗飞行中）先按住：此时实际锁已开，但不切页也不弹锁提示。
        if (this.isUnlockHeld(tab)) return;
        // 静态名单锁着、表明确放开（联盟第 30 关）⇒ 放行；其余静态锁直接吞掉。
        if (isMainTabLocked(tab) && lock?.locked !== false) return;
        EventMgr.instance.emit(MainTabEvent.Select, { tab });
    }

    /**
     * `open` 表算出的底栏锁态（组合层读表后灌进来）。
     * 表没到 / 某格没配 ⇒ 回落静态名单 `isMainTabLocked`，不做「全放开」的乐观假设。
     */
    renderFeatureLocks(locks: ReadonlyMap<number, FeatureLockState>): void {
        this.featureLocks = locks;
        for (const button of this.navItems) this.syncTabEnabled(button);
    }

    /**
     * 解锁弹窗要播了：把目标页签先按「锁着」按住（置灰 + 挂锁保持显示），
     * 等图标飞到该页签图标中心后再 `releaseFeatureUnlock(tab)` 放行点亮。
     * 多个弹窗同拍解锁时按计数持有，全部落地才点亮。
     */
    holdFeatureUnlock(tab: MainTab): void {
        const count = this.heldFeatureUnlocks.get(tab) ?? 0;
        this.heldFeatureUnlocks.set(tab, count + 1);
        this.syncTabEnabledOf(tab);
    }

    /** 图标落到该页签：松开按住，底栏置灰图标变亮并触发锁抖动消失（≤0.5s）。 */
    releaseFeatureUnlock(tab: MainTab): void {
        const count = this.heldFeatureUnlocks.get(tab) ?? 0;
        if (count <= 0) return;
        if (count === 1) this.heldFeatureUnlocks.delete(tab);
        else this.heldFeatureUnlocks.set(tab, count - 1);
        this.syncTabEnabledOf(tab);
    }

    private isUnlockHeld(tab: number): boolean {
        return (this.heldFeatureUnlocks.get(tab) ?? 0) > 0;
    }

    /** 视图上的启用态：表锁着 **或** 解锁动画还没落地（held）都按锁着渲染。 */
    private syncTabEnabled(button: TabButton): void {
        button.setEnabled(!this.isTabLocked(button.tabType) && !this.isUnlockHeld(button.tabType));
    }

    private syncTabEnabledOf(tab: number): void {
        const button = this.navItems.find(item => item.tabType === tab);
        if (button) this.syncTabEnabled(button);
    }

    private isTabLocked(tab: number): boolean {
        const lock = this.featureLocks.get(tab);
        return lock ? lock.locked : isMainTabLocked(tab);
    }

    /**
     * 红点绑定放 start：MainTabHost.onLoad 早于子节点 RedDot.onLoad，
     * 表达式首帧 >0 时会写进未初始化的组件（iconTransform 还是 undefined）。
     */
    protected start(): void {
        this.hoistRedDotsAboveTabs();
        for (const button of this.navItems) {
            button.bindRedDotExpr(mainTabItem(button.tabType)?.rdExpr);
        }
    }

    /**
     * 把七格红点搬到页签之上的 RedDotLayer：页签按兄弟序绘制，右邻格选中时金色底板会盖掉左邻探出的红点。
     * setParent(layer, true) 保留世界坐标，TabButton / RdExprBinding 持有组件引用不受影响；本层须排最后。
     */
    private hoistRedDotsAboveTabs(): void {
        const layer = this.redDotLayer;
        if (!layer?.isValid) return;
        layer.setSiblingIndex(this.navBar.children.length - 1);
        for (const button of this.navItems) {
            const dot = button.redDot;
            if (!dot?.isValid) continue;
            if (dot.node.parent !== layer) dot.node.setParent(layer, true);
        }
    }

    /** 首屏 ready 超时的兜底：直接 resolve，避免登录预加载永久卡死。 */
    private onFirstScreenFallback = (): void => {
        this.firstScreenReadyResolve();
    };

    switchTab(index: number): void {
        EventMgr.instance.emit(MainTabEvent.Select, { tab: index, source: 'route' });
    }

    activateBackgroundWarmup(): void {
        EventMgr.instance.emit(MainTabEvent.Warmup);
    }

    resolveFirstScreen(): void { this.scheduleOnce(() => this.firstScreenReadyResolve(), 0); }

    onDestroy(): void {
        this.firstScreenReadyResolve();
    }

    /**
     * 供外部（入口列）切到角色主界面：角色已是主界面 tab 页，不能再走弹窗；
     * 未开放的格子仍由 controller 拦下，页面与选中态不变。
     */
    switchToRoleMain(): void {
        // 角色主界面是第 2 格。
        void this.switchTab(MainTab.Role);
    }

    /**
     * 供外部（跳转路由）按 tab 下标切页；未开放 / 加载失败时保留原页与选中态。
     */
    switchToTab(index: number): void {
        void this.switchTab(index);
    }

    mountPage(page: Node): void {
        page.setParent(this.content);
        page.setPosition(Vec3.ZERO);
    }

    /** 底栏高度：覆盖页（世界页）开页前就要按它让出底部区域。 */
    get navBarHeight(): number {
        return this.navBarTransform.height;
    }

    /**
     * 挂一层覆盖页到主界面、排在 `BottomNav` 之前。
     *
     * 覆盖页与 `Content` 同级、底栏之下：地图铺满整屏，七格导航仍然压在最上层；
     * 页面里需要盖住导航的部件（如建造面板）由页面自己按显隐协调，不再搬动底栏节点。
     */
    mountOverlay(node: Node): void {
        node.setParent(this.node);
        if (this.navBar?.isValid && this.navBar.parent === this.node) {
            node.setSiblingIndex(this.navBar.getSiblingIndex());
        }
    }

    /** 覆盖页全屏部件盖住底栏时临时收起；只切显隐，父节点与 Widget 都不动。 */
    setNavBarVisible(visible: boolean): void {
        if (!this.navBar?.isValid || this.navBar.active === visible) return;
        this.navBar.active = visible;
    }

    /** 刷新七格名称与红点表达式；未配置类型的格子隐藏，图标由实例自身绑定。 */
    renderNav(active: number): void {
        for (const item of this.navItems) {
            this.renderNavItem(item, item.tabType, item.tabType === active);
        }
    }

    getGuideTabNode(tab: MainTab): Node | null {
        return this.navItems.find(item => item.tabType === tab)?.node ?? null;
    }

    /**
     * 目标页签的**图标节点**（`TabButton.icon.node`）：解锁弹窗飞行终点要落在这个图标中心，
     * 不能用页签根节点（根节点在图标上方 ~28px，落过去会压在图标/文字之间）。
     */
    getGuideTabIconNode(tab: MainTab): Node | null {
        const item = this.navItems.find(entry => entry.tabType === tab);
        if (!item) return null;
        return item.icon?.isValid ? item.icon.node : item.node;
    }

    get heroTab(): TabButton | null {
        if (this.heroTabButton?.isValid) return this.heroTabButton;
        return this.navItems.find(item => item?.isValid && item.tabType === MainTab.Hero) ?? null;
    }

    get hudTerritoryRefs(): {
        readonly navBar: Node | null;
        readonly navBarOpacity: UIOpacity | null;
        readonly rewardFxRoot: Node | null;
        readonly heroTab: TabButton | null;
    } {
        return {
            navBar: this.navBar,
            navBarOpacity: this.navBarOpacity,
            rewardFxRoot: this.node,
            heroTab: this.heroTab,
        };
    }

    private renderNavItem(item: TabButton, type: number, selected: boolean): void {
        const entry = mainTabItem(type);
        if (!entry) {
            item.node.active = false;
            return;
        }
        item.node.active = true;
        item.setLabel(entry.name);
        item.setSelected(selected);
    }
}
