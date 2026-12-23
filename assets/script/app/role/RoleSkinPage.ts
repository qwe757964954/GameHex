import { _decorator, Button, instantiate, Label, Layout, Node, sp, Sprite, SpriteFrame } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { PopupBase } from '../../framework/ui/PopupBase';
import { RoleSkinCard } from './RoleSkinCard';
import { RoleSkinEvent, RoleSkinIntent, type RoleSkinIntentEvent } from './RoleSkinEvents';
import { ROLE_SKIN_RARITY_LABELS, type RoleSkinState } from './RoleSkinModel';
import { ROLE_SKIN_THEME_COLORS } from './RoleTheme';

const { ccclass, property } = _decorator;
const ASSASSIN_MODEL = 'skel/主角皮肤_刺客守护/gjsw';
const KNIGHT_MODEL = 'skel/主角皮肤_重剑守护/jxjysw';
const ACTION_CHECK_X = 22;

@ccclass('RoleSkinPage')
export class RoleSkinPage extends PopupBase {
    static prefabPath = 'ui/RoleSkin/RoleSkinPage';

    @property(Button) back: Button = null!;
    @property(Button) talent: Button = null!;
    @property(Button) equip: Button = null!;
    @property(Button) retry: Button = null!;
    @property(Button) prevSkin: Button = null!;
    @property(Button) nextSkin: Button = null!;
    @property(Label) equipText: Label = null!;
    @property(Label) loading: Label = null!;
    @property(Node) detail: Node = null!;
    @property(Label) count: Label = null!;
    @property(Label) bonus: Label = null!;
    @property(Label) title: Label = null!;
    @property(Label) rarity: Label = null!;
    @property(Label) attack: Label = null!;
    @property(Sprite) equipGreen: Sprite = null!;
    @property(Sprite) equipYellow: Sprite = null!;
    @property(Node) equipCheck: Node = null!;
    @property(sp.Skeleton) preview: sp.Skeleton = null!;
    @property(Layout) cards: Layout = null!;
    @property(RoleSkinCard) template: RoleSkinCard = null!;
    @property(SpriteFrame) assassin: SpriteFrame = null!;
    @property(SpriteFrame) knight: SpriteFrame = null!;
    @property(SpriteFrame) fallback: SpriteFrame = null!;
    @property(SpriteFrame) defaultSkinIcon: SpriteFrame = null!;

    private readonly tiles: RoleSkinCard[] = [];
    private previewPath = '';
    private skinState: RoleSkinState | null = null;

    protected onInit(): void {
        this.back.node.on(Button.EventType.CLICK, this.closeByButton, this);
        this.talent.node.on(Button.EventType.CLICK, this.onTalent, this);
        this.equip.node.on(Button.EventType.CLICK, this.onEquip, this);
        this.retry.node.on(Button.EventType.CLICK, this.onRetry, this);
        this.prevSkin.node.on(Button.EventType.CLICK, this.onPrevSkin, this);
        this.nextSkin.node.on(Button.EventType.CLICK, this.onNextSkin, this);
        this.cards.node.on(RoleSkinCard.Picked, this.onPick, this);
    }

    render(state: RoleSkinState | null, pending: boolean): void {
        this.skinState = state;
        const preview = state?.preview;
        this.detail.active = !!preview;
        this.loading.node.active = !preview;
        this.loading.string = pending ? '皮肤加载中…' : state ? '暂无主角皮肤' : '皮肤数据加载失败';
        this.retry.node.active = !state && !pending;
        const canStep = !!state && state.cards.length > 1;
        this.prevSkin.node.active = canStep;
        this.nextSkin.node.active = canStep;
        this.prevSkin.interactable = !pending;
        this.nextSkin.interactable = !pending;
        if (!state || !preview) return;

        const theme = ROLE_SKIN_THEME_COLORS;
        this.count.string = `收集 ${state.owned}/${state.collectible}`;
        this.bonus.string = `攻+${state.attackRate}%  血+${state.hpRate}%`;
        this.title.string = preview.name;
        this.rarity.string = ROLE_SKIN_RARITY_LABELS[preview.rarity];
        this.attack.string = preview.attack;
        const equipped = preview.equipped;
        this.equipGreen.node.active = equipped;
        this.equipYellow.node.active = !equipped;
        this.equipCheck.active = equipped;
        this.equipText.string = pending ? '切换中…'
            : equipped ? '使用中'
                : !preview.owned ? '未解锁'
                    : preview.isDefault ? '恢复默认' : '使用';
        this.equipText.color = theme.white;
        this.equipText.outlineColor = equipped ? theme.actionOutlineEquipped : theme.actionOutlineIdle;
        this.equipText.node.setPosition(equipped ? ACTION_CHECK_X : 0, this.equipText.node.position.y, 0);
        const available = !pending && state.canEquip;
        this.equipYellow.color = available ? theme.white : theme.actionDisabledTint;
        this.equip.interactable = available;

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

    private onPrevSkin(): void {
        this.stepPreview(-1);
    }

    private onNextSkin(): void {
        this.stepPreview(1);
    }

    private stepPreview(step: number): void {
        const state = this.skinState;
        if (!state || !state.preview || state.cards.length < 2) return;
        const previewId = state.preview.id;
        const index = state.cards.findIndex(card => card.id === previewId);
        const target = state.cards[(index + step + state.cards.length) % state.cards.length];
        this.intent({ kind: RoleSkinIntent.Preview, id: target.id });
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