import { _decorator, Button, Component, Node } from 'cc';
import { PopupManager } from '../../framework/ui/PopupManager';
import { ChatPage } from './ChatPage';

const { ccclass, property } = _decorator;

@ccclass('ChatEntryButton')
export class ChatEntryButton extends Component {
    @property({
        type: Node,
        tooltip: '红点节点（可选，由宿主提供；当前底部聊天条未挂）',
    })
    redDot: Node | null = null;

    protected onLoad(): void {
        this.node.on(Button.EventType.CLICK, this.onClick, this);
    }

    private onClick(): void {
        void this.openChat();
    }

    async openChat(): Promise<void> {
        const popup = await PopupManager.inst.openAsync(ChatPage);
        if (!popup) console.error('[Chat] 入口按钮：聊天弹窗打开失败');
    }

    setRedDot(visible: boolean): void {
        if (this.redDot) this.redDot.active = visible;
    }
}
