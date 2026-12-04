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

/** 一条「增益效果」：标题 + 描述（描述允许换行，最多两行）。 */
export interface IBigMapCityPopupBuff {
    readonly title: string;
    readonly desc: string;
}

/** 排行榜一行；头像按服务端 roleImg 经既有头像资源入口加载。 */
export interface IBigMapCityPopupRank {
    readonly rank: number;
    readonly name: string;
    readonly score: string;
    readonly avatarId?: string;
}

/** 城池弹窗的全部展示数据（由 Presenter 算好，视图只写节点）。 */
export interface IBigMapCityPopupContent {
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

/** 弹窗内固定槽位数量 —— 与 prefab 里预先摆好的节点数一致，多出来的数据直接丢弃。 */
const BIGMAP_CITY_POPUP_BUFF_SLOTS = 2;
const BIGMAP_CITY_POPUP_RANK_SLOTS = 3;
/** 空数据的保守形态：`render(null)` 也走全量覆盖，避免露出 prefab 里的设计稿占位。 */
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

/**
 *城池弹窗 —— 蓝湖「城池弹窗3」（山猫 2026-11-02 口径：「弹窗按照设计稿，尺寸按照设计稿 1:1」）。
 *
 *## 尺寸与适配
 *
 *面板 692×397、进攻按钮 277×108，全部按设计稿原尺寸摆放，一个像素都不缩放。
 *自适应交给 prefab 上的 `cc.Widget`（山猫 2026-11-02 明确要求的做法，不要写回代码）：
 *
 *| 节点 | Widget |
 *|---|---|
 *| 根 | 四边对齐（`_alignFlags=45`，inset 全 0）→ 跟弹窗层同尺寸 |
 *| `Panel` | 贴底 `bottom=160` + 水平居中 |
 *| `BtnFight` | 贴底 `bottom=20` + 水平居中 |
 *| 城主区 5 个节点 | 各自 `bottom` + `horizontalCenter`（面板顶上方，跟着面板一起贴底） |
 *
 *屏幕更高时整块自动贴到底部、间距不变 —— 代码里没有任何 `setContentSize` / `setScale`。
 *
 *## 为什么继承 `PopupBase`
 *
 *走项目统一的栈式弹窗（`PopupManager`）：`open()` / `close()` / 生命周期钩子都归基类管。
 *顺带白拿三件事：
 *- 点空白关闭由基类的 `__BlankClose` 空白接收层实现 —— 所以本 prefab 里不需要 `Dim` 节点；
 *- `onCover` / `onReveal`（被上层弹窗盖住 / 重新露出）；
 *- 层级由 `popupLayer` 决定，不用自己 `setSiblingIndex`。
 *
 *关闭时补发一个 `clear` 意图，让世界页把选中态一起清掉（点空白关闭 = 取消选中）。
 *
 *## 数据缺口（本版明确留空，不编）
 *
 *- 「增益效果」两条：`bigMapCamp` 表的属性效果没有逐条 buff 文案。
 *  有 `campDesc` 就填第一条，第二条隐藏。
 */
@ccclass('BigMapCityPopup')
export class BigMapCityPopup extends PopupBase {
    static prefabPath = 'ui/BigMapCityPopup';

    @property({ type: [Node], group: '排行榜', tooltip: 'Panel/Rank0..2' }) private rankRoots: Node[] = [];
    @property({ type: [Label], group: '排行榜' }) private rankNumbers: Label[] = [];
    @property({ type: [Label], group: '排行榜' }) private rankNames: Label[] = [];
    /**
     *「积分」两个字（设计稿 x=553 起，左对齐）。
     *
     * 与数值分两个节点：设计稿是两段独立文本（553 / 607），合成一个 Label 左对齐的话
     *数值会紧贴「积分」，永远对不上蓝湖。
     *
     *槽位在 prefab 里绑死（山猫 2026-11-02：「绑定组件就好」）—— 不做按名字兜底查找，
     *绑错就在编辑器里露馅，比运行时静默凑合好。
     */
    @property({ type: [Label], group: '排行榜', tooltip: '「积分」标签，与数值分两段摆' })
    private rankScoreTags: Label[] = [];
    /** 积分数值（设计稿 x=607 起，左对齐）。 */
    @property({ type: [Label], group: '排行榜' }) private rankScoreValues: Label[] = [];
    @property({ type: [Sprite], group: '排行榜' }) private rankAvatars: Sprite[] = [];
    /** 头像底图：`RankAvatar` 无帧时不渲染，压暗这一层才是真正的占位。 */
    @property({ type: [Sprite], group: '排行榜' }) private rankAvatarBackdrops: Sprite[] = [];
    @property({ type: Node, group: '排行榜' }) private fullRankRoot: Node = null!;

    @property({ type: [Node], group: '增益效果' }) private buffRoots: Node[] = [];
    @property({ type: [Label], group: '增益效果' }) private buffTitles: Label[] = [];
    @property({ type: [Label], group: '增益效果' }) private buffDescs: Label[] = [];
    @property({ type: Label, group: '开放时间' }) private openingLabel: Label = null!;

    @property({ type: Label, group: '战功', tooltip: 'Panel/WarText：当前 / 最低占领战功' })
    private warScoreLabel: Label = null!;
    /** 战功填充条的 UITransform —— 直接拖组件，不走 `getComponent`（拖错在编辑器里就看得见）。 */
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

    /** 战功进度条槽的原始宽度（设计稿 `progress_02` = 250）—— 按比例改宽度时不能读被改过的值。 */
    private warScoreTrackWidth = 250;
    private readonly rankAvatarIds: string[] = [];
    private avatarRevision = 0;
    private lordAvatarId: string | null = null;
    /** prefab 里的默认城主立绘：有城主但拿不到头像时回退到它，避免人形区域整块空白。 */
    private lordPersonDefault: SpriteFrame | null = null;

    protected onInit(): void {
        //prefab 已绑好 ⇒ 不判空：绑错应当场抛出来，判空只会把它变成静默死界面。
        this.lordPersonDefault = this.lordPerson.spriteFrame;
        this.fightButton.node.on(Button.EventType.CLICK, this.handleFight, this);
        this.playerActionsButton.node.on(Button.EventType.CLICK, this.handlePlayerActions, this);
    }

    protected onOpen(userData?: IBigMapCityPopupContent): void {
        this.render(userData ?? null);
    }

    protected onClose(reason: PopupCloseReason): void {
        //点空白 / 手动关闭都要让世界页把选中态一起清掉，否则地图上会留着一座「选中但没弹窗」的城。
        this.avatarRevision += 1;
        this.rankAvatarIds.length = 0;
        this.lordAvatarId = null;
        if (reason !== PopupCloseReason.Force) this.sendIntent({ kind: BigMapIntent.Clear });
    }

    /** 全量覆盖：每次都把每个槽位的文本写一遍，不留上一座城的残值。 */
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
            //槽位空掉时必须把文本清掉：节点虽然隐藏，但复用同一实例时残值会留着，
            //一旦节点重新显示就会闪出上一座城的名字/积分（复用型弹窗的老坑）。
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
            //「积分」和数值是两个节点（设计稿 x=553 / x=607 两段），拆开才能对上蓝湖的对齐。
            this.rankScoreTags[index].string = BIGMAP_PRESENTATION_TEXT.scoreLabel;
            this.rankScoreValues[index].string = formatCityScore(row.score);
            const avatarId = row.avatarId ?? '';
            if (!avatarId || this.rankAvatarIds[index] !== avatarId) {
                this.rankAvatarIds[index] = avatarId;
                avatar.spriteFrame = null;
                backdrop.color = AVATAR_EMPTY_TINT;
                if (avatarId) void this.loadRankAvatar(index, avatarId, this.avatarRevision);
            } else {
                //没有头像时压暗的是底图：`RankAvatar` 无帧根本不渲染，改它的 color 不会生效。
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
        //同一城主重渲染：不动已加载的帧，只按「是否有人占据 / 是否有可画形象」恢复可见性。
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
        //加载失败时回退到 prefab 的默认立绘：有城主却整块空白比「通用剪影」更糟。
        this.lordPerson.spriteFrame = frame ?? this.lordPersonDefault;
        this.lordPerson.node.active = this.lordPerson.spriteFrame !== null;
    }

    private renderWarScore(warScore: number, minScore: number): void {
        this.warScoreLabel.string = `${formatCityScore(String(warScore))}/${formatCityScore(String(minScore))}`;
        const ratio = minScore > 0 ? Math.min(1, Math.max(0, warScore / minScore)) : 0;
        //按比例改宽度而不是改 scale：填充图两端是圆角，缩放会把圆角拉扁。
        this.warScoreFillTransform.setContentSize(this.warScoreTrackWidth * ratio, this.warScoreFillTransform.height);
    }

    private sendIntent(intent: BigMapIntentEvent): void {
        EventMgr.instance.emit(BigMapUiEvent.Intent, { intent });
    }

    private handleFight(): void { this.sendIntent({ kind: BigMapIntent.Primary }); }
    private handlePlayerActions(): void { this.sendIntent({ kind: BigMapIntent.CampRoles }); }
}

const AVATAR_TINT = Object.freeze(new Color(255, 255, 255, 255));
const AVATAR_EMPTY_TINT = BIGMAP_AVATAR_EMPTY_TINT;
