# BigBBoy Agent Pulse UI — Video Aesthetic Visual Upgrade Spec (v1.0)

- **Benchmark Reference**: `/workspace/bigbboy-ref-video/ref.mp4` (`1920×1080`, `60fps`, `30s`)
- **Keyframes**: `/workspace/bigbboy-ref-video/frames/t_5.0.png`, `t_10.0.png`, `t_14.5.png`, `t_17.5.png`, `t_22.0.png`
- **Owner**: `🎨 E05 视觉设计` → Implement: `@⚙️ E01 工程执行` → Verify: `@🧪 E04 实机测试`
- **Hard Guardrails**:
  1. **Light mode 100% preserved** (do NOT break existing light-mode tokens/contrast; all dark glass tokens scope strictly under `:is(.theme-dark, [data-lg-theme="dark"])`).
  2. **Zero purple wash** (no purple ambient fills/borders; keep obsidian-dark + emerald-mint `#22d3a8` + ice-cyan `#7dd3fc` + amber-red `#ff6b3d` for write-conflict only).
  3. **No Release push** until Jerry explicitly confirms `"发布"` after real-device verification.
  4. **Zero performance regression**: keep Canvas 2D 60fps; no per-frame DOM layout thrashing or heavy full-screen CSS filters.

---

## 1. Dark Mode Liquid Glass Tokens (`styles.css`)

Replace the flat Tailwind slate-gray dark tokens in `:is(.theme-dark, [data-lg-theme="dark"]) .t1p-graph-host`:

```css
:is(.theme-dark, [data-lg-theme="dark"]) .t1p-graph-host {
  --t1p-bg: rgba(9, 15, 24, 0.78);
  --t1p-bg-elevated: rgba(11, 20, 31, 0.86);
  --t1p-border: rgba(160, 215, 235, 0.20);
  --t1p-border-strong: rgba(160, 225, 245, 0.36);
  --t1p-inset-highlight: inset 0 1px 0 rgba(210, 242, 255, 0.14);
  --t1p-text: #f3f8fc;
  --t1p-text-muted: #b8ccd8;
  --t1p-text-faint: #7c96a8;
  --t1p-chip-bg: rgba(16, 30, 44, 0.68);
  --t1p-chip-active-bg: rgba(34, 211, 168, 0.15);
  --t1p-chip-active-fg: #34e5b8;
  --t1p-card-idle-bg: rgba(10, 18, 28, 0.54);
  --t1p-card-active-bg: rgba(11, 21, 33, 0.88);
  --t1p-shadow: 0 14px 40px rgba(2, 6, 14, 0.62), inset 0 1px 0 rgba(210, 242, 255, 0.14);
  --t1p-accent: #22d3a8;
  --t1p-accent-secondary: #7dd3fc;
  --t1p-ok: #22d3a8;
  --t1p-warn: #f59e0b;
  --t1p-err: #ff6b3d;
}
```

### Floating Panels, Cards & Menus (`styles.css` + `src/dockPanel.ts`)
- **Backdrop glass**: `backdrop-filter: blur(18px) saturate(140%); -webkit-backdrop-filter: blur(18px) saturate(140%);`
- **Single-layer discipline**: NO nested inner boxes inside cards (`大框套小框` strictly forbidden). Use `1px solid rgba(160, 215, 235, 0.10)` hairline dividers between sections.
- **Corner radii**: Floating cards `16px`, buttons/rows `10px`, bottom replay bar & status badges `9999px` (full capsule).
- **Selected / hover row** (matching `t_14.5.png` `视角跟随锁定`): `background: rgba(34, 211, 168, 0.14); border: 1px solid rgba(34, 211, 168, 0.28); color: #34e5b8;`.
- **Spring transitions**: `transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease, background-color 160ms ease;` (menus open with `scale(0.94) -> scale(1)` + opacity fade).

---

## 2. Graph Nodes, Beams & Avatar Rail (`src/beamRenderer.ts` + `src/nativeGraphOverlay.ts`)

### Active Nodes (matching `t_5.0.png` & `t_10.0.png`)
- Replace wide blurry halos with **precision concentric rings**:
  - Core dot: solid role color + bright white-tinted center highlight.
  - Ring 1: `radius = nodeR + 5px`, `lineWidth = 1.25px`, role color at `0.78` alpha.
  - Ring 2: `radius = nodeR + 10px`, `lineWidth = 0.8px`, role color at `0.28` alpha.
- **Node title pills** (`renderHarvestedNodeLabels` / `drawActiveTitlePill`):
  - Dark glass fill `rgba(8, 15, 24, 0.82)`, `1px` role-tinted border at `0.42` alpha, `border-radius: 9999px`, crisp `12px` font (`#e8f3fa` or role tint), zero outer white glow.

### Connection Beams & Shift-Drag Dispatch
- **Sharp bezier curves**: reduce base beam width to crisp `1.5px–2.0px` core + soft `4px` outer glow at `0.18` alpha, linear gradient fading smoothly toward the graph node.
- **Traveling sparks**: 2–4 crisp bright white-core spark dots (`r = 2.2px` with short fading comet tail) gliding continuously along the bezier path.
- **Shift-drag dispatch preview** (`t_10.0.png`): crisp dashed line (`setLineDash([5, 5])`, `#34e5b8`, `1.5px`) from source node to dragged ghost node, plus floating glass `松开派单` capsule hint when hovering over a target Bot avatar.

### Avatar Rail (`src/nativeGraphOverlay.ts` + `styles.css`)
- Circular frameless avatar badges with **double concentric thin metallic/role rings** (outer glow ring `1.5px` in Bot's accent color, inner dark separator ring `1px`), clean right-side Bot label (`E01`, `E03`, etc.).
- Idle bots smoothly dim to `opacity: 0.42` in dark mode (preserving balanced dimming rule).

---

## 3. Codex Cybernetic Eyeball Upgrade (`src/codexJellyfish.ts` — `drawBiomechanicalEyeball`)

Matching `t_14.5.png` & `t_17.5.png`:
- **Porcelain sphere shading**: keep single living eyeball (no blinking, no trailing blood vessels), upgrade sclera radial gradient to glossy cool porcelain white (`#f4f9fc` center → `#c6dde8` edge) with crisp bottom-right **ice-cyan rim bounce light** (`rgba(120, 220, 245, 0.55)`) and subtle diagonal top-left specular highlight streak.
- **Sclera PCB traces**: ultra-fine `0.75px` cool titanium-gray (`rgba(110, 138, 158, 0.48)`) orthogonal/45° circuit lines with tiny `1.4px` solder pad dots radiating from the iris housing.
- **Mechanical Iris**: dark titanium outer mechanical bezel ring (`#1e2a36` with subtle gear notches), radial emerald-cyan iris filaments (`#22d3a8` / `#5efce8`), deep obsidian pupil strictly confined to `pupilR`.
- **Precision Radar HUD Ring**: concentric outside the eyeball (`r = eyeR * 1.18`), draw an ultra-thin `0.85px` rotating radar reticle ring with 36 fine tick marks, 4 cardinal bracket arcs in `#22d3a8` (`0.65` alpha), and dashed arc segments. Smoothly expands (`scale 0.88 -> 1.0`) when hovered or double-clicked.

---

## 4. Write-Conflict Shield Ring (`src/beamRenderer.ts`)

Matching `t_17.5.png`:
- Dual amber-red (`#ff6b3d`) concentric rings around the conflicted node:
  - Inner solid ring (`1.8px`, `#ff6b3d`), outer thin ring (`1px`, `rgba(255, 107, 61, 0.55)`), plus outer rotating short gear tick marks (`48` ticks, `length 3px`).
  - Centered crisp minimalist shield + exclamation glyph (`#ff8a5c`).
  - Top capsule pill `写冲突` and bottom capsule pill `<ActorA> + <ActorB>` in dark glass `rgba(14, 16, 22, 0.88)` with `1px solid rgba(255, 107, 61, 0.45)`.
  - Two amber-red glowing bezier arcs linking the shield ring to the two conflicting actors (e.g., Codex eyeball + Bot).
- On one-click repair (`一键补双链`), flash a single emerald-mint (`#22d3a8`) expanding confirmation ripple ring (`0.4s` ease-out).

---

## 5. Bottom 5x Replay Waveform Bar & Health Center (`src/dockPanel.ts` + `styles.css`)

- **Bottom Replay Bar** (`t_22.0.png`):
  - Full-capsule dark glass bar (`border-radius: 9999px`, `height: 48px`, single-layer glass, `1px` cold silver border).
  - Left: Play/Pause icon + crisp `5x` rate pill.
  - Center: **Emerald-mint vertical pulse waveform bars** (`2px` wide, `2px` gap, heights mapped to real event-density buckets along the timeline, played portion `#34e5b8`, unplayed `rgba(148, 195, 210, 0.25)`) directly above a slim `3px` progress track with a glowing mint circular thumb.
  - Right: clean divider + compact capsule tabs `演示 / 接入 / 语言` (active tab gets subtle dark-emerald capsule fill `rgba(34, 211, 168, 0.16)`).
- **Data Isolation Toggle Pill** (`t_22.0.png`): clean 2-column split glass pill (`真实数据` lock icon in `#34e5b8` | `1px` divider | `演示数据` play icon in `#60a5fa`) with small `独立隔离` emerald pill underneath.
- **Health Center Card** (`t_17.5.png`):
  - Clean header (`健康中心` + `近7天`), 3 minimalist circular radio toggles (`热力图 / 缺链 / 孤岛`), 7-column (`一～日`) rounded-cell dark matrix grid (cells light up in emerald intensity steps `rgba(34,211,168, 0.18 / 0.42 / 0.72 / 1.0)`), and one translucent dark-teal glass CTA button (`一键补双链`) at the bottom.
