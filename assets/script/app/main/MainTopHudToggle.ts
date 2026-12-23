import { _decorator, Button, Component, Node } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('MainTopHudToggle')
export class MainTopHudToggle extends Component {
    @property({ type: Node, tooltip: 'EntryBar: background of the collapsible shortcuts' })
    entryBar: Node = null;

    @property({ type: Node, tooltip: 'Friend：好友图标' })
    friend: Node = null;

    @property({ type: Node, tooltip: 'Mail：邮件图标' })
    mail: Node = null;

    @property({ type: Node, tooltip: 'Rank：排行图标' })
    rank: Node = null;

    @property({ type: Node, tooltip: 'Invite：邀请图标' })
    invite: Node = null;

    @property({ type: Node, tooltip: 'Recruit：招募神灯图标' })
    recruit: Node = null;

    @property({ type: Node, tooltip: 'FriendLabel：好友文字' })
    friendLabel: Node = null;

    @property({ type: Node, tooltip: 'MailLabel：邮件文字' })
    mailLabel: Node = null;

    @property({ type: Node, tooltip: 'RankLabel：排行文字' })
    rankLabel: Node = null;

    @property({ type: Node, tooltip: 'InviteLabel：邀请文字' })
    inviteLabel: Node = null;

    @property({ type: Node, tooltip: 'RecruitLabel：招募文字' })
    recruitLabel: Node = null;

    @property({ type: Button, tooltip: 'Arrow：展开 / 收起按钮（绑 cc.Button）' })
    arrow: Button = null;

    private expanded = true;
    private guideLocked = false;

    onEnable(): void {
        this.arrow.node.on(Button.EventType.CLICK, this.toggle, this);
        this.applyState();
    }

    onDisable(): void {
        if (this.arrow.node) this.arrow.node.off(Button.EventType.CLICK, this.toggle, this);
    }

    setGuideLocked(locked: boolean): void {
        if (this.guideLocked === locked) return;
        this.guideLocked = locked;
        this.applyState();
    }

    private toggle(): void {
        this.expanded = !this.expanded;
        this.applyState();
    }

    private applyState(): void {
        this.setEntryGroupActive(!this.guideLocked && this.expanded);
        this.arrow.node.active = !this.guideLocked;
        this.arrow.node.angle = this.expanded ? 0 : 180;
    }

    private setEntryGroupActive(visible: boolean): void {
        this.entryBar.active = visible;
        this.friend.active = visible;
        this.mail.active = visible;
        this.rank.active = visible;
        this.invite.active = visible;
        this.recruit.active = visible;
        this.friendLabel.active = visible;
        this.mailLabel.active = visible;
        this.rankLabel.active = visible;
        this.inviteLabel.active = visible;
        this.recruitLabel.active = visible;
    }
}
