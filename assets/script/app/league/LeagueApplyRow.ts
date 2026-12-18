import { _decorator, Button, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import type { ILeagueApplyView } from './LeagueTable';

const { ccclass, property } = _decorator;

export enum LeagueApplyAction {
    Agree = 'agree',
    Reject = 'reject',
}

@ccclass('LeagueApplyRow')
export class LeagueApplyRow extends Component {
    @property({ type: Label, tooltip: 'lab_name：申请人名（26px 左对齐）' })
    nameLabel: Label = null!;

    @property({ type: Label, tooltip: 'lab_lv：等级（纯数字，无后缀）' })
    levelLabel: Label = null!;

    @property({ type: Label, tooltip: 'lab_power：战力（纯数字）' })
    powerLabel: Label = null!;

    @property({ type: Sprite, tooltip: 'icon：头像（宿主按 view.img 取图后调 applyAvatar）' })
    avatarSprite: Sprite = null!;

    @property({ type: Node, tooltip: 'btn_sure：同意（ 发 agree=true）' })
    agreeButton: Node = null;

    @property({ type: Node, tooltip: 'btn_kick：拒绝（ 名字叫 kick，语义是「拒绝」、发 agree=false）' })
    rejectButton: Node = null;

    onAction: ((action: LeagueApplyAction, view: ILeagueApplyView) => void) | null = null;

    onAvatar: ((view: ILeagueApplyView) => void) | null = null;

    private current: ILeagueApplyView | null = null;

    private avatarSeq = 0;

    private bound = false;

    protected onLoad(): void {
        this.bind();
    }

    get applyId(): string {
        return this.current?.applyId ?? '';
    }

    get view(): ILeagueApplyView | null {
        return this.current;
    }

    render(view: ILeagueApplyView | null): void {
        this.current = view;
        this.avatarSeq += 1;

        if (!view) {
            this.hide();
            return;
        }

        this.nameLabel.string = view.name;
        this.levelLabel.string = view.levelText;
        this.powerLabel.string = view.powerText;

        this.avatarSprite.spriteFrame = null;
    }

    get avatarToken(): number {
        return this.avatarSeq;
    }

    applyAvatar(frame: SpriteFrame | null, token: number): void {
        if (token !== this.avatarSeq) return;
        this.avatarSprite.spriteFrame = frame;
    }

    hide(): void {
        this.current = null;
        this.node.active = false;
    }

    private bind(): void {
        if (this.bound) return;
        this.bound = true;
        this.bindClick(this.agreeButton, () => this.emit(LeagueApplyAction.Agree));
        this.bindClick(this.rejectButton, () => this.emit(LeagueApplyAction.Reject));
        this.bindClick(this.avatarSprite ? this.avatarSprite.node : null, () => {
            const view = this.current;
            if (view && this.onAvatar) this.onAvatar(view);
        });
    }

    private bindClick(node: Node | null, handler: () => void): void {
        if (!node) {
            console.warn('[LeagueApplyRow] 行内某个可点节点缺失（生成器漏了？），该处点击不会生效');
            return;
        }
        const button = node.getComponent(Button);
        if (!button) {
            console.warn('[LeagueApplyRow] 节点缺少 cc.Button，点击不会生效');
            return;
        }
        button.node.on(Button.EventType.CLICK, handler, this);
    }

    private emit(action: LeagueApplyAction): void {
        const view = this.current;
        if (!view) return;
        if (this.onAction) this.onAction(action, view);
    }
}
