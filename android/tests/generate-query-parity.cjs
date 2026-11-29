// Regenerate from the checked-in VS Code implementation after installing its dependencies.
// Run from repository root: node android/tests/generate-query-parity.cjs
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../..');const ts=require(path.join(root,'code-kanban/node_modules/typescript'));
const modules={};function source(name){if(modules[name])return modules[name].exports;const module={exports:{}};modules[name]=module;const compiled=ts.transpileModule(fs.readFileSync(path.join(root,'code-kanban/src/kanban',name+'.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;new Function('require','module','exports',compiled)(ref=>source(ref.replace('./','')),module,module.exports);return module.exports;}
const engine=source('workItemQuery');const now=Date.parse('2026-11-28T12:00:00Z');Date.now=()=>now;
const card=(id,title,extra={})=>({id,title,description:'',labels:[],checkboxes:[],comments:[],...extra});
const rows=[
 {board:'Team',column:'Doing',card:card('a','Alpha 2',{description:'API shipping',storyPoints:2,priority:2,userPreference:5,difficultyEstimation:3,adoWorkItem:42,smItem:'SM-2',labels:[{title:'urgent'},{title:'api'}],checkboxes:[{title:'Ship docs'}],comments:[{comment:'Customer notes'}],deadline:'2025-01-01T12:00:00Z',parentId:'root',recurring:true,iteration:3})},
 {board:'Team',column:'To Do',card:card('b','alpha 10',{description:'API design',storyPoints:10,priority:10,userPreference:0,difficultyEstimation:1,adoWorkItem:7,smItem:'SM-10',deadline:'invalid',dueDate:'2027-01-01T12:00:00Z'})},
 {board:'Other',column:'Done',card:card('c','Beta',{description:'OPS production',storyPoints:1,priority:1,labels:[{title:'urgent'}],checkboxes:[{title:'Prepare release'}],comments:[{comment:'Needs review'}]})},
 {board:'Other',column:'Backlog',card:card('d','Zeta',{recurring:true,deadline:'2024-06-15T00:00:00Z'})},
 {board:'Team',column:'Doing',card:card('e','Alpha 2',{description:'API shipping',storyPoints:0,priority:2,adoWorkItem:0,labels:[{title:'api'}],dueDate:'2025-01-01T12:00:00Z'})},
];
const cases=[];function add(name,changes){const query={...engine.emptyQuery(),...changes};cases.push({name,query,expected:engine.applyQuery(rows,row=>row,query).map(row=>row.card.id)});}
for(const search of ['','API TEAM','  api  shipping  ','urgent customer','yes doing','0','nonexistent','2025-01-01','Ship docs'])add('search '+search,{search});
const values={title:'alpha',description:'API',storyPoints:'2',priority:'2',userPreference:'2',difficultyEstimation:'2',adoWorkItem:'7',smItem:'SM-2',labels:'urgent',dueDate:'2025-01-01T12:00:00Z',recurring:'Yes',iteration:'2',tasks:'Ship',comments:'review',parentId:'root',board:'Team',column:'Doing'};
for(const field of Object.keys(values)){
 for(const operator of ['contains','eq','gte','lte','empty','filled',...(field==='dueDate'?['overdue']:[])])add(field+' '+operator,{rules:[{field,operator,value:values[field]}]});
 for(const direction of ['asc','desc'])add(field+' sort '+direction,{sort:field,direction});
}
add('AND across search and rules',{search:'api team',rules:[{field:'priority',operator:'gte',value:'2'},{field:'storyPoints',operator:'lte',value:'2'}],sort:'title',direction:'desc'});
add('invalid numeric',{rules:[{field:'priority',operator:'gte',value:'invalid'}]});add('empty numeric',{rules:[{field:'priority',operator:'eq',value:''}]});add('invalid date',{rules:[{field:'dueDate',operator:'gte',value:'invalid'}]});
fs.writeFileSync(path.join(__dirname,'work-item-query-parity.json'),JSON.stringify({now,rows,cases},null,2)+'\n');console.log('Generated '+cases.length+' VS Code query parity cases.');
