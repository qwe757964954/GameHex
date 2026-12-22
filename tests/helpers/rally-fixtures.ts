import { readFileSync } from 'node:fs';
import { decompressBigMapRows } from '../../assets/script/app/bigmap/model/BigMapConfig';
import { parseRallyConfig } from '../../assets/script/app/rally/model/RallyConfig';
import type { IRallyConfig } from '../../assets/script/app/rally/model/RallyTypes';

export function readRallyRows(name: 'rallyBattleConfig' | 'rallyBattleTarget'): readonly Record<string, unknown>[] {
    return decompressBigMapRows(JSON.parse(readFileSync(`assets/remoteRef/${name}.json`, 'utf8')));
}

export function loadRallyConfig(): IRallyConfig {
    return parseRallyConfig(readRallyRows('rallyBattleConfig'), readRallyRows('rallyBattleTarget'));
}