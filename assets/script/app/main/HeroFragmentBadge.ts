import {
    instantiate,
    Label,
    Node,
    Prefab,
    Sprite,
    UIOpacity,
    UITransform,
    Vec3,
    type SpriteFrame
} from 'cc';
import { COMMON_THEME_COLORS, createCommonScratchColor } from '../common/CommonTheme';
import type { TabButton } from '../common/TabButton';
import {
    sortTerritoryHeroBadges,
    territoryHeroBadgeFrame,
    territoryHeroBadgeShineFrame,
    type ITerritoryHeroBadgeItem,
    type ITerritoryHeroBadgeShineFrame
} from '../territory/view/TerritoryHeroReward';

export const HERO_FRAGMENT_BADGE_PREFAB = 'ui/main/HeroFragmentBadge';

const BAR_BG_COLOR = COMMON_THEME_COLORS.heroBadgeBg;
const BAR_FILL_COLOR = COMMON_THEME_COLORS.heroBadgeFill;
const BADGE_SHINE_WIDTH = 26;

export interface IHeroFragmentBadgeArt {
    readonly icon: SpriteFrame | null;
    readonly card: SpriteFrame | null;
}

interface IHeroBadgeQueued {
    readonly item: ITerritoryHeroBadgeItem;
    readonly art: IHeroFragmentBadgeArt;
}

export type HeroFragmentBadgeFrames = ReadonlyMap<string, IHeroFragmentBadgeArt>;

export class HeroFragmentBadge {
    readonly node: Node;

    private readonly barBg: Sprite;
    private readonly barFill: Sprite;
    private readonly barFillNode: Node;
    private readonly barFillTransform: UITransform;
    private readonly barShine: Sprite | null;
    private readonly barShineNode: Node | null;
    private readonly barShineTransform: UITransform | null;
    private readonly iconSprite: Sprite;
    private readonly opacity: UIOpacity;
    private readonly percentLabel: Label | null;
    private readonly shineColor = createCommonScratchColor(255, 255, 255, 0);
    private readonly cardSprite: Sprite | null;
    private readonly iconNode: Node;
    private readonly percentNode: Node | null;
    private readonly barWidth: number;
    private readonly barHeight: number;
    private readonly barY: number;
    private readonly lift: number;

    private readonly queue: IHeroBadgeQueued[] = [];
    private current: IHeroBadgeQueued | null = null;
    private elapsed = -1;

    constructor(navBar: Node, heroButton: TabButton, prefab: Prefab) {
        this.node = instantiate(prefab);
        this.node.name = prefab.name;
        this.node.layer = navBar.layer;
        this.node.setParent(navBar);
        this.node.setSiblingIndex(navBar.children.length - 1);
        this.opacity = this.node.getComponent(UIOpacity);
        this.node.active = false;

        const rootTransform = this.node.getComponent(UITransform);
        const cardNode = this.node.getChildByName('BadgeCard');
        this.cardSprite = cardNode ? cardNode.getComponent(Sprite) : null;

        const barNode = this.childNode('BadgeBarBg');
        this.barBg = barNode.getComponent(Sprite);
        this.barBg.color = BAR_BG_COLOR;
        const fillNode = this.childNode('BadgeBarFill');
        this.barFillNode = fillNode;
        this.barFill = fillNode.getComponent(Sprite);
        this.barFill.color = BAR_FILL_COLOR;
        this.barFillTransform = fillNode.getComponent(UITransform);
        const shineNode = this.node.getChildByName('BadgeBarShine');
        this.barShineNode = shineNode;
        this.barShine = shineNode ? shineNode.getComponent(Sprite) : null;
        this.barShineTransform = shineNode ? shineNode.getComponent(UITransform) : null;
        if (this.barShineNode) this.barShineNode.active = false;
        const barTransform = barNode.getComponent(UITransform);
        this.barWidth = barTransform.width;
        this.barHeight = barTransform.height;
        this.barY = barNode.position.y;

        const iconNode = this.childNode('BadgeIcon');
        this.iconNode = iconNode;
        this.iconSprite = iconNode.getComponent(Sprite);
        this.iconSprite.trim = false;
        this.iconSprite.sizeMode = Sprite.SizeMode.CUSTOM;
        this.lift = this.childNode('LiftAnchor').position.y;
        const percentNode = this.node.getChildByName('BadgePercent');
        this.percentNode = percentNode;
        this.percentLabel = percentNode ? percentNode.getComponent(Label) : null;

        this.placeAboveHeroButton(navBar, heroButton, rootTransform);
    }

    private childNode(name: string): Node {
        const found = this.node.getChildByName(name);
        if (!found) throw new Error(`HeroFragmentBadge.prefab 缺少节点 ${name}`);
        return found;
    }

    enqueue(items: readonly ITerritoryHeroBadgeItem[], frames: HeroFragmentBadgeFrames): void {
        for (const item of sortTerritoryHeroBadges(items)) {
            this.queue.push({ item, art: frames.get(item.cardId) ?? { icon: null, card: null } });
        }
        if (!this.current && this.elapsed < 0) this.startNext();
    }

    step(dt: number): void {
        if (!this.current) return;
        const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
        this.elapsed += step;
        const fx = territoryHeroBadgeFrame(this.current.item.from, this.elapsed);
        if (!fx) {
            this.current = null;
            this.elapsed = -1;
            if (this.queue.length) this.startNext();
            else this.node.active = false;
            return;
        }
        this.apply(fx.progress, fx.opacity, territoryHeroBadgeShineFrame(this.elapsed));
    }

    dispose(): void {
        this.current = null;
        this.elapsed = -1;
        this.queue.length = 0;
        if (!this.node?.isValid) return;
        this.node.active = false;
        this.node.destroy();
    }

    private startNext(): void {
        const next = this.queue.shift();
        if (!next) {
            this.current = null;
            this.elapsed = -1;
            this.node.active = false;
            return;
        }
        this.current = next;
        this.elapsed = 0;
        this.node.active = true;
        this.applyArt(next.art);
        this.apply(territoryHeroBadgeFrame(next.item.from, 0)?.progress ?? 0, 1, null);
    }

    private applyArt(art: IHeroFragmentBadgeArt): void {
        this.iconSprite.spriteFrame = art.icon;
        this.iconNode.active = art.icon !== null;
        if (this.cardSprite && art.card) {
            this.cardSprite.spriteFrame = art.card;
        }
        if (art.icon && (!art.icon.texture || (art.icon.rect?.width ?? 0) <= 0)) {
            console.warn('[HeroFragmentBadge] 碎片图不可渲染 —— spriteFrame 有对象但纹理 / 内容框是空的，'
                + '检查图有没有真正进包');
        }
    }

    private apply(progress: number, alpha: number, shine: ITerritoryHeroBadgeShineFrame | null): void {
        const width = this.barWidth;
        const left = -width / 2;
        const ratio = Math.max(0, Math.min(1, progress));
        const filled = ratio * width;

        this.barFillNode.active = filled > 0;
        if (filled > 0) {
            this.barFillTransform.setContentSize(filled, this.barHeight);
            this.barFillNode.setPosition(left + filled / 2, this.barY, 0);
        }

        const shineNode = this.barShineNode;
        const shineSprite = this.barShine;
        const shineTransform = this.barShineTransform;
        if (shineNode && shineSprite && shineTransform) {
            if (shine && shine.opacity > 0 && filled > 2) {
                const center = left + shine.offset * filled;
                const x0 = Math.max(left, center - BADGE_SHINE_WIDTH / 2);
                const x1 = Math.min(left + filled, center + BADGE_SHINE_WIDTH / 2);
                const shineW = x1 - x0;
                if (shineW > 0) {
                    this.shineColor.a = Math.round(200 * shine.opacity);
                    shineSprite.color = this.shineColor;
                    shineTransform.setContentSize(shineW, Math.max(1, this.barHeight - 2));
                    shineNode.setPosition(x0 + shineW / 2, this.barY, 0);
                    shineNode.active = true;
                } else {
                    shineNode.active = false;
                }
            } else {
                shineNode.active = false;
            }
        }
        if (this.percentLabel) this.percentLabel.string = `${Math.round(ratio * 100)}%`;
        this.opacity.opacity = Math.max(0, Math.min(255, Math.round(alpha * 255)));
    }

    private placeAboveHeroButton(navBar: Node, heroButton: TabButton, rootTransform: UITransform): void {
        const icon = heroButton.icon;
        const iconTransform = icon?.isValid ? icon.node.getComponent(UITransform) : null;
        const navTransform = navBar.getComponent(UITransform);
        if (!iconTransform || !navTransform || rootTransform.height <= 0) return;
        const iconCenter = iconTransform.convertToWorldSpaceAR(new Vec3(0, 0, 0), new Vec3());
        const iconTop = iconTransform.convertToWorldSpaceAR(
            new Vec3(0, iconTransform.height / 2, 0), new Vec3());
        const center = navTransform.convertToNodeSpaceAR(iconCenter, new Vec3());
        const top = navTransform.convertToNodeSpaceAR(iconTop, new Vec3());
        this.node.setPosition(center.x, top.y + this.lift + rootTransform.height / 2, 0);
    }
}
