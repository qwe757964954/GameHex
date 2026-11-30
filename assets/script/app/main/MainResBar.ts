/**
 * 主界面顶部资源栏的玩家信息块（ArenaRoot 的 ResBarLayer 上）：头像 / 昵称 / 等级 / uid / 经验条。
 * 货币格由同层的 common/ResBar 实例渲染，resKeys 是真源（与 RES_BAR_KEYS 对齐），两边共用 buildResBarView。
 * 数据直接读 CmdRole 缓存（服务端权威，登录即有）；拿不到时保留 prefab 占位，只 warn，不抛不清空。
 */
import { _decorator, Button, Component, Label, Sprite, type SpriteFrame } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { RefUtil } from '../../framework/ref/RefUtil';
import { CacheMgr } from '../net/CacheMgr';
import { HeadArt } from '../HeadArt';
import { PlayerInfoPage } from '../playerinfo/PlayerInfoPage';
import { cardRepository } from '../card/CardRepository';
import { CardLineupEvent } from '../card/CardLineupEvents';
import { formatPowerText } from '../card/CardLineupPower';
import { readRoleRow } from './MainRoleRow';
import { buildResBarView, LevelRow, ResBarView } from './MainResBarTypes';
import { LEVEL_TABLE } from '../../core/config/TableNames';

const { ccclass, property } = _decorator;

@ccclass('MainResBar')
export class MainResBar extends Component {
    @property({ type: Sprite, tooltip: 'AvatarIcon：玩家头像 80×80（走 head 表 + image/icon/head）' })
    avatarIcon: Sprite = null;

    @property({ type: Label, tooltip: 'Name：昵称' })
    nameLabel: Label = null;

    @property({ type: Label, tooltip: 'Level：`{等级}`（纯数字，不带 LV 前缀）' })
    levelLabel: Label = null;

    @property({ type: Label, tooltip: 'Uid：`uid:{角色 id}`' })
    uidLabel: Label | null = null;

    @property({ type: Sprite, tooltip: 'ExpFill：经验条（FILLED / HORIZONTAL，代码只改 fillRange）' })
    expFill: Sprite = null;

    /** 战力（TopHud/PowerLabel）；可空：MainRoot 那条资源栏的 prefab 没有战力格。 */
    @property({ type: Label, tooltip: 'PowerLabel：战力（阵容内攻击力总和，本地计算）' })
    powerLabel: Label = null!;

    /** 防止 `reload` 重入（缓存落地 / 资源变化都可能触发）。 */
    private loading = false;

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

    onLoad(): void {
        // 顺序要紧：先关 trim / 设 CUSTOM 再赋 spriteFrame，否则贴图会改写节点尺寸。
        this.avatarIcon.trim = false;
        this.avatarIcon.sizeMode = Sprite.SizeMode.CUSTOM;
        this.expFill.trim = false;
        this.expFill.sizeMode = Sprite.SizeMode.CUSTOM;

        // 点头像打开「个人信息」。
        this.bindHeadClick();

        // 战力异步算，先用本次登录内算成功的真值垫底，避免首帧闪假数字；
        // 没缓存就不写，保留 prefab 的「—」，不能显示像真数字的假值。
        if (this.powerLabel) {
            const cachedPower = cardRepository.getCachedLineupPower?.() ?? null;
            if (cachedPower !== null && cachedPower > 0) this.powerLabel.string = formatPowerText(cachedPower);
        }

        EventMgr.instance.on(CardLineupEvent.HeroUpgraded, this.onLineupChanged, this);
        EventMgr.instance.on(CardLineupEvent.DeckSaved, this.onLineupChanged, this);

        // 订阅 CmdRole 缓存更新：服务器推经验 / 等级变化时整条刷新；货币格由 common/ResBar 自行订阅。
        CacheMgr.instance.setEventUpdate('CmdRole', this, this.onRoleCacheUpdate);
        void this.reload();
        void this.refreshPower();
    }

    onDestroy(): void {
        CacheMgr.instance.removeEventUpdate('CmdRole', this, this.onRoleCacheUpdate);
        EventMgr.instance.off(CardLineupEvent.HeroUpgraded, this.onLineupChanged, this);
        EventMgr.instance.off(CardLineupEvent.DeckSaved, this.onLineupChanged, this);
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
        if (this.loading) return;
        this.loading = true;
        try {
            const role = readRoleRow();
            const view = buildResBarView(role, await this.readLevelRows());
            if (!this.isValid) return;
            if (!view) {
                console.warn('[MainResBar] 拿不到 CmdRole 缓存（登录前 / 缓存未落地），保留占位数据');
                return;
            }
            this.applyView(view);
            await this.applyAvatar(view.avatarId);
        } catch (error) {
            console.error('[MainResBar] 资源栏刷新失败', error);
        } finally {
            this.loading = false;
        }
    }

    /** 刷新战力文案；算不出来保留占位，不清成 0。 */
    private async refreshPower(): Promise<void> {
        try {
            const power = await cardRepository.loadLineupPower();
            if (!this.isValid || !this.powerLabel) return;
            if (power > 0) this.powerLabel.string = formatPowerText(power);
        } catch (error) {
            console.warn('[MainResBar] 战力刷新失败，保留占位', error);
        }
    }

    /** 等级表：只给经验条算比例用；读不到就按 0 处理（经验条空，其余照常）。 */
    private async readLevelRows(): Promise<LevelRow[] | null> {
        try {
            return (await RefUtil.instance.getRefAllAsync(LEVEL_TABLE)) as LevelRow[];
        } catch (error) {
            console.warn(`[MainResBar] ${LEVEL_TABLE} 表读取失败，经验条按 0 处理`, error);
            return null;
        }
    }

    /** 写玩家信息块；货币格由 common/ResBar 渲染，slots 在这里忽略。 */
    private applyView(view: ResBarView): void {
        this.nameLabel.string = view.name;
        this.levelLabel.string = view.levelText;
        if (this.uidLabel) this.uidLabel.string = view.uidText;
        this.expFill.fillRange = view.expRatio;
    }

    /** 头像：CmdRole.img 是 head 表 resId（不是资源名）；0 或取不到时保留占位图。 */
    private async applyAvatar(avatarId: string): Promise<void> {
        if (!avatarId || avatarId === '0') return;
        if (this.injectedPortrait) {
            this.avatarIcon.spriteFrame = this.injectedPortrait;
            return;
        }
        const frame = await HeadArt.loadHeadFrame(avatarId);
        if (!this.isValid || !frame) return;
        this.avatarIcon.spriteFrame = frame;
    }
}
