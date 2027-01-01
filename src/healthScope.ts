import type { App } from "obsidian";
import { plan } from "./pulseKernel";

type TemplatesHost = { internalPlugins?: { plugins?: { templates?: {
  instance?: { options?: { folder?: unknown } }
} } } };
type Scope = { folder: string; excludes: (path: string) => boolean };
const scopes = new WeakMap<App["vault"], Scope>();
const stored = new WeakMap<App["vault"], string>();

function liveFolder(app: App): unknown {
  return (app as TemplatesHost).internalPlugins?.plugins?.templates?.instance?.options?.folder;
}

export async function loadTemplateFolder(app: App): Promise<void> {
  if (typeof liveFolder(app) === "string") return;
  const vault = app.vault;
  try {
    const data = JSON.parse(await vault.adapter.read((vault.configDir || ".obsidian") + "/templates.json"));
    if (typeof data.folder === "string") stored.set(vault, data.folder);
  } catch {
    // An unconfigured core plugin has no templates.json.
  }
}

export function healthScope(app: App): Scope {
  const current = liveFolder(app);
  const folder = typeof current === "string" ? current : stored.get(app.vault) ?? "";
  const cached = scopes.get(app.vault);
  if (cached?.folder === folder) return cached;
  const roots = plan<string[]>("health-folders", folder);
  const excludes = (path: string) => {
    const name = path.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
    return roots.some(root => name.startsWith(root));
  };
  const scope = { folder, excludes };
  scopes.set(app.vault, scope);
  return scope;
}

export function healthFiles(app: App) {
  const { excludes } = healthScope(app);
  return app.vault.getMarkdownFiles().filter(file => !excludes(file.path));
}
