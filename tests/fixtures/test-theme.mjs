import {readFileSync} from "node:fs";
const colors=JSON.parse(readFileSync(new URL("./obsidian-palette.json",import.meta.url),"utf8")).values;
export function hostPalette(refresh,dark) {
  const values=colors[dark ? "dark" : "light"];
  const host={classList:{contains: k=>k===(dark ? "theme-dark" : "theme-light")}};
  host.ownerDocument={
    body:host,createElement:()=>({getContext:()=>null}),
    defaultView:{getComputedStyle:()=>({getPropertyValue:k=>values[k]||"",color:values["--text-normal"]})}
  };
  refresh(host);
}
