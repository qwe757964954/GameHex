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
/** 文字行高（字号 / 描边 / 加粗由 prefab 声明；SHRINK 兜长神器名）。*/
const LABEL_LINE_HEIGHT = 44;
/** 视口兜底：拿不到全屏层 UITransform 时按工程 designResolution。*/
const FALLBACK_VIEW_WIDTH = 720;
const FALLBACK_VIEW_HEIGHT = 1280;
/** 头像盘 / 头像边长：我方 88 / 74，其余三席 77 / 66（与击杀横栏、HUD 席位行同档）。*/
const PORTRAIT_SIZE_PLAYER = 88;
const PORTRAIT_HEAD_SIZE_PLAYER = 74;
const PORTRAIT_SIZE_OTHER = 77;
const PORTRAIT_HEAD_SIZE_OTHER = 66;

/**
 * 神器发动横栏：**非本地玩家**放出全屏序列帧类神器时，从左侧滑入的一整条细长横幅。
 *
 * 为什么要有它：全屏水浪是「转场级」特效，四个席位都播就会互相盖住、也看不出是谁放的。
 * 现在特效只给本地玩家播，其余三个席位用这条横栏通报「谁 使用了神器 【什么】」；
 * 玩家自己看到的是动画本身，**不出横栏**（否则同一次释放被播报两遍）。
 *
 * 版面与 `ZCGameKillBannerView` 同源：同高 70、同抬头 2.1°、同滑入 / 淡出 / 头像弹入曲线，
 * **底板四色 + 头像盘四色 + 玩家头像**逐项一致（底板 `kill_banner_01..04`，盘 `zd_txk_01..04`）。
 * 头像盘心距左缘 160、文字区左起 218 这些版面常量直接从击杀横栏 import，不在这里抄第二份。
 * 唯一差别：整条比击杀横栏往下让 7% 屏高（0.30 vs 0.23），两条同屏时不会互相压住。
 *
 * 头像盘与底板**必须同席位同色** —— 玩家看的是「红底 + 红盘 + 他的头像」这一组身份，
 * 只换底板会读成「不知是谁放的、但用了红方的东西」。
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
    /** owner 名字（`seatProfiles`），由渲染层注入；拿不到时用席位本身（与击杀横栏同一兜底）。*/
    private ownerNames: ReadonlyMap<ZCOwner, { readonly name: string }> | undefined;
    /** 玩家头像帧由渲染层按 owner 现取；拿不到就只留圆盘。*/
    private portraitResolver: ((owner: ZCOwner) => SpriteFrame | null) | null = null;
    /** owner → 底板 / 圆盘 / 盘径 / 头像径 查表，首次用到时按当前 @property 构建。*/
    private ownerFrames: Record<ZCOwner, {
        readonly plate: SpriteFrame;
        readonly disc: SpriteFrame;
        readonly discSize: number;
        readonly headSize: number;
    }> | null = null;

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

    setPortraitResolver(resolver: ((owner: ZCOwner) => SpriteFrame | null) | undefined): void {
        this.portraitResolver = resolver ?? null;
        this.contentKey = '';
    }

    /** 头像异步到货：作废内容键，下一帧重新取头像（横栏可能正停在「只有圆盘」的那一版）。*/
    refreshPortrait(): void {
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
        // 头像弹入：与击杀横栏逐字同曲线（0.55 → 1，0.22s，easeOutBack），落位时已经站定。
        const popScale = killBannerPortraitScaleOf(killBannerPortraitPopProgress(now - cast.startedAt));
        if (Math.abs(popScale - this.appliedPortraitScale) > 0.002) {
            this.appliedPortraitScale = popScale;
            this.portraitNode.setScale(popScale, popScale, 1);
        }
    }

    /** 底板 / 圆盘 / 头像 / 文案只在换通报时写；每帧只动位置、透明度与头像缩放。*/
    private renderContent(cast: Readonly<ZCArtifactCast>): void {
        const key = `${cast.id}|${cast.owner}|${cast.artifactName}`;
        if (key === this.contentKey) return;
        this.contentKey = key;
        const frames = this.framesFor(cast.owner);
        this.setSprite(this.plateSprite, frames.plate);
        this.setSprite(this.discSprite, frames.disc);
        // 我方 88 / 其他三席 77，头像随之 74 / 66 —— 与 `ZCGameKillBannerView` 同档。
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

    /** 尺寸只在层宽变化时重写（`setContentSize` 会置引擎变换脏标记，render 是每帧调的）。*/
    private applyLayout(): void {
        const width = this.viewWidth;
        if (Math.abs(width - this.appliedWidth) < 0.5) return;
        this.appliedWidth = width;
        this.writeSize(this.node, width, ARTIFACT_BANNER_HEIGHT);
        this.writeSize(this.slantNode, width, ARTIFACT_BANNER_HEIGHT);
        this.writeSize(this.plateSprite.node, width * PLATE_WIDTH_SCALE, ARTIFACT_BANNER_HEIGHT);
        // 头像盘心固定距屏幕左缘 160，横栏满宽 ⇒ 局部 x = -width / 2 + 160（与击杀横栏同一点）。
        this.portraitNode.setPosition(-width / 2 + KILL_BANNER_PORTRAIT_CENTER_X, 0, 0);
        // 文字区让开头像：左起 218、右留 20，宽度随层宽变但不能铺到盘上。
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

    /**
     * 四色底板与圆盘：底板按色相对齐（蓝 02 / 红 01 / 黄 04 / 紫 03，与击杀横栏同一映射），
     * 圆盘按 HUD 席位（player 01 / enemy 02 / enemy2 03 / enemy3 04）。
     * 两套映射方向相反是历史口径，别在这里「统一」—— 底板蓝是 02、圆盘蓝是 01。
     */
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
