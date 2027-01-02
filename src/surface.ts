// External skins can mark button decorations as important. Keep overrides
// on our elements, and restore the host's own values when the view closes.
type CSS=Record<string,string>;
const plain:CSS={background:"transparent",border:"0","border-radius":"0","box-shadow":"none","backdrop-filter":"none","text-shadow":"none"};
const control="button, select, textarea, input:not([type=checkbox],[type=radio],[type=range]), [role=button]:not(.bbp-person,.t1p-host-avatar,.bbp-child-avatar,.t1p-v24-legend,.t1p-orb-core), .clickable-icon.t1p-orb-core, .t1p-scan";
const localPanel=".t1p-jelly-inspect-pop, .t1p-health-panel, .t1p-bot-ledger-pop";
const panelStyle:CSS={background:"var(--bbp-glass)","backdrop-filter":"blur(20px) saturate(1.8)","background-image":"none",color:"var(--bbp-ink)"};
export function priority(el:HTMLElement,styles:CSS){
  const old=Object.entries(styles).map(([key,value])=>{
    const current=el.style.getPropertyValue(key),rank=el.style.getPropertyPriority(key);
    el.style.setProperty(key,value,"important");
    return {key,current,rank,set:el.style.getPropertyValue(key)};
  });
  return ()=>{for(const {key,current,rank,set}of old){
    if(el.style.getPropertyValue(key)===set)el.style.setProperty(key,current,rank);
  }};
}
export function protectSurface(root:HTMLElement,kind:"graph"|"panel"|"preferences"|"menu"){
  const undo:(()=>void)[]=[];
  const graph=kind==="graph";
  const apply=(el:HTMLElement)=>{
    if(el.matches("button.mod-cta,button.mod-warning"))el.addClass("bbp-text-action");
    if(el.matches(control)){
      const rules={...plain};
      if(el.matches("[role=tab],button,select,textarea"))rules.color="var(--bbp-control-ink,var(--bbp-ink))";
      if(el.matches("select+select"))rules["border-inline-start"]="1px solid var(--background-modifier-border)";
      priority(el,rules);
    }
    if(el.matches(localPanel))priority(el,panelStyle);
  };
  const process=(el:HTMLElement)=>{
    if(graph&&!el.closest(".t1p-orb-stage,.t1p-popover,.t1p-dock,.t1p-hover-card,.t1p-graph-host>.t1p-scan,.t1p-orb-core,.t1p-replay-bar,.t1p-codex-replay-bar,.t1p-scan")&&el!==root)return;
    apply(el);
    for(const child of Array.from(el.querySelectorAll<HTMLElement>(control+", "+localPanel))){
      if(graph&&child.closest(".graph-controls")&&!child.matches(".t1p-orb-core,.t1p-scan"))continue;
      apply(child);
    }
  };
  if(graph)undo.push(priority(root,{background:"var(--bbp-graph)",isolation:"isolate"}));
  if(kind==="panel"){
    undo.push(priority(root,panelStyle));
    const scroller=root.querySelector<HTMLElement>(".modal-content");
    if(scroller)undo.push(priority(scroller,{background:"transparent","box-shadow":"none"}));
    const container=root.closest<HTMLElement>(".modal-container");
    if(container){
      container.addClass("bbp-modal-host");
      undo.push(()=>container.removeClass("bbp-modal-host"));
      const backdrop=container.querySelector<HTMLElement>(".modal-bg");
      if(backdrop)undo.push(priority(backdrop,{background:"transparent","backdrop-filter":"none"}));
    }
  }
  process(root);
  const observe=new MutationObserver(records=>{
    for(const record of records)for(const node of Array.from(record.addedNodes))
      if(node.nodeType===1&&root.contains(node))process(node as HTMLElement);
  });
  observe.observe(root,{subtree:true,childList:true});
  return ()=>{observe.disconnect();for(const restore of undo.reverse())restore()};
}
