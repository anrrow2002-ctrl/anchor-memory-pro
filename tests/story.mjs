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

import {storyEntries,storyRecall,fitStory,filterStory} from '../core/story-index.js';
import {estimateTextTokens} from '../core/runtime-controls.js';
const field=(body,k)=>body[k]||'';
const material=(index,Cond)=>({row:{index,key:'k'+index},godlog:{id:'id'+index,body:{Cond}}});
const snow='小宁答应小雨，等下雪就一起去看海。';
const query={lastUser:'窗外终于下雪了。'};
const many=Array.from({length:500},(_,i)=>material(i,i===20?snow:'小宁在客厅读了第'+i+'页书。'));
test('500 floors retrieve the snow promise but not unrelated history',()=>{
 const entries=storyEntries(many,field);
 assert.deepEqual(storyRecall(entries,query).map(x=>x.floor),[20]);
 assert.equal(storyRecall(entries,{lastUser:'小宁今天做什么？'}).length,0);
 assert.equal(storyRecall(entries,query,new Set(['k20'])).length,0);
 assert.equal(filterStory(entries,'约定与线索','小雨 看海').length,1);
});
test('cancellation retained atomically and tentative plans do not settle it',()=>{
 for(const [line,linked] of [['小宁取消了去看海的约定。',true],['小宁并未兑现看海的约定。',false],['小宁如约带小雨去看海。',true],['小宁取消了晚餐。',false]]){
 const entries=storyEntries([...many,material(501,line)],field);
 const hit=storyRecall(entries,query)[0];
 assert.equal(Boolean(hit.later),linked,line);
 const body='【相关】\n'+hit.text;
 assert.equal(fitStory(body,estimateTextTokens(body)-1),'');
 assert.equal(fitStory(body,estimateTextTokens(body)),body);
 }
});
test('revision invalidates the index and third party settings survive migration',()=>{
 const m=material(1,snow);
 assert.equal(storyRecall(storyEntries([m],field),query).length,1);
 m.godlog.body={Cond:'在花园浇花。'};
 assert.equal(storyRecall(storyEntries([m],field),query).length,0);
 for(const [original,expected] of [[8000,2800],[5100,5100]]) {
 const r=runtime();
 r.host.extensionSettings.anchor_memory={settingsVersion:'1.1.4-rp.7',memoryMaxTokens:original,useDynamicRecall:true,godlogRules:'我的自定义规则'};
 assert.equal(r.run('settings().memoryMaxTokens'),expected);
 assert.equal(r.run('settings().useDynamicRecall'),true);
 assert.equal(r.run('settings().godlogRules'),'我的自定义规则');
 }
});
test('actual prompt assembly under pressure, opt-out, preview isolation',async()=>{
 const r=runtime();
 r.host.chat=[{is_user:true,mes:query.lastUser}];
 r.context.materials=many.map(({row,godlog})=>({row:{...row,role:'assistant'},godlog:{...godlog,body:'<abstract><Nub>1</Nub><Cond>'+godlog.body.Cond+'</Cond></abstract>'}}));
 r.run("syncGodlogsWithChat=()=>{};memoryData=()=>({godlogs:materials.map(x=>x.godlog),relationshipTable:{}});chatRows=()=>materials.map(x=>x.row);validGodlogMaterials=()=>materials;trackedCharacterLabel=()=>'';injectionCodex=()=>null;buildRecentFactsInjection=()=>Array.from({length:90},(_,i)=>'第'+(400+i)+'楼：这里发生了第'+i+'件特别重要的事情。').join('\\n');anchorEventInjectionBlock=()=>Array.from({length:200},(_,i)=>'本章出现了第'+i+'件重要的事情。').join('');compactPeopleMemory=()=>'';importantItemsInjectionBlock=()=>'';estimateKeptNarrativeTokens=()=>0;settings().adaptiveTokenBudget=false");
 for(const limit of [1600,2800,4400]) {
 const result=await r.run('settings().memoryMaxTokens='+limit+';buildPromptReadyInjection()');
 assert.ok(estimateTextTokens(result)<=limit);
 assert.ok(result.includes(snow));
 assert.equal(r.run('state.lastMemoryBudget.storyHits.length'),1);
 assert.ok(result.includes('第489楼'));
 const preview=await r.run('settings().storyLookup=false;buildPromptReadyInjection(undefined,{commit:false})');
 assert.ok(!preview.includes(snow));
 assert.equal(r.run('state.lastPromptInjection'),result);
 r.run('settings().storyLookup=true');
 }
});
import {fitChapters} from '../core/story-index.js';
import {createStoryPanel} from '../core/story-panel.js';
test('tight main plot includes the latest chapter and preserves order',()=>{
 const input='【主线】\n'+Array.from({length:14},(_,i)=>'### 分段'+i+'\n小宁在第'+i+'天取走了信物。').join('\n');
 const fit=fitChapters(input,80);
 assert.match(fit,/分段0[\s\S]+分段13/);
 assert.ok(estimateTextTokens(fit)<=80);
});
test('dashboard, search, pagination, profile selection and plain text source',async()=>{
 class El {
  constructor(tag){this.tag=tag;this.value='';this.children=[];this.dataset={};}
  append(...items){this.children.push(...items);}
  setAttribute(k,v){this[k]=v;}
  replaceChildren(){this.children=[];}
  querySelector(t){return this.children.find(c=>c.tag===t);}
 }
 const ids={},html=await readFile(new URL('../settings.html',import.meta.url),'utf8');
 for(const [,id] of html.matchAll(/ id="(am_story_\w+)"/g)){
   assert.ok(!ids['#'+id]);ids['#'+id]=new El('div');
 }
 const buttons=[...html.matchAll(/data-am-limit="(\d+)"/g)].map(m=>Object.assign(new El('button'),{dataset:{amLimit:m[1]}}));
 globalThis.document={createElement:t=>new El(t)};
 let limit,changed,opened;
 try{
 const render=createStoryPanel({querySelector:k=>ids[k],querySelectorAll:()=>buttons},{limit:x=>limit=x,toggle:x=>changed=x,open:x=>opened=x,source:()=>'<b>原文</b>'});
 const entries=storyEntries(many,field);
 render({entries,hits:storyRecall(entries,query),budget:{usedTokens:900,budgetTokens:2800},limit:2800,enabled:true,configured:true,running:true,chat:1});
 assert.equal(buttons[1]['aria-pressed'],'true');
 buttons[0].onclick();assert.equal(limit,1600);
 ids['#am_story_toggle'].checked=false;ids['#am_story_toggle'].onchange();assert.equal(changed,false);
 ids['#am_story_next'].onclick();assert.match(ids['#am_story_count'].textContent,/2 \/ 63/);
 const search=ids['#am_story_search'];search.value='看海';search.oninput();
 const feed=ids['#am_story_feed'];assert.equal(feed.children.length,1);
 const card=feed.children[0];card.querySelector('div').querySelector('button').onclick();assert.equal(opened,'id20');
 const details=card.querySelector('details');details.open=true;details.ontoggle();
 assert.equal(details.querySelector('p').textContent,'<b>原文</b>');
 }finally{delete globalThis.document;}
});
