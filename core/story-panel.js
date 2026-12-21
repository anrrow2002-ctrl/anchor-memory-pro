import { filterStory } from './story-index.js';

export function createStoryPanel(root,actions) {
  const get=id=>root.querySelector('#am_story_'+id);
  const make=(tag,text,cls)=>{
    const node=document.createElement(tag);
    node.textContent=text;
    if(cls) node.className=cls;
    return node;
  };
  function evidence(id) {
    const details=make('details','');
    details.append(make('summary','核对原文'));
    details.ontoggle=()=>{
      if(details.open && !details.querySelector('p')) details.append(make('p',actions.source(id)||'当前版本暂无可核对的原文。'));
    };
    return details;
  }
  let records=[], page=0, chatId=null;
  function jump(id,title) {
    const button=make('button',title,'am-story-jump');
    button.type='button';
    button.onclick=()=>actions.open(id);
    return button;
  }
  function draw() {
    const list=filterStory(records,get('kind').value,get('search').value);
    const reverse=get('order').value==='new';
    if(reverse) list.reverse();
    const pages=Math.max(1,Math.ceil(list.length/8));
    page=Math.min(Math.max(0,page),pages-1);
    get('count').textContent=list.length+' 条 · '+(page+1)+' / '+pages;
    get('prev').disabled=page===0;
    get('next').disabled=page+1>=pages;
    const feed=get('feed');
    feed.replaceChildren();
    if(!list.length) feed.append(make('p',records.length?'没有匹配的事件。试试人物名或物品名。':'还没有有效摘要。配置副 API 后，新回复会自动整理。'));
    for(const e of list.slice(page*8,page*8+8)) {
      const card=make('article','','am-story-entry');
      card.append(make('small',[e.time,e.place].filter(x=>x&&x!=='未明').join(' · ')||'时间与地点未明'),
        make('strong',e.title||'本楼记录'),make('p',e.cond));
      const foot=make('div','','am-story-foot');
      foot.append(make('small',[...new Set(e.lines.map(x=>x.kind))].join(' / ')),jump(e.id,'查第 '+e.floor+' 楼'));
      card.append(foot,evidence(e.id));feed.append(card);
    }
  }
  for(const id of ['search','kind','order']) get(id).oninput=()=>{page=0;draw();get('feed').scrollTop=0;};
  get('next').onclick=()=>{page++;draw();get('feed').scrollTop=0;};
  get('prev').onclick=()=>{page--;draw();get('feed').scrollTop=0;};
  get('toggle').onchange=()=>actions.toggle(get('toggle').checked);
  root.querySelectorAll('[data-am-limit]').forEach(b=>b.onclick=()=>actions.limit(Number(b.dataset.amLimit)));
  return ({entries,hits,budget,limit,enabled,configured,running,position,chat,issues})=>{
    if(chatId!==chat) {
      chatId=chat;page=0;get('search').value='';get('kind').value='';
    }
    records=entries;
    get('toggle').checked=enabled;
    const latest=records.at(-1);
    get('title').textContent=latest?.title||'从第一段剧情开始';
    get('scene').textContent=position||'当前场景待确认';
    get('guide').textContent=!running?'插件已暂停，可在右上角恢复。':!configured?'先点「API 设置」配置摘要模型。已有摘要仍可查阅。':
      issues?'有 '+issues+' 条需检查，请到逐楼摘要核对。':latest?'最近一次有效摘要 · 第 '+latest.floor+' 楼':'等下一条 AI 回复完成，或在逐楼摘要中补写旧楼。';
    get('usage').textContent=budget.usedTokens+' / '+budget.budgetTokens+' 估算 token';
    get('bar').max=budget.budgetTokens||1;
    get('bar').value=budget.usedTokens;
    root.querySelectorAll('[data-am-limit]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.amLimit)===limit)));
    get('caption').textContent='当前上限 '+limit+'，仅计插件记忆。原文与预设另计。';
    const box=get('hits');box.replaceChildren();
    if(!hits.length) box.append(make('small',enabled?'暂无足够相关的旧事，或当前预算不足。':'本地检索已关闭。'));
    for(const hit of hits) {
      const row=make('div','','am-story-hit');
      row.append(make('small',hit.reason),make('p',hit.text),jump(hit.id,'查来源'));
      row.append(evidence(hit.id));
      if(hit.later) row.append(jump(hit.later,'查后文'));
      box.append(row);
    }
    draw();
  };
}
