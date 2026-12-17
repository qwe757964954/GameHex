import { Graphics, Node, ProgressBar, UITransform } from 'cc';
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
    readonly parent: Node;
    readonly left: number;
    readonly totalLength: number;
    readonly height: number;
}

export class ZCHealthBarDamageTrail {
    private node: Node | null = null;
    private graphics: Graphics | null = null;

    private lastRatio = Number.NaN;

    private fromRatio = 0;
    private startedAt = Number.NaN;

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
        const graphics = this.ensureGraphics(geometry.parent);
        const node = this.node;
        if (!graphics || !node) return;
        const height = geometry.height > 0 ? geometry.height : DAMAGE_TRAIL_FALLBACK_HEIGHT;
        graphics.enabled = true;
        graphics.clear();
        graphics.fillColor = DAMAGE_TRAIL_COLOR;
        graphics.rect(geometry.left + geometry.totalLength * progress, -height / 2, width, height);
        graphics.fill();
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

    private ensureGraphics(parent: Node): Graphics | null {
        if (this.node && this.node.isValid === true && this.node.parent === parent) {
            return this.graphics;
        }
        this.node = null;
        this.graphics = null;
        const node = new Node(DAMAGE_TRAIL_NODE_NAME);
        node.layer = parent.layer;
        node.addComponent(UITransform).setContentSize(1, 1);
        const graphics = node.addComponent(Graphics);
        node.setParent(parent);

        node.setSiblingIndex(0);
        this.node = node;
        this.graphics = graphics;
        return graphics;
    }

    private hide(): void {
        const node = this.node;
        const graphics = this.graphics;
        if (!node || !graphics) return;
        if (node.isValid !== true) {
            this.node = null;
            this.graphics = null;
            return;
        }
        if (!node.active && graphics.enabled === false) return;
        graphics.clear();
        graphics.enabled = false;
        node.active = false;
    }
}
