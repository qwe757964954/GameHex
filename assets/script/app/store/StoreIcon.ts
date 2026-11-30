import { Sprite } from 'cc';

import { loadStoreIcon } from './StoreArt';

/** 异步把商城图写进 Sprite；请求方或 Sprite 已销毁时丢弃结果（`await` 之后必须复查）。 */
export function applyStoreIcon(sprite: Sprite, artPath: string, requester: { readonly isValid: boolean }): void {
    void loadStoreIcon(artPath).then((frame) => {
        if (!frame) return;
        if (!requester.isValid || !sprite.isValid) return;
        sprite.spriteFrame = frame;
    });
}
