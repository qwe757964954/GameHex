import { Node, Sprite, UIOpacity, UITransform, type SpriteFrame } from 'cc';
import {
    TERRITORY_CHARACTER_EMOTE_FRAME_HEIGHT,
    TERRITORY_CHARACTER_EMOTE_FRAME_WIDTH,
    TERRITORY_CHARACTER_EMOTE_GAP_PX,
    TERRITORY_CHARACTER_EMOTE_ICON_SIZE,
    TERRITORY_CHARACTER_EMOTE_ICON_Y,
    TERRITORY_CHARACTER_EMOTE_SECONDS,
    territoryCharacterEmoteAlpha,
    territoryCharacterEmotePick,
    territoryCharacterEmoteScale,
} from '../model/TerritoryCharacterEmote';

export interface IEmoteAnchor {
    readonly x: number;
    readonly y: number;
}

export type EmoteAnchorSource = IEmoteAnchor | (() => IEmoteAnchor | null);

export class TerritoryCharacterEmoteView {
    private frame: SpriteFrame | null = null;
    private readonly icons: SpriteFrame[] = [];
    private root: Node | null = null;
    private frameSprite: Sprite | null = null;
    private iconSprite: Sprite | null = null;
    private opacity: UIOpacity | null = null;
    private elapsed = 0;
    private active = false;
    private follow: (() => IEmoteAnchor | null) | null = null;

    constructor(private readonly parent: Node) {}

    setArt(frame: SpriteFrame | null | undefined, icons: readonly (SpriteFrame | null | undefined)[] | undefined): void {
        this.frame = frame ?? null;
        this.icons.length = 0;
        if (icons) {
            for (let i = 0; i < icons.length; i += 1) {
                const icon = icons[i];
                if (icon) this.icons.push(icon);
            }
        }
        if (this.frame && this.frameSprite) this.frameSprite.spriteFrame = this.frame;
        if (!this.frame || this.icons.length === 0) this.clear();
    }

    get hasActive(): boolean {
        return this.active;
    }

    play(anchor: EmoteAnchorSource, roll: number = Math.random()): boolean {
        if (!this.frame || this.icons.length === 0) return false;
        if (this.parent.isValid === false) return false;
        const point = typeof anchor === 'function' ? anchor() : anchor;
        const follow = typeof anchor === 'function' ? anchor : null;
        if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
        const index = territoryCharacterEmotePick(roll, this.icons.length);
        const icon = index >= 0 ? this.icons[index] : null;
        if (!icon) return false;
        if (!this.ensureNode()) return false;
        const root = this.root;
        const iconSprite = this.iconSprite;
        if (!root || !iconSprite) return false;
        if (iconSprite.spriteFrame !== icon) iconSprite.spriteFrame = icon;
        this.follow = follow;
        this.place(point);
        this.elapsed = 0;
        this.active = true;
        if (!root.active) root.active = true;
        this.apply(0);
        return true;
    }

    step(dt: number): void {
        if (!this.active) return;
        const root = this.root;
        if (!root || root.isValid === false) {
            this.active = false;
            return;
        }
        if (this.follow) {
            const point = this.follow();
            if (point && Number.isFinite(point.x) && Number.isFinite(point.y)) this.place(point);
        }
        this.elapsed += Number.isFinite(dt) && dt > 0 ? dt : 0;
        if (this.elapsed >= TERRITORY_CHARACTER_EMOTE_SECONDS) {
            this.active = false;
            if (root.active) root.active = false;
            return;
        }
        this.apply(this.elapsed);
    }

    clear(): void {
        this.active = false;
        this.elapsed = 0;
        this.follow = null;
        if (this.root?.isValid !== false && this.root?.active) this.root.active = false;
    }

    private place(anchor: IEmoteAnchor): void {
        const root = this.root;
        if (!root || root.isValid === false) return;
        const x = anchor.x;
        const y = anchor.y + TERRITORY_CHARACTER_EMOTE_GAP_PX + TERRITORY_CHARACTER_EMOTE_FRAME_HEIGHT / 2;
        const pos = root.position;
        if (pos && pos.x === x && pos.y === y && pos.z === 0) return;
        root.setPosition(x, y, 0);
    }

    private apply(elapsed: number): void {
        const root = this.root;
        if (!root || root.isValid === false) return;
        const scale = territoryCharacterEmoteScale(elapsed);
        const current = root.scale;
        if (current.x !== scale || current.y !== scale) root.setScale(scale, scale, 1);
        const alpha = Math.round(territoryCharacterEmoteAlpha(elapsed) * 255);
        if (this.opacity && this.opacity.opacity !== alpha) this.opacity.opacity = alpha;
    }

    private ensureNode(): boolean {
        if (this.root && this.root.isValid !== false) return true;
        const parent = this.parent;
        if (!parent) return false;
        const root = new Node('CharacterEmote');
        root.layer = parent.layer;
        root.setParent(parent);
        root.addComponent(UITransform)
            .setContentSize(TERRITORY_CHARACTER_EMOTE_FRAME_WIDTH, TERRITORY_CHARACTER_EMOTE_FRAME_HEIGHT);

        const frameNode = new Node('Frame');
        frameNode.layer = parent.layer;
        frameNode.setParent(root);
        frameNode.addComponent(UITransform)
            .setContentSize(TERRITORY_CHARACTER_EMOTE_FRAME_WIDTH, TERRITORY_CHARACTER_EMOTE_FRAME_HEIGHT);
        const frameSprite = frameNode.addComponent(Sprite);
        frameSprite.trim = false;
        frameSprite.sizeMode = Sprite.SizeMode.CUSTOM;
        frameSprite.type = Sprite.Type.SIMPLE;
        if (this.frame) frameSprite.spriteFrame = this.frame;

        const iconNode = new Node('Icon');
        iconNode.layer = parent.layer;
        iconNode.setParent(root);
        iconNode.addComponent(UITransform)
            .setContentSize(TERRITORY_CHARACTER_EMOTE_ICON_SIZE, TERRITORY_CHARACTER_EMOTE_ICON_SIZE);
        iconNode.setPosition(0, TERRITORY_CHARACTER_EMOTE_ICON_Y, 0);
        const iconSprite = iconNode.addComponent(Sprite);
        iconSprite.trim = false;
        iconSprite.sizeMode = Sprite.SizeMode.CUSTOM;

        const opacity = root.addComponent(UIOpacity);
        root.active = false;
        this.root = root;
        this.frameSprite = frameSprite;
        this.iconSprite = iconSprite;
        this.opacity = opacity;
        return true;
    }
}
