// Canvas paint strings do not inherit CSS properties. Resolve the host palette once per CSS change.
type Triple = [number, number, number];
const names: Record<string, string> = {
  normal: "--text-normal", muted: "--text-muted", faint: "--text-faint",
  background: "--background-primary", secondary: "--background-secondary",
  border: "--background-modifier-border", icon: "--icon-color", hover: "--icon-color-hover",
  core:"--bbp-core", artery: "--color-red", vein: "--color-blue",
  cyan: "--color-cyan", blue: "--color-blue", green: "--color-green",
  orange: "--color-orange", yellow: "--color-yellow", red: "--color-red",
  bright: "--color-base-00", shade: "--color-base-100",
};
const paints = new Map<string, string>();
const parts = new Map<string, Triple>();
let initialized = false;
let revision = 0;

export function paintHex(r: number, g: number, b: number): string {
  const byte = (v: number) => Math.min(255, Math.max(0, Math.round(v)));
  return "#" + ((byte(r) << 16) | (byte(g) << 8) | byte(b)).toString(16).padStart(6, "0");
}

function variable(name: string): string {
  return names[name] || (name.startsWith("--") ? name : "--color-" + name);
}

export function refreshTheme(host?: HTMLElement): void {
  const node = host ?? (typeof document === "undefined" ? null : document.body);
  const win = node?.ownerDocument?.defaultView;
  if (!node || !win || !win.getComputedStyle) return;
  const style = win.getComputedStyle(node);
  // Desktop Obsidian may mount a plugin before it attaches its stylesheet.
  // Critical canvas colours cannot inherit the page's text colour even for
  // the first frame. These are the same colour values as the CSS tokens.
  const initial:Record<string,string>={
    core:paintHex(9,13,22),artery:paintHex(224,96,94),vein:paintHex(76,141,246),
  };
  const dark = node.ownerDocument.body.classList.contains("theme-dark");
  const canvas = node.ownerDocument.createElement("canvas");
  canvas.width = canvas.height = 1;
  const sample = canvas.getContext("2d", { willReadFrequently: true });
  const resolve = (value: string): string | undefined => {
    if (!value || value === "transparent") return;
    if (/^#[\da-f]{6}$/i.test(value)) return value;
    if (/^#[\da-f]{3}$/i.test(value)) return value.replace(/[\da-f]/gi, x => x + x);
    if (!sample || !win.CSS?.supports("color", value)) return;
    sample.clearRect(0, 0, 1, 1);
    sample.fillStyle = value;
    sample.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = sample.getImageData(0, 0, 1, 1).data;
    if (a) return paintHex(r, g, b);
  };
  paints.clear();
  parts.clear();
  for (const name of Object.keys(names)) {
    const key = name === "bright" && dark ? "--color-base-100" : name === "shade" && dark ? "--color-base-00" : names[name];
    const raw = (property: string) => resolve(style.getPropertyValue(property).trim());
    const accent=name==="cyan"||(!dark&&name==="blue") ? raw("--bbp-accent") : undefined;
    const vessel=name==="artery"||name==="vein"?raw("--bbp-"+name):undefined;
    const lightInk=!dark&&["muted","faint","normal","secondary","background"].includes(name)?raw("--bbp-"+name):undefined;
    const color = vessel ?? lightInk ?? accent ?? (name==="core"?raw(key):undefined) ?? initial[name] ?? raw(key) ?? (name === "background" ? raw("--color-base-00") : name === "secondary" ? raw("--color-base-10") : undefined)
      ?? resolve(name === "background" || name === "secondary" ? "Canvas" : style.color);
    if (color) {
      paints.set(name, color);
      paints.set(key, color);
    }
  }
  initialized = true;
  revision++;
}

export function themeRevision(): number {
  if (!initialized && typeof document !== "undefined" && document.body) refreshTheme();
  return revision;
}

export function ink(name: string, opacity?: number | string): string {
  themeRevision();
  const value = paints.get(name) ?? "var(" + variable(name) + ")";
  return opacity === undefined ? value : tint(value, opacity);
}

export function triplet(name: string): Triple {
  const value = name.startsWith("#") ? name : ink(name);
  const found = parts.get(value);
  if (found) return found;
  const n = Number.parseInt(value.slice(1), 16);
  const result: Triple = [n >> 16 & 255, n >> 8 & 255, n & 255];
  parts.set(value, result);
  return result;
}

export function channels(name: string): string {
  return triplet(name).join(", ");
}

export function tint(color: string, opacity: number | string): string {
  const amount = Math.max(0, Math.min(1, Number(opacity)));
  if (color.startsWith("var(") || color.startsWith("color-mix("))
    return "color-mix(in srgb, " + color + " " + amount * 100 + "%, transparent)";
  const base = color.startsWith("#") ? color.slice(0, 7) : paintHex(...color.split(",").map(Number) as Triple);
  return base + Math.round(amount * 255).toString(16).padStart(2, "0");
}

export function blend(a: string, b: string, weight: number): string {
  themeRevision();
  const key = a + ":" + b + ":" + weight;
  let result = paints.get(key);
  if (!result) {
    const x = triplet(a), y = triplet(b);
    const channel = (i: number) => x[i] + (y[i] - x[i]) * weight;
    result = initialized ? paintHex(channel(0), channel(1), channel(2))
      : "color-mix(in srgb, " + ink(a) + ", " + ink(b) + " " + weight * 100 + "%)";
    paints.set(key, result);
  }
  return result;
}
