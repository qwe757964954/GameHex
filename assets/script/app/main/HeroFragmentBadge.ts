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

/**
 * 底栏「英雄 / 卡牌」按钮上方的碎片进度徽标（纯表现）。
 * 只在「这一级碎片 + 经验都够、能升级」时播（真源在 detectTerritoryHeroBadges）：
 * 本次新达成的从当前进度长满；本来就够、这次又掉了它碎片的定格满格演一遍（无增长动画）。
 * 🔴 种族经验不触发（2026-12-07 追加口径）：经验通用，一批经验会让所有「碎片够、只差经验」
 * 的卡同时可升级，全弹一遍太吵。
 * 由 MainTerritoryMap 惰性创建并随其 update 推进，不做 Component（避免 active=false 不跑 update）；
 * 填充用 Graphics 每帧重画，不用 ProgressBar（会被 Sprite 尺寸回写覆盖）。
 *
 * ## 版面（2026-12-08 用户口径：换成战斗里「点地块翻出来的小卡牌」）
 *
 * 需求原文：「碎片 icon + 进度的表达 换成战斗中点击地块翻出的小卡牌，把名字部分换成进度即可，
 * 位置还是在卡牌 icon 的上方，居中对齐，小卡牌 icon 底部和导航栏的卡牌 icon 平齐」。
 *
 * · **卡框**就是战斗 `ZCGameCardReveal` 那张（`image/frame/common_img_pzk_0N`，103×126，按品级换色），
 *   碎片图标当**卡面**填进框里 ⇒ 与战斗里翻出来的牌长得一模一样；
 * · **卡名那条 26px 深色横带换成进度**：深灰槽 + 绿色填充 + 白色 `NN%`，依旧长满刷光；
 * · 卡牌**底边**贴在底栏「卡牌」图标的**顶边**（`LiftAnchor.y = 0`，旧口径是再上抬 10px），水平居中。
 */

/** 徽标 prefab 的 resources 路径。 */
export const HERO_FRAGMENT_BADGE_PREFAB = 'ui/main/HeroFragmentBadge';

/** 槽底深灰：白字百分比压白槽会看不见。 */
const BAR_BG_COLOR = COMMON_THEME_COLORS.heroBadgeBg;
const BAR_FILL_COLOR = COMMON_THEME_COLORS.heroBadgeFill;
/** 刷光带宽度（逻辑 px），比槽高略窄地横扫，避免硬直角溢出圆角。 */
const BADGE_SHINE_WIDTH = 26;

/** 一张徽标要用的两张图。缺图只降级（空卡面 / 保留 prefab 默认框），不阻断表演。 */
export interface IHeroFragmentBadgeArt {
    /** 卡面 = 碎片道具图标（页面用 `ensureRewardIcon` 那套加载），缺图时卡框空着。 */
    readonly icon: SpriteFrame | null;
    /** 品级卡框（`common_img_pzk_0N`），由 `territoryHeroBadgeFrameName(rarity)` 决定。 */
    readonly card: SpriteFrame | null;
}

interface IHeroBadgeQueued {
    readonly item: ITerritoryHeroBadgeItem;
    readonly art: IHeroFragmentBadgeArt;
}

/** 页面异步把碎片图 / 卡框图备好后按 `cardId` 传进来；缺图只是空卡面，不阻断进度。 */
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
    /** 百分比数字来自 prefab；prefab 被外部回滚时软降级为「只有进度条」，不抛错。 */
    private readonly percentLabel: Label | null;
    /** 每帧只改 `.a`，不在 step 里 new Color。 */
    private readonly shineColor = createCommonScratchColor(255, 255, 255, 0);
    /** 全部版面值来自 prefab：卡框（软取）、进度条宽/高、抬升。 */
    private readonly cardSprite: Sprite | null;
    private readonly iconNode: Node;
    private readonly percentNode: Node | null;
    private readonly barWidth: number;
    private readonly barHeight: number;
    private readonly barY: number;
    private readonly lift: number;

    private readonly queue: IHeroBadgeQueued[] = [];
    private current: IHeroBadgeQueued | null = null;
    /** < 0 = 空闲。 */
    private elapsed = -1;

    constructor(navBar: Node, heroButton: TabButton, prefab: Prefab) {
        this.node = instantiate(prefab);
        this.node.name = prefab.name;
        this.node.layer = navBar.layer;
        this.node.setParent(navBar);
        // 底栏子节点顺序 = 渲染序：徽标必须压在七格按钮之上。
        this.node.setSiblingIndex(navBar.children.length - 1);
        this.opacity = this.node.getComponent(UIOpacity);
        this.node.active = false;

        const rootTransform = this.node.getComponent(UITransform);
        // 卡框与百分比都走**软取**：prefab 被外部进程回滚到旧版时不许抛错（发奖不能被打断）。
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

    /**
     * 入队一批「本次新达成」的英雄；已排好优先级的真源是 `sortTerritoryHeroBadges`。
     * 空闲时立刻起播第一个，播完才在 `step` 里出下一个 —— 绝不叠着一起演。
     */
    enqueue(items: readonly ITerritoryHeroBadgeItem[], frames: HeroFragmentBadgeFrames): void {
        for (const item of sortTerritoryHeroBadges(items)) {
            this.queue.push({ item, art: frames.get(item.cardId) ?? { icon: null, card: null } });
        }
        if (!this.current && this.elapsed < 0) this.startNext();
    }

    /** 每帧推进（由 `MainTerritoryMap.update` 在所有早退之前调用）。 */
    step(dt: number): void {
        if (!this.current) return;
        const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
        this.elapsed += step;
        const fx = territoryHeroBadgeFrame(this.current.item.from, this.elapsed);
        if (!fx) {
            // 这一位演完 ⇒ 同一帧起下一位，中间不留空档；队列空了才真正收起整个 UI。
            this.current = null;
            this.elapsed = -1;
            if (this.queue.length) this.startNext();
            else this.node.active = false;
            return;
        }
        // 每一场都是「本次新达成」⇒ 一定长满到 100%，长满那一刻起刷光。
        this.apply(fx.progress, fx.opacity, territoryHeroBadgeShineFrame(this.elapsed));
    }

    /** 换页 / 页面销毁：立刻收起，队列清空（纯表现，不碰任何业务状态）。 */
    dispose(): void {
        this.current = null;
        this.elapsed = -1;
        this.queue.length = 0;
        // 与 `BigMapPlayerLevelPanel.dispose()` 同口径：节点可能已被父级连带销毁，
        // 对已销毁节点再写 `active` / 再 `destroy()` 会打「destroy twice」。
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

    /**
     * 卡面 / 卡框只在换卡时写一次（每帧只动进度与透明度）。
     *
     * · 卡面为空 ⇒ 关掉 `BadgeIcon`，但**卡框留着**：卡框是容器，藏了会剩一条凭空浮着的进度条；
     * · 卡框图为空（加载失败）⇒ 保留 prefab 的默认框（绿），不把 Sprite 清成透明。
     */
    private applyArt(art: IHeroFragmentBadgeArt): void {
        this.iconSprite.spriteFrame = art.icon;
        this.iconNode.active = art.icon !== null;
        if (this.cardSprite && art.card) {
            this.cardSprite.spriteFrame = art.card;
        }
        // 「有 frame 但画不出来」是最难查的一种（占了位却看不见）：纹理缺了 / 内容框是空的，
        // 就在这里留一条 warn，别再让人去量截图。
        if (art.icon && (!art.icon.texture || (art.icon.rect?.width ?? 0) <= 0)) {
            console.warn('[HeroFragmentBadge] 碎片图不可渲染 —— spriteFrame 有对象但纹理 / 内容框是空的，'
                + '检查图有没有真正进包');
        }
    }

    /**
     * 全量写这一帧：两条 Graphics 清掉重画，百分比读写 Label，整体透明度交给根 UIOpacity。
     * 刷光复用同一支 Graphics（位置 / 透明度来自 territoryHeroBadgeShineFrame），只在长满后横扫。
     *
     * 🔴 一律按**节点原点**居中画（`left = -width / 2`）：Graphics 用的是自己节点的局部坐标，
     *    再叠一次节点 x 会把整条推歪半个条宽（旧版把条摆在 `x = 23` 上又减半宽，视觉上差 23px）。
     */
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

    /**
     * 卡牌**底边**贴在英雄按钮图标的**顶边**（`LiftAnchor.y = 0`；用户 2026-12-08：
     * 「小卡牌 icon 底部和导航栏的卡牌 icon 平齐」），水平居中在图标中心。
     *
     * 必须按图标顶边的世界坐标算，不能用「图标中心 + 固定偏移」：图标是 RAW Sprite、
     * 尺寸由 spriteFrame 回写，固定偏移会把徽标压在卡片中间。
     * 顶边 / 中心都走 convertToWorldSpaceAR，把节点 scale 一起算进去；徽标根 scale 恒为 1。
     */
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
