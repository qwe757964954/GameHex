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

let cachedLevelRows: LevelRow[] | null = null;

@ccclass('MainResBar')
export class MainResBar extends Component {
    @property({ type: Sprite, tooltip: 'AvatarHead：玩家头像（走 head 表）' })
    avatarIcon: Sprite = null!;

    @property({ type: Label, tooltip: 'Name：昵称' })
    nameLabel: Label = null!;

    @property({ type: Label, tooltip: 'Level：`{等级}`（纯数字，不带 LV 前缀）' })
    levelLabel: Label = null!;

    @property({ type: Sprite, tooltip: 'ExpFill：经验条（FILLED / HORIZONTAL，代码只改 fillRange）' })
    expFill: Sprite = null!;

    @property({ type: Label, tooltip: 'PowerLabel：战力（阵容内攻击力总和，本地计算）' })
    powerLabel: Label = null!;

    @property({ tooltip: '经验条画「本章累计通关进度」而不是等级经验（主界面顶栏开，大地图玩家卡关）' })
    isChapterProgress = false;

    private loading = false;
    private dirty = false;
    private avatarToken = 0;
    private loadedAvatarId = '';

    private injectedPortrait: SpriteFrame | null = null;

    setPortraitFrame(frame: SpriteFrame | null): void {
        this.injectedPortrait = frame;
        if (frame) this.avatarIcon.spriteFrame = frame;
    }

    private onRoleCacheUpdate(): void {
        void this.reload();
    }

    private onLineupChanged(): void {
        void this.refreshPower();
    }

    private onTerritoryRender(event: ITerritoryRenderEvent): void {
        if (event.state.ready) this.expFill.fillRange = event.state.collectProgress.completionRatio;
    }

    onLoad(): void {
        this.bindHeadClick();

        const cachedPower = cardRepository.getCachedLineupPower();
        if (cachedPower !== null && cachedPower > 0) this.powerLabel.string = formatPowerText(cachedPower);

        EventMgr.instance.on(CardLineupEvent.HeroUpgraded, this.onLineupChanged, this);
        EventMgr.instance.on(CardLineupEvent.DeckSaved, this.onLineupChanged, this);
        EventMgr.instance.on(CardLineupEvent.LineupPowerChanged, this.onLineupChanged, this);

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
        EventMgr.instance.off(CardLineupEvent.LineupPowerChanged, this.onLineupChanged, this);
        EventMgr.instance.off(TerritoryViewEvent.Render, this.onTerritoryRender, this);
    }

    private bindHeadClick(): void {
        this.avatarIcon.node.on(Button.EventType.CLICK, this.onClickHead, this);
    }

    private onClickHead(): void {
        void PlayerInfoPage.open();
    }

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

    private async refreshPower(): Promise<void> {
        try {
            const power = await cardRepository.loadLineupPower();
            if (!this.isValid) return;
            if (power > 0) this.powerLabel.string = formatPowerText(power);
        } catch (error) {
            console.warn('[MainResBar] 战力刷新失败，保留占位', error);
        }
    }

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

    private applyView(view: PlayerInfoView): void {
        this.nameLabel.string = view.name;
        this.levelLabel.string = view.levelText;
        if (!this.isChapterProgress) this.expFill.fillRange = view.expRatio;
    }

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
