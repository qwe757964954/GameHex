import { _decorator, Button, Color, EditBox, Label, Node, Sprite, SpriteFrame } from 'cc';
import { PanelHeader } from '../common/PanelHeader';
import { EventMgr } from '../../framework/event/EventMgr';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { loadArt } from '../card/CardLineupIcons';
import { loadLeagueBannerFrames } from './LeagueBannerArt';
import { LEAGUE_POPUP_ART } from './LeagueArt';
import { LeagueCreateEvent, type ILeagueCreateViewState, LeagueCreateIntent } from './LeagueCreateEvents';
import { leagueCreateBannerIndices, type ILeagueCostView } from './LeagueTable';
import { LEAGUE_TEXTS } from './LeagueTexts';

const { ccclass, property } = _decorator;

const BANNER_FRAME = 'Frame';
const BANNER_COLOR_ICON = 'ColorIcon';

@ccclass('LeagueCreatePage')
export class LeagueCreatePage extends PopupBase {
    static prefabPath = 'ui/League/LeagueCreate';

    @property({ type: PanelHeader, tooltip: 'TitleBg：标题栏（木牌 + 标题 + 关闭钮）' })
    header: PanelHeader = null!;

    @property({ type: EditBox, tooltip: 'NameInput：lab_leagueName 的 cc.EditBox（多行）' })
    nameInput: EditBox = null!;

    @property({ type: VirtualScrollView, tooltip: 'BannerListView：可选旗帜色（横向虚拟列表，8 项）' })
    bannerList: VirtualScrollView = null!;

    @property({ type: Node, tooltip: 'QuickJoinBox：「允许快速加入」勾选框（整块 50×50 是热区）' })
    quickJoinBox: Node = null;

    @property({ type: Node, tooltip: 'QuickJoinBox/Check：勾（FGUI 实例 checked=true ⇒ 默认已勾）' })
    quickJoinCheck: Node = null!;

    @property({ type: Node, tooltip: 'BtnCreate：消耗按钮（底图 + 衬底 + 「创建」+ 消耗项）' })
    costButton: Node = null!;

    @property({ type: Sprite, tooltip: 'BtnCreate/Cost/CostIcon：消耗图标（运行时按表换帧）' })
    costIcon: Sprite = null;

    @property({ type: Label, tooltip: 'BtnCreate/Cost/Has：持有量（「100/」，两态换色）' })
    costHasLabel: Label = null!;

    @property({ type: Label, tooltip: 'BtnCreate/Cost/Need：需要量（恒一色，FGUI 没有 gearColor）' })
    costNeedLabel: Label = null!;

    private readonly bannerIndices: number[] = leagueCreateBannerIndices();

    private bannerFrames: (SpriteFrame | null)[] | null = null;

    private selectIndex = 0;

    private revision = 0;

    protected onInit(): void {
        this.header.bindClose(() => this.onCloseClick());

        this.bindClick(this.costButton, () => this.emitSubmit());
        this.bindClick(this.quickJoinBox, () => this.emitQuickJoin());
        this.nameInput.node.on('text-changed', this.emitName, this);

        this.bannerList.renderItemFn = (node, index) => this.renderBanner(node, index);
        this.bannerList.onItemClickFn = (_node, index) => this.emitBanner(index);
    }

    protected async onOpen(): Promise<void> {
        this.selectIndex = 0;
        this.nameInput.string = '';
        this.applyStaticTexts();

        const revision = ++this.revision;
        await this.loadBannerFrames();
        if (!this.alive || revision !== this.revision) return;

        this.present();
    }

    protected onClose(): void {
    }

    onDestroy(): void {
        super.onDestroy();
    }

    private emitName(): void {
        EventMgr.instance.emit(LeagueCreateEvent.Intent, {
            kind: LeagueCreateIntent.Name, name: this.nameInput.string ?? '',
        });
    }

    private emitBanner(index: number): void {
        if (this.bannerIndices[index] === undefined) return;
        EventMgr.instance.emit(LeagueCreateEvent.Intent, { kind: LeagueCreateIntent.Banner, index });
    }

    private emitQuickJoin(): void {
        EventMgr.instance.emit(LeagueCreateEvent.Intent, {
            kind: LeagueCreateIntent.QuickJoin, quickJoin: !this.quickJoinCheck.active,
        });
    }

    private emitSubmit(): void {
        EventMgr.instance.emit(LeagueCreateEvent.Intent, {
            kind: LeagueCreateIntent.Submit,
            name: this.nameInput.string ?? '',
            quickJoin: this.quickJoinSelected,
        });
    }

    static get titleText(): string {
        return LEAGUE_TEXTS.create.title;
    }

    render(state: ILeagueCreateViewState): void {
        if (this.nameInput) this.nameInput.string = state.name;
        this.quickJoinCheck.active = state.quickJoin;
        this.selectIndex = state.selectIndex;
        this.repaintBanners();
        if (state.cost) this.applyCost(state.cost);
        const button = this.costButton.getComponent(Button);
        button.interactable = !state.submitting;
    }

    private async loadBannerFrames(): Promise<void> {
        if (this.bannerFrames) return;
        const revision = this.revision;
        const frames = await loadLeagueBannerFrames();
        if (!this.alive || revision !== this.revision) return;
        this.bannerFrames = frames;
    }

    private present(): void {
        if (!this.bannerList.isValid) return;
        this.bannerList.refreshList(this.bannerIndices);
    }

    private applyCost(cost: ILeagueCostView): void {
        this.costHasLabel.string = cost.hasText;
        this.paintLabel(
            this.costHasLabel,
            cost.enough ? LEAGUE_POPUP_ART.costEnoughColor : LEAGUE_POPUP_ART.costShortColor,
            cost.enough ? LEAGUE_POPUP_ART.costEnoughStroke : LEAGUE_POPUP_ART.costShortStroke,
        );
        this.costNeedLabel.string = cost.needText;
        this.paintLabel(this.costNeedLabel, LEAGUE_POPUP_ART.costEnoughColor, LEAGUE_POPUP_ART.costEnoughStroke);
        void this.applyCostIcon(cost);
    }

    private async applyCostIcon(cost: ILeagueCostView): Promise<void> {
        const sprite = this.costIcon;
        const revision = this.revision;
        const frame = await loadArt(cost.iconName, cost.iconRoot || LEAGUE_POPUP_ART.costIconRoot);
        if (!this.alive || !sprite.isValid || revision !== this.revision) return;
        if (!frame) {
            sprite.node.active = false;
            return;
        }
        sprite.node.active = true;
        sprite.spriteFrame = frame;
    }

    private paintLabel(
        label: Label,
        color: readonly [number, number, number],
        stroke: readonly [number, number, number],
    ): void {
        label.color = new Color(color[0], color[1], color[2], 255);
        if (label.enableOutline) label.outlineColor = new Color(stroke[0], stroke[1], stroke[2], 255);
    }

    private renderBanner(node: Node, index: number): void {
        const colorIndex = this.bannerIndices[index];
        if (colorIndex === undefined) {
            node.active = false;
            return;
        }
        node.active = true;

        const frame = node.getChildByName(BANNER_FRAME);
        frame.active = index === this.selectIndex;

        const icon = node.getChildByName(BANNER_COLOR_ICON).getComponent(Sprite);
        icon.spriteFrame = this.bannerFrames?.[colorIndex] ?? null;
    }

    private repaintBanners(): void {
        if (!this.bannerList.isValid) return;
        for (let index = 0; index < this.bannerIndices.length; index += 1) {
            const node = this.bannerList.getItemByIndex(index);
            if (!node) continue;
            const frame = node.getChildByName(BANNER_FRAME);
            frame.active = index === this.selectIndex;
        }
    }

    get quickJoinSelected(): boolean {
        return this.quickJoinCheck.active === true;
    }

    private applyStaticTexts(): void {
        setLabelIfEmpty(this.costButton, LEAGUE_TEXTS.create.submit);
        const quickJoinLabel = this.node.getChildByName(QUICK_JOIN_LABEL_NODE) ?? null;
        setLabelIfEmpty(quickJoinLabel, LEAGUE_TEXTS.create.quickJoin);
        const placeholder = this.nameInput.placeholderLabel;
        if (placeholder && !placeholder.string) placeholder.string = LEAGUE_TEXTS.create.namePrompt;
    }

    private onCloseClick(): void {
        this.closeByButton();
    }

    private bindClick(node: Node | null, handler: () => void): void {
        if (!node) {
            console.warn('[LeagueCreate] 按钮节点缺失，点击不会生效');
            return;
        }
        const button = node.getComponent(Button);
        if (!button) {
            console.warn('[LeagueCreate] 按钮节点缺少 cc.Button，点击不会生效');
            return;
        }
        button.node.on(Button.EventType.CLICK, handler, this);
    }

    private get alive(): boolean {
        return this.isPopupOpen && (!this.node || this.node.isValid);
    }
}

const QUICK_JOIN_LABEL_NODE = 'QuickJoinLabel';

function setLabelIfEmpty(node: Node | null, text: string): void {
    const label = node ? node.getComponentInChildren(Label) : null;
    if (label && !label.string) label.string = text;
}

