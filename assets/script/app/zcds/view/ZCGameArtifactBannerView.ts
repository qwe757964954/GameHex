import { easing, _decorator, Component, Label, Node, Sprite, SpriteFrame, UIOpacity, UITransform } from 'cc';
import type { ZCArtifactCast } from '../model/ZCGameTypes';
import { ZCOwner } from '../model/ZCMapConfig';

const { ccclass, property } = _decorator;

/** 横栏高度（设计 px）：与野怪击杀横栏同高 70，底板同一张图（720×70）。*/
const ARTIFACT_BANNER_HEIGHT = 70;
/**
 * 横栏中心距 HUD 顶部的高度比例。
 * 比击杀横栏的 0.23 往下让一格（0.30）：两条同时在场时不互相压住（1280 高下相距 89.6px > 70）。
 */
const ARTIFACT_BANNER_CENTER_FROM_TOP = 0.30;
/** 底图两端带透明斜切，左右各延伸 16% 交给屏幕裁切（与击杀横栏同一口径）。*/
const PLATE_WIDTH_SCALE = 1.16;
/** 底板 + 文字的抬头角（度）；与击杀横栏一致，两张底图同一套美术。*/
export const ARTIFACT_BANNER_SLANT_DEGREES = 2.1;
/** 文字区左右留白：没有头像，整条底板都归文字。*/
const ARTIFACT_BANNER_TEXT_MARGIN = 28;
/** 文字行高（字号 / 描边 / 加粗由 prefab 声明；SHRINK 兜长神器名）。*/
const LABEL_LINE_HEIGHT = 44;
/** 视口兜底：拿不到全屏层 UITransform 时按工程 designResolution。*/
const FALLBACK_VIEW_WIDTH = 720;
const FALLBACK_VIEW_HEIGHT = 1280;

/**
 * 神器发动横栏：**非本地玩家**放出全屏序列帧类神器时，从左侧滑入的一整条细长横幅。
 *
 * 为什么要有它：全屏水浪是「转场级」特效，四个席位都播就会互相盖住、也看不出是谁放的。
 * 现在特效只给本地玩家播，其余三个席位用这条横栏通报「谁 使用了神器 【什么】」；
 * 玩家自己看到的是动画本身，**不出横栏**（否则同一次释放被播报两遍）。
 * 底板按 owner 取本色（与野怪击杀横栏同一套 `kill_banner_01..04`）。
 *
 * 版面与 `ZCGameKillBannerView` 同源（同高 70、同抬头 2.1°、同滑入 / 淡出曲线），
 * 但**没有头像盘**：文案本身就带玩家名，多一个头像只会挤掉半条底板。
 */
@ccclass('ZCGameArtifactBannerView')
export class ZCGameArtifactBannerView extends Component {

    /** 入场：从屏幕外一整个横幅宽度滑到落位（与击杀横栏同节奏）。*/
    private static readonly SLIDE_PROGRESS = 0.18;
    /** 前段顺带淡入，避免横栏从屏幕边缘「凭空出现」。*/
    private static readonly FADE_IN_PROGRESS = 0.08;
    /** 尾段整体淡出。*/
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

    @property({ type: SpriteFrame, group: '玩家配色', tooltip: '我方（player，蓝）：kill_banner_02' })
    platePlayer: SpriteFrame = null!;
    @property({ type: SpriteFrame, group: '玩家配色', tooltip: '2 号（enemy，红）：kill_banner_01' })
    plateEnemy: SpriteFrame = null!;
    @property({ type: SpriteFrame, group: '玩家配色', tooltip: '3 号（enemy2，黄）：kill_banner_04' })
    plateEnemy2: SpriteFrame = null!;
    @property({ type: SpriteFrame, group: '玩家配色', tooltip: '4 号（enemy3，紫）：kill_banner_03' })
    plateEnemy3: SpriteFrame = null!;

    private viewWidth = FALLBACK_VIEW_WIDTH;
    private viewHeight = FALLBACK_VIEW_HEIGHT;
    private appliedWidth = -1;
    private appliedBannerOpacity = -1;
    private contentKey = '';
    /** owner 名字（`seatProfiles`），由渲染层注入；拿不到时用席位本身（与击杀横栏同一兜底）。*/
    private ownerNames: ReadonlyMap<ZCOwner, { readonly name: string }> | undefined;
    /** owner → 底板查表，首次用到时按当前 @property 构建。*/
    private ownerPlate: Record<ZCOwner, SpriteFrame> | null = null;

    /** 落位上下文：横栏贴屏幕左缘满宽，只关心层宽高。*/
    setLayout(placement: { readonly viewWidth: number; readonly viewHeight: number }): void {
        this.viewWidth = placement.viewWidth > 0 ? placement.viewWidth : FALLBACK_VIEW_WIDTH;
        this.viewHeight = placement.viewHeight > 0 ? placement.viewHeight : FALLBACK_VIEW_HEIGHT;
    }

    setOwnerNames(names: ReadonlyMap<ZCOwner, { readonly name: string }> | undefined): void {
        this.ownerNames = names;
        // 名字晚到 ⇒ 同一条通报要重算文案（席位兜底名会变成真名）。
        this.contentKey = '';
    }

    render(cast: Readonly<ZCArtifactCast>, now: number): void {
        const duration = Math.max(0.001, cast.durationSeconds);
        const progress = Math.max(0, Math.min(1, (now - cast.startedAt) / duration));
        this.renderContent(cast);
        this.applyLayout();
        // 滑入：从屏幕外一整个横幅宽度滑到落位，缓动 easeOutCubic（与击杀横栏一致）。
        const startX = -this.viewWidth;
        const slide = Math.min(1, progress / ZCGameArtifactBannerView.SLIDE_PROGRESS);
        const eased = easing.cubicOut(slide);
        this.node.setPosition(startX + (0 - startX) * eased, artifactBannerYOf(this.viewHeight), 0);
        const opacity = Math.round(255 * this.alphaOf(progress));
        if (opacity !== this.appliedBannerOpacity) {
            this.appliedBannerOpacity = opacity;
            this.bannerOpacity.opacity = opacity;
        }
    }

    /** 底板 / 文案只在换通报时写；每帧只动位置与透明度。*/
    private renderContent(cast: Readonly<ZCArtifactCast>): void {
        const key = `${cast.id}|${cast.owner}|${cast.artifactName}`;
        if (key === this.contentKey) return;
        this.contentKey = key;
        this.setSprite(this.plateSprite, this.plateFor(cast.owner));
        this.nameLabel.string = artifactBannerTextOf(this.ownerNameOf(cast.owner), cast.artifactName);
    }

    private ownerNameOf(owner: ZCOwner): string {
        const ownerNames = this.ownerNames;
        const entry = ownerNames ? ownerNames.get(owner) : undefined;
        return entry && entry.name ? entry.name : owner;
    }

    /** 尺寸只在层宽变化时重写（`setContentSize` 会置引擎变换脏标记，render 是每帧调的）。*/
    private applyLayout(): void {
        const width = this.viewWidth;
        if (Math.abs(width - this.appliedWidth) < 0.5) return;
        this.appliedWidth = width;
        this.writeSize(this.node, width, ARTIFACT_BANNER_HEIGHT);
        this.writeSize(this.slantNode, width, ARTIFACT_BANNER_HEIGHT);
        this.writeSize(this.plateSprite.node, width * PLATE_WIDTH_SCALE, ARTIFACT_BANNER_HEIGHT);
        const textWidth = Math.max(1, width - ARTIFACT_BANNER_TEXT_MARGIN * 2);
        this.writeSize(this.nameLabel.node, textWidth, LABEL_LINE_HEIGHT);
        this.nameLabel.node.setPosition(0, 0, 0);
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

    /** 四色底板按色相对齐：蓝 02 / 红 01 / 黄 04 / 紫 03（与击杀横栏同一映射）。*/
    private plateFor(owner: ZCOwner): SpriteFrame {
        if (!this.ownerPlate) {
            this.ownerPlate = {
                [ZCOwner.Player]: this.platePlayer,
                [ZCOwner.Enemy]: this.plateEnemy,
                [ZCOwner.Enemy2]: this.plateEnemy2,
                [ZCOwner.Enemy3]: this.plateEnemy3,
            };
        }
        return this.ownerPlate[owner] ?? this.ownerPlate[ZCOwner.Enemy3];
    }

    /** `enabled` 绝对赋值：换席位时上一张图可能被禁用，不能只换 frame。*/
    private setSprite(sprite: Sprite, frame: SpriteFrame | null): void {
        if (sprite.spriteFrame !== frame) sprite.spriteFrame = frame;
        sprite.enabled = frame !== null;
    }
}

/** 横栏根节点中心 y（相对全屏层中心）：按视口高度定位。*/
export function artifactBannerYOf(viewHeight: number): number {
    const height = viewHeight > 0 ? viewHeight : FALLBACK_VIEW_HEIGHT;
    return height * (0.5 - ARTIFACT_BANNER_CENTER_FROM_TOP);
}

/** 「玩家名 使用了神器 【神器名】」；神器名缺失时退回「神器」（不写一条没有信息的空括号）。*/
export function artifactBannerTextOf(ownerName: string, artifactName: string): string {
    return `${ownerName} 使用了神器 【${artifactName || '神器'}】`;
}
