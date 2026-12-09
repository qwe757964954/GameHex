import { _decorator, Button, Color, Graphics, Node, Sprite, SpriteFrame } from 'cc';
import { PopupBase } from '../../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../../vscrollview/VScrollView';
import { HeadArt } from '../../HeadArt';
import { createIconLoader } from '../../common/SpriteFrameCache';
import {
    buildDamageStatsColumns,
    damageValueOf,
    enemyOwnersOf,
    type IZCDamageStatsSeats,
    type IZCDamageStatsUnit,
    ZCDamageStatsMetric,
} from '../model/ZCDamageStats';
import type { ZCOwner } from '../model/ZCMapConfig';
import { RunAwayUnitItem } from './RunAwayUnitItem';
import { ZC_EFFECT_COLORS } from '../view/ZCTheme';

const { ccclass, property } = _decorator;

/**
 * 敌方头像栏的版面：单个头像边长与间距。
 *
 * 栏位在「我方 / 敌方」那条标题带里（`EnemySeats`，右沿 = 敌方列右沿 249，宽 151）——
 * 三颗 40 + 两道 8 = 136，右对齐后正好不压到「敌方」二字（标头占 18~98）。
 * 选中标记画在头像内侧（白框），不额外占竖向空间：标题带上下只有 1~9px 余量。
 */
const SEAT_CHIP_SIZE = 40;
const SEAT_CHIP_GAP = 8;
/** 选中框的线宽（贴在 40×40 头部外侧的内缩 1px 矩形）。*/
const SEAT_RING_WIDTH = 2;

/** 未选中的头像压暗（选中 = 原色）。没有第二套美术，靠明暗 + 白框表达选中。*/
function seatIdleColor(): Color {
    return ZC_EFFECT_COLORS.idleSeat;
}

export interface GameRunAwayOptions {
    /** 本局逐单位（卡）统计，由运行期控制器组装；弹窗自己按我方 / 敌方分栏。*/
    readonly units?: readonly IZCDamageStatsUnit[];
    /**
     * 席位上下文（本局席位 + 名字 / 头像档案）。
     *
     * 有它才启用敌方头像槽、才把敌方列收成「当前选中的那一方」；缺省 ⇒ 头像槽整组收起，
     * 敌方列退回「全部敌方合并」的老口径（结算期老调用方 / 本地局）。
     */
    readonly seats?: IZCDamageStatsSeats;
}

/**
 * 战斗统计弹窗（蓝湖「统计伤害」，542×542 居中；设计节点 720×1610 → 游戏 720×1280）。
 *
 * 两个页签共用同一份数据：伤害统计 / 承伤统计；每列一个纵向虚拟列表，
 * 行 = 单位（卡），进度条 = **本行数值 ÷ 本列合计**（占全队总量的占比，不是「列内第一满格」）。
 * 点击面板外空白关闭。
 *
 * 与旧版「逐玩家 4 行」的区别：行数不再固定，列表可以上下滑动；因此不在这里缓存
 * 行组件或按玩家下标取数，所有渲染都走 `VirtualScrollView.renderItemFn(node, index)`。
 *
 * 2026-11-24 三条改动（都在这一个弹窗里）：
 * 1. **初始顺序 = 阵容序**：数据源已把各席位卡组里还没出伤害的卡按 0 补齐并带 `deckOrder`，
 *    排序口径 `compareDamageStatsRows` 是「数值降序 → 阵容序」，开局全 0 自然落到阵容序；
 *    一旦有数据就按数值降序（不需要额外的阶段开关）。
 * 2. **敌方只显示选中的一方**：`EnemySeats` 头像栏点谁就只看谁，默认选席位序最小的敌方。
 * 3. **头像栏右对齐**：最后一个敌方贴右沿，席位少的局也不会飘在中间。
 *
 * 2026-12-03：头像槽与选中白框改由 prefab 预挂载（3 个固定槽 + 1 个白框），
 * 代码只做启用、排位、换图，不在运行时建 UI 节点；品级底框也改为 prefab 的
 * `qualityFrames` 直接绑 4 张 pzk 原图，不再按名异步加载。
 */
@ccclass('GameRunAway')
export class GameRunAway extends PopupBase {
    static prefabPath = 'ui/GameRunAway';

    /**
     * 不播统一离场过渡（与 `ZCSettlementPage` 同一条口径，见 `PopupBase.motionEnabled`）。
     *
     * 离场过渡会把节点寿命延长 0.16s，而 `_internalClose` 同步 dispose 资源作用域，
     * 头像 / 图标在 `EVENT_AFTER_DRAW` 就被销毁 ⇒ 淡出期间每帧崩
     * `frame should not be invalid, it may have been released`。
     */
    motionEnabled = false;

    @property({ type: VirtualScrollView, tooltip: 'OwnList：我方单位虚拟列表（纵向）' })
    ownList: VirtualScrollView = null!;

    @property({ type: VirtualScrollView, tooltip: 'EnemyList：敌方单位虚拟列表（纵向）' })
    enemyList: VirtualScrollView = null!;

    @property({ type: Node, tooltip: 'EnemySeats：敌方席位头像栏容器（右对齐，内部预挂 3 个席位槽 + 1 个选中白框）' })
    enemySeats: Node | null = null;

    @property({ type: [Node], tooltip: 'EnemySeats/Seat0..2：敌方席位头像槽（按席位序启用前 N 个，右对齐）' })
    seatChips: Node[] = [];

    @property({ type: Node, tooltip: 'EnemySeats/SeatRing：选中席位的白框（跟随选中槽）' })
    seatRing: Node | null = null;

    /**
     * 品级底框（4 张固定图，prefab 直接绑 SpriteFrame）：索引 = rarity - 1。
     *
     * 顺序固定为 rarity 1→4：pzk_03 / pzk_04 / pzk_02 / pzk_01；缺图时行内退回
     * `RunAwayUnitItem` 的默认紫底，不再运行时按名加载。
     */
    @property({
        type: [SpriteFrame],
        tooltip: '品级底框：按 rarity 1..4 顺序绑 pzk_03 / 04 / 02 / 01',
    })
    qualityFrames: SpriteFrame[] = [];

    @property({ type: Button, tooltip: 'DamageTab：伤害统计页签' })
    damageTab: Button = null!;

    @property({ type: Button, tooltip: 'TakenTab：承伤统计页签' })
    takenTab: Button = null!;

    @property({ type: Sprite, tooltip: 'DamageTabBg：伤害页签底板' })
    damageTabBg: Sprite = null!;

    @property({ type: Sprite, tooltip: 'TakenTabBg：承伤页签底板' })
    takenTabBg: Sprite = null!;

    private units: readonly IZCDamageStatsUnit[] = [];
    private seats: IZCDamageStatsSeats | null = null;
    private metric: ZCDamageStatsMetric = ZCDamageStatsMetric.Damage;
    private ownRows: readonly IZCDamageStatsUnit[] = [];
    private enemyRows: readonly IZCDamageStatsUnit[] = [];
    /** 我方列的进度条分母（我方全队合计）。*/
    private totalOwn = 0;
    /** 敌方列的进度条分母（当前选中那一方的合计）。*/
    private totalEnemy = 0;
    /** 头像栏里的席位（席位序；不含玩家自己）。*/
    private seatOwners: readonly ZCOwner[] = [];
    /** 当前选中的敌方；`null` = 本局没有敌方（或没有席位上下文）。*/
    private selectedEnemy: ZCOwner | null = null;
    private readonly chipOwners = new Map<Node, ZCOwner>();
    private readonly seatFrames = new Map<ZCOwner, SpriteFrame>();
    private readonly iconFrames = new Map<string, SpriteFrame>();
    private tabOnFrame: SpriteFrame | null = null;
    private tabOffFrame: SpriteFrame | null = null;

    /**
     * 我方列的列表渲染入口。
     *
     * `renderItemFn` 由 `VirtualScrollView` 以 `this.renderItemFn(node, index)` 调用，宿主是列表而不是弹窗，
     * 所以这里用具名实例函数固定 `this`；行数据按当下这一趟的列取，不在打开时截断。
     */
    private readonly renderOwnRow = (node: Node, index: number): void => {
        this.renderRow(node, index, this.ownRows, this.totalOwn);
    };

    /** 敌方列的列表渲染入口（口径同 `renderOwnRow`）。*/
    private readonly renderEnemyRow = (node: Node, index: number): void => {
        this.renderRow(node, index, this.enemyRows, this.totalEnemy);
    };

    protected onInit(): void {
        // 初始版面：伤害页签选中（亮底），承伤页签未选中（暗底）。
        this.tabOnFrame = this.damageTabBg.spriteFrame;
        this.tabOffFrame = this.takenTabBg.spriteFrame;
        this.damageTab.node.on(Button.EventType.CLICK, this.selectDamage, this);
        this.takenTab.node.on(Button.EventType.CLICK, this.selectTaken, this);
        this.ownList.renderItemFn = this.renderOwnRow;
        this.enemyList.renderItemFn = this.renderEnemyRow;
        for (const chip of this.seatChips) {
            chip.on(Button.EventType.CLICK, this.onSeatChipClicked, this);
        }
        this.drawSeatRing();
    }

    protected async onOpen(userData: GameRunAwayOptions = {}): Promise<void> {
        this.units = userData.units ?? [];
        this.seats = userData.seats ?? null;
        this.ensureSelectedEnemy();
        this.applyTabVisuals();
        this.syncColumns();

        const scope = this.resourceScope;
        const loadIcon = createIconLoader(this.assets, scope);

        const keys = Array.from(new Set(this.units.map(unit => unit.iconKey).filter(Boolean)));
        let iconFrames: readonly (SpriteFrame | null)[] = [];
        if (keys.length) {
            const resolver = await HeadArt.loadIconArtResolver(this.configs);
            iconFrames = await Promise.all(keys.map(key => HeadArt.loadHeadIconFrame(key, loadIcon, resolver)));
        }

        const owners = this.enemySeats ? this.seatOwners : [];
        let seatFrames: readonly (SpriteFrame | null)[] = [];
        if (owners.length) {
            // 席位头像是「角色 id → head 表 → 图标名 → 资源」（与 HUD 左侧四行同一口径），随本弹窗 resourceScope 释放。
            const headResolver = await HeadArt.loadHeadArtResolver(this.configs);
            seatFrames = await Promise.all(owners.map(owner =>
                HeadArt.loadHeadFrame(this.seats?.profiles.get(owner)?.headKey ?? '', loadIcon, headResolver)));
        }

        // 动态资源归本次打开所有：中途关掉（作用域已释放）就停在提交前，避免旧帧写进下一次打开。
        if (!this.isValid || scope.disposed) return;

        keys.forEach((key, index) => {
            const frame = iconFrames[index];
            if (frame) this.iconFrames.set(key, frame);
        });
        owners.forEach((owner, index) => {
            const frame = seatFrames[index];
            if (frame) this.seatFrames.set(owner, frame);
        });
        this.applySeatChips();
        this.updateListCounts(true);
    }

    protected onClose(): void {
        this.units = [];
        this.seats = null;
        this.ownRows = [];
        this.enemyRows = [];
        this.totalOwn = 0;
        this.totalEnemy = 0;
        this.seatOwners = [];
        this.selectedEnemy = null;
        this.releaseSeatChips();
        this.seatFrames.clear();
        this.iconFrames.clear();
        this.ownList.setTotalCount(0);
        this.enemyList.setTotalCount(0);
        this.metric = ZCDamageStatsMetric.Damage;
    }

    /** 运行期实时刷新；打开时的首帧由 `onOpen` 负责。*/
    refresh(units: readonly IZCDamageStatsUnit[]): void {
        this.units = units;
        this.ensureSelectedEnemy();
        this.applyColumns();
    }

    private selectDamage(): void { this.selectMetric(ZCDamageStatsMetric.Damage); }
    private selectTaken(): void { this.selectMetric(ZCDamageStatsMetric.Taken); }

    private selectMetric(metric: ZCDamageStatsMetric): void {
        if (this.metric === metric) return;
        this.metric = metric;
        this.applyTabVisuals();
        this.applyColumns(true);
    }

    private onSeatChipClicked(button: Button): void {
        const owner = this.chipOwners.get(button.node);
        if (owner) {
            this.selectEnemy(owner);
        }
    }

    /** 点敌方头像：切到该席位（换列 = 换一批行，所以回顶）。*/
    private selectEnemy(owner: ZCOwner): void {
        if (this.selectedEnemy === owner) return;
        this.selectedEnemy = owner;
        this.applySeatChips();
        this.applyColumns(true);
    }

    /**
     * 保证 `selectedEnemy` 落在本局敌方里。
     *
     * 打开时席位表可能还没到位（老入口只给 `units`），后续 `refresh` 才凑齐 ——
     * 那种情况下启用头像槽；选中项一旦失效就退回**展示顺序的第一个**（结算期 = 名次最高的敌方，
     * 见 `buildEnemySeatOrder`；运行期没有名次表，仍是席位序）。
     */
    private ensureSelectedEnemy(): void {
        const owners = enemyOwnersOf(this.units, this.seats?.owners, this.seats?.enemyOrder);
        const sameSeats = owners.length === this.seatOwners.length && owners.every(owner => this.seatOwners.indexOf(owner) >= 0);
        const selected = this.selectedEnemy && owners.indexOf(this.selectedEnemy) >= 0
            ? this.selectedEnemy
            : (owners.length ? owners[0] : null);
        if (sameSeats && selected === this.selectedEnemy) return;
        this.seatOwners = owners;
        this.selectedEnemy = selected;
        this.applySeatChips();
    }

    private applyTabVisuals(): void {
        const selected = this.metric === ZCDamageStatsMetric.Damage;
        this.damageTabBg.spriteFrame = selected ? this.tabOnFrame : this.tabOffFrame;
        this.takenTabBg.spriteFrame = selected ? this.tabOffFrame : this.tabOnFrame;
    }

    /**
     * 按当前页签重算左右两列，并把条数推给两个虚拟列表。
     *
     * 行序见 `compareDamageStatsRows`（数值降序 → 阵容序）。数据刷新会重排：开局全 0 时
     * 就是阵容序，打出伤害后高数值浮上来 —— 这是 11-24 需求，不是回归；
     * 只有切换页签 / 换敌方时才回到顶部（`resetScroll`）。
     */
    private syncColumns(): void {
        const columns = buildDamageStatsColumns(this.units, this.metric, this.selectedEnemy);
        this.ownRows = columns.own;
        this.enemyRows = columns.enemy;
        this.totalOwn = columns.totalOwn;
        this.totalEnemy = columns.totalEnemy;
    }

    private applyColumns(resetScroll = false): void {
        this.syncColumns();
        this.updateListCounts(resetScroll);
    }

    private updateListCounts(resetScroll = false): void {
        this.ownList.setTotalCount(this.ownRows.length);
        this.enemyList.setTotalCount(this.enemyRows.length);
        if (resetScroll) {
            this.ownList.scrollToTop(false);
            this.enemyList.scrollToTop(false);
        }
    }

    /**
     * 刷新头像栏（全量赋值，幂等）。
     *
     * 槽位由 prefab 预挂载（`Seat0..2`，对齐 `ZC_OWNER_ORDER` 最多 3 个敌方）：
     * 按席位数量启用前 N 个、右对齐排位、换头像图与选中态，不在运行时建节点。
     * 容器 `EnemySeats` 的锚点在右沿（`anchorPoint.x = 1`），所以子节点一律用**负 x**
     * 从原点向左排 —— 一个敌方时它就正好贴在敌方列最右侧。
     */
    private applySeatChips(): void {
        const owners = this.seatOwners;
        const step = SEAT_CHIP_SIZE + SEAT_CHIP_GAP;
        this.chipOwners.clear();
        for (let index = 0; index < this.seatChips.length; index += 1) {
            const chip = this.seatChips[index];
            const active = index < owners.length;
            if (active) {
                const owner = owners[index];
                chip.setPosition(-SEAT_CHIP_SIZE / 2 - (owners.length - 1 - index) * step, 0, 0);
                this.chipOwners.set(chip, owner);
                const head = chip.getComponent(Sprite);
                // 先换帧再激活：旧帧随上一次 resourceScope 释放，激活时不能还挂在 Sprite 上。
                head.spriteFrame = this.seatFrames.get(owner) ?? null;
                head.color = owner === this.selectedEnemy ? Color.WHITE : seatIdleColor();
            }
            chip.active = active;
        }
        const ring = this.seatRing;
        if (!ring) return;
        const selectedIndex = this.selectedEnemy ? owners.indexOf(this.selectedEnemy) : -1;
        const ringVisible = selectedIndex >= 0 && selectedIndex < this.seatChips.length;
        ring.active = ringVisible;
        if (ringVisible) {
            const selectedChip = this.seatChips[selectedIndex];
            ring.setPosition(selectedChip.position.x, selectedChip.position.y, 0);
        }
    }

    /** 选中白框是 prefab 里的 Graphics：路径不参与序列化，只在 onInit 画一次。*/
    private drawSeatRing(): void {
        const ring = this.seatRing;
        if (!ring) return;
        const pen = ring.getComponent(Graphics);
        pen.lineWidth = SEAT_RING_WIDTH;
        pen.strokeColor = Color.WHITE;
        const half = SEAT_CHIP_SIZE / 2;
        pen.rect(-half, -half, SEAT_CHIP_SIZE, SEAT_CHIP_SIZE);
        pen.stroke();
        ring.active = false;
    }

    /** 关闭时只隐藏 prefab 槽位，不销毁节点；下一次打开按新席位重新启用。*/
    private releaseSeatChips(): void {
        for (const chip of this.seatChips) {
            chip.active = false;
            // 头像帧归本次 resourceScope：先摘掉引用，避免下一次激活时渲染到已释放的帧。
            chip.getComponent(Sprite).spriteFrame = null;
        }
        if (this.seatRing) this.seatRing.active = false;
        this.chipOwners.clear();
    }

    private renderRow(
        itemNode: Node,
        index: number,
        rows: readonly IZCDamageStatsUnit[],
        total: number,
    ): void {
        const item = itemNode.getComponent(RunAwayUnitItem);
        const unit = rows[index];
        // 复用槽位可能多于当前行数（切页签 / 换敌方后行数变少）：越界必须清空，
        // 否则会读到 `undefined.damage` 当场抛错，或者把上一批的行残留在屏上。
        if (!unit) {
            item.clear();
            return;
        }
        item.render(
            damageValueOf(unit, this.metric), total,
            this.iconFrames.get(unit.iconKey) ?? null,
            this.qualityFrames[unit.rarity - 1] ?? null,
        );
    }
}
