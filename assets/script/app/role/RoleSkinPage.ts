
import { _decorator, Button, Color, instantiate, Label, Layout, Node, RichText, Sprite, SpriteFrame, sp } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { PopupBase } from '../../framework/ui/PopupBase';
import { RoleSkinCard, skinStatus } from './RoleSkinCard';
import { RoleSkinEvent, RoleSkinIntent, type RoleSkinIntentEvent } from './RoleSkinEvents';
import type { RoleSkinState } from './RoleSkinModel';

const { ccclass, property } = _decorator;
const ASSASSIN_MODEL = 'skel/主角皮肤_刺客守护/gjsw';
const KNIGHT_MODEL = 'skel/主角皮肤_重剑守护/jxjysw';
const RIBBON_TEXT = new Color(255, 255, 255);
const RIBBON_OUTLINE_GREEN = new Color(26, 58, 20);
const RIBBON_OUTLINE_GOLD = new Color(102, 58, 14);
const RIBBON_OUTLINE_GREY = new Color(64, 58, 52);

@ccclass('RoleSkinPage')
export class RoleSkinPage extends PopupBase {
    static prefabPath = 'ui/RoleSkin/RoleSkinPage';

    @property(Button) back: Button = null!;
    @property(Button) talent: Button = null!;
    @property(Button) equip: Button = null!;
    @property(Button) retry: Button = null!;
    @property(Label) equipText: Label = null!;
    @property(Label) loading: Label = null!;
    @property(Node) detail: Node = null!;
    @property(Label) count: Label = null!;
    @property(Label) title: Label = null!;
    @property(Sprite) statusBadge: Sprite = null!;
    @property([SpriteFrame]) statusRibbonFrames: SpriteFrame[] = [];
    @property(Label) status: Label = null!;
    @property(Node) stars: Node = null!;
    @property([Sprite]) starSprites: Sprite[] = [];
    @property([SpriteFrame]) starFrames: SpriteFrame[] = [];
    @property(RichText) bonus: RichText = null!;
    @property(Label) attack: Label = null!;
    @property(Label) skill: Label = null!;
    @property(sp.Skeleton) preview: sp.Skeleton = null!;
    @property(Layout) cards: Layout = null!;
    @property(RoleSkinCard) template: RoleSkinCard = null!;
    @property(SpriteFrame) assassin: SpriteFrame = null!;
    @property(SpriteFrame) knight: SpriteFrame = null!;
    @property(SpriteFrame) fallback: SpriteFrame = null!;
    @property(SpriteFrame) defaultSkinIcon: SpriteFrame = null!;

    private readonly tiles: RoleSkinCard[] = [];
    private previewPath = '';

    protected onInit(): void {
        this.back.node.on(Button.EventType.CLICK, this.closeByButton, this);
        this.talent.node.on(Button.EventType.CLICK, this.onTalent, this);
        this.equip.node.on(Button.EventType.CLICK, this.onEquip, this);
        this.retry.node.on(Button.EventType.CLICK, this.onRetry, this);
        this.cards.node.on(RoleSkinCard.Picked, this.onPick, this);
    }

    render(state: RoleSkinState | null, pending: boolean): void {
        const preview = state?.preview;
        this.detail.active = !!preview;
        this.loading.node.active = !preview;
        this.loading.string = pending ? '皮肤加载中…' : state ? '暂无主角皮肤' : '皮肤数据加载失败';
        this.retry.node.active = !state && !pending;
        if (!state || !preview) return;

        this.count.string = `皮肤收集  ${state.owned}/${state.collectible}`;
        this.title.string = preview.name;
        const previewOwned = preview.isDefault || preview.star > 0;
        this.status.string = skinStatus(preview);
        this.status.color = RIBBON_TEXT;
        this.status.outlineColor = preview.equipped
            ? RIBBON_OUTLINE_GREEN
            : previewOwned ? RIBBON_OUTLINE_GOLD : RIBBON_OUTLINE_GREY;
        this.statusBadge.spriteFrame = this.statusRibbonFrames[preview.equipped ? 0 : previewOwned ? 1 : 2] ?? null;
        this.stars.active = !preview.isDefault;
        for (let i = 0; i < this.starSprites.length; i += 1) {
            this.starSprites[i].spriteFrame = this.starFrames[i < preview.star ? 0 : 1] ?? null;
        }
        const attack = `<color=#A5E773>+${state.attackRate}%</color>`;
        const hp = `<color=#A5E773>+${state.hpRate}%</color>`;
        this.bonus.string = `收集加成  │  攻击 ${attack}  生命 ${hp}`;
        this.attack.string = preview.attack;
        this.skill.string = preview.isDefault ? '初始外观' : preview.star ? `等级 Lv.${preview.star}` : '解锁后可用';
        this.equip.node.active = state.canEquip;
        this.equip.interactable = !pending;
        this.equipText.string = pending ? '切换中…' : preview.isDefault ? '恢复默认' : '使用';

        for (let index = 0; index < state.cards.length; index++) {
            const card = state.cards[index];
            let tile = this.tiles[index];
            if (!tile) {
                const node = instantiate(this.template.node);
                tile = node.getComponent(RoleSkinCard);
                node.setParent(this.cards.node);
                this.tiles.push(tile);
            }
            const image = card.isDefault ? this.defaultSkinIcon
                : card.model === ASSASSIN_MODEL ? this.assassin
                    : card.model === KNIGHT_MODEL ? this.knight : this.fallback;
            tile.render(card, image, card.id === preview.id, pending);
            tile.node.active = true;
        }
        for (let index = state.cards.length; index < this.tiles.length; index++) this.tiles[index].node.active = false;
        this.cards.updateLayout();
        if (this.previewPath !== preview.model) void this.showPreview(preview.model);
    }

    private async showPreview(path: string): Promise<void> {
        this.previewPath = path;
        const scope = this.resourceScope;
        this.preview.node.active = false;
        try {
            const art = await this.assets.load(path, sp.SkeletonData);
            if (!this.isValid || scope.disposed || this.previewPath !== path) return;
            this.preview.skeletonData = art;
            this.preview.node.active = true;
            this.preview.setAnimation(0, 'idle', true);
        } catch (error) {
            if (!scope.disposed && this.previewPath === path) {
                this.previewPath = '';
                console.warn('[RoleSkinPage] preview', path, error);
            }
        }
    }

    private onPick(id: number): void {
        this.intent({ kind: RoleSkinIntent.Preview, id });
    }

    private onTalent(): void {
        this.intent({ kind: RoleSkinIntent.Talent });
    }

    private onEquip(): void {
        this.intent({ kind: RoleSkinIntent.Equip });
    }

    private onRetry(): void {
        this.intent({ kind: RoleSkinIntent.Retry });
    }

    private intent(intent: RoleSkinIntentEvent): void {
        EventMgr.instance.emit(RoleSkinEvent.Intent, intent);
    }
}
