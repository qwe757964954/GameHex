/**
 * 引导存档层（`GuideSaveStore` / `restoreGuideProgress`）的判据。
 *
 * 全部走注入式内存 storage —— 不碰真 localStorage，也不 import `cc`
 * （适配器 `GuideStorageAdapter` 才碰引擎，它不进单测）。
 *
 * 覆盖五类风险：
 *   ① 坏档 / 版本不符导致主流程崩；② 多实例互相覆盖导致进度倒退；
 *   ③ 重复写盘（幂等失效）；④ 存储抛异常（隐私模式 / 配额满）导致丢档；
 *   ⑤ 换账号串档。
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isGuideEventStep, parseGuideSteps, resolveGuideMainChain } from '../assets/script/app/guide/model/GuideStepConfig';
import { GuideProgress } from '../assets/script/app/guide/model/GuideProgress';
import {
    createMemoryGuideStorage,
    GUIDE_SAVE_KEY_PREFIX,
    GUIDE_SAVE_VERSION,
    GuideSaveStore,
    remoteCursorToData,
    restoreGuideProgress,
} from '../assets/script/app/guide/model/GuideSaveStore';
import type { GuideProgressData } from '../assets/script/app/guide/model/GuideProgress';

const RAW = JSON.parse(
    readFileSync('assets/remoteRef/guideStep.json', 'utf8'),
) as { k: string[]; v: unknown[][] };

const STEPS = parseGuideSteps(RAW.v.map((row) => {
    const out: Record<string, unknown> = {};
    RAW.k.forEach((key, index) => { out[key] = row[index]; });
    return out;
}));

/** 各测试用不同 roleId，避免 `GuideSaveStore.memoryFallback`（静态）互相污染。 */
function owner(roleId: string) {
    return { roleId, serverId: 's1' };
}

function dataOf(overrides: Partial<GuideProgressData> = {}): GuideProgressData {
    return {
        currentStepId: '1-1',
        completedSteps: [],
        grantedSteps: [],
        skipped: false,
        ...overrides,
    };
}

test('首次读取：从未开始过返回 null（区别于「空进度」）', () => {
    const store = new GuideSaveStore(owner('first-read'), createMemoryGuideStorage());
    assert.equal(store.load(), null);
});

test('写入后读回：字段与时间戳正确，version 写死为当前 schema', () => {
    const store = new GuideSaveStore(owner('roundtrip'), createMemoryGuideStorage());
    const wrote = store.save(dataOf({
        currentStepId: '4-1',
        completedSteps: ['1-1', '1-2', '1-3', '2-1', '2-2'],
        grantedSteps: ['2-2'],
    }), 1000);
    assert.equal(wrote, true);

    const saved = store.load();
    assert.ok(saved);
    assert.equal(saved.version, GUIDE_SAVE_VERSION);
    assert.equal(saved.currentStepId, '4-1');
    assert.deepEqual(saved.completedSteps, ['1-1', '1-2', '1-3', '2-1', '2-2']);
    assert.deepEqual(saved.grantedSteps, ['2-2']);
    assert.equal(saved.startedAt, 1000);
    assert.equal(saved.updatedAt, 1000);
});

test('幂等：内容没变时第二次 save 不写盘（返回 false）', () => {
    const storage = createMemoryGuideStorage();
    const store = new GuideSaveStore(owner('idempotent'), storage);
    assert.equal(store.save(dataOf({ currentStepId: '2-1' }), 1000), true);
    // 第二次时间戳变但内容等价：updatedAt 会变 ⇒ 仍算一次写入，这里断言的是"字段级无变化"那条路径
    const again = store.save(dataOf({ currentStepId: '2-1' }), 1000);
    assert.equal(again, false);
});

test('合并写：旧实例晚写不会把进度倒退回去（completed 取并集）', () => {
    const storage = createMemoryGuideStorage();
    const store = new GuideSaveStore(owner('merge'), storage);

    store.save(dataOf({ currentStepId: '4-1', completedSteps: ['1-1', '1-2'] }), 1000);
    // 一个停留在旧状态的实例（比如某页面缓存的 GuideProgress）晚一步写盘
    store.save(dataOf({ currentStepId: '1-2', completedSteps: ['1-1'] }), 2000);

    const saved = store.load();
    assert.ok(saved);
    assert.deepEqual(saved.completedSteps, ['1-1', '1-2']);
    // 传入的 currentStepId 已完成 ⇒ 判定为落后，保留磁盘上的当前步
    assert.equal(saved.currentStepId, '4-1');
    assert.equal(saved.startedAt, 1000);
    assert.equal(saved.updatedAt, 2000);
});

test('坏档：JSON 损坏时按未开始处理，不抛', () => {
    const storage = createMemoryGuideStorage({
        [`${GUIDE_SAVE_KEY_PREFIX}.server:s1:role:broken-json`]: '{not json',
    });
    const store = new GuideSaveStore(owner('broken-json'), storage);
    assert.equal(store.load(), null);
});

test('坏档：JSON 损坏时清掉坏档，后续读取不再命中损坏内容', () => {
    const key = `${GUIDE_SAVE_KEY_PREFIX}.server:s1:role:broken-clear`;
    const storage = createMemoryGuideStorage({ [key]: '{not json' });
    const store = new GuideSaveStore(owner('broken-clear'), storage);
    assert.equal(store.load(), null);
    assert.equal(storage.getItem(key), '');
});

test('外部改写存储后，已存在的 store 读取 storage 最新值，不命中旧内存', () => {
    const key = `${GUIDE_SAVE_KEY_PREFIX}.server:s1:role:external-update`;
    const storage = createMemoryGuideStorage();
    const store = new GuideSaveStore(owner('external-update'), storage);
    store.save(dataOf({ currentStepId: '1-2', completedSteps: ['1-1'] }), 1000);

    storage.setItem(key, JSON.stringify({
        version: GUIDE_SAVE_VERSION,
        currentStepId: '2-1',
        completedSteps: ['1-1', '1-2'],
        grantedSteps: [],
        skipped: false,
        startedAt: 1000,
        updatedAt: 2000,
    }));
    assert.equal(store.load()?.currentStepId, '2-1');
});

test('版本不符：整份丢弃，按未开始处理', () => {
    const key = `${GUIDE_SAVE_KEY_PREFIX}.server:s1:role:old-version`;
    const storage = createMemoryGuideStorage({
        [key]: JSON.stringify({ version: 999, currentStepId: '4-1', completedSteps: ['1-1'] }),
    });
    const store = new GuideSaveStore(owner('old-version'), storage);
    assert.equal(store.load(), null);
});

test('字段级容错：缺 skipped / 数组写成字符串都不整份丢弃', () => {
    const key = `${GUIDE_SAVE_KEY_PREFIX}.server:s1:role:partial`;
    const storage = createMemoryGuideStorage({
        [key]: JSON.stringify({
            version: GUIDE_SAVE_VERSION,
            currentStepId: '2-1',
            completedSteps: ['1-1', '1-1', 42, ''],   // 去重 + 过滤非字符串
            grantedSteps: 'not-an-array',
        }),
    });
    const store = new GuideSaveStore(owner('partial'), storage);
    const saved = store.load();
    assert.ok(saved);
    assert.equal(saved.currentStepId, '2-1');
    assert.deepEqual(saved.completedSteps, ['1-1']);
    assert.deepEqual(saved.grantedSteps, []);
    assert.equal(saved.skipped, false);
    assert.equal(saved.startedAt, 0);
});

test('身份非法：roleId 为空时构造期抛错，不写串账号', () => {
    assert.throws(
        () => new GuideSaveStore({ roleId: '  ', serverId: 's1' }, createMemoryGuideStorage()),
        /缺少角色或区服身份/,
    );
});

test('预览态（owner=null）：只写内存，绝不落盘污染真账号', () => {
    const storage = createMemoryGuideStorage();
    const store = new GuideSaveStore(null, storage);
    store.save(dataOf({ currentStepId: '2-1' }), 1000);

    // 内存里读得到（同会话可用）
    assert.equal(store.load()?.currentStepId, '2-1');
    // 但存储里没有任何 key
    assert.equal(storage.getItem(`${GUIDE_SAVE_KEY_PREFIX}.preview`), null);
});

test('存储抛异常（隐私模式 / 配额满）：退回内存，本次会话不丢档', () => {
    const throwing = {
        getItem(): string | null { throw new Error('SecurityError'); },
        setItem(): void { throw new Error('QuotaExceededError'); },
    };
    const store = new GuideSaveStore(owner('throwing'), throwing);
    assert.equal(store.save(dataOf({ currentStepId: '4-1', completedSteps: ['1-1'] }), 1000), true);

    const saved = store.load();
    assert.ok(saved);
    assert.equal(saved.currentStepId, '4-1');
});

test('跨启动：全新实例从存储冷读上一进程写下的进度', () => {
    // 必须预置 storage 且**不给内存兜底留缓存**（key 是全新的 roleId），
    // 否则 `memoryFallback` 会先命中，这条测试就变成"自己读自己刚写的"，证明不了冷启动。
    const key = `${GUIDE_SAVE_KEY_PREFIX}.server:s1:role:cold-start`;
    const storage = createMemoryGuideStorage({
        [key]: JSON.stringify({
            version: GUIDE_SAVE_VERSION,
            currentStepId: '4-1',
            completedSteps: ['1-1', '1-2'],
            grantedSteps: ['1-1'],
            skipped: false,
            startedAt: 900,
            updatedAt: 950,
        }),
    });

    const store = new GuideSaveStore(owner('cold-start'), storage);
    const saved = store.load();
    assert.ok(saved);
    assert.equal(saved.currentStepId, '4-1');
    assert.deepEqual(saved.completedSteps, ['1-1', '1-2']);
    assert.equal(saved.startedAt, 900);
    assert.equal(saved.updatedAt, 950);
});

test('账号隔离：不同 role 的 key 互不干扰', () => {
    const storage = createMemoryGuideStorage();
    const a = new GuideSaveStore(owner('account-a'), storage);
    const b = new GuideSaveStore(owner('account-b'), storage);
    a.save(dataOf({ currentStepId: '4-1' }), 1000);
    assert.equal(b.load(), null);
    assert.notEqual(a.storageKey, b.storageKey);
});

test('restoreGuideProgress：按存档恢复到当前步，已完成步不重跑', () => {
    const store = new GuideSaveStore(owner('restore'), createMemoryGuideStorage());
    store.save(dataOf({
        currentStepId: '5-1',
        completedSteps: ['1-1', '1-2', '1-3', '2-1', '2-2', '4-1', '4-1', '4-2', '4-3', '4-4'],
        grantedSteps: ['2-2', '4-1'],
    }), 1000);

    const progress = restoreGuideProgress(store, STEPS);
    assert.ok(progress);
    assert.equal(progress.current?.stepId, '5-1');
});

test('restoreGuideProgress：配置坏掉时返回 null（本次不引导），不让主流程崩', () => {
    const store = new GuideSaveStore(owner('bad-config'), createMemoryGuideStorage());
    const broken = parseGuideSteps([{ stepId: '1-1', triggerType: 'firstLogin', nextStep: '9-9' }]);
    assert.equal(restoreGuideProgress(store, broken), null);
});

test('远端游标：0/0 与表外 stepId 都按「无进度」处理', () => {
    assert.equal(remoteCursorToData({ funcId: 1, step1: 0, step2: 0 }, STEPS), null);
    assert.equal(remoteCursorToData({ funcId: 1, step1: 9, step2: 9 }, STEPS), null);
});

test('远端游标：按「最后已完成步」展开成完成前缀与下一步', () => {
    const first = remoteCursorToData({ funcId: 1, step1: 1, step2: 1 }, STEPS);
    assert.ok(first);
    assert.equal(first.currentStepId, '1-2');
    assert.deepEqual(first.completedSteps, ['1-1']);

    const middle = remoteCursorToData({ funcId: 1, step1: 5, step2: 3 }, STEPS);
    assert.ok(middle);
    assert.equal(middle.currentStepId, '6-1');
    assert.equal(middle.completedSteps.length, resolveGuideMainChain(STEPS).findIndex((step) => step.stepId === '6-1'));
});

test('远端游标：按 nextStep 拓扑主链展开，不受物理行序与旁支插位影响，且拒绝旁支游标', () => {
    const shuffled = [...STEPS].reverse();
    const middle = remoteCursorToData({ funcId: 1, step1: 5, step2: 3 }, shuffled);
    const mainChain = resolveGuideMainChain(STEPS);
    const expectedPrefix = mainChain.slice(0, mainChain.findIndex((step) => step.stepId === '6-1')).map((step) => step.stepId);
    assert.ok(middle);
    assert.equal(middle.currentStepId, '6-1');
    assert.deepEqual(middle.completedSteps, expectedPrefix);

    const last = remoteCursorToData({ funcId: 1, step1: 8, step2: 2 }, shuffled);
    assert.ok(last);
    assert.equal(last.currentStepId, '');
    assert.deepEqual(last.completedSteps, mainChain.map((step) => step.stepId));

    assert.equal(remoteCursorToData({ funcId: 1, step1: 8, step2: 1 }, STEPS), null, '旁支游标不能误算为主链前缀');
});

test('远端游标：最后一步展开为已结束', () => {
    // 2026-12-14「拯救完成」并进 `8-2`（`6-2` 已删）⇒ 服务端游标也走 `8-2`。
    const last = remoteCursorToData({ funcId: 1, step1: 8, step2: 2 }, STEPS);
    assert.ok(last);
    assert.equal(last.currentStepId, '');
    // 已完成集只铺主链：旁支步（`event`）不进服务端游标前缀。
    assert.equal(last.completedSteps.length, STEPS.filter((step) => !isGuideEventStep(step)).length);
    assert.equal(last.skipped, false);
});

test('远端校正：领先时采用并落盘，startedAt 保留首次时间', () => {
    const store = new GuideSaveStore(owner('remote-ahead'), createMemoryGuideStorage());
    store.save(dataOf({ currentStepId: '1-2', completedSteps: ['1-1'] }), 1000);

    // 游标 2-3 是「开宝箱奖励」，下一句就是 4-1（2026-12-14 删掉了 `3-1` 翻第 3 块地）。
    assert.equal(store.applyRemoteCursor({ funcId: 1, step1: 2, step2: 3 }, STEPS, 2000), true);
    const saved = store.load();
    assert.ok(saved);
    assert.equal(saved.currentStepId, '4-1');
    assert.equal(saved.completedSteps.length, 5);
    assert.equal(saved.startedAt, 1000);
    assert.equal(saved.updatedAt, 2000);
});

test('远端校正：落后时保留本地进度，不倒退', () => {
    const store = new GuideSaveStore(owner('remote-behind'), createMemoryGuideStorage());
    store.save(dataOf({
        currentStepId: '4-1',
        completedSteps: ['1-1', '1-2', '1-3', '2-1', '2-2'],
    }), 1000);

    assert.equal(store.applyRemoteCursor({ funcId: 1, step1: 1, step2: 1 }, STEPS, 2000), false);
    const saved = store.load();
    assert.ok(saved);
    assert.equal(saved.currentStepId, '4-1');
    assert.equal(saved.updatedAt, 1000);
});

test('远端校正：本地为空时用远端前缀恢复', () => {
    const store = new GuideSaveStore(owner('remote-cold'), createMemoryGuideStorage());
    assert.equal(store.load(), null);

    assert.equal(store.applyRemoteCursor({ funcId: 1, step1: 5, step2: 3 }, STEPS, 500), true);
    const saved = store.load();
    assert.ok(saved);
    assert.equal(saved.currentStepId, '6-1');
    assert.equal(saved.completedSteps.length, resolveGuideMainChain(STEPS).findIndex((step) => step.stepId === '6-1'));
    assert.equal(saved.startedAt, 500);
});

test('端到端：推进 5 步 → 存档 → 重启恢复 → 继续走到结束', () => {
    const storage = createMemoryGuideStorage();
    const first = new GuideSaveStore(owner('e2e'), storage);
    const p1 = new GuideProgress(STEPS);
    assert.ok(p1);
    for (let i = 0; i < 5; i += 1) {
        const current = p1.current;
        assert.ok(current);
        assert.ok(p1.complete(current.stepId));
    }
    first.save(p1.toSave(), 1000);

    const second = new GuideSaveStore(owner('e2e'), storage);
    const p2 = restoreGuideProgress(second, STEPS);
    assert.ok(p2);
    assert.equal(p2.current?.stepId, p1.current?.stepId);
    assert.deepEqual(p2.completedSteps.sort(), p1.completedSteps.sort());

    let guard = 0;
    while (p2.current && guard++ < 32) {
        const done = p2.complete(p2.current.stepId);
        assert.ok(done);
    }
    assert.equal(p2.isFinished, true);
    second.save(p2.toSave(), 2000);
    assert.equal(second.load()?.currentStepId, '');
});

/**
 * 2026-12-09 实机：关卡预告（旁支步 `10-1` / 台词组 `D18`）**每次登录都重播**。
 *
 * 真因不在步骤机 —— `GuideProgress.playedEvents` 判得好好的，是**存档层整个漏了这个字段**：
 * `GuideSaveData` 没有 `playedEventSteps`，`mergeSave` 不合并、`normalizeSave` 不解析、
 * `restoreGuideProgress` 也不传回。于是 `toSave()` 写出去的值当场蒸发，
 * 每次启动 `playedEvents` 都是空集 ⇒ `enterEvent` 恒 true ⇒ 播了又播。
 */
test('旁支步播过一次就落盘：换新 store 实例重读后不许再进入', () => {
    const storage = createMemoryGuideStorage();
    const first = new GuideSaveStore(owner('event-once'), storage);
    const progress = restoreGuideProgress(first, STEPS, null);
    assert.ok(progress, '步骤表应当能构造出步骤机');

    const eventStep = STEPS.find((step) => isGuideEventStep(step));
    assert.ok(eventStep, 'guideStep 表里必须有至少一个旁支步');

    assert.equal(progress!.enterEvent(eventStep!.stepId), true, '第一次应当能进');
    assert.ok(progress!.complete(eventStep!.stepId), '旁支步完成只记 playedEvents，不推主链');
    first.save(progress!.toSave(), 1000);

    // 重启：同一份 storage、新的 store 与步骤机实例 —— 等价于玩家重新登录。
    const second = new GuideSaveStore(owner('event-once'), storage);
    const reloaded = restoreGuideProgress(second, STEPS);
    assert.deepEqual(reloaded!.toSave().playedEventSteps, [eventStep!.stepId],
        'playedEventSteps 必须落盘 —— 漏了它，旁支步每次登录都会重播');
    assert.equal(reloaded!.enterEvent(eventStep!.stepId), false, '重启后不许再进入这一步');
});

test('远端游标校正不会冲掉「已播过的旁支步」', () => {
    const storage = createMemoryGuideStorage();
    const store = new GuideSaveStore(owner('event-remote'), storage);
    const eventStep = STEPS.find((step) => isGuideEventStep(step))!;
    store.save({ ...dataOf({ completedSteps: ['1-1'] }), playedEventSteps: [eventStep.stepId] }, 1000);

    assert.equal(store.applyRemoteCursor({ funcId: 1, step1: 1, step2: 1 }, STEPS, 2000), true);
    assert.ok(store.load()!.playedEventSteps.includes(eventStep.stepId),
        '远端只管主链游标；旁支「已播」是本地事实，合并时必须保留');
});

test('老档没有 playedEventSteps ⇒ 读成空数组，不报错也不升版本', () => {
    const storage = createMemoryGuideStorage();
    const key = `${GUIDE_SAVE_KEY_PREFIX}.server:s1:role:event-legacy`;
    storage.setItem(key, JSON.stringify({
        version: GUIDE_SAVE_VERSION,
        currentStepId: '1-1',
        completedSteps: ['1-1'],
        grantedSteps: [],
        skipped: false,
        startedAt: 1,
        updatedAt: 1,
    }));
    const store = new GuideSaveStore(owner('event-legacy'), storage);
    assert.deepEqual(store.load()!.playedEventSteps, [],
        '缺字段按「还没播过」处理，与升级前的行为一致');
});

/**
 * 2026-12-15 实机：`6-1` 的 `D12`「攻击力提升了，先返回主页」在卡牌页播 1 次，
 * 返回领地页又播 1 次。切 Tab 会销毁旧页面、重建 `GuideComposition` 与 `GuideDialogView`，
 * 视图实例里记的台词断点跟着丢 ⇒ 存档层必须也存一份（`dialogProgress`）。
 */
test('台词断点落盘：换新 store / 步骤机重读后仍保留（切页 / 重登接着播，不重念）', () => {
    const storage = createMemoryGuideStorage();
    const first = new GuideSaveStore(owner('dialog-progress'), storage);
    const progress = restoreGuideProgress(first, STEPS, null)!;
    let guard = 0;
    while (progress.current && progress.current.stepId !== '6-1' && guard++ < 32) {
        assert.ok(progress.complete(progress.current.stepId));
    }
    assert.equal(progress.current?.stepId, '6-1');
    assert.equal(progress.noteDialogProgress('6-1', 0, true), true, '第一次记断点要报变化');
    assert.equal(progress.noteDialogProgress('6-1', 0, true), false, '同值重复上报不写盘');
    first.save(progress.toSave(), 1000);

    const second = new GuideSaveStore(owner('dialog-progress'), storage);
    const reloaded = restoreGuideProgress(second, STEPS)!;
    assert.equal(reloaded.current?.stepId, '6-1');
    assert.deepEqual(reloaded.dialogProgressOf('6-1'), { index: 0, dialogClosed: true },
        'dialogProgress 必须落盘 —— 漏了它，切页回来就从第一句重念');
    assert.equal(reloaded.toSave().dialogProgress?.length, 1);
});

test('老档没有 dialogProgress ⇒ 读成空数组，不报错也不升版本', () => {
    const storage = createMemoryGuideStorage();
    const key = `${GUIDE_SAVE_KEY_PREFIX}.server:s1:role:dialog-legacy`;
    storage.setItem(key, JSON.stringify({
        version: GUIDE_SAVE_VERSION,
        currentStepId: '6-1',
        completedSteps: ['1-1'],
        grantedSteps: [],
        skipped: false,
        startedAt: 1,
        updatedAt: 1,
    }));
    const store = new GuideSaveStore(owner('dialog-legacy'), storage);
    assert.deepEqual(store.load()!.dialogProgress, [], '缺字段按「还没开口」处理');
    const progress = restoreGuideProgress(store, STEPS)!;
    assert.equal(progress.current?.stepId, '6-1');
    assert.equal(progress.dialogProgressOf('6-1'), undefined);
});

/**
 * 2026-12-15：激活领地格 332 后在领地图播「更换阵容」旁支（`11-1` / `D21`），玩家点底栏
 * 切到英雄卡牌页时页面销毁重建 `GuideComposition` / `GuideController` / `GuideProgress` ——
 * 旁支在播标记必须落盘（`pendingEventStepId`），否则新页面只恢复主链、光圈再也回不来。
 */
test('在播旁支跨页落盘：pendingEventStepId 重读仍在旁支；远端校正保留，播完清空', () => {
    const storage = createMemoryGuideStorage();
    const first = new GuideSaveStore(owner('lineup-pending'), storage);
    const progress = restoreGuideProgress(first, STEPS, null)!;
    assert.equal(progress.enterEvent('11-1'), true);
    first.save(progress.toSave(), 1000);
    assert.equal(first.load()!.pendingEventStepId, '11-1');

    const second = new GuideSaveStore(owner('lineup-pending'), storage);
    assert.equal(second.applyRemoteCursor({ funcId: 1, step1: 6, step2: 1 }, STEPS, 2000), true);
    assert.equal(second.load()!.pendingEventStepId, '11-1', '远端只校正主链游标，不冲掉在播旁支');

    const reloaded = restoreGuideProgress(second, STEPS)!;
    assert.equal(reloaded.current?.stepId, '11-1', '跨页恢复后仍在旁支步');
    assert.ok(reloaded.complete('11-1'));
    second.save(reloaded.toSave(), 3000);
    assert.equal(second.load()!.pendingEventStepId, '', '播完写空串清掉在播标记');
    assert.equal(second.load()!.playedEventSteps.includes('11-1'), true, '播过的旁支仍进 playedEventSteps');
});

test('GuideStorageAdapter：角色行缺 roleId 或 serverId 时退回安全内存态，不抛出未捕获异常', async () => {
    const { loadTsModule } = await import('./helpers/cc-sandbox');
    const storage = createMemoryGuideStorage();
    let roleRow: Record<string, unknown> | null = { id: 1001, selectServerId: '' };
    const mod = loadTsModule<{
        readGuideSaveOwner(): { roleId: string; serverId: string } | null;
        createGuidePersistence(owner?: { roleId: string; serverId: string } | null): {
            store: GuideSaveStore;
            ownerKey: string;
        };
    }>('assets/script/app/guide/application/GuideStorageAdapter.ts', {
        modules: {
            cc: { sys: { localStorage: storage } },
            '/MainRoleRow': { readRoleRow: () => roleRow },
            '/RequestGuard': { toIdString: (value: unknown) => (value == null ? '' : String(value)) },
            '/GuideSaveStore': { GuideSaveStore },
            '/GuideSyncOutbox': { GuideSyncOutbox: (await import('../assets/script/app/guide/model/GuideSyncOutbox')).GuideSyncOutbox },
        },
    });
    assert.deepEqual(mod.unresolved, []);
    assert.equal(mod.exports.readGuideSaveOwner(), null, '缺少区服身份时应返回 null');
    const partial = mod.exports.createGuidePersistence({ roleId: '1001', serverId: '  ' });
    assert.equal(partial.ownerKey, '');
    assert.equal(partial.store.storageKey, `${GUIDE_SAVE_KEY_PREFIX}.preview`);

    roleRow = { id: 1001, selectServerId: 2 };
    assert.deepEqual({ ...mod.exports.readGuideSaveOwner() }, { roleId: '1001', serverId: '2' });
    const full = mod.exports.createGuidePersistence();
    assert.equal(full.ownerKey, '2:1001');
});
