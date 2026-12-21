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

const FIRST_SCREEN_FALLBACK_SECONDS = 8;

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

    @property({
        type: CCInteger,
        tooltip: '初始选中的 tab：0商店 1英雄 2角色 3冒险(主城) 4挑战 5联盟 6世界',
    })
    defaultTab = MainTab.Territory as number;

    focusCellId: { readonly chapterId: number; readonly cellId: number } | null = null;

    returnCamera: ITerritoryMapCamera | null = null;

    private readonly navItems: TabButton[] = [];

    private featureLocks: ReadonlyMap<number, FeatureLockState> = new Map();

    private readonly heldFeatureUnlocks = new Map<number, number>();

    private firstScreenReadyResolve!: () => void;
    private readonly firstScreenReady = new Promise<void>((resolve) => {
        this.firstScreenReadyResolve = resolve;
    });

    get whenFirstScreenReady(): Promise<void> {
        return this.firstScreenReady;
    }

    onLoad(): void {
        this.scheduleOnce(this.onFirstScreenFallback, FIRST_SCREEN_FALLBACK_SECONDS);

        this.navItems.length = 0;
        this.navItems.push(...this.navBar
            .getComponentsInChildren(TabButton)
            .slice()
            .sort((a, b) => a.node.position.x - b.node.position.x));

        for (const button of this.navItems) {
            const tab = button.tabType;
            this.syncTabEnabled(button);
            button.node.on(Button.EventType.CLICK, this.onTabButtonClick, this);
        }
    }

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
        if (this.isUnlockHeld(tab)) return;
        if (isMainTabLocked(tab) && lock?.locked !== false) return;
        EventMgr.instance.emit(MainTabEvent.Select, { tab });
    }

    renderFeatureLocks(locks: ReadonlyMap<number, FeatureLockState>): void {
        this.featureLocks = locks;
        for (const button of this.navItems) this.syncTabEnabled(button);
    }

    holdFeatureUnlock(tab: MainTab): void {
        const count = this.heldFeatureUnlocks.get(tab) ?? 0;
        this.heldFeatureUnlocks.set(tab, count + 1);
        this.syncTabEnabledOf(tab);
    }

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

    protected start(): void {
        this.hoistRedDotsAboveTabs();
        for (const button of this.navItems) {
            button.bindRedDotExpr(mainTabItem(button.tabType)?.rdExpr);
        }
    }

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

    switchToRoleMain(): void {
        void this.switchTab(MainTab.Role);
    }

    switchToTab(index: number): void {
        void this.switchTab(index);
    }

    mountPage(page: Node): void {
        page.setParent(this.content);
        page.setPosition(Vec3.ZERO);
    }

    get navBarHeight(): number {
        return this.navBarTransform.height;
    }

    mountOverlay(node: Node): void {
        node.setParent(this.node);
        if (this.navBar?.isValid && this.navBar.parent === this.node) {
            node.setSiblingIndex(this.navBar.getSiblingIndex());
        }
    }

    setNavBarVisible(visible: boolean): void {
        if (!this.navBar?.isValid || this.navBar.active === visible) return;
        this.navBar.active = visible;
    }

    renderNav(active: number): void {
        for (const item of this.navItems) {
            this.renderNavItem(item, item.tabType, item.tabType === active);
        }
    }

    getGuideTabNode(tab: MainTab): Node | null {
        return this.navItems.find(item => item.tabType === tab)?.node ?? null;
    }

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
