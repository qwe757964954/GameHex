import { CommonTips } from '../common/CommonTips';
import { LEAGUE_TEXTS } from './LeagueTexts';

export function openLeagueExitConfirm(onSure: () => void): void {
    void CommonTips.open({
        userData: {
            content: LEAGUE_TEXTS.exitConfirm.content,
            sureText: LEAGUE_TEXTS.exitConfirm.sure,
            cancelText: LEAGUE_TEXTS.exitConfirm.cancel,
            onSure,
        },
    });
}
