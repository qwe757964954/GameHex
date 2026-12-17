import { instantiate, JsonAsset, Node, Prefab, Vec3 } from 'cc';
import { ResourceScope } from '../../../core/asset/ResourceScope';
import type { NetworkTransport } from '../../../core/network/NetworkTransport';
import { EngineMain } from '../../../engine/EngineMain';
import { ControllerBase, type IControllerContext } from '../../../framework/controller/ControllerBase';
import { FW } from '../../../framework/FW';
import type { ProcedurePreloadContext } from '../../../framework/procedure/ProcedureBase';
import { ProcedureManager } from '../../../framework/procedure/ProcedureManager';
import { TTUtil } from '../../../framework/utils/TTUtil';
import { WxUtil } from '../../../framework/utils/WxUtil';
import { cardRepository } from '../../card/CardRepository';
import { LoginController } from '../../login/LoginController';
import { type ILoginService, type IServerSelectContent, LoginOutput, type LoginOutputEvent, LoginUiEvent } from '../../login/LoginEvents';
import { LoginPage } from '../../login/LoginPage';
import { DEFAULT_VERSION_CONFIG, LoginGateway, type VersionConfig } from '../../login/LoginProtocol';
import { LoginRoot } from '../../login/LoginRoot';
import { ServerSelectPanel } from '../../login/ServerSelectPanel';
import { GameNet } from '../../net/GameNet';

/** 登录组合根拥有页面、控制器及平台适配器；页面不持有业务对象。 */
export class LoginComposition extends ControllerBase {
    private prefab: Prefab | null = null;
    private node: Node | null = null;
    private serverScope: ResourceScope | null = null;
    private page: LoginPage | null = null;
    private controller: LoginController | null = null;
    constructor(context: IControllerContext, private readonly network: NetworkTransport, private readonly host: Node) {
        super(context, 'login-composition');
    }
    async preload(context: ProcedurePreloadContext): Promise<void> {
        const prefab = await this.resources.assets.load('ui/login/LoginRoot', Prefab, { scope: context.resources });
        if (context.cancelled) return;
        this.prefab = prefab;
    }
    mount(): void {
        const prefab = this.prefab;
        if (!prefab) throw new Error('LoginRoot 没有可挂载的预加载资源');
        this.prefab = null;
        try {
            cardRepository.bindHeroSession(null);
            const node = instantiate(prefab);
            this.node = node;
            const page = node.getComponent(LoginPage);
            this.page = page;
            const controller = this.createController(page);
            this.controller = controller;
            this.own(() => controller.dispose());
            this.own(() => this.closeServers());
            this.listen(LoginUiEvent.Output, this.onLoginOutput);
            this.listen(LoginUiEvent.ServerClosed, this.onServerClosed);
            node.setPosition(Vec3.ZERO);
            node.setParent(this.host);
            void controller.start();
        } catch (error) {
            try { this.dispose(); }
            catch (cleanupError) { console.error('[LoginComposition] 初始化失败后的清理失败', cleanupError); }
            throw error;
        }
    }
    private createController(page: LoginPage): LoginController {
        const root = new LoginRoot();
        root.configureGateway(new LoginGateway(this.network));
        // 注入平台登录 SDK（微信 wx.login / 抖音 tt.login）
        const platformProvider = createPlatformLoginProvider();
        if (platformProvider) root.configurePlatformLogin(platformProvider);
        return new LoginController(this.resources, {
            service: createLoginService(root),
            config: {
                loadVersion: () => this.loadVersion()
            },
            clock: {
                schedule: (callback, seconds) => { page.scheduleOnce(callback, seconds); return () => page.unschedule(callback); }
            },
            channel: resolveChannelConfig(),
        });
    }
    private onLoginOutput(output: LoginOutputEvent): void {
        switch (output.kind) {
            case LoginOutput.RestoreCredentials:
                this.page?.restoreCredentials(output.value);
                return;
            case LoginOutput.Render:
                this.page?.render(output.state);
                return;
            case LoginOutput.Tip:
                FW.showTip(output.message);
                return;
            case LoginOutput.OpenServers:
                if (this.page) {
                    this.openServers({
                        servers: output.servers,
                        selectedServerId: output.selectedServerId,
                        recentServerId: output.recentServerId ?? null,
                    });
                }
                return;
            case LoginOutput.CloseServers:
                this.closeServers();
                return;
            case LoginOutput.Navigate:
                ProcedureManager.navigate(output.route, output.params);
                return;
        }
    }
    private openServers(content: IServerSelectContent): void {
        if (!this.serverScope || this.serverScope.disposed) {
            this.serverScope = new ResourceScope('login-servers');
        }
        // 选服弹窗自带标题，先收起登录卡标题，避免顶部叠成两层。
        this.page?.setTitleVisible(false);
        void ServerSelectPanel.open({
            scope: this.serverScope,
            userData: content,
        }).then(panel => {
            if (!panel && !this.isDisposed) this.page?.setTitleVisible(true);
        }).catch(error => {
            this.page?.setTitleVisible(true);
            if (!this.isDisposed) FW.showTip(error instanceof Error ? error.message : String(error));
        });
    }
    private closeServers(): void {
        const scope = this.serverScope;
        this.serverScope = null;
        scope?.dispose();
        this.page?.setTitleVisible(true);
    }
    /** 弹窗被关闭按钮/空白点击关掉时没有走 closeServers，在这里恢复登录标题。 */
    private onServerClosed(): void {
        this.page?.setTitleVisible(true);
    }
    private async loadVersion(): Promise<VersionConfig> {
        try {
            const asset = await this.resources.assets.load('config/app_version', JsonAsset);
            if (this.isDisposed) return DEFAULT_VERSION_CONFIG;
            return asset.json as VersionConfig;
        } catch (error) {
            if (!this.isDisposed) console.warn('[LoginComposition] 使用默认版本配置', error);
            return DEFAULT_VERSION_CONFIG;
        }
    }
    dispose(): void {
        this.releaseInputs();
        this.closeServers();
        this.controller = null;
        this.page = null;
        const node = this.node;
        this.node = null;
        this.prefab = null;
        try { if (node?.isValid) node.destroy(); }
        finally { super.dispose(); }
    }
}

function createLoginService(root: LoginRoot): ILoginService {
    return {
        // 状态镜像：LoginRoot 在 bootstrap/login 里整体重新赋值这些字段，写成属性快照会永久停在首次值
        get servers_() { return root.servers_; },
        get selectedServerId_() { return root.selectedServerId_; },
        get recentServerIds_() { return root.recentServerIds_; },
        get recentServerId_() { return root.recentServerId_; },
        get protocolReady_() { return root.protocolReady_; },
        get hasSavedSession_() { return root.hasSavedSession_; },
        // 命令转发：方法简写在调用时仍是 root.xxx(...) 成员调用，this 不丢；login/loginWithPlatform 在此注入网络实例，业务根保持按次借用
        restoreAccount() { return root.restoreAccount(); },
        bootstrap(version) { return root.bootstrap(version); },
        restoreAgreement() { return root.restoreAgreement(); },
        saveAgreement(agreed) { return root.saveAgreement(agreed); },
        login(account, password) { return root.login(account, password, GameNet.instance); },
        register(account, password) { return root.register(account, password); },
        loginWithPlatform() { return root.loginWithPlatform(GameNet.instance); },
        setSelectedServer(id) { return root.setSelectedServer(id); },
        dispose() { return root.dispose(); },
    };
}

/** 根据运行渠道计算登录界面的展示配置 */
function resolveChannelConfig(): { platformLoginVisible: boolean; gmVisible: boolean } {
    // 渠道登录尚未配置，各平台先统一使用账号登录。
    if (EngineMain.isMiniGameWeiXin) {
        return {
            platformLoginVisible: false,
            gmVisible: WxUtil.isDevelop() || WxUtil.isTrial(),
        };
    }
    // 抖音 GM 按钮仅开发/预览版可见。
    if (EngineMain.isMiniGameDouyin) {
        return {
            platformLoginVisible: false,
            gmVisible: TTUtil.isDevelop() || TTUtil.isTrial(),
        };
    }
    // 开发者模式 / 浏览器：显示账号密码登录，GM按钮可见
    return {
        platformLoginVisible: false,
        gmVisible: true,
    };
}

/** 小游戏平台登录宿主（微信 `window.wx` / 抖音 `window.tt`）的最小契约。 */
interface IPlatformLoginOptions {
    readonly success: (res: { code: string }) => void;
    readonly fail: (err: { errMsg: string }) => void;
}

interface IPlatformLoginHost {
    readonly login?: (options: IPlatformLoginOptions) => void;
}

/** 创建平台登录 Provider（微信 wx.login / 抖音 tt.login），非小游戏渠道返回 null */
function createPlatformLoginProvider(): { fetchCode: () => Promise<string> } | null {
    // 微信小游戏：wx.login 获取临时登录凭证 code
    if (EngineMain.isMiniGameWeiXin) {
        return {
            fetchCode: () => new Promise<string>((resolve, reject) => {
                const wx = (window as unknown as { readonly wx?: IPlatformLoginHost }).wx;
                if (!wx?.login) { reject(new Error('微信登录接口不可用')); return; }
                wx.login({
                    success: (res: { code: string }) => {
                        if (res.code) resolve(res.code);
                        else reject(new Error('微信登录未返回 code'));
                    },
                    fail: (err: { errMsg: string }) => reject(new Error(err.errMsg || '微信登录失败')),
                });
            }),
        };
    }
    // 抖音小游戏：tt.login 获取临时登录凭证 code
    if (EngineMain.isMiniGameDouyin) {
        return {
            fetchCode: () => new Promise<string>((resolve, reject) => {
                const tt = (window as unknown as { readonly tt?: IPlatformLoginHost }).tt;
                if (!tt?.login) { reject(new Error('抖音登录接口不可用')); return; }
                tt.login({
                    success: (res: { code: string }) => {
                        if (res.code) resolve(res.code);
                        else reject(new Error('抖音登录未返回 code'));
                    },
                    fail: (err: { errMsg: string }) => reject(new Error(err.errMsg || '抖音登录失败')),
                });
            }),
        };
    }
    // 开发者模式：无平台 SDK，返回 null，由 UI 层降级到账号密码登录
    return null;
}
