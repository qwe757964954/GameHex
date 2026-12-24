import { Sprite, UITransform, type SpriteFrame } from 'cc';

import { loadStoreIcon } from './StoreArt';

export interface IStoreIconFitBox {
    readonly width: number;
    readonly height: number;
}

const spriteLoadSeq = new WeakMap<Sprite, number>();

export function applyStoreIcon(
    sprite: Sprite,
    artPath: string,
    requester: { readonly isValid: boolean },
    fitBox?: IStoreIconFitBox,
): void {
    const seq = (spriteLoadSeq.get(sprite) ?? 0) + 1;
    spriteLoadSeq.set(sprite, seq);
    void loadStoreIcon(artPath).then((frame) => {
        if (!frame) return;
        if (!requester.isValid || !sprite.isValid) return;
        if (spriteLoadSeq.get(sprite) !== seq) return;
        sprite.spriteFrame = frame;
        if (fitBox) fitIconIntoBox(sprite, frame, fitBox);
    });
}

function fitIconIntoBox(sprite: Sprite, frame: SpriteFrame, box: IStoreIconFitBox): void {
    if (box.width <= 0 || box.height <= 0) return;
    const size = frame.originalSize;
    if (size.width <= 0 || size.height <= 0) return;
    const transform = sprite.getComponent(UITransform);
    if (!transform) return;
    const scale = Math.min(box.width / size.width, box.height / size.height);
    transform.setContentSize(size.width * scale, size.height * scale);
}
