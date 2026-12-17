import {
    _decorator, Component, Label, Node, type SpriteFrame, Widget,
} from 'cc';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { EventMgr } from '../../framework/event/EventMgr';
import { FW } from '../../framework/FW';
import { RoleEvent, RoleIntent } from './RoleEvents';
import { RoleBagKind, type IRoleDecomposeResult, type IRoleGemEntry, type IRoleBagEntry, type RoleBagTabId } from './RoleTypes';
import { ItemInfoPage } from '../itemdetail/ItemInfoPage';
import { roleRepository } from './RoleRepository';
import { loadRoleBagIcon, loadRoleQualityFrame } from './RoleArtLoader';
import { bagCountText, bagRankText } from './RoleTable';
import { ROLE_TEXTS } from './RoleTexts';
import { RoleBagItem } from './RoleBagItem';
import { NetRequestStatus } from '../net/RequestGuard';

const { ccclass, property } = _decorator;

/**
 * 背包列表面板（挂 Role.prefab 内的 `BagPanel` 节点，全屏覆盖在角色主界面上）。
 *
 * 三个页签共用本面板：{@link show} 传 tab id，按 tab 取数、预加载图、重铺列表。
 * 装备分解走独立弹窗 `EquipDecomposePopup`，本面板只负责回包后的列表刷新与提示。
 *
 * ## 列表：工程 `VirtualScrollView`（网格模式）
 *
 * 6 列网格（`gridCount=6`，格 96×96、横间距 22、行间距 15）由 Inspector 配置，**代码不覆盖**（项目约定：配置只在 prefab 一处）。
 * 本类只挂 `renderItemFn` / `onItemClickFn` 两个回调 + 喂 `refreshList(实际条目数)`。
 *
 * ⚠️ 两条时序（技能 §20.3）：
 *   ① 图必须先 `await` 完再 `refresh`（`renderItemFn` 同步，现加载会闪上一格图）；
 *   ② 回调里按 `index` **现取** `this.entries[index]`，不闭包捕获入参。
 */
@ccclass('RoleBagPanel')
export class RoleBagPanel extends Component {
    // ⚠️ 同 RolePage：prefab 里这个引用存的是【节点】，声明一律 `Node`，
    //    组件在 onLoad 里 getComponent 现取并缓存（声明成组件类型会拿到 cc.Node，运行时静默失效）。
    @property({ type: Node, tooltip: 'Grid：背包网格节点（其上挂 VirtualScrollView，gridCount=6）' })
    grid: Node = null;

    @property({ type: Node, tooltip: 'EmptyTip：空背包提示（无条目时显示）' })
    emptyTip: Node = null;

    /** 缓存：Grid 节点上的虚拟列表。 */
    private list: VirtualScrollView = null;

    /** 缓存：BagPanel 的 Widget（上下双向拉伸，改 top 即可整体上探）。 */
    private panelWidget: Widget = null!;
    /** Widget 的设计稿 top（切回宝石页签时还原）。 */
    private panelTopBase = 0;
    /** 当前顶部多占的高度（0 = 设计稿布局）。 */
    private topExtra = 0;

    /** 缓存：EmptyTip 上的 Label（空态文案随页签变化）。 */
    private emptyTipLabel: Label = null!;

    /** 当前展示条目（已排序）。 */
    private entries: IRoleBagEntry[] = [];
    /** 与 entries 同序的物品图标。 */
    private iconFrames: Array<SpriteFrameLike> = [];
    /** 品质 → 品质框（本面板缓存，只 8 种）。 */
    private readonly qualityFrames = new Map<number, SpriteFrameLike>();
    /** 每趟异步铺列表递增，丢弃过期结果。 */
    private revision = 0;
    /** {@link ensureInit} 是否跑过（幂等标记）。 */
    private inited = false;

    /** 当前页签。 */
    private tab: RoleBagTabId = 1;

    // ============================================================
    // 生命周期
    // ============================================================

    protected onLoad(): void {
        this.ensureInit();
    }

    /**
     * 拿组件 + 接列表回调（幂等）。
     *
     * ⚠️ 不能只放在 {@link onLoad}：宿主节点若初始是非激活的，引擎要等第一次激活才调 `onLoad`
     * ⇒ 「组件缓存 + 两个列表回调」全都挂不上，而**一个字都不报**（列表一片空白）。
     * {@link show} 开头先调一次兜住。
     */
    private ensureInit(): void {
        if (this.inited) return;
        this.inited = true;

        // prefab 已绑好，不判空：绑错应当场抛出来，而不是静默留个死界面。
        this.list = this.grid.getComponent(VirtualScrollView);
        this.panelWidget = this.node.getComponent(Widget);
        this.panelTopBase = this.panelWidget.top;
        this.emptyTipLabel = this.emptyTip.getComponent(Label);

        // 两个回调只接一次（技能 §20.7：放 onOpen 会随每次打开重复叠加）。
        this.list.renderItemFn = (node: Node, index: number) => this.renderItem(node, index);
        this.list.onItemClickFn = (_node: Node, index: number) => this.onItemClick(index);
    }

    // ============================================================
    // 对外
    // ============================================================

    /** 切换页签并铺列表（列表区**常驻**在角色页下半屏，不是弹层）。 */
    async show(tab: RoleBagTabId, gemEquipId = 0): Promise<void> {
        this.ensureInit(); // 宿主可能还没激活过 ⇒ onLoad 没跑，这里兜住
        this.tab = tab;

        const entries = roleRepository.bagEntries(tab);
        const filtered = tab === 1 && gemEquipId
            ? entries.filter(entry => (entry as IRoleGemEntry).equipId === gemEquipId)
            : entries;

        await this.present(filtered, ROLE_TEXTS.equipEmpty);
        // 顶部宝石功能行显隐会改面板高度；这里再同步一次视口，兜住 Widget 对齐晚于列表刷新的时序。
        this.list.refreshViewportSize();
    }

    /**
     * 顶部宝石功能行隐藏后，让列表区整体上探、占满空出来的高度（底边仍贴页签栏）。
     *
     * 只改 `Widget.top`：BagPanel 是上下双向拉伸，上边一收高度自动补到下方，
     * `Viewport` 再跟着铺满，不用手写尺寸。
     * 视口高度变了要让虚拟列表重新量一次，否则可见行数与滚动边界还按旧高度算
     * （`_viewportSize` 只在 `start()` 里取一次）。
     *
     * @param extra 顶部空出的高度（0 = 还原设计稿布局）
     */
    setTopExtra(extra: number): void {
        this.ensureInit();
        if (extra === this.topExtra) return;
        this.topExtra = extra;
        this.panelWidget.top = this.panelTopBase - extra;
        this.panelWidget.updateAlignment();
        this.list.refreshViewportSize();
    }

    /** 装备分解弹窗回包：刷新背包列表并提示失败 / 无奖励。 */
    async finishDecompose(result: IRoleDecomposeResult): Promise<void> {
        if (!this.isValid) return;
        if (result.status !== NetRequestStatus.Ok) {
            FW.showTip(ROLE_TEXTS.decomposeFailed);
            return;
        }
        if (result.rewards.length === 0) FW.showTip(ROLE_TEXTS.decomposeDone);
        await this.show(this.tab);
        EventMgr.instance.emit(RoleEvent.EquipChanged);
    }

    /**
     * 清空列表（角色页关闭时调，或切换页签前重置）。
     *
     * ⚠️ **不隐藏节点**：列表区是角色页下半屏的一部分，藏了会出现「下半屏空白」。
     * 页面整体关闭时随宿主节点一起隐藏即可。
     */
    hide(): void {
        this.ensureInit();
        this.revision += 1;
        this.entries = [];
        this.iconFrames = [];
        this.list.refreshList(0);
    }

    // ============================================================
    // 内部：铺列表
    // ============================================================

    /** 预加载图 + 铺列表。 */
    private async present(entries: IRoleBagEntry[], emptyText: string): Promise<boolean> {
        const rev = (this.revision += 1);
        this.entries = entries;

        // 预加载物品图标（先 await 完，再 refresh —— renderItemFn 同步）。
        const icons = await Promise.all(entries.map((e) => loadRoleBagIcon(e)));
        if (rev !== this.revision) return false;
        this.iconFrames = icons;

        // 预加载本页出现的品质框（去重，含空槽用的 1 号中性框）。
        const qualities = Array.from(new Set([1, ...entries.map((e) => e.quality)]));
        await Promise.all(qualities.map(async (q) => {
            this.qualityFrames.set(q, await loadRoleQualityFrame(q));
        }));
        if (rev !== this.revision) return false;

        // 按实际物品数量刷新列表（对齐老端 TabGem / TabRoleEquip / TabRoleItem，有多少显示多少，不额外补空白框）。
        this.list.refreshList(this.entries.length);
        this.list.scrollToTop(false);
        this.emptyTipLabel.string = emptyText;
        this.emptyTip.active = this.entries.length === 0;
        return true;
    }

    /** 铺一格（图标 / 品质框 / 数量 / 品阶 / 标记全部无条件写）。 */
    private renderItem(node: Node, index: number): void {
        const item = node.getComponent(RoleBagItem);
        if (!item) return;

        const entry = this.entries[index];
        if (!entry) {
            node.active = false;
            return;
        }

        const gem = entry.kind === RoleBagKind.Gem ? entry as IRoleGemEntry : null;
        item.render(
            this.qualityFrames.get(entry.quality) ?? null,
            this.iconFrames[index] ?? null,
            {
                selected: false,
                equipped: entry.equipped,
                upMark: entry.upMark,
                redDot: false,
                masked: gem?.masked ?? false,
                checked: false,
            },
            bagCountText(entry),
            bagRankText(entry),
        );
    }

    /**
     * 点一格：
     * · 道具 → 通用物品详情；装备与宝石走角色操作。
     */
    private onItemClick(index: number): void {
        const entry = this.entries[index];
        if (!entry) return;
        if (entry.kind === RoleBagKind.Gem) {
            EventMgr.instance.emit(RoleEvent.Intent, { kind: RoleIntent.Gem, id: (entry as IRoleGemEntry).gemId });
            return;
        }
        if (entry.kind === RoleBagKind.Equip) {
            if (entry.uniqueId) EventMgr.instance.emit(RoleEvent.Intent, { kind: RoleIntent.Equip, id: entry.uniqueId });
            return;
        }
        void ItemInfoPage.open({
            userData: { resId: entry.resId, number: entry.count },
            allowMultiple: true,
        });
    }
}

type SpriteFrameLike = SpriteFrame | null;