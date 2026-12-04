import type { ServerInfoData, VersionConfig } from './LoginProtocol';

export const LoginUiEvent = {
    Intent: 'login:intent',
    Output: 'login:output',
    ServerClosed: 'login:server-closed',
} as const;
/** ILoginIntent 的 kind 取值。 */
export enum LoginIntent {
    Login = 'login',
    Register = 'register',
    PlatformLogin = 'platform-login',
    Servers = 'servers',
    Select = 'select',
    ToggleAgreement = 'toggle-agreement',
    TogglePasswordVisibility = 'toggle-password-visibility',
}

/** 服务器选择以当前 LoginPage 为事件来源，选中意图携带服务器 id。 */
export type LoginIntentEvent =
    | { readonly kind: LoginIntent.Login | LoginIntent.Register; readonly account: string; readonly password: string }
    | { readonly kind: LoginIntent.PlatformLogin }
    | { readonly kind: LoginIntent.Servers }
    | { readonly kind: LoginIntent.Select; readonly serverId: number }
    | { readonly kind: LoginIntent.ToggleAgreement; readonly agreed: boolean }
    | { readonly kind: LoginIntent.TogglePasswordVisibility };

export interface IServerSelectContent {
    readonly owner: object;
    readonly servers: readonly ServerInfoData[];
    readonly selectedServerId: number | null;
    /** 上次登录的服务器 id；仅用于列表行标记，不参与选中逻辑。 */
    readonly recentServerId: number | null;
}
/** LoginOutput 的 kind 取值。 */
export enum LoginOutput {
    RestoreCredentials = 'restoreCredentials',
    Render = 'render',
    Tip = 'tip',
    OpenServers = 'openServers',
    CloseServers = 'closeServers',
    Navigate = 'navigate',
}

export type LoginOutputEvent =
    | { readonly kind: LoginOutput.RestoreCredentials; readonly value: { readonly account: string; readonly password: string } }
    | { readonly kind: LoginOutput.Render; readonly state: ILoginViewState }
    | { readonly kind: LoginOutput.Tip; readonly message: string }
    | {
        readonly kind: LoginOutput.OpenServers;
        readonly servers: readonly ServerInfoData[];
        readonly selectedServerId: number | null;
        readonly recentServerId: number | null;
    }
    | { readonly kind: LoginOutput.CloseServers }
    | { readonly kind: LoginOutput.Navigate; readonly route: string; readonly params?: unknown };

export interface ILoginViewState {
    readonly version: string;
    readonly busy: boolean;
    readonly status: string;
    readonly server: ServerInfoData | null;
    /** 用户是否已勾选用户协议 */
    readonly agreed: boolean;
    /** 密码是否明文显示 */
    readonly showPassword: boolean;
    /** 是否展示渠道一键登录主按钮（微信/抖音渠道为 true，开发者模式为 false） */
    readonly platformLoginVisible: boolean;
    /** 是否展示账号密码登录区域（渠道登录为 false，开发者模式为 true） */
    readonly accountPasswordVisible: boolean;
    /** GM 按钮是否可见（仅开发/体验渠道显示） */
    readonly gmVisible: boolean;
    /** 登录主按钮文字 */
    readonly loginButtonText: string;
}

export interface ILoginResult { readonly ok: boolean; readonly reason?: string; readonly session?: unknown; }

export interface ILoginService {
    readonly servers_: readonly ServerInfoData[];
    readonly selectedServerId_: number | null;
    readonly recentServerIds_: readonly number[];
    /** 上次登录的服务器 id，来自最近服查询；无记录时为 null。 */
    readonly recentServerId_: number | null;
    readonly protocolReady_: boolean;
    /** 是否有已保存的登录会话（用于自动登录判断） */
    readonly hasSavedSession_: boolean;
    restoreAccount(): { account: string; password: string };
    /** 本机协议选择；无记录时为 false，取消勾选同样持久化。 */
    restoreAgreement(): boolean;
    saveAgreement(agreed: boolean): void;
    bootstrap(version: VersionConfig): Promise<ILoginResult>;
    login(account: string, password: string): Promise<ILoginResult>;
    register(account: string, password: string): Promise<ILoginResult & { session?: unknown }>;
    /** 渠道一键登录（微信/抖音授权） */
    loginWithPlatform(): Promise<ILoginResult>;
    setSelectedServer(id: number): void;
    dispose(): void;
}
