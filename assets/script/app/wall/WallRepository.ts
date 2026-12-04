import type { ConfigService } from '../../core/config/ConfigService';
import type { IWallTables } from './model/WallModel';

export async function loadTables(configs: ConfigService): Promise<IWallTables> {
    const [levels, skills, skins, modifiers] = await Promise.all([
        configs.getTable<IWallTables['levels'][number]>('pvpWall'),
        configs.getTable<IWallTables['skills'][number]>('pvpWallSkillLevel'),
        configs.getTable<IWallTables['skins'][number]>('pvpWallType'),
        configs.getTable<IWallTables['modifiers'][number]>('skillAttrModifier'),
    ]);
    if (!levels.length || !skills.length || !skins.length || !modifiers.length) {
        throw new Error('城墙配置不完整');
    }
    return { levels, skills, skins, modifiers };
}
