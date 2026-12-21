// Game-only abstract plug puzzle. All changes are immutable.
export const initial=()=>({mode:'off',edges:['11','23'],history:[],solved:false})
export function step(s,op,id){
 if(s.solved) return s
 if(op==='test')return {...s,mode:'test',solved:['11','22','33'].every(x=>s.edges.includes(x))}
 if(op==='off')return {...s,mode:'off'}
 if(s.mode!=='off')return s
 if(op==='undo'&&s.history.length)return {...s,edges:s.history.at(-1),history:s.history.slice(0,-1)}
 if(!/^[1-3][1-3]$/.test(id)||typeof id!=='string')return s
 let edges
 if(op==='cut'&&s.edges.includes(id))edges=s.edges.filter(x=>x!==id)
 else if(op==='join'&&!s.edges.some(x=>x[0]===id[0]||x[1]===id[1]))edges=[...s.edges,id]
 else return s
 return {...s,edges,history:[...s.history,s.edges].slice(-32)}
}
export const lamps=s=>[1,2,3].map(n=>s.mode==='test'&&s.edges.includes(''+n+n))
