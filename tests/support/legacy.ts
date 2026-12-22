// Synthetic values only. Keys follow the original HTML's fresh(), readTrade,
// readTemplate and submit handler. No private export is used.
export function legacyFixture() {
  const rules=[{id:'a',name:'Пробив'},{id:'b',name:'Pullback'}];
  const common={account:'cash',strategy:'setup',rules,selected:['a'],instrument:'BTCUSDT',
    direction:'Long',session:'London',structureTF:'4h',entryTF:'5m',risk:5};
  const targets=[{share:50,rr:2.5,outcome:'tp',customR:0},{share:50,rr:4,outcome:'be',customR:0}];
  return {version:1,
    accounts:[{id:'cash',type:'Personal',name:'Reference',initial:1000},
      {id:'demo',type:'Demo',name:'Demo research',initial:250},
      {id:'prop',type:'Prop Firm',name:'Challenge',initial:500},
      {id:'test',type:'Other',name:'Historical research',initial:750}],
    strategies:[{id:'setup',name:'Revised breakout',description:'New definition',rules:[{id:'a',name:'Renamed'},{id:'c',name:'Range'}]}],
    templates:[{...common,name:'Legacy plan',id:'plan',rr:null,targets:targets.map(({share,rr})=>({share,rr}))}],
    trades:[3,-1,3,1.25].map((actualR,i)=>({...common,id:'trade-'+i,created:1740900000120+i,
      date:'2025-03-02',strategyName:'Original breakout',direction:i===1?'Short':'Long',opened:'',closed:'',
      durationMin:i===0?null:30,notes:'<script>window.pwned=1</script>',balance:1000,riskMoney:50,
      rr:i===3?3.25:3,actualR,fees:i===3?3:0,...(i===3?{targets}:{})})),
  };
}
