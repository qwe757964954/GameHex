import { _decorator, Button, Color, Label, Node, RichText, Sprite, SpriteFrame, UITransform, view } from 'cc';
import { EventMgr } from '../../../framework/event/EventMgr';
import { PopupBase } from '../../../framework/ui/PopupBase';
import { WallEvent, type WallIntentEvent, WallIntent } from '../WallEvents';
import { WallTab, type IWallAction, type WallViewState } from '../model/WallModel';

import { formatWallSkillProgress, formatWallStars } from './WallPresentation';

const { ccclass, property } = _decorator;
const COST_OK = Object.freeze(new Color(255, 255, 255));
const SKILL_DETAIL = Object.freeze(new Color(48, 39, 30));
const COST_SHORT = Object.freeze(new Color(170, 35, 25));

@ccclass('WallPage')
export class WallPage extends PopupBase {
    static prefabPath = 'ui/Wall/WallPage';

    @property(UITransform) viewport: UITransform = null!;
    @property(UITransform) content: UITransform = null!;
    @property(UITransform) yard: UITransform = null!;
    @property(UITransform) lowerPanel: UITransform = null!;
    @property(Node) header: Node = null!;
    @property(Node) previewStage: Node = null!;
    @property(Node) footer: Node = null!;
    @property(Node) detail: Node = null!;
    @property(Label) loading: Label = null!;
    @property(Button) retry: Button = null!;
    @property(Button) back: Button = null!;
    @property(Button) upgradeTab: Button = null!;
    @property(Button) skinTab: Button = null!;
    @property([Sprite]) tabSprites: Sprite[] = [];
    @property([SpriteFrame]) tabFrames: SpriteFrame[] = [];
    @property([SpriteFrame]) wallFrames: SpriteFrame[] = [];
    @property([SpriteFrame]) materialFrames: SpriteFrame[] = [];
    @property([Button]) materials: Button[] = [];
    @property([Sprite]) materialIcons: Sprite[] = [];
    @property([Label]) materialCounts: Label[] = [];
    @property(Label) title: Label = null!;
    @property(Label) subtitle: Label = null!;
    @property(Label) equipped: Label = null!;
    @property(Sprite) wallImage: Sprite = null!;
    @property(RichText) stats: RichText = null!;
    @property(Button) upgrade: Button = null!;
    @property(Sprite) upgradeArt: Sprite = null!;
    @property([SpriteFrame]) actionFrames: SpriteFrame[] = [];
    @property([SpriteFrame]) primaryFrames: SpriteFrame[] = [];
    @property([SpriteFrame]) skillRowFrames: SpriteFrame[] = [];
    @property([Sprite]) skillRowArt: Sprite[] = [];
    @property(Label) upgradeText: Label = null!;
    @property(Label) upgradeCost: Label = null!;
    @property(Sprite) upgradeIcon: Sprite = null!;
    @property(Button) equip: Button = null!;
    @property(Node) skills: Node = null!;
    @property(Label) breakdown: Label = null!;
    @property([Button]) skillButtons: Button[] = [];
    @property([Sprite]) skillActionSprites: Sprite[] = [];
    @property([Label]) skillNames: Label[] = [];
    @property([Label]) skillDetails: Label[] = [];
    @property([Label]) skillActions: Label[] = [];
    @property([Sprite]) skillCostIcons: Sprite[] = [];
    @property([Button]) skinButtons: Button[] = [];
    @property([Label]) skinNames: Label[] = [];
    @property([RichText]) skinStars: RichText[] = [];
    @property([Label]) skinStatuses: Label[] = [];
    @property([Sprite]) skinImages: Sprite[] = [];
    @property([Node]) skinSelections: Node[] = [];
    @property(Node) skins: Node = null!;
    @property([Node]) starPreview: Node[] = [];
    @property(RichText) starNow: RichText = null!;
    @property(RichText) starNext: RichText = null!;

    private sectionLayout: { yardHeight: number; yardY: number; panelHeight: number; panelY: number } | null = null;
    private state: WallViewState | null = null;
    private readonly materialIds: number[] = [];

    protected onInit(): void {
        this.back.node.on(Button.EventType.CLICK, this.closeByButton, this);
        this.retry.node.on(Button.EventType.CLICK, this.onRetry, this);
        this.upgradeTab.node.on(Button.EventType.CLICK, this.onUpgradeTab, this);
        this.skinTab.node.on(Button.EventType.CLICK, this.onSkinTab, this);
        this.upgrade.node.on(Button.EventType.CLICK, this.onUpgrade, this);
        this.equip.node.on(Button.EventType.CLICK, this.onEquip, this);
        for (const button of this.materials) button.node.on(Button.EventType.CLICK, this.onMaterial, this);
        for (const button of this.skillButtons) button.node.on(Button.EventType.CLICK, this.onSkill, this);
        for (const button of this.skinButtons) button.node.on(Button.EventType.CLICK, this.onSkin, this);
        this.sectionLayout = {
            yardHeight: this.yard.height, yardY: this.yard.node.position.y,
            panelHeight: this.lowerPanel.height, panelY: this.lowerPanel.node.position.y,
        };
        this.viewport.node.on(Node.EventType.SIZE_CHANGED, this.fit, this);
        this.fit();
    }

    protected onViewReady(): void {
        this.fit();
    }

    private fit(): void {
        const size = this.viewport.contentSize;
        const art = this.content.contentSize;
        // 弹窗挂载层可能比摄像机可见区域略大，按两者交集排布贴边控件。
        const visible = view.getVisibleSize();
        const width = Math.min(size.width, visible.width);
        const height = Math.min(size.height, visible.height);
        const scale = Math.min(width / art.width, height / art.height);
        const layout = this.sectionLayout;
        if (scale <= 0 || !layout) return;
        this.content.node.setScale(scale, scale, 1);
        const extension = Math.max(0, height / scale - art.height) / 2;
        this.yard.setContentSize(this.yard.width, layout.yardHeight + extension);
        this.yard.node.setPosition(0, layout.yardY + extension / 2, 0);
        this.lowerPanel.setContentSize(this.lowerPanel.width, layout.panelHeight + extension);
        this.lowerPanel.node.setPosition(0, layout.panelY - extension / 2, 0);
        this.header.setPosition(0, extension, 0);
        this.previewStage.setPosition(0, extension / 2, 0);
        this.footer.setPosition(0, -extension, 0);
        this.skills.setPosition(0, -extension / 4, 0);
        this.skins.setPosition(0, -extension / 4, 0);
    }

    render(state: WallViewState | null, pending: boolean): void {
        this.state = state;
        this.detail.active = state !== null;
        this.loading.node.active = state === null;
        this.loading.string = pending ? '城墙加载中…' : '城墙数据加载失败';
        this.retry.node.active = !state && !pending;
        const skin = state?.tab === WallTab.Skin;
        this.tabSprites[0].spriteFrame = this.tabFrames[skin ? 1 : 0];
        this.tabSprites[1].spriteFrame = this.tabFrames[skin ? 3 : 2];
        this.upgradeTab.interactable = !!state && !pending && skin;
        this.skinTab.interactable = !!state && !pending && !skin;
        if (!state) return;
        this.skills.active = !skin;
        this.skins.active = skin;
        this.materialIds.length = 0;
        for (let i = 0; i < this.materials.length; i += 1) {
            const material = state.materials[i];
            this.materials[i].node.active = !!material;
            if (!material) continue;
            this.materialIds[i] = material.id;
            this.materialIcons[i].spriteFrame = this.materialFrame(material.id);
            this.materialCounts[i].string = String(material.count);
        }
        this.title.string = skin ? state.preview.name : '城墙';
        this.subtitle.string = skin ? (state.preview.type ? this.stars(state.preview.star) : '') : `Lv.${state.wall.level}`;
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
        this.upgrade.node.active = !skin || state.preview.type !== 0;
        this.upgrade.interactable = action.enabled && !pending;
        this.upgradeArt.spriteFrame = this.primaryFrames[action.enabled && !pending ? 0 : 1];
        this.upgradeText.string = pending ? '处理中…' : action.text;
        this.upgradeCost.string = this.costLabel(action, true);
        this.upgradeCost.color = action.affordable ? COST_OK : COST_SHORT;
        const cost = action.costs[0];
        this.upgradeIcon.spriteFrame = cost ? this.materialFrame(cost.id) : null;
        if (skin) this.renderSkins(state, pending);
        else this.renderSkills(state, pending);
    }

    private renderSkills(state: WallViewState, pending: boolean): void {
        this.breakdown.string = `基础 ${state.baseHp ?? '—'} · 技能 +${state.skillHp}% · 皮肤 +${state.skinHp}%`;
        for (let i = 0; i < this.skillButtons.length; i += 1) {
            const skill = state.skillRows[i];
            this.skillButtons[i].node.parent.active = !!skill;
            if (!skill) continue;
            this.skillNames[i].string = skill.name;
            this.skillDetails[i].string = formatWallSkillProgress(skill);
            this.skillDetails[i].color = skill.unlocked ? SKILL_DETAIL : COST_SHORT;
            this.skillRowArt[i].spriteFrame = this.skillRowFrames[skill.unlocked ? 0 : 1];
            this.skillButtons[i].interactable = skill.action.enabled && !pending;
            this.skillActionSprites[i].spriteFrame = this.actionFrames[!skill.unlocked ? 2 : skill.action.enabled && !pending ? 0 : 1];
            this.skillActions[i].string = [skill.action.text, this.costLabel(skill.action, false)].filter(Boolean).join('\n');
            this.skillActions[i].color = skill.action.affordable ? COST_OK : COST_SHORT;
            const cost = skill.action.costs[0];
            this.skillCostIcons[i].spriteFrame = cost ? this.materialFrame(cost.id) : null;
        }
    }

    private renderSkins(state: WallViewState, pending: boolean): void {
        for (let i = 0; i < this.skinButtons.length; i += 1) {
            const card = state.cards[i];
            this.skinButtons[i].node.active = !!card;
            if (!card) continue;
            this.skinButtons[i].interactable = !pending;
            this.skinNames[i].string = card.name;
            this.skinStars[i].string = card.type ? formatWallStars(card.star) : '';
            this.skinStatuses[i].string = card.status;
            this.skinImages[i].spriteFrame = this.wallFrames[card.type] ?? this.wallFrames[0];
            this.skinSelections[i].active = card.type === state.preview.type;
        }
        for (const node of this.starPreview) node.active = state.preview.type !== 0;
        this.starNow.string = this.starPreviewText(state.skinNow, '尚未激活');
        this.starNext.string = this.starPreviewText(state.skinNext, '已满星');
    }

    private starPreviewText(row: WallViewState['skinNow'], empty: string): string {
        return row ? `<b><size=28><color=#A16A22>${row.star} 星</color></size><br/>${row.desc} · ${row.desc2}</b>` : empty;
    }

    private stars(value: number): string {
        const count = Math.min(value, 5);
        return '★'.repeat(count) + '☆'.repeat(5 - count);
    }

    private costLabel(action: IWallAction, owned: boolean): string {
        return action.costs.map(cost => owned ? `${cost.number} / ${cost.owned}` : String(cost.number)).join('   ');
    }

    private materialFrame(id: number): SpriteFrame | null {
        const index = [10060, 10061, 10062, 10601, 10602].indexOf(id);
        return this.materialFrames[index] ?? null;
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

    private onUpgrade(): void {
        this.intent({ kind: this.state?.tab === WallTab.Skin ? WallIntent.UpgradeSkin : WallIntent.Upgrade });
    }

    private onEquip(): void {
        this.intent({ kind: WallIntent.Equip });
    }

    private onMaterial(button: Button): void {
        const id = this.materialIds[this.materials.indexOf(button)];
        if (id !== undefined) this.intent({ kind: WallIntent.Item, id });
    }

    private onSkill(button: Button): void {
        const skill = this.state?.skillRows[this.skillButtons.indexOf(button)];
        if (skill) this.intent({ kind: WallIntent.Skill, id: skill.id });
    }

    private onSkin(button: Button): void {
        const card = this.state?.cards[this.skinButtons.indexOf(button)];
        if (card) this.intent({ kind: WallIntent.Preview, id: card.type });
    }

    private intent(intent: WallIntentEvent): void {
        EventMgr.instance.emit(WallEvent.Intent, intent, this);
    }
}