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

const SEAT_CHIP_SIZE = 40;
const SEAT_CHIP_GAP = 8;

const SEAT_RING_WIDTH = 2;

function seatIdleColor(): Color {
    return ZC_EFFECT_COLORS.idleSeat;
}

export interface GameRunAwayOptions {

    readonly units?: readonly IZCDamageStatsUnit[];

    readonly seats?: IZCDamageStatsSeats;
}

@ccclass('GameRunAway')
export class GameRunAway extends PopupBase {
    static prefabPath = 'ui/GameRunAway';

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

    private totalOwn = 0;

    private totalEnemy = 0;

    private seatOwners: readonly ZCOwner[] = [];

    private selectedEnemy: ZCOwner | null = null;
    private readonly chipOwners = new Map<Node, ZCOwner>();
    private readonly seatFrames = new Map<ZCOwner, SpriteFrame>();
    private readonly iconFrames = new Map<string, SpriteFrame>();
    private tabOnFrame: SpriteFrame | null = null;
    private tabOffFrame: SpriteFrame | null = null;

    private readonly renderOwnRow = (node: Node, index: number): void => {
        this.renderRow(node, index, this.ownRows, this.totalOwn);
    };

    private readonly renderEnemyRow = (node: Node, index: number): void => {
        this.renderRow(node, index, this.enemyRows, this.totalEnemy);
    };

    protected onInit(): void {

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

            const headResolver = await HeadArt.loadHeadArtResolver(this.configs);
            seatFrames = await Promise.all(owners.map(owner =>
                HeadArt.loadHeadFrame(this.seats?.profiles.get(owner)?.headKey ?? '', loadIcon, headResolver)));
        }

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

    private selectEnemy(owner: ZCOwner): void {
        if (this.selectedEnemy === owner) return;
        this.selectedEnemy = owner;
        this.applySeatChips();
        this.applyColumns(true);
    }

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

    private releaseSeatChips(): void {
        for (const chip of this.seatChips) {
            chip.active = false;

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
