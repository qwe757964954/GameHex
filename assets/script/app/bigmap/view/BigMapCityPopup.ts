import { formatCityScore } from '../../../core/math/CompactNumber';
import { _decorator, Button, Color, Label, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import { EventMgr } from '../../../framework/event/EventMgr';
import { PopupBase } from '../../../framework/ui/PopupBase';
import { PopupCloseReason } from '../../../framework/ui/PopupDef';
import { BigMapUiEvent, type BigMapIntentEvent, BigMapIntent } from '../application/BigMapEvents';
import { HeadArt } from '../../HeadArt';
import { spriteFramePath } from '../../ArtPaths';
import { BIGMAP_AVATAR_EMPTY_TINT } from './BigMapTheme';
import { BIGMAP_PRESENTATION_TEXT } from './BigMapPresentationText';

const { ccclass, property } = _decorator;

export interface IBigMapCityPopupBuff {
    readonly title: string;
    readonly desc: string;
}

export interface IBigMapCityPopupRank {
    readonly rank: number;
    readonly name: string;
    readonly score: string;
    readonly avatarId?: string;
}

export interface IBigMapCityPopupContent {
    readonly eventScope?: string;
    readonly openingText?: string;
    readonly buffs: readonly IBigMapCityPopupBuff[];
    readonly ranks: readonly IBigMapCityPopupRank[];
    readonly warScore: number;
    readonly minOccupyScore: number;
    readonly lordName: string;
    readonly lordScore: string;
    readonly lordAvatarId?: string;
    readonly staminaCost: number;
    readonly fightCaption: string;
    readonly fightEnabled: boolean;
    readonly hasPlayerActions?: boolean;
}

const BIGMAP_CITY_POPUP_BUFF_SLOTS = 2;
const BIGMAP_CITY_POPUP_RANK_SLOTS = 3;

const EMPTY_CITY_POPUP_CONTENT: IBigMapCityPopupContent = {
    openingText: '',
    buffs: [],
    ranks: [],
    warScore: 0,
    minOccupyScore: 0,
    lordName: '',
    lordScore: '',
    lordAvatarId: '',
    staminaCost: 0,
    fightCaption: '',
    fightEnabled: false,
    hasPlayerActions: false,
};

@ccclass('BigMapCityPopup')
export class BigMapCityPopup extends PopupBase {
    static prefabPath = 'ui/BigMapCityPopup';

    @property({ type: [Node], group: '排行榜', tooltip: 'Panel/Rank0..2' }) private rankRoots: Node[] = [];
    @property({ type: [Label], group: '排行榜' }) private rankNumbers: Label[] = [];
    @property({ type: [Label], group: '排行榜' }) private rankNames: Label[] = [];

    @property({ type: [Label], group: '排行榜', tooltip: '「积分」标签，与数值分两段摆' })
    private rankScoreTags: Label[] = [];

    @property({ type: [Label], group: '排行榜' }) private rankScoreValues: Label[] = [];
    @property({ type: [Sprite], group: '排行榜' }) private rankAvatars: Sprite[] = [];

    @property({ type: [Sprite], group: '排行榜' }) private rankAvatarBackdrops: Sprite[] = [];
    @property({ type: Node, group: '排行榜' }) private fullRankRoot: Node = null!;

    @property({ type: [Node], group: '增益效果' }) private buffRoots: Node[] = [];
    @property({ type: [Label], group: '增益效果' }) private buffTitles: Label[] = [];
    @property({ type: [Label], group: '增益效果' }) private buffDescs: Label[] = [];
    @property({ type: Label, group: '开放时间' }) private openingLabel: Label = null!;

    @property({ type: Label, group: '战功', tooltip: 'Panel/WarText：当前 / 最低占领战功' })
    private warScoreLabel: Label = null!;

    @property({ type: UITransform, group: '战功', tooltip: 'Panel/WarFill 的 UITransform：按比例改宽度' })
    private warScoreFillTransform: UITransform = null!;

    @property({ type: Label, group: '城主' }) private lordNameLabel: Label = null!;
    @property({ type: Label, group: '城主' }) private lordScoreLabel: Label = null!;
    @property({ type: Sprite, group: '城主' }) private lordPerson: Sprite = null!;
    @property({ type: Label, group: '城主' }) private emptyLordLabel: Label = null!;
    @property({ type: Node, group: '城主' }) private lordScoreRoot: Node = null!;

    @property({ type: Button, group: '操作' }) private fightButton: Button = null!;
    @property({ type: Label, group: '操作' }) private fightLabel: Label = null!;
    @property({ type: Label, group: '操作' }) private staminaLabel: Label = null!;
    @property({ type: Sprite, group: '操作' }) private staminaIcon: Sprite = null!;
    @property({ type: Button, group: '操作' }) private playerActionsButton: Button = null!;

    private warScoreTrackWidth = 250;
    private readonly rankAvatarIds: string[] = [];
    private avatarRevision = 0;
    private lordAvatarId: string | null = null;

    private lordPersonDefault: SpriteFrame | null = null;

    protected onInit(): void {

        this.lordPersonDefault = this.lordPerson.spriteFrame;
        this.fightButton.node.on(Button.EventType.CLICK, this.handleFight, this);
        this.playerActionsButton.node.on(Button.EventType.CLICK, this.handlePlayerActions, this);
    }

    protected onOpen(userData?: IBigMapCityPopupContent): void {
        if (userData?.eventScope) this.eventScope = userData.eventScope;
        this.render(userData ?? null);
    }

    protected onClose(reason: PopupCloseReason): void {

        this.avatarRevision += 1;
        this.rankAvatarIds.length = 0;
        this.lordAvatarId = null;
        if (reason !== PopupCloseReason.Force) this.sendIntent({ kind: BigMapIntent.Clear });
    }

    render(content: IBigMapCityPopupContent | null): void {
        const data = content ?? EMPTY_CITY_POPUP_CONTENT;
        this.playerActionsButton.node.active = data.hasPlayerActions ?? false;
        this.renderBuffs(data.buffs);
        this.renderRanks(data.ranks);
        this.openingLabel.string = data.openingText ?? '';
        this.openingLabel.node.active = this.openingLabel.string !== '';
        this.renderWarScore(data.warScore, data.minOccupyScore);
        const hasLord = data.lordName !== '';
        this.lordNameLabel.string = data.lordName;
        this.lordNameLabel.node.active = hasLord;
        this.lordScoreLabel.string = hasLord && data.lordScore !== ''
            ? `${BIGMAP_PRESENTATION_TEXT.scoreLabel} ${formatCityScore(data.lordScore)}` : '';
        this.lordScoreRoot.active = hasLord;
        this.renderLordAvatar(hasLord ? data.lordAvatarId ?? '' : '', hasLord);
        this.emptyLordLabel.node.active = !hasLord;
        this.fightLabel.string = data.fightCaption;
        this.fightButton.node.active = hasLord;
        this.fightButton.interactable = data.fightEnabled;
        const hasCost = data.staminaCost > 0;
        this.staminaLabel.string = hasCost ? String(data.staminaCost) : '';
        this.staminaLabel.node.active = hasCost;
        this.staminaIcon.node.active = hasCost;
    }

    private renderBuffs(buffs: readonly IBigMapCityPopupBuff[]): void {
        for (let index = 0; index < BIGMAP_CITY_POPUP_BUFF_SLOTS; index += 1) {
            const buff = buffs[index];
            this.buffRoots[index].active = !!buff && (buff.title !== '' || buff.desc !== '');
            this.buffTitles[index].string = buff ? buff.title : '';
            this.buffDescs[index].string = buff ? buff.desc : '';
        }
    }

    private renderRanks(ranks: readonly IBigMapCityPopupRank[]): void {
        this.fullRankRoot.active = ranks.length > 0;
        for (let index = 0; index < BIGMAP_CITY_POPUP_RANK_SLOTS; index += 1) {
            const row = ranks[index];
            const root = this.rankRoots[index];
            const avatar = this.rankAvatars[index];
            const backdrop = this.rankAvatarBackdrops[index];

            if (!row) {
                root.active = false;
                this.rankAvatarIds[index] = '';
                avatar.spriteFrame = null;
                backdrop.color = AVATAR_EMPTY_TINT;
                this.rankNumbers[index].string = '';
                this.rankNames[index].string = '';
                this.rankScoreTags[index].string = '';
                this.rankScoreValues[index].string = '';
                continue;
            }
            root.active = true;
            this.rankNumbers[index].string = String(row.rank);
            this.rankNames[index].string = row.name;

            this.rankScoreTags[index].string = BIGMAP_PRESENTATION_TEXT.scoreLabel;
            this.rankScoreValues[index].string = formatCityScore(row.score);
            const avatarId = row.avatarId ?? '';
            if (!avatarId || this.rankAvatarIds[index] !== avatarId) {
                this.rankAvatarIds[index] = avatarId;
                avatar.spriteFrame = null;
                backdrop.color = AVATAR_EMPTY_TINT;
                if (avatarId) void this.loadRankAvatar(index, avatarId, this.avatarRevision);
            } else {

                backdrop.color = avatar.spriteFrame ? AVATAR_TINT : AVATAR_EMPTY_TINT;
            }
        }
    }

    private async loadRankAvatar(index: number, avatarId: string, revision: number): Promise<void> {
        let frame: SpriteFrame | null = null;
        try {
            const assets = this.assets;
            frame = await HeadArt.loadHeadFrame(avatarId, (name, root) =>
                assets.load(spriteFramePath(root, name), SpriteFrame));
        } catch (error) {
            console.warn('[BigMapCityPopup] 排行头像加载失败', error);
        }
        if (!this.isValid || revision !== this.avatarRevision || this.rankAvatarIds[index] !== avatarId) return;
        this.rankAvatars[index].spriteFrame = frame;
        this.rankAvatarBackdrops[index].color = frame ? AVATAR_TINT : AVATAR_EMPTY_TINT;
    }

    private renderLordAvatar(avatarId: string, hasLord: boolean): void {
        if (this.lordAvatarId !== avatarId) {
            this.lordAvatarId = avatarId;
            this.lordPerson.spriteFrame = this.lordPersonDefault;
            this.lordPerson.node.active = hasLord && this.lordPersonDefault !== null;
            if (avatarId) void this.loadLordAvatar(avatarId, this.avatarRevision);
            return;
        }

        this.lordPerson.node.active = hasLord && this.lordPerson.spriteFrame !== null;
    }

    private async loadLordAvatar(avatarId: string, revision: number): Promise<void> {
        let frame: SpriteFrame | null = null;
        try {
            const assets = this.assets;
            frame = await HeadArt.loadHeadFrame(avatarId, (name, root) =>
                assets.load(spriteFramePath(root, name), SpriteFrame));
        } catch (error) {
            console.warn('[BigMapCityPopup] 城主形象加载失败', error);
        }
        if (!this.isValid || revision !== this.avatarRevision || this.lordAvatarId !== avatarId) return;

        this.lordPerson.spriteFrame = frame ?? this.lordPersonDefault;
        this.lordPerson.node.active = this.lordPerson.spriteFrame !== null;
    }

    private renderWarScore(warScore: number, minScore: number): void {
        this.warScoreLabel.string = `${formatCityScore(String(warScore))}/${formatCityScore(String(minScore))}`;
        const ratio = minScore > 0 ? Math.min(1, Math.max(0, warScore / minScore)) : 0;

        this.warScoreFillTransform.setContentSize(this.warScoreTrackWidth * ratio, this.warScoreFillTransform.height);
    }

    private eventScope = '';
    setEventScope(scope: string): void { this.eventScope = scope; }
    private sendIntent(intent: BigMapIntentEvent): void {
        EventMgr.instance.emit(BigMapUiEvent.Intent, this.eventScope ? { intent, scope: this.eventScope } : { intent });
    }

    private handleFight(): void { this.sendIntent({ kind: BigMapIntent.Primary }); }
    private handlePlayerActions(): void { this.sendIntent({ kind: BigMapIntent.CampRoles }); }
}

const AVATAR_TINT = Object.freeze(new Color(255, 255, 255, 255));
const AVATAR_EMPTY_TINT = BIGMAP_AVATAR_EMPTY_TINT;
