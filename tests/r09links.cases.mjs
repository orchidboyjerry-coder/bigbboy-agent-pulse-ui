import test from "node:test";
import assert from "node:assert/strict";

export function r09LinksCases(m) {
  function scenario() {
    const glow = new m.GraphLinks(), strokes = [];
    let points = [];
    const ctx = {
      save() {}, restore() {}, setLineDash() {}, beginPath() { points = []; },
      moveTo(x,y) { points.push([x,y]); }, lineTo(x,y) { points.push([x,y]); },
      stroke() { strokes.push({alpha:this.globalAlpha,points}); }
    };
    const first = {source:{id:"A"},target:"B",line:{alpha:0.7,renderable:true},arrow:{visible:true,alpha:0.43}};
    const second = {source:"C",target:{id:"D"},line:{alpha:0.31},arrow:{alpha:0.29}};
    const coords = new Map(["A","B","C","D"].map((id,i)=>[id,{x:i+1,y:10}]));
    const r = {links:[first,second],engine:{options:{lineSizeMultiplier:0.63}}};
    const render = (now, active = [], enabled = true) => glow.render(ctx,r,enabled,new Set(active),coords,
      {A:{B:1,C:0,Z:1}, C:{D:1}}, now, true);
    return {glow,strokes,first,second,coords,r,render};
  }

  test("R09 ordinary links hide, active and hover edges remain native, original styles survive shutdown", () => {
    const {glow,strokes,first,second,r,render} = scenario();
    const saved = structuredClone(r);
    assert.equal(render(0),false);
    assert.equal(first.line.renderable,false);
    assert.equal(first.arrow.visible,false);
    assert.equal(second.line.alpha,0);
    assert.equal(second.arrow.alpha,0);
    render(10,["A"]);
    assert.deepEqual(first,saved.links[0]);
    assert.equal(second.line.alpha,0);
    r.highlightNode = {id:"D"};
    render(20);
    assert.deepEqual(second,saved.links[1]);
    delete r.highlightNode;
    render(30);
    render(40,[],false);
    assert.deepEqual(r,saved);
    render(50);
    glow.reset();
    assert.deepEqual(r,saved);
    assert.deepEqual(strokes,[]);
  });

  test("R09 one flash includes disjoint real edges, follows coordinates and decays without replay", () => {
    const {glow,strokes,coords,render} = scenario();
    render(0);
    glow.trigger(100,false);
    assert.equal(render(100),true);
    assert.deepEqual(strokes[0].points,[[1,10],[2,10],[3,10],[4,10]]);
    coords.set("C",{x:19,y:23});
    glow.trigger(260,false);
    assert.equal(render(280),true);
    assert.ok(strokes[2].alpha < strokes[0].alpha);
    assert.deepEqual(strokes[2].points[2],[19,23]);
    assert.equal(render(860),false);
    assert.equal(render(1300),false);
    assert.equal(strokes.length,4);
  });

  test("R09 native filters and already hidden links win, replacement sprites release old masks", () => {
    const {glow,strokes,first,second,r,render} = scenario();
    first.line.visible=false;
    render(0);
    glow.trigger(80,false);
    render(110);
    assert.deepEqual(strokes[0].points,[[3,10],[4,10]]);
    r.links=[];
    render(140);
    assert.equal(strokes.length,2);
    assert.equal(first.line.visible,false);
    assert.equal(second.line.alpha,0.31);
    delete r.links;
    render(210);
    assert.deepEqual(strokes[2].points,[[1,10],[2,10],[3,10],[4,10]]);
    r.engine.options.lineSizeMultiplier=0;
    render(235);
    assert.equal(strokes.length,4);
    r.engine.options.lineSizeMultiplier=0.5;
    glow.trigger(1200,true);
    render(1200);
    assert.equal(strokes.length,5);
    assert.ok(strokes.at(-1).alpha<=0.2);
  });
}
