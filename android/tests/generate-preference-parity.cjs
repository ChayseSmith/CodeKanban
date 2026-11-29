// Run at repository root after installing the VS Code extension's dependencies.
const fs=require('node:fs'),path=require('node:path');const root=path.resolve(__dirname,'../..');
const ts=require(path.join(root,'code-kanban/node_modules/typescript'));const moduleValue={exports:{}};
const compiled=ts.transpileModule(fs.readFileSync(path.join(root,'code-kanban/src/userPreference.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
new Function('require','module','exports',compiled)(()=>({}),moduleValue,moduleValue.exports);
const make=(id,rank=0)=>({boardId:'board',listId:'column',cardId:id,title:id,column:'To Do',rank});
(async()=>{const cases=[];async function add(name,items,order,additions=[]){const pairs=[];const result=await moduleValue.exports.rankPreferences(items,async(a,b)=>{pairs.push([a.cardId,b.cardId]);return order.indexOf(a.cardId)<order.indexOf(b.cardId)?a:b;},additions);cases.push({name,items,additions,order,pairs,expected:Object.fromEntries([...result].map(([item,rank])=>[item.cardId,rank]))});}
await add('new items',['A','B','C','D','E'].map(id=>make(id)),['D','E','C','B','A']);
await add('ranked with additions',[make('A',5),make('B',4),make('C',3),make('F'),make('G')],['G','F','C','B','A']);
await add('ties',[make('A',1),make('B',2),make('C',5),make('D',2),make('E',3),make('F',6)],['A','B','D','E','C','F']);
await add('preserve gaps',[make('A',3),make('B',10),make('C')],['A','C','B']);
await add('already ranked',[make('A',8),make('B',2)],['B','A']);await add('single',[make('A')],['A']);
await add('resumed batches',[make('A'),make('B'),make('C')],['E','B','D','A','C'],[[make('D')],[make('E')]]);
let seed=17;const random=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
for(let test=0;test<30;test++){let n=2+test%12;let items=Array.from({length:n},(_,i)=>make('item'+i,test%3===0?i%3+1:0));let order=items.map(item=>item.cardId);for(let i=order.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[order[i],order[j]]=[order[j],order[i]];}await add('deterministic case '+test,items,order);}
fs.writeFileSync(path.join(__dirname,'preference-parity.json'),JSON.stringify({cases},null,2)+'\n');console.log('Generated '+cases.length+' VS Code ranking cases.');})().catch(error=>{console.error(error);process.exitCode=1});
