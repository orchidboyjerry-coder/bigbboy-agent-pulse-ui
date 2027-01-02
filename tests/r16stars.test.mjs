import {hostPalette} from "./fixtures/test-theme.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const bundle = await build({
  stdin: { contents: 'export {refreshTheme} from "./src/theme"; export {NativeNodeAmbientFloat} from "./src/graphLayout"; export {drawContactLight} from "./src/livingVessel"; export {CodexJellyfishRenderer} from "./src/codexJellyfish";', resolveDir: process.cwd() },
  loader: {".png":"dataurl"}, bundle: true, write: false, platform: "node", format: "esm"
});
const { refreshTheme, NativeNodeAmbientFloat, drawContactLight, CodexJellyfishRenderer } = await import("data:text/javascript;base64," +
  Buffer.from(bundle.outputFiles[0].text + "\n//# sourceURL=galaxies.mjs").toString("base64"));

function sky(counts) {
  const scene = new NativeNodeAmbientFloat(), g = scene.galaxy;
  const nodes = [], links = [], r = { nodes, links, scale: 1, nodeScale: 1 };
  const add = id => {
    const node = { id, x: 0, y: 0, getSize: () => 10, circle: { tint: 0x808080, visible: true, alpha: 1 } };
    nodes.push(node);
    return node;
  };
  const systems = counts.map((count, k) => {
    const hub = add("图谱" + k + "/索引.md");
    const members = Array.from({ length: count }, (_, j) => {
      const target = add("图谱" + k + "/" + j + ".md");
      links.push({ source: hub, target });
      return target;
    });
    return { hub, members };
  });
  const lone = add("无链接.md");
  scene.setGalaxy(true);
  let time = 0;
  const step = (dt = 33) => g.advance(r, time += dt, false);
  step();
  return { scene, g, systems, lone, r, step };
}

test("R16 the filmed spiral, layered cluster and small orbit coexist on real note positions", () => {
  const { g, systems, r, lone } = sky([80, 53, 37, 26, 19, 13, 8]);
  assert.equal(g.index.size, r.nodes.length);
  assert.equal(g.model[1], 7);
  assert.deepEqual(r.nodes.filter(n => g.isHub(n.id)), systems.map(s => s.hub));
  assert.equal(g.isHub("removed"), false);
  assert.equal(g.model[g.index.get(lone.id) + 3], -2);
  for (const dark of [false, true]) {
    hostPalette(refreshTheme,dark);
    const colors = systems.map(({ hub }) => g.accent(hub, dark));
    assert.equal(new Set(colors).size, 7);
    assert.ok(colors.every(Boolean));
    for (const [i, { hub, members }] of systems.entries()) {
      const bands = new Map();
      for (const n of members) {
        assert.equal(g.accent(n, dark), colors[i]);
        const p = g.index.get(n.id), radius = g.model[p + 1];
        if (!bands.has(radius)) bands.set(radius, []);
        bands.get(radius).push(g.model[p + 2]);
      }
      const sizes = members.map(n => n.getSize());
      assert.ok(hub.getSize() > Math.max(...sizes));
      assert.equal(Math.max(...sizes),Math.min(...sizes),"equal degree and activity produce equal size");
      g.activity = new Map([[members[0].id, 20]]);
      assert.ok(members[0].getSize()>sizes[0] && members[0].getSize()<hub.getSize());
      g.activity = new Map();
      if (members.length >= 28) {
        // Check winding along one arm, not just the number of circles.
        const phases = [...bands].sort((a, b) => a[0] - b[0]).map(([, angles]) => Math.min(...angles));
        const distances = phases.slice(1).map((a, j) => a - phases[j]);
        assert.ok(phases.length >= 5);
        assert.ok(distances.every(d => Math.abs(d) > 0 && Math.abs(d) < Math.PI / 2 && d * distances[0] > 0));
      }
      if (members.length === 19) assert.ok(bands.size > 1);
      if (members.length === 8) assert.equal(bands.size, 1);
    }
  }
});

test("R16 branch weight, native hit size, selection and group ownership survive zoom", () => {
  const { scene, g, systems, r, step } = sky([80, 26, 8]);
  const [n, sibling, tagged] = systems[0].members;
  const before = n.getSize(), oldColor = g.accent(n, true);
  tagged.color = { rgb: 0xff2266 };
  r.links.push({ source: n, target: sibling });
  step();
  const branch = n.getSize();
  assert.ok(branch > before);
  const m = g.model;
  const draw = () => { step(); scene.updateNodes(r, false, 0, 33); };
  for (let i = 0; i < 50; i++) draw();
  r.highlightNode = n;
  const { x, y } = n, peer = sibling.x;
  for (const scale of [0.2, 1, 2.5, 0.4]) {
    r.nodeScale = Math.sqrt(scale);
    r.scale = scale;
    for (let i = 0; i < 8; i++) draw();
    assert.equal(g.model, m);
    const disc=n.getSize()*r.nodeScale;
    if(scale>=0.4)assert.ok(Math.abs(disc-branch)<1e-8);
    else assert.ok(disc>=branch && disc*scale>=2.8,"zoomed-out stars remain legible");
    assert.ok(Math.hypot(x - n.x, y - n.y) < 1e-6);
    assert.equal(g.accent(n, true), oldColor);
    assert.equal(g.accent(tagged, true), 0);
  }
  assert.ok(Math.abs(peer - sibling.x) > 0.1);
  g.reset();
  assert.equal(n.getSize(), 10);
  assert.deepEqual(tagged.color, { rgb: 0xff2266 });
});

test("R16 sparse, transition and dense arm counts have finite and separate native bodies", () => {
  for (const total of [1, 12, 13, 27, 28, 31, 37, 46, 47, 69, 74, 80, 121, 250, 600, 1500]) {
    const { g, r, step, systems } = sky([total, 3, 3]);
    const m = g.model;
    if (total >= 28) {
      const radii = systems[0].members.map(n => m[g.index.get(n.id) + 1]);
      assert.ok(new Set(radii).size >= 5, "lost spiral at " + total);
    }
    for (let t = 0; t < 4; t++) {
      // Re-evaluate the analytical targets at well-separated orbital phases.
      m[5] = 20 * t;
      for (const p of g.index.values()) m[p + 4] = m[p + 5] = NaN;
      step();
      const cells = new Map(), span = 2 * Math.max(...r.nodes.map(n => n.getSize()));
      for (const n of r.nodes) {
        const p = g.index.get(n.id), x = m[p + 4], y = m[p + 5], radius = n.getSize();
        assert.ok(Number.isFinite(x + y + radius) && radius > 0);
        const a = Math.floor(x / span), b = Math.floor(y / span);
        for (let u = a - 1; u <= a + 1; u++) for (let v = b - 1; v <= b + 1; v++) {
          for (const k of cells.get(u + ":" + v) || []) {
            assert.ok(Math.hypot(x - k.x, y - k.y) > radius + k.radius, "overlap at " + total + " satellites");
          }
        }
        const key = a + ":" + b;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push({ x, y, radius });
      }
    }
  }
});

test("R16 contact glint fades once, respects reduced motion and keeps canvas state balanced", () => {
  const levels = [];
  let stack = 0;
  const ctx = {
    createRadialGradient: () => ({addColorStop(){}}), translate(){}, scale(){},
    save(){stack++}, restore(){stack--}, fillRect(){levels.push(this.globalAlpha)}
  };
  const run = (age, reduce = false) => drawContactLight(ctx, {x:50, y:50}, 25, age, "#78f3f3", 1, reduce);
  run(-1); run(0,true); run(0); run(100); run(200); run(320); run(10000);
  assert.equal(levels.length,3);
  assert.ok(levels[0] > levels[1] && levels[1] > levels[2] && levels[2] > 0);
  assert.equal(stack,0);
});

test("R16 Codex contact and halo follow a resized hub instead of crossing its centre", () => {
  const eye = new CodexJellyfishRenderer();
  const id = "Index.md", coords = new Map([[id, {x:880,y:325}]]), radii = new Map([[id,40]]);
  eye.setKeepOutZones(null,radii);
  const now = Date.now();
  eye.ingestSignal({state:"reading",targets:[{query:id,mode:"read"}],ttlMs:30000},now);
  let arcs=[];
  const noop=()=>{}, gradient=()=>({addColorStop:noop});
  const ctx=new Proxy({createRadialGradient:gradient,createLinearGradient:gradient,measureText:()=>({width:20}),
    arc(x,y,r){if (x===880 && y===325) arcs.push(r)}},{get:(obj,key)=>obj[key]??noop});
  const step=ms=>{
    eye.step({perfNow:1000+ms,nowMs:now+ms,width:1200,height:800,coords,graphScale:0.55,isDarkTheme:true});
    arcs=[]; eye.draw(ctx);
  };
  for(let i=0;i<1800;i+=32)step(i);
  let clock=1800; for(const r of [40,14,55]){
    radii.set(id,r); step(clock+=32);
    const tip=eye.lastTentacleCurves.get(id)?.at(-1);
    assert.ok(tip);
    assert.ok(Math.abs(Math.hypot(880-tip.x,325-tip.y)-r)<0.01);
    assert.ok(arcs.length>=2 && arcs.every(a=>a>r));
  }
});

test("R17 equal populations have distinct orbital silhouettes and avoid body overlap", () => {
  for (const n of [8, 18, 28, 53, 80, 120]) {
    const {g, systems, step} = sky([n,n,n]);
    const m=g.model;
    if (n===8) assert.deepEqual(systems.map(group=>new Set(group.members.map(s=>m[g.index.get(s.id)+1])).size).sort(),[1,2,4]);
    for(let time=0; time<90;time+=3){
      m[5]=time;
      for(const p of g.index.values())m[p+4]=m[p+5]=NaN;
      step();
      const ratios=systems.map(({hub,members})=>{
        const pt=node=>{const i=g.index.get(node.id); return [m[i+4],m[i+5],node.getSize()]};
        const [cx,cy]=pt(hub),pts=[pt(hub),...members.map(pt)];
        let xx=0,xy=0,yy=0;
        for(let i=1;i<pts.length;i++){
          const [x,y,r]=pts[i];
          for(let j=0;j<i;j++) {
            const [u,v,s]=pts[j];
            assert.ok(Math.hypot(u-x,v-y)>r+s, [n,time,hub.id,i,j,Math.hypot(u-x,v-y),r+s].join('/'));
          }
          xx+=(x-cx)**2;xy+=(x-cx)*(y-cy);yy+=(y-cy)**2;
        }
        const d=Math.hypot(xx-yy,2*xy);
        return Math.sqrt((xx+yy-d)/(xx+yy+d));
      });
      assert.ok(Math.min(...ratios)+0.19 < Math.max(...ratios), ratios.join('/'));
    }
  }
});

test("R17 a grabbed sun carries its own system, a leaf moves alone and an old drag cannot bind to a replacement", () => {
  const {scene,g,systems,r,step}=sky([28,19,8]);
  const tick=()=>{step();scene.updateNodes(r,false,0,33)};
  for(let i=0;i<50;i++)tick();
  const [{hub,members:[a]},{hub:other}]=systems;
  const distance=(n,p)=>Math.hypot(n.x-p.x,n.y-p.y);
  const [p,q,o]=[hub,a,other].map(n=>({x:n.x,y:n.y}));
  assert.ok(g.grabAt(hub.id,p.x+140,p.y-65));
  tick();
  assert.ok(distance(hub,{x:p.x+140,y:p.y-65})<1e-6);
  assert.ok(distance(a,{x:q.x+140,y:q.y-65})<5);
  assert.ok(distance(other,o)<5);
  g.releaseGrab();
  tick();
  assert.ok(distance(hub,{x:p.x+140,y:p.y-65})<6);
  const after={...hub};
  a.x=a.y=0;
  assert.ok(g.grabAt(a.id,q.x+350,q.y-85));tick();
  assert.ok(distance(a,{x:q.x+350,y:q.y-85})<1e-6);
  assert.ok(distance(hub,after)<6);
  r.nodes[r.nodes.indexOf(a)]={...a};tick();
  assert.equal(g.grab,null);
  assert.equal(g.grabAt(hub.id,Infinity,10),false);
  assert.equal(g.grabAt("missing",10,10),false);
});
