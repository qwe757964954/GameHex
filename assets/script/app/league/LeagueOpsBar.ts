import { _decorator, Button, Component, Node } from 'cc';
import type { ILeagueMemberActions } from './LeagueTable';

const { ccclass, property } = _decorator;

export enum LeagueOpsAction {
    Show = 'show',
    ToLeader = 'toLeader',
    ToAdmin = 'toAdmin',
    UnAdmin = 'unAdmin',
    Kick = 'kick',
}

@ccclass('LeagueOpsBar')
export class LeagueOpsBar extends Component {
    @property({ type: Node, tooltip: 'btn_show：查看' })
    showButton: Node = null;

    @property({ type: Node, tooltip: 'btn_to_leader：任命盟主' })
    toLeaderButton: Node = null;

    @property({ type: Node, tooltip: 'btn_to_admin：任命副盟主' })
    toAdminButton: Node = null;

    @property({ type: Node, tooltip: 'btn_un_admin：卸任副盟主' })
    unAdminButton: Node = null;

    @property({ type: Node, tooltip: 'btn_kick：踢出联盟' })
    kickButton: Node = null;

    @property({ type: Node, tooltip: 'click：全屏点击遮罩（点它收起浮层）' })
    clickMask: Node = null;

    onSelect: ((action: LeagueOpsAction) => void) | null = null;

    onDismiss: (() => void) | null = null;

    private bound = false;

    protected onLoad(): void {
        this.bind();
    }

    get isOpen(): boolean {
        return !!this.node && this.node.isValid && this.node.active;
    }

    show(actions: ILeagueMemberActions, y: number): void {
        this.bind();
        this.applyActions(actions);
        this.node.setPosition(this.node.position.x, y, this.node.position.z);
        this.node.active = true;
    }

    hide(): void {
        if (!this.node.isValid) return;
        if (!this.node.active) return;
        this.node.active = false;
        if (this.onDismiss) this.onDismiss();
    }

    applyActions(actions: ILeagueMemberActions): void {
        setActive(this.showButton, actions.show);
        setActive(this.toLeaderButton, actions.appointLeader);
        setActive(this.toAdminButton, actions.appointAdmin);
        setActive(this.unAdminButton, actions.dismissAdmin);
        setActive(this.kickButton, actions.kick);
    }

    private bind(): void {
        if (this.bound) return;
        this.bound = true;

        this.onClick(this.showButton, LeagueOpsAction.Show);
        this.onClick(this.toLeaderButton, LeagueOpsAction.ToLeader);
        this.onClick(this.toAdminButton, LeagueOpsAction.ToAdmin);
        this.onClick(this.unAdminButton, LeagueOpsAction.UnAdmin);
        this.onClick(this.kickButton, LeagueOpsAction.Kick);
        this.onClick(this.clickMask, null);
    }

    private onClick(node: Node | null, action: LeagueOpsAction | null): void {
        if (!node) {
            console.warn('[LeagueOpsBar] 按钮 / 遮罩节点缺失，点击不会生效');
            return;
        }
        const handler = (): void => {
            this.hide();
            if (action && this.onSelect) this.onSelect(action);
        };
        const button = node.getComponent(Button);
        if (!button) {
            console.warn('[LeagueOpsBar] 按钮节点缺少 cc.Button，点击不会生效');
            return;
        }
        button.node.on(Button.EventType.CLICK, handler, this);
    }
}

function setActive(node: Node | null, active: boolean): void {
    if (node && node.isValid) node.active = active;
}
