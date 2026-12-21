import assert from 'node:assert/strict'
import {initial,step,lamps} from './panel.mjs'
const a=initial(),b=step(a,'test')
assert.deepEqual(lamps(b),[true,false,false])
assert.equal(step(b,'cut','23'),b)
assert.equal(step(a,'join','22'),a)
let c=step(step(b,'off'),'cut','23')
assert.deepEqual(step(c,'undo').edges,a.edges)
for(const [x,y] of [['22','33'],['33','22']]){
 let d=step(step(step(c,'join',x),'join',y),'test')
 assert(d.solved);assert.deepEqual(lamps(d),[true,true,true]);assert.equal(step(d,'cut','11'),d)
}
assert(!step(step(step(a,'join','32'),'test'),'off').solved)
console.log('OK')
