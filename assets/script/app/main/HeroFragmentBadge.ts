import {
    _decorator,
    Component,
    Label,
    Node,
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

const { ccclass, property } = _decorator;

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

@ccclass('HeroFragmentBadge')
export class HeroFragmentBadge extends Component {
    @property({ type: Sprite, group: '节点引用', tooltip: 'BadgeCard：品级卡框' })
    cardSprite: Sprite = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'BadgeIcon：碎片卡面' })
    iconSprite: Sprite = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'BadgeBarBg：进度槽底' })
    barBg: Sprite = null!;

    @property({ type: UITransform, group: '节点引用', tooltip: 'BadgeBarBg 的 UITransform：提供槽宽、槽高与槽位 y' })
    barBgTransform: UITransform = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'BadgeBarFill：进度填充' })
    barFill: Sprite = null!;

    @property({ type: UITransform, group: '节点引用', tooltip: 'BadgeBarFill 的 UITransform' })
    barFillTransform: UITransform = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'BadgeBarShine：满进度刷光带' })
    barShine: Sprite = null!;

    @property({ type: UITransform, group: '节点引用', tooltip: 'BadgeBarShine 的 UITransform' })
    barShineTransform: UITransform = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'BadgePercent：百分比数字' })
    percentLabel: Label = null!;

    @property({ type: Node, group: '节点引用', tooltip: 'LiftAnchor：提供抬升量' })
    liftAnchor: Node = null!;

    @property({ type: UITransform, group: '节点引用', tooltip: 'HeroFragmentBadge 根节点 UITransform' })
    rootTransform: UITransform = null!;

    @property({ type: UIOpacity, group: '节点引用', tooltip: 'HeroFragmentBadge 根节点 UIOpacity' })
    rootOpacity: UIOpacity = null!;

    private readonly shineColor = createCommonScratchColor(255, 255, 255, 0);
    private readonly queue: IHeroBadgeQueued[] = [];
    private current: IHeroBadgeQueued | null = null;
    private elapsed = -1;
    private barWidth = 0;
    private barHeight = 0;
    private barY = 0;
    private lift = 0;

    attach(navBar: Node, heroButton: TabButton): void {
        this.node.layer = navBar.layer;
        this.node.setParent(navBar);
        this.node.setSiblingIndex(navBar.children.length - 1);
        this.node.active = false;
        this.barBg.color = BAR_BG_COLOR;
        this.barFill.color = BAR_FILL_COLOR;
        this.barShine.node.active = false;
        this.barWidth = this.barBgTransform.width;
        this.barHeight = this.barBgTransform.height;
        this.barY = this.barBg.node.position.y;
        this.lift = this.liftAnchor.position.y;
        this.placeAboveHeroButton(navBar, heroButton);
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
        if (!this.node.isValid) return;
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
        this.iconSprite.node.active = art.icon !== null;
        if (art.card) this.cardSprite.spriteFrame = art.card;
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

        this.barFill.node.active = filled > 0;
        if (filled > 0) {
            this.barFillTransform.setContentSize(filled, this.barHeight);
            this.barFill.node.setPosition(left + filled / 2, this.barY, 0);
        }

        if (shine && shine.opacity > 0 && filled > 2) {
            const center = left + shine.offset * filled;
            const x0 = Math.max(left, center - BADGE_SHINE_WIDTH / 2);
            const x1 = Math.min(left + filled, center + BADGE_SHINE_WIDTH / 2);
            const shineW = x1 - x0;
            if (shineW > 0) {
                this.shineColor.a = Math.round(200 * shine.opacity);
                this.barShine.color = this.shineColor;
                this.barShineTransform.setContentSize(shineW, Math.max(1, this.barHeight - 2));
                this.barShine.node.setPosition(x0 + shineW / 2, this.barY, 0);
                this.barShine.node.active = true;
            } else {
                this.barShine.node.active = false;
            }
        } else {
            this.barShine.node.active = false;
        }
        this.percentLabel.string = `${Math.round(ratio * 100)}%`;
        this.rootOpacity.opacity = Math.max(0, Math.min(255, Math.round(alpha * 255)));
    }

    private placeAboveHeroButton(navBar: Node, heroButton: TabButton): void {
        const icon = heroButton.icon;
        const iconTransform = icon?.isValid ? icon.node.getComponent(UITransform) : null;
        const navTransform = navBar.getComponent(UITransform);
        if (!iconTransform || !navTransform || this.rootTransform.height <= 0) return;
        const iconCenter = iconTransform.convertToWorldSpaceAR(new Vec3(0, 0, 0), new Vec3());
        const iconTop = iconTransform.convertToWorldSpaceAR(
            new Vec3(0, iconTransform.height / 2, 0), new Vec3());
        const center = navTransform.convertToNodeSpaceAR(iconCenter, new Vec3());
        const top = navTransform.convertToNodeSpaceAR(iconTop, new Vec3());
        this.node.setPosition(center.x, top.y + this.lift + this.rootTransform.height / 2, 0);
    }
}