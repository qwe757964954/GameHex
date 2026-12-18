import { OfferController, type OfferPorts } from '../../assets/script/app/main/OfferController';
import { createControllerContext } from './controller-context';

export function startOfferController(ports: Partial<OfferPorts>) {
    const unexpected = async (): Promise<never> => { throw new Error('unexpected offer request'); };
    const controller = new OfferController(createControllerContext(), {
        battle: { openPlan: unexpected, takeReward: unexpected },
        first: { buy: unexpected, claim: unexpected }, month: { buy: unexpected, claim: unexpected, listen() {}, unlisten() {} },
        gift: { buyGift: unexpected }, total: { claim: unexpected }, daily: { claimAcc: unexpected, claimDay: unexpected },
        ...ports,
    });
    controller.start();
    return controller;
}
