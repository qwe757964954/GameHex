import { _decorator, Node, Sprite, SpriteFrame } from 'cc';
import { PopupBase } from '../../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../../vscrollview/VScrollView';
import { GAME_RANK_ART_ROOT } from '../../ArtPaths';
import { HeadArt } from '../../HeadArt';
import { ZCDC_LOG_WARNINGS } from '../ZCDCLogSwitch';
import { createIconLoader } from '../../common/SpriteFrameCache';
import type { ResourceScope } from '../../../core/asset/ResourceScope';
import type { IRankSeat, RankSeatProfiles } from '../model/ZCRankBoard';
import { ZCGameRankRow, type IRankRowFrames } from './ZCGameRankRow';

const { ccclass, property } = _decorator;

export interface IZCRankBoardParams {

    readonly seats: readonly IRankSeat[];

    readonly profiles: RankSeatProfiles;
}

@ccclass('ZCGameRankBoard')
export class ZCGameRankBoard extends PopupBase {
    static prefabPath = 'ui/ZCGameRankBoard';

    @property({ type: VirtualScrollView, tooltip: 'List：排行虚拟列表（纵向）' })
    list: VirtualScrollView = null!;

    @property({ type: Node, tooltip: 'CloseBtn：关闭按钮（**设计稿没有，留空**；本弹窗靠点空白关闭）' })
    closeBtn: Node | null = null;

    private seats: readonly IRankSeat[] = [];

    private frames: IRankRowFrames | null = null;
    protected onInit(): void {

        this.closeBtn?.on('click', this._onClose, this);

        this.list.renderItemFn = this._renderRow;
    }

    protected async onOpen(userData?: IZCRankBoardParams): Promise<void> {
        const seats = userData ? userData.seats : [];
        const scope = this.resourceScope;
        this.seats = seats;
        const content = await this.loadFrames(scope, seats);
        if (!this.isValid || scope.disposed || !content) return;
        this.frames = content.frames;
        if (content.bg) this.setSprite('Panel/Bg', content.bg);
        if (content.title) this.setSprite('Panel/Title', content.title);
    }

    protected onViewReady(): void {
        this.list.setTotalCount(this.seats.length);
        this.list.scrollToTop(false);
    }

    private async loadFrames(scope: ResourceScope, seats: readonly IRankSeat[]): Promise<{
        frames: IRankRowFrames; bg: SpriteFrame | null; title: SpriteFrame | null;
    } | null> {

        const loadIcon = createIconLoader(this.assets, scope);
        const configs = this.configs;
        const [listFirst, listNormal, badge1, badge2, badge3, tile, countNormal, countPlaying, bg, title] =
            await Promise.all([
                'phb_list_01', 'phb_list_02', 'icon_01', 'icon_02', 'icon_03',
                'icon_tile', 'di_01', 'di_02', 'bg_01', 'title',
            ].map(name => loadIcon(name, GAME_RANK_ART_ROOT)));
        if (!this.isValid || scope.disposed) return null;

        const head: Record<string, SpriteFrame> = {};
        const keys = Array.from(new Set(seats.map(seat => seat.headKey).filter(Boolean)));
        if (keys.length) {
            const resolver = await HeadArt.loadHeadArtResolver(configs);
            if (!this.isValid || scope.disposed) return null;
            const portraits = await Promise.all(keys.map(key => HeadArt.loadHeadFrame(key, loadIcon, resolver)));
            if (!this.isValid || scope.disposed) return null;
            keys.forEach((key, index) => { if (portraits[index]) head[key] = portraits[index]; });
        }
        return {
            bg, title,
            frames: {
                rowBg: { first: listFirst, normal: listNormal },
                rankBadge: { 1: badge1, 2: badge2, 3: badge3 },
                head, tileIcon: tile, countBg: { normal: countNormal, playing: countPlaying },
            },
        };
    }

    protected onClose(): void {
        this.frames = null;
        this.seats = [];
    }

    private setSprite(relativePath: string, frame: SpriteFrame): void {
        const child = this.node.getChildByPath(relativePath);
        const sprite = child ? child.getComponent(Sprite) : null;
        if (!sprite) {
            if (ZCDC_LOG_WARNINGS) console.warn(`[ZCGameRankBoard] prefab 缺少节点 ${relativePath}`);
            return;
        }
        sprite.spriteFrame = frame;
    }

    private _onClose(): void {
        this.closeByButton();
    }

    private readonly _renderRow = (node: Node, index: number): void => {
        const seat = this.seats[index];
        const row = node.getComponent(ZCGameRankRow);
        if (!seat || !row || !this.frames) return;
        row.render(seat, this.frames);
    };
}
