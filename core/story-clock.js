import { normalizedMarkup, extractMessageNarrativeSource, narrativeText } from './memory-presentation.js';
import { sceneClock } from './turn-evidence.js';
import { normalizeNarrativeTime, rebuildTimelineState } from './time-engine.js';

const unknown=/^(?:未明|未知|不详|无法判断|暂无|无|不明确|未提及|不确定|N\/A|null)?$/i;
const dateRE=/(?:(\d{4})[年./-])?(\d{1,2})[月./-](\d{1,2})(?:日|号)?(?!\d)/;
const partRE=/凌晨|清晨|早晨|上午|中午|下午|傍晚|晚上|夜晚|深夜/;
const clockRE=/(?:^|[^\d])([01]?\d|2[0-3])(?:[:：]([0-5]\d)|[点时]([0-5]?\d|半)?分?)(?!\d)/;
const pad=x=>String(x).padStart(2,'0');
function parseStamp(raw) {
  const s=raw.replace(/星期[一二三四五六日天]|周[一二三四五六日天]/g,' ').trim();
  const d=s.match(dateRE), t=s.match(clockRE), part=s.match(partRE)?.[0]||'';
  let date='',clock='';
  if(d){
    const year=Number(d[1]||2000),month=Number(d[2]),day=Number(d[3]);
    if(month<1||month>12||day<1||day>new Date(Date.UTC(year,month,0)).getUTCDate()) return {};
    date=(d[1]?d[1]+'年':'')+month+'月'+day+'日';
  }
  if(t){
    let h=Number(t[1]);
    if(/下午|傍晚|晚上|夜晚|深夜/.test(part)&&h<12) h+=12;
    if(part==='凌晨'&&h===12) h=0;
    clock=pad(h)+':'+pad(t[2]||(t[3]==='半'?30:t[3]||0));
  }
  return {date,clock,part};
}

export function storyClock(value,tags,index) {
  const raw=normalizedMarkup(value);
  const clean=narrativeText(extractMessageNarrativeSource(raw,tags,index));
  if(!clean) return {end:''};
  const scrubbed=raw.replace(/<(think|analysis|reasoning|reflection|scratchpad|planning|choices|script|style|abstract|status|statusbar)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi,' ');
  const title=scrubbed.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)?.[1]||'';
  const label=/^[ \t　]*(?:[-*#]+\s*)?【?(?:Time|当前时间|剧情时间|时间|日期)[：:】][ \t　]*([^\n<】]{1,80})/im;
  const heading=title.match(label)?.[1]||clean.match(label)?.[1]||sceneClock(scrubbed);
  if (/回忆|梦境|假设|旧消息|过去的|预约/.test(heading)) return {end:''};
  const start=parseStamp(heading||'');
  let {date='',clock='',part=''}=start;
  let relative=(heading||'').match(/^(?:次日|翌日|翌晨|隔天|第二天|[一二三四五六七八九十两\d]+天后)/)?.[0]||'';
  const lines=clean.replace(/(?=【[^】\n]{0,50}?\d{1,2}[:：]\d{2}】)/g,'\n').split(/[\n。！？]/);
  for(const line of lines){
    const text=line.trim();
    if(!text || /回忆|曾经|那年|翻看|旧消息|历史消息|聊天记录|明天|明日|昨晚|昨天|计划|预约|预计|约好|假设|梦境|原定|过去的/.test(text.split('】')[0])) continue;
    const forward=text.match(/^(?:次日|翌日|第二天|隔天|翌晨|[一二三四五六七八九十两\d]+天后)(?:清晨|早晨|上午|中午|下午|傍晚|晚上|凌晨)?\s*\d{1,2}[:：]\d{2}/);
    if(forward) {
      const stamp=parseStamp(forward[0]);
      if(stamp.clock) {
        const shift=forward[0].match(/^(?:次日|翌日|第二天|隔天|翌晨|[一二三四五六七八九十两\d]+天后)/)[0];
        if(date){
          const resolved=rebuildTimelineState([{time:date},{time:shift+' '+stamp.clock}]).currentRaw;
          date=parseStamp(resolved).date||'';
        } else relative=shift;
        clock=stamp.clock;
      }
      continue;
    }
    const sms=text.match(/^【[^】\n]{0,50}?(\d{1,2}[:：]\d{2})】/);
    const narration=text.match(/^(?:此时|此刻|现在|当下|时间来到|时间到了|墙上的钟指向|钟表显示|时钟显示|时间已是|已经是|转眼到了|到了|时至|时间推进至|时间推至|时间是|时间为|时间显示|时间[:：]|Time[:：])\s*(?:是|已是|为|到了)?\s*(.*)$/i);
    const direct=/^(?:\d{4}[年./-]\d{1,2}[月./-]\d{1,2}|(?:凌晨|早晨|上午|下午|傍晚|晚上|中午)?\d{1,2}[:：]\d{2})/.test(text);
    if(!sms&&!narration&&!direct) continue;
    const fragment=sms?sms[1]:(narration?.[1]||text).split(/[，,。“”「」]/)[0].slice(0,40);
    const stamp=parseStamp(fragment);
    if(stamp.date && stamp.date!==date) {
      if(date && !narration) continue;
      date=stamp.date;clock='';part='';
    }
    if(stamp.clock && (!clock || stamp.clock>=clock)) clock=stamp.clock;
    if(stamp.part&&!clock) part=stamp.part;
  }
  const end=[date||relative,clock||part].filter(Boolean).join(' ');
  return {start:[start.date,start.clock||start.part].filter(Boolean).join(' '),end,clock,date,relative};
}

export function resolveClock(evidence,model) {
  const proposed=String(model||'').trim();
  if(!evidence.end) return proposed;
  if(unknown.test(proposed)) return evidence.end;
  const t=normalizeNarrativeTime(proposed);
  if(evidence.date && evidence.clock && /^\d{4}年/.test(evidence.date)) return evidence.end;
  if(evidence.relative && evidence.clock) return evidence.end;
  if(evidence.clock && t.kind==='clock') return evidence.end;
  if(evidence.clock && t.kind==='absolute-date' && !evidence.date && !evidence.relative && !/明天|次日|回忆/.test(proposed))
    return t.year+'年'+t.month+'月'+t.day+'日 '+evidence.clock;
  if(evidence.date && evidence.part && t.kind==='clock') return evidence.end;
  if(evidence.date && t.kind==='clock') return evidence.date+' '+proposed;
  return proposed;
}
