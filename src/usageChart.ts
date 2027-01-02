import type {OperationMonitor} from "./operationMonitor";
import {actorLabel} from "./operationReport";
import {count,hourPlot,restricted,type UsageView} from "./panelViews";

export function usageChart(el:HTMLElement,m:OperationMonitor,data:UsageView){
  const t=(k:string)=>m.label(k),date=(at:number)=>new Date(at).toLocaleDateString();
  const usd=(n:number)=>"USD "+n.toLocaleString(undefined,{maximumFractionDigits:8});
  const area=el.createDiv({cls:"bbp-usage"});
  const total=area.createDiv({cls:"bbp-usage-total"});
  const metric=(k:string,n?:number|null)=>{
    const field=total.createDiv({cls:"bbp-inline-stat"});
    field.createSpan({text:t(k)});
    if(n==null)restricted(field,m,k==="cost"?"whyCost":"whyTokens");
    else count(field,k==="cost"?usd(n):n);
  };
  metric("tokens",data.total);metric("cost",data.cost);
  area.createEl("h4",{text:t("tokenHeat")});
  if(data.days.length){
    const plot=area.createDiv();
    if(data.days.length>1){
      const picker=area.createEl("select",{attr:{"aria-label":t("byDate")}});
      area.insertBefore(picker,plot);
      picker.createEl("option",{text:t("all"),value:""});
      for(const d of data.days)picker.createEl("option",{text:date(d.day),value:String(d.day)});
      picker.onchange=()=>{plot.empty();hourPlot(plot,m,data.days.find(v=>String(v.day)===picker.value)?.hours??data.hours,true)};
    }
    hourPlot(plot,m,data.hours,true);
    area.createDiv({cls:"bbp-hint",text:t("usageHelp")});
  }else restricted(area,m,"whyTokens");
  if(data.total!=null&&data.total>0){
    const columns=area.createDiv({cls:"bbp-splits"});
    for(const [key,values]of [["actor",data.actors],["model",data.models]] as const){
      const col=columns.createDiv();col.createEl("strong",{text:t(key)});
      for(const {id,n,share}of values){
        const row=col.createDiv({cls:"bbp-share"});
        row.createSpan({text:actorLabel(m,id)});
        count(row,share.toLocaleString()+"%");
        row.createEl("progress",{attr:{value:String(share),max:"100",title:n.toLocaleString(),"aria-label":actorLabel(m,id)}});
      }
    }
  }
  for(const host of m.hostList){
    if(host.enabled&&host.detected&&!data.actors.some(v=>v.id===host.id)){
      const row=area.createDiv({cls:"bbp-row"});
      row.createSpan({text:host.name});restricted(row,m,"whyHostTokens",host.name);
    }
  }
  if(data.points.length){
    const table=area.createEl("details",{cls:"bbp-usage-table"});
    table.dataset.bbpKey="usage";
    table.createEl("summary",{text:t("byDate")});
    for(const point of data.points){
      const row=table.createDiv();
      row.createSpan({text:date(point.day)});
      row.createSpan({text:actorLabel(m,point.actor)+" · "+actorLabel(m,point.model)});
      if(point.tokens!=null)count(row,point.tokens);else restricted(row,m,"whyTokens");
      if(point.cost!=null)count(row,usd(point.cost));else restricted(row,m,"whyCost");
    }
  }
}