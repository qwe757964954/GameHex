import type { ConfigService } from '../../../core/config/ConfigService';
import { BIGMAP_TABLE, attachBigMapResourceItemIcons, parseBigMapConfig, type BigMapRawTables } from '../model/BigMapConfig';
import { applyBigMapScheduleOverrides } from '../model/BigMapCitySchedule';
import type { IBigMapConfig } from '../model/BigMapTypes';

import { GAME_CONFIG_TABLE, ITEM_TABLE } from '../../../core/config/TableNames';

export async function loadBigMapConfig(config: ConfigService): Promise<IBigMapConfig> {
    const tables: Record<string, unknown> = {};
    const names = Object.values(BIGMAP_TABLE);
    const rowsList = await Promise.all(names.map((name) => config.getTable(name)));
    names.forEach((name, index) => { tables[name] = rowsList[index]; });
    const parsed = await applyScheduleOverrides(config, parseBigMapConfig(tables as BigMapRawTables, { citySource: 'camp' }));

    return attachBigMapResourceItemIcons(parsed, await readItemRows(config, parsed));
}

async function applyScheduleOverrides(config: ConfigService, parsed: IBigMapConfig): Promise<IBigMapConfig> {
    let rows: readonly unknown[];
    try {
        rows = await config.getTable(GAME_CONFIG_TABLE);
    } catch (error) {
        console.warn('[BigMapConfigLoader] gameConfig 读取失败，攻城时点退回 bigmapSchedule 表值', error);
        return parsed;
    }
    const schedule = applyBigMapScheduleOverrides(parsed.schedule, rows);
    return schedule === parsed.schedule ? parsed : { ...parsed, schedule };
}

async function readItemRows(config: ConfigService, parsed: IBigMapConfig): Promise<readonly unknown[]> {
    const usesItem = Array.from(parsed.resources.values()).some((res) => res.itemId > 0);
    if (!usesItem) return [];
    try {
        return await config.getTable(ITEM_TABLE);
    } catch (error) {
        console.warn('[BigMapConfigLoader] 背包道具表读取失败，资源图标退回概念图', error);
        return [];
    }
}
