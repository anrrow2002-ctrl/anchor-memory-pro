import { estimateTextTokens } from './runtime-controls.js';

const cached = new WeakMap();
const promise = /答应|约定|承诺|说好|许诺|发誓|保证|约好|等.{1,12}就|尚未|未解|待查|欠下|线索|谜团|未兑现/;
const outcome = /取消约定|约定取消|约定作废|已作废|放弃了|兑现了|已兑现|如约|履行了|已履行|取消了|作废|已取消|解开了|已解决|已经归还|已归还|失约|毁约|不再履行/;
const uncertain = /还没|没有|并未|尚未|如果|计划|打算|梦境|假如|回忆|能否|想要|是否|未能|预计|准备|不会|并非|据说|[?？]/;
const fact = /身份|秘密|真名|原来是|得知|发现|承认|告知|属于|保管|持有|交给|交还|归还|赠给|转交|成为|结婚|分手|订婚|恋人|过敏|害怕|喜欢|从未|不再|禁止|拒绝/;
const noise = new Set('他们 她们 我们 你们 一个 一直 自己 看着 起来 什么 还是 这个 那个 然后 知道 没有 今天 有些 现在 眼睛 轻轻 时候 终于 窗外 突然 说了 说道 他的 她的 你的 我的 已经 一起 一下 出去 之前 之后 这里 那里 怎么 不过 好像 真的 只是 可以 不能 还有 记得 当时 这次 想起 那天 对方 当年 这件 事情 那个 那次 这样'.split(' '));
function terms(text) {
  const result = new Set();
  for (const [word] of text.toLowerCase().matchAll(/[\u3400-\u9fff]+|[a-z0-9]{3,}/g)) {
    if (/^[a-z0-9]/.test(word)) {result.add(word);continue;}
    for (let i=0;i<word.length-1;i++) {
      const bit=word.slice(i,i+2);
      if (!noise.has(bit) && !/[了的着和吗呢啊呀吧你我她他这那]/.test(bit)) result.add(bit);
    }
  }
  return result;
}
function classify(line) {
  if (outcome.test(line) && !uncertain.test(line)) return '进展';
  if (promise.test(line) && !/没答应|未答应|拒绝承诺|从未答应|并未承诺/.test(line)) return '约定与线索';
  if (fact.test(line)) return '长期事实';
  return '经历';
}
function readEntry(g,field) {
  const old=cached.get(g);
  if(old && old.body===g.body) return old;
  const pick=k=>field(g.body,k).trim();
  const title=pick('Title'), time=pick('Time'), place=pick('Pln'), who=pick('Per'), cond=pick('Cond');
  const parts=cond.replace(/[\r\n]+/g,'。').split(/(?<=[。！？；])(?=[^”」』])/u).map(x=>x.trim()).filter(Boolean);
  const lines=parts.map(line=>({line,kind:classify(line),words:terms(line)}));
  const item={body:g.body,title,time,place,who,cond,lines,search:[title,time,place,who,cond].join(' ').toLowerCase()};
  cached.set(g,item);
  return item;
}
export function storyEntries(materials,field) {
  return materials.map(({godlog,row})=>({...readEntry(godlog,field),floor:row.index,id:godlog.id,key:row.key}))
    .filter(e=>e.cond && e.cond!=='未明').sort((a,b)=>a.floor-b.floor);
}
function common(a,b) {
  return [...a].filter(t=>b.has(t));
}
function linked(first,next) {
  const same=common(first.words,next.words).filter(k=>!promise.test(k) && !outcome.test(k));
  return same.length>=2 || (same.length===1 && /看海|戒指|车票|钥匙|信物|婚礼|项链|欠款|合约/.test(same[0]));
}
export function storyRecall(entries,query,skip=new Set(),limit=4) {
  const requested=terms(String(query.lastUser||'').slice(-800));
  const nearby=terms(String(query.semanticQuery||'').slice(-400));
  if(!requested.size && !nearby.size) return [];
  const candidates=[], count=new Map();
  for(const e of entries) {
    const found=new Set();
    for(const p of e.lines) {
      for(const w of p.words) if(requested.has(w)||nearby.has(w)) found.add(w);
    }
    for(const w of found) count.set(w,(count.get(w)||0)+1);
  }
  for(const e of entries) {
    if(skip.has(e.key)) continue;
    for(const p of e.lines) {
      if(p.line.length<4 || p.line.length>220) continue;
      const direct=common(p.words,requested);
      const hits=direct.length?direct:common(p.words,nearby);
      if(!hits.length) continue;
      const rare=hits.filter(w=>count.get(w)<=Math.max(2,entries.length*.06));
      const important=p.kind==='约定与线索'||p.kind==='长期事实';
      if(!rare.length && hits.length<3) continue;
      if(hits.length<2 && (!important || !direct.length)) continue;
      if(!direct.length && !important && rare.length<3) continue;
      const score=(direct.length?4:0)+Math.min(5,rare.length)*2+Math.min(4,hits.length)+(important?2:0);
      candidates.push({...p,e,score,reason:(direct.length?'当前消息':'近文')+'提到「'+(rare[0]||hits[0])+'」'});
    }
  }
  candidates.sort((a,b)=>b.score-a.score||b.e.floor-a.e.floor);
  const selected=[], seen=new Set(), floors=new Set();
  for(const c of candidates.slice(0,48)) {
    const sig=c.line.replace(/[\s。，！、“”]/g,'');
    if(seen.has(sig)||floors.has(c.e.floor)) continue;
    let later;
    if(c.kind==='约定与线索') {
      for(let i=entries.length-1;i>=0 && entries[i].floor>=c.e.floor;i--){
        const other=entries[i].lines.find((x,j)=>x.kind==='进展' && (entries[i]!==c.e || j>entries[i].lines.findIndex(t=>t.line===c.line)) && linked(c,x));
        if(other){later={e:entries[i],line:other.line};break;}
      }
    }
    if(later && floors.has(later.e.floor)) continue;
    const label=later?'相关后文':c.kind==='约定与线索'?'后续待核对':'当时记录';
    const text='第'+c.e.floor+'楼 · '+c.kind+'｜'+c.line+
      (later?' → '+label+'第'+later.e.floor+'楼：'+later.line:'（'+label+'）');
    if(estimateTextTokens(text)>280) continue;
    selected.push({text,line:c.line,id:c.e.id,floor:c.e.floor,reason:c.reason,later:later?.e.id,kind:c.kind});
    seen.add(sig);floors.add(c.e.floor);
    if(later) floors.add(later.e.floor);
    if(selected.length>=limit) break;
  }
  return selected;
}

export function fitStory(value,budget) {
  const [header,...lines]=value.split('\n');
  let result='';
  for(const line of lines) {
    const next=(result||header)+'\n'+line;
    if(estimateTextTokens(next)<=budget) result=next;
  }
  return result;
}
export function filterStory(entries,category,query) {
  const words=query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return entries.filter(e=>(!category||e.lines.some(p=>p.kind===category))
    && words.every(w=>e.search.includes(w)||String(e.floor)===w));
}

// Keep a section label with its sentences. Give newest and oldest groups a slot
// before spending the remaining allowance on the intervening chapters.
export function fitChapters(value,budget) {
  if (estimateTextTokens(value)<=budget) return value;
  const [header,...lines]=value.split('\n');
  const chapters=[];
  let section;
  for(const line of lines) {
    if(/^### /.test(line)) {section={label:line,parts:[],kept:[]};chapters.push(section);continue;}
    if(!section){section={label:'',parts:[],kept:[]};chapters.push(section);}
    if(line.trim()) section.parts.push(line);
  }
  const order=chapters.slice().reverse();
  if(order.length>2) order.splice(1,0,order.pop());
  const render=()=>[header,...chapters.filter(x=>x.kept.length).flatMap(x=>[x.label,...x.kept])].filter(Boolean).join('\n');
  let room=budget-estimateTextTokens(header)-2;
  for(let i=0;room>0 && order.some(x=>x.parts.length>i);i++){
    for(const x of order) {
      const line=x.parts[i];
      if(!line) continue;
      const cost=estimateTextTokens((x.kept.length?'':x.label+'\n')+line+'\n');
      if(cost<=room) {x.kept.push(line);room-=cost;}
    }
  }
  return chapters.some(x=>x.kept.length)?render():'';
}
