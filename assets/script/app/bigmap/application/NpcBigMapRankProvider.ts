import type { IBigMapConfig } from '../model/BigMapTypes';
import { buildBigMapCityRankBoard, type IBigMapCityRankBoard, type IBigMapRankProvider } from '../model/BigMapRank';

export class NpcBigMapRankProvider implements IBigMapRankProvider {
    constructor(private readonly config: IBigMapConfig) {}

    async fetchCityRank(cityId: number, playerWarScore: number): Promise<IBigMapCityRankBoard> {
        return buildBigMapCityRankBoard(this.config, cityId, playerWarScore);
    }
}
