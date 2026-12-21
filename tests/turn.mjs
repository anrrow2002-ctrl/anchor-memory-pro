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

import { extractNarrativeSource, narrativeText, fitRecentFloors } from '../core/memory-presentation.js';
import { rebuildTimelineState } from '../core/time-engine.js';
import { sceneClock } from '../core/turn-evidence.js';
import { estimateTextTokens } from '../core/runtime-controls.js';

test('XML variants, comments, hidden reasoning and UTF16 alignment',()=>{
  const raw='<!--<content>假</content>-->&lt;think&gt;<context>错</context>&lt;/think&gt;＜CONTENT＞真🌊＜/CONTENT＞&lt; context &gt;后文&lt;/ context &gt;';
  const result=extractNarrativeSource(raw);
  assert.equal(result.length,raw.length);
  assert.equal(result.indexOf('真'),raw.indexOf('真'));
  assert.equal(narrativeText(result).replace(/\s/g,''),'真🌊后文');
  assert.equal(narrativeText(extractNarrativeSource('<think><content>秘密</content>')),'');
  assert.equal(narrativeText(extractNarrativeSource('<content>不完整')),'');
});
test('only labelled clocks outside hidden text',()=>{
  assert.equal(sceneClock('<think><time>12:00</time></think>\n时间：次日清晨\n<content>甲</content>'),'次日清晨');
  assert.equal(sceneClock('<time>12:00</time><time>13:00</time>'),'');
});
test('walking across is not a flashback, explicit flashback leaves clock intact',()=>{
  const t=rebuildTimelineState([{time:'2024年2月28日'},{time:'次日早晨',body:'她走过去。'},{time:'2020年3月4日',body:'回忆'}]);
  assert.match(t.currentRaw,/2月29日/);
});
test('backfill at 301 uses prior dated floors, not future manual or real dates',()=>{
  const r=runtime();
  const prompt=r.run("validGodlogMaterials=()=>Array.from({length:500},(_,i)=>({row:{index:i},godlog:{body:'<abstract><Nub>1</Nub><Time>春季</Time><Pln>小屋</Pln><Cond>事件'+i+'</Cond></abstract>'}})); collectCharacterCanon=()=>[];collectWorldCanon=()=>[];buildGodlogPrompt({timeline:{manualOverride:{floor:432,currentPlace:'未来'}}},{index:301,text:'<content>拿走钥匙</content>',sendDate:'现实时间123'}, {number:8})");
  assert.match(prompt,/事件300/);
  assert.doesNotMatch(prompt,/事件301|事件499|地点：未来|现实时间123/);
  assert.match(prompt,/拿走钥匙/);
});
test('long turn rejects generic one-liner, short turn and archived validation survive',()=>{
  const r=runtime();
  r.run("globalThis.sample='<abstract><Nub>1</Nub><Title>相遇</Title><Time>晚上</Time><Pln>街道</Pln><Per>甲</Per><Cond>他们说了话。</Cond></abstract>'");
  assert.equal(r.run("validateGodlogCandidate(sample,{index:3,text:'<content>'+Array.from({length:50},(_,i)=>i+'号旅客把车票交给了列车员。').join('')+'</content>'}).ok"),false);
  assert.equal(r.run("validateGodlogCandidate(sample,{index:3,text:'<content>嗯。</content>'}).ok"),true);
  assert.equal(r.run("validateGodlogCandidate(sample,null).ok"),true);
});
test('limited recent budget retains latest evidence in order',()=>{
  const text='【近期事件】\n'+Array.from({length:400},(_,i)=>'第'+i+'楼：甲归还钥匙。乙离开。').join('\n\n');
  const fit=fitRecentFloors(text,160);
  assert.match(fit,/第398楼.*\n第399楼/);
  assert.ok(estimateTextTokens(fit)<=160);
});
test('mixed raw and summary entries are ordered by actual source floor',()=>{
  const r=runtime();
  const text=r.run("refreshCoverageMaps=()=>{};settings=()=>({keepRecent:1});godlogForRow=(d,r)=>r.index===2?null:{body:'摘要'};isGodlogReady=Boolean;rawFallbackEligible=()=>true;rawFallbackTextForRow=()=> '补充';compactGodlogMemoryText=()=> '摘要';injectionRef=()=>({});buildRecentFactsInjection({},[1,2,3,4].map(index=>({key:String(index),index,role:'assistant'})),{commit:false})");
  assert.match(text,/第1楼：摘要[\s\S]*第2楼（原文）：补充[\s\S]*第3楼：摘要/);
  assert.doesNotMatch(text,/第4楼/);
});
