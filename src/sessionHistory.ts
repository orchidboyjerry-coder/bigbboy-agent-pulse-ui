import {restricted} from "./panelViews";
import {ButtonComponent,Notice,setIcon} from "obsidian";
import {plan} from "./pulseKernel";
import {actorLabel,dayTime,operationLabel} from "./operationReport";
import type {Operation} from "./evidenceLedger";
import type {OperationMonitor} from "./operationMonitor";

type ChangeTotals={added:number;removed:number;missing:number;nested:number};
type Session={
  key:string;caption:string;children:string[];parentId?:string;parent?:string;parentTurn?:string;actor:string;caller?:string;session:string;agent:string;
  first:number;at:number;state:string;declared:boolean;ids:string[];
  skills:{name:string;called:number;reference:number;loaded:number;accessed:number}[];
  changes:ChangeTotals&{actions:number;files:(ChangeTotals&{path:string})[]};
};
export const sessionGroups=(rows:Operation[],live:readonly Operation[],titles:Record<string,string>={},index:Record<string,string>={})=>
  plan<Session[]>("trace-sessions",{rows,live:live.map(r=>r.id),titles,index});
export function sessionHistory(box:HTMLElement,m:OperationMonitor,events:Operation[],openNote:(path:string)=>void,names:Record<string,string>={}){
  const t=(key:string)=>m.label(key),tree=sessionGroups(events,m.book.live(),m.book.titles(),names);
  const index=new Map(tree.map(n=>[n.key,n]));
  if(!tree.some(n=>n.parent)){const line=box.createDiv({cls:"bbp-inline-stat"});line.createSpan({text:t("child")});restricted(line,m,"whyChildren")}
  if(!tree.length){box.createDiv({cls:"bbp-empty",text:t("noData")});return}
  const fmt=(v:ChangeTotals)=>[(!v.missing||v.added||v.removed)?"+"+v.added+"  −"+v.removed:"",
    v.missing?t("missingLines")+" × "+v.missing:"",v.nested?t("child")+" × "+v.nested:""].filter(Boolean).join(" · ");
  const show=(parent:HTMLElement,node:Session,level:number)=>{
    const wrap=parent.createEl("details",{cls:"bbp-session"});
    wrap.dataset.level=String(level);wrap.dataset.bbpKey="tree-"+node.key;
    const summary=wrap.createEl("summary");
    const heading=summary.createSpan({cls:"bbp-session-heading"});
    heading.createEl("strong",{cls:"bbp-session-title",text:node.caption});
    const copy=new ButtonComponent(heading).setClass("bbp-copy-session").buttonEl;
    copy.title=t("copySession");copy.setAttribute("aria-label",t("copySession"));
    setIcon(copy,"copy");
    copy.addEventListener("click",async e=>{
      e.preventDefault();e.stopPropagation();
      try{
        await (copy.ownerDocument.defaultView??window).navigator.clipboard.writeText(node.session);
        new Notice(t("copied"));
      }catch{new Notice(t("copyError"))}
    });
    copy.addEventListener("keydown",e=>e.stopPropagation());
    summary.createSpan({cls:"bbp-session-state",text:t(node.state),attr:{"data-state":node.state}});
    const desc=[actorLabel(m,node.actor),node.caller!==node.actor?node.caller:"",node.declared?t("declared"):"",node.first?dayTime(node.first):"",node.at&&node.first!==node.at?dayTime(node.at):"",
      node.changes.actions?fmt(node.changes):""].filter(Boolean);
    summary.createDiv({cls:"bbp-hint",text:desc.join(" · ")});
    wrap.addEventListener("toggle",()=>{
      if(!wrap.open||wrap.childElementCount>1)return;
      const detail=wrap.createDiv({cls:"bbp-session-body"});
      if(node.parent)detail.createDiv({cls:"bbp-hint",text:[t("parent"),index.get(node.parent)?.caption].filter(Boolean).join(" · ")});
      if(node.changes.files.length){
        detail.createEl("strong",{text:t("changedFiles")+" × "+node.changes.files.length});
        for(const file of node.changes.files){
          const line=detail.createDiv({cls:"bbp-change-line"});
          new ButtonComponent(line).setButtonText(file.path).onClick(()=>openNote(file.path));
          line.createSpan({text:fmt(file)});
        }
      }
      if(node.skills.length){
        detail.createEl("strong",{text:t("skill")});
        for(const item of node.skills){
          const stats=(["called","reference","accessed","loaded"]as const).filter(k=>item[k]).map(k=>t(k)+" × "+item[k]);
          detail.createDiv({cls:"bbp-skill-stat",text:[item.name,...stats].join(" · ")});
        }
      }
      for(const key of node.children)show(detail,index.get(key)!,level+1);
      const timeline=detail.createDiv({cls:"bbp-session-events"});
      let end=0;
      const more=()=>{
        const to=Math.min(node.ids.length,end+90);
        for(;end<to;end++){
          const row=m.book.get(node.ids[end]);
          if(!row)continue;
          const line=timeline.createDiv({cls:"bbp-session-point"});
          line.dataset.state=row.state;
          const tool=[row.server??(row.protocol==="mcp"?row.plugin:undefined),row.tool].filter(Boolean).join("/");
          line.createEl("time",{text:dayTime(row.at)});
          const content=line.createDiv();
          content.createEl("strong",{text:[tool,operationLabel(m,row)].filter(Boolean).join(" · ")});
          const extra=[row.model,row.duration!=null?row.duration+" ms":"",
            row.tokens!=null?row.tokens.toLocaleString()+" "+t("tokens"):"",row.skill&&row.phase?t(row.phase):"",row.skill].filter(Boolean);
          if(extra.length)content.createDiv({cls:"bbp-hint",text:extra.join(" · ")});
          if(row.path)new ButtonComponent(content).setButtonText(row.previous?row.previous+" → "+row.path:row.path).onClick(()=>openNote(row.path!));
        }
        if(end<node.ids.length){
          const btn=new ButtonComponent(timeline).setButtonText(t("more"));
          btn.onClick(()=>{btn.buttonEl.remove();more()});
        }
      };
      more();
    });
  };
  for(const root of tree)if(!root.parent)show(box,root,0);
}