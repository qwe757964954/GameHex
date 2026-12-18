import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const REPOSITORY = readFileSync('assets/script/app/firstRecharge/FirstRechargeRepository.ts', 'utf8');
const PAGE = readFileSync('assets/script/app/firstRecharge/FirstRechargePage.ts', 'utf8');
const AUTO_OPEN = readFileSync('assets/script/app/firstRecharge/FirstRechargeAutoOpen.ts', 'utf8');
const DAY_ROW = readFileSync('assets/script/app/firstRecharge/FirstRechargeDayRow.ts', 'utf8');
const SLOT = readFileSync('assets/script/app/firstRecharge/FirstRechargeSlot.ts', 'utf8');

test('首充购买开单成功后继续调用支付出口，不能把 ret=true 当成已发货', () => {
    assert.match(REPOSITORY, /if \(!ret\) return NetRequestStatus\.Failed;\s*FW\.pay\(rmb, 'common', 0\);\s*return NetRequestStatus\.Ok;/s);
});

test('首充页监听服务端状态缓存，支付异步发货后自动刷新并在关闭时解绑', () => {
    assert.match(
        PAGE,
        /setEventUpdate\(\s*'CmdFirstRechargeNew',\s*this,\s*this\.onFirstRechargeCacheUpdate/s,
    );
    assert.match(
        PAGE,
        /removeEventUpdate\(\s*'CmdFirstRechargeNew',\s*this,\s*this\.onFirstRechargeCacheUpdate/s,
    );
    assert.match(PAGE, /onFirstRechargeCacheUpdate[\s\S]*void this\.reload\(\)/);
});

test('首充自动弹出复用主界面关卡通关口径，带整章表兜底', () => {
    assert.match(AUTO_OPEN, /import \{ isLevelPassed \} from '\.\.\/main\/BattleLevelPassed'/);
    assert.doesNotMatch(AUTO_OPEN, /function isLevelPassed/);
    assert.doesNotMatch(AUTO_OPEN, /getCmdBattleLevel\(/);
});

test('首充请求进行中禁止切档，失败后按当前状态重画而不是回填旧档位', () => {
    assert.match(PAGE, /private onTierClick\(tab: FirstRechargeTierTab\): void \{[\s\S]*?if \(this\.busy\) return;/);
    const buyStart = PAGE.indexOf('private async onOfferOutput');
    assert.ok(buyStart >= 0);
    const buyBody = PAGE.slice(buyStart);
    assert.match(buyBody, /NetRequestStatus\.Offline \|\| result === NetRequestStatus\.Failed\) \{\s*await this\.present\(\);\s*if \(!this\.alive\) return;\s*this\.setHint\(/);
    const afterBusyReset = buyBody.slice(buyBody.indexOf('this.busy = result === OfferState.Started;'));
    assert.doesNotMatch(afterBusyReset, /presentBuyButton/);
});

test('日牌宽度在槽位显隐并强制刷新 Layout 后再读取', () => {
    const start = DAY_ROW.indexOf('render(data: IFirstRechargeDayRowData): void {');
    assert.ok(start >= 0);
    const renderBody = DAY_ROW.slice(start, DAY_ROW.indexOf('private applyLayout'));
    assert.ok(renderBody.indexOf('slot.node.active = true') < renderBody.indexOf('this.applyLayout()'));
    assert.match(DAY_ROW, /layout\.updateLayout\(true\)/);
    assert.match(DAY_ROW, /const plate = this\.node\.getComponent\(UITransform\);\s*plate\.setContentSize\(bar\.width \+ this\.platePaddingX, plate\.height\);/);
});

test('品质框缺失时回退 prefab 默认框，不沿用上一件道具的品质框', () => {
    assert.match(SLOT, /this\.defaultFrame = this\.frame\.spriteFrame;/);
    assert.match(SLOT, /this\.frame\.spriteFrame = qualityFrame \?\? this\.defaultFrame;/);
});
