import { easing, _decorator, Component, Label, Node, Sprite, SpriteFrame, UIOpacity, UITransform } from 'cc';
import type { ZCArtifactCast } from '../model/ZCGameTypes';
import { ZCOwner } from '../model/ZCMapConfig';
import {
    KILL_BANNER_PORTRAIT_CENTER_X,
    KILL_BANNER_TEXT_LEFT,
    KILL_BANNER_TEXT_RIGHT_MARGIN,
    killBannerPortraitPopProgress,
    killBannerPortraitScaleOf,
} from './ZCGameKillBannerView';

const { ccclass, property } = _decorator;

const ARTIFACT_BANNER_HEIGHT = 70;

const ARTIFACT_BANNER_CENTER_FROM_TOP = 0.30;

const PLATE_WIDTH_SCALE = 1.16;

export const ARTIFACT_BANNER_SLANT_DEGREES = 2.1;

const LABEL_LINE_HEIGHT = 44;

const FALLBACK_VIEW_WIDTH = 720;
const FALLBACK_VIEW_HEIGHT = 1280;

const PORTRAIT_SIZE_PLAYER = 88;
const PORTRAIT_HEAD_SIZE_PLAYER = 74;
const PORTRAIT_SIZE_OTHER = 77;
const PORTRAIT_HEAD_SIZE_OTHER = 66;

@ccclass('ZCGameArtifactBannerView')
export class ZCGameArtifactBannerView extends Component {

    private static readonly SLIDE_PROGRESS = 0.18;

    private static readonly FADE_IN_PROGRESS = 0.08;

    private static readonly FADE_START_PROGRESS = 0.78;
    private static readonly FADE_OUT_WINDOW = 1 - ZCGameArtifactBannerView.FADE_START_PROGRESS;

    @property({ type: UIOpacity, group: '节点引用', tooltip: '根节点 UIOpacity：整条横栏的淡入淡出由它承担' })
    bannerOpacity: UIOpacity = null!;

    @property({ type: Node, group: '节点引用', tooltip: 'Slant：底板与文字的斜切容器（抬头 2.1°）' })
    slantNode: Node = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'Slant/Plate：横栏底板，按 owner 换图（四色）' })
    plateSprite: Sprite = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'Slant/Name：「玩家名 使用了神器 【神器名】」' })
    nameLabel: Label = null!;

    @property({ type: Node, group: '节点引用', tooltip: 'Portrait：圆形头像容器（不跟着横栏旋转）' })
    portraitNode: Node = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'Portrait/Disc：zd_txk 圆盘，按 owner 换图（四色）' })
    discSprite: Sprite = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'Portrait/Head：玩家头像（CircleAvatar 圆裁）' })
    headSprite: Sprite = null!;

    @property({ type: SpriteFrame, group: '玩家配色', tooltip: '我方（player，蓝）：kill_banner_02' })
    platePlayer: SpriteFrame = null!;
    @property({ type: SpriteFrame, group: '玩家配色', tooltip: '2 号（enemy，红）：kill_banner_01' })
    plateEnemy: SpriteFrame = null!;
    @property({ type: SpriteFrame, group: '玩家配色', tooltip: '3 号（enemy2，黄）：kill_banner_04' })
    plateEnemy2: SpriteFrame = null!;
    @property({ type: SpriteFrame, group: '玩家配色', tooltip: '4 号（enemy3，紫）：kill_banner_03' })
    plateEnemy3: SpriteFrame = null!;

    @property({ type: SpriteFrame, group: '玩家配色', tooltip: '我方头像盘（88）：zd_txk_01' })
    discPlayer: SpriteFrame = null!;
    @property({ type: SpriteFrame, group: '玩家配色', tooltip: '2 号头像盘（77）：zd_txk_02' })
    discEnemy: SpriteFrame = null!;
    @property({ type: SpriteFrame, group: '玩家配色', tooltip: '3 号头像盘（77）：zd_txk_03' })
    discEnemy2: SpriteFrame = null!;
    @property({ type: SpriteFrame, group: '玩家配色', tooltip: '4 号头像盘（77）：zd_txk_04' })
    discEnemy3: SpriteFrame = null!;

    private viewWidth = FALLBACK_VIEW_WIDTH;
    private viewHeight = FALLBACK_VIEW_HEIGHT;
    private appliedWidth = -1;
    private appliedPortraitScale = -1;
    private appliedBannerOpacity = -1;
    private contentKey = '';

    private ownerNames: ReadonlyMap<ZCOwner, { readonly name: string }> | undefined;

    private portraitResolver: ((owner: ZCOwner) => SpriteFrame | null) | null = null;

    private ownerFrames: Record<ZCOwner, {
        readonly plate: SpriteFrame;
        readonly disc: SpriteFrame;
        readonly discSize: number;
        readonly headSize: number;
    }> | null = null;

    setLayout(placement: { readonly viewWidth: number; readonly viewHeight: number }): void {
        this.viewWidth = placement.viewWidth > 0 ? placement.viewWidth : FALLBACK_VIEW_WIDTH;
        this.viewHeight = placement.viewHeight > 0 ? placement.viewHeight : FALLBACK_VIEW_HEIGHT;
    }

    setOwnerNames(names: ReadonlyMap<ZCOwner, { readonly name: string }> | undefined): void {
        this.ownerNames = names;

        this.contentKey = '';
    }

    setPortraitResolver(resolver: ((owner: ZCOwner) => SpriteFrame | null) | undefined): void {
        this.portraitResolver = resolver ?? null;
        this.contentKey = '';
    }

    refreshPortrait(): void {
        this.contentKey = '';
    }

    render(cast: Readonly<ZCArtifactCast>, now: number): void {
        const duration = Math.max(0.001, cast.durationSeconds);
        const progress = Math.max(0, Math.min(1, (now - cast.startedAt) / duration));
        this.renderContent(cast);
        this.applyLayout();

        const startX = -this.viewWidth;
        const slide = Math.min(1, progress / ZCGameArtifactBannerView.SLIDE_PROGRESS);
        const eased = easing.cubicOut(slide);
        this.node.setPosition(startX + (0 - startX) * eased, artifactBannerYOf(this.viewHeight), 0);
        const opacity = Math.round(255 * this.alphaOf(progress));
        if (opacity !== this.appliedBannerOpacity) {
            this.appliedBannerOpacity = opacity;
            this.bannerOpacity.opacity = opacity;
        }

        const popScale = killBannerPortraitScaleOf(killBannerPortraitPopProgress(now - cast.startedAt));
        if (Math.abs(popScale - this.appliedPortraitScale) > 0.002) {
            this.appliedPortraitScale = popScale;
            this.portraitNode.setScale(popScale, popScale, 1);
        }
    }

    private renderContent(cast: Readonly<ZCArtifactCast>): void {
        const key = `${cast.id}|${cast.owner}|${cast.artifactName}`;
        if (key === this.contentKey) return;
        this.contentKey = key;
        const frames = this.framesFor(cast.owner);
        this.setSprite(this.plateSprite, frames.plate);
        this.setSprite(this.discSprite, frames.disc);

        this.writeSize(this.discSprite.node, frames.discSize, frames.discSize);
        this.writeSize(this.headSprite.node, frames.headSize, frames.headSize);
        const resolver = this.portraitResolver;
        this.setSprite(this.headSprite, resolver ? resolver(cast.owner) : null);
        this.nameLabel.string = artifactBannerTextOf(this.ownerNameOf(cast.owner), cast.artifactName);
    }

    private ownerNameOf(owner: ZCOwner): string {
        const ownerNames = this.ownerNames;
        const entry = ownerNames ? ownerNames.get(owner) : undefined;
        return entry && entry.name ? entry.name : owner;
    }

    private applyLayout(): void {
        const width = this.viewWidth;
        if (Math.abs(width - this.appliedWidth) < 0.5) return;
        this.appliedWidth = width;
        this.writeSize(this.node, width, ARTIFACT_BANNER_HEIGHT);
        this.writeSize(this.slantNode, width, ARTIFACT_BANNER_HEIGHT);
        this.writeSize(this.plateSprite.node, width * PLATE_WIDTH_SCALE, ARTIFACT_BANNER_HEIGHT);

        this.portraitNode.setPosition(-width / 2 + KILL_BANNER_PORTRAIT_CENTER_X, 0, 0);

        const left = -width / 2 + KILL_BANNER_TEXT_LEFT;
        const right = width / 2 - KILL_BANNER_TEXT_RIGHT_MARGIN;
        this.writeSize(this.nameLabel.node, Math.max(1, right - left), LABEL_LINE_HEIGHT);
        this.nameLabel.node.setPosition((left + right) / 2, 0, 0);
    }

    private writeSize(node: Node, width: number, height: number): void {
        node.getComponent(UITransform).setContentSize(width, height);
    }

    private alphaOf(progress: number): number {
        const fadeIn = Math.min(1, progress / ZCGameArtifactBannerView.FADE_IN_PROGRESS);
        const fadeOut = progress <= ZCGameArtifactBannerView.FADE_START_PROGRESS
            ? 1
            : Math.max(0, 1 - (progress - ZCGameArtifactBannerView.FADE_START_PROGRESS)
                / ZCGameArtifactBannerView.FADE_OUT_WINDOW);
        return fadeIn * fadeOut;
    }

    private framesFor(owner: ZCOwner): {
        readonly plate: SpriteFrame;
        readonly disc: SpriteFrame;
        readonly discSize: number;
        readonly headSize: number;
    } {
        if (!this.ownerFrames) {
            this.ownerFrames = {
                [ZCOwner.Player]: {
                    plate: this.platePlayer,
                    disc: this.discPlayer,
                    discSize: PORTRAIT_SIZE_PLAYER,
                    headSize: PORTRAIT_HEAD_SIZE_PLAYER,
                },
                [ZCOwner.Enemy]: {
                    plate: this.plateEnemy,
                    disc: this.discEnemy,
                    discSize: PORTRAIT_SIZE_OTHER,
                    headSize: PORTRAIT_HEAD_SIZE_OTHER,
                },
                [ZCOwner.Enemy2]: {
                    plate: this.plateEnemy2,
                    disc: this.discEnemy2,
                    discSize: PORTRAIT_SIZE_OTHER,
                    headSize: PORTRAIT_HEAD_SIZE_OTHER,
                },
                [ZCOwner.Enemy3]: {
                    plate: this.plateEnemy3,
                    disc: this.discEnemy3,
                    discSize: PORTRAIT_SIZE_OTHER,
                    headSize: PORTRAIT_HEAD_SIZE_OTHER,
                },
            };
        }
        return this.ownerFrames[owner] ?? this.ownerFrames[ZCOwner.Enemy3];
    }

    private setSprite(sprite: Sprite, frame: SpriteFrame | null): void {
        sprite.spriteFrame = frame;
        sprite.enabled = frame !== null;
    }
}

export function artifactBannerYOf(viewHeight: number): number {
    const height = viewHeight > 0 ? viewHeight : FALLBACK_VIEW_HEIGHT;
    return height * (0.5 - ARTIFACT_BANNER_CENTER_FROM_TOP);
}

export function artifactBannerTextOf(ownerName: string, artifactName: string): string {
    return `${ownerName} 使用了神器 【${artifactName || '神器'}】`;
}
