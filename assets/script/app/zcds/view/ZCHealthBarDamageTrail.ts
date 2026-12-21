import { Node, ProgressBar, Sprite, SpriteFrame, UITransform } from 'cc';
import { getSharedWhiteFrame, setSharedWhiteFrame } from '../../common/CommonPrimitiveFrames';
import {
    HEALTH_BAR_DAMAGE_TRAIL_SECONDS,
    healthBarDamageTrailWidth,
} from './ZCGameViewUtil';
import { ZC_EFFECT_COLORS } from './ZCTheme';

const DAMAGE_TRAIL_COLOR = ZC_EFFECT_COLORS.damageTrail;

const DAMAGE_TRAIL_MIN_WIDTH = 0.5;

const DAMAGE_TRAIL_FALLBACK_HEIGHT = 8;

const DAMAGE_TRAIL_NODE_NAME = 'ZCDamageTrail';

export interface ZCHealthBarTrailGeometry {
    parent: Node;
    left: number;
    totalLength: number;
    height: number;
    /** 白条中心的局部 y（多层血条用；缺省 0 = 居中）。*/
    y?: number;
}

export class ZCHealthBarDamageTrail {
    private node: Node | null = null;
    private sprite: Sprite | null = null;
    private transform: UITransform | null = null;

    private lastRatio = Number.NaN;

    private fromRatio = 0;
    private startedAt = Number.NaN;

    static setWhiteSpriteFrame(frame: SpriteFrame | null): void {
        setSharedWhiteFrame(frame);
    }

    reset(): void {
        this.lastRatio = Number.NaN;
        this.fromRatio = 0;
        this.startedAt = Number.NaN;
        this.hide();
    }

    render(bar: ProgressBar | null, progress: number, now: number): boolean {
        return this.renderWithGeometry(ZCHealthBarDamageTrail.geometryOf(bar), progress, now);
    }

    renderWithGeometry(geometry: ZCHealthBarTrailGeometry | null, progress: number, now: number): boolean {
        const previous = this.lastRatio;
        const ratio = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
        this.lastRatio = ratio;

        if (Number.isFinite(previous) && ratio < previous) {
            this.fromRatio = previous;
            this.startedAt = now;
        }
        const elapsed = now - this.startedAt;

        if (!Number.isFinite(elapsed) || elapsed >= HEALTH_BAR_DAMAGE_TRAIL_SECONDS) {
            this.hide();
            return false;
        }
        const totalLength = geometry ? geometry.totalLength : 0;
        const width = healthBarDamageTrailWidth(totalLength, ratio, this.fromRatio, elapsed);
        if (!geometry || width < DAMAGE_TRAIL_MIN_WIDTH) {
            this.hide();
            return false;
        }
        this.draw(geometry, ratio, width);
        return true;
    }

    private draw(geometry: ZCHealthBarTrailGeometry, progress: number, width: number): void {
        const sprite = this.ensureSprite(geometry.parent);
        const node = this.node;
        const transform = this.transform;
        if (!sprite || !node || !transform) return;
        const height = geometry.height > 0 ? geometry.height : DAMAGE_TRAIL_FALLBACK_HEIGHT;
        sprite.enabled = true;
        sprite.color = DAMAGE_TRAIL_COLOR;
        transform.setContentSize(width, height);
        node.setPosition(geometry.left + geometry.totalLength * progress + width / 2, geometry.y ?? 0, 0);
        node.active = true;
    }

    private static geometryOf(bar: ProgressBar | null): ZCHealthBarTrailGeometry | null {
        if (!bar) return null;
        const fillNode = bar.barSprite ? bar.barSprite.node : null;
        const fillTransform = fillNode ? fillNode.getComponent(UITransform) : null;
        const fillHeight = fillTransform && fillTransform.contentSize
            ? fillTransform.contentSize.height : 0;
        return {
            parent: bar.node,
            left: fillNode ? fillNode.position.x : 0,
            totalLength: bar.totalLength,
            height: fillHeight > 0 ? fillHeight : DAMAGE_TRAIL_FALLBACK_HEIGHT,
        };
    }

    private ensureSprite(parent: Node): Sprite | null {
        if (this.node && this.node.isValid === true && this.node.parent === parent) {
            return this.sprite;
        }
        this.node = null;
        this.sprite = null;
        this.transform = null;
        const node = new Node(DAMAGE_TRAIL_NODE_NAME);
        node.layer = parent.layer;
        const transform = node.addComponent(UITransform);
        transform.setContentSize(1, 1);
        const sprite = node.addComponent(Sprite);
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.trim = false;
        sprite.spriteFrame = getSharedWhiteFrame();
        sprite.color = DAMAGE_TRAIL_COLOR;
        node.setParent(parent);

        node.setSiblingIndex(0);
        this.node = node;
        this.sprite = sprite;
        this.transform = transform;
        return sprite;
    }

    private hide(): void {
        const node = this.node;
        const sprite = this.sprite;
        if (!node || !sprite) return;
        if (node.isValid !== true) {
            this.node = null;
            this.sprite = null;
            this.transform = null;
            return;
        }
        sprite.enabled = false;
        node.active = false;
    }
}
