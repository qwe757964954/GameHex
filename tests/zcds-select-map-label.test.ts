import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
    configureZCMap,
    ZC_DEPTH_TENDENCY,
    ZC_MAP_REGIONS,
    ZC_TENDENCY_TEXT,
    type ZCMapLayout,
} from '../assets/script/app/zcds/model/ZCGameModel';
import { assetPath } from './helpers/asset-paths';

/**
 * 自选出生点地图的「文字」口径。
 *
 * 2026-12-14 用户「删除这几个提示气泡和文案」⇒ 棋盘上的 `前区·速攻 / 中区·控场 / 后区·发育`
 * 区域气泡（`ZCSpawnRegionHintOverlay` + `SpawnRegionHint.prefab`）已整条链删除，连同
 * 【收回提示】开关一起。文件名沿用（这里只剩两条与气泡无关的文案约定）：
 *   1. 自选主城地图不在正式战斗地块上写金币/资源文字（选点阶段要藏资源种类）；
 *   2. 地图数据里 `regions[].text` 不许带 "???" 占位，归一化后必须是 `ZC_TENDENCY_TEXT` 的正经词。
 */

const hexView = readFileSync('assets/script/app/zcds/view/ZCHexView.ts', 'utf8');
const renderWorld = readFileSync('assets/script/app/zcds/view/ZCGameRenderWorld.ts', 'utf8');

test('自选主城地图不在正式战斗地块上显示金币等资源文字', () => {
  assert.match(hexView, /hideNeutralResourceLabel\?: boolean/);
  assert.match(hexView, /resourceVisual && !hideNeutralResourceLabel/);
  assert.match(renderWorld, /renderArgs\.hideNeutralResourceLabel = frame\.mapConfig\.cityMode === ZCCityMode\.Select/);
});

/**
 * 选点阶段棋盘上那行小字 = **区域名标签**（`前区·速攻` 这种），画在 `map.regions` 的锚点格上。
 *
 * 2026-10-10 修的这一版：`river_custom_new.json` 的 6 个 region 原本自带 `"text": "???"`，
 * 而 `ZCMapConfig` 的归一化是
 *   `text: typeof region.text === 'string' ? region.text : ZC_TENDENCY_TEXT[tendency]`
 * —— **只要 JSON 给了字符串就用它**，好好的兜底文案被顶掉，界面上就是一团「前区·???」。
 * 这条用例同时钉住两侧：地图数据不许再带占位 text，且归一化后的文案必须是兜底表里的正经词。
 * （气泡本体 2026-12-14 已删，但地图数据与归一化仍是真源，这条继续有效。）
 */
test('★河道自选图的区域文案由 tendency 推导，落盘的 "???" 占位必须清掉', () => {
    const layout = JSON.parse(readFileSync(assetPath('config/maps/river_custom_new.json'), 'utf8')) as ZCMapLayout;
    assert.ok(Array.isArray(layout.regions) && layout.regions.length > 0, '河道自选图必须圈了区域');
    for (const region of layout.regions!) {
        assert.equal(region.text, undefined,
            `区域 ${region.section}/${region.depth} 不该自带 text（会顶掉 ZC_TENDENCY_TEXT 兜底）`);
    }

    configureZCMap(layout);
    assert.equal(ZC_MAP_REGIONS.length, layout.regions!.length, '归一化后区域数应与地图一致');
    for (const region of ZC_MAP_REGIONS) {
        const tendency = region.tendency ?? ZC_DEPTH_TENDENCY[region.depth];
        assert.equal(region.text, ZC_TENDENCY_TEXT[tendency],
            `区域 ${region.section}/${region.depth} 的文案应取 ZC_TENDENCY_TEXT[${tendency}]`);
        assert.doesNotMatch(String(region.text), /\?/, '区域文案里不许再有问号占位');
    }
});
