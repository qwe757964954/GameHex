import { _decorator, Button, Label, Node, RichText, Sprite, SpriteFrame } from 'cc';
import { EventMgr } from '../../../framework/event/EventMgr';
import { PopupBase } from '../../../framework/ui/PopupBase';
import { ResBar } from '../../common/ResBar';
import { ResBarEvent, type IResBarSlotClickEvent } from '../../common/ResTypes';
import { WallEvent, type WallIntentEvent, WallIntent } from '../WallEvents';
import { WallTab, type WallViewState } from '../model/WallModel';
import { WallPrimaryAction } from './WallPrimaryAction';
import { WallSkillRow } from './WallSkillRow';
import { WallSkinCard } from './WallSkinCard';
import { WALL_TITLE_SKIN, WALL_TITLE_UPGRADE } from './WallTheme';

const { ccclass, property } = _decorator;

@ccclass('WallPage')
export class WallPage extends PopupBase {
    static prefabPath = 'ui/Wall/WallPage';

    @property(Node) detail: Node = null!;
    @property(Label) loading: Label = null!;
    @property(Button) retry: Button = null!;
    @property(Button) back: Button = null!;
    @property(Button) upgradeTab: Button = null!;
    @property(Button) skinTab: Button = null!;
    @property([Sprite]) tabSprites: Sprite[] = [];
    @property([SpriteFrame]) tabFrames: SpriteFrame[] = [];
    @property([Sprite]) tabIconSprites: Sprite[] = [];
    @property([SpriteFrame]) tabIconFrames: SpriteFrame[] = [];
    @property([SpriteFrame]) wallFrames: SpriteFrame[] = [];
    @property([SpriteFrame]) materialFrames: SpriteFrame[] = [];
    @property([SpriteFrame]) actionFrames: SpriteFrame[] = [];
    @property([SpriteFrame]) primaryFrames: SpriteFrame[] = [];
    @property([SpriteFrame]) skillRowFrames: SpriteFrame[] = [];
    @property(Node) topResBarNode: Node = null!;
    private topResBar: ResBar = null!;
    @property(Label) title: Label = null!;
    @property(Label) subtitle: Label = null!;
    @property(Node) previewStars: Node = null!;
    @property([Sprite]) previewStarSprites: Sprite[] = [];
    @property([SpriteFrame]) starFrames: SpriteFrame[] = [];
    @property(Node) equippedBadge: Node = null!;
    @property(Label) equipped: Label = null!;
    @property(Sprite) wallImage: Sprite = null!;
    @property(RichText) stats: RichText = null!;
    @property(WallPrimaryAction) primaryAction: WallPrimaryAction = null!;
    @property(Button) equip: Button = null!;
    @property(Node) skills: Node = null!;
    @property(Label) breakdown: Label = null!;
    @property([WallSkillRow]) skillRows: WallSkillRow[] = [];
    @property(Node) skins: Node = null!;
    @property([WallSkinCard]) skinCards: WallSkinCard[] = [];
    @property([Node]) starPreview: Node[] = [];
    @property(RichText) starNow: RichText = null!;
    @property(RichText) starNext: RichText = null!;

    protected onInit(): void {
        this.back.node.on(Button.EventType.CLICK, this.closeByButton, this);
        this.retry.node.on(Button.EventType.CLICK, this.onRetry, this);
        this.upgradeTab.node.on(Button.EventType.CLICK, this.onUpgradeTab, this);
        this.skinTab.node.on(Button.EventType.CLICK, this.onSkinTab, this);
        this.equip.node.on(Button.EventType.CLICK, this.onEquip, this);
        this.topResBar = this.topResBarNode.getComponent(ResBar);
        EventMgr.instance.on(ResBarEvent.SlotClick, this.onTopResBarSlotClick, this);
    }

    onDestroy(): void {
        EventMgr.instance.off(ResBarEvent.SlotClick, this.onTopResBarSlotClick, this);
        super.onDestroy();
    }

    render(state: WallViewState | null, pending: boolean): void {
        this.detail.active = state !== null;
        this.topResBarNode.active = state !== null;
        this.loading.node.active = state === null && pending;
        this.retry.node.active = !state && !pending;
        const skin = state?.tab === WallTab.Skin;
        this.tabSprites[0].spriteFrame = this.tabFrames[skin ? 1 : 0];
        this.tabSprites[1].spriteFrame = this.tabFrames[skin ? 3 : 2];
        this.tabIconSprites[0].spriteFrame = this.tabIconFrames[skin ? 1 : 0];
        this.tabIconSprites[1].spriteFrame = this.tabIconFrames[skin ? 3 : 2];
        this.upgradeTab.interactable = !!state && !pending && skin;
        this.skinTab.interactable = !!state && !pending && !skin;
        if (!state) return;
        this.skills.active = !skin;
        this.skins.active = skin;
        this.topResBar.renderEntries(
            state.materials.map((material) => ({
                key: String(material.id),
                amount: material.count,
                iconFrame: this.materialFrame(material.id),
                showPlus: false,
            })),
        );
        this.title.string = skin ? state.preview.name : '城墙';
        this.title.color = skin ? WALL_TITLE_SKIN : WALL_TITLE_UPGRADE;
        this.subtitle.node.active = !skin;
        this.subtitle.string = skin ? '' : `Lv.${state.wall.level}`;
        this.previewStars.active = skin && state.preview.type !== 0;
        for (let i = 0; i < this.previewStarSprites.length; i += 1) {
            this.previewStarSprites[i].spriteFrame = this.starFrames[i < state.preview.star ? 0 : 1] ?? null;
        }
        this.equippedBadge.active = skin && state.preview.equipped;
        this.equipped.string = skin && state.preview.equipped ? '已上阵' : '';
        this.wallImage.spriteFrame = this.wallFrames[(skin ? state.preview.type : state.wall.selectType)] ?? this.wallFrames[0];
        const divider = '<color=#948777>│</color>';
        const emphasis = (value: string) => `<color=#92E768>${value}</color>`;
        this.stats.string = skin
            ? `<b>${state.activeBuff.replace(/\+\d+(?:\.\d+)?%?$/, emphasis)}  ${divider}  收集耐久 ${emphasis(`+${state.skinHp}%`)}</b>`
            : `<b>耐久 ${state.hp ?? '—'}  ${divider}  下一级 ${emphasis(String(state.nextHp ?? '—'))}</b>`;
        this.equip.node.active = skin && state.equip.enabled;
        this.equip.interactable = !pending;
        const action = skin ? state.upgradeSkin : state.upgrade;
        this.primaryAction.render(
            action,
            pending,
            skin,
            !skin || state.preview.type !== 0,
            this.primaryFrames[action.enabled && !pending ? 0 : 1],
            action.costs[0] ? this.materialFrame(action.costs[0].id) : null,
        );
        if (skin) this.renderSkins(state, pending);
        else this.renderSkills(state, pending);
    }

    private renderSkills(state: WallViewState, pending: boolean): void {
        this.breakdown.string = `基础 ${state.baseHp ?? '—'} · 技能 +${state.skillHp}% · 皮肤 +${state.skinHp}%`;
        for (let i = 0; i < this.skillRows.length; i += 1) {
            const skill = state.skillRows[i];
            const row = this.skillRows[i];
            row.node.active = !!skill;
            if (!skill) continue;
            const cost = skill.action.costs[0];
            row.render(
                skill,
                pending,
                this.skillRowFrames[skill.unlocked ? 0 : 1],
                this.actionFrames[!skill.unlocked ? 2 : skill.action.enabled && !pending ? 0 : 1],
                cost ? this.materialFrame(cost.id) : null,
            );
        }
    }

    private renderSkins(state: WallViewState, pending: boolean): void {
        for (let i = 0; i < this.skinCards.length; i += 1) {
            const card = state.cards[i];
            const view = this.skinCards[i];
            view.node.active = !!card;
            if (!card) continue;
            view.render(card, card.type === state.preview.type, pending, this.wallFrames[card.type] ?? this.wallFrames[0]);
        }
        for (const node of this.starPreview) node.active = state.preview.type !== 0;
        this.starNow.string = this.starPreviewText(state.skinNow, '尚未激活');
        this.starNext.string = this.starPreviewText(state.skinNext, '已满星');
    }

    private starPreviewText(row: WallViewState['skinNow'], empty: string): string {
        return row ? `<b><size=28><color=#A16A22>${row.star} 星</color></size><br/>${row.desc} · ${row.desc2}</b>` : empty;
    }

    private materialFrame(id: number): SpriteFrame | null {
        const index = [10060, 10061, 10062, 10601, 10602].indexOf(id);
        return this.materialFrames[index] ?? null;
    }

    private onTopResBarSlotClick(event: IResBarSlotClickEvent, source: unknown): void {
        if (source !== this.topResBarNode) return;
        const id = Number(event.key);
        if (id > 0) this.intent({ kind: WallIntent.Item, id });
    }

    private onRetry(): void {
        this.intent({ kind: WallIntent.Retry });
    }

    private onUpgradeTab(): void {
        this.intent({ kind: WallIntent.Tab, tab: WallTab.Upgrade });
    }

    private onSkinTab(): void {
        this.intent({ kind: WallIntent.Tab, tab: WallTab.Skin });
    }

    private onEquip(): void {
        this.intent({ kind: WallIntent.Equip });
    }

    private intent(intent: WallIntentEvent): void {
        EventMgr.instance.emit(WallEvent.Intent, intent);
    }
}
