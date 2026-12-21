import { EventMgr } from '../../framework/event/EventMgr';
import { CHEST_EVENTS } from './ChestEvents';
import { NewTreasureRepository } from './NewTreasureRepository';

export const newTreasureRepository = new NewTreasureRepository((goods) => {
    EventMgr.instance.emit(CHEST_EVENTS.REWARDS, { goods });
});
