import { _decorator, Color, Component, easing, game, Label, Node, Sprite, SpriteFrame, UITransform, Vec3 } from 'cc';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { ARTIFACT_ART_ROOT, MATCH_ART_ROOT, MATCH_SEARCH_BARS, MATCH_SLOT_BARS, MATCH_SLOT_PILLS, MATCH_SLOT_TINTS } from '../ArtPaths';
import type { IIconLoader } from '../common/SpriteFrameCache';
import { MatchCardSlot } from './MatchCardSlot';
import { MATCH_REVEAL_POP_SCALE, MATCH_REVEAL_POP_SECONDS } from './MatchReveal';
import { normalizeMatchSlotIndex } from './MatchSlots';
import { MATCH_CARD_SLOTS, type MatchCardData, type MatchPlayerData } from './MatchTypes';

const { ccclass, property } = _decorator;

const SEARCH_ORBIT_RADIUS = 28;

const SEARCH_ORBIT_SECONDS_PER_TURN = 1.9;

const SEARCH_ORBIT_SPEED = (Math.PI * 2) / SEARCH_ORBIT_SECONDS_PER_TURN;

const MATCH_BAR_WIDTH = 638;
const MATCH_BAR_HEIGHT = 205;
const MATCH_SEARCH_BAR_HEIGHT = 147;

export function matchPlayerPopScale(elapsed: number): number {
    if (!Number.isFinite(elapsed) || elapsed <= 0) return MATCH_REVEAL_POP_SCALE;
    if (elapsed >= MATCH_REVEAL_POP_SECONDS) return 1;
    const k = elapsed / MATCH_REVEAL_POP_SECONDS;
    return MATCH_REVEAL_POP_SCALE + (1 - MATCH_REVEAL_POP_SCALE) * easing.backOut(k);
}

@ccclass('MatchPlayerItem')
export class MatchPlayerItem extends Component {
    @property({ type: Node, tooltip: 'Content：数据展示容器；匹配中整体隐藏' })
    contentRoot: Node = null!;

    @property({ type: Sprite, tooltip: 'SearchIcon：匹配中显示的放大镜' })
    searchIcon: Sprite = null!;

    @property({ type: Sprite, tooltip: 'SearchAvatar：匹配中的空头像盘（按槽位染色）' })
    searchAvatar: Sprite = null!;

    @property({ type: Sprite, tooltip: 'Bar：条底图，由 applySlot() 按槽位换色' })
    barFrame: Sprite = null!;

    @property({ type: Sprite, tooltip: 'Avatar：玩家头像' })
    avatar: Sprite = null!;

    @property(Sprite)
    artifactIcon: Sprite = null!;

    @property({ type: Sprite, tooltip: 'PowerBg：战力数值底（frame_01..04）' })
    powerBg: Sprite = null!;

    @property({ type: Sprite, tooltip: 'TrophyBg：奖杯数值底（frame_01..04）' })
    trophyBg: Sprite = null!;

    @property({ type: Label, tooltip: 'PlayerNameLabel：昵称' })
    nameLabel: Label = null!;

    @property({ type: Label, tooltip: 'PowerValueLabel：战力数值' })
    powerValueLabel: Label = null!;

    @property({ type: Label, tooltip: 'TrophyLabel：奖杯数量' })
    trophyLabel: Label = null!;

    @property(VirtualScrollView)
    private cardList: VirtualScrollView = null!;

    private cards: readonly MatchCardData[] = [];
    private loader: IIconLoader = null!;
    private contentRevision = 0;
    private slotRevision = 0;
    private readonly searchOrbitCenter = new Vec3();
    private normalBarFrame: SpriteFrame | null = null;
    private searchBarSpriteFrame: SpriteFrame | null = null;

    private searchOrbitStartedAt = 0;

    private isSearching = false;
    private popStartedAt = 0;
    private popping = false;

    initialize(loader: IIconLoader): void {
        this.loader = loader;
    }

    protected onLoad(): void {
        this.searchOrbitCenter.set(this.searchIcon.node.position);
        this.cardList.renderItemFn = (node, index) => {
            void node.getComponent(MatchCardSlot).render(this.cards[index], this.loader);
        };
    }

    protected onDestroy(): void {
        this.popping = false;
    }

    async applySlot(slot: number): Promise<void> {
        const revision = ++this.slotRevision;
        const slotIndex = normalizeMatchSlotIndex(slot);
        const load = this.loader;
        const [bar, pill, searchBar] = await Promise.all([
            load(MATCH_SLOT_BARS[slotIndex], MATCH_ART_ROOT),
            load(MATCH_SLOT_PILLS[slotIndex], MATCH_ART_ROOT),
            load(MATCH_SEARCH_BARS[slotIndex], MATCH_ART_ROOT),
        ]);
        if (!this.isValid || revision !== this.slotRevision) return;
        if (bar) this.normalBarFrame = bar;
        if (searchBar) this.searchBarSpriteFrame = searchBar;
        this.applyBarFrame();
        if (pill) {
            this.powerBg.spriteFrame = pill;
            this.trophyBg.spriteFrame = pill;
        }
        const tint = MATCH_SLOT_TINTS[slotIndex];
        this.searchAvatar.color = new Color(tint[0], tint[1], tint[2], 255);
    }

    update(): void {
        const now = this.frameSeconds();
        if (this.isSearching) this.applySearchOrbit(now);
        if (!this.popping) return;
        const elapsed = now - this.popStartedAt;
        if (elapsed >= MATCH_REVEAL_POP_SECONDS) {
            this.popping = false;
            this.node.setScale(1, 1, 1);
            return;
        }
        const scale = matchPlayerPopScale(elapsed);
        this.node.setScale(scale, scale, 1);
    }

    private frameSeconds(): number {
        return game.totalTime / 1000;
    }

    private applySearchOrbit(now: number): void {
        const center = this.searchOrbitCenter;
        const angle = (now - this.searchOrbitStartedAt) * SEARCH_ORBIT_SPEED;
        this.searchIcon.node.setPosition(
            center.x + Math.cos(angle) * SEARCH_ORBIT_RADIUS,
            center.y + Math.sin(angle) * SEARCH_ORBIT_RADIUS,
            center.z,
        );
    }

    async refresh(data: MatchPlayerData): Promise<void> {
        this.nameLabel.string = data.name;
        this.trophyLabel.string = String(Math.max(0, Math.floor(data.trophy)));
        this.powerValueLabel.string = String(Math.max(0, Math.floor(data.power)));

        this.cards = data.cards;
        this.cardList.refreshList(Math.min(this.cards.length, MATCH_CARD_SLOTS));

        const revision = ++this.contentRevision;
        this.artifactIcon.node.active = false;
        this.artifactIcon.spriteFrame = null;
        const [avatarFrame, artifactFrame] = await Promise.all([
            this.loader(data.avatarIcon, data.avatarRoot || MATCH_ART_ROOT),
            data.artifactIcon ? this.loader(data.artifactIcon, ARTIFACT_ART_ROOT) : null,
        ]);
        if (!this.isValid || revision !== this.contentRevision) return;
        if (avatarFrame) this.avatar.spriteFrame = avatarFrame;
        this.artifactIcon.spriteFrame = artifactFrame;
        this.artifactIcon.node.active = artifactFrame !== null;
    }

    clear(): void {
        this.contentRevision++;
        this.artifactIcon.node.active = false;
        this.artifactIcon.spriteFrame = null;
        this.nameLabel.string = '';
        this.trophyLabel.string = '0';
        this.powerValueLabel.string = '0';
        this.cards = [];
        this.cardList.refreshList(0);
        this.cardList.scrollToTop();
    }

    setSearching(isSearching: boolean): void {
        if (this.isSearching === isSearching) return;
        this.isSearching = isSearching;
        this.applyBarFrame();
        this.searchIcon.node.active = isSearching;
        this.searchAvatar.node.active = isSearching;
        this.contentRoot.active = !isSearching;
        if (isSearching) {
            this.searchOrbitStartedAt = this.frameSeconds();
            this.applySearchOrbit(this.searchOrbitStartedAt);
        } else {
            this.searchIcon.node.setPosition(this.searchOrbitCenter);
        }
    }

    private applyBarFrame(): void {
        const useSearchBar = this.isSearching && this.searchBarSpriteFrame !== null;
        const frame = this.isSearching
            ? (this.searchBarSpriteFrame || this.normalBarFrame)
            : this.normalBarFrame;
        if (frame) this.barFrame.spriteFrame = frame;
        const barTransform = this.barFrame.node.getComponent(UITransform);
        if (barTransform) {
            barTransform.setContentSize(MATCH_BAR_WIDTH, useSearchBar ? MATCH_SEARCH_BAR_HEIGHT : MATCH_BAR_HEIGHT);
        }
    }

    popIn(): void {
        const node = this.node;
        if (!node.isValid) return;
        this.popping = true;
        this.popStartedAt = this.frameSeconds();
        node.setScale(MATCH_REVEAL_POP_SCALE, MATCH_REVEAL_POP_SCALE, 1);
    }
}
