import { easing, _decorator, Component, Label, Node, Sprite, SpriteFrame, UIOpacity, UITransform } from 'cc';
import type { ZCCardReveal } from '../model/ZCGameTypes';
import { ZC_OWNER_ORDER, ZCOwner } from '../model/ZCMapConfig';
import { zcMutableColor } from './ZCTheme';

const { ccclass, property } = _decorator;

const BANNER_HEIGHT = 417;
const MONSTER_CLAIM_TEXT = { defeat: '击败', reward: '获得援军' } as const;

const DESIGN_WIDTH = 720;

const BANNER_X = 0;

const FALLBACK_VIEW_HEIGHT = 1280;

export function clampCount(playerCount: number): number {
    if (!Number.isFinite(playerCount)) return 2;
    return Math.min(ZC_OWNER_ORDER.length, Math.max(2, Math.round(playerCount)));
}

export function slotOf(owner: ZCOwner, playerCount: number): number {
    const total = clampCount(playerCount);
    const index = ZC_OWNER_ORDER.indexOf(owner);
    if (index <= 0) return 0;
    return total - index;
}

export function bannerHeightOf(viewHeight: number, playerCount: number): number {
    const total = clampCount(playerCount);
    const height = (viewHeight > 0 ? viewHeight : FALLBACK_VIEW_HEIGHT) / total;

    return height > 1 ? height : BANNER_HEIGHT;
}

export function layoutYOf(owner: ZCOwner, playerCount: number, viewHeight: number): number {
    const total = clampCount(playerCount);
    const height = viewHeight > 0 ? viewHeight : FALLBACK_VIEW_HEIGHT;
    return -height / 2 + (height * (slotOf(owner, total) + 0.5)) / total;
}

export const LEGEND_ROLE_DROP_Y = 80;

export const LEGEND_ROLE_GENERATE_SECONDS = 0.7;

export const LEGEND_ROLE_TARGET_HEIGHT = 280;

export const LEGEND_ROLE_BOTTOM_Y = -188;

export function legendRoleScaleOf(frameHeight: number | null | undefined): number {
    if (typeof frameHeight !== 'number' || !Number.isFinite(frameHeight) || frameHeight <= 0) return 1;
    return LEGEND_ROLE_TARGET_HEIGHT / frameHeight;
}

export function legendRoleRestY(): number {
    return LEGEND_ROLE_BOTTOM_Y + LEGEND_ROLE_TARGET_HEIGHT / 2;
}

export function legendRoleProgress(elapsedSeconds: number, slideSeconds: number): number {
    if (!Number.isFinite(elapsedSeconds) || !Number.isFinite(slideSeconds)) return 0;
    const local = (elapsedSeconds - slideSeconds) / LEGEND_ROLE_GENERATE_SECONDS;
    if (!(local > 0)) return 0;
    return local >= 1 ? 1 : local;
}

export function legendRoleEase(progress: number): number {
    const k = !(progress > 0) ? 0 : progress >= 1 ? 1 : progress;
    return easing.cubicOut(k);
}

@ccclass('ZCGameLegendBannerView')
export class ZCGameLegendBannerView extends Component {

    private static readonly FALLBACK_VIEW_WIDTH = DESIGN_WIDTH;

    private static readonly SLIDE_PROGRESS = 0.18;

    private static readonly FADE_IN_PROGRESS = 0.08;

    private static readonly FADE_START_PROGRESS = 0.78;

    private static readonly FADE_OUT_WINDOW = 1 - ZCGameLegendBannerView.FADE_START_PROGRESS;

    @property({ type: UIOpacity, group: '节点引用', tooltip: '根节点上的 UIOpacity：整条横幅的淡入淡出由它一个组件承担' })
    bannerOpacity: UIOpacity = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'Banner：底板，按 owner 换图（四色）' })
    bannerSprite: Sprite = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'Role：阵容页角色立绘，未到货时回退兵种 idle / 建筑图' })
    roleSprite: Sprite = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'Title：固定的「传说卡牌」标题图' })
    titleSprite: Sprite = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'Portrait/Ring：头像环，按 owner 换图（四色）' })
    ringSprite: Sprite = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'Portrait/Ring/Head：玩家头像（CircleAvatar 圆裁）；拿不到头像时只留色环' })
    headSprite: Sprite = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'Name：卡名（卡表 name，如「吐豌豆骑手」）' })
    nameLabel: Label = null!;

    @property(Label)
    monsterClaimLabel: Label = null!;

    @property({ type: SpriteFrame, group: '玩家配色', tooltip: '我方（player，蓝）：legend_banner_02' })
    bannerPlayer: SpriteFrame = null!;
    @property({ type: SpriteFrame, group: '玩家配色', tooltip: '2 号（enemy，红）：legend_banner_01' })
    bannerEnemy: SpriteFrame = null!;
    @property({ type: SpriteFrame, group: '玩家配色', tooltip: '3 号（enemy2，黄）：legend_banner_04' })
    bannerEnemy2: SpriteFrame = null!;
    @property({ type: SpriteFrame, group: '玩家配色', tooltip: '4 号（enemy3，紫）：legend_banner_03' })
    bannerEnemy3: SpriteFrame = null!;

    @property({ type: SpriteFrame, group: '玩家配色', tooltip: '我方头像环（蓝）：legend_ring_02' })
    ringPlayer: SpriteFrame = null!;
    @property({ type: SpriteFrame, group: '玩家配色', tooltip: '2 号头像环（红）：legend_ring_01' })
    ringEnemy: SpriteFrame = null!;
    @property({ type: SpriteFrame, group: '玩家配色', tooltip: '3 号头像环（黄）：legend_ring_04' })
    ringEnemy2: SpriteFrame = null!;
    @property({ type: SpriteFrame, group: '玩家配色', tooltip: '4 号头像环（紫）：legend_ring_03' })
    ringEnemy3: SpriteFrame = null!;

    private contentKey = '';

    private ownerFrames: Record<ZCOwner, { banner: SpriteFrame; ring: SpriteFrame }> | null = null;

    private artResolver: ((reveal: Readonly<ZCCardReveal>) => SpriteFrame | null) | null = null;

    private portraitResolver: ((owner: ZCOwner) => SpriteFrame | null) | null = null;

    private playerCount = 2;
    private viewWidth = ZCGameLegendBannerView.FALLBACK_VIEW_WIDTH;
    private viewHeight = FALLBACK_VIEW_HEIGHT;

    private appliedWidth = -1;
    private appliedHeight = -1;

    private plateHeight: number | null = null;

    private roleRestY: number | null = null;

    private appliedRoleOpacity = -1;

    private appliedBannerOpacity = -1;

    private readonly roleColorScratch = zcMutableColor(255, 255, 255, 255);

    setLayout(placement: {
        readonly playerCount: number;
        readonly viewWidth: number;
        readonly viewHeight: number;
    }): void {

        this.playerCount = clampCount(placement.playerCount);
        this.viewWidth = placement.viewWidth > 0
            ? placement.viewWidth : ZCGameLegendBannerView.FALLBACK_VIEW_WIDTH;
        this.viewHeight = placement.viewHeight > 0 ? placement.viewHeight : FALLBACK_VIEW_HEIGHT;
    }

    setArtResolver(resolver: ((reveal: Readonly<ZCCardReveal>) => SpriteFrame | null) | undefined): void {
        this.artResolver = resolver ?? null;

        this.invalidateContent();
    }

    setPortraitResolver(resolver: ((owner: ZCOwner) => SpriteFrame | null) | undefined): void {
        this.portraitResolver = resolver ?? null;
        this.invalidateContent();
    }

    private invalidateContent(): void {
        this.contentKey = '';
    }

    render(reveal: Readonly<ZCCardReveal>, now: number): void {
        const duration = Math.max(0.001, reveal.durationSeconds);
        const progress = Math.max(0, Math.min(1, (now - reveal.startedAt) / duration));
        this.renderContent(reveal);

        this.applyLayout();

        const bannerHalfWidth = this.bannerWidth() / 2;
        const startX = -this.viewWidth / 2 - bannerHalfWidth;
        const slide = Math.min(1, progress / ZCGameLegendBannerView.SLIDE_PROGRESS);
        const eased = easing.cubicOut(slide);

        const targetY = layoutYOf(reveal.owner, this.playerCount, this.viewHeight);
        this.node.setPosition(startX + (0 - startX) * eased, targetY, 0);
        const bannerOpacity = Math.round(255 * this.alphaOf(progress));
        if (bannerOpacity !== this.appliedBannerOpacity) {
            this.appliedBannerOpacity = bannerOpacity;
            this.bannerOpacity.opacity = bannerOpacity;
        }

        const slideSeconds = ZCGameLegendBannerView.SLIDE_PROGRESS * duration;
        this.renderRoleGenerate(now - reveal.startedAt, slideSeconds);
    }

    private renderRoleGenerate(elapsedSeconds: number, slideSeconds: number): void {
        const sprite = this.roleSprite;
        const ease = legendRoleEase(legendRoleProgress(elapsedSeconds, slideSeconds));

        if (this.roleRestY === null) this.roleRestY = legendRoleRestY();
        const y = this.roleRestY + LEGEND_ROLE_DROP_Y * (1 - ease);
        const pos = sprite.node.position;
        if (Math.abs(pos.y - y) > 0.01) {
            sprite.node.setPosition(pos.x, y, pos.z);
        }
        const opacity = Math.round(255 * ease);
        if (opacity === this.appliedRoleOpacity) return;
        this.appliedRoleOpacity = opacity;
        this.roleColorScratch.a = opacity;
        sprite.color = this.roleColorScratch;
    }

    private applyRoleScale(): void {
        const sprite = this.roleSprite;
        const frame = sprite.spriteFrame;

        let height = 0;
        if (frame) {
            if (frame.originalSize && frame.originalSize.height > 0) {
                height = frame.originalSize.height;
            } else if (frame.rect && frame.rect.height > 0) {
                height = frame.rect.height;
            }
        }
        const scale = legendRoleScaleOf(height);
        sprite.node.setScale(scale, scale, 1);
    }

    private bannerWidth(): number {
        return this.viewWidth > 0 ? this.viewWidth : DESIGN_WIDTH;
    }

    private applyLayout(): void {
        const width = this.bannerWidth();
        const height = bannerHeightOf(this.viewHeight, this.playerCount);
        if (Math.abs(width - this.appliedWidth) < 0.5 && Math.abs(height - this.appliedHeight) < 0.5) return;
        this.appliedWidth = width;
        this.appliedHeight = height;

        this.writeSize(this.node, width, height);
        const plate = this.bannerSprite.node;

        if (this.plateHeight === null) {
            const transform = plate.getComponent(UITransform);
            this.plateHeight = transform.contentSize.height;
        }
        this.writeSize(plate, width, this.plateHeight);
        if (Math.abs(plate.position.x - BANNER_X) > 0.01) {
            plate.setPosition(BANNER_X, plate.position.y, plate.position.z);
        }
    }

    private writeSize(node: Node, width: number, height: number): void {
        node.getComponent(UITransform).setContentSize(width, height);
    }

    private ownerNames: ReadonlyMap<ZCOwner, { readonly name: string }> | undefined;
    setOwnerNames(names: ReadonlyMap<ZCOwner, { readonly name: string }> | undefined): void {
        this.ownerNames = names;
        this.invalidateContent();
    }

    private renderContent(reveal: Readonly<ZCCardReveal>): void {
        const key = `${reveal.cardId}|${reveal.owner}|${reveal.cardName}|${reveal.unitId ?? ''}|${reveal.monsterClaim === true}`;
        if (key === this.contentKey) return;
        this.contentKey = key;
        const frames = this.framesFor(reveal.owner);
        this.setSprite(this.bannerSprite, frames.banner);
        this.setSprite(this.ringSprite, frames.ring);
        const artResolver = this.artResolver;
        this.setSprite(this.roleSprite, artResolver ? artResolver(reveal) : null);

        this.applyRoleScale();
        const portraitResolver = this.portraitResolver;
        this.setSprite(this.headSprite, portraitResolver ? portraitResolver(reveal.owner) : null);
        this.titleSprite.node.active = !reveal.monsterClaim;
        this.nameLabel.node.active = !reveal.monsterClaim;
        this.monsterClaimLabel.node.active = reveal.monsterClaim === true;
        if (reveal.monsterClaim) {
            const ownerNames = this.ownerNames;
            const entry = ownerNames ? ownerNames.get(reveal.owner) : undefined;
            const ownerName = entry && entry.name ? entry.name : reveal.owner;
            this.monsterClaimLabel.string = `${ownerName}\n${MONSTER_CLAIM_TEXT.defeat} ${reveal.cardName}\n${MONSTER_CLAIM_TEXT.reward}`;
        } else {
            this.nameLabel.string = reveal.cardName;
        }
    }

    private alphaOf(progress: number): number {
        const fadeIn = Math.min(1, progress / ZCGameLegendBannerView.FADE_IN_PROGRESS);
        const fadeOut = progress <= ZCGameLegendBannerView.FADE_START_PROGRESS
            ? 1
            : Math.max(0, 1 - (progress - ZCGameLegendBannerView.FADE_START_PROGRESS) / ZCGameLegendBannerView.FADE_OUT_WINDOW);
        return fadeIn * fadeOut;
    }

    private framesFor(owner: ZCOwner): { banner: SpriteFrame; ring: SpriteFrame } {
        if (!this.ownerFrames) {
            this.ownerFrames = {
                [ZCOwner.Player]: { banner: this.bannerPlayer, ring: this.ringPlayer },
                [ZCOwner.Enemy]: { banner: this.bannerEnemy, ring: this.ringEnemy },
                [ZCOwner.Enemy2]: { banner: this.bannerEnemy2, ring: this.ringEnemy2 },
                [ZCOwner.Enemy3]: { banner: this.bannerEnemy3, ring: this.ringEnemy3 },
            };
        }

        return this.ownerFrames[owner] ?? this.ownerFrames[ZCOwner.Enemy3];
    }

    private setSprite(sprite: Sprite, frame: SpriteFrame | null): void {
        sprite.spriteFrame = frame;
        sprite.enabled = frame !== null;
    }
}
