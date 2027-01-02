import type {TraceUsage} from "./evidenceLedger";
import type {OperationMonitor} from "./operationMonitor";
import {actorLabel} from "./operationReport";

export function usageChart(el:HTMLElement,m:OperationMonitor,data:TraceUsage){
  const t=(key:string)=>m.label(key),date=(at:number)=>new Date(at).toLocaleDateString();
  const value=(n?:number|null)=>n==null?t("unavailable"):n.toLocaleString();
  const usd=(n?:number|null)=>n==null?t("unavailable"):"USD "+n.toLocaleString(undefined,{maximumFractionDigits:8});
  const area=el.createDiv({cls:"bbp-usage"});
  area.createEl("h4",{text:t("usage")});
  const total=area.createDiv({cls:"bbp-usage-total"});
  total.createEl("strong",{text:t("tokens")+" · "+value(data.total)});
  total.createSpan({text:t("cost")+" · "+usd(data.cost)});
  const missing=m.hostList.filter(h=>h.enabled&&h.detected&&data.actors[h.id]==null);
  if(missing.length)area.createDiv({cls:"bbp-hint",text:missing.map(h=>h.name).join(" · ")+" — "+t("unavailable")});
  const list=Object.entries(data.heat).sort(([a],[b])=>Number(a)-Number(b));
  if(list.length){
    area.createEl("h5",{text:t("tokenHeat")});
    const heat=area.createDiv({cls:"bbp-token-heat"});
    const peak=Math.max(1,...list.flatMap(([,hours])=>hours.map(n=>n??0)));
    heat.createSpan();
    for(let i=0;i<24;i++)heat.createSpan({text:i%3?"":String(i)});
    for(const [day,hours]of list){
      heat.createSpan({text:new Date(Number(day)).toLocaleDateString(undefined,{month:"numeric",day:"numeric"})});
      for(const [i,n]of hours.entries()){
        const label=date(Number(day))+" · "+i+":00 · "+value(n);
        const cell=heat.createDiv({attr:{title:label,"aria-label":label}});
        if(n!==null){
          cell.addClass("is-measured");
          cell.style.setProperty("--bbp-weight",Math.round(12+88*Math.sqrt(n/peak))+"%");
        }
      }
    }
    area.createDiv({cls:"bbp-hint",text:t("usageHelp")});
  }
  if(data.total!=null&&data.total>0){
    const columns=area.createDiv({cls:"bbp-splits"});
    for(const [key,values]of [["actor",data.actors],["model",data.models]] as const){
      const col=columns.createDiv();col.createEl("strong",{text:t(key)});
      for(const [id,n]of Object.entries(values).sort((a,b)=>b[1]-a[1])){
        const row=col.createDiv({cls:"bbp-share"});
        row.createSpan({text:actorLabel(m,id)});
        row.createEl("b",{text:(100*n/data.total).toLocaleString(undefined,{maximumFractionDigits:2})+"%"});
        row.createEl("progress",{attr:{value:String(n),max:String(data.total),title:value(n),"aria-label":actorLabel(m,id)}});
      }
    }
  }
  if(data.points.length){
    const table=area.createEl("details",{cls:"bbp-usage-table"});
    table.createEl("summary",{text:t("byDate")});
    for(const point of data.points.slice().reverse()){
      const row=table.createDiv();
      row.createSpan({text:date(point.day)});
      row.createSpan({text:actorLabel(m,point.actor)+" · "+actorLabel(m,point.model)});
      row.createEl("b",{text:value(point.tokens)});
      row.createSpan({text:usd(point.cost)});
    }
  }
}