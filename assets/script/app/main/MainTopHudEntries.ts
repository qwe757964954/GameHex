import { _decorator, Button, Component, Node } from 'cc';
import { PopupManager } from '../../framework/ui/PopupManager';
import type { PopupBase } from '../../framework/ui/PopupBase';
import { RedDot } from '../common/RedDot';
import { FriendPage } from '../friend/FriendPage';
import { MailPage } from '../mail/MailPage';
import { rdExpr } from '../rd/RdTypes';
import { RdExprBinding } from '../rd/RedDotBinding';

const { ccclass, property } = _decorator;

/** 新顶栏复用已有好友、邮件页面，弹窗防连点由 PopupManager 统一处理。 */
@ccclass('MainTopHudEntries')
export class MainTopHudEntries extends Component {
    @property({ type: Button, tooltip: '好友图标按钮' })
    friendButton: Button = null!;

    @property({ type: Button, tooltip: '邮件图标按钮' })
    mailButton: Button = null!;

    @property({ type: RedDot, tooltip: '好友入口红点' })
    friendRedDot: RedDot = null!;

    @property({ type: RedDot, tooltip: '邮件入口红点' })
    mailRedDot: RedDot = null!;

    @property({ type: Node, tooltip: '好友文字点击区域' })
    friendLabel: Node = null!;

    @property({ type: Node, tooltip: '邮件文字点击区域' })
    mailLabel: Node = null!;

    private friendBinding: RdExprBinding = null!;
    private mailBinding: RdExprBinding = null!;

    onLoad(): void {
        this.friendButton.node.on(Button.EventType.CLICK, this.openFriend, this);
        this.mailButton.node.on(Button.EventType.CLICK, this.openMail, this);
        this.friendLabel.on(Node.EventType.TOUCH_END, this.openFriend, this);
        this.mailLabel.on(Node.EventType.TOUCH_END, this.openMail, this);

        this.friendBinding = new RdExprBinding(this.friendRedDot);
        this.mailBinding = new RdExprBinding(this.mailRedDot);
        this.friendBinding.bind(rdExpr('RDFriend'));
        this.mailBinding.bind(rdExpr('RDMail'));
    }

    onDestroy(): void {
        this.friendBinding.unbind();
        this.mailBinding.unbind();
    }

    private openFriend(): void {
        void this.openPopup(FriendPage);
    }

    private openMail(): void {
        void this.openPopup(MailPage);
    }

    private async openPopup(page: new () => PopupBase): Promise<void> {
        const manager = PopupManager.inst;
        try {
            const popup = await manager.openAsync(page);
            if (!this.isValid) return;
            if (!popup) console.error(`[MainTopHudEntries] ${page.name} 打开失败`);
        } catch (error) {
            console.error(`[MainTopHudEntries] ${page.name} 打开失败`, error);
        }
    }
}
