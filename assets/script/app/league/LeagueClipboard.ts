import { FW } from '../../framework/FW';
import { WxUtil } from '../../framework/utils/WxUtil';
import { LEAGUE_TEXTS } from './LeagueTexts';

export function copyLeagueText(text: string): void {
    if (!text) {
        FW.showTip(LEAGUE_TEXTS.clipboard.empty);
        return;
    }

    const wx = WxUtil.wx;
    if (wx && typeof (wx as { setClipboardData?: unknown }).setClipboardData === 'function') {
        WxUtil.Copy(text);
        return;
    }

    const nav = (globalThis as { navigator?: { clipboard?: { writeText?: (data: string) => Promise<unknown> } } }).navigator;
    const writeText = nav?.clipboard?.writeText;
    if (writeText && typeof writeText === 'function') {
        writeText.call(nav.clipboard, text).then(
            () => FW.showTip(FW.G_W('Func_1')),
            () => FW.showTip(LEAGUE_TEXTS.clipboard.failed),
        );
        return;
    }

    FW.showTip(LEAGUE_TEXTS.clipboard.failed);
}
