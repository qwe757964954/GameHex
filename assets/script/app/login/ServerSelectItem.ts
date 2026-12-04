import { _decorator, Button, Color, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { LoginUiEvent, type LoginIntentEvent, LoginIntent } from './LoginEvents';
import { ServerInfoData, ServerStatus } from './LoginProtocol';
import { LOGIN_THEME_COLORS } from './LoginTheme';

const { ccclass, property } = _decorator;

const NORMAL_STATUS_COLOR = LOGIN_THEME_COLORS.serverNormal;
const STATUS_COLORS: Record<number, Color> = {
    [ServerStatus.Maintenance]: LOGIN_THEME_COLORS.serverMaintenance,
    [ServerStatus.Full]: LOGIN_THEME_COLORS.serverFull,
    [ServerStatus.New]: LOGIN_THEME_COLORS.serverNew,
};

/**
 * 选服列表中的单个服务器条目。
 *
 * 对象池复用时全量更新展示与服务器 id；点击绑定仅随组件生命周期建立。
 */
@ccclass('ServerSelectItem')
export class ServerSelectItem extends Component {
    @property({ type: Sprite, tooltip: '服务器条目底图' })
    background: Sprite = null!;

    @property(SpriteFrame)
    normalFrame: SpriteFrame = null!;

    @property(SpriteFrame)
    selectedFrame: SpriteFrame = null!;

    @property(SpriteFrame)
    disabledFrame: SpriteFrame = null!;

    @property(Sprite)
    statusDot: Sprite = null!;

    @property(Node)
    selectedMark: Node = null!;

    @property({ type: Label, tooltip: '服务器名称' })
    nameLabel: Label = null!;

    @property({ type: Label, tooltip: '服务器状态（流畅 / 新服 / 爆满 / 维护）' })
    statusLabel: Label = null!;

    @property({ type: Label, tooltip: '上次登录标记（仅最近服显示）' })
    recentLabel: Label = null!;

    @property({ type: Button, tooltip: '整行按钮（维护中的服置灰不可点）' })
    button: Button = null!;

    private selection: { readonly owner: object; readonly serverId: number } | null = null;

    onLoad(): void { this.node.on(Button.EventType.CLICK, this.handleSelect, this); }

    initialize(server: ServerInfoData, selected: boolean, recentServerId: number | null, owner: object): void {
        this.selection = { owner, serverId: Number(server.serverId) };
        const disabled = server.status === ServerStatus.Maintenance;
        const recent = !disabled && recentServerId != null && Number(server.serverId) === recentServerId;
        this.node.name = `Server_${server.serverId}`;
        this.button.interactable = !disabled;

        this.background.spriteFrame = disabled ? this.disabledFrame : selected ? this.selectedFrame : this.normalFrame;
        this.statusDot.color = serverStatusColor(server);
        this.selectedMark.active = selected && !disabled;
        this.nameLabel.string = server.name;
        this.nameLabel.node.setPosition(this.nameLabel.node.position.x, recent ? 12 : 0, 0);
        this.recentLabel.node.active = recent;
        this.statusLabel.string = serverStatusText(server);
        this.statusLabel.color = serverStatusColor(server);
    }

    onDestroy(): void { this.selection = null; }

    private readonly handleSelect = (): void => {
        const selection = this.selection;
        if (selection) EventMgr.instance.emit(LoginUiEvent.Intent, { kind: LoginIntent.Select, serverId: selection.serverId } satisfies LoginIntentEvent);
    };

}

export function serverStatusColor(server: ServerInfoData): Color {
    return STATUS_COLORS[server.status] ?? NORMAL_STATUS_COLOR;
}

export function serverStatusText(server: ServerInfoData): string {
    if (server.status === ServerStatus.Maintenance) return '维护';
    if (server.status === ServerStatus.Full) return '爆满';
    if (server.status === ServerStatus.New) return '新服';
    return '流畅';
}
