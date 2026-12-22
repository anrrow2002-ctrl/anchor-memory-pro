import {normalizedMarkup,extractMessageNarrativeSource,narrativeText,maskNarrativeSource} from './memory-presentation.js';

export function inspectFloor(raw,tags,index) {
  const value=String(raw||'');
  const source=normalizedMarkup(value);
  const text=narrativeText(extractMessageNarrativeSource(value,tags,index));
  const markers=[...source.matchAll(/<(\/?)(context|content)(?=\s|>)[^>]*>/gi)];
  const seen=[...new Set(markers.map(m=>m[1]+m[2].toLowerCase()))].join('、');
  const mode=tags===null?'纯正文':tags.join(' / ')||'未设置标签';
  const head='第 '+index+' 楼 · '+mode+'。';
  if(text) return {text,note:head+'已提取 '+text.length+' 字。'};
  const candidate=narrativeText(maskNarrativeSource(value,false));
  let reason='原文中没有找到所选标签。';
  if(!value.trim()) reason='酒馆未提供原文。';
  else if(!candidate) reason='过滤思考、状态栏和附加内容后没有可用正文。';
  else if(markers.length && !markers.some(m=>m[1])) reason='找到了开头，缺少结束标签。';
  else if(markers.length && !markers.some(m=>!m[1])) reason='只有结束标签，缺少开头。';
  else if(markers.length) reason='标签与当前选择不匹配、标签内无正文或被过滤。';
  return {text:'',note:head+reason+(seen?'识别到 '+seen+'。':'')+'未发送副 API。请在「逐楼摘要」选中该楼，点「检查本楼正文」。'};
}

export function blockedSource(item,row,signature) {
  return !!item?.sourceBlock && item.sourceBlock.hash===row.rawHash && item.sourceBlock.tags===signature;
}
