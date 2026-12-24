import type { IZCBattleRenderModel } from '../application/ZCBattleRuntimeContract';
import { _decorator, Button, Color, Component, easing, EventMouse, EventTouch, game, instantiate, Label, Layout, Node, ScrollView, Sprite, SpriteFrame, UIOpacity, UITransform, Vec3, view, type Prefab, Widget } from 'cc';
import { ZCGameHudScoreSlot } from './ZCGameHudScoreSlot';
import { ZCGameHudPlayerRow } from './ZCGameHudPlayerRow';
import { VirtualScrollView } from '../../../vscrollview/VScrollView';
import { HeadArt } from '../../HeadArt';
import type { IRankSeatProfile } from '../model/ZCRankBoard';
import { ZCOwner, ZC_MAP_ZOOM_MAX_DEFAULT, ZC_MAP_ZOOM_MIN_DEFAULT, type ZCHexConfig } from '../model/ZCMapConfig';

import { mapToViewX, mapToViewY, ZC_HEX_VIEW_WIDTH, ZC_HEX_VIEW_HEIGHT, ZC_MAP_PRESENTATION_SCALE, zcMapSettleScaleOf } from './ZCGameViewUtil';
import { ZCGameUiEvent } from '../application/ZCGameHudEvents';

import { reportGuideComplete } from '../../guide/application/GuideEvents';
import { EventMgr } from '../../../framework/event/EventMgr';
import {
    createZCUISpineBannerNode,
    destroyZCUISpineBanner,
    isZCUISpineBannerAlive,
    type IZCUISpineBannerNode,
} from './ZCUISpineBannerFx';
import { zcUiBannerClipSecondsOf } from './ZCUISpineBannerStyle';
import {
    ZC_BATTLE_START_ANIMATION,
    ZC_BATTLE_START_CENTER_OFFSET_Y,
    ZC_BATTLE_START_FALLBACK_SECONDS,
} from './ZCBattleStartStyle';
import {
    ZC_BOSS_WARNING_ANIMATION,
    ZC_BOSS_WARNING_CENTER_OFFSET_Y,
    ZC_BOSS_WARNING_FALLBACK_SECONDS,
    zcShouldPlayBossWarning,
} from './ZCBossWarningStyle';
import type { ZCDefenceWaveProgress } from '../model/ZCGameModel';
import {
    ZC_ARTIFACT_WATER_IMPACT_SECONDS,
    zcArtifactWaterFrame,
    zcArtifactWaterScale,
} from '../model/ZCArtifactWaterFx';
import { ZC_ARTIFACT_GLOW_COLOR, ZC_COUNTDOWN_COLORS, ZC_EFFECT_COLORS, zcMutableColor } from './ZCTheme';
import { ZCGameStatus, ZCUnitBattleState } from '../model/ZCGameTypes';

const { ccclass, property } = _decorator;
const BATTLE_WARNING_SECONDS = 10;
const BATTLE_URGENT_SECONDS = 3;

const ARTIFACT_ICON_TARGET_SIZE = 58;

export const ARTIFACT_GLOW_WIDTH_PX = 3;

export const ARTIFACT_GLOW_PERIOD_SECONDS = 1.8;

export const ARTIFACT_GLOW_MIN_OPACITY = 120;
export const ARTIFACT_GLOW_MAX_OPACITY = 255;

export const ARTIFACT_BURST_SECONDS = 0.45;

export const ARTIFACT_BURST_SCALE = 1.55;

export const ARTIFACT_BURST_WIDTH_PX = 5;
export const ARTIFACT_BURST_START_OPACITY = 235;

export function zcArtifactGlowOpacity(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed < 0) return ARTIFACT_GLOW_MIN_OPACITY;
    const phase = (elapsed % ARTIFACT_GLOW_PERIOD_SECONDS) / ARTIFACT_GLOW_PERIOD_SECONDS;
    const wave = 0.5 - 0.5 * Math.cos(Math.PI * 2 * phase);
    return Math.round(ARTIFACT_GLOW_MIN_OPACITY + (ARTIFACT_GLOW_MAX_OPACITY - ARTIFACT_GLOW_MIN_OPACITY) * wave);
}

export function zcArtifactBurstOpacity(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= ARTIFACT_BURST_SECONDS) return 0;
    const progress = elapsed / ARTIFACT_BURST_SECONDS;
    return Math.round(ARTIFACT_BURST_START_OPACITY * (1 - progress) * (1 - progress));
}

export function zcArtifactBurstScale(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed < 0) return 1;
    const progress = Math.min(1, elapsed / ARTIFACT_BURST_SECONDS);
    const eased = 1 - (1 - progress) * (1 - progress);
    return 1 + (ARTIFACT_BURST_SCALE - 1) * eased;
}

export const ZC_GOLD_DENY_LIFT_PIXELS = 2;

export const ZC_GOLD_DENY_POP_SCALE = 1.35;

const ZC_GOLD_DENY_BOUNCE_SECONDS = 0.36;

const ZC_GOLD_DENY_FLASH_STEPS = 6;

const ZC_GOLD_DENY_FLASH_STEP_SECONDS = 0.06;

const ZC_GOLD_DENY_LABEL_COLOR = ZC_EFFECT_COLORS.goldDenyLabel;

function goldDenyEasedAt(elapsed: number, index: number): number {
    const beat = ZC_GOLD_DENY_BOUNCE_SECONDS / 4;
    const local = Math.min(1, Math.max(0, (elapsed - index * beat) / beat));
    return index % 2 === 0 ? easing.quadOut(local) : easing.quadIn(local);
}

export function zcGoldDenyBounceScale(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= ZC_GOLD_DENY_BOUNCE_SECONDS) return 1;
    const pop = ZC_GOLD_DENY_POP_SCALE;
    const index = Math.min(3, Math.floor(elapsed / (ZC_GOLD_DENY_BOUNCE_SECONDS / 4)));
    const eased = goldDenyEasedAt(elapsed, index);
    if (index === 0) return 1 + (pop - 1) * eased;
    if (index === 1) return pop + (1 - pop) * eased;
    if (index === 2) return 1 + (pop * 0.8 - 1) * eased;
    return pop * 0.8 + (1 - pop * 0.8) * eased;
}

export function zcGoldDenyBounceLift(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= ZC_GOLD_DENY_BOUNCE_SECONDS) return 0;
    const lift = ZC_GOLD_DENY_LIFT_PIXELS;
    const index = Math.min(3, Math.floor(elapsed / (ZC_GOLD_DENY_BOUNCE_SECONDS / 4)));
    const eased = goldDenyEasedAt(elapsed, index);
    if (index === 0) return lift * eased;
    if (index === 1) return lift * (1 - eased);
    if (index === 2) return lift * 0.5 * eased;
    return lift * 0.5 * (1 - eased);
}

type TCameraAnimationKind = 'mapIntro' | 'mapHold' | 'settlement' | 'artifactOut' | 'artifactReturn';

interface ICameraAnimation {

    readonly kind: TCameraAnimationKind;
    readonly startedAt: number;
    readonly delay: number;
    readonly duration: number;
    readonly fromScale: number;
    readonly fromX: number;
    readonly fromY: number;
    readonly toScale: number;
    readonly toX: number;
    readonly toY: number;
}

export const ZC_MAP_HOME_CENTER_OFFSET_Y = 100;

const ZC_MAP_ZOOM_WHEEL_STEP = 0.12;

@ccclass('ZCGameHUDView')
export class ZCGameHUDView extends Component {

    private static readonly MAP_EDGE_MARGIN_X = 80;
    private static readonly MAP_EDGE_MARGIN_Y = 230;

    private static readonly MAP_OVERVIEW_PADDING = 36;

    private static readonly MAP_OVERVIEW_HOLD_SECONDS = 0.45;

    private static readonly MAP_ZOOM_DURATION_SECONDS = 0.9;

    private static readonly MAP_SETTLEMENT_ZOOM_SECONDS = 0.55;

    private static readonly MAP_ARTIFACT_ZOOM_SECONDS = 0.45;

    private static readonly MAP_ARTIFACT_IMPACT_TEXT_SECONDS = 0.85;

    @property({ type: ScrollView, group: '地图', tooltip: 'MapScrollView；对局期间由 HUD 统一处理二维拖动' })
    mapScrollView: ScrollView = null!;
    @property({ type: Node, group: '地图', tooltip: 'MapScrollView/view：裁切和触摸区域' })
    mapViewport: Node = null!;
    @property({ type: Node, group: '地图', tooltip: 'MapScrollView/view/content：地块、单位和城墙挂载点' })
    mapLayer: Node = null!;
    @property({ type: Node, group: '地图', tooltip: 'MapScrollView/view/content/Background：按最远镜头等比铺满' })
    mapBackground: Node = null!;

    @property({ type: Layout, group: '顶部信息', tooltip: 'TopInfoPanel/ScoreLayout：居中的分数格排列' })
    scoreLayout: Layout = null!;
    @property({ type: ZCGameHudScoreSlot, group: '顶部信息', tooltip: 'TopInfoPanel/ScoreLayout/Score1：第 1 席地块数' })
    scoreSlot1: ZCGameHudScoreSlot = null!;
    @property({ type: ZCGameHudScoreSlot, group: '顶部信息', tooltip: 'TopInfoPanel/ScoreLayout/Score2：第 2 席地块数' })
    scoreSlot2: ZCGameHudScoreSlot = null!;
    @property({ type: ZCGameHudScoreSlot, group: '顶部信息', tooltip: 'TopInfoPanel/ScoreLayout/Score3：第 3 席地块数' })
    scoreSlot3: ZCGameHudScoreSlot = null!;
    @property({ type: ZCGameHudScoreSlot, group: '顶部信息', tooltip: 'TopInfoPanel/ScoreLayout/Score4：第 4 席地块数' })
    scoreSlot4: ZCGameHudScoreSlot = null!;
    @property({ type: Label, group: '顶部信息', tooltip: 'TopInfoPanel/time/timeLab：剩余时间 mm:ss' })
    timeLabel: Label = null!;

    @property({ type: VirtualScrollView, group: '玩家列表', tooltip: 'PlayerList：左侧玩家列表（纵向虚拟列表）' })
    playerList: VirtualScrollView = null!;

    @property({ type: Widget, group: '玩家列表', tooltip: 'PlayerList 的顶部对齐组件' })
    playerListWidget: Widget = null!;

    @property({ group: '玩家列表', tooltip: '选点时名单距顶边，避开落点提示条' })
    spawnListTop = 224;

    private battleListTop = 0;

    @property({ type: Node, group: '底部信息', tooltip: 'BottomInfoPanel/CoinPanel：金币栏面板，中立资源金币飞行的落点' })
    coinPanel: Node = null!;
    @property({ type: Node, group: '底部信息', tooltip: 'BottomInfoPanel/CoinPanel/coin：金币图标，金币不足时跳动' })
    goldIcon: Node = null!;
    @property({ type: Label, group: '底部信息', tooltip: 'BottomInfoPanel/CoinPanel/GoldLabel：只显示金币数' })
    goldLabel: Label = null!;
    @property({ type: Button, group: '底部信息', tooltip: 'BottomInfoPanel/ArtifactButton' })
    artifactButton: Button = null!;
    @property({ type: Sprite, group: '底部信息', tooltip: 'ArtifactButton/ArtifactIcon：不可释放时置灰' })
    artifactIcon: Sprite = null!;
    @property({ type: Sprite, group: '底部信息', tooltip: 'ArtifactButton/ArtifactChargeFill：充能进度环' })
    artifactProgress: Sprite = null!;
    @property({ type: Label, group: '底部信息', tooltip: 'ArtifactButton/ArtifactCountLabel：已存次数 ×N' })
    artifactCountLabel: Label = null!;
    @property({ type: Sprite, group: '底部信息', tooltip: 'ArtifactButton/Glow：可释放时的边缘光环（prim_ring 染色）' })
    artifactGlow: Sprite = null!;
    @property({ type: UIOpacity, group: '底部信息', tooltip: 'ArtifactButton/Glow 的 UIOpacity：呼吸只改它' })
    artifactGlowOpacity: UIOpacity = null!;
    @property({ type: Sprite, group: '底部信息', tooltip: 'ArtifactButton/GlowBurst：拿到一次次数时的扩散光环（prim_ring 染色）' })
    artifactBurst: Sprite = null!;
    @property({ type: UIOpacity, group: '底部信息', tooltip: 'ArtifactButton/GlowBurst 的 UIOpacity：爆发淡出只改它' })
    artifactBurstOpacity: UIOpacity = null!;

    @property({ type: Button, group: '左侧功能', tooltip: 'leftPanel/RankBtn：柱状图按钮，打开战斗统计（原局内排行榜入口已移除）' })
    rankButton: Button = null!;
    @property({ type: Button, group: '左侧功能', tooltip: 'leftPanel/ZhiNanBtn' })
    guideButton: Button = null!;
    @property({ type: Button, group: '左侧功能', tooltip: 'leftPanel/RunAwayBtn：不等同于重开' })
    retreatButton: Button = null!;
    @property({ type: Button, group: '左侧功能', tooltip: 'leftPanel/ResetCameraBtn：镜头一键复位到初始点位' })
    resetCameraButton: Button = null!;

    @property({ type: Node, group: '选点收起', tooltip: 'TopInfoPanel：选点阶段整体隐藏' })
    topInfoPanel: Node = null!;
    @property({ type: Node, group: '选点收起', tooltip: 'BottomInfoPanel：选点阶段整体隐藏' })
    bottomInfoPanel: Node = null!;
    @property({ type: Node, group: '选点收起', tooltip: 'leftPanel：选点阶段整体隐藏' })
    leftPanel: Node = null!;

    private seatProfiles: Map<ZCOwner, IRankSeatProfile> = new Map();

    private readonly headFrames: Map<ZCOwner, SpriteFrame> = new Map();

    private rowOwners: readonly ZCOwner[] = [];

    private readonly rowCounts: number[] = [0, 0, 0, 0];

    private readonly rowAliveCounts: number[] = [0, 0, 0, 0];

    private rowUnitCap = 0;

    private rowUnitTextOf: ((owner: ZCOwner, index: number) => string | null) | null = null;

    private rowDeadOf: ((owner: ZCOwner, index: number) => boolean) | null = null;

    private defenceMode = false;

    private spawnSelectionMode = false;
    private mapOffsetX = 0;
    private mapOffsetY = 0;

    private mapFocus: { x: number; y: number } | null = null;

    private mapZoomMin = ZC_MAP_ZOOM_MIN_DEFAULT;
    private mapZoomMax = ZC_MAP_ZOOM_MAX_DEFAULT;

    private pinchStartDistance = 0;

    private pinchStartScale = ZC_MAP_PRESENTATION_SCALE;

    private viewportTransform: UITransform | null = null;
    private mapDragDistance = 0;
    private mapDragMoved = false;

    private mapMultiTouch = false;
    private mapIntroPlayed = false;
    private mapIntroPlaying = false;

    private tutorialCameraHeld = false;

    private mapIntroHolding = false;

    private battleStartPrefab: Prefab | null = null;
    private battleStartBanner: IZCUISpineBannerNode | null = null;

    private battleStartPlayed = false;

    private bossWarningPrefab: Prefab | null = null;
    private bossWarningBanner: IZCUISpineBannerNode | null = null;

    private bossWarningWaveId: number | null = null;

    private bossWarningProgress: Readonly<ZCDefenceWaveProgress> | null = null;

    private artifactWaterPrefab: Prefab | null = null;
    private artifactWaterFrames: readonly SpriteFrame[] = [];

    private artifactWaterFx: { node: Node; sprite: Sprite; startedAt: number } | null = null;
    private settlementOverviewRequested = false;
    private settlementOverviewDone = false;

    private artifactCameraBusy = false;
    private artifactReady = false;

    private artifactGlowActive = false;
    private artifactGlowClock = 0;
    private artifactGlowApplied = -1;

    private artifactGlowDrawnKey = '';

    private artifactClock = 0;
    private artifactBurstStartedAt: number | null = null;
    private artifactBurstApplied = -1;

    private artifactUsesApplied: number | null = null;
    private playing = true;

    private animationClock = 0;

    private cameraAnimation: ICameraAnimation | null = null;

    private goldDenyBounceStartedAt: number | null = null;
    private goldDenyFlashStep = 0;
    private goldDenyIconRestPos: Vec3 | null = null;
    private goldDenyLabelRestColor: Color | null = null;

    get dragMoved(): boolean { return this.mapDragMoved; }

    get settlementOverviewSettled(): boolean { return this.settlementOverviewDone; }

    private get mapCameraBusy(): boolean {
        return this.mapIntroPlaying
            || this.artifactCameraBusy
            || (this.settlementOverviewRequested && !this.settlementOverviewDone);
    }

    setMapFocus(focus: { x: number; y: number } | null): void {
        this.mapFocus = focus;
    }

    setMapZoomRange(min: number, max: number): void {
        const previousMin = this.mapZoomMin;
        this.mapZoomMin = Math.min(min, max);
        this.mapZoomMax = Math.max(min, max);

        if (previousMin !== this.mapZoomMin) this.fitMapBackground();

        this.applyMapZoom(Math.abs(this.mapLayer.scale.x) || ZC_MAP_PRESENTATION_SCALE);
    }

    resetCamera(): void {

        this.pinchStartDistance = 0;
        this.resetMapPosition();
    }

    initialize(options?: { deferMapIntro?: boolean }): void {

        this.stopGoldDenyFx();
        this.goldDenyIconRestPos = null;
        this.goldDenyLabelRestColor = null;

        this.viewportTransform = null;

        this.playerList.renderItemFn = this.fillPlayerRow.bind(this);
        this.resetMapPosition();
        if (options && options.deferMapIntro) this.showSpawnSelectionMap();
        else if (!this.mapIntroPlayed) this.playMapIntro();
        this.updateButtons();
    }

    setSpawnSelectionMode(active: boolean): void {
        this.spawnSelectionMode = active;
        this.playerListWidget.top = active ? this.spawnListTop : this.battleListTop;
        this.playerListWidget.updateAlignment();
        const hide = !active;
        this.topInfoPanel.active = hide;
        this.bottomInfoPanel.active = hide;
        this.leftPanel.active = hide;
        if (active) this.showSpawnSelectionMap();
        else {
            this.mapIntroPlayed = false;
            this.playMapIntro();
        }
    }

    private showSpawnSelectionMap(): void {
        this.cancelMapIntroAnimation();
        this.mapIntroPlaying = false;
        this.mapIntroHolding = false;
        const scale = this.mapOverviewScale;
        const center = this.mapCenterAtScale(scale);
        this.mapLayer.setScale(scale, scale, 1);
        this.mapLayer.setPosition(center.x, center.y, 0);
        this.mapOffsetX = center.x;
        this.mapOffsetY = center.y;
        this.clearDrag();
    }

    startSettlementOverview(): void {
        if (this.settlementOverviewRequested) return;
        this.settlementOverviewRequested = true;
        this.settlementOverviewDone = false;

        this.stopArtifactCamera();

        this.cancelMapIntroAnimation();
        this.mapIntroPlaying = false;
        this.mapIntroHolding = false;
        const scale = this.mapOverviewScale;
        const center = this.mapCenterAtScale(scale);
        this.clearDrag();
        this.startCameraAnimation('settlement', scale, center.x, center.y, 0, ZCGameHUDView.MAP_SETTLEMENT_ZOOM_SECONDS);
    }

    setDefenceMode(active: boolean): void {
        this.defenceMode = active;
    }

    setSeatProfiles(
        profiles: Map<ZCOwner, IRankSeatProfile>,
        loadHeadFrame: (avatarId: string) => Promise<SpriteFrame | null> = (avatarId) => HeadArt.loadHeadFrame(avatarId),
    ): void {
        this.seatProfiles = profiles;
        const owners = Array.from(profiles.keys());
        this.paintPlayerRows(owners);
        for (const [owner, profile] of profiles) {
            if (!this.rowOwnerVisible(owner)) continue;
            if (!profile.headKey || this.headFrames.has(owner)) continue;
            void loadHeadFrame(profile.headKey).then((frame) => {
                if (!this.isValid) return;
                if (frame) this.headFrames.set(owner, frame);

                this.repaintPlayerRows();
            });
        }
    }

    private rowOwnerVisible(owner: ZCOwner): boolean {
        return !this.defenceMode || owner === ZCOwner.Player;
    }

    private visiblePlayerRowOwners(owners: readonly ZCOwner[]): readonly ZCOwner[] {
        return this.defenceMode ? owners.filter((owner) => this.rowOwnerVisible(owner)) : owners;
    }

    private paintPlayerRows(
        owners: readonly ZCOwner[],
        unitTextOf?: (owner: ZCOwner, index: number) => string | null,
        deadOf?: (owner: ZCOwner, index: number) => boolean,
        deferRepaint = true,
    ): void {
        this.rowOwners = this.visiblePlayerRowOwners(owners);
        this.rowUnitTextOf = unitTextOf ?? null;
        this.rowDeadOf = deadOf ?? null;
        this.repaintPlayerRows();
        if (!deferRepaint) return;
        this.unschedule(this.repaintPlayerRows);
        this.scheduleOnce(this.repaintPlayerRows, 0);
    }

    private scoreSlotAt(index: number): ZCGameHudScoreSlot | null {
        switch (index) {
            case 0: return this.scoreSlot1;
            case 1: return this.scoreSlot2;
            case 2: return this.scoreSlot3;
            case 3: return this.scoreSlot4;
            default: return null;
        }
    }

    private rowUnitTextOfSlot(_owner: ZCOwner, index: number): string | null {
        const alive = this.rowAliveCounts[index] ?? 0;
        return `${alive}/${this.rowUnitCap}`;
    }

    private rowDeadOfSlot(_owner: ZCOwner, index: number): boolean {
        return (this.rowCounts[index] ?? 0) <= 0;
    }

private repaintPlayerRows(): void {
        const list = this.playerList;
        if (!list.isValid) return;
        if (list.totalCount !== this.rowOwners.length) list.setTotalCount(this.rowOwners.length);
        for (let i = 0; i < this.rowOwners.length; i++) {
            const node = list.getItemByIndex(i);
            if (node) this.fillPlayerRow(node, i);
        }
    }

private fillPlayerRow(node: Node, index: number): void {
        const owner = this.rowOwners[index];
        if (!owner) return;
        const row = node.getComponent(ZCGameHudPlayerRow);
        if (!row) return;
        const profile = this.seatProfiles.get(owner);
        const unitText = this.rowUnitTextOf ? this.rowUnitTextOf(owner, index) : null;
        row.render({
            owner,
            name: profile ? profile.name : '',
            head: this.headFrames.get(owner) ?? null,
            unitText,
            buffA: null,
            buffB: null,
            dead: this.rowDeadOf?.(owner, index) ?? false,
        });
    }

    render(model: IZCBattleRenderModel): void {
        const state = model.snapshot;
        const defence = model.defenceWaveProgress ?? null;

        this.bossWarningProgress = defence;
        this.playBossWarningEffect();

        this.topInfoPanel.active = defence === null && !this.spawnSelectionMode;
        const remainingSeconds = model.remainingSeconds;
        if (remainingSeconds !== null) {
            const seconds = Math.max(0, Math.ceil(remainingSeconds));
            this.timeLabel.string = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
            this.timeLabel.color = seconds <= BATTLE_URGENT_SECONDS ? ZC_COUNTDOWN_COLORS.urgent
                : seconds <= BATTLE_WARNING_SECONDS ? ZC_COUNTDOWN_COLORS.warning : ZC_COUNTDOWN_COLORS.normal;
        } else {
            this.timeLabel.string = '';
            this.timeLabel.color = ZC_COUNTDOWN_COLORS.normal;
        }
        this.goldLabel.string = String(Math.max(0, Math.floor(state.playerGold)));

        const owners = model.owners;
        const ownerCount = Math.min(owners.length, 4);
        let layoutDirty = false;
        let top = 0;
        let topCount = 0;
        let leadIndex = -1;
        for (let i = 0; i < 4; i += 1) {
            const owner = i < ownerCount ? owners[i] : undefined;
            this.rowCounts[i] = owner ? model.territoryCountOf(owner) : 0;
            this.rowAliveCounts[i] = 0;
            const count = this.rowCounts[i];
            if (count > top) {
                top = count;
                topCount = 1;
                leadIndex = i;
            } else if (count === top && count > 0) {
                topCount += 1;
                if (topCount > 1) leadIndex = -1;
            }
        }
        for (let i = 0; i < 4; i += 1) {
            const slot = this.scoreSlotAt(i);
            if (!slot) continue;
            const owner = i < ownerCount ? owners[i] : undefined;
            if (!owner) {
                if (slot.node.active) {
                    slot.node.active = false;
                    layoutDirty = true;
                }
                continue;
            }
            if (!slot.node.active) {
                slot.node.active = true;
                layoutDirty = true;
            }
            const count = this.rowCounts[i];

            slot.render({ value: count, finished: count <= 0, leading: i === leadIndex });
            layoutDirty = true;
        }
        if (layoutDirty) this.scoreLayout.updateLayout();

        if (defence !== null) this.defenceMode = true;

        const units = state.units;
        for (let unitIndex = 0; unitIndex < units.length; unitIndex += 1) {
            const unit = units[unitIndex];
            if (unit.battleState === ZCUnitBattleState.Dead) continue;
            for (let ownerIndex = 0; ownerIndex < ownerCount; ownerIndex += 1) {
                if (owners[ownerIndex] === unit.owner) {
                    this.rowAliveCounts[ownerIndex] += 1;
                    break;
                }
            }
        }
        this.rowUnitCap = model.unitCap;
        this.paintPlayerRows(model.owners, this.rowUnitTextOfSlot, this.rowDeadOfSlot, false);
        this.playing = state.status === ZCGameStatus.Playing;
        const readyUses = Math.max(0, state.artifactReadyUses ?? 0);
        const cooling = state.artifactCooldown > 0;
        this.artifactReady = this.playing && readyUses > 0 && !cooling;
        this.updateButtons();
        this.artifactIcon.grayscale = !this.artifactReady;
        const chargeFull = Math.max(1, model.artifactChargeFull);
        const cooldownDuration = Math.max(0.001, model.artifactCooldownDuration);
        this.artifactProgress.fillRange = cooling
            ? Math.min(1, state.artifactCooldown / cooldownDuration)
            : readyUses >= model.artifactMaxStored
                ? 1
                : Math.min(1, Math.max(0, state.artifactCharge / chargeFull));
        this.artifactProgress.grayscale = !this.playing || cooling;
        this.artifactCountLabel.string = `×${readyUses}`;

        const usesBefore = this.artifactUsesApplied;
        this.artifactUsesApplied = readyUses;
        if (usesBefore !== null && readyUses > usesBefore) this.startArtifactBurst();

        this.applyArtifactGlow(this.artifactReady);
    }

    protected update(dt: number): void {
        const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
        this.artifactClock += step;
        this.animationClock += step;
        this.advanceArtifactBurst();
        this.advanceCameraAnimation();
        this.advanceGoldDenyBounce();
        if (!this.artifactGlowActive) return;
        this.artifactGlowClock += step;
        this.writeArtifactGlowOpacity(zcArtifactGlowOpacity(this.artifactGlowClock));
    }

    private startArtifactBurst(): void {
        const burst = this.artifactBurst;
        if (!burst || !burst.isValid) return;
        this.drawArtifactBurst();
        this.artifactBurstStartedAt = this.artifactClock;
        burst.node.setScale(1, 1, 1);
        this.writeArtifactBurstOpacity(ARTIFACT_BURST_START_OPACITY);
    }

    private advanceArtifactBurst(): void {
        const startedAt = this.artifactBurstStartedAt;
        if (startedAt === null) return;
        const elapsed = this.artifactClock - startedAt;
        const burst = this.artifactBurst;
        if (!burst || !burst.isValid || elapsed >= ARTIFACT_BURST_SECONDS) {
            this.artifactBurstStartedAt = null;
            this.writeArtifactBurstOpacity(0);
            if (burst && burst.isValid) burst.node.setScale(1, 1, 1);
            return;
        }
        const scale = zcArtifactBurstScale(elapsed);
        burst.node.setScale(scale, scale, 1);
        this.writeArtifactBurstOpacity(zcArtifactBurstOpacity(elapsed));
    }

    private drawArtifactBurst(): void {
        const burst = this.artifactBurst;
        if (!burst || !burst.isValid) return;
        const radius = this.artifactGlowRadius();
        const transform = burst.node.getComponent(UITransform);
        if (transform) {
            const size = (radius + ARTIFACT_BURST_WIDTH_PX) * 2 + 2;
            transform.setContentSize(size, size);
        }
        burst.color = ZC_ARTIFACT_GLOW_COLOR;
    }

    private writeArtifactBurstOpacity(opacity: number): void {
        if (opacity === this.artifactBurstApplied) return;
        this.artifactBurstApplied = opacity;
        const target = this.artifactBurstOpacity;
        if (target && target.isValid) target.opacity = opacity;
    }

    private artifactGlowRadius(): number {
        const buttonTransform = this.artifactButton ? this.artifactButton.node.getComponent(UITransform) : null;
        const buttonWidth = buttonTransform ? buttonTransform.width : 0;
        return (buttonWidth > 0 ? buttonWidth : 119) / 2 + ARTIFACT_GLOW_WIDTH_PX / 2;
    }

    private applyArtifactGlow(active: boolean): void {
        if (active === this.artifactGlowActive) return;
        this.artifactGlowActive = active;
        this.artifactGlowClock = 0;
        if (!active) {
            this.writeArtifactGlowOpacity(0);
            return;
        }
        this.drawArtifactGlow();

        this.writeArtifactGlowOpacity(zcArtifactGlowOpacity(0));
    }

    private drawArtifactGlow(): void {
        const glow = this.artifactGlow;
        if (!glow || !glow.isValid) return;

        const radius = this.artifactGlowRadius();
        const key = `${radius}|${ARTIFACT_GLOW_WIDTH_PX}`;
        if (key === this.artifactGlowDrawnKey) return;
        this.artifactGlowDrawnKey = key;
        const transform = glow.node.getComponent(UITransform);
        if (transform) {
            const size = radius * 2 + 2;
            transform.setContentSize(size, size);
        }
        glow.color = ZC_ARTIFACT_GLOW_COLOR;
    }

    private writeArtifactGlowOpacity(opacity: number): void {
        if (opacity === this.artifactGlowApplied) return;
        this.artifactGlowApplied = opacity;
        const target = this.artifactGlowOpacity;
        if (target && target.isValid) target.opacity = opacity;
    }

    flashInsufficientGold(): void {
        if (!this.playing) return;

        if (!this.goldDenyIconRestPos) {
            const rest = this.goldIcon.position;
            this.goldDenyIconRestPos = new Vec3(rest.x, rest.y, rest.z);
        }
        if (!this.goldDenyLabelRestColor) {
            const rest = this.goldLabel.color;
            this.goldDenyLabelRestColor = rest
                ? zcMutableColor(rest.r, rest.g, rest.b, rest.a)
                : zcMutableColor(255, 255, 255, 255);
        }
        this.playGoldIconDenyBounce();
        this.playGoldLabelDenyFlash();
    }

    private playGoldIconDenyBounce(): void {
        const rest = this.goldDenyIconRestPos;
        if (!rest) return;
        this.goldIcon.setScale(1, 1, 1);
        this.goldIcon.setPosition(rest.x, rest.y, rest.z);
        this.goldDenyBounceStartedAt = this.animationClock;
    }

    private advanceGoldDenyBounce(): void {
        const startedAt = this.goldDenyBounceStartedAt;
        if (startedAt === null) return;
        const rest = this.goldDenyIconRestPos;
        if (!rest) {
            this.goldDenyBounceStartedAt = null;
            return;
        }
        const elapsed = this.animationClock - startedAt;
        if (elapsed >= ZC_GOLD_DENY_BOUNCE_SECONDS) {
            this.goldDenyBounceStartedAt = null;
            this.goldIcon.setScale(1, 1, 1);
            this.goldIcon.setPosition(rest.x, rest.y, rest.z);
            return;
        }
        const scale = zcGoldDenyBounceScale(elapsed);
        this.goldIcon.setScale(scale, scale, 1);
        this.goldIcon.setPosition(rest.x, rest.y + zcGoldDenyBounceLift(elapsed), rest.z);
    }

    private playGoldLabelDenyFlash(): void {
        this.unschedule(this.stepGoldLabelDenyFlash);
        this.goldDenyFlashStep = 0;
        this.stepGoldLabelDenyFlash();
    }

    private stepGoldLabelDenyFlash(): void {
        const rest = this.goldDenyLabelRestColor;
        if (!rest) return;
        if (this.goldDenyFlashStep >= ZC_GOLD_DENY_FLASH_STEPS) {

            this.goldLabel.color = rest;
            return;
        }
        this.goldLabel.color = this.goldDenyFlashStep % 2 === 0 ? ZC_GOLD_DENY_LABEL_COLOR : rest;
        this.goldDenyFlashStep += 1;
        this.scheduleOnce(this.stepGoldLabelDenyFlash, ZC_GOLD_DENY_FLASH_STEP_SECONDS);
    }

    private stopGoldDenyFx(): void {
        this.cancelGoldDenyFx();
        const iconRest = this.goldDenyIconRestPos;
        if (iconRest) {
            this.goldIcon.setScale(1, 1, 1);
            this.goldIcon.setPosition(iconRest.x, iconRest.y, iconRest.z);
        }
        const labelRest = this.goldDenyLabelRestColor;
        if (labelRest) this.goldLabel.color = labelRest;
    }

    private cancelGoldDenyFx(): void {
        this.goldDenyBounceStartedAt = null;
        this.unschedule(this.stepGoldLabelDenyFlash);
        this.goldDenyFlashStep = 0;
    }

    resetMapPosition(): void {
        this.cameraAnimation = null;
        this.mapIntroPlaying = false;
        this.mapIntroHolding = false;
        this.tutorialCameraHeld = false;
        this.settlementOverviewRequested = false;
        this.settlementOverviewDone = false;

        this.stopArtifactCamera();

        const settleScale = this.mapSettleScale;
        const rest = this.mapRestCenterAtScale(settleScale);
        this.mapLayer.setScale(settleScale, settleScale, 1);
        this.mapOffsetX = rest.x;
        this.mapOffsetY = rest.y;
        this.clearDrag();
        this.refreshMapLayout();
    }

    setArtifactFrame(frame: SpriteFrame | null): void {
        if (!frame) return;
        if (this.artifactIcon.spriteFrame === frame) return;
        this.artifactIcon.spriteFrame = frame;

        const size = frame.originalSize;
        const longest = Math.max(size.width, size.height);
        if (!(longest > 0)) return;
        const scale = Math.min(1, ARTIFACT_ICON_TARGET_SIZE / longest);
        this.artifactIcon.node.setScale(scale, scale, 1);
    }

    setArtifactVisible(visible: boolean): void {
        if (!this.artifactButton.isValid) return;
        this.artifactButton.node.active = visible;
    }

    protected onLoad(): void {
        this.battleListTop = this.playerListWidget.top;
        this.bindEvents();
    }
    protected onDestroy(): void {
        this.clearBattleStartBanner();
        this.battleStartPrefab = null;
        this.clearBossWarningBanner();
        this.bossWarningPrefab = null;

        this.clearArtifactWaterFx();
        this.artifactWaterPrefab = null;
        this.artifactWaterFrames = [];
        this.cameraAnimation = null;

        this.stopArtifactCamera();
        this.cancelGoldDenyFx();
    }

    private updateButtons(): void {

        this.artifactButton.interactable = this.playing;
        this.retreatButton.interactable = this.playing;
    }

    private onArtifactClick(): void {
        if (!this.playing) return;

        EventMgr.instance.emit(ZCGameUiEvent.UseArtifact);
    }

    private onBattleStatsClick(): void {
        EventMgr.instance.emit(ZCGameUiEvent.OpenDamageStats);
    }

    private onGuideClick(): void {
        EventMgr.instance.emit(ZCGameUiEvent.OpenGuide);
    }

    private onRetreatClick(): void {
        if (!this.playing) return;
        EventMgr.instance.emit(ZCGameUiEvent.Retreat);
    }

    private onResetCameraClick(): void {
        EventMgr.instance.emit(ZCGameUiEvent.ResetCamera);
    }

    private bindEvents(): void {

        this.mapScrollView.stopAutoScroll();
        this.mapScrollView.enabled = false;
        this.artifactButton.node.on(Button.EventType.CLICK, this.onArtifactClick, this);
        this.rankButton.node.on(Button.EventType.CLICK, this.onBattleStatsClick, this);
        this.guideButton.node.on(Button.EventType.CLICK, this.onGuideClick, this);
        this.retreatButton.node.on(Button.EventType.CLICK, this.onRetreatClick, this);
        this.resetCameraButton.node.on(Button.EventType.CLICK, this.onResetCameraClick, this);

        this.mapViewport.on(Node.EventType.TOUCH_START, this.onMapTouchStart, this, true);
        this.mapViewport.on(Node.EventType.TOUCH_MOVE, this.onMapTouchMove, this, true);
        this.mapViewport.on(Node.EventType.TOUCH_END, this.onMapTouchEnd, this, true);

        this.mapViewport.on(Node.EventType.TOUCH_CANCEL, this.onMapTouchCancel, this, true);

        this.mapViewport.on(Node.EventType.MOUSE_WHEEL, this.onMapMouseWheel, this, true);
        this.mapViewport.on(Node.EventType.SIZE_CHANGED, this.refreshMapLayout, this);
    }

    private clearDrag(): void {
        this.mapDragDistance = 0;
        this.mapDragMoved = false;
    }

    private onMapTouchStart(event?: EventTouch): void {
        this.unschedule(this.clearDrag);
        if (this.mapCameraBusy) {

            this.mapDragDistance = 0;
            this.mapDragMoved = true;
            return;
        }
        if (event && this.beginPinch(event)) {

            this.mapDragMoved = true;
            return;
        }
        this.clearDrag();
    }

    private onMapTouchMove(event?: EventTouch): void {
        if (this.mapCameraBusy) return;
        if (event && this.stepPinch(event)) return;
        if (!event) return;
        const delta = event.getUIDelta();
        this.mapDragDistance += Math.abs(delta.x) + Math.abs(delta.y);
        if (this.mapDragDistance > 10) this.mapDragMoved = true;
        this.mapOffsetX += delta.x;
        this.mapOffsetY += delta.y;
        this.applyMapOffset();
    }

    private onMapTouchEnd(event?: EventTouch): void {
        if (event) this.endPinch(event);

        const remaining = event && typeof event.getAllTouches === 'function' ? event.getAllTouches().length : 0;

        if (remaining === 0) {
            if (!this.mapDragMoved && !this.mapMultiTouch) {
                EventMgr.instance.emit(ZCGameUiEvent.MapBlankClick);
            }
            this.mapMultiTouch = false;
        }

        this.scheduleOnce(this.clearDrag, 0);
    }

    private onMapTouchCancel(event?: EventTouch): void {
        if (event) this.endPinch(event);
        const remaining = event && typeof event.getAllTouches === 'function' ? event.getAllTouches().length : 0;
        if (remaining === 0) this.mapMultiTouch = false;
        this.scheduleOnce(this.clearDrag, 0);
    }

    private playMapIntro(): void {
        this.mapIntroPlayed = true;

        this.stopMapIntroCameraAnimation();
        const settleScale = this.mapSettleScale;
        const overviewScale = this.mapOverviewScale;
        const overviewCenter = this.mapCenterAtScale(overviewScale);
        const restPoint = this.mapRestCenterAtScale(settleScale);
        const rest = this.clampMapOffset(restPoint.x, restPoint.y, settleScale);

        this.mapLayer.setScale(overviewScale, overviewScale, 1);
        this.mapLayer.setPosition(overviewCenter.x, overviewCenter.y, 0);
        this.mapOffsetX = overviewCenter.x;
        this.mapOffsetY = overviewCenter.y;
        this.mapIntroPlaying = true;

        this.mapIntroHolding = true;
        this.battleStartPlayed = false;
        this.clearBattleStartBanner();
        this.playBattleStartEffect();
        this.startCameraAnimation(
            'mapIntro',
            settleScale,
            rest.x,
            rest.y,
            ZCGameHUDView.MAP_OVERVIEW_HOLD_SECONDS,
            ZCGameHUDView.MAP_ZOOM_DURATION_SECONDS,
        );
    }

    setTutorialCamera(mode: 'overview' | 'release'): void {
        if (mode === 'overview') {
            this.holdMapOverview();
            return;
        }

        if (!this.tutorialCameraHeld) return;
        this.tutorialCameraHeld = false;
        this.mapIntroPlayed = false;
        this.playMapIntro();
    }

    private holdMapOverview(): void {
        this.stopMapIntroCameraAnimation();
        this.mapIntroPlaying = false;
        this.mapIntroHolding = false;
        this.mapIntroPlayed = true;
        this.tutorialCameraHeld = true;
        const scale = this.mapOverviewScale;
        const center = this.mapCenterAtScale(scale);
        this.startCameraAnimation('mapHold', scale, center.x, center.y, 0, ZCGameHUDView.MAP_ZOOM_DURATION_SECONDS * 0.5);
    }

    private stopMapIntroCameraAnimation(): void {
        if (!this.cancelMapIntroAnimation()) return;
        this.mapOffsetX = this.mapLayer.position.x;
        this.mapOffsetY = this.mapLayer.position.y;
    }

    private cancelMapIntroAnimation(): boolean {
        const animation = this.cameraAnimation;
        if (!animation || (animation.kind !== 'mapIntro' && animation.kind !== 'mapHold')) return false;
        this.cameraAnimation = null;
        return true;
    }

    private startCameraAnimation(
        kind: TCameraAnimationKind,
        toScale: number,
        toX: number,
        toY: number,
        delay: number,
        duration: number,
    ): void {
        const previous = this.cameraAnimation;
        if (previous && previous.kind !== kind) {
            if (previous.kind === 'mapIntro' || previous.kind === 'mapHold') {
                this.mapIntroPlaying = false;
                this.mapIntroHolding = false;
            } else if (previous.kind === 'settlement') {
                this.settlementOverviewDone = true;
            }
        }
        this.cameraAnimation = {
            kind,
            startedAt: this.animationClock,
            delay,
            duration,
            fromScale: Math.abs(this.mapLayer.scale.x) || ZC_MAP_PRESENTATION_SCALE,
            fromX: this.mapLayer.position.x,
            fromY: this.mapLayer.position.y,
            toScale,
            toX,
            toY,
        };
    }

    private advanceCameraAnimation(): void {
        const animation = this.cameraAnimation;
        if (!animation) return;
        const elapsed = this.animationClock - animation.startedAt;
        if (animation.kind === 'mapIntro' && elapsed >= animation.delay) this.mapIntroHolding = false;
        const local = elapsed - animation.delay;
        if (local < 0) return;
        if (local >= animation.duration) {
            this.completeCameraAnimation(animation);
            return;
        }
        const progress = easing.quadInOut(animation.duration > 0 ? local / animation.duration : 1);
        const scale = animation.fromScale + (animation.toScale - animation.fromScale) * progress;
        const x = animation.fromX + (animation.toX - animation.fromX) * progress;
        const y = animation.fromY + (animation.toY - animation.fromY) * progress;
        this.mapLayer.setScale(scale, scale, 1);
        this.mapLayer.setPosition(x, y, 0);
    }

    private completeCameraAnimation(animation: ICameraAnimation): void {
        if (this.cameraAnimation === animation) this.cameraAnimation = null;
        this.mapLayer.setScale(animation.toScale, animation.toScale, 1);
        this.mapLayer.setPosition(animation.toX, animation.toY, 0);
        this.mapIntroHolding = false;
        this.mapOffsetX = animation.toX;
        this.mapOffsetY = animation.toY;
        switch (animation.kind) {
            case 'mapIntro':
                this.mapIntroPlaying = false;
                this.clearDrag();
                break;
            case 'mapHold':
                this.applyMapOffset();
                break;
            case 'settlement':
                this.settlementOverviewDone = true;
                this.clearDrag();
                break;
            case 'artifactOut':
                break;
            case 'artifactReturn':
                this.artifactCameraBusy = false;
                this.clearDrag();
                break;
        }
    }

    setBattleStartEffect(prefab: Prefab | null): void {
        this.battleStartPrefab = prefab;
        this.playBattleStartEffect();
    }

    private playBattleStartEffect(): void {
        if (!this.mapIntroHolding || this.battleStartPlayed) return;
        const prefab = this.battleStartPrefab;
        if (!prefab) return;

        this.battleStartPlayed = true;
        const banner = createZCUISpineBannerNode(prefab, ZC_BATTLE_START_ANIMATION, this.node, {
            name: 'BattleStartFx',
            centerY: ZC_BATTLE_START_CENTER_OFFSET_Y,
        });
        this.battleStartBanner = banner;

        const clip = zcUiBannerClipSecondsOf(banner.skeleton.skeletonData, ZC_BATTLE_START_ANIMATION);
        const life = clip > 0 ? clip + 0.1 : ZC_BATTLE_START_FALLBACK_SECONDS;
        this.scheduleOnce(() => this.clearBattleStartBanner(banner), life);
    }

    private clearBattleStartBanner(only?: IZCUISpineBannerNode): void {
        const banner = this.battleStartBanner;
        if (!banner || (only && banner !== only)) return;
        this.battleStartBanner = null;
        if (isZCUISpineBannerAlive(banner)) destroyZCUISpineBanner(banner);
    }

    setBossWarningEffect(prefab: Prefab | null): void {
        this.bossWarningPrefab = prefab;
        this.playBossWarningEffect();
    }

    private playBossWarningEffect(): void {
        const progress = this.bossWarningProgress;
        const prefab = this.bossWarningPrefab;
        if (!progress || !prefab) return;
        if (!zcShouldPlayBossWarning(progress, this.bossWarningWaveId)) return;
        this.bossWarningWaveId = progress.currentWaveId;
        const banner = createZCUISpineBannerNode(prefab, ZC_BOSS_WARNING_ANIMATION, this.node, {
            name: 'BossWarningFx',
            centerY: ZC_BOSS_WARNING_CENTER_OFFSET_Y,
        });
        this.bossWarningBanner = banner;

        const clip = zcUiBannerClipSecondsOf(banner.skeleton.skeletonData, ZC_BOSS_WARNING_ANIMATION);
        this.scheduleOnce(
            () => this.clearBossWarningBanner(banner),
            clip > 0 ? clip + 0.1 : ZC_BOSS_WARNING_FALLBACK_SECONDS,
        );
    }

    private clearBossWarningBanner(only?: IZCUISpineBannerNode): void {
        const banner = this.bossWarningBanner;
        if (!banner || (only && banner !== only)) return;
        this.bossWarningBanner = null;
        if (isZCUISpineBannerAlive(banner)) destroyZCUISpineBanner(banner);
    }

    setArtifactWaterEffect(prefab: Prefab | null): void {
        this.artifactWaterPrefab = prefab;
    }

    setArtifactWaterFrames(frames: readonly SpriteFrame[]): void {
        this.artifactWaterFrames = frames;
    }

    playArtifactWater(): void {
        this.playArtifactCamera();
        const prefab = this.artifactWaterPrefab;
        const frames = this.artifactWaterFrames;

        if (!prefab || frames.length === 0) return;
        this.clearArtifactWaterFx();
        const node = instantiate(prefab);
        node.name = 'ArtifactWaterFx';
        const sprite = node.getComponent(Sprite);
        if (!sprite) { node.destroy(); return; }
        node.setParent(this.node);
        node.setPosition(Vec3.ZERO);
        const hostScale = Math.max(Math.abs(this.node.scale.x), Math.abs(this.node.scale.y)) || 1;
        const visible = view.getVisibleSize();
        const scale = zcArtifactWaterScale(visible.width / hostScale, visible.height / hostScale);
        node.setScale(scale, scale, 1);
        node.setSiblingIndex(this.node.children.length - 1);
        sprite.spriteFrame = frames[0];
        this.artifactWaterFx = { node, sprite, startedAt: game.totalTime / 1000 };
        this.schedule(this.advanceArtifactWater, 0);
    }

    private advanceArtifactWater(): void {
        const fx = this.artifactWaterFx;
        if (!fx || !fx.node.isValid) { this.clearArtifactWaterFx(); return; }
        const frame = zcArtifactWaterFrame(this.artifactWaterFrames.length, fx.startedAt, game.totalTime / 1000);
        if (!frame.visible) { this.clearArtifactWaterFx(); return; }
        const next = this.artifactWaterFrames[frame.index];
        if (next) fx.sprite.spriteFrame = next;
    }

    private clearArtifactWaterFx(): void {
        this.unschedule(this.advanceArtifactWater);
        const fx = this.artifactWaterFx;
        this.artifactWaterFx = null;
        if (fx && fx.node.isValid) fx.node.destroy();
    }

    private playArtifactCamera(): void {

        this.stopArtifactCamera();
        this.artifactCameraBusy = true;
        const scale = this.clampMapZoom(this.mapZoomMin);
        const center = this.mapCenterAtScale(scale);
        this.clearDrag();
        this.startCameraAnimation('artifactOut', scale, center.x, center.y, 0, ZCGameHUDView.MAP_ARTIFACT_ZOOM_SECONDS);

        this.scheduleOnce(
            this.returnArtifactCamera,
            ZC_ARTIFACT_WATER_IMPACT_SECONDS + ZCGameHUDView.MAP_ARTIFACT_IMPACT_TEXT_SECONDS,
        );
    }

    private returnArtifactCamera(): void {
        this.cameraAnimation = null;
        const scale = this.mapSettleScale;
        const rest = this.mapRestCenterAtScale(scale);
        const target = this.clampMapOffset(rest.x, rest.y, scale);
        this.clearDrag();
        this.startCameraAnimation('artifactReturn', scale, target.x, target.y, 0, ZCGameHUDView.MAP_ARTIFACT_ZOOM_SECONDS);
    }

    private stopArtifactCamera(): void {
        this.unschedule(this.returnArtifactCamera);
        const animation = this.cameraAnimation;
        if (animation && (animation.kind === 'artifactOut' || animation.kind === 'artifactReturn')) {
            this.cameraAnimation = null;
        }
        this.artifactCameraBusy = false;
    }

    private get mapViewportTransform(): UITransform {
        if (!this.viewportTransform) this.viewportTransform = this.mapViewport.getComponent(UITransform);
        return this.viewportTransform;
    }

    private get mapOverviewScale(): number {
        const viewport = this.mapViewportTransform;
        const bounds = this.mapBounds;
        return Math.min(
            ZC_MAP_PRESENTATION_SCALE,
            Math.max(1, viewport.width - ZCGameHUDView.MAP_OVERVIEW_PADDING * 2) / Math.max(1, bounds.maxX - bounds.minX),
            Math.max(1, viewport.height - ZCGameHUDView.MAP_OVERVIEW_PADDING * 2) / Math.max(1, bounds.maxY - bounds.minY),
        );
    }

    private get mapSettleScale(): number {
        return this.clampMapZoom(zcMapSettleScaleOf(this.mapZoomMin, this.mapZoomMax));
    }

    private refreshMapLayout(): void {
        this.fitMapBackground();
        this.applyMapOffset();
    }

    private fitMapBackground(): void {
        const background = this.mapBackground;
        const transform = background.getComponent(UITransform);
        const sprite = background.getComponent(Sprite);
        const widget = background.getComponent(Widget);
        if (widget) widget.enabled = false;

        const viewport = this.mapViewportTransform;
        const bounds = this.mapBounds;
        const mapWidth = Math.max(1, bounds.maxX - bounds.minX);
        const mapHeight = Math.max(1, bounds.maxY - bounds.minY);

        const coverScale = Math.max(0.001, Math.min(this.mapOverviewScale, this.mapZoomMin));
        const requiredWidth = Math.max(
            viewport.width / coverScale,
            mapWidth + 2 * ZCGameHUDView.MAP_EDGE_MARGIN_X / coverScale,
        );
        const requiredHeight = Math.max(
            viewport.height / coverScale,
            mapHeight + 2 * ZCGameHUDView.MAP_EDGE_MARGIN_Y / coverScale,
        );
        const frame = sprite.spriteFrame;
        const frameSize = frame ? frame.originalSize : null;
        const sourceWidth = (frameSize && frameSize.width) || transform.width;
        const sourceHeight = (frameSize && frameSize.height) || transform.height;
        const imageScale = Math.max(requiredWidth / sourceWidth, requiredHeight / sourceHeight);
        transform.setContentSize(sourceWidth * imageScale, sourceHeight * imageScale);
        background.setPosition((bounds.minX + bounds.maxX) / 2, (bounds.minY + bounds.maxY) / 2, 0);
    }

    private mapBounds: { minX: number; maxX: number; minY: number; maxY: number } = null!;

    setMap(hexes: readonly ZCHexConfig[]): void {
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (const hex of hexes) {
            const x = mapToViewX(hex.x), y = mapToViewY(hex.y);
            minX = Math.min(minX, x); maxX = Math.max(maxX, x);
            minY = Math.min(minY, y); maxY = Math.max(maxY, y);
        }
        this.mapBounds = {
            minX: minX - ZC_HEX_VIEW_WIDTH / 2, maxX: maxX + ZC_HEX_VIEW_WIDTH / 2,
            minY: minY - ZC_HEX_VIEW_HEIGHT / 2, maxY: maxY + ZC_HEX_VIEW_HEIGHT / 2,
        };
    }

    private mapCenterAtScale(scale: number): { x: number; y: number } {
        const bounds = this.mapBounds;
        return {
            x: -(bounds.minX + bounds.maxX) * scale / 2 || 0,
            y: -(bounds.minY + bounds.maxY) * scale / 2 || 0,
        };
    }

    private mapRestCenterAtScale(scale: number): { x: number; y: number } {
        const focus = this.mapFocus;
        if (!focus) return this.mapCenterAtScale(scale);

        const x = -focus.x * scale;
        const y = -focus.y * scale - ZC_MAP_HOME_CENTER_OFFSET_Y;
        return { x: x || 0, y: y || 0 };
    }

    private clampMapZoom(scale: number): number {
        const value = Number.isFinite(scale) ? scale : ZC_MAP_PRESENTATION_SCALE;
        return Math.min(this.mapZoomMax, Math.max(this.mapZoomMin, value));
    }

    private applyMapZoom(scale: number, anchor?: { x: number; y: number }): boolean {

        if (this.tutorialCameraHeld) this.stopMapIntroCameraAnimation();
        const next = this.clampMapZoom(scale);
        const current = Math.abs(this.mapLayer.scale.x) || ZC_MAP_PRESENTATION_SCALE;
        if (next === current) return false;
        const pinned = anchor ? { x: (anchor.x - this.mapOffsetX) / current, y: (anchor.y - this.mapOffsetY) / current } : null;
        this.mapLayer.setScale(next, next, 1);
        if (anchor && pinned) {
            this.mapOffsetX = anchor.x - pinned.x * next;
            this.mapOffsetY = anchor.y - pinned.y * next;
        }
        this.applyMapOffset();
        return true;
    }

    private toViewportLocal(uiX: number, uiY: number): { x: number; y: number } {
        const local = this.mapViewportTransform.convertToNodeSpaceAR(new Vec3(uiX, uiY, 0));
        return { x: local.x, y: local.y };
    }

    private stepPinch(event: EventTouch): boolean {
        const touches = typeof event.getAllTouches === 'function' ? event.getAllTouches() : [];
        if (touches.length < 2) {
            this.pinchStartDistance = 0;
            return false;
        }
        const first = touches[0].getUILocation();
        const second = touches[1].getUILocation();
        const distance = Math.hypot(first.x - second.x, first.y - second.y);
        if (!(this.pinchStartDistance > 0)) {

            this.pinchStartDistance = distance;
            this.pinchStartScale = Math.abs(this.mapLayer.scale.x) || ZC_MAP_PRESENTATION_SCALE;
            return true;
        }
        if (distance > 0) {
            const anchor = this.toViewportLocal((first.x + second.x) / 2, (first.y + second.y) / 2);

            if (this.applyMapZoom(this.pinchStartScale * (distance / this.pinchStartDistance), anchor)) {
                reportGuideComplete('battleZoomed');
            }
        }
        return true;
    }

    private beginPinch(event: EventTouch): boolean {
        const touches = typeof event.getAllTouches === 'function' ? event.getAllTouches() : [];
        if (touches.length < 2) return false;
        const first = touches[0].getUILocation();
        const second = touches[1].getUILocation();
        this.pinchStartDistance = Math.hypot(first.x - second.x, first.y - second.y);
        this.pinchStartScale = Math.abs(this.mapLayer.scale.x) || ZC_MAP_PRESENTATION_SCALE;
        this.mapMultiTouch = true;
        this.clearDrag();
        return true;
    }

    private endPinch(event: EventTouch): void {
        const remaining = typeof event.getAllTouches === 'function' ? event.getAllTouches().length : 0;
        if (remaining < 2) this.pinchStartDistance = 0;
    }

    private onMapMouseWheel(event: EventMouse): void {
        if (this.mapCameraBusy) return;
        const delta = event.getScrollY();
        if (!delta) return;
        const current = Math.abs(this.mapLayer.scale.x) || ZC_MAP_PRESENTATION_SCALE;
        const step = delta > 0 ? ZC_MAP_ZOOM_WHEEL_STEP : -ZC_MAP_ZOOM_WHEEL_STEP;
        const position = event.getUILocation();

        if (this.applyMapZoom(current * (1 + step), this.toViewportLocal(position.x, position.y))) {
            reportGuideComplete('battleZoomed');
        }
    }

    private clampMapOffset(x: number, y: number, scale: number): { x: number; y: number } {
        const viewport = this.mapViewportTransform;
        const bounds = this.mapBounds;
        const center = this.mapCenterAtScale(scale);
        const halfMapWidth = (bounds.maxX - bounds.minX) * scale / 2;
        const halfMapHeight = (bounds.maxY - bounds.minY) * scale / 2;
        const maxX = Math.max(0, halfMapWidth - viewport.width / 2 + ZCGameHUDView.MAP_EDGE_MARGIN_X);
        const maxY = Math.max(0, halfMapHeight - viewport.height / 2 + ZCGameHUDView.MAP_EDGE_MARGIN_Y);
        return {
            x: Math.max(center.x - maxX, Math.min(center.x + maxX, x)),
            y: Math.max(center.y - maxY, Math.min(center.y + maxY, y)),
        };
    }

    private applyMapOffset(): void {
        const scale = Math.abs(this.mapLayer.scale.x) || ZC_MAP_PRESENTATION_SCALE;
        const next = this.clampMapOffset(this.mapOffsetX, this.mapOffsetY, scale);
        this.mapOffsetX = next.x;
        this.mapOffsetY = next.y;
        this.mapLayer.setPosition(this.mapOffsetX, this.mapOffsetY, 0);
    }
}
