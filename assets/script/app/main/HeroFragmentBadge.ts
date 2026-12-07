import {
    Color,
    Graphics,
    instantiate,
    Label,
    Node,
    Prefab,
    Sprite,
    UIOpacity,
    UITransform,
    Vec3,
    type SpriteFrame,
} from 'cc';
import type { TabButton } from '../common/TabButton';
import { COMMON_THEME_COLORS } from '../common/CommonTheme';
import {
    TERRITORY_HERO_BADGE_TOTAL_SECONDS,
    sortTerritoryHeroBadges,
    territoryHeroBadgeFrame,
    territoryHeroBadgeShineFrame,
    type ITerritoryHeroBadgeItem,
    type ITerritoryHeroBadgeShineFrame,
} from '../territory/view/TerritoryHeroReward';

/**
 * 底栏「英雄 / 卡牌」按钮上方的碎片进度徽标（纯表现）。
 * 只在「这一级碎片 + 经验都够、能升级」时播（真源在 detectTerritoryHeroBadges）：
 * 本次新达成的从当前进度长满；本来就够、这次又掉了它碎片的定格满格演一遍（无增长动画）。
 * 🔴 种族经验不触发（2026-12-07 追加口径）：经验通用，一批经验会让所有「碎片够、只差经验」
 * 的卡同时可升级，全弹一遍太吵。
 * 由 MainTerritoryMap 惰性创建并随其 update 推进，不做 Component（避免 active=false 不跑 update）；
 * 填充用 Graphics 每帧重画，不用 ProgressBar（会被 Sprite 尺寸回写覆盖）。
 */

/** 徽标 prefab 的 resources 路径。 */
export const HERO_FRAGMENT_BADGE_PREFAB = 'ui/main/HeroFragmentBadge';

/** 槽底深灰：白字百分比压白槽会看不见。 */
const BAR_BG_COLOR = COMMON_THEME_COLORS.heroBadgeBg;
const BAR_FILL_COLOR = COMMON_THEME_COLORS.heroBadgeFill;
/** 刷光带宽度（逻辑 px），比槽高略窄地横扫，避免硬直角溢出圆角。 */
const BADGE_SHINE_WIDTH = 26;

/**
 * 碎片图案**可见右缘**到进度条左缘的间距（逻辑 px）。2 → **1**（2026-12-04 用户口径：
 * 「碎片和进度中间的间距只保留 1」）。判的是「看得见的图案」到条，不是节点边界 ——
 * 碎片图是 `CUSTOM + trim = false`，原图自带的透明边也铺在 44 槽里，按节点算会凭空多出几像素。
 */
export const HERO_FRAGMENT_BADGE_ICON_GAP = 1;

interface IHeroBadgeQueued {
    readonly item: ITerritoryHeroBadgeItem;
    readonly frame: SpriteFrame | null;
}

/** 页面异步把碎片图备好后按 `cardId` 传进来；没有图只是空图标，不阻断进度条。 */
export type HeroFragmentBadgeFrames = ReadonlyMap<string, SpriteFrame | null>;

export class HeroFragmentBadge {
    readonly node: Node;

    private readonly barBg: Graphics;
    private readonly barFill: Graphics;
    private readonly iconSprite: Sprite;
    private readonly opacity: UIOpacity;
    /** 百分比数字来自 prefab；prefab 被外部回滚时软降级为「只有进度条」，不抛错。 */
    private readonly percentLabel: Label | null;
    /** 每帧只改 `.a`，不在 step 里 new Color。 */
    private readonly shineColor = new Color(255, 255, 255, 0);
    /** 全部版面值来自 prefab：根尺寸、进度条宽/高、距图标顶边的间隔。 */
    private readonly barNode: Node;
    private readonly fillNode: Node;
    private readonly iconNode: Node;
    private readonly percentNode: Node | null;
    /** prefab 里图标槽的出厂边长 —— 碎片图按 `CUSTOM` 铺满它，可见内容宽从这里折算。 */
    private readonly iconWidth: number;
    private readonly barWidth: number;
    private readonly barHeight: number;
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
        const barNode = this.childNode('BadgeBarBg');
        this.barNode = barNode;
        this.barBg = barNode.getComponent(Graphics);
        const fillNode = this.childNode('BadgeBarFill');
        this.fillNode = fillNode;
        this.barFill = fillNode.getComponent(Graphics);
        const barTransform = barNode.getComponent(UITransform);
        this.barWidth = barTransform.width;
        this.barHeight = barTransform.height;

        const iconNode = this.childNode('BadgeIcon');
        this.iconNode = iconNode;
        this.iconSprite = iconNode.getComponent(Sprite);
        this.iconSprite.trim = false;
        this.iconSprite.sizeMode = Sprite.SizeMode.CUSTOM;
        this.iconWidth = iconNode.getComponent(UITransform).width;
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

    /** 进度条左缘：跟着 `barNode` 的 x 走（没有碎片图时整条会挪到 0 居中）。 */
    private get barLeft(): number {
        return this.barNode.position.x - this.barWidth / 2;
    }

    /**
     * 碎片图在图标槽里的**可见内容宽**（逻辑 px）。
     *
     * 图标是 `CUSTOM + trim = false`：引擎把**整张原图**（`originalSize`）铺满 44 槽，
     * 图自带的透明边也一起铺进去。`rect` 是导入时按 alpha 算出的内容框
     * （`.meta` 的 `width/height` vs `rawWidth/rawHeight`），两者之比就是内容在原图里的占比。
     * 拿它折算，才能让「看得见的图案右缘」贴着进度条，而不是「节点右缘」贴着。
     *
     * 量不出来（帧是运行时拼的 / 没有 meta）时按满槽算 —— 宁可保守占位，也不把有图的图标藏掉。
     */
    private iconContentWidth(frame: SpriteFrame | null): number {
        if (!frame) return 0;
        const raw = frame.originalSize?.width ?? 0;
        const kept = frame.rect?.width ?? 0;
        if (!(raw > 0) || !(kept > 0)) return this.iconWidth;
        return this.iconWidth * Math.min(1, kept / raw);
    }

    /**
     * 按「碎片图案 + 1px + 进度条」整组居中排一次版。
     *
     * 真源是 `frames.get(cardId)`：奖励图标没解析到就是 `null`（缺图只降级、不报错）。
     * 没图时**槽位不留**：图标关掉、进度条（与百分比）挪到根中心 —— 否则那个 44px 空槽
     * 会让「碎片和进度条离得老远」（2026-11-30 截图，红框里的空档就是这 44px）。
     * 有图时按**可见内容宽**占位（见 `iconContentWidth`），图案右缘到条左缘恒为
     * `HERO_FRAGMENT_BADGE_ICON_GAP`；只按节点 44 算会把图的透明边算成间距（2026-12-04 截图）。
     *
     * 三个节点都要一起挪：`apply` 里的 `barLeft` 是从 `barNode.position.x` 现算的。
     */
    private applyIconLayout(frame: SpriteFrame | null): void {
        const contentWidth = this.iconContentWidth(frame);
        const hasArt = contentWidth > 0;
        if (this.iconNode.active !== hasArt) this.iconNode.active = hasArt;
        const gap = hasArt ? HERO_FRAGMENT_BADGE_ICON_GAP : 0;
        const groupWidth = contentWidth + gap + this.barWidth;
        const left = -groupWidth / 2;
        const barX = left + contentWidth + gap + this.barWidth / 2;
        const iconX = hasArt ? left + contentWidth / 2 : 0;
        this.iconNode.setPosition(iconX, this.iconNode.position.y, 0);
        if (this.barNode.position.x === barX) return;
        this.barNode.setPosition(barX, this.barNode.position.y, 0);
        this.fillNode.setPosition(barX, this.fillNode.position.y, 0);
        this.percentNode?.setPosition(barX, this.percentNode.position.y, 0);
    }

    /**
     * 入队一批「本次新达成」的英雄；已排好优先级的真源是 `sortTerritoryHeroBadges`。
     * 空闲时立刻起播第一个，播完才在 `step` 里出下一个 —— 绝不叠着一起演。
     */
    enqueue(items: readonly ITerritoryHeroBadgeItem[], frames: HeroFragmentBadgeFrames): void {
        for (const item of sortTerritoryHeroBadges(items)) {
            this.queue.push({ item, frame: frames.get(item.cardId) ?? null });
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
        if (this.iconSprite.spriteFrame !== next.frame) this.iconSprite.spriteFrame = next.frame;
        // 「有 frame 但画不出来」是最难查的一种（占了位却看不见，看着就像间距没改）：
        // 纹理缺了 / 内容框是空的，就在这里留一条 warn，别再让人去量截图。
        if (next.frame && (!next.frame.texture || (next.frame.rect?.width ?? 0) <= 0)) {
            console.warn(`[HeroFragmentBadge] 碎片图不可渲染（cardId ${next.item.cardId}）`
                + ' —— spriteFrame 有对象但纹理 / 内容框是空的，检查图有没有真正进包');
        }
        // 先定「图案占多宽、条摆在哪」，再写这一帧 —— `apply` 里的 `barLeft` 是从节点位置现算的。
        this.applyIconLayout(next.frame);
        this.apply(territoryHeroBadgeFrame(next.item.from, 0)?.progress ?? 0, 1, null);
    }

    /**
     * 全量写这一帧：两条 Graphics 清掉重画，百分比读写 Label，整体透明度交给根 UIOpacity。
     * 刷光复用同一支 Graphics（位置 / 透明度来自 territoryHeroBadgeShineFrame），只在长满后横扫。
     */
    private apply(progress: number, alpha: number, shine: ITerritoryHeroBadgeShineFrame | null): void {
        const left = this.barLeft;
        const width = this.barWidth;
        const half = this.barHeight / 2;
        const radius = half;
        const ratio = Math.max(0, Math.min(1, progress));

        this.barBg.clear();
        this.barBg.fillColor = BAR_BG_COLOR;
        this.barBg.roundRect(left, -half, width, this.barHeight, radius);
        this.barBg.fill();

        this.barFill.clear();
        const filled = ratio * width;
        if (filled > 0) {
            this.barFill.fillColor = BAR_FILL_COLOR;
            // 填充太窄时半径跟着收，否则圆角会鼓出槽的左端。
            this.barFill.roundRect(left, -half, filled, this.barHeight,
                Math.min(radius, filled / 2));
            this.barFill.fill();
            if (shine && shine.opacity > 0 && filled > 2) {
                const center = left + shine.offset * filled;
                const x0 = Math.max(left, center - BADGE_SHINE_WIDTH / 2);
                const x1 = Math.min(left + filled, center + BADGE_SHINE_WIDTH / 2);
                if (x1 > x0) {
                    this.shineColor.a = Math.round(200 * shine.opacity);
                    this.barFill.fillColor = this.shineColor;
                    this.barFill.rect(x0, -half + 1, x1 - x0, this.barHeight - 2);
                    this.barFill.fill();
                }
            }
        }
        const text = `${Math.round(ratio * 100)}%`;
        if (this.percentLabel && this.percentLabel.string !== text) this.percentLabel.string = text;
        const value = Math.max(0, Math.min(255, Math.round(alpha * 255)));
        if (this.opacity.opacity !== value) this.opacity.opacity = value;
    }

    /**
     * 摆在英雄按钮图标正上方 10px。必须按图标顶边的世界坐标算，不能用「图标中心 + 固定偏移」：
     * 图标是 RAW Sprite、尺寸由 spriteFrame 回写，固定偏移会把徽标压在卡片中间。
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
