import {
    isLeagueNameUsable,
    leagueCreateBannerIndexOf,
    type ILeagueCostView,
} from './LeagueTable';

export class LeagueCreateModel {
    name = '';
    selectIndex = 0;
    quickJoin = true;
    cost: ILeagueCostView | null = null;

    get canSubmit(): boolean {
        return isLeagueNameUsable(this.name);
    }

    get banner(): number {
        return leagueCreateBannerIndexOf(this.selectIndex);
    }
}
