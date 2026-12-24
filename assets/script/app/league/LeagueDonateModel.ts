import type { ILeagueDonateSnapshot } from './LeagueRepository';
import { LEAGUE_COIN_RES_ID } from './LeagueTable';

export class LeagueDonateModel {
    snapshot: ILeagueDonateSnapshot | null = null;

    get hasTimes(): boolean {
        return this.snapshot?.hasTimes === true;
    }

    get enough(): boolean {
        return this.snapshot?.enough === true;
    }

    get adLimit(): number {
        const snapshot = this.snapshot;
        if (!snapshot) return 0;
        return snapshot.adLimit ?? snapshot.config.donateAdvCount;
    }

    get freeAvailable(): boolean {
        const snapshot = this.snapshot;
        return !!snapshot && snapshot.todayDonateAdvTimes < this.adLimit;
    }

    get freeRest(): number {
        const snapshot = this.snapshot;
        if (!snapshot) return 0;
        return Math.max(0, this.adLimit - snapshot.todayDonateAdvTimes);
    }

    get coinName(): string {
        return this.snapshot?.resources.get(LEAGUE_COIN_RES_ID)?.name ?? '';
    }
}
