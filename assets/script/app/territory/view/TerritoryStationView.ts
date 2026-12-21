import { EventMgr } from '../../../framework/event/EventMgr';
import type { ITerritoryCloudIcon } from '../model/TerritoryCloudFogField';
import { _decorator, Animation, Button, Color, Component, instantiate, Label, Node, Sprite, UIOpacity, UITransform, type Prefab, type SpriteFrame, type Vec3 } from 'cc';
import {
    MAP_MARKER_BADGE_BOLD, MAP_MARKER_BADGE_FONT_SIZE, MAP_MARKER_BADGE_GAP_PX, MAP_MARKER_BADGE_HEIGHT,
    MAP_MARKER_BADGE_LINE_HEIGHT, MAP_MARKER_BADGE_SPACING_X, MAP_MARKER_BADGE_TEXT_Y, MAP_MARKER_BADGE_WIDTH,
    MAP_MARKER_BUBBLE_HEIGHT, mapMarkerBadgeY,
} from '../../common/MapMarkerBadge';
import {
    BUILDING_SHAKE_STRETCH,
    SPAWN_SHAKE_TOTAL_SECONDS,
    spawnShakeScaleX,
    spawnShakeScaleY,
} from '../../../core/hex/ShakePresentation';
import type { TerritorySite } from '../model/TerritoryMapConfig';
import {
    TERRITORY_PVP_BUBBLE_WIDTH,
    TERRITORY_PVP_BUBBLE_HEIGHT,
    TERRITORY_PVP_BUBBLE_SCALE,
    TERRITORY_PVP_BUBBLE_PORTRAIT_SIZE,
    territoryPvpBubblePortraitPosition,
    TERRITORY_PVP_CLEAR_BUBBLE_WIDTH,
    TERRITORY_PVP_CLEAR_BUBBLE_HEIGHT,
    TERRITORY_PVP_CLEAR_BUBBLE_ICON_SIZE,
    TERRITORY_PVP_CLEAR_BUBBLE_ICON_Y,
    TERRITORY_DECORATION_BUBBLE_SECONDS,
    territoryDecorationBubbleText,
    territoryDecorationBubbleWidth,
    TERRITORY_DECORATION_BUBBLE_TEXT_Y,
} from '../model/TerritoryLevelBubble';
import {
    TERRITORY_MONSTER_BUBBLE_FONT_SIZE,
    TERRITORY_MONSTER_BUBBLE_LINE_HEIGHT,
} from '../model/TerritoryMonsterBubble';
import {
    CONDITION_ICON_SCALE,
    CONDITION_VALUE_SCALE,
    TERRITORY_CONDITION_CHEST_SCALE,
    territoryConditionBlockLayout,
} from '../model/TerritoryConditionBadge';
import { TERRITORY_MODEL_BUBBLE_ANCHOR } from '../model/TerritoryConditionBubble';
import { territorySeriesBottomLift } from '../model/TerritorySeriesBuilding';
import { territoryMonsterBoxAuraMapPose } from '../model/TerritoryMonsterBoxAura';
import { TERRITORY_TAP_SHAKE_SECONDS, territoryTapShakeOffsetX } from '../model/TerritoryTapShake';
import {
    TERRITORY_MOWER_IDLE_PERIOD_SECONDS,
    territoryMowerIdlePlayElapsed,
    territoryMowerRumbleStretch,
    territoryMowerSmokeFrameIndex,
} from '../model/TerritoryMowerIdle';
import { TERRITORY_CHEST_BUBBLE_SHAKE_PX } from '../model/TerritoryChestBubble';
import type { ITerritoryDecorationTree } from '../model/TerritoryDecorationScatter';
import { uiIdleShakeFactor } from '../../../framework/ui/IdleShake';
import {
    TERRITORY_SILVER_CHEST_POP_SECONDS,
    territorySilverChestIconPop,
} from './TerritorySilverChestOpen';
import { TERRITORY_EVENTS } from '../application/TerritoryEvents';
export enum TerritoryRandomResourceTarget {
    RandomResource = 'randomResource',
}

export interface ITerritoryRandomResourceTarget {
    readonly kind: TerritoryRandomResourceTarget.RandomResource;
    readonly cellId: number;
}

export type TerritoryStationTarget = TerritorySite | ITerritoryRandomResourceTarget;

type TerritoryStationAnimationKind =
    | 'tapBubble'
    | 'tapShake'
    | 'chestBubble'
    | 'silverChestPop'
    | 'mowerIdle'
    | 'buildingShake';

const { ccclass, property } = _decorator;

export const CONDITION_GAP = 1;

const CONDITION_VALUE_WIDTH_MAX = 91;

const CONDITION_DIGIT_WIDTH = 9.5;

export const CONDITION_ICON_WIDTH_FALLBACK = 40;

export const BUILDING_VISIBLE_WIDTH = 84;

const TERRITORY_BOTTOM_ANCHOR_BUILD_IDS: readonly number[] = Object.freeze([
    69010, 69011, 69012, 69013,
]);

const TERRITORY_BOTTOM_ANCHOR_DROP_PX = 18;

const TERRITORY_BOSS_BUBBLE_GAP_PX = 2;

export function territoryUsesBottomAnchor(buildId: number): boolean {
    if (!Number.isFinite(buildId)) return false;
    return TERRITORY_BOTTOM_ANCHOR_BUILD_IDS.includes(buildId);
}

const EMPTY_SCATTER: readonly ITerritoryDecorationTree[] = Object.freeze([]);

export interface ITerritoryStationRender {
    readonly site: TerritoryStationTarget | null;
    readonly icon: SpriteFrame | null;
    readonly iconScale?: number;
    readonly bottomAnchor?: boolean;
    readonly iconHeightFit?: boolean;
    readonly scatter?: readonly ITerritoryDecorationTree[] | null;
    readonly seriesPrefab?: Prefab | null;
    readonly auraPrefab?: Prefab | null;
    readonly seriesTapLoops?: number;
    readonly mowerIdle?: boolean;
    readonly mowerSmokeFrames?: readonly SpriteFrame[] | null;
    readonly bubbleText?: string;
    readonly iconLift?: number;
    readonly isCondition?: boolean;
    readonly conditionIcon?: SpriteFrame | null;
    readonly conditionTextColor?: Color;
    readonly conditionChestIcon?: SpriteFrame | null;
    readonly caption: string;
    readonly tint: Color;
    readonly badge: string;
    readonly levelBubble?: string;
    readonly levelBubbleIcon?: SpriteFrame | null;
    readonly levelBubbleFrame?: SpriteFrame | null;
    readonly decorationBubbleFrame?: SpriteFrame | null;
    readonly levelBubblePortrait?: SpriteFrame | null;
    readonly levelBubbleAvatarFrame?: SpriteFrame | null;
    readonly levelBubbleLevelFrame?: SpriteFrame | null;
    readonly levelBubbleLevel?: number;
    readonly levelBubblePvpBadge?: boolean;
    readonly previewBubble?: boolean;
    readonly levelBubbleAnchorFrame?: SpriteFrame | null;
    readonly levelBubbleAnchorHeight?: number;
    readonly levelBubbleTextColor?: Color;
    readonly chapterEntry?: boolean;
    readonly interactive: boolean;
    readonly isLoading?: boolean;
    readonly hidden?: boolean;
}

export interface ITerritoryStationLayers {
    readonly icon: Node;
    readonly caption: Node;
    readonly text: Node;
    readonly badge: Node;
    readonly hit: Node;
}

@ccclass('TerritoryStationView')
export class TerritoryStationView extends Component {
    @property({ type: Button, group: '节点引用', tooltip: '根节点上的 Button（站点命中区）' })
    button: Button = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'Icon：站点图标（主城 / 前哨 / 首领）' })
    iconSprite: Sprite = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'CaptionBg：未解锁时显示消耗图标，缺少建筑图时作为名称底条' })
    captionSprite: Sprite = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'CaptionLabel：未解锁时显示消耗数值，缺少建筑图时显示名称' })
    captionLabel: Label = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'BadgeLabel：已解锁关卡编号气泡文字' })
    badgeLabel: Label = null!;

    @property({ type: UITransform, group: '尺寸绑定', tooltip: 'Icon 的 UITransform（128×128）' })
    iconTransform: UITransform = null!;

    @property({ type: UITransform, group: '尺寸绑定', tooltip: 'CaptionBg 的 UITransform（40×40）' })
    captionIconTransform: UITransform = null!;

    @property({ type: UITransform, group: '尺寸绑定', tooltip: 'CaptionLabel 的 UITransform（条件格实测文本宽）' })
    captionTextTransform: UITransform = null!;

    @property({ type: Node, group: '气泡节点', tooltip: 'LevelBubble：编号 / PVP 气泡根节点' })
    levelBubbleNode: Node = null!;

    @property({ type: UITransform, group: '气泡节点', tooltip: 'LevelBubble 的 UITransform' })
    levelBubbleTransform: UITransform = null!;

    @property({ type: Sprite, group: '气泡节点', tooltip: 'LevelBubble：气泡底图' })
    levelBubbleSprite: Sprite = null!;

    @property({ type: Button, group: '气泡节点', tooltip: 'LevelBubble：气泡点击按钮' })
    levelBubbleButton: Button = null!;

    @property({ type: Sprite, group: '气泡节点', tooltip: 'LevelBubbleAvatarFrame：黄底头像框' })
    levelBubbleAvatarFrameSprite: Sprite = null!;

    @property({ type: Sprite, group: '气泡节点', tooltip: 'LevelBubbleIcon：玩家头像或问号徽标' })
    levelBubbleIconSprite: Sprite = null!;

    @property({ type: UITransform, group: '气泡节点', tooltip: 'LevelBubbleIcon 的 UITransform' })
    levelBubbleIconTransform: UITransform = null!;

    @property({ type: Sprite, group: '气泡节点', tooltip: 'LevelBubbleLevelBadge：等级角标底' })
    levelBubbleLevelBadgeSprite: Sprite = null!;

    @property({ type: Label, group: '气泡节点', tooltip: 'LevelBubbleLevelLabel：等级数字' })
    levelBubbleLevelLabel: Label = null!;

    @property({ type: Node, group: '气泡节点', tooltip: 'ChestBubble：宝箱提示气泡根节点（与 LevelBubble 互斥）' })
    chestBubbleNode: Node = null!;

    @property({ type: UITransform, group: '气泡节点', tooltip: 'ChestBubble 的 UITransform' })
    chestBubbleTransform: UITransform = null!;

    @property({ type: Sprite, group: '气泡节点', tooltip: 'ChestBubble：水滴底图' })
    chestBubbleSprite: Sprite = null!;

    @property({ type: Button, group: '气泡节点', tooltip: 'ChestBubble：气泡点击按钮' })
    chestBubbleButton: Button = null!;

    @property({ type: Sprite, group: '气泡节点', tooltip: 'ChestBubbleIcon：体力图标' })
    chestBubbleIconSprite: Sprite = null!;

    @property({ type: Label, group: '气泡节点', tooltip: 'ChestBubbleLabel：体力消耗数字' })
    chestBubbleLabel: Label = null!;

    @property({ type: UIOpacity, group: '透明度绑定', tooltip: 'Icon 透明度组件（生成淡入 / 虚影用）' })
    iconOpacity: UIOpacity = null!;

    @property({ type: UIOpacity, group: '透明度绑定', tooltip: 'CaptionBg 透明度组件（生成淡入用）' })
    captionBgOpacity: UIOpacity = null!;

    @property({ type: UIOpacity, group: '透明度绑定', tooltip: 'CaptionLabel 透明度组件（生成淡入用）' })
    captionLabelOpacity: UIOpacity = null!;

    @property({ type: UITransform, group: '透明度绑定', tooltip: 'BadgeLabel UITransform' })
    badgeLabelTransform: UITransform = null!;

    @property({ type: UIOpacity, group: '透明度绑定', tooltip: 'BadgeLabel 透明度组件' })
    badgeLabelOpacity: UIOpacity = null!;

    @property({ type: UIOpacity, group: '透明度绑定', tooltip: 'LevelBubble 透明度组件（生成淡入用）' })
    levelBubbleOpacity: UIOpacity = null!;

    @property({ type: UIOpacity, group: '透明度绑定', tooltip: 'ChestBubble 透明度组件（生成淡入用）' })
    chestBubbleOpacity: UIOpacity = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'ConditionChest：未解锁宝箱格价格上方的宝箱小图标（prefab 预置，默认隐藏）' })
    conditionChestSprite: Sprite = null!;

    @property({ type: UITransform, group: '尺寸绑定', tooltip: 'ConditionChest 的 UITransform' })
    conditionChestTransform: UITransform = null!;

    @property({ type: UIOpacity, group: '透明度绑定', tooltip: 'ConditionChest 透明度组件（生成淡入用）' })
    conditionChestOpacity: UIOpacity = null!;

    private site: TerritoryStationTarget | null = null;
    private chapterEntry = false;
    private clickable = true;
    private localOffsets: Readonly<{
        icon: Vec3;
        caption: Vec3;
        text: Vec3;
        badge: Vec3;
    }> | null = null;
    private defaultCaptionFrame: SpriteFrame | null = null;
    private defaultCaptionType = Sprite.Type.SLICED;
    private defaultCaptionOverflow = 0;
    private defaultCaptionTextColor: Color | null = null;
    private defaultChestBubbleTextColor: Color | null = null;
    private chestBubbleShakeClock = 0;
    private chestBubbleShakeX = 0;
    private isDisposed = false;
    private mapX = 0;
    private mapY = 0;
    private mapZ = 0;

    getLevelBubbleNode(): Node | null {
        const node = this.chestBubbleNode.active ? this.chestBubbleNode : this.levelBubbleNode;
        if (!node || !node.isValid || !node.activeInHierarchy) return null;
        return node;
    }

    private lastContent: ITerritoryStationRender | null = null;
    private chestHintOffsetY = 0;
    private hintBubbleSuppressed = false;
    private levelBubbleAnchorFrame: SpriteFrame | null = null;
    private levelBubbleAnchorHeight = 0;
    private iconBaseX = 0;
    private iconBaseY = 0;
    private iconBaseZ = 0;
    private spawnOpacity = 1;
    private conditionMode = false;
    private conditionSpawnScale = 1;
    private conditionChestHeight = 0;

    private iconBaseScale = 1;
    private iconBounds: ITerritoryCloudIcon | null = null;

    get cloudIconBounds(): ITerritoryCloudIcon | null {
        return this.iconBounds;
    }
    private iconSizeScale = 1;
    private bottomAnchored = false;
    private iconHeightFit = false;
    private iconLift = 0;
    private scatterTrees: readonly ITerritoryDecorationTree[] = EMPTY_SCATTER;
    private readonly topWalk: Node[] = [];
    private readonly scatterNodes: Node[] = [];
    private readonly scatterSprites: (Sprite | null)[] = [];
    private readonly scatterTransforms: (UITransform | null)[] = [];
    private hasMapPosition = false;
    private seriesNode: Node | null = null;
    private seriesSource: Prefab | null = null;
    private seriesTapLoops = 0;
    private auraNode: Node | null = null;
    private auraSource: Prefab | null = null;
    private tapBubbleText = '';
    private tapBubbleElapsed = -1;
    private buildingShakeX = 1;
    private buildingShakeY = 1;
    private buildingShakeElapsed = -1;

    private tapShakeElapsed = -1;
    private tapShakeOffsetX = 0;

    private guideShiftX = 0;
    private guideShiftY = 0;
    private guideChestOffsetY = 0;
    private guideBubbleScale = 1;

    private silverChestPopElapsed = -1;
    private silverChestPopFrame: SpriteFrame | null = null;
    private silverChestPopCellId: number | null = null;
    private silverChestPopScale = 1;

    private mowerIdleActive = false;
    private mowerIdleElapsed = 0;
    private mowerIdleStretchX = 1;
    private mowerIdleStretchY = 1;
    private mowerSmokeFrames: readonly SpriteFrame[] | null = null;
    private mowerSmokeNode: Node | null = null;
    private mowerSmokeSprite: Sprite | null = null;

    private spawnOpacities: UIOpacity[] | null = null;
    private readonly activeAnimations = new Set<TerritoryStationAnimationKind>();

    protected onLoad(): void {
        this.button.node.on(Button.EventType.CLICK, this.handleClick, this);
        this.levelBubbleButton.node.on(Button.EventType.CLICK, this.handleClick, this);
        this.chestBubbleButton.node.on(Button.EventType.CLICK, this.handleClick, this);
    }

    initialize(layers: ITerritoryStationLayers, clickable = true): void {
        this.clickable = clickable;
        if (this.isDisposed) return;
        this.localOffsets = {
            icon: this.iconSprite.node.position.clone(),
            caption: this.captionSprite.node.position.clone(),
            text: this.captionLabel.node.position.clone(),
            badge: this.badgeLabel.node.position.clone(),
        };
        this.defaultCaptionFrame = this.captionSprite.spriteFrame;
        this.defaultCaptionType = this.captionSprite.type;
        this.defaultCaptionOverflow = this.captionLabel.overflow;
        this.defaultCaptionTextColor = this.captionLabel.color.clone();
        this.defaultChestBubbleTextColor = this.chestBubbleLabel.color.clone();
        this.node.setParent(layers.hit);
        this.iconSprite.node.setParent(layers.icon);
        this.captionSprite.node.setParent(layers.caption);
        if (this.conditionChestSprite?.node) this.conditionChestSprite.node.setParent(layers.caption);
        this.captionLabel.node.setParent(layers.text);
        this.levelBubbleNode.setParent(layers.badge);
        this.chestBubbleNode.setParent(layers.badge);
        this.badgeLabel.node.setParent(this.levelBubbleNode);
    }

    setMapPosition(x: number, y: number, z = 0): void {
        if (this.hasMapPosition && this.mapX === x && this.mapY === y && this.mapZ === z) return;
        this.hasMapPosition = true;
        this.mapX = x;
        this.mapY = y;
        this.mapZ = z;
        this.writeStationPosition();
        const offsets = this.localOffsets;
        if (!offsets) return;
        this.applyIconPlacement();
        this.applyCaptionPlacement();
        this.applyLevelBubblePosition();
    }

    private writeStationPosition(): void {
        const node = this.node;
        if (!node || !node.isValid) return;
        const x = this.mapX + this.guideShiftX;
        const y = this.mapY + this.guideShiftY;
        const current = node.position;
        if (current && current.x === x && current.y === y && current.z === this.mapZ) return;
        node.setPosition(x, y, this.mapZ);
    }

    setGuideShift(x: number, y: number): void {
        if (this.isDisposed) return;
        const nextX = Number.isFinite(x) ? x : 0;
        const nextY = Number.isFinite(y) ? y : 0;
        if (this.guideShiftX === nextX && this.guideShiftY === nextY) return;
        this.guideShiftX = nextX;
        this.guideShiftY = nextY;
        this.writeStationPosition();
        if (!this.localOffsets) return;
        this.applyIconPlacement();
        this.applyCaptionPlacement();
        this.applyLevelBubblePosition();
    }

    setGuideBubbleScale(scale: number): void {
        if (this.isDisposed) return;
        const next = Number.isFinite(scale) && scale > 0 ? scale : 1;
        const node = this.levelBubbleNode;
        if (!node || !node.isValid) return;
        if (this.guideBubbleScale === next) return;
        this.guideBubbleScale = next;
        const target = next * TERRITORY_PVP_BUBBLE_SCALE;
        const current = node.scale;
        if (current && current.x === target && current.y === target) return;
        node.setScale(target, target, 1);
    }

    setGuideChestOffsetY(offsetY: number): void {
        if (this.isDisposed) return;
        const next = Number.isFinite(offsetY) ? offsetY : 0;
        if (this.guideChestOffsetY === next) return;
        this.guideChestOffsetY = next;
        this.writeIconPosition();
    }

    setSpawnOpacity(value: number): void {
        if (this.isDisposed) return;
        const raw = Number.isFinite(value) ? value : 1;
        const target = Math.round((raw > 1 ? 1 : raw < 0 ? 0 : raw) * 255);
        this.spawnOpacity = target / 255;
        if (!this.spawnOpacities) {
            const opacities: UIOpacity[] = [];
            const bound: Array<[Node, UIOpacity | null]> = [
                [this.iconSprite.node, this.iconOpacity],
                [this.captionSprite.node, this.captionBgOpacity],
                [this.conditionChestSprite?.node ?? null, this.conditionChestOpacity],
                [this.captionLabel.node, this.captionLabelOpacity],
                [this.levelBubbleNode, this.levelBubbleOpacity],
                [this.chestBubbleNode, this.chestBubbleOpacity],
            ];
            for (const [node, cached] of bound) {
                if (cached?.isValid) opacities.push(cached);
                else if (node?.isValid) opacities.push(node.getComponent(UIOpacity) ?? node.addComponent(UIOpacity));
            }
            for (const extra of [this.seriesNode, this.auraNode]) {
                if (extra?.isValid) opacities.push(extra.getComponent(UIOpacity) ?? extra.addComponent(UIOpacity));
            }
            this.spawnOpacities = opacities;
        }
        for (const opacity of this.spawnOpacities) {
            if (opacity.isValid === false) continue;
            opacity.opacity = target;
        }
    }

    setGhostOpacity(value: number): void {
        if (this.isDisposed) return;
        const opacity = this.iconOpacity?.isValid
            ? this.iconOpacity
            : (this.iconSprite.node.getComponent(UIOpacity) ?? this.iconSprite.node.addComponent(UIOpacity));
        const raw = Number.isFinite(value) ? value : 1;
        opacity.opacity = Math.round((raw > 1 ? 1 : raw < 0 ? 0 : raw) * 255);
    }

    setConditionSpawnScale(scale: number): void {
        if (this.isDisposed) return;
        const next = Number.isFinite(scale) && scale > 0 ? scale : 0;
        if (this.conditionSpawnScale === next) return;
        this.conditionSpawnScale = next;
        if (!this.conditionMode) return;
        this.applyCaptionScale(this.captionSprite.node, CONDITION_ICON_SCALE * next);
        this.applyCaptionScale(this.captionLabel.node, CONDITION_VALUE_SCALE * next);
        if (this.conditionChestSprite?.node) {
            this.applyCaptionScale(this.conditionChestSprite.node, TERRITORY_CONDITION_CHEST_SCALE * next);
        }
    }

    private applyIconPlacement(): void {
        const offsets = this.localOffsets;
        const frame = this.iconSprite.spriteFrame;
        if (!offsets) {
            this.iconBounds = null;
            return;
        }
        const nodeSize = this.iconTransform.contentSize;
        if (!(nodeSize.width > 0) || !(nodeSize.height > 0)) {
            this.iconBounds = null;
            this.setIconBase(
                this.mapX + this.guideShiftX + offsets.icon.x,
                this.mapY + this.guideShiftY + offsets.icon.y + this.iconLift,
                this.mapZ + offsets.icon.z,
            );
            return;
        }
        const canvas = frame?.originalSize;
        const trimmed = frame?.rect;
        if (!frame || !canvas || !trimmed || !(canvas.width > 0) || !(trimmed.width > 0)) {
            this.iconBounds = null;
            this.applyIconScale(1);
            this.setIconBase(
                this.mapX + this.guideShiftX + offsets.icon.x,
                this.mapY + this.guideShiftY + offsets.icon.y + this.iconLift,
                this.mapZ + offsets.icon.z,
            );
            return;
        }
        const canvasScaleX = nodeSize.width / canvas.width;
        const canvasScaleY = nodeSize.height / canvas.height;
        const visibleWidth = trimmed.width * canvasScaleX;
        const visibleHeight = trimmed.height * canvasScaleY;
        const scale = this.iconNormFactor(visibleWidth, visibleHeight) * this.iconSizeScale;
        const shiftX = frame.offset.x * canvasScaleX * scale;
        const shiftY = frame.offset.y * canvasScaleY * scale;
        const anchorLiftY = this.bottomAnchored
            ? visibleHeight * scale * 0.5 - TERRITORY_BOTTOM_ANCHOR_DROP_PX
            : 0;
        const iconLiftY = this.iconLift;
        const x = offsets.icon.x + this.guideShiftX;
        const y = offsets.icon.y + this.guideShiftY + anchorLiftY + iconLiftY;
        const halfWidth = visibleWidth * scale * 0.5;
        const halfHeight = visibleHeight * scale * 0.5;
        const old = this.iconBounds;
        if (!old || old.x !== x || old.y !== y || old.halfWidth !== halfWidth || old.halfHeight !== halfHeight) {
            this.iconBounds = { x, y, halfWidth, halfHeight };
        }
        this.applyIconScale(scale);
        this.setIconBase(
            this.mapX + this.guideShiftX + offsets.icon.x - shiftX,
            this.mapY + this.guideShiftY + offsets.icon.y - shiftY + anchorLiftY + iconLiftY,
            this.mapZ + offsets.icon.z,
        );
    }

    private setIconBase(x: number, y: number, z: number): void {
        this.iconBaseX = x;
        this.iconBaseY = y;
        this.iconBaseZ = z;
        this.writeIconPosition();
    }

    private writeIconPosition(): void {
        const node = this.iconSprite.node;
        const x = this.iconBaseX + this.tapShakeOffsetX;
        const y = this.iconBaseY + this.chestHintOffsetY + this.guideChestOffsetY;
        const current = node.position;
        if (current && current.x === x && current.y === y && current.z === this.iconBaseZ) return;
        node.setPosition(x, y, this.iconBaseZ);
    }

    setChestHintOffset(offsetY: number): void {
        const next = Number.isFinite(offsetY) ? offsetY : 0;
        if (this.chestHintOffsetY === next) return;
        this.chestHintOffsetY = next;
        this.writeIconPosition();
    }

    setHintBubbleSuppressed(suppressed: boolean): void {
        if (this.hintBubbleSuppressed === suppressed) return;
        this.hintBubbleSuppressed = suppressed;
        if (this.lastContent) this.renderLevelBubble(this.lastContent);
    }

    private applyIconScale(scale: number): void {
        this.iconBaseScale = scale;
        this.writeIconScale();
        this.layoutScatter();
    }

    private writeIconScale(): void {
        const node = this.iconSprite.node;
        const pop = this.silverChestPopScale;
        const scaleX = this.iconBaseScale * this.buildingShakeX * this.mowerIdleStretchX * pop;
        const scaleY = this.iconBaseScale * this.buildingShakeY * this.mowerIdleStretchY * pop;
        const current = node.scale;
        if (current && current.x === scaleX && current.y === scaleY) return;
        node.setScale(scaleX, scaleY, 1);
    }

    private applyScatter(content: ITerritoryStationRender): void {
        const trees = content.scatter ?? EMPTY_SCATTER;
        const frame = content.icon;
        const scattered = trees.length > 0 && frame !== null;
        this.scatterTrees = scattered ? trees : EMPTY_SCATTER;
        const wantEnabled = this.iconSprite.spriteFrame !== null && this.seriesNode === null && !scattered;
        this.iconSprite.enabled = wantEnabled;
        const size = this.iconTransform.contentSize;
        for (let index = 0; index < this.scatterTrees.length; index += 1) {
            const node = this.scatterNodes[index] ?? this.createScatterNode(index);
            const sprite = this.scatterSprites[index] ?? node.getComponent(Sprite);
            if (sprite) {
                this.scatterSprites[index] = sprite;
                sprite.spriteFrame = frame;
            }
            const own = this.scatterTransforms[index] ?? node.getComponent(UITransform);
            if (own) {
                this.scatterTransforms[index] = own;
                own.setContentSize(size.width, size.height);
            }
            node.setSiblingIndex(index);
            node.active = true;
        }
        for (let index = this.scatterTrees.length; index < this.scatterNodes.length; index += 1) {
            const stale = this.scatterNodes[index];
            if (stale) stale.active = false;
        }
        this.layoutScatter();
    }

    private layoutScatter(): void {
        const trees = this.scatterTrees;
        if (trees.length === 0) return;
        const scale = this.iconBaseScale > 0 ? this.iconBaseScale : 1;
        for (let index = 0; index < trees.length; index += 1) {
            const node = this.scatterNodes[index];
            if (!node || !node.isValid) continue;
            const tree = trees[index];
            const x = tree.x / scale;
            const y = tree.y / scale;
            const position = node.position;
            if (!position || position.x !== x || position.y !== y || position.z !== 0) node.setPosition(x, y, 0);
            const current = node.scale;
            if (!current || current.x !== tree.scale || current.y !== tree.scale) {
                node.setScale(tree.scale, tree.scale, 1);
            }
        }
    }

    private createScatterNode(index: number): Node {
        const host = this.iconSprite.node;
        const node = new Node(`TreeScatter${index}`);
        node.layer = host.layer;
        const transform = node.addComponent(UITransform);
        const size = this.iconTransform.contentSize;
        transform.setContentSize(size.width, size.height);
        const sprite = node.addComponent(Sprite);
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.type = Sprite.Type.SIMPLE;
        sprite.trim = false;
        node.setParent(host);
        this.scatterNodes[index] = node;
        this.scatterSprites[index] = sprite;
        this.scatterTransforms[index] = transform;
        return node;
    }

    playBuildingShake(): void {
        this.buildingShakeElapsed = 0;
        this.buildingShakeX = 1;
        this.buildingShakeY = 1;
        this.setAnimationActive('buildingShake', true);
    }

    playSilverChestIconPop(): boolean {
        if (this.isDisposed) return false;
        const frame = this.iconSprite.spriteFrame;
        const cellId = this.site ? this.site.cellId : null;
        if (!frame || !Number.isFinite(cellId)) return false;
        this.silverChestPopFrame = frame;
        this.silverChestPopCellId = cellId;
        this.silverChestPopElapsed = 0;
        this.silverChestPopScale = territorySilverChestIconPop(0);
        this.writeIconScale();
        this.setAnimationActive('silverChestPop', true);
        return true;
    }

    private setAnimationActive(kind: TerritoryStationAnimationKind, active: boolean): void {
        if (active) {
            this.activeAnimations.add(kind);
            this.wakeAnimation();
            return;
        }
        this.activeAnimations.delete(kind);
        if (this.activeAnimations.size === 0) this.enabled = false;
    }

    private hasActiveAnimation(): boolean {
        return this.activeAnimations.size > 0;
    }

    private wakeAnimation(): void {
        if (!this.enabled) this.enabled = true;
    }

    private wakeAnimationIfNeeded(): void {
        if (!this.isDisposed && this.hasActiveAnimation()) this.wakeAnimation();
    }

    update(deltaTime: number): void {
        if (this.isDisposed) return;
        this.stepTapBubble(deltaTime);
        this.stepTapShake(deltaTime);
        this.stepChestBubbleShake(deltaTime);
        this.stepSilverChestPop(deltaTime);
        this.stepMowerIdle(deltaTime);
        if (!this.hasActiveAnimation()) this.enabled = false;
        if (this.buildingShakeElapsed < 0) return;
        const elapsed = this.buildingShakeElapsed + deltaTime;
        if (elapsed >= SPAWN_SHAKE_TOTAL_SECONDS) {
            this.buildingShakeElapsed = -1;
            this.buildingShakeX = 1;
            this.buildingShakeY = 1;
            this.writeIconScale();
            this.setAnimationActive('buildingShake', false);
            if (!this.hasActiveAnimation()) this.enabled = false;
            return;
        }
        this.buildingShakeElapsed = elapsed;
        this.buildingShakeX = spawnShakeScaleX(elapsed, BUILDING_SHAKE_STRETCH);
        this.buildingShakeY = spawnShakeScaleY(elapsed, BUILDING_SHAKE_STRETCH);
        this.writeIconScale();
    }

    private stepSilverChestPop(deltaTime: number): void {
        if (this.silverChestPopElapsed < 0) return;
        const step = Number.isFinite(deltaTime) && deltaTime > 0 ? deltaTime : 0;
        const elapsed = this.silverChestPopElapsed + step;
        if (elapsed >= TERRITORY_SILVER_CHEST_POP_SECONDS) {
            this.resetSilverChestPop();
            if (this.lastContent) this.render(this.lastContent);
            return;
        }
        this.silverChestPopElapsed = elapsed;
        this.silverChestPopScale = territorySilverChestIconPop(elapsed);
        this.writeIconScale();
    }

    private resetSilverChestPop(): void {
        this.silverChestPopElapsed = -1;
        this.silverChestPopFrame = null;
        this.silverChestPopCellId = null;
        this.silverChestPopScale = 1;
        this.setAnimationActive('silverChestPop', false);
    }

    private stepMowerIdle(deltaTime: number): void {
        if (!this.mowerIdleActive) return;
        const step = Number.isFinite(deltaTime) && deltaTime > 0 ? deltaTime : 0;
        const elapsed = (this.mowerIdleElapsed + step) % TERRITORY_MOWER_IDLE_PERIOD_SECONDS;
        this.mowerIdleElapsed = elapsed;
        const local = territoryMowerIdlePlayElapsed(elapsed);
        if (local < 0) {
            if (this.mowerIdleStretchX !== 1 || this.mowerIdleStretchY !== 1) {
                this.mowerIdleStretchX = 1;
                this.mowerIdleStretchY = 1;
                this.writeIconScale();
            }
            this.hideMowerSmoke();
            return;
        }
        const stretch = territoryMowerRumbleStretch(local);
        const scaleX = 1 + stretch;
        const scaleY = 1 - stretch;
        if (this.mowerIdleStretchX !== scaleX || this.mowerIdleStretchY !== scaleY) {
            this.mowerIdleStretchX = scaleX;
            this.mowerIdleStretchY = scaleY;
            this.writeIconScale();
        }
        this.renderMowerSmoke(local);
    }

    private renderMowerSmoke(elapsed: number): void {
        const frames = this.mowerSmokeFrames;
        if (!frames || frames.length === 0) {
            this.hideMowerSmoke();
            return;
        }
        const node = this.ensureMowerSmokeNode();
        const sprite = this.mowerSmokeSprite;
        if (!sprite) return;
        node.active = true;
        sprite.spriteFrame = frames[territoryMowerSmokeFrameIndex(elapsed, frames.length)] ?? frames[0];
    }

    private ensureMowerSmokeNode(): Node {
        const existing = this.mowerSmokeNode;
        if (existing && existing.isValid) return existing;
        const host = this.iconSprite.node;
        const node = new Node('MowerSmoke');
        node.layer = host.layer;
        node.addComponent(UITransform).setContentSize(128, 128);
        const sprite = node.addComponent(Sprite);
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.trim = false;
        node.setParent(host);
        node.setPosition(0, 0, 0);
        node.setScale(1, 1, 1);
        node.active = false;
        this.mowerSmokeNode = node;
        this.mowerSmokeSprite = sprite;
        return node;
    }

    private hideMowerSmoke(): void {
        const node = this.mowerSmokeNode;
        if (node && node.isValid && node.active) node.active = false;
    }

    private applyCaptionPlacement(): void {
        const offsets = this.localOffsets;
        if (!offsets) return;
        const isCondition = this.conditionMode;
        const { x, y, z } = this.node.position;
        const overflow = isCondition ? Label.Overflow.NONE : this.defaultCaptionOverflow;
        if (this.captionLabel.overflow !== overflow) this.captionLabel.overflow = overflow;
        if (!isCondition) {
            this.conditionSpawnScale = 1;
            this.applyCaptionScale(this.captionSprite.node, 1);
            this.applyCaptionScale(this.captionLabel.node, 1);
            this.applyNodePosition(this.captionSprite.node, x + offsets.caption.x, y + offsets.caption.y, z + offsets.caption.z);
            this.applyNodePosition(this.captionLabel.node, x + offsets.text.x, y + offsets.text.y, z + offsets.text.z);
            return;
        }
        const iconWidth = this.readCaptionIconWidth() * CONDITION_ICON_SCALE;
        const iconHeight = this.readCaptionIconHeight() * CONDITION_ICON_SCALE;
        this.refreshCaptionTextLayout();
        const valueWidth = this.readConditionValueWidth() * CONDITION_VALUE_SCALE;
        const total = iconWidth + CONDITION_GAP + valueWidth;
        const chestHeight = this.conditionChestHeight > 0
            ? this.conditionChestHeight * TERRITORY_CONDITION_CHEST_SCALE
            : 0;
        const block = territoryConditionBlockLayout(iconHeight, chestHeight);
        const spawn = this.conditionSpawnScale;
        this.applyCaptionScale(this.captionSprite.node, CONDITION_ICON_SCALE * spawn);
        this.applyCaptionScale(this.captionLabel.node, CONDITION_VALUE_SCALE * spawn);
        const rowY = y + block.rowY;
        this.applyNodePosition(this.captionSprite.node, x - total / 2 + iconWidth / 2, rowY, z + offsets.caption.z);
        this.applyNodePosition(this.captionLabel.node, x + total / 2 - valueWidth / 2, rowY, z + offsets.text.z);
        const chestNode = this.conditionChestSprite?.node;
        if (chestNode && block.chestY !== 0 && chestNode.active) {
            this.applyCaptionScale(chestNode, TERRITORY_CONDITION_CHEST_SCALE * spawn);
            this.applyNodePosition(chestNode, x, y + block.chestY, z + offsets.caption.z);
        }
    }

    private refreshCaptionTextLayout(): void {
        const update = this.captionLabel.updateRenderData;
        if (typeof update !== 'function') return;
        update.call(this.captionLabel, true);
    }

    private readCaptionIconWidth(): number {
        const width = this.captionIconTransform.contentSize.width;
        return width > 0 ? width : CONDITION_ICON_WIDTH_FALLBACK;
    }

    private readCaptionIconHeight(): number {
        const height = this.captionIconTransform.contentSize.height;
        return height > 0 ? height : CONDITION_ICON_WIDTH_FALLBACK;
    }

    private readConditionValueWidth(): number {
        const measured = this.captionTextTransform.contentSize.width;
        if (measured > 0 && measured <= CONDITION_VALUE_WIDTH_MAX) return measured;
        return Math.max(1, this.captionLabel.string.length) * CONDITION_DIGIT_WIDTH;
    }

    private applyCaptionScale(node: Node, scale: number): void {
        const current = node.scale;
        if (current && current.x === scale && current.y === scale) return;
        node.setScale(scale, scale, 1);
    }

    private applyNodePosition(node: Node, x: number, y: number, z: number): void {
        const p = node.position;
        if (p && p.x === x && p.y === y && p.z === z) return;
        node.setPosition(x, y, z);
    }

    private hideConditionChest(): void {
        const chestNode = this.conditionChestSprite?.node;
        if (chestNode) chestNode.active = false;
        this.conditionChestHeight = 0;
    }

    private applyConditionChest(frame: SpriteFrame | null, visible: boolean): void {
        if (this.isDisposed) return;
        const sprite = this.conditionChestSprite;
        const transform = this.conditionChestTransform;
        if (!visible || !frame || !sprite?.node || !transform) {
            this.hideConditionChest();
            return;
        }
        const size = frame.originalSize as { readonly width?: number; readonly height?: number } | undefined;
        const rawWidth = size?.width;
        const rawHeight = size?.height;
        const width = typeof rawWidth === 'number' && Number.isFinite(rawWidth) ? rawWidth : 0;
        const height = typeof rawHeight === 'number' && Number.isFinite(rawHeight) ? rawHeight : 0;
        if (width <= 0 || height <= 0) {
            this.hideConditionChest();
            return;
        }
        sprite.spriteFrame = frame;
        transform.setContentSize(width, height);
        sprite.node.active = true;
        this.conditionChestHeight = height;
    }

    render(content: ITerritoryStationRender): void {
        const offsets = this.localOffsets;
        const defaultTextColor = this.defaultCaptionTextColor;
        if (!offsets || !defaultTextColor) throw new Error('TerritoryStationView 尚未初始化');
        const isCondition = content.isCondition === true;
        const isLoading = content.isLoading === true;
        const isHidden = content.hidden === true;
        this.site = content.site;
        const contentCellId = content.site ? content.site.cellId : null;
        if (this.silverChestPopCellId !== null && contentCellId !== this.silverChestPopCellId) {
            this.resetSilverChestPop();
        }
        this.chapterEntry = content.chapterEntry === true;
        this.lastContent = content;
        this.conditionMode = isCondition;
        this.iconSizeScale = content.iconScale && content.iconScale > 0 ? content.iconScale : 1;
        this.bottomAnchored = content.bottomAnchor === true;
        this.iconHeightFit = content.iconHeightFit === true;
        const rawLift = Number(content.iconLift);
        this.iconLift = Number.isFinite(rawLift) ? rawLift : 0;
        const popFrame = this.silverChestPopElapsed >= 0 ? this.silverChestPopFrame : null;
        this.setIcon(popFrame ?? content.icon);
        const seriesPrefab = this.iconSprite.spriteFrame !== null ? content.seriesPrefab ?? null : null;
        this.applySeriesVisual(seriesPrefab);
        this.seriesTapLoops = seriesPrefab !== null && !content.site
            ? Math.max(0, Math.floor(Number(content.seriesTapLoops) || 0))
            : 0;
        const tapBubbleText = territoryDecorationBubbleText(content.site, content.bubbleText);
        if (tapBubbleText !== this.tapBubbleText) {
            this.tapBubbleText = tapBubbleText;
            this.tapBubbleElapsed = -1;
            this.setAnimationActive('tapBubble', false);
        }
        const mowerIdle = content.mowerIdle === true && !isHidden;
        if (this.mowerIdleActive !== mowerIdle) {
            this.mowerIdleActive = mowerIdle;
            this.setAnimationActive('mowerIdle', mowerIdle);
            this.mowerIdleElapsed = 0;
            this.mowerIdleStretchX = 1;
            this.mowerIdleStretchY = 1;
            if (!mowerIdle) this.hideMowerSmoke();
        }
        this.mowerSmokeFrames = mowerIdle ? content.mowerSmokeFrames ?? null : null;
        this.iconSprite.node.active = !isHidden;
        this.applyIconPlacement();
        this.applyScatter(content);
        this.applyChestAura(this.iconSprite.spriteFrame !== null ? content.auraPrefab ?? null : null);
        this.iconSprite.color = Color.WHITE;
        const captionFrame = isCondition ? content.conditionIcon ?? null : this.defaultCaptionFrame;
        this.captionSprite.spriteFrame = captionFrame;
        this.captionSprite.enabled = captionFrame !== null;
        this.captionSprite.node.active = !isHidden && !isLoading && isCondition && captionFrame !== null;
        this.captionSprite.type = isCondition ? Sprite.Type.SIMPLE : this.defaultCaptionType;
        this.captionSprite.color = isCondition ? Color.WHITE : content.tint;
        this.captionLabel.string = content.caption;
        this.applyConditionChest(content.conditionChestIcon ?? null, isCondition && !isHidden && !isLoading);
        this.applyCaptionPlacement();
        this.captionLabel.node.active = !isHidden && !isLoading && isCondition;
        this.captionLabel.color = isCondition ? content.conditionTextColor ?? defaultTextColor : defaultTextColor;
        this.renderLevelBubble(content);
        this.button.interactable = (content.interactive || this.seriesTapLoops > 0 || this.tapBubbleText !== '')
            && !isLoading && !isHidden;
        this.wakeAnimationIfNeeded();
    }

    private renderLevelBubble(content: ITerritoryStationRender): void {
        const tapBubble = this.tapBubbleText !== '' && this.tapBubbleElapsed >= 0;
        const text = tapBubble ? this.tapBubbleText : content.levelBubble ?? '';
        const frame = tapBubble
            ? content.decorationBubbleFrame ?? content.levelBubbleFrame ?? null
            : content.levelBubbleFrame ?? null;
        const portrait = content.levelBubblePortrait ?? null;
        const portraitPlate = content.levelBubbleAvatarFrame ?? null;
        const portraitLevelFrame = content.levelBubbleLevelFrame ?? null;
        const portraitLevel = Math.max(0, Math.floor(content.levelBubbleLevel ?? 0));
        const pvpBadge = content.levelBubblePvpBadge === true && content.levelBubblePortrait == null
            && content.levelBubbleIcon != null;
        const iconFrame = portrait ?? content.levelBubbleIcon ?? null;
        this.levelBubbleAnchorFrame = content.levelBubbleAnchorFrame ?? null;
        this.levelBubbleAnchorHeight = content.levelBubbleAnchorHeight ?? 0;
        const preview = content.previewBubble === true;
        const visible = (text !== '' || pvpBadge) && frame !== null
            && (preview || this.levelBubbleAnchorHeight > 0 || (content.icon !== null && !content.isCondition))
            && !content.hidden && !content.isLoading && !this.hintBubbleSuppressed;
        const showChest = visible && !portrait && !pvpBadge && iconFrame !== null;
        this.chestBubbleNode.active = showChest;
        this.setAnimationActive('chestBubble', showChest);
        if (!showChest) this.resetChestBubbleShake();
        if (showChest) this.wakeAnimation();
        this.levelBubbleNode.active = visible && !showChest;
        this.chestBubbleButton.interactable = showChest && content.interactive;
        this.levelBubbleButton.interactable = visible && !showChest
            && (content.interactive || tapBubble);
        if (showChest) {
            this.hideLevelBubbleLayers();
            this.renderChestBubble(frame, iconFrame, text, content.levelBubbleTextColor ?? null);
            return;
        }
        if (!visible) {
            this.hideLevelBubbleLayers();
            return;
        }
        const bubbleWidth = portrait ? TERRITORY_PVP_BUBBLE_WIDTH
            : pvpBadge ? TERRITORY_PVP_CLEAR_BUBBLE_WIDTH : MAP_MARKER_BADGE_WIDTH;
        const bubbleHeight = portrait ? TERRITORY_PVP_BUBBLE_HEIGHT
            : pvpBadge ? TERRITORY_PVP_CLEAR_BUBBLE_HEIGHT : MAP_MARKER_BUBBLE_HEIGHT;
        this.levelBubbleTransform.setContentSize(bubbleWidth, bubbleHeight);
        this.levelBubbleSprite.type = pvpBadge ? Sprite.Type.SIMPLE : Sprite.Type.SLICED;
        this.levelBubbleSprite.spriteFrame = frame;
        this.badgeLabel.string = portrait || pvpBadge ? '' : text;
        this.levelBubbleLevelLabel.string = portrait && portraitLevel > 0 ? String(portraitLevel) : '';
        this.badgeLabel.node.active = !portrait && !pvpBadge;
        this.levelBubbleLevelLabel.node.active = portrait !== null && portraitLevel > 0;
        this.themeLevelBubbleLabel();
        if (tapBubble) this.themeDecorationBubbleLabel();
        this.applyLevelBubbleLayout(iconFrame, portrait !== null, portraitPlate, portraitLevelFrame, portraitLevel, pvpBadge);
        if (tapBubble) this.applyDecorationBubbleLayout();
        this.applyLevelBubblePosition();
    }

    private themeDecorationBubbleLabel(): void {
        this.badgeLabel.fontSize = TERRITORY_MONSTER_BUBBLE_FONT_SIZE;
        this.badgeLabel.lineHeight = TERRITORY_MONSTER_BUBBLE_LINE_HEIGHT;
        this.badgeLabel.isBold = true;
        this.badgeLabel.spacingX = 0;
        this.badgeLabel.color = Color.BLACK;
        this.badgeLabel.enableOutline = false;
        this.badgeLabel.outlineWidth = 0;
        this.badgeLabel.verticalAlign = Label.VerticalAlign.CENTER;
    }

    private applyDecorationBubbleLayout(): void {
        const label = this.badgeLabel;
        const labelTransform = this.badgeLabelTransform ?? label.node.getComponent(UITransform);
        label.overflow = Label.Overflow.NONE;
        const update = label.updateRenderData;
        if (typeof update === 'function') update.call(label, true);
        const textWidth = labelTransform ? labelTransform.contentSize.width : 0;
        const width = territoryDecorationBubbleWidth(textWidth);
        this.levelBubbleTransform.setContentSize(width, MAP_MARKER_BUBBLE_HEIGHT);
        if (labelTransform) labelTransform.setContentSize(width, TERRITORY_MONSTER_BUBBLE_LINE_HEIGHT);
        label.overflow = Label.Overflow.SHRINK;
        label.node.setPosition(0, TERRITORY_DECORATION_BUBBLE_TEXT_Y, 0);
    }

    private hideLevelBubbleLayers(): void {
        this.badgeLabel.node.active = false;
        this.levelBubbleLevelLabel.node.active = false;
        this.levelBubbleAvatarFrameSprite.node.active = false;
        this.levelBubbleIconSprite.node.active = false;
        this.levelBubbleLevelBadgeSprite.node.active = false;
    }

    private renderChestBubble(
        frame: SpriteFrame | null, icon: SpriteFrame | null, text: string, textColor: Color | null,
    ): void {
        if (frame) this.chestBubbleSprite.spriteFrame = frame;
        if (icon) this.chestBubbleIconSprite.spriteFrame = icon;
        this.chestBubbleLabel.string = text;
        const color = textColor ?? this.defaultChestBubbleTextColor;
        if (color && !this.chestBubbleLabel.color.equals(color)) this.chestBubbleLabel.color = color;
        this.applyLevelBubblePosition();
    }

    private themeLevelBubbleLabel(): void {
        const transform = this.badgeLabelTransform ?? this.badgeLabel.node.getComponent(UITransform);
        this.badgeLabel.fontSize = MAP_MARKER_BADGE_FONT_SIZE;
        this.badgeLabel.lineHeight = MAP_MARKER_BADGE_LINE_HEIGHT;
        this.badgeLabel.isBold = MAP_MARKER_BADGE_BOLD;
        this.badgeLabel.spacingX = MAP_MARKER_BADGE_SPACING_X;
        this.badgeLabel.enableOutline = false;
        this.badgeLabel.outlineWidth = 0;
        this.badgeLabel.color = Color.WHITE;
        if (transform) transform.setContentSize(MAP_MARKER_BADGE_WIDTH, MAP_MARKER_BADGE_HEIGHT);
        this.badgeLabel.horizontalAlign = Label.HorizontalAlign.CENTER;
        this.badgeLabel.verticalAlign = Label.VerticalAlign.CENTER;
        this.badgeLabel.overflow = Label.Overflow.SHRINK;
        const opacity = this.badgeLabelOpacity ?? this.badgeLabel.node.getComponent(UIOpacity);
        if (opacity) opacity.opacity = 255;
    }

    private applyLevelBubbleLayout(
        iconFrame: SpriteFrame | null,
        isPortrait = false,
        avatarFrame: SpriteFrame | null = null,
        levelFrame: SpriteFrame | null = null,
        level = 0,
        pvpBadge = false,
    ): void {
        const plate = this.levelBubbleAvatarFrameSprite;
        plate.node.active = isPortrait && avatarFrame !== null;
        if (avatarFrame) plate.spriteFrame = avatarFrame;
        const levelBadge = this.levelBubbleLevelBadgeSprite;
        levelBadge.node.active = isPortrait && levelFrame !== null && level > 0;
        if (levelFrame) levelBadge.spriteFrame = levelFrame;
        const icon = this.levelBubbleIconSprite;
        if (!iconFrame) {
            icon.node.active = false;
            this.badgeLabel.node.setPosition(0, MAP_MARKER_BADGE_TEXT_Y, 0);
            return;
        }
        icon.spriteFrame = iconFrame;
        icon.node.active = true;
        const iconSize = pvpBadge ? TERRITORY_PVP_CLEAR_BUBBLE_ICON_SIZE
            : isPortrait ? TERRITORY_PVP_BUBBLE_PORTRAIT_SIZE : 0;
        this.levelBubbleIconTransform.setContentSize(iconSize, iconSize);
        if (pvpBadge) {
            icon.node.setPosition(0, TERRITORY_PVP_CLEAR_BUBBLE_ICON_Y, 0);
            return;
        }
        if (isPortrait) {
            const point = territoryPvpBubblePortraitPosition(iconFrame, iconSize);
            icon.node.setPosition(point.x, point.y, 0);
        }
    }

    private applyLevelBubblePosition(): void {
        const offsets = this.localOffsets;
        if (!offsets) return;
        const top = this.mapY + this.guideShiftY + this.modelTopOffset();
        if (this.levelBubbleAnchorHeight > 0) {
            const bossX = this.mapX + this.guideShiftX;
            this.placeBubble(this.levelBubbleNode, this.levelBubbleTransform, bossX, top, this.mapZ,
                TERRITORY_BOSS_BUBBLE_GAP_PX);
            this.placeBubble(this.chestBubbleNode, this.chestBubbleTransform,
                bossX + this.chestBubbleShakeX, top, this.mapZ, TERRITORY_BOSS_BUBBLE_GAP_PX);
            return;
        }
        const x = this.mapX + this.guideShiftX + offsets.icon.x;
        const z = this.mapZ + offsets.icon.z;
        this.placeBubble(this.levelBubbleNode, this.levelBubbleTransform, x, top, z);
        this.placeBubble(this.chestBubbleNode, this.chestBubbleTransform, x + this.chestBubbleShakeX, top, z);
    }

    modelTopOffset(): number {
        const offsets = this.localOffsets;
        if (this.conditionMode && !this.levelBubbleAnchorFrame) return this.conditionBlockTop();
        if (!offsets) return 0;
        const anchorTop = this.bubbleAnchorTop();
        if (anchorTop !== null) return anchorTop;
        if (this.levelBubbleAnchorHeight > 0) return this.levelBubbleAnchorHeight;
        const ownFrame = this.iconSprite.enabled === false ? null : this.iconSprite.spriteFrame;
        const anchorFrame = this.levelBubbleAnchorFrame ?? ownFrame;
        const anchorScale = this.levelBubbleAnchorFrame
            ? this.previewAnchorScale() : this.iconBaseScale;
        const height = anchorFrame && anchorFrame.originalSize.height > 0
            ? anchorFrame.rect.height * this.iconTransform.contentSize.height
                / anchorFrame.originalSize.height * anchorScale : 0;
        const resolvedHeight = height > 0 ? height : this.visibleHeightByFrame(anchorFrame);
        const lift = this.bottomAnchored ? resolvedHeight / 2 - TERRITORY_BOTTOM_ANCHOR_DROP_PX : 0;
        const frameTop = offsets.icon.y + lift + resolvedHeight / 2 + this.iconLift;
        return Math.max(frameTop, this.subtreeTopOffset());
    }

    private conditionBlockTop(): number {
        const iconHeight = this.readCaptionIconHeight() * CONDITION_ICON_SCALE;
        const chestHeight = this.conditionChestHeight > 0
            ? this.conditionChestHeight * TERRITORY_CONDITION_CHEST_SCALE : 0;
        const block = territoryConditionBlockLayout(iconHeight, chestHeight);
        return block.chestY !== 0 ? block.chestY + chestHeight / 2 : block.rowY + iconHeight / 2;
    }

    private visibleHeightByFrame(frame: SpriteFrame | null): number {
        const rect = frame?.rect;
        if (!rect || !(rect.width > 0) || !(rect.height > 0)) return 0;
        return rect.height * this.iconNormFactor(rect.width, rect.height) * this.iconSizeScale;
    }

    private iconNormFactor(visibleWidth: number, visibleHeight: number): number {
        const base = this.iconHeightFit ? visibleHeight : visibleWidth;
        return base > 0 ? BUILDING_VISIBLE_WIDTH / base : 1;
    }

    private bubbleAnchorTop(): number | null {
        const anchor = this.findBubbleAnchor(this.iconSprite.node) ?? this.findBubbleAnchor(this.node);
        if (!anchor) return null;
        const world = anchor.worldPosition;
        const local = this.stationLocalY(world ? world.y : 0);
        return Number.isFinite(local) ? local : null;
    }

    private findBubbleAnchor(root: Node | null): Node | null {
        if (!root || root.isValid === false || root.activeInHierarchy === false) return null;
        const stack = this.topWalk;
        stack.length = 0;
        stack.push(root);
        while (stack.length) {
            const node = stack.pop();
            if (!node) break;
            if (node.name === TERRITORY_MODEL_BUBBLE_ANCHOR) return node;
            this.pushVisibleChildren(node, stack);
        }
        return null;
    }

    private pushVisibleChildren(node: Node, stack: Node[]): void {
        const children = node.children;
        if (!children || !children.length) return;
        for (const child of children) {
            if (child && child.activeInHierarchy !== false) stack.push(child);
        }
    }

    private subtreeTopOffset(): number {
        let top = Number.NEGATIVE_INFINITY;
        const stack = this.topWalk;
        stack.length = 0;
        stack.push(this.iconSprite.node);
        while (stack.length) {
            const node = stack.pop();
            if (!node) break;
            const measured = this.spriteTopOffset(node);
            if (measured !== null && measured > top) top = measured;
            this.pushVisibleChildren(node, stack);
        }
        return Number.isFinite(top) ? top : 0;
    }

    private spriteTopOffset(node: Node): number | null {
        if (node.activeInHierarchy === false) return null;
        const sprite = node.getComponent(Sprite);
        const transform = node.getComponent(UITransform);
        const frame = sprite?.spriteFrame;
        const canvas = frame?.originalSize;
        const trimmed = frame?.rect;
        const size = transform?.contentSize;
        if (!sprite || !transform || !frame || !canvas || !trimmed || !size) return null;
        if (sprite.enabled === false) return null;
        if (!(canvas.height > 0) || !(size.height > 0) || !(trimmed.height > 0)) return null;
        const worldScale = node.worldScale;
        const scaleY = worldScale ? worldScale.y : 1;
        if (!(scaleY > 0)) return null;
        const canvasScaleY = size.height / canvas.height;
        const topWorld = node.worldPosition.y
            + (trimmed.height / 2 + frame.offset.y) * canvasScaleY * scaleY;
        const local = this.stationLocalY(topWorld);
        return Number.isFinite(local) ? local : null;
    }

    private stationLocalY(worldY: number): number {
        const root = this.node;
        const scaleY = root.worldScale ? root.worldScale.y : 1;
        return (worldY - root.worldPosition.y) / (scaleY > 0 ? scaleY : 1);
    }

    private placeBubble(
        node: Node,
        transform: UITransform,
        x: number,
        top: number,
        z: number,
        gap = MAP_MARKER_BADGE_GAP_PX,
    ): void {
        const scaleY = node.scale && node.scale.y > 0 ? node.scale.y : 1;
        const bubbleHeight = (transform.contentSize.height > 0
            ? transform.contentSize.height : MAP_MARKER_BUBBLE_HEIGHT) * scaleY;
        const y = mapMarkerBadgeY(top, bubbleHeight, gap);
        const pos = node.position;
        if (pos && pos.x === x && pos.y === y && pos.z === z) return;
        node.setPosition(x, y, z);
    }

    private previewAnchorScale(): number {
        const frame = this.levelBubbleAnchorFrame;
        const nodeSize = this.iconTransform.contentSize;
        const canvas = frame?.originalSize;
        const trimmed = frame?.rect;
        if (!frame || !canvas || !trimmed || !(canvas.width > 0) || !(trimmed.width > 0)
            || !(nodeSize.width > 0)) return 1;
        const visibleWidth = trimmed.width * nodeSize.width / canvas.width;
        return (visibleWidth > 0 ? BUILDING_VISIBLE_WIDTH / visibleWidth : 1) * this.iconSizeScale;
    }

    private readonly handleClick = (): void => {
        if (!this.clickable) return;
        if (this.seriesTapLoops > 0 && !this.site) {
            this.playSeriesAnimation();
            return;
        }
        if (this.tapBubbleText !== '' && !this.site) {
            this.toggleDecorationBubble();
            return;
        }
        if (this.chapterEntry || this.site) {
            EventMgr.instance.emit(TERRITORY_EVENTS.STATION_TAP, { target: this.site });
        }
    };

    playSeriesAnimation(loops: number = this.seriesTapLoops): boolean {
        const node = this.seriesNode;
        if (!node || !node.isValid) return false;
        const animation = node.getComponent(Animation);
        const clip = animation ? animation.defaultClip : null;
        if (!animation || !clip) return false;
        animation.stop();
        animation.play(clip.name);
        const state = animation.getState(clip.name);
        if (!state) return false;
        const rounds = Math.max(1, Math.floor(Number(loops) || 0));
        state.repeatCount = rounds;
        return true;
    }

    toggleDecorationBubble(): boolean {
        if (this.tapBubbleText === '') return false;
        this.playTapShake();
        this.tapBubbleElapsed = this.tapBubbleElapsed >= 0 ? -1 : 0;
        this.setAnimationActive('tapBubble', this.tapBubbleElapsed >= 0);
        if (this.lastContent) this.render(this.lastContent);
        return true;
    }

    private playTapShake(): void {
        this.tapShakeElapsed = 0;
        this.tapShakeOffsetX = 0;
        this.setAnimationActive('tapShake', true);
    }

    private stepTapShake(deltaTime: number): void {
        if (this.tapShakeElapsed < 0) return;
        const step = Number.isFinite(deltaTime) && deltaTime > 0 ? deltaTime : 0;
        const elapsed = this.tapShakeElapsed + step;
        if (elapsed >= TERRITORY_TAP_SHAKE_SECONDS) {
            this.tapShakeElapsed = -1;
            this.tapShakeOffsetX = 0;
            this.writeIconPosition();
            this.setAnimationActive('tapShake', false);
            return;
        }
        this.tapShakeElapsed = elapsed;
        this.tapShakeOffsetX = territoryTapShakeOffsetX(elapsed);
        this.writeIconPosition();
    }

    private stepChestBubbleShake(deltaTime: number): void {
        if (!this.chestBubbleNode.active) return;
        const step = Number.isFinite(deltaTime) && deltaTime > 0 ? deltaTime : 0;
        this.chestBubbleShakeClock += step;
        const offset = uiIdleShakeFactor(this.chestBubbleShakeClock) * TERRITORY_CHEST_BUBBLE_SHAKE_PX;
        if (offset === this.chestBubbleShakeX) return;
        this.chestBubbleShakeX = offset;
        this.applyLevelBubblePosition();
    }

    private resetChestBubbleShake(): void {
        this.chestBubbleShakeClock = 0;
        this.chestBubbleShakeX = 0;
    }

    private stepTapBubble(deltaTime: number): void {
        if (this.tapBubbleElapsed < 0) return;
        const step = Number.isFinite(deltaTime) && deltaTime > 0 ? deltaTime : 0;
        const elapsed = this.tapBubbleElapsed + step;
        if (elapsed >= TERRITORY_DECORATION_BUBBLE_SECONDS) {
            this.tapBubbleElapsed = -1;
            this.setAnimationActive('tapBubble', false);
            if (this.lastContent) this.render(this.lastContent);
            return;
        }
        this.tapBubbleElapsed = elapsed;
    }

    private setIcon(frame: SpriteFrame | null): void {
        this.iconSprite.spriteFrame = frame;
        this.iconSprite.enabled = frame !== null && this.seriesNode === null;
    }

    private applySeriesVisual(prefab: Prefab | null): void {
        if (this.seriesNode !== null && this.seriesSource === prefab) {
            const lift = this.seriesBottomLift(this.seriesNode);
            if (this.seriesNode.position.y !== lift) this.seriesNode.setPosition(0, lift, 0);
            return;
        }
        if (this.seriesNode !== null) {
            if (this.seriesNode.isValid) this.seriesNode.destroy();
            this.seriesNode = null;
            this.seriesSource = null;
            this.spawnOpacities = null;
        }
        if (prefab) {
            const node = instantiate(prefab);
            node.setParent(this.iconSprite.node);
            node.setScale(1, 1, 1);
            node.setPosition(0, this.seriesBottomLift(node), 0);
            const opacity = node.getComponent(UIOpacity) ?? node.addComponent(UIOpacity);
            opacity.opacity = Math.round(this.spawnOpacity * 255);
            this.seriesNode = node;
            this.seriesSource = prefab;
            this.spawnOpacities = null;
        }
        this.setIcon(this.iconSprite.spriteFrame);
    }

    private applyChestAura(prefab: Prefab | null): void {
        if (this.auraNode !== null && this.auraSource === prefab) return;
        if (this.auraNode !== null) {
            if (this.auraNode.isValid) this.auraNode.destroy();
            this.auraNode = null;
            this.auraSource = null;
            this.spawnOpacities = null;
        }
        if (!prefab) return;
        const node = instantiate(prefab);
        node.setParent(this.iconSprite.node);
        const pose = territoryMonsterBoxAuraMapPose(this.iconTransform.contentSize.width);
        node.setPosition(pose.x, pose.y, 0);
        node.setScale(pose.scaleX, pose.scaleY, 1);
        const opacity = node.getComponent(UIOpacity) ?? node.addComponent(UIOpacity);
        opacity.opacity = Math.round(this.spawnOpacity * 255);
        this.auraNode = node;
        this.auraSource = prefab;
        this.spawnOpacities = null;
    }

    private seriesBottomLift(seriesNode: Node): number {
        const iconFrame = this.iconSprite.spriteFrame;
        const sprite = seriesNode.getComponent(Sprite);
        const seriesFrame = sprite ? sprite.spriteFrame : null;
        const seriesTransform = seriesNode.getComponent(UITransform);
        if (!iconFrame || !seriesFrame || !seriesTransform) return 0;
        return territorySeriesBottomLift(
            {
                nodeHeight: this.iconTransform.contentSize.height,
                canvasHeight: iconFrame.originalSize.height,
                offsetY: iconFrame.offset.y,
                trimHeight: iconFrame.rect.height,
            },
            {
                nodeHeight: seriesTransform.contentSize.height,
                canvasHeight: seriesFrame.originalSize.height,
                offsetY: seriesFrame.offset.y,
                trimHeight: seriesFrame.rect.height,
            },
        );
    }

    dispose(): void {
        if (this.isDisposed) return;
        this.isDisposed = true;
        this.buildingShakeElapsed = -1;
        this.buildingShakeX = 1;
        this.buildingShakeY = 1;
        this.conditionSpawnScale = 1;
        this.activeAnimations.clear();
        this.resetSilverChestPop();
        this.levelBubbleAnchorFrame = null;
        this.levelBubbleAnchorHeight = 0;
        if (this.button && this.button.isValid !== false && this.button.node?.isValid) {
            this.button.node.off(Button.EventType.CLICK, this.handleClick, this);
        }
        if (this.levelBubbleButton && this.levelBubbleButton.isValid !== false && this.levelBubbleButton.node?.isValid) {
            this.levelBubbleButton.node.off(Button.EventType.CLICK, this.handleClick, this);
        }
        if (this.chestBubbleButton && this.chestBubbleButton.isValid !== false && this.chestBubbleButton.node?.isValid) {
            this.chestBubbleButton.node.off(Button.EventType.CLICK, this.handleClick, this);
        }
        for (const visual of [
            this.iconSprite?.node ?? null,
            this.captionSprite?.node ?? null,
            this.conditionChestSprite?.node ?? null,
            this.captionLabel?.node ?? null,
            this.levelBubbleNode,
            this.chestBubbleNode,
        ]) {
            if (visual?.isValid && visual.parent !== this.node) visual.destroy();
        }
        this.conditionChestHeight = 0;
        if (this.seriesNode && this.seriesNode.isValid) this.seriesNode.destroy();
        this.seriesNode = null;
        this.seriesSource = null;
        if (this.auraNode && this.auraNode.isValid) this.auraNode.destroy();
        this.auraNode = null;
        this.auraSource = null;
        if (this.mowerSmokeNode && this.mowerSmokeNode.isValid) this.mowerSmokeNode.destroy();
        this.mowerSmokeNode = null;
        this.mowerSmokeSprite = null;
        this.mowerSmokeFrames = null;
        this.mowerIdleActive = false;
        this.mowerIdleElapsed = 0;
        this.mowerIdleStretchX = 1;
        this.mowerIdleStretchY = 1;
        this.seriesTapLoops = 0;
        this.tapBubbleText = '';
        this.tapBubbleElapsed = -1;
        this.tapShakeElapsed = -1;
        this.tapShakeOffsetX = 0;
        this.spawnOpacities = null;
        this.scatterTrees = EMPTY_SCATTER;
        this.scatterNodes.length = 0;
        this.scatterSprites.length = 0;
        this.scatterTransforms.length = 0;
        this.hasMapPosition = false;
        this.site = null;
        this.lastContent = null;
        this.chestHintOffsetY = 0;
        this.hintBubbleSuppressed = false;
    }

    protected onDestroy(): void {
        this.isDisposed = true;
        this.activeAnimations.clear();
        this.spawnOpacities = null;
        this.site = null;
        this.lastContent = null;
        this.mowerSmokeNode = null;
        this.mowerSmokeSprite = null;
        this.mowerSmokeFrames = null;
        this.mowerIdleActive = false;
        this.mowerIdleElapsed = 0;
        this.mowerIdleStretchX = 1;
        this.mowerIdleStretchY = 1;
    }
}
