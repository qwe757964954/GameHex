import type { IControllerContext } from '../../framework/controller/ControllerBase';
import { PopupSession, type IPopupComposition } from '../../framework/ui/PopupCompositionHost';
import type { PopupBase } from '../../framework/ui/PopupBase';
import { EventMgr } from '../../framework/event/EventMgr';
import { FW } from '../../framework/FW';
import { CacheMgr } from '../cache/CacheMgr';
import { CommonTips } from '../common/CommonTips';
import { playLeagueAd } from '../league/LeagueAd';
import { LeagueDonateController } from '../league/LeagueDonateController';
import { LeagueDonateModel } from '../league/LeagueDonateModel';
import { LeagueDonateEvent, type LeagueDonateIntentEvent, type LeagueDonateOutputEvent, LeagueDonateIntent, LeagueDonateOutput } from '../league/LeagueDonateEvents';
import { LeagueDonatePage } from '../league/LeagueDonatePage';
import { getLeagueDonateSkipConfirm, setLeagueDonateSkipConfirm } from '../league/LeagueDonateTipsState';
import { leagueRepository } from '../league/LeagueRepository';

/** 一次打开 = 一个捐献会话；关闭立即释放控制器与其在飞请求。 */
class LeagueDonatePopupComposition extends PopupSession<LeagueDonatePage, LeagueDonateController, LeagueDonateOutputEvent> {
    constructor(context: IControllerContext, view: LeagueDonatePage) {
        super(context, view, LeagueDonateEvent.Output);
    }

    /** 命名工厂：与卡牌 / 联盟编辑一致，`open` 只负责委托与启动。 */
    protected createController(): LeagueDonateController {
        return new LeagueDonateController(this.context, {
            model: new LeagueDonateModel(),
            repository: leagueRepository,
            // 广告是 Mock：只有真的播完才返回 true，Controller 据此决定发不发看广告请求。
            ads: { play: () => playLeagueAd() },
            watchCache: (onChanged) => {
                const target = {};
                const cache = CacheMgr.instance;
                cache.setEventChange('CmdRoleUnion', target, onChanged);
                cache.setEventChange('CmdRole', target, onChanged);
                return () => {
                    cache.removeEventChange('CmdRoleUnion', target, onChanged);
                    cache.removeEventChange('CmdRole', target, onChanged);
                };
            },
        });
    }

    protected handleOutput(output: LeagueDonateOutputEvent): void {
        switch (output.kind) {
            case LeagueDonateOutput.Render:
                this.view.render(output.state);
                break;
            case LeagueDonateOutput.Tip:
                FW.showTip(output.text);
                break;
            case LeagueDonateOutput.Reward:
                FW.ShowReward(output.goods);
                break;
            case LeagueDonateOutput.Confirm:
                // 老端 PanelDialog + TipsEnum.UnionDonate：带「不再提示」，勾选状态只存本次运行内存。
                void CommonTips.open({
                    userData: {
                        content: output.content,
                        showDontRemind: true,
                        dontRemind: getLeagueDonateSkipConfirm(),
                        onDontRemindChange: (checked: boolean) => {
                            setLeagueDonateSkipConfirm(checked);
                        },
                        onSure: () => {
                            EventMgr.instance.emit(LeagueDonateEvent.Intent, { kind: LeagueDonateIntent.ConfirmCoin } satisfies LeagueDonateIntentEvent);
                        },
                    },
                });
                break;
        }
    }
}

export function createLeagueDonatePopupComposition(
    context: IControllerContext,
    view: PopupBase,
): IPopupComposition | null {
    return view instanceof LeagueDonatePage ? new LeagueDonatePopupComposition(context, view) : null;
}
