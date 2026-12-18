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

    get freeAvailable(): boolean {
        const snapshot = this.snapshot;
        return !!snapshot && snapshot.todayDonateAdvTimes < snapshot.config.donateAdvCount;
    }

    get freeRest(): number {
        const snapshot = this.snapshot;
        if (!snapshot) return 0;
        return Math.max(0, snapshot.config.donateAdvCount - snapshot.todayDonateAdvTimes);
    }

    get coinName(): string {
        return this.snapshot?.resources.get(LEAGUE_COIN_RES_ID)?.name ?? '';
    }
}
