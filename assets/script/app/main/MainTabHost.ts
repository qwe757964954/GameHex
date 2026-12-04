import {
    _decorator,
    CCInteger,
    Button,
    Component,
    Node,
    UITransform,
    Vec3,
    Widget,
} from 'cc';
import { TabButton } from '../common/TabButton';
import { mainTabItem } from './MainTabItems';
import { isMainTabLocked, MainTab } from './MainTabModel';
import { MainTabEvent } from './MainTabEvents';
import { EventMgr } from '../../framework/event/EventMgr';
export { MainTab } from './MainTabModel';

const { ccclass, property } = _decorator;

/** 兜底：首屏 ready 信号丢失（章节加载失败等）时，最多等待此时长后强制结束，避免 onPreload 永久卡死。 */
const FIRST_SCREEN_FALLBACK_SECONDS = 8;

/** 底栏红点层：挂在 `BottomNav` 的最后一位，保证红点画在七格页签之上。 */
const RED_DOT_LAYER_NAME = 'RedDotLayer';

/** 底栏借用句柄：覆盖页（世界页）把底栏挂进自己的页面时使用。 */
export interface IMainNavBarBorrow {
    /** 底栏节点：挂到哪里、什么时候还原由借用方决定。 */
    readonly node: Node;
    /** 底栏高度（Inspector 绑定的 `UITransform`）。 */
    readonly height: number;
    /** 恢复底栏自己的贴底布局；幂等，重复调用只生效一次。 */
    readonly release: () => void;
}

/** 主界面节点宿主；导航决策与资源归属由 MainTabController 管理。 */
@ccclass('MainTabHost')
export class MainTabHost extends Component {
    @property({ type: Node, tooltip: 'BottomNav：底部七格导航容器' })
    navBar: Node = null!;

    @property({ type: Widget, tooltip: 'BottomNav 的 Widget：借给覆盖页时停用，归还时恢复' })
    private navBarWidget: Widget = null!;

    @property({ type: UITransform, tooltip: 'BottomNav 的 UITransform：提供底栏高度' })
    private navBarTransform: UITransform = null!;

    @property({ type: Node, tooltip: 'Content：页面容器，切 tab 时把子页实例挂到这里' })
    content: Node = null!;

    // 必须 CCInteger：Cocos 3.8 的 @property 不认裸 Number，prefab 每次都 warn。
    @property({
        type: CCInteger,
        tooltip: '初始选中的 tab：0商店 1英雄 2角色 3领地(主城) 4挑战 5联盟 6世界',
    })
    defaultTab = MainTab.Territory as number;

    /**
     * 领地页「回来先看这格」的一次性口令；取走即置 null，避免下次切 tab 又把相机拽回去。
     */
    focusCellId: { readonly chapterId: number; readonly cellId: number } | null = null;

    /** 七格视图，按 x 从左到右排好。 */
    private readonly navItems: TabButton[] = [];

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
            const type = button.tabType;
            // 未开放的格子（挑战）保持可见但压暗 + 挂锁；事件照派发，由 controller 拦下不切页。
            button.setEnabled(!isMainTabLocked(type));
            button.node.on(Button.EventType.CLICK, () => {
                EventMgr.instance.emit(MainTabEvent.Select, { tab: type });
            });
        }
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
        let layer = this.navBar.getChildByName(RED_DOT_LAYER_NAME);
        if (!layer) {
            layer = new Node(RED_DOT_LAYER_NAME);
            layer.layer = this.navBar.layer;
            layer.addComponent(UITransform);
            layer.setParent(this.navBar);
        }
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
     * 借出底栏给覆盖页：先停用贴底 `Widget`，否则借用方算好的位置会被它对齐回去。
     * 覆盖页关闭时调用返回句柄的 `release`（幂等）。
     */
    borrowNavBar(): IMainNavBarBorrow {
        const widget = this.navBarWidget;
        const enabled = widget.enabled;
        widget.enabled = false;
        let released = false;
        return {
            node: this.navBar,
            height: this.navBarTransform.height,
            release: () => {
                if (released) return;
                released = true;
                if (widget.isValid) widget.enabled = enabled;
            },
        };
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
