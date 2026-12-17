import { Color, instantiate, Label, Node, Prefab, sp, Sprite, UITransform, type SpriteFrame } from 'cc';
import {
    zcSkillAnnounceAnimationOf,
    zcSkillAnnounceArtWidth,
    zcSkillAnnounceGlowScale,
    zcSkillAnnounceOpacity,
    zcSkillAnnouncePopScale,
    ZC_SKILL_ANNOUNCE_ART_HEIGHT,
} from './ZCSkillAnnounceStyle';
import { ZCSkillAnnounceView } from './ZCSkillAnnounceView';

export interface IZCSkillAnnounceNode {
    readonly cardId: string;
    readonly root: Node;
    readonly head: Sprite;
    readonly label: Label;
    readonly spine: sp.Skeleton | null;
    readonly headHeight: number;
    lastScale: number;
    lastAlpha: number;
}

function applyLayerRecursive(node: Node, layer: number): void {
    node.layer = layer;
    for (const child of node.children) {
        applyLayerRecursive(child, layer);
    }
}

function applyHeadFrame(node: IZCSkillAnnounceNode, frame: SpriteFrame | null): void {
    const artWidth = zcSkillAnnounceArtWidth(frame, node.headHeight);
    node.head.spriteFrame = frame;
    const headTransform = node.head.getComponent(UITransform);
    if (headTransform) headTransform.setContentSize(artWidth, node.headHeight);
    const rootTransform = node.root.getComponent(UITransform);
    if (rootTransform) rootTransform.setContentSize(Math.max(artWidth, 1), rootTransform.height);
}

export function createZCSkillAnnounceNode(
    prefab: Prefab,
    cardId: string,
    skillName: string,
    frame: SpriteFrame | null,
    layer: number,
): IZCSkillAnnounceNode {
    const root = instantiate(prefab);
    applyLayerRecursive(root, layer);

    const view = root.getComponent(ZCSkillAnnounceView);
    const head = view.headSprite;
    const label = view.nameLabel;
    const spine = view.glowSpine;
    const headTransform = head.getComponent(UITransform);
    const headHeight = headTransform && headTransform.height > 0
        ? headTransform.height
        : ZC_SKILL_ANNOUNCE_ART_HEIGHT;

    label.string = skillName;
    if (spine && spine.skeletonData) {
        const glowScale = zcSkillAnnounceGlowScale(spine.skeletonData, headHeight);
        spine.node.setScale(glowScale, glowScale, 1);
        const animationName = zcSkillAnnounceAnimationOf(spine.skeletonData);
        if (animationName) spine.setAnimation(0, animationName, spine.loop);
    }

    const node: IZCSkillAnnounceNode = {
        cardId,
        root,
        head,
        label,
        spine,
        headHeight,
        lastScale: -1,
        lastAlpha: -1,
    };
    applyHeadFrame(node, frame);
    return node;
}

export function refreshZCSkillAnnounceFrame(
    node: IZCSkillAnnounceNode,
    frame: SpriteFrame | null,
): void {
    if (!frame || !node.root.isValid || node.head.spriteFrame === frame) return;
    applyHeadFrame(node, frame);
}

export function renderZCSkillAnnounce(
    node: IZCSkillAnnounceNode,
    progress: number,
    alphaScratch: Color,
): void {
    const scale = zcSkillAnnouncePopScale(progress);
    if (node.lastScale !== scale) {
        node.lastScale = scale;
        node.root.setScale(scale, scale, 1);
    }
    const alpha = Math.round(255 * zcSkillAnnounceOpacity(progress));
    if (node.lastAlpha !== alpha) {
        node.lastAlpha = alpha;
        alphaScratch.a = alpha;
        node.head.color = alphaScratch;
        node.label.color = alphaScratch;
        if (node.spine) node.spine.color = alphaScratch;
    }
}
