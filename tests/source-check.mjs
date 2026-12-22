import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('../index.js', import.meta.url), 'utf8');
const imports = {};
for (const [, path] of source.matchAll(/from '(\.\/core\/[^']+)'/g)) {
  Object.assign(imports, await import(new URL(`../${path}`, import.meta.url)));
}
const executable = source
  .replace(/import\s*\{[\s\S]*?\}\s*from\s*'[^']+';/g, '')
  .replaceAll('import.meta.url', JSON.stringify(new URL('../index.js', import.meta.url).href))
  .replace('export async function onActivate', 'async function onActivate')
  .replace(/\nscheduleBootstrap\(\);\s*$/, '');

function runtime() {
  const calls = { timers: new Map(), prompts: [], warnings: [], queued: [] };
  const host = { extensionSettings: {}, chat: [], saveSettingsDebounced() {} };
  let clock = 1_000_000;
  let timerId = 0;
  class TestDate extends Date { static now() { return clock; } }
  const context = vm.createContext({
    ...imports, console, window: {}, AbortController, URL,
    Date: TestDate,
    SillyTavern: { getContext: () => host },
    toastr: { warning: (...args) => calls.warnings.push(args) },
    setTimeout(fn, delay) { calls.timers.set(++timerId, { fn, delay }); return timerId; },
    clearTimeout(id) { calls.timers.delete(id); },
  });
  vm.runInContext(executable, context, { filename: 'index.js' });
  return {
    context, host, calls,
    run: code => vm.runInContext(code, context),
    advance: ms => { clock += ms; },
  };
}

const sample='<story_analysis>\n## Phase 7\n[x] `<context>` 正文\n[x] 末尾附上 `<status>` 与 `<choices>`。\n## Phase 落笔\nChecklist passed. Write now.\n</story_analysis>\n<context>\n<title>\nTime: 2025年05月23日 星期五 18:38\n</title>\n正文测试。\n<TM alias="甲" time="19:16">已到。</TM>\n最后一段。\n</context>\n<choices>未发生</choices>\n<status>不应入库</status>';
import {inspectFloor,blockedSource} from '../core/source-check.js';
import {storyClock,resolveClock} from '../core/story-clock.js';
import {extractNarrativeSource,narrativeText} from '../core/memory-presentation.js';
import {rebuildTimelineState} from '../core/time-engine.js';
const tags=['context','content'];
const expected='2025年5月23日 19:16';
const body='<abstract><Nub>1</Nub><Title>到站</Title><Time>未明</Time><Pln>车站</Pln><Per>甲</Per><Cond>甲发来抵达消息。</Cond></abstract>';
test('literal context and choices in planning never capture or erase real text',()=>{
 for(const index of [0,1,502]){
  const {text}=inspectFloor(sample,tags,index);
  assert.match(text,/正文测试/);
  assert.match(text,/甲 19:16/);
  assert.match(text,/最后一段/);
  assert.doesNotMatch(text,/未发生|不应入库|Phase|Checklist/);
  const masked=extractNarrativeSource(sample,tags);
  assert.equal(masked.length,sample.length);
  assert.equal(masked.indexOf('最后一段'),sample.indexOf('最后一段'));
 }
});
test('opening and later clocks consume actual title then active message time',()=>{
 for(const index of [0,1,60]){
  const ev=storyClock(sample,tags,index);
  assert.equal(ev.start,'2025年5月23日 18:38');
  assert.equal(ev.end,expected);
  for(const model of ['','未明','18:38','2026年1月5日 23:12']) assert.equal(resolveClock(ev,model),expected);
 }
});
test('first plain greeting, date only, subsequent day and distractors',()=>{
 assert.equal(storyClock('2025年05月23日 18:38，列车进站。',tags,0).end,'2025年5月23日 18:38');
 const raw='<context>时间：2025年5月23日\n明天约好22:30。\n此刻是19:16。昨天晚上23:59。</context><choices>Time: 23:58</choices>';
 assert.equal(storyClock(raw,tags,1).end,expected);
 assert.equal(storyClock('<context>时间：2025年5月23日</context>',tags,0).end,'2025年5月23日');
 assert.equal(rebuildTimelineState([{time:expected},{time:storyClock('<context>Time: 次日 08:10</context>',tags,2).end}]).currentRaw,'2025年5月24日 08:10');
});
test('missing source blocks only this version, without falling back to planning',()=>{
 const raw='<story_analysis><context>仅供规划</context></story_analysis><choices>未发生</choices>';
 for(const i of [0,3]) assert.equal(inspectFloor(raw,tags,i).text,'');
 assert.equal(inspectFloor('<context>没闭合',tags,2).text,'');
 const item={sourceBlock:{hash:'a',tags:'b'}};
 assert.ok(blockedSource(item,{rawHash:'a'},'b'));
 assert.ok(!blockedSource(item,{rawHash:'c'},'b'));
 assert.ok(!blockedSource(item,{rawHash:'a'},'other'));
 const r=runtime();assert.ok(r.run("summaryErrorIsNonRetryable({code:'AM_SOURCE_EMPTY'})"));
 assert.ok(!r.run("summaryErrorIsNonRetryable('Secondary API 503')"));
});
test('actual prompt and XML commit on opening, read-through for prior records',()=>{
 const r=runtime();
 r.context.row={index:0,key:'k',text:sample,rawHash:'hash',role:'assistant',turnText:'【AI回复｜第0楼｜甲】\n'+sample};
 r.context.item={rawHash:'hash',body,status:'ready',key:'k',floor:0};
 const result=r.run('validateGodlogCandidate(item.body,row)');
 assert.equal(result.ok,true);
 assert.ok(result.block.includes('<Time>'+expected+'</Time>'));
 const prompt=r.run('validGodlogMaterials=()=>[];collectWorldCanon=()=>[];collectCharacterCanon=()=>[];buildGodlogPrompt({processing:{}},row,{number:1})');
 assert.ok(prompt.includes(expected));assert.ok(prompt.includes('最后一段'));
 assert.doesNotMatch(prompt,/不应入库|Phase 7|Checklist/);
 assert.ok(r.run('timedView(item,row).body').includes(expected));
 assert.equal(r.context.item.body,body);
 assert.equal(r.run('timedView({...item,editedAt:123},row).body'),body);
 assert.equal(r.run('timedView(item,{...row,rawHash:"changed"}).body'),body);
 r.run('isGodlogReady=()=>true;currentRowForGodlog=()=>row;globalThis.data={godlogs:[item],codex:{}};refreshTimelineFromGodlogs(data)');
 assert.equal(r.run('data.codex.currentTime'),expected);
});
test('inline text messages, explicit next day, backwards timestamps',()=>{
 assert.equal(storyClock('<context><title>Time: 2025-05-23 18:38</title>屏幕亮起<TM time="19:16">到了</TM></context>',tags,0).end,expected);
 assert.equal(storyClock('<context><title>Time: 2025-05-23 18:38</title>\n次日早晨 08:02，出发。</context>',tags,0).end,'2025年5月24日 08:02');
 assert.equal(storyClock('<context><title>Time: 2025-05-23 18:38</title>\n<TM time="12:01">过去的短信</TM></context>',tags,0).end,'2025年5月23日 18:38');
});
