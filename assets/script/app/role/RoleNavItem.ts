import { _decorator, Button, CCInteger, Color, Component, Label, Node, Sprite } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { COMMON_THEME_COLORS } from '../common/CommonTheme';
import { LockBreakPlayer } from '../common/LockBreak';
import { RoleEvent, RoleIntent } from './RoleEvents';
import type { RoleNavId } from './RoleTypes';

const { ccclass, property } = _decorator;

const NAV_LOCKED_TINT = COMMON_THEME_COLORS.tabDisabledTint;

@ccclass('RoleNavItem')
export class RoleNavItem extends Component {
    @property({ type: CCInteger, tooltip: '导航 id：1 皮肤 / 2 民兵 / 3 金矿 / 4 近卫 / 5 预览 / 6 宝物 / 7 主公技' })
    navId: RoleNavId = 1;

    @property({ type: Node, tooltip: 'LockIcon：未解锁时显示的右上角锁（与底栏 TabButton 同一张 chest_lock）' })
    lockIcon: Node | null = null;

    private locked = false;
    private iconSprite: Sprite | null = null;
    private titleLabel: Label | null = null;
    private iconBaseColor: Color | null = null;
    private titleBaseColor: Color | null = null;
    private readonly lockBreak = new LockBreakPlayer();

    protected onLoad(): void {
        this.node.on(Button.EventType.CLICK, this.onClick, this);
    }

    setFeatureLock(locked: boolean): void {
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
