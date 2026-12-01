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
} from '../territory/model/TerritoryHeroReward';

/**
 * 底栏「英雄 / 卡牌」按钮上方的碎片进度徽标（纯表现）。
 * 只在「碎片 + 经验都满」时播（真源在 detectTerritoryHeroBadges），多英雄串行。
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
    /** prefab 里进度条 / 百分比的原点 x —— 有碎片图时用它（图标右缘到条左缘恒 2px）。 */
    private readonly barHomeX: number;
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
        this.barHomeX = barNode.position.x;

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

    /** 进度条左缘：跟着 `barNode` 的 x 走（没有碎片图时整条会挪到 0 居中）。 */
    private get barLeft(): number {
        return this.barNode.position.x - this.barWidth / 2;
    }

    /**
     * 有没有碎片图，决定「图标槽要不要占位」。
     *
     * 真源是 `frames.get(cardId)`：奖励图标没解析到就是 `null`（缺图只降级、不报错）。
     * 但**槽位不能跟着留空**：那个槽是 44px 宽，空着会让「图标—进度条」之间凭空多出一截，
     * 用户看到的是「碎片和进度条离得老远」（2026-11-30 截图，红框里的空档就是这 44px）。
     * 所以没图时把图标槽关掉、进度条（与百分比）整体挪到根中心；有图时一切按 prefab 的 2px。
     */
    private applyIconPresence(hasArt: boolean): void {
        if (this.iconNode.active !== hasArt) this.iconNode.active = hasArt;
        const x = hasArt ? this.barHomeX : 0;
        if (this.barNode.position.x === x) return;
        this.barNode.setPosition(x, this.barNode.position.y, 0);
        this.fillNode.setPosition(x, this.fillNode.position.y, 0);
        this.percentNode?.setPosition(x, this.percentNode.position.y, 0);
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
        // 先定「图标槽占不占位」，再写这一帧 —— `apply` 里的 `barLeft` 是从节点位置现算的。
        this.applyIconPresence(next.frame !== null);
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
