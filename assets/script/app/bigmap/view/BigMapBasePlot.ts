import { _decorator, Component, Label, Sprite, UITransform } from 'cc';
import type { SpriteFrame, Vec3 } from 'cc';
import type { IBigMapArt } from '../application/BigMapArtLoader';
import type { IBigMapPlotCellView } from '../application/BigMapViewState';
import type { IBigMapPlotFootprintBox } from './BigMapBasePresentation';
import { BIGMAP_PRESENTATION_TEXT, formatBigMapDuration } from './BigMapPresentationText';
import { BIGMAP_SKIN_COLORS, fitBigMapSprite, requireBigMapTransform } from './BigMapSkin';

const { ccclass, property } = _decorator;

const PROGRESS_BAR_HEIGHT = 5;
const PROGRESS_BAR_GAP = 2;
const PROGRESS_BAR_WIDTH_RATIO = 0.7;

const PROGRESS_TEXT_GAP = 9;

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
    @property(Sprite) progressFill: Sprite | null = null;
    @property(Sprite) icon: Sprite = null!;
    @property(Sprite) badge: Sprite = null!;
    @property(UITransform) badgeTransform: UITransform = null!;
    @property(Label) nameLabel: Label = null!;
    @property(Label) status: Label = null!;
    @property(Sprite) resource: Sprite = null!;

    private glowSignature = '';
    private progressSignature = '';
    private contentSignature = '';

    resetRenderCache(): void {
        this.glowSignature = '';
        this.progressSignature = '';
        this.contentSignature = '';
    }

    setVisible(visible: boolean): void {
        this.node.active = visible;
    }

    iconTop(): number {
        const iconNode = this.icon.node;
        return iconNode.position.y + requireBigMapTransform(iconNode).height * Math.abs(iconNode.scale.y) / 2;
    }

    hitIcon(point: Vec3): boolean {
        return this.hitSprite(this.icon, point);
    }

    hitBadge(point: Vec3): boolean {
        return this.hitSprite(this.badge, point);
    }

    hitResource(point: Vec3): boolean {
        return this.hitSprite(this.resource, point);
    }

    render(input: IBigMapPlotRenderInput): void {
        const { cell, tileWidth: width, tileHeight: height } = input;
        this.node.setPosition(input.x, input.y, 0);
        this.renderGlow(input.selected, width, height);

        const isEmpty = cell.slot === 'empty';
        if (!isEmpty && cell.anchorHexId >= 0 && cell.anchorHexId !== cell.hexId) {
            this.renderCovered(width, height);
            return;
        }
        const labelScale = Math.min(1, input.layoutScale);
        const contentSignature = `${cell.buildingId}|${cell.name}|${cell.level}|${cell.slot}|${cell.stored}|${cell.remainSeconds}`
            + `|${cell.resType ?? ''}|${cell.progress ?? ''}|${cell.anchorHexId}|${(cell.footprintHexIds ?? []).join(',')}`
            + `|${input.showName ? 1 : 0}|${width}:${height}:${labelScale}:${input.mainBuildingId}|${input.visualScale}`;
        if (this.contentSignature === contentSignature) return;
        this.contentSignature = contentSignature;

        const art = input.art;
        const frame = art?.buildings.get(cell.buildingId)
            ?? (cell.buildingId === input.mainBuildingId ? art?.home ?? null : null);
        const box = input.footprint;
        const centerX = box?.centerX ?? 0;
        const iconCenterY = (box?.centerY ?? 0) - height * 0.04;
        const iconHeight = this.fitIcon(frame, box, centerX, iconCenterY, input.visualScale, width, height);

        const iconBottom = iconCenterY - iconHeight / 2;
        const barWidth = (box?.width ?? width) * PROGRESS_BAR_WIDTH_RATIO;
        const barCenterY = iconBottom - PROGRESS_BAR_GAP - PROGRESS_BAR_HEIGHT / 2;
        this.renderProgressBar(cell, barWidth, centerX, barCenterY);
        this.nameLabel.node.setScale(labelScale, labelScale, 1);
        this.status.node.setScale(labelScale, labelScale, 1);

        this.nameLabel.node.active = input.showName && !isEmpty;
        this.nameLabel.string = isEmpty ? BIGMAP_PRESENTATION_TEXT.emptyPlot
            : cell.slot === 'constructing' ? cell.name
                : `${cell.name}\n${BIGMAP_PRESENTATION_TEXT.buildingLevel}${cell.level}`;
        this.nameLabel.color = BIGMAP_SKIN_COLORS.text;
        this.nameLabel.node.setPosition(centerX, (box?.centerY ?? 0) + iconHeight / 2 + height * 0.16, 0);

        this.badge.node.active = false;
        this.badgeTransform.setContentSize(width * 0.98, 28 * labelScale);
        this.badge.node.setPosition(0, -height * 0.44, 0);

        this.status.string = cell.remainSeconds > 0 ? formatBigMapDuration(cell.remainSeconds)
            : cell.stored > 0 ? `${BIGMAP_PRESENTATION_TEXT.stored} ${cell.stored}` : '';
        this.status.node.active = this.status.string.length > 0;
        this.status.node.setPosition(centerX, cell.remainSeconds > 0
            ? barCenterY - PROGRESS_BAR_HEIGHT / 2 - PROGRESS_TEXT_GAP
            : (box?.centerY ?? 0) + iconHeight / 2 + height * 0.08, 0);
        const resourceFrame = cell.stored > 0 && cell.resType ? art?.resources.get(cell.resType) ?? null : null;
        fitBigMapSprite(this.resource, resourceFrame, 26 * input.layoutScale, centerX,
            (box?.centerY ?? 0) + iconHeight / 2 + height * 0.3);
    }

    private renderGlow(selected: boolean, width: number, height: number): void {
        const signature = selected ? `${width}:${height}` : '';
        if (this.glowSignature === signature) return;
        this.glowSignature = signature;
        this.glow.node.active = selected;
        if (!selected) return;
        this.glow.color = BIGMAP_SKIN_COLORS.glowFill;
        requireBigMapTransform(this.glow.node).setContentSize(width * 0.84, height * 0.60);
        this.glow.node.setPosition(0, -height * 0.08, 0);
    }

    private renderCovered(width: number, height: number): void {
        const signature = `covered:${width}:${height}`;
        if (this.contentSignature === signature) return;
        this.contentSignature = signature;
        this.icon.node.active = false;
        this.nameLabel.node.active = false;
        this.status.node.active = false;
        this.resource.node.active = false;
        this.badge.node.active = false;
        if (this.progressSignature !== 'covered') {
            this.progressSignature = 'covered';
            this.progressRing.node.active = false;
        }
    }

    private renderProgressBar(cell: IBigMapPlotCellView, width: number, centerX: number, centerY: number): void {
        const urgent = cell.remainSeconds > 0 && cell.remainSeconds <= 60;
        const signature = `${cell.progress}|${urgent ? 1 : 0}|${width}|${centerX}|${centerY}`;
        if (this.progressSignature === signature) return;
        this.progressSignature = signature;
        if (!(cell.progress > 0)) {
            this.progressRing.node.active = false;
            return;
        }
        const height = PROGRESS_BAR_HEIGHT;
        const clamped = Math.max(0, Math.min(1, cell.progress));
        this.progressRing.node.active = true;
        this.progressRing.color = BIGMAP_SKIN_COLORS.ringUnder;
        requireBigMapTransform(this.progressRing.node).setContentSize(width, height);
        this.progressRing.node.setPosition(centerX, centerY, 0);
        const fill = this.progressFill;
        if (fill) {
            const fillWidth = width * clamped;
            fill.node.active = fillWidth > 0;
            fill.color = urgent ? BIGMAP_SKIN_COLORS.ringUrgent : BIGMAP_SKIN_COLORS.ringDone;
            requireBigMapTransform(fill.node).setContentSize(fillWidth, height);
            fill.node.setPosition(-width / 2 + fillWidth / 2, 0, 0);
        }
    }

    private fitIcon(
        frame: SpriteFrame | null,
        box: IBigMapPlotFootprintBox | null,
        x: number,
        y: number,
        visualScale: number,
        tileWidth: number,
        tileHeight: number,
    ): number {
        this.icon.spriteFrame = frame;
        this.icon.node.active = !!frame;
        if (!frame) return 0;

        this.icon.sizeMode = Sprite.SizeMode.CUSTOM;
        this.icon.trim = false;

        const ratio = Math.max(1, frame.rect.width) / Math.max(1, frame.rect.height);
        const scale = Number.isFinite(visualScale) && visualScale > 0 ? visualScale : 1;
        // 视觉缩放只放大绘制：上限取足迹盒（多格建筑）或单格（普通建筑），再乘 scale。
        const maxHeight = (box?.height ?? tileHeight) * scale;
        const maxWidth = (box?.width ?? tileWidth) * scale;
        const height = Math.min(maxHeight, maxWidth / ratio);
        const width = height * ratio;
        requireBigMapTransform(this.icon.node).setContentSize(width, height);
        this.icon.node.setScale(1, 1, 1);
        this.icon.node.setPosition(x, y, 0);
        return height;
    }

    private hitSprite(sprite: Sprite, point: Vec3): boolean {
        if (!sprite.node.active || !sprite.spriteFrame) return false;
        const transform = requireBigMapTransform(sprite.node);
        const local = transform.convertToNodeSpaceAR(point);
        return local.x >= -transform.width * transform.anchorX && local.x <= transform.width * (1 - transform.anchorX)
            && local.y >= -transform.height * transform.anchorY && local.y <= transform.height * (1 - transform.anchorY);
    }
}