import { Node, Sprite, UITransform, type SpriteFrame } from 'cc';
import type { ZCGameRenderFrame } from '../model/ZCGameRenderFrame';
import type { ZCMatchConfig } from '../model/ZCMatchConfig';
import { buildZCWallPlacements, ZC_WALL_PARTS, type ZCWallGeometry } from './ZCWallGeometry';

const DEFAULT_WALL_SKIN = 0;
/** 散图按 3 倍分辨率绘制，原始尺寸包含以格点或边中点为原点的留白。 */
const WALL_ART_DENSITY = 3;

export class ZCWallRenderer {
    private readonly sprites: Sprite[] = [];
    private readonly completeSkins = new Set<number>();
    private ownerWallIds: ZCMatchConfig['ownerWallIds'];
    private wallRevision = -1;

    constructor(private readonly deps: {
        readonly wallGeometry: ZCWallGeometry;
        readonly wallLayer: Node;
        readonly frames: ReadonlyMap<string, SpriteFrame>;
    }) {
        for (const name of deps.frames.keys()) {
            const id = /^wallSkin_(\d+)_edge_0$/.exec(name);
            if (!id) continue;
            const skin = Number(id[1]);
            if (ZC_WALL_PARTS.every(part => deps.frames.has('wallSkin_' + skin + '_' + part))) this.completeSkins.add(skin);
        }
    }

    setWallSkins(ownerWallIds: ZCMatchConfig['ownerWallIds']): void {
        if (this.ownerWallIds === ownerWallIds) return;
        this.ownerWallIds = ownerWallIds;
        this.invalidate();
    }

    render(frame: ZCGameRenderFrame): void {
        if (this.wallRevision === frame.terrainRevision) return;
        this.wallRevision = frame.terrainRevision;
        const placements = buildZCWallPlacements(frame, this.deps.wallGeometry);
        let used = 0;
        for (const placement of placements) {
            const selected = placement.owner === 'neutral' ? undefined : this.ownerWallIds?.[placement.owner]?.wallSkinId;
            const skin = selected !== undefined && this.completeSkins.has(selected) ? selected : DEFAULT_WALL_SKIN;
            const art = this.deps.frames.get('wallSkin_' + skin + '_' + placement.part);
            if (!art) continue;
            const sprite = this.sprites[used++] ?? this.createSprite();
            sprite.node.setPosition(placement.x, placement.y, 0);
            if (sprite.spriteFrame !== art) {
                sprite.spriteFrame = art;
                sprite.node.getComponent(UITransform).setContentSize(
                    art.originalSize.width / WALL_ART_DENSITY, art.originalSize.height / WALL_ART_DENSITY,
                );
            }
            sprite.enabled = true;
        }
        for (let i = used; i < this.sprites.length; i += 1) this.sprites[i].enabled = false;
    }

    destroy(): void {
        for (const sprite of this.sprites) sprite.node.destroy();
        this.sprites.length = 0;
        this.invalidate();
    }

    invalidate(): void {
        this.wallRevision = -1;
    }

    private createSprite(): Sprite {
        const node = new Node('ZCWallPiece');
        node.layer = this.deps.wallLayer.layer;
        node.addComponent(UITransform);
        this.deps.wallLayer.addChild(node);
        const sprite = node.addComponent(Sprite);
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.trim = false;
        this.sprites.push(sprite);
        return sprite;
    }
}
