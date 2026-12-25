import type { SpriteFrame } from 'cc';
import { HEAD_ART_ROOT } from './ArtPaths';
import { createSessionSpriteFrameCache } from './common/SpriteFrameCache';
import type { ConfigService } from '../core/config/ConfigService';
import { RefUtil } from '../framework/ref/RefUtil';
import {
    EMPTY_HEAD_ART, HeadArtResolver, HeadRow, HeadSpriteLoader, IconArtResolver, IconRow,
    createHeadArtResolver, createIconArtResolver, loadHeadById, loadIconByKey,
} from './HeadArtModel';
import { HEAD_TABLE, ICON_TABLE } from '../core/config/TableNames';

interface HeadArtTables {
    readonly head: HeadArtResolver;
    readonly icon: IconArtResolver;
}

export class HeadArt {
    private static readonly TABLES = [HEAD_TABLE, ICON_TABLE] as const;
    private static readonly spriteCache = createSessionSpriteFrameCache('HeadArt');
    private static tableTask: Promise<HeadArtTables> | null = null;
    private static tableRevision = 0;

    static loadHeadSprite(name: string, root: string = HEAD_ART_ROOT): Promise<SpriteFrame | null> {
        return HeadArt.spriteCache.loadNamed(name, root);
    }

    static async loadHeadFrame(
        avatarId: string,
        loader: HeadSpriteLoader = HeadArt.loadHeadSprite,
        resolver?: HeadArtResolver | null,
    ): Promise<SpriteFrame | null> {
        const table = resolver ?? (await HeadArt.loadHeadArtResolver());
        try {
            return await loadHeadById(avatarId, table, loader);
        } catch (error) {
            console.warn(`[HeadArt] 头像加载异常：${avatarId}`, error);
            return null;
        }
    }

    static async loadHeadIconFrame(
        iconKey: string,
        loader: HeadSpriteLoader = HeadArt.loadHeadSprite,
        resolver?: IconArtResolver | null,
    ): Promise<SpriteFrame | null> {
        if (!iconKey) return null;
        const table = resolver ?? (await HeadArt.loadIconArtResolver());
        try {
            return await loadIconByKey(iconKey, table, loader);
        } catch (error) {
            console.warn(`[HeadArt] 图标加载异常：${iconKey}`, error);
            return null;
        }
    }

    static async loadHeadArtResolver(configs?: ConfigService): Promise<HeadArtResolver> {
        return (await HeadArt.loadHeadArtTables(configs)).head;
    }

    static async loadIconArtResolver(configs?: ConfigService): Promise<IconArtResolver> {
        return (await HeadArt.loadHeadArtTables(configs)).icon;
    }

    private static loadHeadArtTables(configs?: ConfigService): Promise<HeadArtTables> {
        if (!HeadArt.tableTask) {
            const revision = ++HeadArt.tableRevision;
            HeadArt.tableTask = Promise.resolve().then(() => HeadArt.readHeadArtTables(configs, revision));
        }
        return HeadArt.tableTask;
    }

    private static async readHeadArtTables(
        configs: ConfigService | undefined,
        revision: number,
    ): Promise<HeadArtTables> {
        try {
            const [headRows, iconRows] = configs
                ? await Promise.all(HeadArt.TABLES.map((name) => configs.getTable(name)))
                : await Promise.all(HeadArt.TABLES.map((name) => RefUtil.instance.getRefAllAsync(name)));
            if (headRows == null || iconRows == null) {
                if (HeadArt.tableRevision === revision) HeadArt.tableTask = null;
                console.error('[HeadArt] head/icon 表数据缺失，头像退回占位图');
                return { head: EMPTY_HEAD_ART, icon: createIconArtResolver(null) };
            }
            const icon = createIconArtResolver(iconRows as IconRow[]);
            return {
                head: createHeadArtResolver(headRows as HeadRow[], icon),
                icon,
            };
        } catch (error) {
            if (HeadArt.tableRevision === revision) HeadArt.tableTask = null;
            console.error('[HeadArt] head/icon 表读取失败，头像退回占位图', error);
            return { head: EMPTY_HEAD_ART, icon: createIconArtResolver(null) };
        }
    }

    static releaseSessionArt(): void {
        HeadArt.tableRevision++;
        HeadArt.tableTask = null;
        HeadArt.spriteCache.clear();
    }

    static resetCacheForTest(): void {
        HeadArt.releaseSessionArt();
    }
}
