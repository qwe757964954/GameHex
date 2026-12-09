import { _decorator, Button, Color, Component, Label, Node, Sprite } from 'cc';
import { EventMgr } from '../../../framework/event/EventMgr';
import { COMMON_THEME_COLORS } from '../../common/CommonTheme';
import type { FeatureLockState } from '../../main/FeatureUnlock';

const { ccclass, property } = _decorator;

export const ADVENTURE_ENTRY_EVENT = 'adventure:select-entry';

/** 未解锁卡片的压暗色：与底栏页签 / 角色页导航同一份，不另调一个灰。 */
const CARD_LOCKED_TINT = COMMON_THEME_COLORS.tabDisabledTint;

/**
 * 卡片右上角锁图所在节点名（`tools/add_adventure_lock.py` 写进 prefab）。
 * 锁图用 `image/main/chest/chest_lock.png` —— 与底栏 `TabButton.lockIcon`、角色页 `RoleNavItem` 同一张。
 */
export const ADVENTURE_LOCK_NODE_NAME = 'LockIcon';

/**
 * 挑战页（`ui/adventure/AdventurePage`）：五张副本 / 福利卡片。
 *
 * 这一页只做两件事：点击时把**卡片下标**派发出去；被 `open` 表判为未解锁的卡片压暗 + 挂锁。
 * 拦点击与弹「解锁条件」不在组件里（宿主才知道锁从哪来），组件对锁格**照常派发**，
 * 否则玩家点了会毫无反应，看着像界面卡死。
 *
 * 压暗口径与底栏一致：把卡片子树里的 `Sprite` / `Label` 颜色统一改成
 * `COMMON_THEME_COLORS.tabDisabledTint`，原色只抓第一次；锁图本身不参与压暗（要留出辨识度）。
 * 不做「状态没变就早退」—— 读表可能重来一遍，锁态没变也要把 prefab 默认值与判定对齐。
 */
@ccclass('AdventurePage')
export class AdventurePage extends Component {
    @property([Button])
    private cards: Button[] = [];

    /** 压暗前的原色（首次取色时抓一次，之后都按它还原）。 */
    private readonly baseColors = new Map<Sprite | Label, Color>();

    onLoad(): void {
        for (const card of this.cards) card.node.on(Button.EventType.CLICK, this.onEntryClick, this);
    }

    /** 卡片数量（组合层按它决定要判几格）。 */
    get cardCount(): number { return this.cards.length; }

    /**
     * 落锁态：键 = 卡片下标（与 {@link ADVENTURE_ENTRY_EVENT} 派发的下标同源）。
     * 表里缺席的下标按「未锁」处理，与 `resolveFeatureLock` 的「缺行 = 不锁」同口径。
     */
    applyFeatureLocks(locks: ReadonlyMap<number, FeatureLockState>): void {
        for (let index = 0; index < this.cards.length; index++) {
            this.applyCardLock(index, locks.get(index)?.locked === true);
        }
    }

    private applyCardLock(index: number, locked: boolean): void {
        const card = this.cards[index];
        if (!card?.node?.isValid) return;
        const lock = this.lockNodeOf(card);
        // 锁图自己不压暗：压成一样的灰会让「有锁」这件事反而看不出来。
        for (const sprite of card.node.getComponentsInChildren(Sprite)) {
            if (lock && isInside(sprite.node, lock)) continue;
            this.tint(sprite, locked);
        }
        for (const label of card.node.getComponentsInChildren(Label)) {
            this.tint(label, locked);
        }
        if (lock) lock.active = locked;
    }

    private tint(target: Sprite | Label, locked: boolean): void {
        let base = this.baseColors.get(target);
        if (!base) {
            base = target.color.clone();
            this.baseColors.set(target, base);
        }
        target.color = locked ? CARD_LOCKED_TINT : base;
    }

    /** 锁图节点按名字取（与 `RoleNavItem` 取 `icon` / `title` 同一手法）；缺了只是没锁图，不带崩整页。 */
    private lockNodeOf(card: Button): Node | null {
        return card.node.getChildByName(ADVENTURE_LOCK_NODE_NAME);
    }

    private onEntryClick(card: Button): void {
        EventMgr.instance.emit(ADVENTURE_ENTRY_EVENT, this.cards.indexOf(card), this);
    }
}

/** `node` 是否在 `ancestor` 子树内（含自身）；用于把锁图排除出压暗范围。 */
function isInside(node: Node, ancestor: Node): boolean {
    for (let current: Node | null = node; current; current = current.parent) {
        if (current === ancestor) return true;
    }
    return false;
}
