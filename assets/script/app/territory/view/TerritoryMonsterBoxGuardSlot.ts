import { _decorator, Component, Label, Node, Sprite, type SpriteFrame } from 'cc';
import type { ITerritoryMonsterInfo } from '../model/TerritoryMonsterInfo';

const { ccclass, property } = _decorator;

export interface ITerritoryMonsterBoxGuard {
    readonly icon: SpriteFrame | null;
    readonly unlocked: boolean;
    readonly unlockText: string;
    readonly countText: string;
    readonly info: ITerritoryMonsterInfo | null;
}

@ccclass('TerritoryMonsterBoxGuardSlot')
export class TerritoryMonsterBoxGuardSlot extends Component {
    @property({ type: Node, group: '节点引用', tooltip: 'CardBg：米黄卡底（锁定态也是这张，不再换深棕底）' })
    private cardBg: Node = null!;

    @property({ type: Sprite, group: '节点引用', tooltip: 'Icon：守护怪头像（锁定态也画，提前披露样式）' })
    private icon: Sprite = null!;

    @property({ type: Node, group: '节点引用', tooltip: 'Lock：锁标（居中压在头像上）' })
    private lock: Node = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'UnlockLabel：解锁文案（头像下方，与 CountLabel 同一行）' })
    private unlockLabel: Label = null!;

    @property({ type: Label, group: '节点引用', tooltip: 'CountLabel：数量文案（如「数量：44」）' })
    private countLabel: Label = null!;

    render(guard?: ITerritoryMonsterBoxGuard): void {
        if (!guard) {
            this.node.active = false;
            return;
        }
        this.node.active = true;
        this.cardBg.active = true;
        this.icon.spriteFrame = guard.icon;
        this.icon.node.active = guard.unlocked || guard.icon !== null;
        this.lock.active = !guard.unlocked;
        this.unlockLabel.string = guard.unlockText;
        this.unlockLabel.node.active = guard.unlockText !== '';
        this.countLabel.string = guard.countText;
        this.countLabel.node.active = guard.countText !== '';
    }
}
