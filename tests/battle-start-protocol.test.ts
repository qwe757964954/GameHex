/**
 * 「开始游戏」协议（`CmdStartBattleReqMsg` / `CmdStartBattleRspMsg`）的接入单测。
 *
 *  只 import **零引擎依赖**的模块：`BattleStartService`（经 `GameNet` 拉进 `cc`）、
 * `ProcedureMatching` / `MatchingPage`（`cc`/流程组件）在 Node 里 import 就炸，
 * 它们的口径用「读源码 + 断言关键写法」守住 —— 与 `formation-board.test.ts` /
 * `pvp-hero-interface.test.ts` 同一套做法。
 *
 * 被守住的五件事：
 *   ① **协议结构**：r238 加进来的 message 在运行时 protobuf 里真的存在，字段号/类型对得上
 *      （少一个字段，服务端回了也解不出来）。r259「战斗协议抽取」把请求的
 *      `battleType/battleParams` 抽成了 `CmdStartBattleInfo` 子消息 —— 结构断言与
 *      「网络层必须发嵌套载荷」两条用例就是这次改形的护栏；
 *   ② **「没有 Rsp 的 MessageId，请求就发不出去」这条机制** —— `ProtoCoder.initMessage()` 是
 *      用 `key.replace("RspMsg","")` 从 `MessageId` 反推请求名的。`CmdStartBattleRspMsg`
 *      在 r256 之前一直没登记（症状是 `GameNet` 打「不存在协议…MessageId 中没定义」），
 *      **现已补上 `= 1785200541`**；本用例直接用**真实的 `ProtoCoder` 类 + 真实的静态协议模块**
 *      跑一遍「编码 → 解码」，把它钉成回归护栏；
 *   ③ **协议不通不能把流程卡死**：请求必须兜硬超时、catch 后返回 `null`（不是 rethrow），
 *      匹配流程必须留 `pickLocalOpponent()` 兜底 —— 否则「开始游戏」会永远停在"正在寻找对手中"；
 *   ④ **边界校验**：`code != 1`、缺 `battleId`、`campId` 非法、`heroId` 重复/非法、
 *      `uint64` 走 `Long` —— 都不该把匹配/对局带崩；
 *   ⑤ **头像 id → 资源名**（2026-09-22）：`showInfo.img` 要经 `head` → `icon.json` **两层**
 *      才能变成 `resources.load` 认的资源名，且解出来的名字必须真的在 `HEAD_ART_ROOT`
 *      （`image/icon/head`）下有图。这条链任何一层断了都**不报错**（`loadMatchIcon` 只打一条
 *      warn、界面留着占位图），所以最后一跳用「读真表 + 查真目录」的方式钉死，不靠人眼。
 *      两层查表本身的实现/边界在 `HeadArtModel`（`tests/head-art-model.test.ts`），
 *      本文件只锁「`MatchProfileLookup` 把它接进来了」这一跳。
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import protobuf from 'protobufjs/light.js';
// 真 ProtoCoder：`GameNet` 判"能不能发"用的就是它 + 真静态协议模块。
// 走**静态 import**（不用 `await import()`）：tsconfig 的 `--module` 不支持动态 import，会报 TS1323。
import { ProtoCoder } from '../assets/script/framework/net/ProtoCoder';
import protobufRoot from '../assets/script/lib/protobuf/protoCompiledStatic';
import {
    ZC_BATTLE_TYPE_PVP,
    ZC_BATTLE_UNIT_TYPE,
    applyUnitToPlayerView,
    buildMatchProfileLookup,
    normalizeBattleStart,
    normalizeBattleUnit,
    normalizeBattleUnitType,
    normalizeHeroIds,
    parseBattleBuffEntries,
    parseBattleBuffs,
    splitBattleUnits,
} from '../assets/script/app/battle/BattleStartModel';
import { toCount, toIdString, toPositiveInt, withTimeout } from '../assets/script/app/net/RequestGuard';
import * as ArtPaths from '../assets/script/app/ArtPaths';
import { assetPath } from './helpers/asset-paths';

const CMD = 'com.xkhy.tafang.cmd';

/**
 * `uint64` 字段在运行时是 protobufjs 自己那份 `Long`（`--force-long` 的产物）。
 * **不要 `import Long from 'long'`**：`long` 只是 protobufjs 的传递依赖（`package.json` 里没有它），
 * 直接 import 等于把别人的依赖树当自己的用 —— 将来 protobufjs 换实现，用例会以"模块找不到"的方式失败，
 * 而那时真正该报错的是"协议字段类型变了"。
 */
const Long = (protobuf.util as unknown as {
    Long: { fromString(value: string, unsigned?: boolean): unknown };
}).Long;

function loadRoot(): protobuf.Root {
    const schema = JSON.parse(readFileSync(assetPath('config/protoCompiled.json'), 'utf8'));
    return protobuf.Root.fromJSON(schema);
}

const root = loadRoot();

test('开战回包保留独立地图快照，homeIndex=0 合法，非法快照拒绝', () => {
    const mapInfo: CmdPvpMapInfo = { id: 'standard_4', name: '后端地图', version: 3,
        resourcePoints: [{ row: 0, column: 0, groupId: 1, resourceId: 2 }],
        unitHomeIndexes: [{ unitId: 1, homeIndex: 0 }] };
    const start = normalizeBattleStart(rsp({ mapInfo }));
    assert.deepEqual(start.mapInfo, mapInfo);
    mapInfo.unitHomeIndexes[0].homeIndex = 2;
    assert.equal(start.mapInfo.unitHomeIndexes[0].homeIndex, 0);
    assert.equal(normalizeBattleStart(rsp({ mapInfo: { ...mapInfo, version: -1 } })), null);
    assert.equal(normalizeBattleStart(rsp({ mapInfo: { ...mapInfo, unitHomeIndexes: [{ unitId: 1, homeIndex: -1 }] } })), null);
});

test('地图快照在真实静态协议与反射协议间完整互通', () => {
    const info = { id: 'standard_4', name: '后端地图', version: 3,
        resourcePoints: [{ row: 0, column: 1, groupId: 14009, resourceId: 1400901, dataBytes: Buffer.alloc(0) }],
        unitHomeIndexes: [{ unitId: 87, homeIndex: 0 }] };
    const reflected = root.lookupType(`${CMD}.CmdPvpMapInfo`);
    const compiled = protobufRoot.com.xkhy.tafang.cmd.CmdPvpMapInfo;
    assert.deepEqual(reflected.toObject(reflected.decode(compiled.encode(info).finish())), info);
    const decoded = compiled.decode(reflected.encode(reflected.fromObject(info)).finish());
    assert.deepEqual(reflected.toObject(reflected.fromObject(decoded)), info);
});

/**
 * 把注释剥掉再对源码做形状断言。
 *
 *  必须剥：代码里被**禁止**的写法常常正大光明出现在"不要这么写"的注释里
 *  （`BattleStartModel` 就写着「必须用 `Array.from` 而不是 `[...result.values()]`」），
 *  不剥注释的用例会被自己的文档绊倒。
 */
function codeOf(path: string): string {
    return readFileSync(path, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/[^\n]*/g, '');
}


// ============================================================================
// ① 协议结构
// ============================================================================

test('运行时 protobuf 含开始战斗的 4 个 message，且字段号/类型与 proto 一致', () => {
    const req = root.lookupType(`${CMD}.CmdStartBattleReqMsg`);
    const rsp = root.lookupType(`${CMD}.CmdStartBattleRspMsg`);
    const unit = root.lookupType(`${CMD}.CmdBattleUnitInfo`);
    const show = root.lookupType(`${CMD}.CmdBattleUnitShowInfo`);
    const info = root.lookupType(`${CMD}.CmdStartBattleInfo`);

    // 请求：r259「战斗协议抽取」把平铺字段抽成了 `startBattleInfo` 子消息。
    //  这条断言就是那次改形的护栏 —— 以后再动形状，这里先红。
    assert.deepEqual(Object.keys(req.fields), ['startBattleInfo', 'version']);
    assert.equal(req.fields.startBattleInfo.id, 1);
    assert.equal(req.fields.version.id, 2);
    assert.equal(req.fields.startBattleInfo.required, true);
    assert.equal(req.fields.startBattleInfo.resolvedType, info);
    assert.deepEqual(Object.keys(info.fields), ['battleType', 'battleParams']);
    assert.equal(info.fields.battleType.id, 1);
    assert.equal(info.fields.battleType.required, true);
    assert.equal(info.fields.battleType.type, 'uint32');
    assert.equal(info.fields.battleParams.id, 2);
    assert.equal(info.fields.battleParams.repeated, true);
    assert.equal(info.fields.battleParams.type, 'string');

    // 响应：battleId / seed 是这一局的命根子，code 决定成功失败
    assert.deepEqual(Object.keys(rsp.fields), ['code', 'seed', 'version', 'battleId', 'startBattleInfo', 'unitInfos', 'mapInfo']);
    assert.equal(rsp.fields.mapInfo.id, 7);
    assert.equal(rsp.fields.mapInfo.resolvedType, root.lookupType(`${CMD}.CmdPvpMapInfo`));
    assert.equal(rsp.fields.code.id, 1);
    assert.equal(rsp.fields.seed.id, 2);
    assert.equal(rsp.fields.seed.type, 'uint64');
    assert.equal(rsp.fields.battleId.id, 4);
    assert.equal(rsp.fields.battleId.type, 'string');
    assert.equal(rsp.fields.startBattleInfo.id, 5);
    assert.equal(rsp.fields.startBattleInfo.resolvedType, info, 'r259 起回带的是 startBattleInfo，不再是 reqMsg');
    assert.equal(rsp.fields.unitInfos.id, 6);
    assert.equal(rsp.fields.unitInfos.repeated, true);
    assert.equal(rsp.fields.unitInfos.resolvedType, unit);

    // 战斗单元：showInfo 是必需的，缺了分不出该渲染到左边还是右边
    assert.deepEqual(Object.keys(unit.fields), [
        'showInfo',
        'campId',
        'heroInfos',
        'artifactId',
        'artifactLevel',
        'unitId',
        'unitType',
        // r936：PVP buff 列表（另有一条用例专门钉它的结构）
        'buffInfo',
        'attrs',
        'modifyList',
        'wallLevel',
        'skinId',
        'towerInfos',
        'wallId',
        'wallSkinId',
    ]);
    assert.equal(unit.fields.showInfo.resolvedType, show);
    assert.equal(unit.fields.campId.type, 'uint32');
    assert.equal(unit.fields.heroInfos.resolvedType, root.lookupType(`${CMD}.CmdPvpHeroInfo`));
    // unitType（服务端新增）：1 玩家 / 2 机器人 / 3 怪物 / 4 玩家副本。
    //  是 optional ⇒ 老服务端不下发时读到 undefined，客户端分支前必须先兜底，
    //  别把 `undefined` 当成「玩家」直接放行。
    assert.equal(unit.fields.unitType.id, 7);
    assert.equal(unit.fields.unitType.type, 'uint32');
    assert.equal(unit.fields.unitType.optional, true);
    assert.equal(unit.fields.wallLevel.id, 11);
    assert.equal(unit.fields.wallLevel.type, 'uint32');
    assert.equal(unit.fields.wallLevel.optional, true);

    assert.deepEqual(
        Object.keys(show.fields),
        ['roleId', 'serverId', 'power', 'name', 'img', 'headFrame', 'gradeId', 'gradeScore'],
    );
    assert.equal(show.fields.roleId.type, 'uint64');
    assert.equal(show.fields.img.type, 'uint64');
});

test('r936 新增 CmdPvpBuffInfo：source(uint32) + buffs(扁平字符串)，挂在 CmdBattleUnitInfo.buffInfo=8', () => {
    const buff = root.lookupType(`${CMD}.CmdPvpBuffInfo`);
    assert.deepEqual(Object.keys(buff.fields), ['source', 'buffs']);
    assert.equal(buff.fields.source.id, 1);
    assert.equal(buff.fields.source.type, 'uint32');
    assert.equal(buff.fields.source.required, true);
    assert.equal(buff.fields.buffs.id, 2);
    assert.equal(buff.fields.buffs.repeated, true);
    // 扁平字符串数组 `[id,value,id,value]`，**不是**嵌套 message ——
    //  后端要是哪天改成 `{id,value}` 结构化，这里的 type 断言先红。
    assert.equal(buff.fields.buffs.type, 'string');

    const unitMsg = root.lookupType(`${CMD}.CmdBattleUnitInfo`);
    assert.equal(unitMsg.fields.buffInfo.id, 8, 'buffInfo 必须挂在字段 8（写错号 = 服务端下发了也解不出来）');
    assert.equal(unitMsg.fields.buffInfo.repeated, true);
    assert.equal(unitMsg.fields.buffInfo.resolvedType, buff);

    // 真跑一遍编码 → 解码：只对 schema 做字段断言抓不到「字段号错位但类型都对」这种事故
    const round = buff.decode(buff.encode(buff.create({ source: 7, buffs: ['101', '30', '102', 'x'] })).finish());
    assert.equal(round.source, 7);
    assert.deepEqual([...(round.buffs ?? [])], ['101', '30', '102', 'x'], 'value 原样是字符串，不能在编解码层被转数字');
});

test('战斗单元 attrs=9：静态协议与反射协议互通，旧包缺省为空数组', () => {
    const unit = root.lookupType(`${CMD}.CmdBattleUnitInfo`);
    const heroAttr = root.lookupType(`${CMD}.CmdPvpHeroAttrInfo`);
    const attr = root.lookupType(`${CMD}.CmdPvpAttrInfo`);
    assert.equal(unit.fields.attrs.id, 9);
    assert.equal(unit.fields.attrs.repeated, true);
    assert.equal(unit.fields.attrs.resolvedType, heroAttr);
    assert.equal(heroAttr.fields.heroId.id, 1);
    assert.equal(heroAttr.fields.heroId.type, 'uint32');
    assert.equal(heroAttr.fields.heroId.required, true);
    assert.equal(heroAttr.fields.attrs.id, 2);
    assert.equal(heroAttr.fields.attrs.repeated, true);
    assert.equal(heroAttr.fields.attrs.resolvedType, attr);
    assert.equal(attr.fields.attrId.id, 1);
    assert.equal(attr.fields.attrId.type, 'string');
    assert.equal(attr.fields.attrId.required, true);
    assert.equal(attr.fields.value.id, 2);
    assert.equal(attr.fields.value.type, 'string');
    assert.equal(attr.fields.value.required, true);

    const staticUnit = protobufRoot.com.xkhy.tafang.cmd.CmdBattleUnitInfo;
    const payload = {
        showInfo: { roleId: 1, serverId: 1, power: 0, name: '', img: 0, headFrame: 0, gradeId: 0, gradeScore: 0 },
        campId: 1, artifactId: 0, artifactLevel: 0, unitId: 1,
        attrs: [{ heroId: 101, attrs: [{ attrId: 'attack', value: '12.5' }, { attrId: 'custom', value: 'x' }] }],
    };
    const encoded = unit.encode(unit.create(payload)).finish();
    assert.deepEqual(JSON.parse(JSON.stringify(staticUnit.decode(encoded).attrs)), payload.attrs);
    const staticEncoded = staticUnit.encode(staticUnit.create(payload)).finish();
    assert.deepEqual(Array.from(staticEncoded), Array.from(encoded));
    assert.deepEqual(unit.toObject(unit.decode(staticEncoded)).attrs, payload.attrs);
    const { attrs, ...oldPayload } = payload;
    assert.deepEqual(staticUnit.decode(unit.encode(unit.create(oldPayload)).finish()).attrs, []);
});

test('战前留存服务端下发的主角皮肤，旧包和无效值沿用默认外观', () => {
    const schema = root.lookupType(`${CMD}.CmdBattleUnitInfo`);
    const staticUnit = protobufRoot.com.xkhy.tafang.cmd.CmdBattleUnitInfo;
    assert.equal(schema.fields.skinId.id, 12);
    assert.equal(schema.fields.skinId.type, 'uint32');
    const payload = unit({ skinId: 80006 });
    const decoded = staticUnit.decode(schema.encode(schema.create(payload)).finish());
    assert.equal(normalizeBattleUnit(decoded as CmdBattleUnitInfo)?.skinId, 80006);
    assert.equal(normalizeBattleUnit(unit() as CmdBattleUnitInfo)?.skinId, undefined);
    for (const skinId of [0, -1, 1.5, 0x100000000]) {
        assert.equal(normalizeBattleUnit(unit({ skinId }) as CmdBattleUnitInfo)?.skinId, undefined);
    }
});

test('normalizeBattleUnit 独立提取主角 1001，不占 8 张英雄卡名额，未下发 1001 时 captain 为空', () => {
    const eight = [68001, 68002, 68005, 68030, 68033, 68021, 68012, 68004];
    const withoutCaptain = normalizeBattleUnit(unit({
        heroInfos: eight.map(heroId => ({ heroId, level: 4 })),
    }) as CmdBattleUnitInfo);
    assert.equal(withoutCaptain?.captain, undefined);
    assert.deepEqual(withoutCaptain?.heroIds, eight);

    const captainTail = normalizeBattleUnit(unit({
        heroInfos: [
            ...eight.map(heroId => ({ heroId, level: 3 })),
            { heroId: 2001, level: 1 },
            { heroId: 2002, level: 1 },
            { heroId: 1001, level: 2 },
        ],
    }) as CmdBattleUnitInfo);
    assert.deepEqual(captainTail?.captain, { heroId: 1001, level: 2 });
    assert.deepEqual(captainTail?.heroIds, eight);

    const captainHead = normalizeBattleUnit(unit({
        heroInfos: [
            { heroId: 1001, level: 1 },
            ...eight.map(heroId => ({ heroId, level: 3 })),
        ],
    }) as CmdBattleUnitInfo);
    assert.deepEqual(captainHead?.captain, { heroId: 1001, level: 1 });
    assert.deepEqual(captainHead?.heroIds, eight);
});

test('开战城墙 ID 和皮肤 ID 保留显式零值，旧包保持缺省', () => {
    const schema = root.lookupType(`${CMD}.CmdBattleUnitInfo`);
    const staticUnit = protobufRoot.com.xkhy.tafang.cmd.CmdBattleUnitInfo;
    for (const [field, id] of [['wallId', 14], ['wallSkinId', 15]] as const) {
        assert.equal(schema.fields[field].id, id);
        assert.equal(schema.fields[field].type, 'uint32');
        assert.equal(schema.fields[field].optional, true);
    }
    for (const payload of [unit(), unit({ wallId: 0 }), unit({ wallSkinId: 2 }), unit({ wallId: 7, wallSkinId: 0, skinId: 80006 })]) {
        const decoded = staticUnit.decode(schema.encode(schema.create(payload)).finish());
        const state = normalizeBattleUnit(decoded as CmdBattleUnitInfo);
        for (const field of ['wallId', 'wallSkinId', 'skinId'] as const) {
            assert.equal(state?.[field], payload[field]);
        }
    }
    const invalid = normalizeBattleUnit(unit({ wallId: -1, wallSkinId: 0x100000000 }) as CmdBattleUnitInfo);
    assert.equal(invalid?.wallId, undefined);
    assert.equal(invalid?.wallSkinId, undefined);
});

test('战斗单元 towerInfos=13 可在静态与反射协议间往返', () => {
    const schema = root.lookupType(`${CMD}.CmdBattleUnitInfo`);
    const towerSchema = root.lookupType(`${CMD}.CmdDefenceTowerInfo`);
    const staticUnit = protobufRoot.com.xkhy.tafang.cmd.CmdBattleUnitInfo;
    assert.equal(schema.fields.towerInfos.id, 13);
    assert.equal(schema.fields.towerInfos.repeated, true);
    assert.equal(schema.fields.towerInfos.resolvedType, towerSchema);
    for (const [name, id] of [['tId', 1], ['hp', 2], ['attack', 3]] as const) {
        assert.equal(towerSchema.fields[name].id, id);
        assert.equal(towerSchema.fields[name].type, 'uint32');
        assert.equal(towerSchema.fields[name].required, true);
    }
    assert.equal(towerSchema.fields.unitSkillIds.id, 4);
    assert.equal(towerSchema.fields.unitSkillIds.type, 'uint32');
    assert.equal(towerSchema.fields.unitSkillIds.repeated, true);
    const payload = unit({
        towerInfos: [
            { tId: 69001, hp: 276, attack: 27, unitSkillIds: [30691] },
            { tId: 69004, hp: 840, attack: 0 },
        ],
    });
    const bytes = schema.encode(schema.create(payload)).finish();
    const decoded = staticUnit.decode(bytes);
    const redecoded = schema.decode(staticUnit.encode(decoded).finish());
    assert.deepEqual(normalizeBattleUnit(decoded as CmdBattleUnitInfo)?.towers, [
        { towerId: 69001, hp: 276, attack: 27, unitSkillIds: [30691] },
        { towerId: 69004, hp: 840, attack: 0 },
    ]);
    assert.deepEqual(normalizeBattleUnit(redecoded as CmdBattleUnitInfo)?.towers, [
        { towerId: 69001, hp: 276, attack: 27, unitSkillIds: [30691] },
        { towerId: 69004, hp: 840, attack: 0 },
    ]);
    const oldPacket = schema.encode(schema.create(unit())).finish();
    assert.deepEqual(normalizeBattleUnit(staticUnit.decode(oldPacket) as CmdBattleUnitInfo)?.towers, []);
    assert.deepEqual(normalizeBattleUnit(unit({
        towerInfos: [
            { tId: 0, hp: 276, attack: 27 }, { tId: 69001, hp: -1, attack: 27 },
            { tId: 69002, hp: 552, attack: 0x100000000 }, { tId: 69003, hp: 920, attack: 1.5 },
            { tId: 69002, hp: 552, attack: 43, unitSkillIds: [0, -1, 30692, 0x100000000] },
        ],
    }) as CmdBattleUnitInfo)?.towers, [
        { towerId: 69002, hp: 552, attack: 43, unitSkillIds: [30692] },
    ]);
});

test('开始战斗请求的编码口径（r259 抽子消息后，字段 1 是 message 不再是 uint32）', () => {
    const req = root.lookupType(`${CMD}.CmdStartBattleReqMsg`);
    // 内层 battleType=1001 → tag(0x08) + varint(0xE9 0x07) = 3 字节
    // 外层 startBattleInfo → tag(0x0A) + len(0x03) + 3 = 5 字节
    assert.equal(req.encode(req.create({ startBattleInfo: { battleType: ZC_BATTLE_TYPE_PVP } })).finish().byteLength, 5);
    // 再带一个 battleParams 元素 → 内层 +3（tag 0x12 + len 1 + 'a'）= 6，外层 = 2 + 6 = 8 字节
    assert.equal(
        req.encode(req.create({
            startBattleInfo: { battleType: ZC_BATTLE_TYPE_PVP, battleParams: ['a'] },
        })).finish().byteLength,
        8,
    );
    // 平铺写法在新协议下**根本编不出来**（required 的子消息为 null → 直接抛
    // `Cannot read properties of null (reading 'battleType')`）：
    // 这正是 r259 之后"点开始游戏拿不到服务端数据"的成因 —— 报错发生在发送前的编码里。
    assert.throws(
        () => req.encode(req.create({ battleType: ZC_BATTLE_TYPE_PVP } as any)).finish(),
        /reading 'battleType'/,
        '平铺载荷必须编不出来（编得出来就说明协议又变回去了）',
    );
});

test('网络层发的是嵌套载荷（不是平铺）—— r259 改形的直接护栏', () => {
    const service = codeOf('assets/script/app/battle/BattleStartService.ts');
    assert.match(service, /startBattleInfo:\s*\{\s*battleType/, '载荷必须嵌在 startBattleInfo 里');
    assert.doesNotMatch(service, /new RequestStartBattle\(\s*\{\s*battleType/, '平铺写法在 r259 之后是废包');
});

// ============================================================================
// ② 「没有 Rsp 的 MessageId，请求就发不出去」
// ============================================================================

test('请求名由 MessageId 的 *RspMsg 反推：没登记 Rsp 的 id 就发不出去', () => {
    const coder = readFileSync('assets/script/framework/net/ProtoCoder.ts', 'utf8');
    // 机制本身（不是某条协议的数值）：initMessage 去掉 "RspMsg" 得到裸名，addMessage 再拼回两个名字
    assert.match(coder, /name\s*=\s*key\.replace\(\s*"RspMsg"\s*,\s*""\s*\)/);
    assert.match(coder, /let reqName\s*=\s*name\s*\+\s*"ReqMsg"/);
    assert.match(coder, /t\._reqNameIdMap\[reqName\]\s*=\s*messageId/);
    // 发送前查的就是这张表，查不到 → getMessageId 返回 undefined → GameNet 拒发
    assert.match(coder, /t\._reqNameIdMap\[reqMsg\]/);
    assert.match(readFileSync('assets/script/app/net/GameNet.ts', 'utf8'), /不存在协议/);

    // 用真实规则从 MessageId 推一次「可发送的请求名集合」，
    // 一个已经跑通的协议必须能被推出来 —— 这是"我理解对了这条链"的证据。
    const messageId = root.lookupEnum(`${CMD}.MessageId`);
    const registered = Object.keys(messageId.values);
    const sendableReqNames = registered.map((name) => `${name.replace('RspMsg', '')}ReqMsg`);
    assert.ok(sendableReqNames.includes('CmdFormationInfoReqMsg'), '布阵请求应能从 MessageId 推出来');

    // 「开始战斗能否发送」= 「CmdStartBattleRspMsg 是否被登记」。
    //  r238 只加了 message，r256 才补上 id —— 现在是**硬断言**：
    //  谁把枚举里那行删了/改用别的名字，用例立刻变红（而不是等到点"开始游戏"才发现）。
    assert.ok(registered.includes('CmdStartBattleRspMsg'),
        'MessageId 必须登记 CmdStartBattleRspMsg：缺了这条请求发不出去');
});

// ---------------------------------------------------------------------------
// 真驱动 ProtoCoder：这才是"到底发不发得出去"的权威判定
//   上面读 JSON 只是近似 —— 运行时 `GameNet` 走的是 `ProtoCoder` + `protoCompiledStatic.ts`。
//   而这两个产物是**分开生成**的（static 由 `node tools/proto/gen_static_module.mjs` 单独产出，
//   `build_proto.bat` 里没有这一步），所以「json 对了」≠「能发」——必须单独守一道。
//   历史上正是这里出过事：proto/json 已在 18:36 刷新，static 还停在 17:55。
// ---------------------------------------------------------------------------

test('真 ProtoCoder + 真静态模块：CmdStartBattleReqMsg 已可编码（id 1785200541）', async () => {
    const coder = new ProtoCoder();
    await coder.init();

    // 这一句就是 `GameNet.createCmdClientData` 的判定依据：undefind → reject + 「不存在协议」
    const id = coder.getMessageId('CmdStartBattleReqMsg');
    assert.equal(typeof id, 'number', 'getMessageId 必须查得到：查不到就是"这条请求发不出去"');
    assert.equal(id, 1785200541, 'MessageId 登记值（协议改了要同步本条）');

    // 光有 id 没类，encode 时同样会炸
    assert.ok(coder.getProto(id) != null, 'reqMap[id] 必须是能编解码的类');
    // 响应得能反查名字，否则服务端回包会被 decodeDataById 静默丢掉
    assert.equal(coder.getRspNameById(id), 'CmdStartBattleRspMsg');

    // 真编一次：battleType=1001(uint32) 嵌在 startBattleInfo 里
    //  内层 tag(0x08)+varint(0xE9 0x07)=3；外层 tag(0x0A)+len(0x03)=2 → 5 字节
    const bytes = coder.encodeReqMgs('CmdStartBattleReqMsg', {
        startBattleInfo: { battleType: ZC_BATTLE_TYPE_PVP, battleParams: [] },
    });
    assert.ok(bytes instanceof Uint8Array);
    assert.deepEqual(Array.from(bytes), [0x0A, 0x03, 0x08, 0xE9, 0x07]);
});

test('真 ProtoCoder 能解出服务端回包：code / seed / battleId / unitInfos', async () => {
    const coder = new ProtoCoder();
    await coder.init();
    const id = coder.getMessageId('CmdStartBattleReqMsg') as number;

    const rsp = root.lookupType(`${CMD}.CmdStartBattleRspMsg`);
    // ⚠️ 必须 fromObject 而不是 create：`create()` 只做赋值不做类型转换，
    //    给 uint64 字段塞十进制字符串（'10022'）会在 encode 时炸 `Cannot read properties of undefined (reading 'low')`。
    const payload = rsp.encode(rsp.fromObject({
        code: 1,
        seed: Long.fromString('18446744073709551615'),
        version: 'v1',
        battleId: 'battle-77',
        // startBattleInfo 是 required：服务端把请求原样回带（少了它 encode 直接抛 TypeError）
        startBattleInfo: { battleType: ZC_BATTLE_TYPE_PVP, battleParams: ['a'] },
        unitInfos: [
            { campId: 1, showInfo: { roleId: '10022', serverId: 1, name: '我', power: 1234 } },
            { campId: 2, wallLevel: 0, showInfo: { roleId: '10088', serverId: 1, name: '对面', power: 4321 } },
        ],
    })).finish();

    const decoded = coder.decodeDataById(id, payload);
    assert.ok(decoded != null, 'decodeDataById 必须命中 rspMap，否则回包被静默丢弃');
    assert.equal(decoded.code, 1);
    assert.equal(decoded.battleId, 'battle-77');
    assert.deepEqual(Array.from(decoded.startBattleInfo.battleParams as string[]), ['a'], 'startBattleInfo 必须能解出来（回执）');
    // uint64 → Long：只经 toIdString 转字符串，别碰 number（超 2^53 会静默丢精度）
    assert.equal(toIdString(decoded.seed), '18446744073709551615');
    assert.equal(decoded.unitInfos.length, 2);
    assert.equal(toIdString(decoded.unitInfos[1].showInfo.roleId), '10088');
    const start = normalizeBattleStart(decoded);
    assert.ok(start);
    assert.deepEqual(start.units.map(unit => unit.buildingLevels?.wall), [undefined, 0]);
});

test('工程内所有请求类都能发出去', async () => {
    const coder = new ProtoCoder();
    await coder.init();

    const files = readdirSync('assets/script/app/generated/requestMsg').filter((f) => f.endsWith('.ts'));
    assert.ok(files.length > 0, '没扫到 requestMsg 目录，说明路径变了，这条用例已经失效');

    const actuallyUnsendable: string[] = [];
    for (const file of files) {
        const src = readFileSync(`assets/script/app/generated/requestMsg/${file}`, 'utf8');
        for (const match of src.matchAll(/return\s+'(Cmd\w+ReqMsg)'/g)) {
            const reqName = match[1];
            if (coder.getMessageId(reqName) != null) continue;
            actuallyUnsendable.push(`${reqName} (${file})`);
        }
    }

    assert.deepEqual(actuallyUnsendable, [],
        '这些请求类发不出去：MessageId 缺对应的 <Base>RspMsg，或 protoCompiledStatic.ts 没重建');
});

// ============================================================================
// ③ 协议不通不能把流程卡死
// ============================================================================
test('开始战斗请求兜硬超时、永不 reject、失败返回 null', () => {
    const service = readFileSync('assets/script/app/battle/BattleStartService.ts', 'utf8');
    assert.match(service, /export const BATTLE_START_TIMEOUT_MS\s*=\s*\d+/, '必须有硬超时常量');
    assert.match(service, /GameNet\.requestResult<CmdStartBattleRspMsg, ZCBattleStart>/);
    assert.match(service, /timeoutMs: BATTLE_START_TIMEOUT_MS/);
    assert.doesNotMatch(service, /EventMgr|msgEventProxy|export function startBattle\(/);
    const gameNet = codeOf('assets/script/app/net/GameNet.ts');
    assert.match(gameNet, /getMessageId\(messageName\)/);
    assert.match(gameNet, /if \(!messageId\)/);
    assert.match(gameNet, /sendGameRequestResult\(this\.instance, make, options,[\s\S]*?events\.execute\(event, result\)/);
});

test('matching controller only enters an authoritative battle once and composition owns adapters', () => {
    const composition = readFileSync('assets/script/app/bootstrap/matching/MatchingComposition.ts', 'utf8');
    const controller = readFileSync('assets/script/app/matching/MatchingController.ts', 'utf8');
    const model = readFileSync('assets/script/app/matching/MatchingModel.ts', 'utf8');
    assert.match(controller, /requestBattleStart\(entry\?\.battleType \?\? ZC_BATTLE_TYPE_PVP, entry\?\.battleParams \?\? \[\], this\)/);
    assert.match(controller, /GameNet\.instance\.addEvent\(BATTLE_START_SETTLED, this, this\.onBattleStartSettled\)/);
    assert.match(composition, /clearLastBattleStart\(\)/);
    assert.doesNotMatch(model + controller, /getLastBattleStart/);
    assert.match(controller, /model\.acceptBattleResult\(battle\)/);
    assert.match(model, /opponents\.length === 0/);
    assert.match(model, /if \(this\.accepted\) return MatchRejectReason\.Ignored/);
    assert.match(controller, /if \(result === MatchRejectReason\.Ignored\) return/);
    assert.match(controller, /this\.isDisposed/);
});

// ============================================================================
// ④ 边界校验（纯函数）
// ============================================================================

const show = (over: Record<string, unknown> = {}) => ({
    roleId: Long.fromString('10001', true),
    serverId: 2,
    power: 27574,
    name: '对手甲',
    img: Long.fromString('900001', true),
    headFrame: Long.fromString('0', true),
    gradeId: 3,
    gradeScore: 120,
    ...over,
});

const unit = (over: Record<string, unknown> = {}) => ({
    showInfo: show(),
    campId: 1,
    heroInfos: [{ heroId: 101, level: 5 }],
    artifactId: 7,
    artifactLevel: 2,
    ...over,
});

test('宝石修改器 ID 保序、保留重复项并过滤无效 uint64', () => {
    const parsed = normalizeBattleUnit(unit({
        modifyList: [Long.fromInt(36800122, true), Long.fromInt(0, true),
            Long.fromString('9007199254740993', true), Long.fromInt(36800123, true),
            Long.fromInt(36800122, true)],
    }) as CmdBattleUnitInfo);
    assert.deepEqual(parsed?.modifyIds, [36800122, 36800123, 36800122]);
    assert.deepEqual(normalizeBattleUnit(unit() as CmdBattleUnitInfo)?.modifyIds, []);
});

const rsp = (over: Record<string, unknown> = {}) => ({
    code: 1,
    seed: Long.fromString('1234567890123456789', true),
    version: '1.0.0',
    battleId: '20260921_2_7_pvp',
    startBattleInfo: { battleType: ZC_BATTLE_TYPE_PVP, battleParams: [] },
    unitInfos: [unit(), unit({ campId: 2, showInfo: show({ roleId: Long.fromString('20002', true), name: '对手乙' }) })],
    ...over,
}) as unknown as CmdStartBattleRspMsg;

test('响应归一化：code != 1、缺 battleId、无单元 都判为不可用', () => {
    assert.equal(normalizeBattleStart(null), null);
    assert.equal(normalizeBattleStart(rsp({ code: 2 })), null, 'code=2 是"失败"');
    assert.equal(normalizeBattleStart(rsp({ battleId: '' })), null);
    assert.equal(normalizeBattleStart(rsp({ unitInfos: [] })), null);
    // 单元全非法 == 没有单元
    assert.equal(normalizeBattleStart(rsp({ unitInfos: [unit({ campId: 0 })] })), null);

    const ok = normalizeBattleStart(rsp())!;
    assert.equal(ok.battleId, '20260921_2_7_pvp');
    assert.equal(ok.seed, '1234567890123456789', 'uint64 必须走字符串，不能经 number 丢精度');
    assert.equal(ok.units.length, 2);
});

test('英雄附加属性按卡牌升级表归一化，坏值不覆盖合法值，重复英雄逐属性后覆盖', () => {
    const info = unit({ unitId: 1, attrs: [
        { heroId: 101, attrs: [
            { attrId: 'maxHp', value: '120' }, { attrId: 'atk', value: '0' },
            { attrId: 'buildingHp', value: '360' }, { attrId: 'unknown', value: '99' },
        ] },
        { heroId: 101, attrs: [
            { attrId: 'hp', value: '180' }, { attrId: 'attack', value: 'NaN' },
            { attrId: 'buildingHp', value: '-1' }, { attrId: 'maxHp', value: '' },
        ] },
        { heroId: 102, attrs: [
            { attrId: 'attack', value: '-12.5' }, { attrId: 'maxHp', value: '-73.25' },
            { attrId: 'buildingHp', value: '-175.75' },
        ] },
        { heroId: 104, attrs: [
            { attrId: 'attack', value: '19.75' }, { attrId: 'maxHp', value: '0.5' },
            { attrId: 'buildingHp', value: '175.25' },
        ] },
        { heroId: 103, attrs: [{ attrId: 'maxHp', value: '0' }, { attrId: 'attack', value: 'Infinity' }] },
        { heroId: 0, attrs: [{ attrId: 'attack', value: '99' }] },
    ] });
    assert.deepEqual(normalizeBattleUnit(info as CmdBattleUnitInfo)?.heroAttrs, [
        { heroId: 101, attributes: { maxHp: 180, attack: 0, buildingHp: -1 } },
        { heroId: 102, attributes: { attack: -12.5, maxHp: -73.25, buildingHp: -175.75 } },
        { heroId: 104, attributes: { attack: 19.75, maxHp: 0.5, buildingHp: 175.25 } },
    ]);
    assert.deepEqual(normalizeBattleUnit(unit({ unitId: 1 }) as CmdBattleUnitInfo)?.heroAttrs, []);
});

test('英雄增量属性：statId.operation 归一到 modifiers，重复下发后覆盖前，表外 statId 仍丢弃', () => {
    const info = unit({ unitId: 1, attrs: [
        { heroId: 201, attrs: [
            { attrId: 'attack.addRate', value: '-20' },
            { attrId: 'maxHp.addRate', value: '-20' },
            { attrId: 'attack.addRate', value: '-35' },
        ] },
        { heroId: 202, attrs: [
            { attrId: 'attack', value: '120' },
            { attrId: 'maxHp.add', value: '0' },
            { attrId: 'attack.add', value: '11' },
        ] },
        { heroId: 203, attrs: [{ attrId: 'moveSpeed.addRate', value: '0.1' }] },
    ] });
    assert.deepEqual(normalizeBattleUnit(info as CmdBattleUnitInfo)?.heroAttrs, [
        //  重复的 `attack.addRate` 只留最后一条，且保持首次出现的位置。
        { heroId: 201, attributes: {}, modifiers: [
            { statId: 'attack', operation: 'addRate', value: -0.35 },
            { statId: 'maxHp', operation: 'addRate', value: -0.2 },
        ] },
        //  `maxHp.add = 0` 与 `maxHp = 0` 同样无意义 ⇒ 丢；`attack` 系列允许 0 / 负数。
        { heroId: 202, attributes: { attack: 120 }, modifiers: [
            { statId: 'attack', operation: 'add', value: 11 },
        ] },
        //  heroId 203 整条不出现：`moveSpeed.addRate` 不在服务端白名单（运行时只认 attack / maxHp），
        //  不能退化成一条空属性记录去骗下游的 `hasServerAttrs`。
    ]);
});

test('战斗单元归一化：campId 必需、heroId 去重且过滤非法', () => {
    assert.equal(normalizeBattleUnit(null), null);
    assert.equal(normalizeBattleUnit(unit({ campId: 0 }) as any), null);
    assert.equal(normalizeBattleUnit(unit({ campId: 'x' }) as any), null);
    assert.equal(normalizeBattleUnit(unit({ showInfo: undefined }) as any), null);

    const parsed = normalizeBattleUnit(unit({
        heroInfos: [{ heroId: 101, level: 1 }, { heroId: 101, level: 9 }, { heroId: 0, level: 3 }, { heroId: 202, level: 4 }],
    }) as any)!;
    assert.deepEqual(parsed.heroIds, [101, 202], '重复 heroId 只能上一次，0 要丢掉');
    assert.equal(parsed.roleId, '10001');
    assert.equal(parsed.avatarId, '900001');
    assert.equal(parsed.power, 27574);

    // 同一 campId 出现两条 → 后者覆盖，列表里只留一条
    const start = normalizeBattleStart(rsp({ unitInfos: [unit({ campId: 2 }), unit({ campId: 2, artifactId: 99 })] }))!;
    assert.equal(start.units.length, 1);
    assert.equal(start.units[0].artifactId, 99);
});

test('unitType 归一化：只认 1/2/3/4，缺省与未知值一律 undefined（不能冒充玩家）', () => {
    // 1 玩家 / 2 机器人 / 3 怪物 / 4 玩家副本
    assert.equal(normalizeBattleUnit(unit({ unitType: 1 }) as any)!.unitType, ZC_BATTLE_UNIT_TYPE.Player);
    assert.equal(normalizeBattleUnit(unit({ unitType: 2 }) as any)!.unitType, ZC_BATTLE_UNIT_TYPE.Robot);
    assert.equal(normalizeBattleUnit(unit({ unitType: 3 }) as any)!.unitType, ZC_BATTLE_UNIT_TYPE.Monster);

    // 老服务端不下发（字段缺省）⇒ undefined。这条是整条用例的重点：
    //  协议里 unitType 是 optional，谁要是写 `unitType ?? Player` 兜底，机器人就被统计成玩家。
    assert.equal(normalizeBattleUnit(unit() as any)!.unitType, undefined, '没下发 ⇒ undefined，不是玩家');
    assert.equal(normalizeBattleUnit(unit({ unitType: null }) as any)!.unitType, undefined);
    assert.equal(normalizeBattleUnit(unit({ unitType: 0 }) as any)!.unitType, undefined, '0 不映射任何类型');
    assert.equal(normalizeBattleUnit(unit({ unitType: -1 }) as any)!.unitType, undefined);
    assert.equal(normalizeBattleUnit(unit({ unitType: 9 }) as any)!.unitType, undefined, '未登记的值不猜');
    assert.equal(normalizeBattleUnit(unit({ unitType: 1.5 }) as any)!.unitType, undefined);
    assert.equal(normalizeBattleUnit(unit({ unitType: 'x' }) as any)!.unitType, undefined);

    // 纯函数入口与 normalizeBattleUnit 同一口径（别处复用时不走两套）
    assert.equal(normalizeBattleUnitType(undefined), undefined);
    assert.equal(normalizeBattleUnitType(ZC_BATTLE_UNIT_TYPE.Monster), ZC_BATTLE_UNIT_TYPE.Monster);
    assert.equal(normalizeBattleUnitType(4), ZC_BATTLE_UNIT_TYPE.PlayerCopy);
    assert.equal(normalizeBattleUnitType(0), undefined);

    // 整条链路（rsp → normalizeBattleStart）也要透传，不能在中间丢字段
    const start = normalizeBattleStart(rsp({
        unitInfos: [unit({ campId: 1, unitType: 1 }), unit({ campId: 2, showInfo: show({ roleId: Long.fromString('20002', true) }), unitType: 2 })],
    }))!;
    assert.deepEqual(start.units.map((u) => u.unitType), [ZC_BATTLE_UNIT_TYPE.Player, ZC_BATTLE_UNIT_TYPE.Robot]);
});

test('buffInfo → ZCBattleUnit.buffs：按来源分包、成对解析、顺序原样', () => {
    // 真实下发形态（2026-10-29 抓包）：key 是**属性名**，不是数字编号
    const parsed = normalizeBattleUnit(unit({
        buffInfo: [
            { source: 1, buffs: ['levelAttackRatio', '0.8', 'levelHpRatio', '0.8'] },
            { source: 2, buffs: ['levelHpRatio', '1.5'] },
        ],
    }) as any)!;
    assert.deepEqual(
        parsed.buffs.map((item) => ({ source: item.source, entries: item.entries.map((e) => [e.key, e.numeric]) })),
        [
            { source: 1, entries: [['levelAttackRatio', 0.8], ['levelHpRatio', 0.8]] },
            { source: 2, entries: [['levelHpRatio', 1.5]] },
        ],
        '两个来源各留一条；同 key 跨来源不合并；key 必须是属性名字符串',
    );

    // 老服务端不下发 buffInfo ⇒ 空数组（不是 undefined，调用方不用判空）
    assert.deepEqual(normalizeBattleUnit(unit() as any)!.buffs, []);
    assert.deepEqual(parseBattleBuffs(null), []);
    assert.deepEqual(parseBattleBuffs(undefined), []);
    assert.deepEqual(parseBattleBuffs([]), []);

    // 整条链路（rsp → normalizeBattleStart）也要透传，不能在中间把字段丢掉
    const start = normalizeBattleStart(rsp({
        unitInfos: [unit({ campId: 1, buffInfo: [{ source: 3, buffs: ['levelHpRatio', '2'] }] })],
    }))!;
    assert.deepEqual(start.units[0].buffs.map((item) => item.source), [3]);
});

test('buff 解析边界：奇数长度丢尾、空 key 整对丢、同 key 保留两条', () => {
    const flat = (list: readonly (string | null | undefined)[] | null | undefined): unknown =>
        parseBattleBuffEntries(list as any).map((e) => [e.key, e.value, e.numeric]);

    // ① 奇数长度：末位没有配对的 value，丢弃（补一个假 value 等于替服务端编数据）
    assert.deepEqual(flat(['levelHpRatio', '0.8', 'levelAttackRatio']), [['levelHpRatio', '0.8', 0.8]]);
    // ② key 为空 / 全空白：整对丢弃（只有 value 没有 key 是无主数据）
    assert.deepEqual(flat(['', '30', '   ', '9', 'levelHpRatio', '2']), [['levelHpRatio', '2', 2]]);
    // ③ 同 key 重复：保留两条，不合并 —— 前端擅自去重会把「叠加」和「服务端 bug」一起吞掉
    assert.deepEqual(
        flat(['levelHpRatio', '1', 'levelHpRatio', '2']),
        [['levelHpRatio', '1', 1], ['levelHpRatio', '2', 2]],
    );
    // ④ 空 / 非数组：一律空数组，不抛
    assert.deepEqual(flat(null), []);
    assert.deepEqual(flat(undefined), []);
    assert.deepEqual(flat([]), []);
    // ⑤ 非数字 value：条目保留（原文不动），numeric 显式 null —— 不是 0、不是 NaN
    assert.deepEqual(flat(['levelAttackRatio', 'atkUp']), [['levelAttackRatio', 'atkUp', null]]);
});

test('heroId 去重要用 Array.from 口径（构建期 Babel 展开会降级）', () => {
    const model = codeOf('assets/script/app/battle/BattleStartModel.ts');
    assert.equal(model.includes('[...'), false, '禁用展开运算符：loose 模式会降级成 [].concat(iterator)');
    assert.match(model, /Array\.from\(result\.values\(\)\)/);
});

test('敌我划分：先按本机 roleId 命中，命中不了才退回 campId 升序', () => {
    const units = normalizeBattleStart(rsp())!.units;
    assert.deepEqual(units.map((u) => u.campId), [1, 2], '归一化后按 campId 升序');

    const byRole = splitBattleUnits(units, '20002');
    assert.equal(byRole.mine?.roleId, '20002', 'roleId 命中时以它为准，不看 campId 先后');
    assert.equal(byRole.enemy?.roleId, '10001');

    const fallback = splitBattleUnits(units, undefined);
    assert.equal(fallback.mine?.campId, 1);
    assert.equal(fallback.enemy?.campId, 2);

    // roleId 没命中 → 退回 campId 升序（会 warn，但必须有结果，不能返回 null）
    const unmatched = splitBattleUnits(units, '99999');
    assert.equal(unmatched.mine?.campId, 1);
});

test('叠加到界面数据时只覆盖服务端确实给了的字段', () => {
    const base = { name: '本地对手', avatarIcon: 'img_people', power: 12345, rank: '白银', trophy: 3, artifactName: 'x', artifactIcon: 'icon_faqi', stats: [] };
    // 不传 lookup（老调用点）：段位 / 神器 / 头像一律不动，只覆盖 name / power / trophy。
    const merged = applyUnitToPlayerView(base, normalizeBattleUnit(unit() as any));
    assert.equal(merged.name, '对手甲', '昵称用服务端');
    assert.equal(merged.power, 27574, '战力用服务端');
    assert.equal(merged.avatarIcon, 'img_people', '没有 lookup 就解不出头像资源名，保留本地值而不是留空');
    assert.equal(merged.avatarRoot, undefined, '头像没换，根目录也不能被写上（否则名字/根错配 → 静默留白）');
    assert.equal(merged.rank, '白银');

    // unit 为 null（服务端没给）时原样返回
    assert.equal(applyUnitToPlayerView(base, null), base);
    // name/power 服务端没给 → 保留本地值
    const partial = applyUnitToPlayerView(base, normalizeBattleUnit(unit({ showInfo: show({ name: '', power: 0 }) }) as any));
    assert.equal(partial.name, '本地对手');
    assert.equal(partial.power, 12345);
});

test('匹配条卡牌携带服务端英雄等级：同源 unit.heroes[].level，重复英雄取最高级', () => {
    const lookup = buildMatchProfileLookup(
        null, null, null,
        [{ key: '图标_兵种_头像_测试', path: 'ui://图标_兵种_头像/测试头像' }],
        [{ id: 101, traits: { attack: '剑' }, rarity: 2, headIcon: '图标_兵种_头像_测试' }],
    );
    const base = {
        name: '', avatarIcon: '', power: 0, rank: '', trophy: 0,
        artifactName: '', artifactIcon: '', stats: [], cards: [],
    };
    const withLevels = applyUnitToPlayerView(base, normalizeBattleUnit(unit({
        heroInfos: [{ heroId: 101, level: 7 }, { heroId: 101, level: 9 }],
    }) as CmdBattleUnitInfo)!, lookup);
    assert.equal(withLevels.cards.length, 1, '同 heroId 去重成一张卡');
    assert.equal(withLevels.cards[0].id, '101');
    assert.equal(withLevels.cards[0].level, 9, '等级跟着服务端走（重复下发取最高，与 normalizeBattleHeroes 同口径）');
    // 基础数据（本地占位）里的卡牌为空：没有服务端单元时不会凭空长出等级。
    assert.equal(base.cards.length, 0);
});

test('段位/神器表 → id 解析器：查得到用表名，查不到给空串（调用方据此保留兜底）', () => {
    const lookup = buildMatchProfileLookup(
        [
            { gradeId: 1001, gradeName: '菜鸟护卫Ⅰ' },
            { gradeId: 1022, gradeName: '王牌护卫' },
            { gradeId: 0, gradeName: '脏数据' },
            { gradeId: 1002 },
        ],
        [{ artifactId: 69001, name: '希瓦的守护' }, { artifactId: 0, name: '' }],
    );
    assert.equal(lookup.gradeName(1001), '菜鸟护卫Ⅰ');
    assert.equal(lookup.gradeName(1022), '王牌护卫');
    assert.equal(lookup.gradeName(9999), '', '表里没有 → 空串（不是 undefined / "0"）');
    assert.equal(lookup.gradeName(0), '', 'id 非法的行不入表');
    assert.equal(lookup.artifactName(69001), '希瓦的守护');
    assert.equal(lookup.artifactName(69002), '');

    // 表缺失（读表失败 / 还没下发）也要能用，不抛
    const empty = buildMatchProfileLookup(null, undefined);
    assert.equal(empty.gradeName(1001), '');
    assert.equal(empty.artifactName(69001), '');
    assert.equal(empty.headArt.artName('70010'), '', '没给 head/icon 两列 → 头像恒空串（老调用点口径）');
});

test('MatchProfileLookup 接上了共用的头像解析器（两层查表本身见 head-art-model.test.ts）', () => {
    const lookup = buildMatchProfileLookup(
        null, null,
        [{ resId: 70002, type: 2, icon: '图标_头像_凯尔萨斯' }],
        [{ key: '图标_头像_凯尔萨斯', path: 'ui://图标/icon_hero_head_40010' }],
    );
    assert.equal(lookup.headArt.artName('70002'), 'icon_hero_head_40010', 'head+icon 两层接上了');
    // 缺表时**恒空串**（老调用点口径：没有头像数据 ≠ 头像错）
    assert.equal(buildMatchProfileLookup(null, undefined).headArt.artName('70010'), '');
});

test('服务端头像覆盖界面：连根目录一起换，同一次刷新不能出现名字/根错配', () => {
    const lookup = buildMatchProfileLookup(
        [{ gradeId: 1001, gradeName: '菜鸟护卫Ⅰ' }],
        [{ artifactId: 69001, name: '希瓦的守护' }],
        [{ resId: 70010, icon: '图标_头像_萨穆罗' }],
        [{ key: '图标_头像_萨穆罗', path: 'ui://图标/icon_hero_head_40018' }],
    );
    const base = {
        name: '本地对手', avatarIcon: 'img_people', power: 12345, rank: '白银', trophy: 3,
        artifactName: '本地神器', artifactIcon: 'icon_faqi', stats: [],
    };
    const withAvatar = applyUnitToPlayerView(
        base,
        normalizeBattleUnit(unit({ showInfo: show({ img: Long.fromString('70010', true) }) }) as any)!,
        lookup,
    );
    assert.equal(withAvatar.avatarIcon, 'icon_hero_head_40018', 'img(70010) 经两层表解出资源名');
    assert.equal(withAvatar.avatarRoot, ArtPaths.HEAD_ART_ROOT, '头像资源名与根目录必须成对换');
    assert.notEqual(withAvatar.avatarRoot, ArtPaths.MATCH_ART_ROOT, '服务端头像不在占位图那个目录里');

    // `img == 0`（平台头像）与「表里没有这个 id」都不该动头像 —— 也不该写 avatarRoot
    for (const img of ['0', '900001']) {
        const kept = applyUnitToPlayerView(
            base,
            normalizeBattleUnit(unit({ showInfo: show({ img: Long.fromString(img, true) }) }) as any)!,
            lookup,
        );
        assert.equal(kept.avatarIcon, 'img_people', `img=${img} 解不出资源名 → 保留占位图`);
        assert.equal(kept.avatarRoot, undefined, `img=${img} 没换头像就不能写根目录`);
    }
});

test('真表 + 磁盘：head 表每行都能解出资源名，且图确实导入到了 HEAD_ART_ROOT', () => {
    const read = (name: string): unknown => JSON.parse(readFileSync(`assets/remoteRef/${name}.json`, 'utf8'));
    // `head.json` 是行对象数组（老端那份原样转过来的），`icon.json` 是列式 {k, v}。
    const headRows = read('head') as { resId?: unknown; icon?: unknown }[];
    const iconRaw = read('icon') as { k: string[]; v: unknown[][] };
    // 不写死条目数：2026-11-20 玩家头像从 20 条扩到 35 条（T-头像表.xlsx），
    // 硬编码 20 会让「扩池」和「丢行」两种改动看起来一样。
    assert.ok(Array.isArray(headRows) && headRows.length >= 20,
        `head 表至少 20 行，实际 ${Array.isArray(headRows) ? headRows.length : '非数组'}`);
    assert.equal(iconRaw.k[0], 'key');
    const iconRows = iconRaw.v.map((row) => ({ key: row[0], path: row[1] }));

    const lookup = buildMatchProfileLookup(null, null, headRows, iconRows);
    // 目录**从 `ArtPaths.HEAD_ART_ROOT` 取**，不写死字面量：这条链最容易出的错就是
    // 资源被挪了目录而 `HEAD_ART_ROOT` 没跟着改（或反过来），写死字面量就两边都不知道。
    const root = assetPath(`${ArtPaths.HEAD_ART_ROOT}`);
    const imported = new Set(readdirSync(root));
    const missing: string[] = [];
    for (const row of headRows) {
        const id = String(row.resId);
        const art = lookup.headArt.artName(id);
        assert.ok(art, `head 表 ${id}（${row.icon}）必须能解出资源名`);
        if (!imported.has(`${art}.png`)) missing.push(`${id} → ${art}.png`);
    }
    assert.deepEqual(missing, [], `解出来的每一张都必须已在 ${root} 下（否则就是静默留白）`);
});

test('服务端个人信息参数覆盖界面：段位名 / 段位积分 / 神器名（id 经表解析）', () => {
    const lookup = buildMatchProfileLookup(
        [{ gradeId: 1001, gradeName: '菜鸟护卫Ⅰ' }],
        [{ artifactId: 69001, name: '希瓦的守护' }],
    );
    const base = {
        name: '本地对手', avatarIcon: 'img_people', power: 12345, rank: '白银', trophy: 3,
        artifactName: '本地神器', artifactIcon: 'icon_faqi', stats: [],
    };
    const withServer = normalizeBattleUnit(unit({
        artifactId: 69001,
        showInfo: show({ gradeId: 1001, gradeScore: 120 }),
    }) as any)!;

    const merged = applyUnitToPlayerView(base, withServer, lookup);
    assert.equal(merged.name, '对手甲', '昵称用服务端');
    assert.equal(merged.power, 27574, '战力用服务端');
    assert.equal(merged.rank, '菜鸟护卫Ⅰ', 'gradeId 走 grade 表换成段位名');
    assert.equal(merged.trophy, 120, '段位积分填奖杯位（服务端没有单独的奖杯字段）');
    assert.equal(merged.artifactName, '希瓦的守护', 'artifactId 走 pvpArtifact 表换成神器名');
    assert.equal(merged.avatarIcon, 'img_people', '头像给的是 id 且本工程无对应资源 → 保留本地值');

    // 不传 lookup（老调用点）：行为与以前一致，段位/神器保留本地值
    const withoutLookup = applyUnitToPlayerView(base, withServer);
    assert.equal(withoutLookup.rank, '白银');
    assert.equal(withoutLookup.artifactName, '本地神器');
    assert.equal(withoutLookup.trophy, 120, '段位积分不依赖表，有没有 lookup 都填');

    // 表里没这个 id → 保留本地值，不能把段位清成空串
    const unknown = applyUnitToPlayerView(base, normalizeBattleUnit(unit({
        showInfo: show({ gradeId: 9999 }),
    }) as any)!, lookup);
    assert.equal(unknown.rank, '白银');
});

test('Long 口径：toIdString 走字符串不丢精度，toCount 收敛非法值', () => {
    // 18446744073709551615 超过 Number.MAX_SAFE_INTEGER，走 number 会变成 18446744073709552000
    const max = Long.fromString('18446744073709551615', true);
    assert.equal(toIdString(max), '18446744073709551615');
    assert.equal(toIdString(Long.fromString('1234567890123456789', true)), '1234567890123456789');
    assert.equal(toIdString(123), '123');
    assert.equal(toIdString('abc'), 'abc');
    assert.equal(toIdString(undefined), '');
    assert.equal(toIdString(null), '');
    assert.equal(toIdString({}), '', '普通对象不能因为默认 toString 而变成 "[object Object]"');

    assert.equal(toCount(0), 0);
    assert.equal(toCount('7'), 7);
    assert.equal(toCount(Number.NaN), 0);
    assert.equal(toCount(undefined), 0);
    assert.equal(toCount(Long.fromString('300', false)), 300);

    assert.equal(toPositiveInt(5), 5);
    assert.equal(toPositiveInt(0), null);
    assert.equal(toPositiveInt(-1), null);
    assert.equal(toPositiveInt('3'), 3);
    assert.equal(toPositiveInt(undefined), null);
});

test('withTimeout 永远兑现：超时或 reject 都走 fallback', async () => {
    const never = new Promise<string>(() => { /* 永不兑现 */ });
    assert.equal(await withTimeout(never, 20, () => 'fallback'), 'fallback');

    const rejected = Promise.reject(new Error('boom'));
    assert.equal(await withTimeout(rejected, 1000, () => 'safe'), 'safe');

    // 正常兑现时不能等满超时，也不能被 fallback 覆盖
    assert.equal(await withTimeout(Promise.resolve('real'), 1000, () => 'fallback'), 'real');
});

test('battleType 取值已定：PVP 匹配局 = 1001，且集中一处', () => {
    // 已确认值（2026-09-21）。改它必须同时改这条断言 —— 值变了要让人看见，不能静默漂。
    assert.equal(ZC_BATTLE_TYPE_PVP, 1001);
    const model = readFileSync('assets/script/app/battle/BattleStartModel.ts', 'utf8');
    assert.match(model, /export const ZC_BATTLE_TYPE_PVP/, '取值必须集中一处，否则将来要满工程找字面量');
    // 调用点不许再出现裸字面量（Service 文件头的日志原文里那个 `battleType: 1` 是历史记录，
    // 所以只盯 ProcedureMatching 这个真正的调用点，别把注释也算进来）
    const caller = readFileSync('assets/script/app/matching/MatchingController.ts', 'utf8');
    assert.match(caller, /requestBattleStart\(\s*entry\?\.battleType\s*\?\?\s*ZC_BATTLE_TYPE_PVP\s*,/, '发请求必须引用常量');
    assert.doesNotMatch(caller, /battleType\s*[:=]\s*\d/, '调用点不要散落字面量');
    // Service 的默认参数同样引用常量
    assert.match(
        readFileSync('assets/script/app/battle/BattleStartService.ts', 'utf8'),
        /battleType: number = ZC_BATTLE_TYPE_PVP/,
    );
});

test('玩家副本以 unitType=4 经过真实协议编解码，同角色 ID 保留独立战斗单元', () => {
    const schema = root.lookupType(`${CMD}.CmdBattleUnitInfo`);
    const staticUnit = protobufRoot.com.xkhy.tafang.cmd.CmdBattleUnitInfo;
    const payload = unit({ campId: 1, unitId: 41, unitType: 4 });
    const copy = staticUnit.decode(schema.encode(schema.create(payload)).finish());
    const decoded = normalizeBattleUnit(copy as CmdBattleUnitInfo);
    assert.equal(decoded?.unitType, ZC_BATTLE_UNIT_TYPE.PlayerCopy);
    assert.equal(decoded?.unitType, 4);
    const start = normalizeBattleStart(rsp({
        unitInfos: [copy, unit({ campId: 2, unitId: 42, unitType: 1 })],
    }) as CmdStartBattleRspMsg);
    assert.ok(start && decoded);
    const sides = splitBattleUnits(start.units, decoded.roleId);
    assert.equal(sides.mine?.unitId, 42);
    assert.equal(sides.enemy?.unitId, 41);
    assert.equal(sides.enemy?.unitType, ZC_BATTLE_UNIT_TYPE.PlayerCopy);
});

test('applyUnitToPlayerView 兼容省略可选 heroes 字段的 ZCBattleUnit，不抛 TypeError', () => {
    const lookup = buildMatchProfileLookup(
        [{ gradeId: 1001, gradeName: '菜鸟护卫Ⅰ' }],
        [{ artifactId: 69001, name: '希瓦的守护' }],
    );
    const base = {
        name: '本地对手', avatarIcon: 'img_people', power: 12345, rank: '白银', trophy: 3,
        artifactName: '本地神器', artifactIcon: 'icon_faqi', stats: [],
    };
    const withoutHeroes = {
        campId: 2,
        unitId: 9,
        roleId: '20002',
        serverId: 1,
        name: '省略阵容',
        power: 5000,
        avatarId: '0',
        headFrameId: '0',
        gradeId: 1001,
        gradeScore: 80,
        heroIds: [],
        artifactId: 69001,
        artifactLevel: 1,
        buffs: [],
    };
    const out = applyUnitToPlayerView(base, withoutHeroes, lookup);
    assert.equal(out.name, '省略阵容');
    assert.equal(out.rank, '菜鸟护卫Ⅰ');
    assert.equal(out.cards, undefined);
});
