// Resolved on demand so the same bundle can load without Node on mobile.
export function desktopModule<T>(name: string): T {
  const native = typeof window !== "undefined" && (window as Window & { require?: NodeRequire }).require;
  if (native) return native(name) as T;
  const builtIn = typeof process === "object" && process.getBuiltinModule?.(name);
  if (builtIn) return builtIn as T;
  if (typeof require === "function") return require(name) as T;
  throw new Error("Desktop runtime unavailable");
}
