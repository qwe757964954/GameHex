import { _decorator, Button, CCFloat, CCInteger, Color, Component, Label, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import { RdExprBinding } from '../rd/RedDotBinding';
import { RedDot } from './RedDot';
import {
    BUILDING_SHAKE_STRETCH,
    SPAWN_SHAKE_TOTAL_SECONDS,
    spawnShakeScaleX,
    spawnShakeScaleY,
} from '../../core/hex/ShakePresentation';
import { COMMON_THEME_COLORS } from './CommonTheme';
import { LockBreakPlayer } from './LockBreak';

const { ccclass, property } = _decorator;
const TAB_ENABLED_TINT = COMMON_THEME_COLORS.white;
const TAB_DISABLED_TINT = COMMON_THEME_COLORS.tabDisabledTint;

@ccclass('TabButton')
export class TabButton extends Component {
    @property({ type: Sprite, tooltip: '底图：本节点自带的 Sprite，随选中态换 offBgFrame / onBgFrame' })
    bg: Sprite = null!;

    @property({ type: Sprite, tooltip: '图标：子节点 Icon（选中 / 未选中两态见下面两个字段）' })
    icon: Sprite = null!;

    @property({ type: UITransform, tooltip: 'Icon 的 UITransform：供飞入奖励粒子定位终点' })
    iconTransform: UITransform = null!;

    @property({
        type: Label,
        tooltip: 'NameLabel：功能名（主界面底栏用；战令页签图内已含文字 ⇒ 实例里把该节点 active 置 false）',
    })
    nameLabel: Label = null!;

    @property({ type: SpriteFrame, tooltip: '底图·未选中（留空 = 不换底图，保留 prefab 现值）' })
    offBgFrame: SpriteFrame | null = null;

    @property({ type: SpriteFrame, tooltip: '底图·选中（留空 = 不换底图）' })
    onBgFrame: SpriteFrame | null = null;

    @property({ type: SpriteFrame, tooltip: '图标·未选中（所有实例必绑）' })
    offIcon: SpriteFrame = null!;

    @property({ type: SpriteFrame, tooltip: '图标·选中（所有实例必绑）' })
    onIcon: SpriteFrame = null!;

    @property({ type: RedDot, tooltip: 'RedDot：本格红点，挂 ui/common/RedDot.prefab 的实例' })
    redDot: RedDot = null!;

    @property({
        type: Node,
        tooltip: 'SelectBg：选中底板（主城七格的金色圆角块 nav_sel，压在图标下面）；留空 = 本格没有底板',
    })
    selectBg: Node | null = null;

    @property({ type: Node, tooltip: 'LockIcon：禁用时显示的右上角锁' })
    lockIcon: Node = null!;

    @property({ type: Color, tooltip: '名称·未选中颜色（主城七格 = 白色）' })
    offLabelColor: Color = new Color(255, 255, 255, 255);

    @property({ type: Color, tooltip: '名称·选中颜色（主城七格 = 白色，Label 自带深色描边）' })
    onLabelColor: Color = new Color(255, 255, 255, 255);

    @property({
        type: CCInteger,
        tooltip: '业务页签类型：主界面按 MainTab 识别；战令按 CmdBattleTokenType 识别',
    })
    tabType = -1;

    @property({ type: CCFloat, tooltip: '选中时图标额外上移的量（战令 26；主城实例 12）' })
    iconRaiseY = 0;

    private baseIconY: number | null = null;
    private rdBinding: RdExprBinding | null = null;
    private rdCount: number | boolean | null | undefined = 0;
    private readonly lockBreak = new LockBreakPlayer();
    private onSelect: (() => void) | null = null;
    private isEnabled = true;
    private isSelected = false;

    private hitElapsed = -1;
    private hitBaseScaleX = 1;
    private hitBaseScaleY = 1;

    protected onLoad(): void {
        this.ensureInit();
    }

    private ensureInit(): void {
        this.node.on(Button.EventType.CLICK, this.handleClick, this);
    }

    private handleClick(): void {
        if (!this.isEnabled) return;
        this.onSelect?.();
    }

    bindSelect(handler: (() => void) | null): void {
        this.ensureInit();
        this.onSelect = handler;
    }

    setLabel(text: string): void {
        this.nameLabel.string = text;
    }

    setEnabled(enabled: boolean): void {
        const lockWasVisible = this.lockIcon.isValid && this.lockIcon.active;
        this.isEnabled = enabled;
        if (enabled) {
            // 锁破碎动画进行中：重复同步启用态不先藏锁（`LockBreakPlayer.play` 对同一节点也会续播不重置）。
            if (!this.lockBreak.playing) this.lockIcon.active = false;
        } else {
            this.lockBreak.stop();
            this.lockIcon.active = true;
        }
        const tint = this.isEnabled ? TAB_ENABLED_TINT : TAB_DISABLED_TINT;
        this.icon.color = tint;
        this.bg.color = tint;
        this.nameLabel.color = this.isEnabled ? (this.isSelected ? this.onLabelColor : this.offLabelColor) : tint;
        this.syncRedDotLock();
        if (enabled && lockWasVisible) this.lockBreak.play(this.lockIcon);
    }

    private syncRedDotLock(): void {
        if (!this.redDot.isValid) return;
        if (this.rdBinding) {
            this.rdBinding.refresh();
            return;
        }
        this.redDot.setRedDot(this.isEnabled ? this.rdCount : 0);
    }

    private gateRedDot(value: number): number {
        return this.isEnabled ? value : 0;
    }

    setIconFrame(frame: SpriteFrame | null): void {
        if (frame) this.icon.spriteFrame = frame;
    }

    playHitFeedback(): void {
        if (!this.icon.isValid) return;
        if (this.hitElapsed < 0) {
            const scale = this.icon.node.scale;
            this.hitBaseScaleX = scale.x;
            this.hitBaseScaleY = scale.y;
        }
        this.hitElapsed = 0;
    }

    update(dt: number): void {
        this.lockBreak.update(dt);
        if (this.hitElapsed < 0) return;
        const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
        this.hitElapsed += step;
        if (!this.icon.isValid) {
            this.hitElapsed = -1;
            return;
        }
        if (this.hitElapsed >= SPAWN_SHAKE_TOTAL_SECONDS) {
            this.icon.node.setScale(this.hitBaseScaleX, this.hitBaseScaleY, 1);
            this.hitElapsed = -1;
            return;
        }
        const x = spawnShakeScaleX(this.hitElapsed, BUILDING_SHAKE_STRETCH);
        const y = spawnShakeScaleY(this.hitElapsed, BUILDING_SHAKE_STRETCH);
        this.icon.node.setScale(this.hitBaseScaleX * x, this.hitBaseScaleY * y, 1);
    }

    setSelected(selected: boolean): void {
        this.isSelected = selected;
        const bgFrame = selected ? this.onBgFrame : this.offBgFrame;
        if (bgFrame) this.bg.spriteFrame = bgFrame;

        this.icon.spriteFrame = selected ? this.onIcon : this.offIcon;

        if (this.selectBg) this.selectBg.active = selected;

        this.nameLabel.color = this.isEnabled
            ? (selected ? this.onLabelColor : this.offLabelColor)
            : TAB_DISABLED_TINT;

        if (this.iconRaiseY !== 0) {
            if (this.baseIconY === null) this.baseIconY = this.icon.node.position.y;
            const y = this.baseIconY + (selected ? this.iconRaiseY : 0);
            this.icon.node.setPosition(this.icon.node.position.x, y, this.icon.node.position.z);
        }
    }

    setRedDot(count: number | boolean | null | undefined): void {
        this.rdCount = count;
        this.redDot.setRedDot(this.isEnabled ? count : 0);
    }

    bindRedDotExpr(expr: string | null | undefined): void {
        if (!this.rdBinding) {
            this.rdBinding = new RdExprBinding(this.redDot);
            this.rdBinding.setGate((value) => this.gateRedDot(value));
        }
        this.rdBinding.bind(expr);
    }

    protected onDestroy(): void {
        if (this.rdBinding) {
            this.rdBinding.unbind();
            this.rdBinding = null;
        }
    }
}
