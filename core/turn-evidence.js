import { normalizedMarkup } from './memory-presentation.js';
import { rebuildTimelineState } from './time-engine.js';

// Only prior, validated versions are eligible, including when replaying a historical row.
export function priorScene(materials, floor, override, field) {
  const manual = override && Number(override.floor) < floor ? override : null;
  const prior = materials.filter(x => x.row.index < floor).sort((a,b) => a.row.index-b.row.index);
  const entries = prior.filter(x => x.row.index > Number(manual?.floor ?? -1))
    .map(({row, godlog}) => ({
      floor: row.index, key: row.key, time: field(godlog.body,'Time'),
      title: field(godlog.body,'Title'), body: field(godlog.body,'Cond'),
      place: field(godlog.body,'Pln'),
    }));
  const timeline = rebuildTimelineState(entries, manual || {});
  const place = entries.reverse().find(x => x.place && !/^(未明|未知|不详|无)$/.test(x.place))?.place;
  return {
    time: timeline.currentRaw, place: place || manual?.currentPlace || '未明',
    recent: prior.slice(-3).map(({row,godlog}) =>
      '第'+row.index+'楼 '+['Time','Pln','Cond'].map(k => field(godlog.body,k)).filter(Boolean).join(' · ')
    ).join('\n') || '（暂无上一楼摘要）',
  };
}

export function detailFloor(source) {
  const units = new Set(source.split(/[。！？；!?\n]+/).map(s=>s.trim()).filter(s=>s.length>=6));
  const size = [...units].join('').length;
  if (size >= 850 && units.size >= 8) return 60;
  if (size >= 400 && units.size >= 5) return 36;
  if (size >= 180 && units.size >= 3) return 18;
  return 1;
}

// Only short, explicitly labelled scene clocks. Never forward the surrounding status panel.
export function sceneClock(raw) {
  const clean = normalizedMarkup(raw).replace(/<!--[\s\S]*?(?:-->|$)/g,'')
    .replace(/<(think|analysis|reasoning|reflection|scratchpad|planning|choices|script|style|abstract)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi,'');
  const values = [...clean.matchAll(/(?:<time\s*>|^[ \t]*【?(?:剧情时间|当前时间|时间)[：:】]\s*)([^\n<】]{2,48})(?=<|】|\n|$)/gim)]
    .map(m=>m[1].trim()).filter(s=>/^[\d年月日号周星期一二三四五六七八九十零〇天第次翌昨今早晨上下午晚间清傍夜凌晨深正点分时半春夏秋冬季·.:： /-]+$/.test(s));
  return new Set(values).size===1 ? values[0] : '';
}
