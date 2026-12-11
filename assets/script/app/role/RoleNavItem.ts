import { _decorator, Button, CCInteger, Color, Component, Label, Node, Sprite } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { COMMON_THEME_COLORS } from '../common/CommonTheme';
import { LockBreakPlayer } from '../common/LockBreak';
import { RoleEvent, RoleIntent } from './RoleEvents';
import type { RoleNavId } from './RoleTypes';

const { ccclass, property } = _decorator;

/** 上锁时图标 / 文案压暗用的颜色（与底栏锁格同一份，不另调一个灰）。 */
const NAV_LOCKED_TINT = COMMON_THEME_COLORS.tabDisabledTint;

/**
 * 角色页左侧导航的一格（挂 `ui/Role/Prefab` 的 `NavHero` / `NavMilitia` / … / `NavLeaderSkill`）。
 *
 * 这一格只做两件事：点击时把 `navId` 派发出去；被 `open` 表判为未解锁时压暗 + 挂锁。
 *
 * 压暗色与锁图**与底栏同一套**：`COMMON_THEME_COLORS.tabDisabledTint` +
 * `image/main/chest/chest_lock.png`（`tools/add_role_nav_lock.py` 写进 prefab 的 `LockIcon`，
 * 16×20 贴在**该格图标右上角**、与图标轻微重叠）。别在这里另调一个灰或换一张锁，
 * 也别把锁再挪回「格子正上方」——那会飘在图标顶上，看着像没挂上去。
 *
 * `navId` 是数据，**不从节点名反推** —— 改名 / 换序都不会静默错位。
 *
 * 上锁的格子**仍然派发** `Nav` 意图：拦下并弹「解锁条件」的是 `RoleController`
 * （宿主才知道锁从哪来）。组件里静默 return 会让锁格点了毫无反应。
 */
@ccclass('RoleNavItem')
export class RoleNavItem extends Component {
    @property({ type: CCInteger, tooltip: '导航 id：1 皮肤 / 2 民兵 / 3 金矿 / 4 近卫 / 5 预览 / 6 宝物 / 7 主公技' })
    navId: RoleNavId = 1;

    @property({ type: Node, tooltip: 'LockIcon：未解锁时显示的右上角锁（与底栏 TabButton 同一张 chest_lock）' })
    lockIcon: Node | null = null;

    /** 未解锁（`open` 表解锁条件没过）—— 由 `RolePage.applyNavLocks` 注入，不在 Inspector 配。 */
    private locked = false;
    private iconSprite: Sprite | null = null;
    private titleLabel: Label | null = null;
    /** 两态的基准色，首次取色时抓一次（`setFeatureLock` 会覆写，不能每拍重读）。 */
    private iconBaseColor: Color | null = null;
    private titleBaseColor: Color | null = null;
    /** 「锁消失」演出（与底栏 `TabButton` 同一个），只在锁着 → 放开那一拍起播。 */
    private readonly lockBreak = new LockBreakPlayer();

    protected onLoad(): void {
        this.node.on(Button.EventType.CLICK, this.onClick, this);
    }

    /**
     * 只改视觉，不拦点击 —— 拦与提示由控制器统一处理。
     *
     * 全量赋值（不做「状态没变就早退」）：读表可能重来一遍，锁态没变也要把
     * prefab 的默认值与当前判定对齐，否则会出现「状态是解锁、锁图还亮着」。
     */
    setFeatureLock(locked: boolean): void {
        // 锁原来是亮的、这一拍解开 ⇒ 演一次消失；反复渲染同一状态不演。
        const lockWasVisible = !!this.lockIcon?.isValid && this.lockIcon.active;
        this.locked = locked;
        this.applyTint();
        if (this.lockIcon) this.lockIcon.active = locked;
        if (!locked && lockWasVisible) this.lockBreak.play(this.lockIcon);
    }

    update(dt?: number): void {
        this.lockBreak.update(dt);
    }

    get isFeatureLocked(): boolean { return this.locked; }

    private applyTint(): void {
        const icon = this.resolveIcon();
        if (icon) {
            if (!this.iconBaseColor) this.iconBaseColor = icon.color.clone();
            icon.color = this.locked ? NAV_LOCKED_TINT : this.iconBaseColor;
        }
        const title = this.resolveTitle();
        if (title) {
            if (!this.titleBaseColor) this.titleBaseColor = title.color.clone();
            title.color = this.locked ? NAV_LOCKED_TINT : this.titleBaseColor;
        }
    }

    /** 子节点名来自 `Role.prefab`（`icon` / `title`）；取不到不抛 —— 缺图不该带崩整页。 */
    private resolveIcon(): Sprite | null {
        if (this.iconSprite?.isValid) return this.iconSprite;
        this.iconSprite = this.node.getChildByName('icon')?.getComponent(Sprite) ?? null;
        return this.iconSprite;
    }

    private resolveTitle(): Label | null {
        if (this.titleLabel?.isValid) return this.titleLabel;
        this.titleLabel = this.node.getChildByName('title')?.getComponent(Label) ?? null;
        return this.titleLabel;
    }

    private onClick = (): void => {
        EventMgr.instance.emit(RoleEvent.Intent, { kind: RoleIntent.Nav, navId: this.navId });
    };
}
