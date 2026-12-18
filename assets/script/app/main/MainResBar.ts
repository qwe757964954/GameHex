/**
 * 竞技页 TopHud 和大地图 PlayerCard 的玩家信息块：头像 / 昵称 / 等级 / 战力 / 经验条。
 * 货币格由各页面的资源组件渲染。
 * 数据直接读 CmdRole 缓存（服务端权威，登录即有）；拿不到时保留 prefab 占位，只 warn，不抛不清空。
 * 经验条默认画等级经验；主界面顶栏打开 `isChapterProgress`，改画领地渲染态里的「本章累计开地进度」。
 */
import { _decorator, Button, Component, Label, Sprite, type SpriteFrame } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { RefUtil } from '../../framework/ref/RefUtil';
import { CacheMgr } from '../cache/CacheMgr';
import { HeadArt } from '../HeadArt';
import { PlayerInfoPage } from '../playerinfo/PlayerInfoPage';
import { cardRepository } from '../card/CardRepository';
import { CardLineupEvent } from '../card/CardLineupEvents';
import { formatPowerText } from '../card/CardLineupPower';
import { readRoleRow } from './MainRoleRow';
import { buildPlayerInfoView, LevelRow, PlayerInfoView } from './MainResBarTypes';
import { LEVEL_TABLE } from '../../core/config/TableNames';
import { TerritoryViewEvent, type ITerritoryRenderEvent } from '../territory/application/TerritoryEvents';

const { ccclass, property } = _decorator;

/** 等级表缓存（静态配置只读一次）。 */
let cachedLevelRows: LevelRow[] | null = null;

@ccclass('MainResBar')
export class MainResBar extends Component {
    @property({ type: Sprite, tooltip: 'AvatarHead：玩家头像（走 head 表）' })
    avatarIcon: Sprite = null!;

    @property({ type: Label, tooltip: 'Name：昵称' })
    nameLabel: Label = null!;

    @property({ type: Label, tooltip: 'Level：`{等级}`（纯数字，不带 LV 前缀）' })
    levelLabel: Label = null!;

    @property({ type: Label, tooltip: 'Uid：`uid:{角色 id}`' })
    uidLabel: Label | null = null;

    @property({ type: Sprite, tooltip: 'ExpFill：经验条（FILLED / HORIZONTAL，代码只改 fillRange）' })
    expFill: Sprite = null!;

    /** 竞技页和大地图的玩家卡均绑定 PowerLabel。 */
    @property({ type: Label, tooltip: 'PowerLabel：战力（阵容内攻击力总和，本地计算）' })
    powerLabel: Label = null!;

    /**
     * 经验条改画「本章累计开地进度」：主界面顶栏开，大地图玩家卡关（照旧画等级经验）。
     * 打开后只认领地渲染态，`CmdRole` 推送不会把等级经验比例写回 `ExpFill`。
     */
    @property({ tooltip: '经验条画「本章累计开地进度」而不是等级经验（主界面顶栏开，大地图玩家卡关）' })
    isChapterProgress = false;

    /** 防止首轮读表重入；读表期间到达的推送记脏，读完立即补刷。 */
    private loading = false;
    private dirty = false;
    /** 头像异步加载令牌与已落位 id，避免头像加载阻塞文字刷新或重复加载。 */
    private avatarToken = 0;
    private loadedAvatarId = '';

    /** 页面注入的头像帧，避免与 HeadArt 重复加载。 */
    private injectedPortrait: SpriteFrame | null = null;

    /** 由页面注入已加载的玩家头像；只负责换图，不改变 CmdRole 数据链。 */
    setPortraitFrame(frame: SpriteFrame | null): void {
        this.injectedPortrait = frame;
        if (frame) this.avatarIcon.spriteFrame = frame;
    }

    /**
     * CmdRole 缓存变化回调（GM 加经验、升级、资源变动等推送）。
     * 箭头函数属性：引用稳定，供 onDestroy 精确摘除。
     */
    private onRoleCacheUpdate = (): void => {
        void this.reload();
    };

    /** 阵容或英雄等级变更回调，自动刷新战力。 */
    private onLineupChanged = (): void => {
        void this.refreshPower();
    };

    /**
     * 领地渲染态到达：经验条画「本章累计开地进度」。
     * 加载中的帧（`ready = false`，如切章途中）不写，保留上一拍的填充。
     */
    private readonly onTerritoryRender = (event: ITerritoryRenderEvent): void => {
        if (event.state.ready) this.expFill.fillRange = event.state.openedProgress.ratio;
    };

    onLoad(): void {
        // 点头像打开「个人信息」。
        this.bindHeadClick();

        // 战力异步算，先用本次登录内算成功的真值垫底，避免首帧闪假数字；
        // 没缓存就不写，保留 prefab 的「—」，不能显示像真数字的假值。
        const cachedPower = cardRepository.getCachedLineupPower();
        if (cachedPower !== null && cachedPower > 0) this.powerLabel.string = formatPowerText(cachedPower);

        EventMgr.instance.on(CardLineupEvent.HeroUpgraded, this.onLineupChanged, this);
        EventMgr.instance.on(CardLineupEvent.DeckSaved, this.onLineupChanged, this);

        // 订阅 CmdRole 缓存更新：服务器推经验 / 等级变化时整条刷新；货币格由 common/ResBar 自行订阅。
        CacheMgr.instance.setEventUpdate('CmdRole', this, this.onRoleCacheUpdate);
        if (this.isChapterProgress) {
            EventMgr.instance.on(TerritoryViewEvent.Render, this.onTerritoryRender, this);
        }
        void this.reload();
        void this.refreshPower();
    }

    onDestroy(): void {
        CacheMgr.instance.removeEventUpdate('CmdRole', this, this.onRoleCacheUpdate);
        EventMgr.instance.off(CardLineupEvent.HeroUpgraded, this.onLineupChanged, this);
        EventMgr.instance.off(CardLineupEvent.DeckSaved, this.onLineupChanged, this);
        EventMgr.instance.off(TerritoryViewEvent.Render, this.onTerritoryRender, this);
    }

    /**
     * 点头像打开「个人信息」：只绑头像 icon，昵称 / 等级 / uid 不触发。
     * AvatarHead 在 prefab 上已挂 cc.Button（NONE、target=null）⇒ 直接监听 CLICK，不做 TOUCH_END 兜底。
     */
    private bindHeadClick(): void {
        this.avatarIcon.node.on(Button.EventType.CLICK, this.onClickHead, this);
    }

    /** 点头像 → 打开「个人信息」弹窗。`PopupManager` 同类单实例 ⇒ 连点不会叠出第二个面板。 */
    private onClickHead(): void {
        void PlayerInfoPage.open();
    }

    /** 读缓存 + 读表 → 刷新玩家信息块。失败降级，**不抛**。 */
    async reload(): Promise<void> {
        if (this.loading) {
            this.dirty = true;
            return;
        }
        this.loading = true;
        try {
            const levelRows = await this.readLevelRows();
            if (!this.isValid) return;
            this.syncView(levelRows);
        } catch (error) {
            console.error('[MainResBar] 资源栏刷新失败', error);
        } finally {
            this.loading = false;
            if (this.dirty && this.isValid) {
                this.dirty = false;
                this.syncView(cachedLevelRows);
            }
        }
    }

    private syncView(levelRows: readonly LevelRow[] | null): void {
        const view = buildPlayerInfoView(readRoleRow(), levelRows);
        if (!view) {
            console.warn('[MainResBar] 拿不到 CmdRole 缓存（登录前 / 缓存未落地），保留占位数据');
            return;
        }
        this.applyView(view);
        void this.applyAvatar(view.avatarId);
    }

    /** 刷新战力文案；算不出来保留占位，不清成 0。 */
    private async refreshPower(): Promise<void> {
        try {
            const power = await cardRepository.loadLineupPower();
            if (!this.isValid) return;
            if (power > 0) this.powerLabel.string = formatPowerText(power);
        } catch (error) {
            console.warn('[MainResBar] 战力刷新失败，保留占位', error);
        }
    }

    /** 等级表：只给经验条算比例用；读不到就按 0 处理（经验条空，其余照常）。 */
    private async readLevelRows(): Promise<LevelRow[] | null> {
        if (cachedLevelRows) return cachedLevelRows;
        try {
            const rows = (await RefUtil.instance.getRefAllAsync(LEVEL_TABLE)) as LevelRow[];
            if (rows) cachedLevelRows = rows;
            return rows;
        } catch (error) {
            console.warn(`[MainResBar] ${LEVEL_TABLE} 表读取失败，经验条按 0 处理`, error);
            return null;
        }
    }

    /** 写玩家信息块。 */
    private applyView(view: PlayerInfoView): void {
        this.nameLabel.string = view.name;
        this.levelLabel.string = view.levelText;
        if (this.uidLabel) this.uidLabel.string = view.uidText;
        // 被「本章累计开地进度」接管的那条：CmdRole 推送只换昵称 / 等级，不动经验条。
        if (!this.isChapterProgress) this.expFill.fillRange = view.expRatio;
    }

    /** 头像：CmdRole.img 是 head 表 resId（不是资源名）；0 或取不到时保留占位图。 */
    private async applyAvatar(avatarId: string): Promise<void> {
        if (!avatarId || avatarId === '0') return;
        if (this.injectedPortrait) {
            this.avatarIcon.spriteFrame = this.injectedPortrait;
            return;
        }
        if (avatarId === this.loadedAvatarId && this.avatarIcon.spriteFrame) return;
        const token = ++this.avatarToken;
        const frame = await HeadArt.loadHeadFrame(avatarId);
        if (!this.isValid || token !== this.avatarToken || !frame) return;
        this.loadedAvatarId = avatarId;
        this.avatarIcon.spriteFrame = frame;
    }
}
