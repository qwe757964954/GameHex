import { sys } from 'cc';
import type { GameNet, ReconnectLoginResult } from '../net/GameNet';
import { resolvePostLoginIdentity } from '../loading/PostLoginContract';
import { withTimeout } from '../net/RequestGuard';
type LoginNetwork = Pick<GameNet, 'prepare' | 'connectServer' | 'closeSocket' | 'sendNow' | 'configureReconnectLogin' | 'removeCaller'>;
import {
    ActionLogin,
    canEnterServer,
    createClientInfo,
    DEFAULT_VERSION_CONFIG,
    GameConfig,
    LoginGateway,
    selectRecommendedServer,
    ServerAddress,
    ServerInfoData,
    UserInfo,
    VersionConfig,
} from './LoginProtocol';
import { ProtocolCodec } from './ProtocolCodec';
import { LoginStatus } from '../generated/netProto/CmdInterface';
import { RequestRoleLogin } from '../generated/requestMsg/RequestRoleMsg';
import { CenterPaymentService } from '../../platform/payment/CenterPaymentService';

const RECONNECT_LOGIN_TIMEOUT_MS = 5000;

/** 登录业务流程结果 */
export interface LoginFlowResult {
    ok: boolean;
    reason?: string;
    session?: unknown;
    user?: UserInfo;
}

/**
 * 登录业务根（LoginRoot）：纯业务逻辑，不继承 Component、不碰 UI。
 *
 * 负责：版本配置加载、协议校验、服务器列表获取、账号登录/注册、渠道一键登录、
 * 游戏服连接、角色登录、本地会话缓存。
 *
 * 由 LoginController 调用；LoginPage 仅派发意图、渲染快照。
 */
export class LoginRoot {
    gateway: LoginGateway | null = null;

    private gameConfig: GameConfig | null = null;
    private servers: ServerInfoData[] = [];
    private selectedServerId: number | null = null;
    private recentServerIds: number[] = [];
    private recentServerId: number | null = null;
    private versionConfig: VersionConfig = DEFAULT_VERSION_CONFIG;
    private protocolReady = false;
    private busy = false;
    private disposed = false;
    private network: LoginNetwork | null = null;
    private connecting = false;
    private authenticated = false;

    // ---- 状态查询 ----
    get isDisposed(): boolean { return this.disposed; }
    get servers_(): ServerInfoData[] { return this.servers; }
    get selectedServerId_(): number | null { return this.selectedServerId; }
    get recentServerIds_(): number[] { return this.recentServerIds; }
    get recentServerId_(): number | null { return this.recentServerId; }
    /** 是否有已保存的登录会话（用于自动登录判断） */
    get hasSavedSession_(): boolean { return !!sys.localStorage.getItem('login_session'); }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.network?.removeCaller(this);
        if (this.connecting && !this.authenticated) this.network?.closeSocket();
    }

    configureGateway(gateway: LoginGateway): void {
        this.gateway = gateway;
    }

    /** 平台登录 Provider（微信 wx.login / 抖音 tt.login），由组装层注入 */
    private platformLoginProvider: { fetchCode: () => Promise<string> } | null = null;
    configurePlatformLogin(provider: { fetchCode: () => Promise<string> }): void {
        this.platformLoginProvider = provider;
    }

    // ---- 本地账号缓存 ----
    restoreAgreement(): boolean {
        return sys.localStorage.getItem('login_agreed') === 'true';
    }

    saveAgreement(agreed: boolean): void {
        sys.localStorage.setItem('login_agreed', String(agreed));
    }

    restoreAccount(): { account: string; password: string } {
        const account = sys.localStorage.getItem('account_num') || '';
        const password = sys.localStorage.getItem('password_num') || '';
        // 旧版本持久化了完整登录响应；升级后只保留展示所需身份。
        const saved = sys.localStorage.getItem('login_session');
        if (saved !== null) {
            try {
                this.saveIdentity(JSON.parse(saved));
            } catch {
                sys.localStorage.removeItem('login_session');
            }
        }
        const serverId = Number(sys.localStorage.getItem('select_server_id'));
        if (Number.isFinite(serverId) && serverId > 0) this.selectedServerId = serverId;
        return { account, password };
    }

    private saveIdentity(session: ActionLogin): void {
        if (!resolvePostLoginIdentity({ session }, null)) {
            sys.localStorage.removeItem('login_session');
            return;
        }
        const { roleId, selectServerId, serverAddress } = session;
        const name = serverAddress?.name;
        sys.localStorage.setItem('login_session', JSON.stringify({
            roleId, selectServerId, serverAddress: { name: typeof name === 'string' ? name : '' },
        }));
    }

    private persistLogin(account: string | null, password: string | null, session: ActionLogin): void {
        if (account !== null) sys.localStorage.setItem('account_num', account);
        if (password !== null) sys.localStorage.setItem('password_num', password);
        sys.localStorage.setItem('select_server_id', String(this.selectedServerId));
        this.saveIdentity(session);
    }

    setSelectedServer(id: number): void {
        this.selectedServerId = id;
    }

    // ---- 启动流程 ----
    async bootstrap(versionConfigJson?: VersionConfig): Promise<{
        ok: boolean;
        reason?: string;
        servers: ServerInfoData[];
    }> {
        if (this.disposed) return { ok: false, reason: 'disposed', servers: [] };
        if (!this.gateway) return { ok: false, reason: '登录网络服务尚未装配', servers: [] };

        if (versionConfigJson) this.versionConfig = versionConfigJson;

        // 协议校验
        try {
            const report = new ProtocolCodec().validate();
            this.protocolReady = report.hasClientEnvelope && report.hasServerEnvelope && report.hasRoleLogin;
        } catch (reason) {
            this.protocolReady = false;
            console.error('[LoginRoot] protocol invalid', reason);
        }

        try {
            const result = await this.gateway.bootstrap(this.versionConfig);
            if (this.disposed) return { ok: false, reason: 'disposed', servers: [] };
            this.gameConfig = result.background.gameConfig;
            this.servers = result.servers;
            this.selectedServerId = selectRecommendedServer(this.servers);
            return { ok: true, servers: this.servers };
        } catch (error) {
            if (this.disposed) return { ok: false, reason: 'disposed', servers: [] };
            console.warn('[LoginRoot] 获取登录配置或服务器列表失败', error);
            this.gameConfig = null;
            this.servers = [];
            this.selectedServerId = null;
            return { ok: false, reason: '服务器列表获取失败，请检查网络后重试', servers: [] };
        }
    }

    get protocolReady_(): boolean { return this.protocolReady; }

    // ---- 账号密码登录 ----
    async login(account: string, password: string, net: LoginNetwork): Promise<LoginFlowResult> {
        if (this.busy || this.disposed) return { ok: false, reason: 'busy' };
        if (!account || !password) return { ok: false, reason: '请输入账号和密码' };
        const config = this.gameConfig;
        const gateway = this.gateway;
        if (!config || !gateway) return { ok: false, reason: '登录服务尚未就绪，请稍后重试' };
        if (this.selectedServerId == null) return { ok: false, reason: '请先选择服务器' };

        const selected = this.servers.find((s) => Number(s.serverId) === this.selectedServerId);
        if (!selected) return { ok: false, reason: '选择的服务器不存在，请重新选择' };
        const allowed = canEnterServer(selected, this.recentServerIds);
        if (!allowed.ok) return { ok: false, reason: allowed.reason || '当前服务器不可进入' };

        this.busy = true;
        this.network = net;
        const serverId = this.selectedServerId;
        try {
            const user = await gateway.loginAccount(config, account, password);
            if (this.disposed) return { ok: false, reason: 'disposed' };

            const recent = await gateway.queryRecentServers(config, user);
            if (this.disposed) return { ok: false, reason: 'disposed' };
            this.recentServerIds = recent.roleServerList || recent.roleList?.map((i) => i.selectServerId) || [];
            this.recentServerId = recent.recentServerId != null ? Number(recent.recentServerId) : null;
            if (this.selectedServerId == null) {
                this.selectedServerId = selectRecommendedServer(this.servers, recent.recentServerId, this.recentServerIds);
            }
            const allowedAfter = canEnterServer(selected, this.recentServerIds, recent.state === 1);
            if (!allowedAfter.ok) return { ok: false, reason: allowedAfter.reason };

            await gateway.loginServer(config, user, serverId);
            if (this.disposed) return { ok: false, reason: 'disposed' };
            const session = await gateway.enterServer(config, user, serverId);
            if (this.disposed) return { ok: false, reason: 'disposed' };

            const connected = await this.connectGameServer(user, session, net);
            if (this.disposed) return { ok: false, reason: 'disposed' };
            if (!connected.ok) return { ok: false, reason: connected.reason };

            CenterPaymentService.current?.configure({
                centerUrl: config.url,
                platform: config.channelCode,
                code: user.code,
                roleId: Number(session.roleId),
                sdkType: config.sdkType ?? '',
            });

            this.persistLogin(account, password, session);
            return { ok: true, session, user };
        } catch (error) {
            return { ok: false, reason: error instanceof Error ? error.message : String(error) };
        } finally {
            this.busy = false;
        }
    }

    // ---- 渠道一键登录（微信/抖音授权） ----
    async loginWithPlatform(net: LoginNetwork): Promise<LoginFlowResult> {
        if (this.busy || this.disposed) return { ok: false, reason: 'busy' };
        const config = this.gameConfig;
        const gateway = this.gateway;
        if (!config || !gateway) return { ok: false, reason: '登录服务尚未就绪，请稍后重试' };
        if (this.selectedServerId == null) return { ok: false, reason: '请先选择服务器' };

        const selected = this.servers.find((s) => Number(s.serverId) === this.selectedServerId);
        if (!selected) return { ok: false, reason: '选择的服务器不存在，请重新选择' };

        this.busy = true;
        this.network = net;
        const serverId = this.selectedServerId;
        try {
            // 1. 调用平台 SDK 获取授权 code
            const code = await this.fetchPlatformLoginCode();
            if (this.disposed) return { ok: false, reason: 'disposed' };

            // 2. 用 code 向登录中心换取用户信息
            const user = await gateway.loginWithPlatform(config, code, config.channel);
            if (this.disposed) return { ok: false, reason: 'disposed' };

            // 3. 后续流程与账号密码登录一致
            const recent = await gateway.queryRecentServers(config, user);
            if (this.disposed) return { ok: false, reason: 'disposed' };
            this.recentServerIds = recent.roleServerList || recent.roleList?.map((i) => i.selectServerId) || [];
            this.recentServerId = recent.recentServerId != null ? Number(recent.recentServerId) : null;
            const allowedAfter = canEnterServer(selected, this.recentServerIds, recent.state === 1);
            if (!allowedAfter.ok) return { ok: false, reason: allowedAfter.reason };

            await gateway.loginServer(config, user, serverId);
            if (this.disposed) return { ok: false, reason: 'disposed' };
            const session = await gateway.enterServer(config, user, serverId);
            if (this.disposed) return { ok: false, reason: 'disposed' };

            const connected = await this.connectGameServer(user, session, net);
            if (this.disposed) return { ok: false, reason: 'disposed' };
            if (!connected.ok) return { ok: false, reason: connected.reason };

            CenterPaymentService.current?.configure({
                centerUrl: config.url,
                platform: config.channelCode,
                code: user.code,
                roleId: Number(session.roleId),
                sdkType: config.sdkType ?? '',
            });

            this.persistLogin(null, null, session);
            return { ok: true, session, user };
        } catch (error) {
            return { ok: false, reason: error instanceof Error ? error.message : String(error) };
        } finally {
            this.busy = false;
        }
    }

    /** 调用平台 SDK 获取登录 code（微信 wx.login / 抖音 tt.login） */
    private async fetchPlatformLoginCode(): Promise<string> {
        if (!this.platformLoginProvider) {
            throw new Error('当前渠道不支持一键登录，请使用账号密码登录');
        }
        return this.platformLoginProvider.fetchCode();
    }

    // ---- 注册 ----
    async register(account: string, password: string): Promise<{ ok: boolean; reason?: string }> {
        if (this.busy || this.disposed) return { ok: false, reason: 'busy' };
        if (!account || !password) return { ok: false, reason: '请输入账号和密码' };
        const config = this.gameConfig;
        const gateway = this.gateway;
        if (!config || !gateway) return { ok: false, reason: '登录服务尚未就绪，请稍后重试' };
        this.busy = true;
        try {
            await gateway.registerAccount(config, account, password);
            if (this.disposed) return { ok: false, reason: 'disposed' };
            sys.localStorage.setItem('account_num', account);
            sys.localStorage.setItem('password_num', password);
            return { ok: true };
        } catch (error) {
            return { ok: false, reason: error instanceof Error ? error.message : String(error) };
        } finally {
            this.busy = false;
        }
    }

    // ---- 游戏服连接 ----
    private async connectGameServer(user: UserInfo, session: ActionLogin, net: LoginNetwork): Promise<{ ok: boolean; reason?: string }> {
        const address: ServerAddress = session?.serverAddress;
        if (!address || !address.host || !address.port) {
            return { ok: false, reason: '登录中心未返回游戏服地址' };
        }
        const useWss = !!(this.gameConfig?.isWss && address.wssHost);
        const host = useWss ? address.wssHost : address.host;
        const port = useWss ? (address.wssPort || address.port) : address.port;
        const label = address.name || `${host}:${port}`;

        try {
            await net.prepare();
        } catch (e) {
            return { ok: false, reason: `网络协议初始化失败：${e instanceof Error ? e.message : String(e)}` };
        }

        if (this.disposed) return { ok: false, reason: 'disposed' };
        this.connecting = true;
        const connected = await net.connectServer(host, port, useWss);
        if (this.disposed) return { ok: false, reason: 'disposed' };
        if (!connected) {
            net.closeSocket();
            return { ok: false, reason: `连接游戏服 ${label} 失败` };
        }

        const roleOk = await this.playerLogin(net, user, session, false);
        if (this.disposed) return { ok: false, reason: 'disposed' };
        if (!roleOk.ok) {
            net.closeSocket();
            return roleOk;
        }
        this.authenticated = true;
        this.connecting = false;
        net.configureReconnectLogin(() => this.playerLogin(net, user, session, true));
        return { ok: true };
    }

    private async playerLogin(
        net: LoginNetwork,
        user: UserInfo,
        session: ActionLogin,
        reconnect: boolean,
    ): Promise<ReconnectLoginResult> {
        const config = this.gameConfig;
        if (!config) return { ok: false, reason: '登录中心尚未就绪，请稍后重试' };
        const version = this.versionConfig?.version ?? '';
        // ⚠️ 必须走工厂，不要手写对象字面量：`CmdClientInfo` 有 13 个 proto2 `required`
        // 字段，少一个就会在 `CmdClientInfo.encode` 抛 TypeError（新增无守卫、无条件写），
        // 表现为「链接成功」后立刻 `socket close 1005` 且没有任何异常堆栈。
        // 详见 LoginProtocol.createClientInfo 的注释与 tests/login-protocol.test.ts。
        const cmdClientInfo = createClientInfo(version, config.channel);
        const param = {
            cmdClientInfo,
            platform: config.channelCode,
            code: user.code,
            roleId: session.roleId,
            time: session.time,
            token: session.token,
            reconnect,
            openid: user.openid ?? '',
            selectServerId: session.selectServerId ?? this.selectedServerId,
        };

        let rsp: CmdRoleLoginRspMsg | null = null;
        try {
            const caller = reconnect ? net : this;
            const pending = net.sendNow(new RequestRoleLogin(param, caller, (response) => {
                rsp = response;
            }), !reconnect);
            await (reconnect ? withTimeout(pending, RECONNECT_LOGIN_TIMEOUT_MS, () => false) : pending);
        } catch (e) {
            return { ok: false, reason: `角色登录请求失败：${e instanceof Error ? e.message : String(e)}` };
        }

        if (!reconnect && this.disposed) return { ok: false, reason: 'disposed' };
        if (rsp == null) return { ok: false, reason: '角色登录无响应' };
        const loginStatus = Number(rsp.loginStatus);
        if (loginStatus === LoginStatus.WEI_HU) return { ok: false, reason: '游戏服维护中，请稍后再试' };
        if (loginStatus === LoginStatus.BAN) return { ok: false, reason: '该账号已被封禁', requiresLogin: true };
        if (loginStatus === LoginStatus.SUCCESS) return { ok: true };
        return { ok: false, reason: '角色登录失败，请重试' };
    }
}
