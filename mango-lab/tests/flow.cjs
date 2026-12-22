const assert=require('node:assert/strict'),fs=require('node:fs'),flow=require('../flow/compiler.js');
for(const board of ['dev','s3']){
 const p=flow.make(board);
 for(const type of ['button','analog','timer'])for(const op of ['follow','toggle','not']){
  const r=p.rules[0];
  r.source=type;r.op=op;r.input=flow.boards[board].adc[0];r.value=500;
  assert.match(flow.compile(p),/digitalWrite/);
  const m={level:0};assert.equal(flow.update(r,m,0),op==='not');
  m.level=600;m.pressed=true;
  assert.equal(flow.update(r,m,501),op!=='not');
  assert.equal(flow.update(r,m,502),op!=='not');
  m.pressed=false;m.level=0;
  assert.equal(flow.update(r,m,1033),op!=='follow');
 }
 p.rules.push({...p.rules[0]});assert.throws(()=>flow.compile(p));
}
for(const field of ['source','board','input','op','output','value']){
 const p=flow.make();
 (field==='board'?p:p.rules[0])[field]='0; invalid;';
 assert.throws(()=>flow.compile(p));
}
const game=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(__dirname+'/../retro/orbit.wasm'))).exports;
game.tick(0);assert.equal(game.mode(),0);game.tick(4);game.tick(0);assert.equal(game.mode(),1);
game.tick(4);assert.equal(game.mode(),2);game.tick(0);game.tick(4);
for(let i=0;i<10000&&game.mode()!==3;i++){game.tick(0);game.pixels()}
assert.equal(game.mode(),3);assert.equal(game.health(),0);
game.tick(4);assert.equal(game.health(),3);assert.equal(game.points(),0);
console.log('Flow rules, conflict checks and Retro lifecycle OK');
