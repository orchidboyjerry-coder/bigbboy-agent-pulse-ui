import { setIcon } from "obsidian";
import { floats, kernel, plan } from "./pulseKernel";
import { coreText } from "./coreI18n";
import { isToolbarDrag, placeToolbar } from "./toolbarLayout";
import type { ToolbarPosition } from "./types";

const nativeFrameStyle = {
  background: "transparent",
  "backdrop-filter": "none",
  "box-shadow": "none",
  "border-radius": "var(--radius-m)",
  border: "0",
};

export function graphViewport(host:HTMLElement){
  const win=host.ownerDocument.defaultView??window;
  const viewport=win.visualViewport;
  const left=viewport?.offsetLeft??0,top=viewport?.offsetTop??0;
  return {left,top,right:left+(viewport?.width??win.innerWidth),bottom:top+(viewport?.height??win.innerHeight)};
}
interface ToolbarCallbacks {
  position: () => ToolbarPosition | undefined;
  save: (position: ToolbarPosition) => void;
  dismiss: () => void;
  alignPanel: () => void;
  onScan: () => void;
}

/** Owns only the inserted eye and temporary changes to Obsidian's existing graph controls. */
export class GraphToolbar {
  private frame: HTMLElement | null = null;
  private restoreStyle?: () => void;
  private cancelPointer?: () => void;
  private suppressClick = false;
  private scanButton?: HTMLElement;
  private savedWand?: HTMLElement;
  private scanning = false;
  private language = "auto";
  private readonly observeFrame = new MutationObserver(() => this.attach());
  private readonly resize = new ResizeObserver(() => this.fit());

  constructor(
    private readonly host: HTMLElement,
    private readonly eye: HTMLElement,
    private readonly cards: HTMLElement,
    private readonly cb: ToolbarCallbacks,
  ) {
    this.attach();
    this.resize.observe(cards);
    this.resize.observe(host);
    const win=this.host.ownerDocument.defaultView;
    win?.addEventListener("resize",this.refit);
    win?.visualViewport?.addEventListener("resize",this.refit);
  }

  public setLanguage(language: string): void {
    if (this.language === language) return;
    this.language = language;
    this.updateScan();
  }

  public setScanning(active: boolean): void {
    if (this.scanning === active) return;
    this.scanning = active;
    this.updateScan();
  }

  private updateScan(): void {
    const btn = this.scanButton;
    if (!btn) return;
    const text = coreText(this.language, this.scanning ? "scanning" : "scan");
    btn.setAttribute("aria-label", text);
    btn.setAttribute("aria-pressed", String(this.scanning));
    btn.setAttribute("aria-disabled", String(this.scanning));
    btn.classList.toggle("is-active", this.scanning);
    btn.title = text;
  }

  private mountScan(frame: HTMLElement): void {
    if (this.scanButton?.parentElement === frame) return;
    const wand = frame.querySelector<HTMLElement>(":scope > .mod-animate");
    const btn = frame.ownerDocument.createElement("div");
    btn.className = "clickable-icon graph-controls-button mod-animate t1p-scan";
    btn.setAttribute("role", "button");
    btn.tabIndex = 0;
    setIcon(btn, "scan-search");
    btn.addEventListener("click", e => {
      e.stopPropagation();
      e.preventDefault();
      if (!this.scanning) this.cb.onScan();
    });
    btn.addEventListener("keydown", e => {
      if (e.key !== " " && e.key !== "Enter") return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) btn.click();
    });
    this.savedWand = wand ?? undefined;
    this.scanButton = btn;
    if (wand) wand.replaceWith(btn);
    else frame.querySelector(":scope > .mod-open")?.after(btn);
    this.updateScan();
  }

  private attach(): void {
    const frame = this.host.querySelector<HTMLElement>(":scope > .graph-controls");
    if (this.frame !== frame) {
      this.detach();
      this.frame = frame;
      if (frame) {
        frame.addEventListener("pointerdown", this.pointerDown, true);
        frame.addEventListener("click", this.captureClick, true);
        this.resize.observe(frame);
        this.observeFrame.observe(frame, { childList: true, attributes: true, attributeFilter: ["class"] });
      }
    }
    this.observeFrame.observe(this.host, { childList: true });
    if (!frame) {
      if (this.eye.parentElement !== this.host) this.host.appendChild(this.eye);
      this.positionHosts();
      return;
    }
    if (!frame.classList.contains("t1p-native-toolbar")) frame.classList.add("t1p-native-toolbar");
    const settings = frame.querySelector(":scope > .mod-open");
    if (this.eye.parentElement !== frame || (!!settings && this.eye.nextElementSibling !== settings)) {
      frame.insertBefore(this.eye, settings);
    }
    this.mountScan(frame);
    if (!frame.classList.contains("is-close")) {
      this.resetFrame();
    } else if (!this.restoreStyle) {
      // Some themes force a glass treatment with !important. Release our overrides on expansion.
      const style = frame.style;
      const saved = [...Object.keys(nativeFrameStyle), "--t1p-toolbar-x", "--t1p-toolbar-y","--bbp-button-size"].map(name =>
        [name, style.getPropertyValue(name), style.getPropertyPriority(name)] as const);
      this.restoreStyle = () => {
        for (const [name, value, priority] of saved) style.setProperty(name, value, priority);
      };
      for(const [name,value] of Object.entries(nativeFrameStyle))style.setProperty(name,value,"important");
      const native=frame.querySelector<HTMLElement>(":scope > .mod-open");
      if(native){
        const prev=["background","border","box-shadow","border-radius"].map(name=>[name,native.style.getPropertyValue(name),native.style.getPropertyPriority(name)]);
        const restore=this.restoreStyle;
        this.restoreStyle=()=>{restore?.();for(const [n,s,p]of prev)native.style.setProperty(n,s,p)};
        for(const [name]of prev)native.style.setProperty(name,name==="background"?"transparent":name==="box-shadow"?"none":"0","important");
      }
    }
    this.fit();
  }

  private resetFrame(): void {
    this.cancelPointer?.();
    if(this.frame?.classList.contains("bbp-short-frame"))this.frame.classList.remove("bbp-short-frame");
    this.restoreStyle?.();
    this.restoreStyle = undefined;
    this.suppressClick = false;
    this.cb.dismiss();
  }

  private detach(): void {
    this.observeFrame.disconnect();
    this.resetFrame();
    if (!this.frame) return;
    this.resize.unobserve(this.frame);
    this.frame.removeEventListener("pointerdown", this.pointerDown, true);
    this.frame.removeEventListener("click", this.captureClick, true);
    if (this.savedWand) this.scanButton?.replaceWith(this.savedWand);
    else this.scanButton?.remove();
    this.scanButton = this.savedWand = undefined;
    this.frame.classList.remove("t1p-native-toolbar","bbp-short-frame");
    this.frame = null;
  }

  private refit=()=>this.fit();
  destroy(): void {
    const win=this.host.ownerDocument.defaultView;
    win?.removeEventListener("resize",this.refit);
    win?.visualViewport?.removeEventListener("resize",this.refit);
    this.detach();
    this.resize.disconnect();
    this.host.classList.remove("bbp-compact","bbp-controls-cover");
    this.host.style.removeProperty("--bbp-legend-room");
    this.eye.remove();
  }

  private move(x: number, y: number): void {
    this.frame?.style.setProperty("--t1p-toolbar-x", `${x}px`);
    this.frame?.style.setProperty("--t1p-toolbar-y", `${y}px`);
  }

  private positionHosts(): void {
    const dock = this.cards.parentElement;
    const host = this.host.getBoundingClientRect();
    const bar = this.frame?.getBoundingClientRect();
    const expanded=!!bar&&!this.frame?.classList.contains("is-close");
    const reserve=expanded?Math.max(0,host.right-bar.left+28):0;
    this.host.style.setProperty("--bbp-legend-room",Math.max(0,host.width-reserve)+"px");
    this.host.classList.toggle("bbp-controls-cover",expanded&&host.width-reserve<160);
    const compact=host.width-reserve<660;
    this.host.classList.toggle("bbp-compact",compact);
    if (!dock?.isConnected||dock.classList.contains("bbp-roster")) return;
    const height=this.cards.getBoundingClientRect().height;
    const data = floats(7);
    data.set([host.width, host.height,
      bar ? bar.left - host.left : 0, bar ? bar.top - host.top : 0,
      bar ? bar.right - host.left : 0, bar ? bar.bottom - host.top : 0,
      height]);
    const side = kernel().host_rail(+dock.classList.contains("is-right"));
    dock.style.setProperty("--t1p-rail-top", String(data[0]) + "px");
    dock.classList.toggle("is-rail-left", side === 1);
    const edge=side===1&&expanded&&bar&&bar.left>host.left+58?bar.left-host.left:host.width;
    dock.style.setProperty("--bbp-peer-room",Math.max(34,edge-96)+"px");
    dock.classList.toggle("is-obstructed", !side);
    dock.classList.toggle("bbp-rail-scroll",!!side&&data[0]+height+8>host.height);
    dock.style.setProperty("--bbp-rail-space",Math.max(40,host.height-data[0]-8)+"px");
  }

  fit(drop?: { x: number; y: number }): void {
    if (this.cancelPointer) return;
    if (this.frame && this.restoreStyle) {
      const host = this.host.getBoundingClientRect();
      const box=plan<{x:number;y:number;width:number;height:number;horizontal:boolean;button:number}>(
        "toolbar-viewport",{host,viewport:graphViewport(this.host)});
      if(!box.width||!box.height)return;
      this.frame.classList.toggle("bbp-short-frame",box.horizontal);
      this.frame.style.setProperty("--bbp-button-size",box.button+"px");
      const bar = this.frame.getBoundingClientRect();
      if (!bar.width || !bar.height) return;
      const cards = this.cards.getBoundingClientRect();
      // The right rail follows this frame. Avoiding its old rectangle
      // would push the two elements down on every layout pass.
      const avoid = !this.cards.parentElement?.classList.contains("is-right") && cards.width && cards.height ? {
        left: cards.left - host.left-box.x, top: cards.top - host.top-box.y,
        right: cards.right - host.left-box.x, bottom: cards.bottom - host.top-box.y,
      } : undefined;
      const request=drop?{x:drop.x-box.x,y:drop.y-box.y}:this.cb.position()??{edge:"right" as const,offset:0};
      const layout=placeToolbar(box.width,box.height,bar.width,bar.height,request,avoid);
      this.move(layout.x+box.x,layout.y+box.y);
      if (drop) this.cb.save(layout.position);
    }
    this.positionHosts();
    this.cb.alignPanel();
  }

  private captureClick = (event: MouseEvent): void => {
    if (!this.restoreStyle) return;
    const blank = event.target === this.frame;
    if (!blank && (!this.suppressClick || !this.eye.contains(event.target as Node))) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!this.suppressClick) this.eye.click();
    this.suppressClick = false;
  };

  private pointerDown = (event: PointerEvent): void => {
    const frame = this.frame;
    if (!frame || !this.restoreStyle || this.cancelPointer || event.button !== 0) return;
    this.suppressClick = false;
    const handle = event.target === frame ? frame : this.eye;
    if (!handle.contains(event.target as Node)) return;
    const win = frame.ownerDocument.defaultView || window;
    const host = this.host.getBoundingClientRect();
    const bar = frame.getBoundingClientRect();
    const x = bar.left - host.left;
    const y = bar.top - host.top;
    const { pointerId, clientX, clientY } = event;
    let dragging = false;
    const update = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      const dx = e.clientX - clientX;
      const dy = e.clientY - clientY;
      if (!dragging) {
        if (!isToolbarDrag(dx, dy)) return;
        dragging = true;
        this.cb.dismiss();
        frame.classList.add("is-dragging");
      }
      e.preventDefault();
      const point = { x: x + dx, y: y + dy };
      if (e.type === "pointermove") this.move(point.x, point.y);
      return point;
    };
    const finish = (e?: PointerEvent) => {
      if (e && e.pointerId !== pointerId) return;
      const drop = e?.type === "pointerup" ? update(e) : undefined;
      win.removeEventListener("pointermove", update, true);
      win.removeEventListener("pointerup", finish, true);
      win.removeEventListener("pointercancel", finish, true);
      win.removeEventListener("blur", cancel);
      win.removeEventListener("keydown", escape, true);
      handle.removeEventListener("lostpointercapture", finish);
      this.cancelPointer = undefined;
      if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
      if (!dragging) return;
      frame.classList.remove("is-dragging");
      this.suppressClick = e?.type !== "pointercancel";
      this.fit(drop);
    };
    const cancel = () => finish();
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") cancel();
    };
    this.cancelPointer = cancel;
    if (event.isTrusted) handle.setPointerCapture(pointerId);
    win.addEventListener("pointermove", update, true);
    win.addEventListener("pointerup", finish, true);
    win.addEventListener("pointercancel", finish, true);
    win.addEventListener("blur", cancel);
    win.addEventListener("keydown", escape, true);
    handle.addEventListener("lostpointercapture", finish);
  };
}
