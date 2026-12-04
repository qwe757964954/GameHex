import { _decorator, Button, Component, EditBox, Label, Node, Sprite, SpriteFrame } from 'cc';
import { PanelHeader } from '../common/PanelHeader';
import { EventMgr } from '../../framework/event/EventMgr';
import { LoginIntent, LoginUiEvent, type ILoginViewState } from './LoginEvents';
import { LOGIN_THEME_COLORS } from './LoginTheme';
import { ServerInfoData, ServerStatus } from './LoginProtocol';
import { serverStatusText } from './ServerSelectItem';

const { ccclass, property } = _decorator;
const STATUS_COLOR = LOGIN_THEME_COLORS.statusText;

@ccclass('LoginPage')
export class LoginPage extends Component {
    // ===== 编辑器拖拽绑定 =====
    @property({ type: EditBox, tooltip: '账号输入框 AccountEdit' })
    accountInput: EditBox = null!;

    @property({ type: EditBox, tooltip: '密码输入框 PasswordAccount' })
    passwordInput: EditBox = null!;

    @property({ type: Label, tooltip: '服务器按钮文字 ServerLab' })
    serverButtonLabel: Label = null!;

    @property(Sprite)
    serverStatusDot: Sprite = null!;

    @property({ type: Label, tooltip: '登录状态文字 StatusLabel' })
    statusLabel: Label | null = null;

    @property({ type: Label, tooltip: '版本号文字 VersionLabel' })
    versionLabel: Label = null!;

    @property({ type: PanelHeader, tooltip: '登录卡标题栏 TitleBg（选服弹窗打开时隐藏，避免双层标题）' })
    header: PanelHeader | null = null;

    @property({ type: Node, tooltip: '选择服务器按钮 ServerBtn' })
    serverButton: Node = null!;

    @property({ type: Node, tooltip: '登录按钮 LoginBtn' })
    loginButton: Node = null!;

    @property({ type: Node, tooltip: '注册按钮 RegisterBtn' })
    registerButton: Node = null!;

    // ===== 新增绑定（prefab 中需对应节点） =====
    @property({ type: Node, tooltip: '协议勾选框 AgreementToggle（点击切换勾选状态）' })
    agreementToggle: Node | null = null;

    @property({ type: Node, tooltip: '协议勾选图标 AgreementCheck（勾选时显示）' })
    agreementCheck: Node | null = null;

    @property({ type: Node, tooltip: '密码可见性切换按钮 PasswordToggleBtn（小眼睛图标）' })
    passwordToggleBtn: Node | null = null;

    @property({ type: Sprite, tooltip: '密码输入框眼睛图标 PasswordEye' })
    passwordEye: Sprite = null!;

    @property({ type: SpriteFrame, tooltip: '密码隐藏状态（带斜线）的眼睛图标' })
    passwordHiddenFrame: SpriteFrame = null!;

    @property({ type: SpriteFrame, tooltip: '密码可见状态的眼睛图标' })
    passwordVisibleFrame: SpriteFrame = null!;

    @property({ type: Label, tooltip: '服务器状态文字 ServerStatusText' })
    serverStatusLabel: Label = null!;

    @property({ type: SpriteFrame, tooltip: '服务器状态点：流畅' })
    serverDotNormalFrame: SpriteFrame = null!;

    @property({ type: SpriteFrame, tooltip: '服务器状态点：爆满' })
    serverDotFullFrame: SpriteFrame = null!;

    @property({ type: SpriteFrame, tooltip: '服务器状态点：维护' })
    serverDotMaintenanceFrame: SpriteFrame = null!;

    @property({ type: Node, tooltip: '渠道一键登录主按钮 PlatformLoginBtn（微信/抖音渠道显示）' })
    platformLoginBtn: Node | null = null;

    @property({ type: Node, tooltip: '账号密码登录区域 AccountPasswordArea（开发者模式显示）' })
    accountPasswordArea: Node | null = null;

    @property({ type: Node, tooltip: 'GM 按钮 GmBtn（仅开发/体验渠道显示）' })
    gmBtn: Node | null = null;

    onLoad(): void {
        if (!this.statusLabel) {
            this.statusLabel = this.node.getChildByName('StatusLabel')?.getComponent(Label) ?? null;
        }
        this.serverButton.on(Button.EventType.CLICK, this.onServers, this);
        this.loginButton.on(Button.EventType.CLICK, this.onLogin, this);
        this.registerButton.on(Button.EventType.CLICK, this.onRegister, this);

        // 新增事件绑定
        if (this.agreementToggle) this.agreementToggle.on(Button.EventType.CLICK, this.onToggleAgreement, this);
        if (this.passwordToggleBtn) this.passwordToggleBtn.on(Button.EventType.CLICK, this.onTogglePasswordVisibility, this);
        if (this.platformLoginBtn) this.platformLoginBtn.on(Button.EventType.CLICK, this.onPlatformLogin, this);
    }

    restoreCredentials(value: { account: string; password: string }): void {
        this.accountInput.string = value.account;
        this.passwordInput.string = value.password;
    }

    /** 选服弹窗打开时收起登录卡标题，关闭后恢复，避免两层“标题”叠在屏幕顶部。 */
    setTitleVisible(visible: boolean): void {
        if (this.header) this.header.node.active = visible;
    }
    render(state: ILoginViewState): void {
        this.versionLabel.string = state.version ? `客户端 v${state.version}` : '';
        this.serverButtonLabel.string = state.server ? state.server.name : '选择服务器';
        this.serverStatusLabel.string = state.server ? serverStatusText(state.server) : '';
        this.serverStatusLabel.node.active = !!state.server;
        this.serverStatusDot.node.active = !!state.server;
        if (state.server) this.serverStatusDot.spriteFrame = this.serverDotFrame(state.server);
        this.loginButton.getComponent(Button).interactable = !state.busy;
        this.registerButton.getComponent(Button).interactable = !state.busy;
        this.serverButton.getComponent(Button).interactable = !state.busy;
        const status = this.statusLabel;
        if (status) { status.string = state.status; status.color = STATUS_COLOR; }

        // 登录按钮文字
        const loginLabel = this.loginButton.getComponentInChildren(Label);
        if (loginLabel) loginLabel.string = state.loginButtonText;

        // 协议勾选状态
        if (this.agreementCheck) this.agreementCheck.active = state.agreed;

        // 密码可见性切换：用 inputFlag 控制密码模式，眼睛图标同步状态（隐藏时带斜线）
        this.passwordInput.inputFlag = state.showPassword
            ? EditBox.InputFlag.SENSITIVE
            : EditBox.InputFlag.PASSWORD;
        this.passwordEye.spriteFrame = state.showPassword ? this.passwordVisibleFrame : this.passwordHiddenFrame;
        if (this.agreementToggle) this.agreementToggle.getComponent(Button).interactable = !state.busy;
        if (this.passwordToggleBtn) this.passwordToggleBtn.getComponent(Button).interactable = !state.busy;

        // 渠道登录 / 账号密码区域切换
        if (this.platformLoginBtn) this.platformLoginBtn.active = state.platformLoginVisible;
        if (this.accountPasswordArea) this.accountPasswordArea.active = state.accountPasswordVisible;

        // GM 按钮可见性
        if (this.gmBtn) this.gmBtn.active = state.gmVisible;
    }
    private readonly onServers = (): void => { EventMgr.instance.emit(LoginUiEvent.Intent, { kind: LoginIntent.Servers }); };
    private readonly onLogin = (): void => { this.submit(LoginIntent.Login); };
    private readonly onRegister = (): void => { this.submit(LoginIntent.Register); };
    private readonly onPlatformLogin = (): void => { EventMgr.instance.emit(LoginUiEvent.Intent, { kind: LoginIntent.PlatformLogin }); };
    private readonly onToggleAgreement = (): void => {
        // 取当前勾选状态的反值，由 Controller 更新状态后 render 回来
        const currentlyChecked = this.agreementCheck?.active ?? false;
        EventMgr.instance.emit(LoginUiEvent.Intent, { kind: LoginIntent.ToggleAgreement, agreed: !currentlyChecked });
    };
    private readonly onTogglePasswordVisibility = (): void => {
        EventMgr.instance.emit(LoginUiEvent.Intent, { kind: LoginIntent.TogglePasswordVisibility });
    };
    private serverDotFrame(server: ServerInfoData): SpriteFrame {
        if (server.status === ServerStatus.Maintenance) return this.serverDotMaintenanceFrame;
        if (server.status === ServerStatus.Full) return this.serverDotFullFrame;
        return this.serverDotNormalFrame;
    }
    private submit(kind: LoginIntent.Login | LoginIntent.Register): void {
        EventMgr.instance.emit(LoginUiEvent.Intent, { kind, account: this.accountInput.string, password: this.passwordInput.string });
    }
}
