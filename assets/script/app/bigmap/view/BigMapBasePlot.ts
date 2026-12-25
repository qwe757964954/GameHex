import { _decorator, Component, Label, Sprite, UITransform } from 'cc';
import type { SpriteFrame, Vec3 } from 'cc';
import type { IBigMapArt } from '../application/BigMapArtLoader';
import type { IBigMapPlotCellView } from '../application/BigMapViewState';
import type { IBigMapPlotFootprintBox } from './BigMapBasePresentation';
import { BIGMAP_PRESENTATION_TEXT, formatBigMapDuration } from './BigMapPresentationText';
import { BIGMAP_SKIN_COLORS, fitBigMapPlotIcon, fitBigMapSprite, requireBigMapTransform } from './BigMapSkin';

const { ccclass, property } = _decorator;

const PROGRESS_BAR_HEIGHT = 5;
const PROGRESS_BAR_GAP = 2;
const PROGRESS_BAR_WIDTH_RATIO = 0.7;
const PROGRESS_TEXT_GAP = 9;
const PROGRESS_URGENT_SECONDS = 60;
const OVERLAY_STACK_GAP = 4;
const RESOURCE_ICON_SIZE = 26;

export interface IBigMapPlotRenderInput {
    readonly cell: IBigMapPlotCellView;
    readonly mainBuildingId: number;
    readonly art: IBigMapArt | null;
    readonly x: number;
    readonly y: number;
    readonly tileWidth: number;
    readonly tileHeight: number;
    readonly layoutScale: number;
    readonly visualScale: number;
    readonly footprint: IBigMapPlotFootprintBox | null;
    readonly selected: boolean;
    readonly showName: boolean;
}

@ccclass('BigMapBasePlot')
export class BigMapBasePlot extends Component {
    @property(Sprite) glow: Sprite = null!;

    @property(Sprite) progressRing: Sprite = null!;
    @property(Sprite) progressFill: Sprite = null!;
    @property(Sprite) icon: Sprite = null!;
    @property(Sprite) badge: Sprite = null!;
    @property(UITransform) badgeTransform: UITransform = null!;
    @property(Label) nameLabel: Label = null!;
    @property(Label) status: Label = null!;
    @property(Sprite) resource: Sprite = null!;

    private glowSignature: string | null = null;
    private progressSignature: string | null = null;
    private contentSignature: string | null = null;
    private lastIconFrame: SpriteFrame | null = null;
    private lastResourceFrame: SpriteFrame | null = null;
    private cachedIconTop = 0;

    resetRenderCache(): void {
        this.glowSignature = null;
        this.progressSignature = null;
        this.contentSignature = null;
        this.lastIconFrame = null;
        this.lastResourceFrame = null;
    }

    setVisible(visible: boolean): void {
        this.node.active = visible;
    }

    iconTop(): number {
        return this.cachedIconTop;
    }

    hitIcon(point: Vec3): boolean {
        return this.hitSprite(this.icon, point);
    }

    hitResource(point: Vec3): boolean {
        return this.hitSprite(this.resource, point);
    }

    render(input: IBigMapPlotRenderInput): void {
        const { cell, tileWidth: width, tileHeight: height } = input;
        this.node.setPosition(input.x, input.y, 0);
        this.renderGlow(input.selected, width, height);

        const isEmpty = cell.slot === 'empty';
        if (isEmpty) {
            this.hideSlot('empty');
            return;
        }
        if (cell.anchorHexId >= 0 && cell.anchorHexId !== cell.hexId) {
            this.hideSlot('covered');
            return;
        }

        const art = input.art;
        const frame = art?.buildings.get(cell.buildingId)
            ?? (cell.buildingId !== 0 && cell.buildingId === input.mainBuildingId ? art?.home ?? null : null);
        const resourceFrame = cell.stored > 0 && cell.resType ? art?.resources.get(cell.resType) ?? null : null;
        const box = input.footprint;
        const boxKey = box ? `${box.centerX},${box.centerY},${box.width},${box.height}` : '';
        const contentSignature = `${cell.buildingId}|${cell.name}|${cell.level}|${cell.slot}|${cell.stored}|${cell.remainSeconds}`
            + `|${cell.resType ?? ''}|${cell.progress ?? ''}|${cell.anchorHexId}|${boxKey}`
            + `|${input.showName ? 1 : 0}|${width}:${height}:${input.layoutScale}:${input.mainBuildingId}|${input.visualScale}`;
        if (this.contentSignature === contentSignature
            && this.lastIconFrame === frame
            && this.lastResourceFrame === resourceFrame) {
            return;
        }
        this.contentSignature = contentSignature;
        this.lastIconFrame = frame;
        this.lastResourceFrame = resourceFrame;

        const labelScale = Math.min(1, input.layoutScale);
        const centerX = box?.centerX ?? 0;
        const iconCenterY = (box?.centerY ?? 0) - height * 0.04;
        const iconHeight = fitBigMapPlotIcon(
            this.icon, frame, box, centerX, iconCenterY, input.visualScale, width, height,
        );
        this.cachedIconTop = iconHeight > 0 ? iconCenterY + iconHeight / 2 : 0;

        const iconBottom = iconCenterY - iconHeight / 2;
        const barWidth = (box?.width ?? width) * PROGRESS_BAR_WIDTH_RATIO;
        const barCenterY = iconBottom - PROGRESS_BAR_GAP - PROGRESS_BAR_HEIGHT / 2;
        this.renderProgressBar(cell, barWidth, centerX, barCenterY);

        this.badge.node.active = false;
        this.nameLabel.node.setScale(labelScale, labelScale, 1);
        this.status.node.setScale(labelScale, labelScale, 1);

        let topCursor = iconCenterY + iconHeight / 2;
        this.nameLabel.node.active = input.showName;
        this.nameLabel.string = cell.slot === 'constructing'
            ? cell.name
            : `${cell.name}\n${BIGMAP_PRESENTATION_TEXT.buildingLevel}${cell.level}`;
        this.nameLabel.color = BIGMAP_SKIN_COLORS.text;
        if (input.showName) {
            const nameHeight = requireBigMapTransform(this.nameLabel.node).height * labelScale;
            const nameY = topCursor + OVERLAY_STACK_GAP + nameHeight / 2;
            this.nameLabel.node.setPosition(centerX, nameY, 0);
            topCursor = nameY + nameHeight / 2;
        }

        const hasCountdown = cell.remainSeconds > 0;
        this.status.string = hasCountdown
            ? formatBigMapDuration(cell.remainSeconds)
            : cell.stored > 0 ? `${BIGMAP_PRESENTATION_TEXT.stored} ${cell.stored}` : '';
        const hasStatus = this.status.string.length > 0;
        this.status.node.active = hasStatus;
        if (hasCountdown) {
            this.status.node.setPosition(centerX, barCenterY - PROGRESS_BAR_HEIGHT / 2 - PROGRESS_TEXT_GAP, 0);
        } else if (hasStatus) {
            const statusHeight = requireBigMapTransform(this.status.node).height * labelScale;
            const statusY = topCursor + OVERLAY_STACK_GAP + statusHeight / 2;
            this.status.node.setPosition(centerX, statusY, 0);
            topCursor = statusY + statusHeight / 2;
        }

        const resourceWidth = RESOURCE_ICON_SIZE * input.layoutScale;
        const resourceHeight = resourceFrame
            ? resourceWidth * Math.max(1, resourceFrame.rect.height) / Math.max(1, resourceFrame.rect.width)
            : 0;
        fitBigMapSprite(
            this.resource,
            resourceFrame,
            resourceWidth,
            centerX,
            topCursor + OVERLAY_STACK_GAP + resourceHeight / 2,
        );
    }

    private renderGlow(selected: boolean, width: number, height: number): void {
        const signature = selected ? `${width}:${height}` : 'off';
        if (this.glowSignature === signature) return;
        this.glowSignature = signature;
        this.glow.node.active = selected;
        if (!selected) return;
        this.glow.color = BIGMAP_SKIN_COLORS.glowFill;
        requireBigMapTransform(this.glow.node).setContentSize(width * 0.84, height * 0.60);
        this.glow.node.setPosition(0, -height * 0.08, 0);
    }

    private hideSlot(signature: 'empty' | 'covered'): void {
        if (this.contentSignature === signature) return;
        this.contentSignature = signature;
        this.lastIconFrame = null;
        this.lastResourceFrame = null;
        this.cachedIconTop = 0;
        this.icon.spriteFrame = null;
        this.icon.node.active = false;
        this.nameLabel.node.active = false;
        this.status.node.active = false;
        this.resource.spriteFrame = null;
        this.resource.node.active = false;
        this.badge.node.active = false;
        this.progressSignature = 'off';
        this.progressRing.node.active = false;
    }

    private renderProgressBar(cell: IBigMapPlotCellView, width: number, centerX: number, centerY: number): void {
        const showBar = cell.remainSeconds > 0 || cell.progress > 0;
        const clamped = showBar && Number.isFinite(cell.progress)
            ? Math.max(0, Math.min(1, cell.progress)) : 0;
        const urgent = cell.remainSeconds > 0 && cell.remainSeconds <= PROGRESS_URGENT_SECONDS;
        const signature = showBar
            ? `${clamped}|${urgent ? 1 : 0}|${width}|${centerX}|${centerY}`
            : 'off';
        if (this.progressSignature === signature) return;
        this.progressSignature = signature;
        if (!showBar) {
            this.progressRing.node.active = false;
            return;
        }
        const height = PROGRESS_BAR_HEIGHT;
        this.progressRing.node.active = true;
        this.progressRing.color = BIGMAP_SKIN_COLORS.ringUnder;
        requireBigMapTransform(this.progressRing.node).setContentSize(width, height);
        this.progressRing.node.setPosition(centerX, centerY, 0);
        const fillWidth = width * clamped;
        this.progressFill.node.active = fillWidth > 0;
        this.progressFill.color = urgent ? BIGMAP_SKIN_COLORS.ringUrgent : BIGMAP_SKIN_COLORS.ringDone;
        requireBigMapTransform(this.progressFill.node).setContentSize(fillWidth, height);
        this.progressFill.node.setPosition(-width / 2 + fillWidth / 2, 0, 0);
    }

    private hitSprite(sprite: Sprite, point: Vec3): boolean {
        if (!sprite.node.active || !sprite.spriteFrame) return false;
        const transform = requireBigMapTransform(sprite.node);
        const local = transform.convertToNodeSpaceAR(point);
        return local.x >= -transform.width * transform.anchorX && local.x <= transform.width * (1 - transform.anchorX)
            && local.y >= -transform.height * transform.anchorY && local.y <= transform.height * (1 - transform.anchorY);
    }
}