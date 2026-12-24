/*!
 * 大枫树·枫律  V26   |   经典六键拆手   |   designed by 梅普露
 * Standalone JS. Source sections A/B match the shipped player.
 * API and DanceCube Studio adapter are in section C at the end.
 */
(function (scope, create) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = create();
  else scope.FenglvHands = create();
})(globalThis, function () {
'use strict';

// A. 枫律手序求解器及姿态代价表（原样）
// 枫律 21 • input times in seconds. Fingering attributes are the only row mutations.
// A hand state keeps contact through the tail of a hold. Travel, re-striking,
// and keeping a steady pulse use three different clocks.
// Relative penalties for movement and rhythm. Estimate all paths from
// the source rows, independent of chart title, difficulty or identifiers.
const handProfiles14={
 "smart": {
  "motionWeights": {
   "accel": 0.623,
   "brake": 0.521,
   "pass": 4.258,
   "guard": 1.294,
   "lift": 1.659,
   "chord": 0.93,
   "beat": 1.837,
   "travel": 0.434,
   "short": 3.957
  },
  "weights": {
   "clean": 0.591,
   "roll": 1.395,
   "snap": 0.553,
   "third": 6.729,
   "fourth": 2.556,
   "jump2": 10.042,
   "jump3": 6.599,
   "phase": 5.718,
   "distal": 1.188,
   "swap": 6.365,
   "rise": 1.45,
   "pivot": 8.912,
   "reserve": 2.129,
   "rebound": 2.1,
   "opposite": 7,
   "entry": 23,
   "unwind": 12.1,
   "reach": 1
  }
 },
 "effort": {
  "motionWeights": {
   "accel": 0.463,
   "brake": 0.89,
   "pass": 4.485,
   "guard": 0.763,
   "lift": 2.113,
   "chord": 0.737,
   "beat": 3.034,
   "travel": 0.395,
   "short": 3.985
  },
  "weights": {
   "clean": 1.512,
   "roll": 1.398,
   "snap": 0.865,
   "third": 6.768,
   "fourth": 1.127,
   "jump2": 11.638,
   "jump3": 6.518,
   "phase": 5.752,
   "distal": 1.029,
   "swap": 6.088,
   "rise": 1.106,
   "pivot": 10.079,
   "reserve": 4.039,
   "rebound": 2.496,
   "opposite": 7.062,
   "entry": 22.323,
   "unwind": 12.065,
   "reach": 1.026
  }
 },
 "pulse": {
  "motionWeights": {
   "accel": 0.823,
   "brake": 0.381,
   "pass": 2.148,
   "guard": 1.768,
   "lift": 2.939,
   "chord": 0.667,
   "beat": 3.136,
   "travel": 0.164,
   "short": 3.245
  },
  "weights": {
   "clean": 1.675,
   "roll": 1.443,
   "snap": 0.973,
   "third": 9.454,
   "fourth": 1.218,
   "jump2": 13.893,
   "jump3": 6.739,
   "phase": 6.869,
   "distal": 1.166,
   "swap": 5.282,
   "rise": 1.18,
   "pivot": 9.722,
   "reserve": 4,
   "rebound": 2.923,
   "opposite": 7.248,
   "entry": 19.241,
   "unwind": 15.459,
   "reach": 1.165
  }
 }
};
function assignHands(chart,options={}){
 const guide14=options.profile==='effort'?handProfiles14.effort:options.profile==='pulse'?handProfiles14.pulse:handProfiles14.smart;
 options={...options,weights:{...guide14.weights,...options.weights},motionWeights:{...guide14.motionWeights,...options.motionWeights}};
 const rows=chart.rows,n=rows.length,eps=1e-7;
 const stats={left:0,right:0,hard:0,cross:0,manual:0};
 if(!n)return stats;
 const ring=[0,0,5,4,1,2,3],x=[0,-1,-2,-1,1,2,1],y=[0,1,0,-1,1,0,-1];
 const cap=v=>Math.max(0,Math.min(1,v));
 const delta=(a,b)=>{const d=ring[b]-ring[a];return d>3?d-6:d< -3?d+6:d};
 const profile=options.profile||options.mode||'smart';
 const fixed=options.mode==='fixed'||profile==='fixed',pins=options.overrides||{},guide=options.hints||{},frozen=options.prefix||'';
 const route=profile==='effort',dragon=profile==='dragon',swap=profile==='pulse',
       split=profile==='split',sliding=profile==='slide',pages=profile==='pages',multi=profile==='search';
 const move=options.profile==='effort'?1.33:options.profile==='pulse'?.84:1;
 const pulse=options.profile==='effort'?.78:options.profile==='pulse'?1.45:1;
 const lag=(options.lag==null?65:Math.min(130,Math.max(0,+options.lag||0)))/1000;
 const W=options.weights||{};
 const physical=W.physical??1.95,arm=W.arm??2.1,reachWeight=W.reach??1;
 const tension=W.tension??1,bounce=W.bounce??1,roll=W.roll??1.29;
 let sorted=true;
 const items=rows.map((note,i)=>{
  const k=+note.key,t=+note.t,end=Math.max(t,note.end==null?t+(+note.dur||0):+note.end);
  const marked=pins[i],pre=frozen[i],pin=pre||marked,h=guide[i];
  if(i&&rows[i-1].t>t+eps)sorted=false;
  return {note,id:i,k,t,end,b:note.beginBeat??note.b??t*(chart.bpm||0)/60,home:+(k>3),len:end-t,
   pin:pin==='L'?0:pin==='R'?1:-1,manual:marked==='L'||marked==='R',pre:!!pre,h:h?(h.hand==='L'?0:1):-1,hw:h?h.weight:0,g:0};
 });
 if(!sorted)items.sort((a,b)=>a.t-b.t||a.k-b.k);
 const fs=[];
 for(let i=0;i<n;){
  const a=i,t=items[a].t,j=fs.length;
  while(i<n&&items[i].t-t<eps){items[i].g=j;i++}
  const prev=fs[j-1],size=i-a,gap=prev?t-prev.t:10;
  const f={a,b:i,j,t,gap,size,k:items[a].k,beat:prev?items[a].b-items[prev.a].b:10,fast:0,dir:0,sync:0,
    slide:0,landing:false,restart:false,double:0,parallel:false,run:0,arc:0,up:0,match:false,mask:0};
  if(prev&&prev.size===size&&gap<=.158+eps){
   const p=items[prev.a];
   let u=delta(p.k,f.k);
   if(size===1){
    if(Math.abs(u)===1)f.dir=u;
    f.fast=gap<=.1251||gap<=.157&&Math.abs(f.beat-.25)<.03?1:0;
    f.match=prev.k===f.k;
   }else if(size===2){
    const q=items[prev.a+1],k2=items[a+1].k;
    if(Math.abs(u)===1&&u===delta(q.k,k2))f.dir=u;
    else{u=delta(p.k,k2);if(Math.abs(u)===1&&u===delta(q.k,f.k))f.dir=u}
   }
  }
  fs.push(f)
 }
 const m=fs.length;
 // Relate consecutive double hits even when singles occur between them.
 // Repeating the same chord with reversed hands incurs a transition cost,
 // never a prohibition. A hold or a prepared exit can justify a switch.
 let lastChord=null;
 for(const f of fs){
  if(f.size!==2)continue;
  if(lastChord){
   const a=items[f.a].k,b=items[f.a+1].k,u=items[lastChord.a].k,v=items[lastChord.a+1].k;
   if((a===u&&b===v)||(a===v&&b===u)){
    f.chordSign=a===u?1:-1;
    // A long anchor can end just before a recurring chord. The
    // wrist that held it is usually closer than the one just passing by.
    const p=items[lastChord.a],q=items[lastChord.a+1];
    const held=p.len>q.len?p:q;
    const tail=f.t-held.end;
    const recall=held.len>.18&&tail>=-eps?cap((.342-tail)/.179)*cap((held.len-.18)/.17):0;
    f.echo=Math.max(cap((.94-f.t+lastChord.t)/.61),recall*(W.recall??1))
   }
  }
  lastChord=f
 }
 let anchor=-100;
 for(const f of fs){
  if(f.size!==1||!f.fast)anchor=-100;
  f.anchor=f.j-anchor;
  if(f.size===1&&(items[f.a].manual||items[f.a].h>=0))anchor=f.j
 }
 const close=(a,b)=>Math.abs(a-b)<.004+.115*Math.min(a,b);
 // Dense, evenly-spaced single-note phrases. Ignore a one-off triplet
 // between chords when deciding whether a phrase needs a persistent pulse.
 for(let j=1;j<m;){
  if(!fs[j].fast){j++;continue}
  let e=j+1;
  while(e<m&&fs[e].fast&&close(fs[e].gap,fs[j].gap))e++;
  const len=e-j+1;
  let repeats=0;
  for(let k=j;k<e;k++)if(fs[k].match)repeats++;
  for(let k=j;k<e;k++){
   const f=fs[k];
   f.run=len;
   f.sync=(len>=6?1:len===5?.89:len===4?.80:len===3?.42:.12)*
     (f.gap<=.106?1:.42+.58*cap((.147-f.gap)/.041));
   if(repeats===len-1)f.sync*=cap((.125-f.gap)/.035);
  }
  j=e;
 }
 // Distinguish a stationary alternating trill from a stream that travels.
 // A single edited key must not keep both arms on opposite sides forever.
 for(let j=3;j<m;j++){
  const f=fs[j],a=fs[j-1];
  if(f.fast&&a.fast&&fs[j-2].fast&&f.k===fs[j-2].k&&a.k===fs[j-3].k&&
      (f.k<4)!==(a.k<4)&&Math.abs(delta(f.k,a.k))>=2&&close(f.gap,a.gap)){
   for(let k=j-3;k<=j;k++)fs[k].trill=true
  }
 }
 for(let j=1;j<m;){
  if(!fs[j].match||!fs[j].fast){j++;continue}
  let e=j+1;while(e<m&&fs[e].match&&fs[e].fast&&close(fs[e].gap,fs[j].gap))e++;
  const length=e-j+1;
  for(let k=j;k<e;k++)fs[k].jackRun=length;
  j=e
 }
 // A train of two-hit accents is different from scattered singles or
 // a long jack. At a lane change the other hand can already be in place.
 for(let j=1;j<m;j++){
  const f=fs[j],p=fs[j-1],a=fs[j-2],b=fs[j+1],c=fs[j+2];
  if(!f.fast||!f.match||p.match||b?.match)continue;
  const prior=a?.match&&p.fast&&close(a.gap,f.gap)&&!fs[j-3]?.match;
  const next=c?.match&&b.fast&&close(c.gap,f.gap)&&!fs[j+3]?.match;
  if(prior||next){
   const away=prior&&Math.abs(delta(a.k,f.k))>=2||next&&Math.abs(delta(f.k,b.k))>=2;
   f.duplet=away?2:1;
   f.sync*=away?.045:f.gap>=.104?.175:.78
  }
 }
 // Analyse strokes in physical perimeter order. An extended circular
 // sweep needs a transfer before an arm goes past its comfortable sector.
 for(let j=1;j<m;){
  const q=fs[j];if(!q.dir){j++;continue}
  let e=j+1;
  while(e<m&&fs[e].dir===q.dir&&fs[e].size===q.size&&close(fs[e].gap,q.gap))e++;
  const length=e-j+1,first=fs[j-1];
  if(q.size===2&&length>=3){
   for(let k=j-1;k<e;k++){fs[k].double=length;fs[k].parallel=k>=j}
  }else if(q.size===1&&length>=3){
   // Treat downward slide and upward return separately. A short accidental
   // three-note arc in the middle of a stream does not imply a full sweep.
   const downward=y[first.k]>y[fs[j].k],prior=fs[j-2];
   const restart=!!(prior&&prior.arc>=3&&first.gap<=.164&&Math.abs(delta(prior.k,first.k))>=2);
   const follow=e+2<m&&fs[e].size===1&&fs[e].gap<=.164&&fs[e+1].dir===q.dir&&fs[e+2].dir===q.dir;
   const arc=length>=5||restart||follow||q.gap<=.063||Math.max(fs[j].run,fs[j-1].run)<=4;
   if(arc){
    first.arc=length;first.restart=restart;
    if(follow&&downward&&first.k===fs[e].k&&length===3){
     fs[j].repeatSweep=fs[j+1].repeatSweep=true;
     fs[e+1].repeatSweep=fs[e+2].repeatSweep=true;
    }
    for(let k=j;k<e;k++){
     const f=fs[k],from=fs[k-1].k;
     f.arc=length;
     if(y[f.k]>y[from])f.up=1;
     if(y[f.k]===-1&&y[from]===-1&&!downward&&e>k+1&&y[fs[k+1].k]===0)
      f.bottomTransfer=true;
     f.slide=q.dir;
     if(k-j>=1&&f.up&&fs[k-1].up)f.up=2;
     if(length>=5&&y[from]===-1&&y[f.k]===0&&downward)f.landing=true;
    }
   }
  }
  j=e;
 }
 // A brief downward sweep ending in a small hold often sits inside
 // a much longer stream. Recognize the gesture without changing the
 // rhythm of earlier or later taps. Prefer the natural side in a tie.
 for(let j=2;j<m;j++){
  const a=fs[j-2],b=fs[j-1],c=fs[j],tail=items[c.a].len;
  if(a.size!==1||b.size!==1||c.size!==1||!b.fast||!c.fast||!b.dir||b.dir!==c.dir||y[a.k]!==1||y[c.k]!==-1)continue;
  if(tail>.014&&tail<=.206&&close(b.gap,c.gap)&&!items[a.a].len&&!items[b.a].len&&b.run>=5&&!b.repeatSweep){
   b.catchTail=c.catchTail=true;
  }
 }

 
 // A double hit may join two descending sweeps. Follow both wrists
 // through the shared beat instead of ending all strokes at that beat.
 // Count only consecutive perimeter contacts with room to let go.
 function trace(f,z,step){
  const chain=[z];let slope=0,p=z,gap=0,fall=0;
  for(let i=1;i<4;i++){
   let g=fs[f.j+i*step];if(!g||g.size!==1)break;
   const q=items[g.a],d=delta(p.k,q.k),dt=Math.abs(q.t-p.t);
   if(Math.abs(d)!==1||dt>.132||dt<.034||slope&&slope!==d||gap&&!close(dt,gap))break;
   if((step===1?p.end-q.t:q.end-p.t)>eps)break;
   const drop=step*(y[p.k]-y[q.k]);
   if(drop<0)break;
   if(!drop&&chain.length>1&&((step===1&&y[q.k]===1)||(step===-1&&y[q.k]===-1)))break;
   slope=d;gap=dt;fall+=drop;chain.push(q);p=q;
  }
  return chain.length>=3&&fall>=1?{chain,slope:slope*step,gap,fall}:null
 }
 for(const f of fs){
  if(f.size!==2||f.double>=3||!fs[f.j-2]||!fs[f.j+2])continue;
  for(let n=0;n<2;n++){
   const x=items[f.a+n],z=items[f.a+1-n];
   if(y[x.k]!==-1||y[z.k]!==1)continue;
   const a=trace(f,x,-1),b=trace(f,z,1);
   if(!a||!b||!close(a.gap,b.gap)||a.slope===b.slope||a.fall+b.fall<3)continue;
   const seq=a.chain.concat(b.chain);
   if(seq.some(q=>q.pin>=0||q.h>=0||q.len>Math.max(.095,a.gap+eps)))continue;
   const strength=cap((.138-a.gap)/.047)*(W.bind??1);
   const lead=a.chain[a.chain.length-1];
   lead.entry=strength;
   // Each stroke traverses its own middle lane, including on a mirror.
   for(const part of [a,b]){
    const bias=part.slope>0?1:0;
    for(const v of part.chain){
     v.flow=bias;v.link=strength;
    }
    for(let i=1;i<part.chain.length;i++){
     const u=part.chain[i],v=part.chain[i-1];
     const q=u.t>v.t?u:v;
     q.linkStep=part.slope;
     const frame=fs[q.g];
     if(frame.size===1)frame.linkStroke=true;
    }
   }
   f.bridge=strength;
  }
 }
 // An outside pair followed by another hit on its lower pad can reserve
 // the upper wrist for that very same upper pad on the next double.
 // Use the free interval and the axis of the player's hands, not a fixed
 // hand for all same-side chords.
 for(let j=0;j<m-1;j++){
  const f=fs[j];if(f.size!==2||f.bridge||f.double>2)continue;
  let a=items[f.a],b=items[f.a+1];
  if(y[a.k]<y[b.k]){const tmp=a;a=b;b=tmp}
  const v=fs[j+1];
  if(a.home!==b.home||a.pin>=0||b.pin>=0||a.h>=0||b.h>=0)continue;
  const has=(g,k)=>g.size===2&&(items[g.a].k===k||items[g.a+1].k===k);
  if(y[a.k]===1&&y[b.k]===-1&&v.size===1&&v.k===b.k&&v.gap<.24&&v.gap>=.119&&fs[j+2]&&has(fs[j+2],a.k)&&
     fs[j+2].gap<.24&&b.len>.025&&b.len<=v.gap+eps&&items[v.a].len>.025){
   a.reserve=a.home;b.reserve=1-a.home;items[v.a].reserve=b.reserve;
  }
  if(y[b.k]===-1&&y[a.k]===0&&has(v,b.k)&&!has(v,a.k)&&v.gap<=.2&&fs[j+2]&&has(fs[j+2],b.k)&&!has(fs[j+2],a.k)&&fs[j+2].gap<=.2&&!a.len&&!b.len){
   b.pivot=b.home;a.pivot=1-b.home;
  }
 }


 // A player can sweep one lane of a double and hit the other lane separately.
 // Look for a fast, constant-direction descent across both height bands.
 // Limit the arc to four edges and never build a chain through a locked wrist.
 if(!fixed){
  let busy=-Infinity;
  for(let j=0;j<m;j++){
   const f=fs[j];
   f.busy15=busy>f.t+eps;
   for(let i=f.a;i<f.b;i++)busy=Math.max(busy,items[i].end);
  }
  for(let j=0;j+3<m;j++){
   const f=fs[j];
   if(f.busy15||f.size>2||f.bridge||f.linkStroke||f.sweep15)continue;
   let best=null;
   for(let i=f.a;i<f.b;i++){
    const first=items[i],level=y[first.k];
    if(level<1&&!(level===0&&f.size===2))continue;
    for(const step of [-1,1]){
     const arc=[first];let doubles=+(f.size===2),ribbons=+(first.len>.01);
     for(let g=j+1;g<m&&g<j+5;g++){
      const frame=fs[g],prev=arc[arc.length-1];
      if(frame.busy15||frame.size>2||frame.bridge||frame.linkStroke||frame.sweep15||
        frame.gap<.038||frame.gap>.136||!close(frame.gap,fs[j+1].gap))break;
      let q;
      for(let a=frame.a;a<frame.b;a++)if(delta(prev.k,items[a].k)===step){q=items[a];break}
      if(!q||y[q.k]>y[prev.k]&&!(arc.length===1&&level===0))break;
      // One rising pickup from a double is possible. Never combine a
      // bottom-to-top climb with the descent into a six-pad rotation.
      if(level===0&&arc.length===1&&y[q.k]!==1)break;
      doubles+=+(frame.size===2);ribbons+=+(q.len>.01);arc.push(q);
      const size=arc.length;
      if(size<4||y[q.k]!==-1||doubles>1||q.len>.213)continue;
      if(level===0&&(size!==5||ribbons<3))continue;
      const prior=fs[j-1]?.sweep15;
      const relay=prior?.tail&&prior.step===-step&&close(f.gap,frame.gap)&&Math.abs(delta(prior.k,first.k))>=2;
      if(size===4&&!doubles&&!relay&&ribbons<3)continue;
      const side=level===0?first.home:+(step>0);
      const rating=size*4+level+(relay?1:0);
      if(!best||rating>best.rating)best={arc:arc.slice(),step,side,rating,relay,gap:frame.gap};
     }
    }
   }
   if(!best)continue;
   const {arc,step,side,relay,gap}=best;
   const head=arc[0],tail=arc[arc.length-1];
   // A descending fragment inside a longer rotation would monopolise
   // the same arm every turn. Preserve the solver's transfer there.
   if(arc.some(q=>fs[q.g].arc>5))continue;
   // The second lane may be a stationary accent repeated on the next
   // beat. A four-note fragment alone is weak evidence in that case.
   const partner=f.size===2?items[head===items[f.a]?f.a+1:f.a]:null;
   if(arc.length===4&&partner?.k===arc[1].k)continue;
   // Don't borrow a wrist from the release before a sudden subdivision.
   const entry=fs[j-2],prep=fs[j-1];
   if(prep?.size===1&&y[prep.k]===1&&delta(prep.k,head.k)===step&&close(f.gap,gap))continue;
   if(entry?.size===2&&prep.size===1&&f.gap>gap*1.45&&
     items.slice(entry.a,entry.b).some(z=>z.len>.105&&Math.abs(z.end-prep.t)<.028&&z.k!==prep.k))continue;
   // Check a forced return before rewarding the last step. A very close
   // double needs both wrists, so the sweeping wrist must reach its own
   // side of that chord even if the other wrist is already there.
   let tight=false;
   for(let offset=1;offset<=2;offset++){
    const out=fs[tail.g+offset];
    if(!out||out.t-tail.end>=.135)break;
    if(out.size===2){
     const a=items[out.a],b=items[out.a+1],free=out.t-tail.end;
     const distance=q=>Math.abs(delta(tail.k,q.k));
     const d=x[a.k]===x[b.k]?Math.min(distance(a),distance(b)):
        distance((x[a.k]>x[b.k])===!!side?a:b);
     if(d===3||d===2&&free<.104||free< -eps)tight=true;
    }
   }
   if(tight)continue;
   const strength=cap((.143-gap)/.045);
   for(let a=0;a<arc.length;a++){
    const q=arc[a],frame=fs[q.g];
    const v={prev:a?arc[a-1].id:-1,k:q.k,step,side,strength,tail:a===arc.length-1,relay:!!relay};
    frame.sweep15=q.sweep15=v;
   }
  }
 }

 // Estimate the local sixteenth from the beat map, not the song's first BPM.
 // The two clocks differ across tempo changes, stops and irregular TXT rows.
 for(let j=0;j<m;j++){
  const f=fs[j],q=f.beat>eps?f.gap/(4*f.beat):0;
  f.unit=q>=.03&&q<=.30?q:15/(+chart.bpm||150);
 }
 // Segment gestures before pricing individual taps. A run of sixteenths can
 // contain several separate downward strokes (including a mirrored answer).
 // A lone matching triplet in a long stream is weak evidence. Use the entire
 // neighbourhood on both sides; don't reward upward loops or force one wrist
 // to follow a stroke through a conflicting chord.
 if(!fixed){
  const arcs=[];
  for(let j=1;j<m;){
   const f=fs[j];
   if(!f.dir||f.size!==1||!f.fast||f.gap>.138){j++;continue}
   let end=j;
   while(end+1<m&&fs[end+1].size===1&&fs[end+1].dir===f.dir&&
     fs[end+1].fast&&close(fs[end+1].gap,f.gap))end++;
   let a=j-1;
   while(a<end){
    if(y[fs[a].k]!==1||y[fs[a+1].k]>y[fs[a].k]){a++;continue}
    let b=a+1;
    while(b<end&&y[fs[b+1].k]<=y[fs[b].k])b++;
    if(b-a>=2&&y[fs[b].k]===-1&&end-j<5){
     let clear=true;
     for(let i=a;i<b;i++)if(items[fs[i].a].end>fs[i+1].t+eps)clear=false;
     if(clear)arcs.push({a,b,dt:f.gap,dir:f.dir});
    }
    a=b;
   }
   j=end+1;
  }
  for(let u=0;u<arcs.length;u++){
   const {a,b,dt,dir}=arcs[u];
   const inside=k=>k>0&&k<m&&fs[k].fast&&close(fs[k].gap,dt);
   let lo=a,hi=b;
   while(a-lo<6&&inside(lo))lo--;
   while(hi-b<6&&inside(hi+1))hi++;
   const neighbor=v=>v&&close(v.dt,dt)&&Math.max(a-v.b,v.a-b)<=4&&
     Math.max(fs[a].t-fs[v.b].t,fs[v.a].t-fs[b].t)<dt*4.45;
   const paired=neighbor(arcs[u-1])||neighbor(arcs[u+1]);
   const surround=a-lo+hi-b;
   const quality=b-a>=4?1:paired?.97:surround===0?.93:surround<=2?.76:surround<=4?.44:.10;
   let strength=quality*cap((.146-dt)/.046);
   if(b-a===2&&surround>=3&&!paired&&!items[fs[b].a].len)strength*=.4;
   if(strength<.22)continue;
   // Estimate the take-off at the far end, with both possible chord
   // orientations still live. A final handoff can be the only safe route.
   const out=fs[b+1],last=items[fs[b].a];
   let brake=false;
   if(out&&out.size===2&&out.t-last.end<.113){
    const [l,r]=[items[out.a],items[out.a+1]].sort((i,j)=>x[i.k]-x[j.k]);
    // Either wrist can land on either pad of a vertical pair.
    const distance=q=>Math.abs(delta(last.k,q.k));
    brake=(x[l.k]===x[r.k]?Math.min(distance(l),distance(r)):distance(dir===1?r:l))>=2;
   }
   for(let k=a;k<=b;k++){
    const h=fs[k];
    if(h.linkStroke||h.sweep15)continue;
    const g=k===b&&brake?strength*.16:strength;
    if(k>a&&g>.25){
     h.slide=dir;h.arc=b-a+1;
     h.sync*=1-.90*g;
    }
    h.glide20={edge:k>a,side:+(dir>0),g,dir};
   }
  }
 }
 const side=(mask,i,z)=>z.pin>=0?z.pin:i<6?mask>>i&1:z.home;
 function choices(f,l,r){
  const a=items[f.a],b=items[f.a+1];
  if(fixed||f.size>2||l!==r){
   let mask=0;
   for(let k=f.a;k<f.b&&k<f.a+6;k++){
    const z=items[k];let h=z.pin>=0?z.pin:!fixed&&l!==r?+l:z.home;
    mask|=h<<(k-f.a)
   }
   if(!fixed&&f.size===2&&l!==r&&a.pin>=0&&b.pin<0&&a.pin===+(!l))mask=a.pin?1:2;
   if(!fixed&&f.size===2&&l!==r&&b.pin>=0&&a.pin<0&&b.pin===+(!l))mask=b.pin?2:1;
   return [mask]
  }
  if(f.size===1)return a.pin>=0?[a.pin]:[a.home,1-a.home];
  if(a.pin>=0&&b.pin>=0)return [a.pin+2*b.pin];
  if(a.pin>=0)return [a.pin?1:2];
  if(b.pin>=0)return [b.pin?2:1];
  return [2,1]
 }
 // Signed wrist-to-wrist angle, in steps of 60 degrees, relative to the
 // player's shoulders. A transition through ±180° is a wrap, not a reset.
 const angle=new Float64Array(49);
 for(let a=1;a<=6;a++)for(let b=1;b<=6;b++)angle[a*7+b]=Math.atan2((y[b]-y[a])*Math.sqrt(3),x[b]-x[a])*3/Math.PI;
 function chord(l,r,L,R,f){
  if(!l||!r||l===r)return 0;
  const point=6*l+r-7;
  const v=angle[l*7+r],abs=Math.abs(v),scale=cap((.28-f.gap)/.16);
  let c=abs>2.55?29:abs>2.05?9:abs>1.52?1.35:abs>1.08?.56:0;
  c+=costPose13[point]*physical;
  if(L&&R&&f.double<3&&Math.abs(delta(L.k,l))>=2&&Math.abs(delta(R.k,r))>=2){
   const longest=f.t-Math.min(L.end,R.end);
   c+=12*cap((.20-longest)/.055);
  }
  if(x[l]>x[r]&&f.double<3&&!f.bridge){
   const stay=Math.min(.28,fs[f.j+1]?.gap??.15);
   const sustained=L&&R&&x[L.k]>x[R.k]&&f.t-Math.min(L.end,R.end)<.23;
   c+=(sustained?2.4:1)*stay*12*(x[l]-x[r]);
  }
  if(f.bridge&&items[f.a].flow===(items[f.a].k===l?0:1)){
   // A brief split on the upper/lower pads clears the way for the
   // second sweep. It still costs more than an uncrossed posture.
   return c*tension+(abs>1.5?2.8:0);
  }
  if(f.double>=4&&abs>1.52)c+=14;
  if(abs>1.5&&x[l]>0&&x[r]<0&&f.double!==3)c+=(W.crossed??9.8)+
   5*cap(Math.max(items[f.a].len,items[f.b-1].len)/.205);
  if(abs>1.52&&f.double!==3)c+=arm*(abs>2.05?4.24:1.72);
  if(abs>1.48&&L&&R&&L.g===R.g&&L.g===f.j-1&&Math.abs(angle[L.k*7+R.k])>1.52)c+=arm*1.4;
  if(!L||!R||L.g!==R.g||L.g!==f.j-1||f.gap>.34)return c*tension;
  c+=costChange13[36*(6*L.k+R.k-7)+point]*.10*scale*physical;
  const before=angle[L.k*7+R.k],raw=Math.abs(v-before);
  const turn=Math.min(raw,6-raw);
  // A transition with hands trading endpoints in the same short window
  // raises the collision risk even if neither endpoint looks crossed.
  if(raw>3.05)c+=scale*(22+5*(6-raw));
  if(turn>2.4)c+=scale*7;
  if(L.k===r&&R.k===l)c+=10*scale+2;
  if(f.parallel&&f.double<=3&&turn>1.55)c+=5.5*scale;
  if(f.parallel&&f.double>=4&&turn>1.55)c+=1.1*scale;
  if((v*before<0&&Math.abs(before)>1.4&&abs>1.4))c+=13*scale;
  return c*tension
 }
 function effort(z,s,p,o,prevDir,sameCount,stroke,f,otherLock){
  const k=z.k,wrong=s!==z.home,prev=!!p&&p.g===f.j-1,adj=!!p&&p.g===f.j-2;
  const dtime=p?f.t-p.t:2,after=p?f.t-p.end:2;
  const dir=p?delta(p.k,k):0,d=p?Math.abs(dir):0;
  const otherPrev=o&&o.g===f.j-1,through=otherLock||lag>eps&&!!o&&o.len>.115&&o.end>f.t-lag-eps;
  const sweep=z.sweep15;
  const joined=!!sweep&&prev&&sweep.prev===p.id&&after>=-eps&&!otherLock;
  const carry=joined?sweep.strength:0;
  const stretch=wrong?(Math.abs(x[k])===2?1.32:.77):0;
  let cost=stretch*(otherLock?.24:z.len>.14?2.3:f.arc&&f.slide?.67:1);
  // In a one-hand phrase the resting wrist can lift and retract. A held
  // wrist is anchored, so the whole path of the free arm must clear it.
  if(f.size===1&&o&&k!==o.k){
   const reversed=s?x[o.k]-x[k]:x[k]-x[o.k];
   const available=f.t-o.end;
   const suspension=otherLock?1:cap((.266-available)/.19);
   const pose=costPose13[s?6*o.k+k-7:6*k+o.k-7];
   if(pose>0&&suspension>0)cost+=physical*pose*suspension*(otherLock?2.5:available<.02?1:f.sync>=.45?.12:.34);
   if(reversed>0&&suspension>0){
    const stretch=reversed===1?.8:reversed===2?1.6:reversed===3?3.65:5.1;
    const joint=otherLock?4.4:available<.013&&o.len>.105?1.65:f.slide||f.sync>=.45?.27:.66;
    cost+=arm*stretch*suspension*joint
   }
  }
  if(wrong&&f.arc>=3&&!f.slide&&!f.restart)cost+=(p?1.5:2.3);
  if(wrong&&z.len>.30)cost+=2.6;
  if(wrong&&f.trill&&!otherLock&&z.pin<0)cost+=6.8;
  if(wrong&&Math.abs(x[k])===2&&!otherLock){
   // 2 and 5 are the farthest pads for the opposite shoulder. A player
   // may accept this reach to maintain a steady stream or carry a sweep.
   const beat=!!otherPrev&&!f.slide&&f.sync>=.47&&f.size===1;
   const inertia=prev&&prevDir===dir&&d===1&&y[k]<y[p.k]&&f.slide;
   const anchor=prev&&!d&&p.len===0&&after<=.17;
   const stiff=!!o&&o.len>=.105&&o.end>f.t-.068;
   const premium=stiff?.37:beat?.47:inertia?.72:anchor?1.65:f.size===2?2.6:4.4;
   cost+=premium*(W.distal??1.1)*move
  }
  if(!otherLock&&z.pin<0&&z.h<0){
   // Decide whether a sweep can actually start from this beam state.
   // Reaching the first pad matters as much as keeping the middle easy.
   if(z.entry&&s===z.flow&&d>=2&&after<.148){
    const strain=cap(((d===3?.158:.126)-after)/.052);
    cost+=strain*z.entry*(W.entry??23)*(d===3?1.22:1)*move;
   }
   // In a stream the outside pads on opposite shoulders are very far
   // apart. Prefer the other phase of the same alternating rhythm when
   // the hands are both free and there is no ongoing sweep.
   if(wrong&&Math.abs(x[k])===2&&otherPrev&&o.home===s&&Math.abs(x[o.k])===2&&
      f.size===1&&fs[o.g].size===1&&!f.slide&&!fs[o.g].slide&&f.gap<.137&&
      !o.len&&!through&&!o.link&&!z.link&&o.pin<0&&o.h<0){
    cost+=(W.opposite??7)*cap((.142-f.gap)/.046)*move;
   }
   if(z.link&&s!==z.flow)cost+=z.link*(W.path??5.6);
   if(z.linkStep&&z.link&&(!prev||z.linkStep!==dir))cost+=z.link*(W.join??4.8);
   if(z.reserve!=null&&s!==z.reserve)cost+=(W.reserve??2.6);
   if(z.pivot!=null&&s!==z.pivot)cost+=(W.pivot??9.5);
  }
 // Coming off a held cross-body chord, keep the free hand on the
 // next attack if the held wrist would need to start early to return.
 // A deliberate zero-lag setting and continuous glides disable this term.
 if(p&&o&&!otherLock&&z.pin<0&&z.h<0&&lag>.001&&p.home!==s&&!wrong&&d===1&&
    after<.032&&after>=-eps&&p.len>=.112&&p.len<.29&&o.g===p.g&&o.len<eps&&
    f.size===1&&prev&&fs[p.g].size===2&&!f.slide&&!z.link&&
    Math.abs(delta(o.k,z.k))<=2&&z.len<eps){
  const ready=cap((f.t-o.end-.108)/.05);
  const leave=cap((lag-after)/.062);
  cost+=(W.unwind??12.1)*ready*leave*cap((.032-after)/.032)*move;
 }


 // Cost of moving directly off the tail when another hand is available.
 // Neighbouring short ribbons still slide without a forced lift.
 if(p&&p.len>=.116&&after<.036&&after>=-eps&&d>0&&f.size===1&&!otherLock&&o&&o.end<f.t-.11&&z.len<eps&&!f.slide&&
    z.h<0&&z.pin<0&&!z.link)cost+=(W.clean??1.25)*cap((.036-after)/.036)*cap(lag/.065);



  if(z.h>=0&&!otherLock){
   const sample=guide[z.id];
   if(s!==z.h)cost+=z.hw;
   if(sample.prev!=null&&f.size===1&&fs[f.j-1]?.size===1){
    const predicted=prev?s:1-s;
    if(predicted!==sample.prev)cost+=sample.keep?8.65:3.1
   }
  }
  if(sweep&&!otherLock&&z.pin<0&&z.h<0){
   // Lower the cost of a coherent gesture. A missed edge has no extra
   // penalty. The reach into it and the delay out of it are still paid.
   cost-=carry*(W.glide15??5);
   if(s!==sweep.side)cost+=sweep.strength*(W.side15??2.8);
  }
  if(otherLock&&o.k===k)cost+=55;
  if(after< -eps)cost+=550;
  if(p){
   const speed=cap((.211-after)/.13);
   if(!d){
    const fatigue=cap((.119-dtime)/.031);
    // Two fast taps may be deliberate. The third and fourth are markedly
    // costlier. Use onset-to-onset spacing, not time since release.
    if(prev){
     cost+=bounce*(.14+fatigue*(1.08+(sameCount>=2?6.8:0)+(sameCount>=3?9:0))+cap((.065-dtime)/.03)*7);
     if(p.len>0)cost+=cap((.045-after)/.045)*3.6;
     if(dtime<=.30)cost-=.73*cap((dtime-.101)/.027)*cap((after-.012)/.027);
    }else if(dtime<.108)cost+=1.6;
   }else{
    let travel=.0;
    if(d===1){
     travel=.17+.42*speed+.83*cap((.071-after)/.05);
     if(prevDir&&dir===-prevDir)travel+=1.2*cap((.172-after)/.092);
    }else{
     const far=d===3;
     travel=(far?1.26:.73)*cap((.54-after)/.245)+(far?4.85:3.15)*cap(((far?.24:.19)-after)/.125)
       +(far?7.2:5.6)*cap((.105-after)/.07);
     if(Math.abs(prevDir)===1&&dir*prevDir<0)travel+=1.05*speed;
    }
    if(p.len>0){
     if(d===1&&after<.026&&p.len>.107&&z.len<eps&&!otherLock&&o&&o.end<=f.t-.12){
      const follow=fs[f.j+1];
      if(follow?.size===2&&follow.gap>.12&&follow.gap<.252&&(items[follow.a].k===k||items[follow.a+1].k===k))travel+=3.45
     }
     if(d===1&&after<.04&&dtime>.112&&dtime<.22&&z.len>0)travel-=1.4;
     if(d>1)travel+=reachWeight*cap((.126-after)/.049)*(d===3?7.9:1.1);
     travel+=cap((.066-after)/.066)*(d===1?(p.len<.095?.5:1.32):d===2?6:10);
     if(p.len>=.105&&lag>0&&after<lag)travel+=cap(1-after/lag)*(d===1?1.32:3.6)
    }
    if(d>=2){
     // Price short take-offs smoothly using the time since the last release.
     // Ease the cost in sustained rotations, where breaking the wrap safely
     // may require both hands to jump in the same gap.
     const short=cap(((d===3?.161:.118)-after)/(d===3?.060:.050));
     const chase=(f.double>=4?.32:f.sync>.76&&f.size===1&&f.run>=5&&after>.105?.49:1)*(p.len>0?W.fromHold??1.25:1);
     travel+=short*(d===3?W.jump3??5:W.jump2??9)*chase;
    }
    // Measure combined strain from consecutive large movements of
    // one wrist, even when another hand plays intervening notes. A quick
    // change of direction costs more than continuing the same sweep.
    if(!otherLock&&f.size===1&&z.pin<0&&!f.trill&&f.anchor>=100&&z.h<0){
     const tired=cap((.237-dtime)/.062);
     if(d>=2&&Math.abs(prevDir)>1){
      const back=dir===-prevDir||Math.abs(dir)===3||Math.abs(prevDir)===3;
      travel+=tired*(back?W.snap??.72:W.chain??.48);
      if(stroke>=2){
       const burden=cap((.214-after)/.036)*cap((.29-dtime)/.093);
       const preserve=f.sync>.74&&!f.slide&&f.run>=6?W.steady??(options.profile==="pulse"?.27:options.profile==="effort"?1:1):1;
       const shorter=!wrong&&p.home===s&&d===2&&Math.abs(prevDir)===2;
       const severity=shorter?W.home??0.45:d===3||Math.abs(prevDir)===3?W.full??1.14:1;
       travel+=burden*preserve*severity*((W.third??8)+(stroke>=3?W.fourth??1.6:0));
      }
     }
     if(d>=2&&wrong&&Math.abs(x[k])===2&&o&&f.t-o.t<.135)travel+=tired*(W.strain??1.5);
     
    }
    cost+=travel*move;
   }
   if(dtime<.176&&d===1&&dir===prevDir&&!prev&&!otherLock&&y[k]>y[p.k]&&z.home===s){
    cost+=(W.rise??1.08)*(f.sync>.45?.76:2.6)
   }
   if(dtime<.22&&d===1&&dir===prevDir&&prev){
    if(stroke>=3)cost+=3.2*(1-carry);
    if(stroke>=4)cost+=12;
    if(y[k]>y[p.k]&&y[p.k]===0)cost+=f.size===1?4.2:2.25;
    if(y[k]>y[p.k]&&!otherLock){
     // The loaded arm is at the bottom of its arc. A third upward
     // contact puts the player in a poor position for the return.
     const room=!!o&&o.len>.08&&f.t-o.end<.046?.35:1;
     cost+=room*(z.home===s?5.5:2.3)*(W.rise??1.08)*(f.size===2?.68:f.fast?.98:.68)
    }
   }
   
  }
  if(o&&o.k===k&&otherPrev&&!otherLock&&(!p||p.k!==k)){
   // A B (A+B) at eighth-note spacing. Both wrists are often already
   // in place. Do not preserve an awkward reach to the opposite side.
   const before=fs[o.g-1];
   if(f.size===2&&k!==2&&k!==5&&Math.abs(z.b-o.b-.50)<.022&&f.t-o.end>=.052-eps&&
     fs[o.g].size===1&&before?.size===1&&before.k===(items[f.a].k===k?items[f.a+1].k:items[f.a].k))cost+=1.5;
   const g=f.t-o.t;
   if(g>=.105&&f.t-o.end>=.034&&g<=.285&&!(f.jackRun>=4&&g<.121)){
    cost+=(f.size===1?3.25:1.64)*cap((g-.118)/.04);
    if(d>=2)cost+=1.7*cap((g-.105)/.033)
   }
  }
  if(f.size===1&&!otherLock){
   if(p&&p.len>.08&&d===1&&after<lag&&z.len>.08&&dtime>.112&&dtime<.226&&!wrong)cost-=.9;
   const last=fs[f.j-1];
   const single=last?.size===1;
   if(prev&&single){
    const keep=through&&o&&o.len>.115;
    let beat=f.sync*6.3*pulse*roll;
    if(keep)beat*=.28;
    if(f.slide)beat*=.08;
    if(z.linkStep&&z.link&&dir===z.linkStep)beat*=.14;
    if(f.catchTail&&d===1&&!wrong)beat*=W.sweep??.11;
    if(!d)beat*=1-.93*cap((dtime-.098)/.027);
    if(!d&&f.jackRun>=4){
     beat+=cap((.120-dtime)/.013)*2.65;
     if(sameCount>1)beat+=cap((.121-dtime)/.01)*.51;
     if(fs[f.j-2]?.match)beat+=.08
    }
    if(f.match&&f.run<=3)beat*=.40;
    if(z.h===s&&guide[z.id].keep)beat*=.2;
    if(f.anchor<100&&!f.trill&&f.sync>=.38&&!f.slide&&!keep&&dtime<.13&&z.h<0&&!(f.duplet&&f.anchor>1)){
     // A deliberate double normally flips the alternating phase for the
     // rest of this stream. Let an occupied or unreachable hand fall back.
     const ready=!o||f.t-o.end>=.137||Math.abs(delta(o.k,z.k))<=1;
     beat+=(ready?(f.anchor<=3?22:14):6.5)*pulse
    }
    
    if(carry)beat*=1-.97*carry;
    cost+=beat;
    if(f.duplet===2&&sameCount<2&&d===0)cost-=.45;
    if(f.restart)cost+=7.8;
    if(f.landing)cost+=5.3;
    if(d===1&&p&&y[k]>y[p.k]&&f.slide&&prevDir===dir)cost+=.68;
    if(f.up===2&&prevDir===f.slide)cost+=4.0;
    if(!f.slide&&!keep&&d&&f.fast)cost+=.53;
   }
   if(single&&f.slide){
    const linked=prev&&dir===f.slide;
    if(!linked&&!f.landing&&!f.up)cost+=(f.repeatSweep||f.gap<=.054&&!f.bottomTransfer?9.7:f.bottomTransfer?.54:f.arc<=4?3.68:3.12);
    if(!linked&&f.up===1&&!f.landing)cost+=1.68;
    if(!linked&&f.up===2&&adj&&prevDir===0)cost+=.14;
   }
   if(p&&p.len>.105&&after>=-eps&&after<lag&&d>0&&o&&otherPrev)cost+=2.5;
  }
  return cost
 }

 const motion14=makeEffort14(fs,items,options);
 // A hold's musical end remains exact. Reserve part of the release for
 // uncurling the fingers before a new strike. Short ribbons and a continuous
 // slide take much less time to peel off than an anchored long hold.
 function release20(p,f){
  if(!p||!lag||p.len<.045)return 0;
  const anchor=cap((p.len-.045)/Math.max(.084,f.unit*1.42));
  return lag*anchor;
 }
 const dist20=[0,1,Math.sqrt(3),2];
 function path20(z,s,p,o,prior,f,locked){
  const guide=f.glide20,prev=!!p&&p.g===f.j-1;
  let cost=0;
  if(guide&&!locked&&z.pin<0&&z.h<0){
   const linked=guide.edge&&prev&&p.end<=f.t+eps;
   if(guide.edge)cost+=guide.g*(linked?-3.4:6.4);
   if(s!==guide.side)cost+=guide.g*1.45;
  }
  // Sustained reversal is different from passing the other hand for one
  // accent. Price time in a crossed position until the next chance to move.
  if(o&&f.size===1&&z.pin<0&&z.h<0&&f.t-o.end<.228){
   const span=(s?1:-1)*(x[o.k]-x[z.k]);
   if(span>0){
    const previous=p&&x[o.k]!==x[p.k]&&(s?1:-1)*(x[o.k]-x[p.k])>0&&f.t-p.end<.226;
    const anchored=z.len>=.10||o.len>=.10?Math.max(0,z.len,o.end-f.t):0;
    const duration=Math.min(.25,anchored,fs[f.j+1]?.gap??0);
    const presence=cap((.235-f.t+o.end)/.111);
    const reversal=previous?1.6:1;
    cost+=presence*arm*reversal*(.55+.45*span)*duration*28;
    if(!guide&&!f.sweep15&&!f.linkStroke&&!f.phrase15&&f.sync<.38)
     cost+=8*cap((.22-f.t+o.end)/.125);
   }
  }
  if(z.k===(s?2:5)&&z.pin<0&&z.h<0&&!guide&&!f.linkStroke&&!f.sweep15&&f.sync<.38&&!f.phrase15){
   // During a sustained lock the free arm is expected to cover the board.
   const reach=locked?.62*cap((.50-o.len)/.2):1;
   cost+=(!p||p.k!==z.k?9:1.9)*move*reach;
  }
  if(!p||p.k===z.k)return cost;
  const free=f.t-p.end,d=Math.abs(delta(p.k,z.k));
  if(free< -eps||free>.265)return cost;
  const release=release20(p,f);
  const stroke=prev&&d===1&&(guide?.edge||f.slide||z.linkStep||z.sweep15?.prev===p.id);
  const busy=locked||f.size>1;
  const pace=cap((.131-f.unit)/.063);
  const attach=stroke?.15:1;
  const time=free-release*attach*.15;
  const pulseRun=f.size===1&&f.sync>.32&&!f.slide&&!f.catchTail&&!locked;
  const steady=pulseRun||f.phrase15||fs[p.g].phrase15||f.sweep15||f.linkStroke||
   fs[p.g].sweep15||fs[p.g].sync>.32||fs[f.j+1]?.sync>.32&&fs[f.j+1].run>=5;
  const stability=steady?0:1;
  // When there is a genuine choice, let the free hand carry the line
  // across the tail. This fades continuously, including at 65 and 75 ms.
  if(release>0&&!busy&&z.pin<0&&z.h<0){
   const ready=!o?1:cap((f.t-o.end-.037)/.090);
   const window=release+.044+.025*pace;
   const tail=cap((window-free)/.060)*cap(release/.056);
   const stream=p.len<.165&&steady?0:1;
   // A discrete tap is a new attack. Two neighbouring ribbons are
   // more likely to be a single rolling gesture.
   const attack=z.len>.04?17:38+(fs[p.g].size===2?21:12)*cap((.074-free)/.057);
   cost+=ready*tail*attach*(d===1?attack:22)*move*stream;
  }
  // Use distance between pad centres, not the count of perimeter steps.
  // A same-instant two-pad teleport is unsafe even in a slow section.
  if(d>=2){
   const span=dist20[d],min=span*.089+.021*pace;
   const peak=cap((min-time)/.049);
   const launch=cap((.100-free)/.086);
   const scale=f.double>=4?.58:1;
   const extreme=cap((.177-free)/.029);
   const zero=cap((.046-free)/.042);
   const urgent=steady&&free>.055?0:f.size===2?1:.57;
   // Two simultaneous full-width jumps should never be cheaper simply
   // because the pair of hands changed lanes one beat earlier.
   cost+=move*scale*((d===3?24:18)*peak*extreme*stability+launch*launch*38*stability+
     zero*54+cap((.102-free)/.032)*(d===3?25:8)*urgent);
  }
  // Braking load on a single wrist, using the actual two release times
  // (including chords and intervening taps of the other hand).
  if(prior&&prior.k!==p.k&&p.len<.135&&prior.end<=p.t+eps){
   const t0=p.t-prior.end,t1=free;
   const v0=dist20[Math.abs(delta(prior.k,p.k))],v1=dist20[d];
   const v2=dist20[Math.abs(delta(prior.k,z.k))];
   const opposing=(v0*v0+v1*v1-v2*v2)/(2*v0*v1);
   const pressure=cap((.182-Math.max(t0,t1))/.043)*cap((.190-(t0+t1)/2)/.047);
   if(opposing>.08&&pressure>0){
    const weight=.52+.48*pace;
    const reversal=cap((opposing-.08)/.69)*pressure*weight;
    const combo=v0*v1;
    cost+=move*reversal*(combo>2.9?18:combo>1.3?10:4)*stability;
   }
  }
  return cost;
 }

 // Successive held notes occupy the striking hand beyond the nominal tail.
 // Short ribbons can slide. A zero release margin turns off this preference.
 if(!fixed&&lag>eps)for(let j=1;j<m;j++){
  const a=fs[j-1],b=fs[j];
  if(a.size!==1||b.size!==1||b.sweep15||b.linkStroke||b.slide||a.k===b.k)continue;
  const p=items[a.a],v=items[b.a],gap=v.t-p.end;
  if(p.len<.102||v.len<.087||gap< -eps||gap>=lag||p.len<b.gap*.72)continue;
  b.ribbons15=cap((p.len-.091)/.054)*cap((v.len-.076)/.054)*cap((lag-gap)/.055)
 }
 // Continue the alternating phrase over repeated groups ending in a held
 // accent. A local fold on one side is weaker evidence than travelling notes.
 if(!fixed){
  const atom=(a,b)=>a?.size===1&&b?.size===1&&a.k!==b.k&&!a.sweep15&&!b.sweep15&&
    !a.linkStroke&&!b.linkStroke&&!b.slide&&!b.catchTail&&!b.trill&&!b.duplet;
  const link=(a,b)=>atom(a,b)&&b.gap>=.058&&b.gap<=.119&&Math.abs(b.beat-.25)<.026&&items[a.a].len<.02;
  const bridge=(a,b,dt)=>atom(a,b)&&close(b.gap,2*dt)&&Math.abs(b.beat-.50)<.033&&
    close(items[a.a].len,dt)&&items[a.a].end<b.t-eps;
  let units=[];
  function finish(){
   if(units.length>=3){
    const mixed=cell=>cell.some(g=>g.k<=3)&&cell.some(g=>g.k>=4);
    const motion=units.filter(mixed).length/units.length;
    for(let j=0;j<units.length;j++){
     const cell=units[j],strength=(mixed(cell)?.6+.4*motion:0)*cap((.128-cell[1].gap)/.034);
     for(let b=0;b<cell.length;b++)if(b||j)cell[b].phrase15=strength*(b?1:.79)
    }
   }
   units=[]
  }
  for(let j=0;j<m;){
   const a=fs[j],b=fs[j+1];
   if(!link(a,b)){finish();j++;continue}
   let e=j+2;
   while(e<m&&e-j<6&&link(fs[e-1],fs[e])&&close(b.gap,fs[e].gap))e++;
   if(e-j>5||e-j<3||!close(items[fs[e-1].a].len,b.gap)){
    finish();j=e;continue
   }
   if(units.length&&(e-j!==units[0].length||!bridge(fs[j-1],a,b.gap)))finish();
   units.push(fs.slice(j,e));j=e
  }
  finish()
 }
 // Subdivisions belong to the beat map. The fixed-second threshold used
 // by the physical solver must not turn a fast eighth into a sixteenth.
 if(swap||split||multi)for(let j=1;j<m;j++){
  const f=fs[j],p=fs[j-1];
  const six=Math.abs(f.beat-.25)<=.024+eps;
  f.sixteenth=f.size===1&&p.size===1&&six;
  if(split&&six&&(f.size===1||p.size===1)){
   for(let i=f.a;i<f.b;i++)for(let h=p.a;h<p.b;h++)
    if(items[h].k===items[i].k)items[i].split21=true;
  }
 }
 // Use actual perimeter order. A beat of rest, stationary accent, abrupt
 // timing change or unresolved hold ends the stroke. A continuous rotation
 // is divided into strokes of 3 to 6 instead of winding up the same arm.
 if(sliding||pages||multi||profile==='uncross'){
  const edge=j=>{
   const p=fs[j-1],q=fs[j];
   if(!p||!q||p.size!==1||q.size!==1||items[p.a].end>q.t+eps||
      q.gap>Math.min(.244,Math.max(.178,1.32*q.unit))+eps)return 0;
   const step=delta(p.k,q.k);
   return Math.abs(step)===1?step:0;
  };
  let prior=-10;
  for(let a=0;a+2<m;){
   const step=edge(a+1);
   if(!step||step!==edge(a+2)||!close(fs[a+1].gap,fs[a+2].gap)){a++;continue}
   let end=a+2;
   while(end+1<m&&edge(end+1)===step&&close(fs[a+1].gap,fs[end+1].gap))end++;
   while(a<=end){
    const left=end-a+1,count=left<=6?left:Math.min(5,left-3);
    const relay=prior===a-1&&fs[a].gap<=Math.max(.22,1.75*fs[a+1].gap);
    for(let g=a;g<a+count;g++){
     const f=fs[g];f.stroke21=count;
     f.inside21=g>a;f.relay21=relay&&g===a;
    }
    a+=count;prior=a-1;
   }
  }
 }
 // Primary style constraints are evaluated before the ordinary ergonomic
 // tie-breaks, but never override an active hold, a saved prefix or a pin.
 function style21(f,z,s,p){
  const same=p?.g===f.j-1;
  if(swap&&f.sixteenth)return same?2400:0;
  if(split&&z.split21&&same&&p.k===z.k)return f.sixteenth?2400:29;
  if(f.stroke21){
   if(pages)return s!==z.home?2400:0;
   if(sliding)return f.inside21&&!same?2400:f.relay21&&same?670:0;
  }
  return 0;
 }
 // Exact shortest-path state for the two time-independent objectives.
 // A resting wrist stays on its last pad even after a long silence. A held
 // pad also retains its release event until it is free for the next group.
 // No beam truncation: all possible pairs of pad/hold states are retained.
 // Prefer a compact route when two hands have to work in the same sector.
 // Penalties for crossing fade after the other wrist has had time to move.
 // Keep two recent attacks for braking and repeated taps. This path is
 // separate from the exact minimum-distance objective.
 function loose25(){
  const weights25=[9.403,2.397,1.534,1.651,0.8,1.6,2.45,5.784,4.239,63.037,1.629,0.4,2.7,11.344,3.479,7.475,1.415], [cross,move,urgent,home,fast,beat,arc,lagCost,brake,peak,bend,settle,steady,scatter,rush,stop,link]=weights25;
  const memo=(p,t)=>!p?0:t-p.end>.26?p.k:p.id+7;
  const step=(s,z,p,q,o,f)=>{
   let v=s===z.home?0:home*(Math.abs(x[z.k])===2?2.8:.25);
   if(z.h>=0&&z.h!==s)v+=z.hw;
   // Don't send the far wrist to a side pad still under the near hand.
   if(s!==z.home&&Math.abs(x[z.k])===2&&o?.k===z.k&&f.t-o.end<.32)v+=5;
   if(!p)return v;
   const d=delta(p.k,z.k),length=dist20[Math.abs(d)],dt=f.t-p.end;
   const height=(y[z.k]-y[p.k])*.866;
   v+=move*(length+Math.max(.30*height,.075*height));
   const adj=p.g===f.j-1,one=adj&&f.size===1&&fs[p.g].size===1;
   const rapid=one&&dt<.13&&f.t-p.t<.17;
   const follow=!!q&&q.g===p.g-1&&p.t-q.end<.16;
   const slide=follow&&Math.abs(d)===1&&delta(q.k,p.k)===d;
   const along=one&&f.inside21&&Math.abs(d)===1;
   if(q&&length&&!slide){
    const t0=Math.max(.04,p.t-q.end),span=Math.max(.04,dt);
    if(t0<.24&&span<.24&&q.k!==p.k){
     const dx=.5*((x[z.k]-x[p.k])/span-(x[p.k]-x[q.k])/t0);
     const dy=.866*((y[z.k]-y[p.k])/span-(y[p.k]-y[q.k])/t0);
     const shock=(dx*dx+dy*dy)/(span*t0);
     v+=brake*Math.min(7,shock/38000);
    }
   }
   if(o&&o.k===z.k&&f.t-o.end<.115&&length>0)v+=fast*.8;
   if(length){
    if(Math.abs(d)>1){
     v+=urgent*((Math.abs(d)===3?1.28:1)*(dt<.11?peak:dt<.16?rush:dt<.204?.35:0));
     if(q&&q.k===z.k&&dt<.19&&p.t-q.end<.19)v+=stop;
    }else if(dt<.053)v+=fast*(.053-dt)*38;
    if(p.len>.05&&dt<lag+.06&&lag>eps)v+=lagCost*(dt<=lag?3.8:1.4);
    if(slide)v+=arc*(y[z.k]>y[q.k]?bend:-1.35);
    else if(along)v-=arc*.85;
    else if(q&&p.t-q.end<.14&&dt<.14&&q.k===z.k)v+=fast*2.25;
   }else if(f.t-p.t<.118){
    v+=fast*(q&&q.k===z.k&&p.t-q.t<.118?10:1.5)
   }
   if(rapid&&!along&&!slide)v+=beat*(f.sync>.74?scatter:f.sync>.35||f.sixteenth?3:1.25);
   if(f.relay21&&adj)v+=beat*5;if(!one&&z.home!==s&&f.size>1)v+=steady;
   if(adj&&along&&height<=0)v-=link; if(one&&f.ribbons15)v+=lagCost*1.7;
   return v
  };
  let paths=[{l:null,r:null,left:null,right:null,c:0,v:0}];
  for(let j=0;j<m;j++){
   const f=fs[j],next=fs[j+1]?.t??Infinity,table=new Map();
   for(const a of paths){
    const L=a.l,R=a.r,ll=!!L&&L.end>f.t+eps,rr=!!R&&R.end>f.t+eps;
    for(const mask of choices(f,ll,rr)){
     let l=L,r=R,c=a.c,v=a.v,used=0;
     for(let i=f.a;i<f.b;i++){
      const z=items[i],s=side(mask,i-f.a,z);
      if((used&(1<<s))||(s?rr:ll))c++;
      used|=1<<s;
      v+=step(s,z,s?R:L,s?a.right:a.left,s?L:R,f);
      if(s){if(!r||r.end<=z.end+eps)r=z}
      else if(!l||l.end<=z.end+eps)l=z
     }
     if(l&&r){
      const gap=f.t-Math.min(l.end,r.end),d=x[l.k]-x[r.k],aligned=y[l.k]===y[r.k];
      const close=cap((.26-gap)/.145);
      if(d>0&&Math.abs(y[l.k]-y[r.k])===2&&d===2&&gap>.04)v+=cross*close*settle;
      else if(d>0)v+=cross*(.05+close)*(.67*d+(aligned?8:d>2?2.1:0)+(f.size===2?1.8:0));
      if(d>=3&&gap<.122)v+=14*close;
      if(L&&R&&L.k===r.k&&R.k===l.k&&l.k!==r.k&&f.t-Math.min(L.end,R.end)<.19)v+=cross*19;
     }
     const id=memo(l,next)*(n+8)+memo(r,next),old=table.get(id);
     if(old&&(old.c<c||old.c===c&&old.v<=v+1e-8))continue;
     table.set(id,{l,r,c,v,left:l===L?a.left:L,right:r===R?a.right:R,mask,parent:a});
    }
   }
   paths=Array.from(table.values())
  }
  return paths.reduce((a,b)=>a.c<b.c||a.c===b.c&&a.v<b.v?a:b)
 }

 function optimum21(primary){
  const guard=route&&options.avoidJumps!==false;
  const shorter=(a,b)=>!b||a.conflicts<b.conflicts||a.conflicts===b.conflicts&&
   (a.jumps<b.jumps||a.jumps===b.jumps&&
    (a.value<b.value-1e-8||Math.abs(a.value-b.value)<=1e-8&&a.tie<b.tie));
  // Preserve the precise release time also while the next strike could
  // still be within the optional 110 ms travel limit.
  const state=(p,t)=>!p?0:(guard?t-p.end>.110+eps:p.end<=t+eps)?p.k:p.id+7;
  const path=(a,b)=>{
   const step=Math.abs(delta(a.k,b.k)),rise=(y[b.k]-y[a.k])*Math.sqrt(.75);
   return dist20[step]+(rise>0?.24:.08)*rise;
  };
  let all=[{L:null,R:null,conflicts:0,jumps:0,value:0,tie:0}];
  for(let j=0;j<m;j++){
   const f=fs[j],next=fs[j+1]?.t??Infinity,bin=new Map();
   for(const a of all){
    const {L,R}=a,locksL=!!L&&L.end>f.t+eps,locksR=!!R&&R.end>f.t+eps;
    for(const mask of choices(f,locksL,locksR)){
     let l=L,r=R,value=a.value,tie=a.tie,conflicts=a.conflicts,jumps=a.jumps,used=0;
     for(let i=f.a;i<f.b;i++){
      const z=items[i],s=side(mask,i-f.a,z),p=s?R:L;
      if((used&(1<<s))||(s?locksR:locksL))conflicts++;
      used|=1<<s;
      if(dragon&&f.size===1&&s!==primary)value++;
      if(p){
       const length=path(p,z),dt=f.t-p.end;
       if(route)value+=length;
       if(guard&&dt<=.110+eps&&Math.abs(delta(p.k,z.k))>=2)jumps++;
       if(length>0){
        tie+=length*(dragon?1.4:.07)+length*length*cap((.20-dt)/.11);
        if(p.len>.085)tie+=4*cap((lag+.04-dt)/.085);
       }
      }
      if(z.h>=0&&z.h!==s)tie+=z.hw;
      if(z.home!==s)tie+=Math.abs(x[z.k])===2?1.8:.5;
      if(s){if(!r||r.end<=z.end+eps)r=z}
      else if(!l||l.end<=z.end+eps)l=z;
     }
     if(l&&r&&x[l.k]>x[r.k]&&Math.min(l.end,r.end)>f.t-.23)
      tie+=.85*(x[l.k]-x[r.k])*(f.size>1?4:1);
     const id=state(l,next)*(n+8)+state(r,next),best=bin.get(id);
     const b={L:l,R:r,value,conflicts,jumps,tie,mask,parent:a};
     if(shorter(b,best))bin.set(id,b);
    }
   }
   all=Array.from(bin.values());
  }
  return all.reduce((a,b)=>shorter(a,b)?a:b);
 }
 // Saved plans have no free choices. Derive the chord masks from the
 // recorded hands and proceed directly to the diagnostic pass.
 if(typeof frozen==='string'&&frozen.length===n&&!/[^LR]/.test(frozen)){
  for(const f of fs){
   let mask=0;
   for(let i=f.a;i<f.b&&i<f.a+6;i++)mask|=items[i].pin<<(i-f.a);
   f.mask=mask
  }
 }else if(profile==='uncross'){
  let result=loose25();
  for(let j=m-1;j>=0;j--){fs[j].mask=result.mask;result=result.parent}
 }else if(route||dragon){
  let result=optimum21(1);
  if(dragon){
   const alt=optimum21(0);
   const left=alt.conflicts<result.conflicts||alt.conflicts===result.conflicts&&
    (alt.value<result.value||alt.value===result.value&&alt.tie<result.tie-1e-8);
   if(left)result=alt;
   stats.dominant=left?'L':'R';
  }else stats.distance=result.value;
  for(let j=m-1;j>=0;j--){fs[j].mask=result.mask;result=result.parent}
 }else{
 // Keep a branch that leaves one hand prepared for a future hold or chord
 // even if its approach costs a little more. This projected cost is used
 // ONLY for pruning. Final costs still come from actual chosen transitions.
 function arrive20(p,z,s,g){
  if(z.pin>=0&&s!==z.pin)return 130;
  if(!p)return 0;
  const free=z.t-p.end;
  if(free< -eps)return 115;
  const d=Math.abs(delta(p.k,z.k));
  if(!d||free>.245)return 0;
  const reserve=release20(p,g);
  const strain=cap((dist20[d]*.086+reserve-free)/.082);
  return strain*strain*(d===3?23:d===2?18:reserve?9:2);
 }
 function outlook20(j,L,R){
  let worst=0;
  const end=Math.min(m,j+6);
  for(let a=j+1;a<end;a++){
   const g=fs[a],u=items[g.a],v=items[g.a+1];
   if(g.t-fs[j].t>.48||g.size>2)break;
   const ll=arrive20(L,u,0,g),rr=arrive20(R,u,1,g);
   let projected=Math.min(ll,rr);
   if(g.size===2)projected=Math.min(ll+arrive20(R,v,1,g),rr+arrive20(L,v,0,g));
   // Single notes later than the first can have an intervening contact.
   // Only count the worst bottleneck, weighted by how far ahead it is.
   worst=Math.max(worst,projected/(1+.37*(a-j-1)));
   if(g.size===2)break;
  }
  return worst;
 }
 // Multi-route search. All passes share the same beat/gesture map and the
 // same hard constraints. Alternatives stress launch speed, posture or pulse.
 // A common scoring pass can choose parts of different paths only when the
 // two wrists have reconverged, including their recent movement history.
 const variants21=[
  [1,1,1,1,1],        // common assessment
  [2.25,1.1,.86,.65,1.6],
  [.66,2.45,1.12,1.45,.64],
  [.85,.95,2.6,1.7,1]
 ];
 function load21(z,s,p,o,prior,f,weights){
  const single=f.size===1,adj=p&&p.g===f.j-1;
  const locked=o&&o.end>f.t+eps;
  const glide=f.glide20?.edge||z.sweep15?.prev>=0||z.linkStep||
    (f.inside21&&f.stroke21>=4&&!f.up);
  const repeat=p&&z.k===p.k;
  let launch=0,posture=0,beat=0,stroke=0,travel=0;
  if(z.h>=0&&z.h!==s)beat+=z.hw;
  if(single&&p&&p.end>z.t+eps)return 1e5;
  if(!locked&&z.home!==s){
   posture+=(Math.abs(x[z.k])===2?6:1)*(glide?.46:1)*(z.len>.20?1.5:1);
  }
  if(single&&o&&z.k!==o.k&&f.t-o.end<.224){
   const edge=(x[o.k]-x[z.k])*(s?1:-1);
   if(edge>0){
    const pressure=cap((.224+o.end-f.t)/.16);
    const stay=Math.max(z.len,o.end-f.t,0);
    posture+=pressure*(1+edge*.68)*(1.6+6*cap(stay/.195));
    if(p&&(x[o.k]-x[p.k])*(s?1:-1)>0&&p.end>f.t-.24)posture+=pressure*6;
   }
  }
  if(single&&!locked){
   if(f.sixteenth&&adj&&!glide)beat+=repeat&&f.duplet?1.3:9.8;
   if(f.phrase15&&adj)beat+=f.phrase15*9;
   if(glide&&!adj)stroke+=f.up?1.3:6.2;
   if(f.ribbons15&&adj&&!glide)beat+=6*f.ribbons15;
   if(f.restart&&adj)stroke+=6;
  }
  if(p){
   const free=f.t-p.end,deltaT=f.t-p.t,d=Math.abs(delta(p.k,z.k));
   const length=dist20[d],height=y[z.k]-y[p.k];
   if(free< -eps)return 1e5;
   if(!d){
    if(deltaT<.116&&adj){
     travel+=cap((.12-deltaT)/.035)*1.3;
     if(prior&&prior.k===p.k&&p.t-prior.t<.12)travel+=18;
    }
   }else{
    const timing=free-release20(p,f)*(glide&&d===1?.12:.47);
    const quick=cap((.222-free)/.106);
    travel+=length*(.85+quick*.56)+height*(height>0?.78:.14);
    if(d===1){
     if(!glide&&single&&!locked&&p.len>.09&&free<.065&&lag>0)
      launch+=cap((.072-free)/.066)*cap(lag/.065)*(z.len<.04?28:10);
     if(height>0&&adj&&prior&&p.t-prior.t<.17&&y[p.k]>=y[prior.k])travel+=4;
    }else{
     const required=d===3?.209:.182;
     const speed=cap((required-timing)/.084);
     launch+=(d===3?16:13)*speed*speed;
     if(free<=.110+eps)launch+=30+cap((.112-free)/.052)*(d===3?50:25);
     if(free<.035)launch+=48;
     if(f.double>=4)launch*=.66;
    }
    if(prior&&prior.k!==p.k&&p.t-prior.end<.218&&free<.218&&p.len<.16){
     const before=dist20[Math.abs(delta(prior.k,p.k))];
     const span=dist20[Math.abs(delta(prior.k,z.k))];
     const dot=(before*before+length*length-span*span)/(2*before*length);
     const speed=cap((.222-Math.max(free,p.t-prior.end))/.077);
     travel+=speed*(Math.max(0,dot)*before*length*3.3+(before>1&&d>=2?4:0));
    }
   }
  }
  return launch*weights[0]+posture*weights[1]+beat*weights[2]+stroke*weights[3]+travel*weights[4];
 }
 function pair21(l,r,L,R,f){
  if(!l||!r||l===r)return 1e4;
  const pose=angle[l*7+r],span=x[l]-x[r];
  let c=Math.max(0,span)*(6.5+cap((fs[f.j+1]?.gap||0)/.21)*3);
  if(Math.abs(pose)>2.45)c+=30;
  if(L&&R&&L.g===R.g&&L.g===f.j-1&&f.gap<.27){
   const turn=Math.abs(pose-angle[L.k*7+R.k]);
   if(turn>3.05)c+=28;
   if(L.k===r&&R.k===l)c+=25;
   if(span>0&&x[L.k]>x[R.k])c+=11;
   if(Math.abs(delta(L.k,l))>1&&Math.abs(delta(R.k,r))>1&&f.gap<.175)c+=9;
  }
  return c;
 }
 function walk21(seed){
 const width=fixed?1:Math.min(60,Math.max(2,options.width|| (n>42000?6:n>12000?12:seed?18:32)));
 const tracks=new Uint16Array(m*width);
 let beam=[{pair:0,pause:0,l:-1,r:-1,lp:-1,rp:-1,ld:0,rd:0,lj:0,rj:0,ls:0,rs:0,cost:0}];
 const base=n+1;
 for(let j=0;j<m;j++){
  const f=fs[j],pool=[],seen=new Map();
  for(let h=0;h<beam.length;h++){
   const st=beam[h];let li=st.l,ri=st.r;
   if(li>=0&&f.t-items[li].end>.69)li=-1;
   if(ri>=0&&f.t-items[ri].end>.69)ri=-1;
   const L=items[li],R=items[ri],lLock=!!L&&L.end>f.t+eps,rLock=!!R&&R.end>f.t+eps;
   const moves=choices(f,lLock,rLock);
   for(const mask of moves){
    let l=li,r=ri,ld=L?st.ld:0,rd=R?st.rd:0,lj=L?st.lj:0,rj=R?st.rj:0,ls=L?st.ls:0,rs=R?st.rs:0;
    let lk=0,rk=0,cost=st.cost,pause=f.fast?Math.max(0,st.pause-1):0;
    for(let i=f.a;i<f.b;i++){
     const z=items[i],hand=side(mask,i-f.a,z),p=hand?R:L;
     const prevD=hand?st.rd:st.ld;
     if((swap||split||pages||sliding)&&z.pin<0)cost+=style21(f,z,hand,p);
     // A phase change in a dense run is possible. Repeating it a few
     // strikes later adds metrical instability, even when the route is short.
     if(!(z.sweep15&&p&&z.sweep15.prev===p.id)&&!f.linkStroke&&f.size===1&&f.sync>=.48&&!f.slide&&!f.catchTail&&!f.restart&&!f.match&&!f.duplet&&
         !lLock&&!rLock&&p?.g===j-1&&z.pin<0&&z.h<0){
      if(st.pause>=4)cost+=(W.doubleBreak??9)*pulse;
      if(st.pause)cost+=(W.phase??6.4)*pulse*cap((.15-f.gap)/.044);
      pause=6
     }
     // Retain the actual previous contact on this path for a short
     // out-and-back off a hold, even if the prior interval includes a
     // hold of its own and the direction filter has already expired.
     if(p&&p.len>.07&&p.len<.32&&p.k!==z.k&&f.size===1&&
        z.t-p.end<.044&&p.end<=z.t+eps&&!lLock&&!rLock&&z.pin<0&&z.h<0&&lag>0){
      const prior=items[hand?st.rp:st.lp];
      if(prior&&prior.k===z.k&&p.t-prior.end<.19&&prior.end<=p.t+eps)
       cost+=(W.rebound??2.1)*move*cap(lag/.055)*cap((.044-(z.t-p.end))/.042)*cap((.20-(p.t-prior.end))/.07);
     }
     cost+=effort(z,hand,p,hand?L:R,prevD,hand?st.rj:st.lj,hand?st.rs:st.ls,f,hand?lLock:rLock);
     cost+=motion14(z,hand,p,hand?L:R,prevD,hand?st.rs:st.ls,f,hand?lLock:rLock);
     if(!fixed)cost+=path20(z,hand,p,hand?L:R,items[hand?st.rp:st.lp],f,hand?lLock:rLock);
     if(seed)cost+=load21(z,hand,p,hand?L:R,items[hand?st.rp:st.lp],f,variants21[seed]);

     if(p&&p.g===j-1&&z.pin<0&&z.h<0&&!lLock&&!rLock){
      const other=hand?L:R;
      if(f.ribbons15&&(!other||other.end<=z.t-.095)&&!z.sweep15){
       const chain=fs[j-1]?.ribbons15||fs[j+1]?.ribbons15;
       cost+=f.ribbons15*(chain?W.longRibbon15??10:W.ribbon15??4.5)
      }
      if(f.phrase15&&!z.sweep15&&!z.link&&(!other||other.end<=z.t-.123||Math.abs(delta(other.k,z.k))<2)){
       cost+=f.phrase15*(W.phrase15??7.5)*pulse
      }
     }
     const elapsed=p?z.t-p.t:10;
     let dir=elapsed<=.30?delta(p.k,z.k):0;
     if(elapsed>.185&&(Math.abs(dir)<2||z.t-p.end>.204))dir=0;
     const nd=dir;
     const nj=elapsed<=.133&&p.k===z.k?Math.min(4,1+(hand?st.rj:st.lj)):1;
     const carries=Math.abs(nd)===1?(nd===prevD&&p.g===j-1):Math.abs(nd)>=2&&Math.abs(prevD)>=2;
     const ns=carries?Math.min(5,1+(hand?st.rs:st.ls)):+!!nd;
     if(hand){
      rk=z.k;
      if(r<0||items[r].end<=z.end+eps){r=i;rd=nd;rj=nj;rs=ns}
     }else{
      lk=z.k;
      if(l<0||items[l].end<=z.end+eps){l=i;ld=nd;lj=nj;ls=ns}
     }
    }
    if(lk&&rk)cost+=chord(lk,rk,L,R,f);
    if(seed&&lk&&rk)cost+=pair21(lk,rk,L,R,f)*variants21[seed][1];
    let pair=st.pair;
    if(f.size===2){
     const seenMask=mask===2?1:mask===1?-1:0;
     if(f.echo&&pair&&seenMask&&pair*f.chordSign!==seenMask)
      cost+=f.echo*(W.swap??4.6);
     pair=seenMask
    }
    if(f.size>1&&(!lk||!rk))cost+=120;
    const tailKey=((((((ld+3)*7+rd+3)*5+lj)*5+rj)*36+ls*6+rs)*7+pause)*3+pair;
    // Fall back to an exact composite key on exceptionally large files.
    const key=n<92000?((l+1)*base+r+1)*926101+tailKey:l+','+r+','+tailKey;
    const old=seen.get(key);
    if(!old){
     let q={pair,pause,l,r,lp:l===li?st.lp:li,rp:r===ri?st.rp:ri,ld,rd,lj,rj,ls,rs,cost,h,mask};seen.set(key,q);pool.push(q)
    }else if(cost<old.cost-1e-8){old.cost=cost;old.h=h;old.mask=mask;old.lp=l===li?st.lp:li;old.rp=r===ri?st.rp:ri}
   }
  }
  if(pool.length>width&&j+1<m&&fs[j+1].gap<.245){
   for(const s of pool)s.rank=s.cost+outlook20(j,items[s.l],items[s.r]);
   pool.sort((a,b)=>a.rank-b.rank||a.cost-b.cost);
   pool.length=width;
  }
  pool.sort((a,b)=>a.cost-b.cost);
  if(pool.length>width)pool.length=width;
  const offset=pool[0].cost;
  for(let i=0;i<pool.length;i++){
   const st=pool[i];tracks[j*width+i]=(st.h<<6)|st.mask;st.cost-=offset
  }
  beam=pool
 }
 const plan=new Uint8Array(m);
 for(let j=m-1,h=0;j>=0;j--){
  let t=tracks[j*width+h];plan[j]=t&63;h=t>>6
 }
 return plan;
 }
 const normal=walk21(0);
 if(!multi){
  for(let j=0;j<m;j++)fs[j].mask=normal[j];
 }else{
  const plans=[normal,walk21(1),walk21(2),walk21(3)],count=plans.length;
  const histories=plans.map(()=>[null,null,null,null]);
  const via=new Uint8Array(m*count),score=new Float64Array(count),costs=new Float64Array(count);
  let reference=0;
  for(let j=0;j<m;j++){
   const f=fs[j],next=fs[j+1]?.t??Infinity;
   for(let b=0;b<count;b++){
    const mask=plans[b][j],last=histories[b],L=last[0],R=last[1];
    let add=0,lk=0,rk=0;
    for(let i=f.a;i<f.b;i++){
     const z=items[i],s=side(mask,i-f.a,z),p=s?R:L;
     if(s)rk=z.k;else lk=z.k;
     add+=load21(z,s,p,s?L:R,last[s+2],f,variants21[0]);
     // Retain an established rhythm or clean sweep when the alternative
     // only saves a small amount of travel. Compare edges, not hand labels,
     // so flipping an entire phrase is still possible.
     if(p&&p.k!==z.k){
      const free=f.t-p.end,d=Math.abs(delta(p.k,z.k));
      if(d>=2&&free<.163)add+=(d===3?12:9)*cap((.174-free)/.026);
     }
     if(f.size===1){
      const o=s?L:R;
      if(o&&o.end>f.t-.195&&(s?x[o.k]-x[z.k]:x[z.k]-x[o.k])>0)add+=5;
      if(z.k===(s?2:5)){
       add+=3;
       // An outward strike past a moving partner, immediately followed
       // by another reach across them, leaves no time to uncross.
       // A stationary occupied partner or an intentional arc is different.
       if(p&&o&&f.t-o.t<.122&&f.t-o.end>.015&&f.t-p.end<.196&&p.home===s&&
          o.home===s&&Math.abs(delta(p.k,z.k))>1&&p.len<.062&&o.len<.062){
         const g=fs[j+1],v=g?.size===1?items[g.a]:null;
         if(v&&g.gap<.121&&v.home===s&&side(plans[b][j+1],0,v)!==s)add+=140
       }
      }
      const rush=p&&p.k!==z.k&&p.len>.04&&f.t-p.end<.11&&(!o||o.end<=f.t+eps);
      if(!b)f.rush21=rush;
      if(rush&&!f.rush21&&lag>0)add+=(z.len<.04?65:27)*cap(lag/.065);
      if(j&&fs[j-1].size===1){
       const wasSame=(normal[j-1]&1)===(normal[j]&1),same=(plans[b][j-1]&1)===s;
       if(f.sixteenth&&!wasSame&&same&&!f.inside21&&!f.glide20?.edge)add+=65;
       if(f.phrase15&&!wasSame&&same)add+=43;
       if(wasSame&&!same&&(f.inside21||z.sweep15?.prev>=0||f.glide20?.edge||z.linkStep))add+=55;
      }
     }
     if(!last[s]||z.end>=last[s].end-eps){last[s+2]=p;last[s]=z}
    }
    if(f.size===2){
      add+=pair21(lk,rk,L,R,f);
      // Repeated two-key chords occupy both hands. A simultaneous swap
      // cannot give either arm a rest. Suppress the false jack relief.
      if(L&&R&&L.g===j-1&&R.g===j-1&&f.gap<.153&&lk!==rk&&L.k===rk&&R.k===lk)
        add+=260
    }
    // A small bias avoids a different hand sequence on a scoring tie.
    if(mask!==normal[j])add+=.32;
    if(b===0)reference+=add;
    costs[b]=score[b]+add;
    for(let s=0;s<2;s++){
     const p=last[s],q=last[s+2];
     if(!p||next-p.end>.69){last[s]=last[s+2]=null;continue}
     if(q&&p.t-q.end>=.218&&p.t-q.t>=.17)last[s+2]=null;
    }
   }
   // Dynamic programming over matching wrist states. Source and destination
   // can share a boundary only if both hands, releases and prior contacts
   // match exactly. Recombined plans never cut through a hold.
   for(let b=0;b<count;b++){
    const u=histories[b];let best=b;
    for(let c=0;c<count;c++){
     const v=histories[c];
     if(costs[c]<costs[best]-1e-8&&u[0]===v[0]&&u[1]===v[1]&&u[2]===v[2]&&u[3]===v[3])best=c;
    }
    via[j*count+b]=best;score[b]=costs[best];
   }
  }
  stats.candidates=count;stats.revised=0;
  stats.reference=reference;stats.assessment=score[0];
  for(let j=m-1,b=0;j>=0;j--){
   b=via[j*count+b];const f=fs[j];f.mask=plans[b][j];
   if(f.mask!==normal[j]){f.revised21=true;stats.revised++}
  }
 }
 // A second pass at strained passages. Keep intact sweeps and the phase of
 // established patterns as edges, so an entire phrase may change lead hand.
 if((profile==='smart'||multi)&&!fixed&&n>2){
  const ax=[0,-.5,-1,-.5,.5,1,.5],ay=[0,.8660254,0,-.8660254,.8660254,0,-.8660254];
  const history=[null,null,null,null],risk=new Float32Array(m),original=new Uint8Array(m);
  const flare=(l,r)=>l&&r&&x[l.k]>x[r.k]&&y[l.k]===y[r.k];
  const forbidden=new Uint8Array(m);
  let extra25=false;
  // Keep successive short holds on one arc distinct from releasing a free-standing hold.
  // A connector may cross the shoulder line; at that seam allow the waiting hand to take over.
  const tune25=[1,1.67,0.9,3.4,1.38,2.05,1.85,4.94,3.6,3.14,1.64,20.43,36,21.72,59.78,52.68,87.3,9.94,26.3,0];
  const track25=new Uint8Array(n),seat25=new Float32Array(n),slope25=new Uint8Array(n);
  const quick25=(a,b)=>a&&b&&a.len>.075&&a.len<.197&&b.len>.075&&b.len<.38&&
    Math.abs(b.t-a.end)<.017&&Math.abs(delta(a.k,b.k))===1;
  for(let j=1;j<m;j++){
   const f=fs[j],p=fs[j-1],q=fs[j+1],z=items[f.a],u=items[p.a],v=q&&items[q.a];
   if(f.size===1&&p.size===1&&quick25(u,z)){
    const a=fs[j-2],w=a&&items[a.a],turn=delta(u.k,z.k);
    if((a?.size===1&&quick25(w,u)&&delta(w.k,u.k)===turn)||
       (q?.size===1&&quick25(z,v)&&delta(z.k,v.k)===turn)){
     track25[z.id]=u.home===z.home?1:2;
    }
   }
   if(f.gap<.186&&f.gap>=.105&&p.size<=2&&f.size<=2&&(p.size===2||f.size===2)){
    for(let i=f.a;i<f.b;i++){
     const a=items[i];
     for(let h=p.a;h<p.b;h++)if(a.k===items[h].k&&items[h].end<=a.t+eps){
      const same=g=>g&&g.size<=2&&(items[g.a].k===a.k||g.size===2&&items[g.a+1].k===a.k);
      // Repeated support in mixed chords. Keep fast verticals free to alternate.
      const lane=((q&&q.gap<.19&&same(q))||(p.gap<.19&&same(fs[j-2])));
      seat25[i]=(lane?1:.52)*cap((f.gap-.104)/.018);
     }
    }
   }
   if(f.size===1&&p.size===1&&q&&q.size===1&&f.gap<.123&&q.gap<.123&&
     y[u.k]===1&&y[z.k]===0&&y[v.k]===-1&&u.home===z.home&&u.home===v.home&&
     q.gap>.041&&f.gap>.041&&u.len<.03&&z.len<.03){
    slope25[u.id]=1;slope25[z.id]=2;slope25[v.id]=3;
   }
  }
// On a medium-speed pedal pattern, one arm often pivots on the same
  // pad while its partner shuttles above/below it. Do not train a long jack.
  // Alternating release pattern versus a ribbon: a pair of short
  // holds on each side is very different from three or more connected
  // contacts on one side. Let the player complete each hold. Do not
  // solicit alternation for tiny moving holds or an actual continuous run.
  const pulse25=new Uint8Array(n);
  if(lag>.01)for(let j=0;j+2<m;j++){
    const first=fs[j],a=items[first.a];
    if(first.size!==1||a.len<.117||a.len>.27)continue;
    const chain=[a];let serial=1,peak=1,transfer=false;
    for(let e=j+1;e<m;e++){
      const f=fs[e],b=items[f.a],p=chain[chain.length-1];
      if(f.size!==1||b.len<.105||Math.abs(b.t-p.end)>.036||
         Math.abs(a.len-f.gap)>.027||Math.abs(delta(p.k,b.k))!==1)break;
      if(b.home===p.home)serial++;
      else {serial=1;transfer=true}
      peak=Math.max(peak,serial);chain.push(b);
      if(b.len>a.len*1.55)break
    }
    if(chain.length>=3&&transfer&&peak<=2){
      for(let i=1;i<chain.length;i++){
        const id=chain[i].id;
        pulse25[id]=1;track25[id]=0
      }
    }
    j+=chain.length-1
  }
  const support25=new Uint8Array(n);
  for(let j=0;j<m;j++){
   const f=fs[j];
   if(f.size!==2)continue;
   for(let k=f.a;k<f.b;k++){
    const z=items[k];if(z.len>.025||Math.abs(x[z.k])!==2)continue;
    const hit=g=>g&&g.size<=2&&items.slice(g.a,g.b).find(u=>u.k===z.k&&u.len<.025);
    if(hit(fs[j-1])&&f.gap<.18)continue;
    let e=j+1,previous=0,both=1;
    for(;e<m&&e-j<9;e++){
     const b=fs[e];
     if(!hit(b)||b.gap<.112||b.gap>.19||previous&&Math.abs(previous-b.gap)>.008)break;
     if(b.size===2)both++;previous=b.gap
    }
    if(e-j<4||e-j>6||both<2||previous<.122&&e-j>5)continue;
    for(let i=j;i<e;i++)support25[hit(fs[i]).id]=1;
   }
  }
  function assess25(z,s,p,o,q,f){
   let c=0;
   const connected=track25[z.id],base=seat25[z.id],fall=slope25[z.id];
   const adj=p&&p.g===f.j-1;
   if(connected){
    if(connected===1&&s!==z.home)c+=tune25[0]*10;
    if(connected===2&&adj)c+=tune25[0]*14;
    if(connected===1&&adj)c-=tune25[0]*7;
   }
   if(base&&o&&o.k===z.k&&o.g===f.j-1&&(!p||p.k!==z.k))
     c+=tune25[1]*base*(z.home===s?12:22);
   if(fall&&s!==z.home)c+=tune25[2]*(fall===1?6:10);
   if(p&&p.k!==z.k){
    const dt=f.t-p.end,d=dist20[Math.abs(delta(p.k,z.k))];
    if(q&&q.k!==p.k&&dt<.226&&p.t-q.end<.226){
     const d0=dist20[Math.abs(delta(q.k,p.k))],chord=dist20[Math.abs(delta(q.k,z.k))];
     // The cost of a braking / re-acceleration grows with the length of both moves.
     const turn=.5*(d*d+d0*d0-chord*chord);
     const fast=cap((.231-Math.max(dt,p.t-q.end))/.091);
     if(d>1||d0>1)c+=tune25[3]*fast*(Math.max(0,turn-.38)*3.1+(d>1&&d0>1?4.3:0));
    }
    if(dt<.185&&p.len<.05&&s!==z.home&&Math.abs(x[z.k])===2&&(!o||o.end<f.t-.025))
      c+=tune25[4]*6.8;
    if(o&&o.g===f.j-1&&p.g===o.g&&f.size===2&&dt<.215&&
      (items[f.a].k===p.k||items[f.a+1].k===p.k)&&!base)c+=tune25[5]*6;
   }
   return c
  }
  // A trigger is only a request to reconsider, never an instruction to swap.
  for(const f of fs){
   const j=f.j;original[j]=f.mask;
   f.rest24=f.t-Math.max(history[0]?.end??-Infinity,history[1]?.end??-Infinity);
   const busy=+(!!history[0]&&history[0].end>f.t+eps)+ +(!!history[1]&&history[1].end>f.t+eps);
   if(f.size+busy>2||f.size===2&&f.mask!==1&&f.mask!==2)forbidden[j]=1;
   for(let k=0;k<f.size;k++){
    const z=items[f.a+k],s=side(f.mask,k,z),p=history[s],o=history[1-s],q=history[s+2];
    if(z.pin<0){
     const dt=p?f.t-p.end:5,d=p?Math.abs(delta(p.k,z.k)):0;
     if(d>=2&&(dt<.124||dt<.16&&q&&q.k===z.k&&p.t-q.end<.18))risk[j]+=dt<.111?9:2;
     if(z.home!==s&&z.len>.07&&p&&p.k!==z.k)risk[j]+=3;
     if(p&&o&&dt<.34&&f.t-o.end<.34&&x[p.k]===x[o.k]&&
         (p.home!==s||o.home!==s&&x[z.k]!==x[p.k]))risk[j]+=2;
     if(d===1&&dt<.043&&p.len>.05&&lag>.01)risk[j]+=3;
     if(o&&f.t-o.end<.196){
      const span=(s?1:-1)*(x[o.k]-x[z.k]);
      if(span>0){
       if(y[o.k]===y[z.k])risk[j]+=y[z.k]===-1?12:7;
       else if(span>=3||o.end>f.t||p&&f.t-p.end<.205&&(s?1:-1)*(x[o.k]-x[p.k])>0)risk[j]+=4
      }
      if(o.k===z.k&&f.t-o.end<.12&&p&&p.k!==z.k&&dt<.195)risk[j]+=4
     }
     if(p&&d===0&&dt<.106&&q?.k===p.k&&p.t-q.t<.12)risk[j]+=3
    }
    if(!p||z.end>=p.end-eps){history[s+2]=p;history[s]=z}
   }
  }
  const initial=original.slice();
  // Compare moving segments on the SAME time interval. Intersection on a
  // 2D diagram alone is harmless when one wrist has already withdrawn.
  function sweepCost(a,b,c,d){
   if(!a||!b||!c||!d||b.t-a.end>.34||d.t-c.end>.34)return 0;
   const start=Math.max(a.end,c.end),stop=Math.min(b.t,d.t);
   if(start+.009>=stop)return 0;
   const dt=b.t-a.end,du=d.t-c.end;
   const vx=(ax[b.k]-ax[a.k])/dt,vy=(ay[b.k]-ay[a.k])/dt;
   const wx=(ax[d.k]-ax[c.k])/du,wy=(ay[d.k]-ay[c.k])/du;
   const dx=ax[a.k]+vx*(start-a.end)-ax[c.k]-wx*(start-c.end);
   const dy=ay[a.k]+vy*(start-a.end)-ay[c.k]-wy*(start-c.end);
   const rx=vx-wx,ry=vy-wy,u=Math.min(stop-start,Math.max(0,-(rx*dx+ry*dy)/(rx*rx+ry*ry+1e-6)));
   const r2=(dx+u*rx)**2+(dy+u*ry)**2;
   if(r2>.208)return 0;
   const relay=b.k===c.k||a.k===d.k;
   return (relay?6:29)*cap(1-r2/.208)*cap((stop-start)/.065)
  }
  // A different elbow route is needed for two low arms passing each other.
  // An upper/lower reach under a sustained hold is often entirely natural.
  function posture(l,r,t){
   if(!l||!r)return 0;
   const gap=t-Math.min(l.end,r.end);
   if(gap>.244)return 0;
   const span=x[l.k]-x[r.k],height=Math.abs(y[l.k]-y[r.k]);
   if(span<=0)return 0;
   const horizontal=height===0;
   const duration=Math.max(0,Math.min(l.end,r.end)-t);
   const anchor=Math.min(duration,1.4)*span*(height===2&&duration<.351?73:129);
   const danger=anchor+(horizontal?(l.k===6?137:l.k===5?119:36)+
     135*cap(duration/.18):height===1?span*3.6:1.5);
   return danger*cap((.244-gap)/.15)
  }
  // Boundaries of an established alternating phrase are more forgiving than
  // an unexpected double in its middle. Preserve the rhythm independently
  // of which hand leads, and allow a genuine contiguous rim sweep.
  const rhythm=new Uint8Array(m);
  const even=(a,b)=>a&&b&&a.size===1&&b.size===1&&a.gap<.133&&Math.abs(a.gap-b.gap)<.009;
  const arc=(a,b)=>a&&b&&a.dir&&a.dir===b.dir&&even(a,b);
  for(let j=1;j<m;j++){
   const f=fs[j],p=fs[j-1],q=fs[j+1];
   if(!f.fast||f.size!==1||p.size!==1||items[f.a].len>.04||items[p.a].len>.04)continue;
   if(arc(f,p)||arc(f,q))continue;
   if(even(f,p)||even(f,q))rhythm[j]=arc(p,fs[j-2])||arc(q,fs[j+2])?1:2
  }
  const width=n>12000?6:multi?32:14;
  let rescue=false;
  // A clean orientation at each chord can still put two moving palms on
  // the same line between chords. Don't spend the free beat trading sides.
  function currentFlip25(l,r,L,R,f){
    return l&&r&&L&&R&&L.g===R.g&&L.g===f.j-1&&f.gap<.365&&
      L.k===r.k&&R.k===l.k&&l.k!==r.k
  }
  const preserve25=new Uint8Array(m);
  function step(st,f,mask,reference){
   const z=items[f.a],other=f.size===2?items[f.a+1]:null;
   const l=mask&1?other:z,r=mask&1?z:other;
   const L=st.l,R=st.r,lp=st.lp,rp=st.rp;
   if(l&&L&&L.end>f.t+eps||r&&R&&R.end>f.t+eps)return null;
   const differs=mask!==original[f.j];
   let cost=st.cost+(differs?(extra25?4.1:multi?1.41:2.6):0),hits=st.hits,cross=st.cross,jacks=st.jacks,tail=st.tail,bind=st.bind,breaks=st.breaks,stress=st.stress,fastLane=st.fastLane,snag=st.snag,exposed=st.exposed,wind=st.wind;
   if(extra25&&currentFlip25(l,r,L,R,f))wind++;
   const currentL=l||L,currentR=r||R;
   if(currentL&&currentR&&x[currentL.k]>x[currentR.k]){
    const duration=Math.min(currentL.end,currentR.end)-f.t;
    const pass=Math.abs(y[currentL.k]-y[currentR.k])===2&&duration<.351;
    bind+=Math.max(0,duration)*(pass?.15:1)
   }
   const relay25=extra25&&!other&&pulse25[z.id]&&currentL&&currentR&&Math.abs(Math.min(currentL.end,currentR.end)-f.t)<.032;
   if(!relay25&&flare(currentL,currentR)&&Math.min(currentL.end,currentR.end)>f.t-.164)cross++;
   cost+=posture(currentL,currentR,f.t)*(relay25?.29:rescue?1.55:1);
   if(l&&r){
    cost+=pair21(l.k,r.k,L,R,f)+sweepCost(L,l,R,r);
    if(L&&R&&L.g===R.g&&L.g===f.j-1&&f.gap<.196&&f.parallel)cost+=.65*chord(l.k,r.k,L,R,f)
   }else cost+=(l?sweepCost(L,l,rp,R):sweepCost(R,r,lp,L))*1.48;
   for(let s=0;s<2;s++){
    const a=s?r:l;if(!a)continue;
    const p=s?R:L,o=s?L:R,q=s?rp:lp;
    const dt=p?f.t-p.end:5,adj=p&&p.g===f.j-1;
    const d=p?Math.abs(delta(p.k,a.k)):0;
    const locked=o&&o.end>f.t+eps;
    const connected=extra25&&track25[a.id]===1&&adj&&d===1&&p.len>.075;
    cost+=load21(a,s,p,o,q,f,variants21[0]);
    if(extra25){
    if(preserve25[f.j]===1&&!adj)return null;
    if(preserve25[f.j]===2&&adj&&!locked)return null;
    if(!reference&&lag>.01&&p&&d&&p.len>.1&&dt<Math.min(.09,lag+.015)&&
       !locked&&a.len<.025&&!other){
      const prior=fs[p.g],h=side(original[p.g],p.id-prior.a,p);
      if(differs||h!==s)cost+=95
    }
    // Two quick sweeps in the wrong halves can leave both arms wound
    // around one another for a whole phrase. Distinguish from a crossover
    // forced by an anchored hold or an isolated reached note.
    if(!locked&&o&&p&&a.home!==s&&o.home===s&&o.len<.063&&
       f.t-o.t<.238&&f.t-p.t<.228&&p.len<.063&&p.home!==s&&
       (s?1:-1)*(x[o.k]-x[a.k])>=2){
      wind++;
      cost+=39
    }
    // Avoid flipping a complete two-hand phrase just for a cheaper
    // release a few groups later. A busy sweep with short holds commits
    // the wrists; it takes time to get back to the opposite pad.
    if(differs&&a.len>.006&&a.len<.062&&f.gap<.102)
      cost+=tune25[17]*(other?2:1);
    if(l&&r&&s===0&&x[l.k]>x[r.k]&&Math.max(l.len,r.len)<.08&&
       Math.abs(y[l.k]-y[r.k])<2)cost+=tune25[18];
    // Both contacts matter. A big displacement may be predictable and easy,
    // a shorter return can demand a hard reversal. Approximate the change of
    // pad-space velocity over the two travel times, discounting a single arc.
    if(p&&d){
     // In a short alternating high/low figure around a repeated side pad,
     // only one arm travels, while the other no longer has to trade places.
     // This is still charged, and the 110 ms limit applies to both arms.
     const pivot=other&&support25[f.a+ +(z===a)]&&s!==items[f.a+ +(z===a)].home&&
        dt>=.110-eps&&d===2&&o&&o.k===items[f.a+ +(z===a)].k;
     if(dt<.16-eps&&d>=2){
      cost+=tune25[10]*(.35+.65*cap((.175-dt)/.055));
      if(!pivot)fastLane++
     }
     if(q&&p.k!==q.k&&dt<.24&&p.t-q.end<.24){
      // When the chart writes a sweep as a chain of contiguous small
      // holds, the free travel times are almost zero. Use the moving
      // portion of that contact for estimated velocity, never legality.
      const span=(u,v)=>u.len>.07&&u.len<.20&&v.len>.07&&
       v.t-u.end<=.017&&Math.abs(delta(u.k,v.k))===1?Math.min(.084,u.len*.45):.04;
      const a0=Math.max(span(q,p),p.t-q.end),a1=Math.max(span(p,a),dt);
      const vx=(ax[a.k]-ax[p.k])/a1-(ax[p.k]-ax[q.k])/a0;
      const vy=(ay[a.k]-ay[p.k])/a1-(ay[p.k]-ay[q.k])/a0;
      const jerk2=(vx*vx+vy*vy)/(a0*a1);
      const sweep=d===1&&delta(q.k,p.k)===delta(p.k,a.k);
      if(!sweep&&!pivot&&jerk2>42025)stress++;
      if(!sweep&&jerk2>11500)cost+=tune25[11]*Math.min(5,(jerk2-11500)/26000);
      if(sweep&&ay[q.k]<ay[a.k]&&a1<.126&&a0<.126){
       // Do not force a reversal during a wrap-around or a lock.
       const follow=fs[f.j+1],v=follow?.size===1?items[follow.a]:null;
       const out=v&&follow.gap<.13&&delta(a.k,v.k)===delta(p.k,a.k);
       const incoming=f.inside21||a.sweep15?.prev>=0||q.linkStep;
       const free=!locked&&!other&&q.len<.05&&p.len<.05;
       if(free&&!out&&q.home===s)snag++;
       cost+=tune25[12]*(locked||out?.19:incoming?.68:1)
      }
     }
    }
    if(!other&&adj&&d&&!locked&&rhythm[f.j]===2&&p.len<.025&&a.len<.025)breaks++;
    if(!other&&adj&&!locked&&p.len<.027&&a.len<.097&&q&&q.k===a.k&&
       f.gap<.105&&p.g===q.g+1&&p.t-q.t<.105&&d===1)cost+=tune25[19];
    if(!other&&!adj&&slope25[a.id]>=2&&f.gap<.123)cost+=tune25[13];
     cost+=assess25(a,s,p,o,q,f);
     // Reach through the far side only when preserving a productive
     // crossing or a run is worth the return trip around the partner.
     if(a.home!==s&&!locked&&p&&o&&f.t-o.end<.19&&dt<.22){
      const far=a.k===(s?2:5),guide=f.inside21||a.sweep15?.prev>=0||track25[a.id];
      const inside=p.home!==s&&Math.abs(delta(p.k,a.k))<=1;
      const danger=(far?1:.16)*(!other&&guide?.52:1)*(inside?.58:1);
      if(far&&!inside&&f.t-o.t<.12)exposed++;
      cost+=danger*tune25[14];
     }
     if(l&&r&&s===0&&L&&R&&L.g===R.g&&f.gap<.22){
      if(L.k===r.k&&R.k===l.k&&L.k!==R.k)cost+=tune25[15];
      if(x[l.k]>x[r.k]&&x[L.k]<=x[R.k]&&Math.abs(y[l.k]-y[r.k])<=1)
        cost+=tune25[15]*.35
     }
     if(pulse25[a.id]&&adj&&!locked)cost+=tune25[16]*cap(lag/.065);
     if(support25[a.id]&&a.home!==s)cost+=tune25[6]*27;
     if(f.size===2&&p&&p.k===a.k&&p.len>=.15&&dt>=-eps&&dt<.183&&p.g>=f.j-3)
       cost-=tune25[7]*3;
     if(connected&&a.home===s&&a.len>p.len*1.35&&q&&q.g===p.g-1&&track25[p.id]===1)cost-=tune25[7]*12;
     if(l&&r&&s===0&&x[l.k]>x[r.k])cost+=tune25[8]*(2.4+2.5*(x[l.k]-x[r.k]));
     if(!other&&adj&&f.size===1&&fs[f.j-1].size===1&&dt<.119&&d===1&&q&&q.g===f.j-2&&
        f.t-q.t<.234&&q.k===a.k&&!locked&&!a.len&&!p.len)cost+=tune25[9]*14
    }
    if(connected)cost-=Math.min(1,tune25[0])*9*cap(lag/.065);
    if(!other&&o&&d>=2&&o.k===a.k&&f.t-o.end<.126&&dt<.172)cost+=42;
    if(!other&&o&&d>=2&&a.k===(s?2:5)&&o.home===s&&x[o.k]*x[a.k]<0&&
       f.t-o.end<.12&&dt<.178&&!locked)cost+=43;
    if(!other&&o&&o.end>=f.t-.17&&o.k!==a.k&&x[o.k]===x[a.k]&&x[a.k]!==0&&
       (a.home!==s||o.home===s)&&o.len<.10&&a.len>.12)cost+=6;
    if(a.h>=0&&a.h!==s)cost+=a.hw*2;
    if(d>=2){
     if(dt<.110-eps){hits++;cost+=75}
     if(dt<.160-eps)cost+=5.6;
     const time=dt-release20(p,f)*.39;
     const fast=cap((.195-time)/.085);
     cost+=fast*fast*(d===3?10:6);
     if(q&&q.k===a.k&&p.t-q.end<.19)cost+=fast*9;
    }
    if(d&&p.len>.05&&dt<.09&&lag>.005&&!locked&&!connected){
     tail++;cost+=cap((.093-dt)/.065)*cap(lag/.065)*(a.len>.05?8:23)
    }
    if(d&&p.len>.105&&dt<.026&&lag>.005&&!connected){
     const onset=cap((.03-dt)/.03);
     cost+=onset*19;
    }
    if(!d&&p&&q&&p.k===q.k&&dt<.11&&p.t-q.t<.11){
      const forced=other&&p.g===f.j-1&&q.g===f.j-2&&o&&o.g===p.g&&
        o.k===items[f.a+ +(a===z)].k&&fs[q.g].size===2&&
        (items[fs[q.g].a].k===o.k||items[fs[q.g].a+1].k===o.k);
      if(!forced){jacks++;cost+=30}
    }
    if(!other&&f.j&&fs[f.j-1].size===1){
     const same=original[f.j-1]===original[f.j];
     const glide=f.inside21||a.sweep15?.prev>=0||f.glide20?.edge||a.linkStep;
     if(same&&!adj&&glide)cost+=(f.up?16:39)*(extra25&&slope25[a.id]===1?.21:1);
     if(!same&&adj&&!locked){
      if(rhythm[f.j])cost+=(rhythm[f.j]===2?74:26)*(rescue?.71:1);
      if(q&&q.g===p.g-1&&dt<.125&&p.t-q.t<.125&&!glide)cost+=38;
      if(f.match&&f.fast)cost+=28;
      else if(f.sixteenth&&!glide||f.phrase15)cost+=f.duplet?7:17;
      else if(f.fast&&f.sync>.3)cost+=10;
      if(f.ribbons15)cost+=f.ribbons15*16
     }
     if(!same&&adj&&f.fast&&f.restart)cost+=15;
     if(d===1&&adj&&q&&q.g===p.g-1&&y[q.k]<y[p.k]&&y[p.k]<y[a.k]&&dt<.16)cost+=13;
    }
   }
   return {l:currentL,r:currentR,lp:l?L:lp,rp:r?R:rp,cost,hits,cross,jacks,tail,bind,breaks,stress,fastLane,snag,exposed,wind,mask,parent:reference?null:st}
  }
  const prev=[null,null,null,null];let cursor=0;
  function improve(a,b){
   if(b<=a)return;
   // Retrieve the actual predecessor contacts even if a long hold began
   // outside the window. A long rest is a safe independent starting point.
   for(;cursor<a;cursor++){
    const f=fs[cursor];
    for(let k=0;k<f.size;k++){
     const z=items[f.a+k],s=side(f.mask,k,z);
     if(!prev[s]||z.end>=prev[s].end-eps){prev[s+2]=prev[s];prev[s]=z}
    }
   }
   let ref={l:prev[0],r:prev[1],lp:prev[2],rp:prev[3],cost:0,hits:0,cross:0,jacks:0,tail:0,bind:0,breaks:0,stress:0,fastLane:0,snag:0,exposed:0,wind:0};
   let beam=[ref],j=a;
   // Prune against the incumbent's complete risk budget *before* merging
   // histories. A cheap route that is already unusable must not crowd out
   // a legal one with the same wrist positions.
   for(let i=a;i<b;i++){ref=step(ref,fs[i],original[i],true);if(!ref)return}
   for(;j<b;j++){
    const f=fs[j],moves=choices(f,false,false),pool=[],seen=new Map();
    for(const st of beam)for(const mask of moves){
     const p=step(st,f,mask,false);if(!p)continue;
     if(extra25&&(p.wind>ref.wind||p.breaks>ref.breaks||p.stress>ref.stress||p.fastLane>ref.fastLane+1))continue;
     if(p.bind>ref.bind+.05||p.hits>ref.hits||p.jacks>ref.jacks||p.cross>ref.cross||p.tail>ref.tail+1)continue;
     // The four actual contacts determine velocity, occupation and rhythm.
     // Keep exact keys even for very large charts.
     const id=z=>z?z.id+1:0,base=n+1;
     const key=n<9400?((id(p.l)*base+id(p.r))*base+id(p.lp))*base+id(p.rp):
       [id(p.l),id(p.r),id(p.lp),id(p.rp)].join('/');
     const slot=seen.get(key);
     if(slot==null){seen.set(key,pool.length);pool.push(p)}
     else if(pool[slot].cost>p.cost+1e-8)pool[slot]=p
    }
    if(!pool.length)return;
    if(pool.length>width){
     for(const st of pool)st.rank=st.cost+outlook20(j,st.l,st.r);
     pool.sort((u,v)=>u.rank-v.rank||u.cost-v.cost);
     pool.length=width
    }
    beam=pool
   }
   // Reattach to the immutable suffix. Check right through the second
   // contact on both hands (or a long rest), not just the last changed hit.
   let end=b;
   const same=(u,v)=>u.l===v.l&&u.r===v.r&&u.lp===v.lp&&u.rp===v.rp;
   for(;end<m&&fs[end].a-fs[b-1].b<50&&!forbidden[end]&&fs[end].rest24<.69;end++){
    if(beam.every(p=>same(p,ref)))break;
    const mask=fs[end].mask;
    ref=step(ref,fs[end],mask,true);if(!ref)return;
    beam=beam.map(st=>step(st,fs[end],mask,false)).filter(Boolean);
    if(!beam.length)return
   }
   let best=null;
   const safe=(i,j)=>i===j||(!i||i.end<fs[end].t-.69)&&(!j||j.end<fs[end].t-.69);
   for(const p of beam){
    if(end<m&&(!safe(p.l,ref.l)||!safe(p.r,ref.r)))continue;
    if(p.hits>ref.hits||p.jacks>ref.jacks||p.cross>ref.cross||p.bind>ref.bind+.05||p.tail>ref.tail+ +(p.cross<ref.cross))continue;
    if(extra25){
     if(p.wind>ref.wind||p.snag>ref.snag||p.exposed>ref.exposed+ +(p.hits<ref.hits))continue;
     if(p.breaks>ref.breaks||p.stress>ref.stress||p.fastLane>ref.fastLane+
       +(p.cross<ref.cross||p.stress<ref.stress||p.hits<ref.hits))continue;
    }
    if(p.cost+(extra25?(multi?11:16):multi?5:9)>=ref.cost||best&&best.cost<=p.cost)continue;
    best=p
   }
   if(!best)return;
   for(let j=end-1;j>=a;j--,best=best.parent){
    if(j>=b||fs[j].mask===best.mask)continue;
    fs[j].mask=best.mask
   }
  }
  stats.windows24=stats.changed24=0;
  // Place one window around nearby peaks, stopping at unplayable groups and
  // real rests. A simultaneous group is indivisible at either boundary.
  let start=0;
  for(let j=0;j<m;j++){
   if(!risk[j]||forbidden[j])continue;
   let peak=j;
   for(let k=j+1;k<m&&fs[k].a-fs[j].a<42&&fs[k].rest24<.53&&!forbidden[k];k++){
    if(risk[k]>risk[peak])peak=k
   }
   let a=peak,b=peak+1;
   for(;a>start&&fs[peak].a-fs[a-1].a<=50&&fs[a].rest24<.53&&!forbidden[a-1];a--){}
   for(;b<m&&fs[b].b-fs[peak].b<=50&&fs[b].rest24<.53&&!forbidden[b];b++){}
   // Split between peaks at a relatively quiet edge.
   if(b<m&&fs[b].rest24<.53&&!forbidden[b]){
    let cut=b,weight=-1;
    for(let k=b;k>peak+8&&fs[b-1].b-fs[k-1].b<=20;k--){
     const quality=fs[k].rest24+.002*(k-b)-.056*!!risk[k-1]-.055*!!risk[k];
     if(quality>weight){weight=quality;cut=k}
    }
    b=cut
   }
   stats.windows24++;improve(a,b);
   start=b;j=b-1
  }
  // A crossing right at the edge of two windows needs a second look from
  // the centre. Work from the accepted plan and keep both incoming wrists.
  cursor=0;prev.fill(null);history.fill(null);rescue=true;
  const retry=[];
  for(let j=0;j<m;j++){
   const f=fs[j];original[j]=f.mask;
   for(let k=0;k<f.size;k++){
    const z=items[f.a+k],s=side(f.mask,k,z);
    if(!history[s]||history[s].end<=z.end+eps)history[s]=z
   }
   const [l,r]=history;
   if(f.size!==1||forbidden[j]||!flare(l,r)||f.t-Math.min(l.end,r.end)>.151)continue;
   if((!retry.length||fs[retry[retry.length-1]].b+12<f.a)&&items[f.a].pin<0)retry.push(j)
  }
  start=0;
  for(const j of retry){
   if(j<start)continue;
   let a=j,b=j+1;
   while(a>start&&fs[j].a-fs[a-1].a<=24&&fs[a].rest24<.46&&!forbidden[a-1])a--;
   while(b<m&&fs[b].b-fs[j].b<=24&&fs[b].rest24<.46&&!forbidden[b])b++;
   stats.windows24++;improve(a,b);
   start=b
  }
  // Preserve all prior decisions as the incumbent. Launch an additional,
  // bounded comparison only around motor patterns seen in the accepted path.
  extra25=true;rescue=false;cursor=0;prev.fill(null);history.fill(null);risk.fill(0);
  for(const f of fs){
   original[f.j]=f.mask;
   for(let k=0;k<f.size;k++){
    const z=items[f.a+k],s=side(f.mask,k,z),p=history[s],o=history[1-s],q=history[s+2];
    if(z.pin<0&&p){
     const dt=f.t-p.end,d=Math.abs(delta(p.k,z.k));
     if(support25[z.id]&&z.home!==s)risk[f.j]+=6;
      if(pulse25[z.id]&&p.g===f.j-1)risk[f.j]+=6;
     if(track25[z.id]&&(z.home!==s||track25[z.id]===2&&p.g===f.j-1))risk[f.j]+=6;
     if(seat25[z.id]&&o&&o.k===z.k&&o.g===f.j-1&&p.k!==z.k)risk[f.j]+=4;
     if(slope25[z.id]===2&&z.home!==s)risk[f.j]+=3;
     if(q&&d===1&&dt<.126&&p.t-q.end<.126&&q.len<.05&&p.len<.05&&
        y[q.k]<y[z.k]&&delta(q.k,p.k)===delta(p.k,z.k)&&q.home===s&&
        f.size===1&&(!o||o.end<=f.t+eps))risk[f.j]+=3;
     if(o&&dt<.184&&f.t-o.end<.157&&d&&z.k===(s?2:5))risk[f.j]+=3;
     if(q&&d>1&&dt<.182&&p.t-q.end<.18&&Math.abs(delta(q.k,p.k))>1)
       risk[f.j]+=q.k===z.k?3:1;
    }
    if(!p||p.end<=z.end+eps){history[s+2]=p;history[s]=z}
   }
  }
  // Preserve the relations inside an established gesture, not which
  // hand leads it. A whole phrase can still change sides as a unit.
  const flowPair25=(a,b)=>a&&b&&a.size===1&&b.size===1&&
    items[a.a].len<.025&&items[b.a].len<.025&&b.gap>.028&&b.gap<.122;
  for(let j=1;j<m;){
    const prev=fs[j-1],f=fs[j];
    if(!flowPair25(prev,f)){j++;continue}
    const turn=delta(prev.k,f.k),same=prev.mask===f.mask;
    let e=j+1;
    while(e<m&&flowPair25(fs[e-1],fs[e])&&Math.abs(fs[e].gap-f.gap)<.011&&
          (same?fs[e].mask===f.mask&&delta(fs[e-1].k,fs[e].k)===turn:
            fs[e].mask!==fs[e-1].mask))e++;
    if(same&&Math.abs(turn)===1&&e-j>=3&&e-j<=4&&y[prev.k]>y[fs[e-1].k]){
      for(let k=j;k<e;k++)preserve25[k]=1
    }
    if(!same&&e-j>=6){
      for(let k=j+1;k<e-1;k++){
        const g=fs[k-1],a=fs[k],b=fs[k+1];
        const slide=Math.abs(delta(g.k,a.k))===1&&delta(g.k,a.k)===delta(a.k,b.k);
        if(!slide&&a.k!==g.k)preserve25[k]=2
      }
    }
    j=same&&e-j<3?j+1:e
  }
  start=0;stats.windows25=stats.changed25=0;
  for(let j=0;j<m;j++){
   if(!risk[j]||forbidden[j])continue;
   let peak=j;
   for(let k=j+1;k<m&&fs[k].a-fs[j].a<29&&!forbidden[k]&&fs[k].rest24<.50;k++)
    if(risk[k]>risk[peak])peak=k;
   let a=peak,b=peak+1;
   const range=multi?50:32;
   while(a>start&&fs[peak].a-fs[a-1].a<=range&&fs[a].rest24<.50&&!forbidden[a-1])a--;
   while(b<m&&fs[b].b-fs[peak].b<=range&&fs[b].rest24<.50&&!forbidden[b])b++;
   stats.windows25++;improve(a,b);
   start=b;j=b-1
  }
  // A block of repeated short chords ties up both hands. Exhaust neither
  // a song nor an arbitrary 2^N segment: four endpoint states suffice
  // for a pair of wrists, their entry direction and the next releases.
  // The first and last chord are immutable, so the entry and exit stay put.
  if(multi){
    stats.relays25=0;
    const pair=f=>f&&f.size===2&&(f.mask===1||f.mask===2)&&!forbidden[f.j]&&
      items[f.a].k!==items[f.a+1].k;
    const joins=(f,g)=>pair(f)&&pair(g)&&g.gap>=.075&&g.gap<=.225&&
      items[f.a].end<=g.t+eps&&items[f.a+1].end<=g.t+eps;
    const shape=(f,mask)=>[items[f.a+(mask&1)],items[f.a+1-(mask&1)]];
    const separate=(a,b)=>Math.abs(delta(a.k,b.k));
    function extend(plan,f,mask){
      const p=plan.fingers,q=plan.before,r=shape(f,mask);
      let {urgent,diameter,rush,swaps,low,coiled,across,effort,travel,reverse,trade}=plan;
      if(p[0].k===r[1].k&&p[1].k===r[0].k)swaps++;
      const spread=x[r[0].k]-x[r[1].k];
      if(spread>0){
        if(y[r[0].k]===y[r[1].k])low++;
        if(spread>=3||spread>=2&&x[p[0].k]>x[p[1].k])coiled++;
        effort+=3*spread
      }
      for(let side=0;side<2;side++){
        const a=p[side],b=r[side],d=separate(a,b),space=dist20[d],dt=f.t-a.end;
        if(p[1-side].k===b.k&&f.t-p[1-side].end<.112)trade++;
        if(b.k===(side?2:5)){across++;effort+=3.7}
        if(d>1&&dt<.110-1e-6){urgent++;if(d===3)diameter++}
        if(d>1&&dt<.160-1e-6)rush++;
        travel+=space;
        const span=Math.max(.048,dt),velocity=space/span;
        effort+=velocity*velocity*.022+Math.max(0,velocity-18)**2*.23+
          space*1.7+Math.max(0,y[b.k]-y[a.k])*1.15;
        if(!q)continue;
        const last=q[side],delta0=a.t-last.end,d0=separate(last,a);
        if(!d||!d0)continue;
        const same=d===1&&delta(last.k,a.k)===delta(a.k,b.k);
        if(same){effort-=y[b.k]<y[last.k]?3:1;continue}
        if(d>=2&&b.k===last.k&&dt<.19&&delta0<.19)reverse++;
        const turn=dist20[d0]**2+space**2-dist20[separate(last,b)]**2;
        effort+=Math.max(0,turn)*1.2
      }
      if(f.mask!==mask)effort+=2;
      return {mask,fingers:r,before:p,urgent,diameter,rush,swaps,low,coiled,across,effort,travel,reverse,trade,parent:plan}
    }
    const score=p=>p.urgent*62+p.diameter*55+p.rush*4+p.swaps*210+p.low*240+
      p.coiled*45+p.reverse*10+p.effort;
    function routePairs(a,b){
      const seed={mask:fs[a].mask,fingers:shape(fs[a],fs[a].mask),before:null,
        urgent:0,diameter:0,rush:0,swaps:0,low:0,coiled:0,across:0,effort:0,travel:0,reverse:0,trade:0};
      let ref=seed;
      for(let j=a+1;j<=b;j++)ref=extend(ref,fs[j],fs[j].mask);
      if(!ref.urgent)return;
      let paths=[seed];
      for(let j=a+1;j<=b;j++){
        const f=fs[j],fixed=j===b||items[f.a].pin>=0||items[f.a+1].pin>=0;
        const keep=new Map();
        for(const path of paths)for(const mask of fixed?[f.mask]:[1,2]){
          const p=extend(path,f,mask);
          // Count the most serious reaches before comparing fatigue.
          if(p.trade>ref.trade||p.swaps>ref.swaps||p.low>ref.low||p.coiled>ref.coiled||
             p.urgent>ref.urgent||p.diameter>ref.diameter||p.rush>ref.rush||
             p.reverse>ref.reverse||p.across>ref.across+2)continue;
          const k=path.mask*4+mask,old=keep.get(k);
          if(!old||score(p)<score(old))keep.set(k,p)
        }
        paths=[...keep.values()];if(!paths.length)return
      }
      let best;
      for(const t of paths){
        if(t.urgent===ref.urgent&&t.diameter>=ref.diameter)continue;
        if(t.travel>ref.travel*1.10+.16||score(t)+14>=score(ref))continue;
        if(!best||score(t)<score(best))best=t
      }
      if(!best)return;
      stats.relays25++;
      for(let j=b;j>a;j--,best=best.parent){
        if(best.mask!==fs[j].mask){fs[j].mask=best.mask;fs[j].edited25=true}
      }
    }
    for(let j=1;j<m;j++){
      const f=fs[j],p=fs[j-1];
      if(!joins(p,f))continue;
      if(items[p.a].len<.016||items[p.a+1].len<.016)continue;
      if(f.t-Math.max(items[p.a].end,items[p.a+1].end)>=.11)continue;
      let a=j-1,b=j;
      while(a>0&&a>j-5&&joins(fs[a-1],fs[a]))a--;
      while(b+1<m&&b-a<9&&joins(fs[b],fs[b+1]))b++;
      if(b-a>=3){routePairs(a,b);j=b}
    }
  }

  for(const f of fs)if(f.mask!==original[f.j]){f.edited25=true;stats.changed25+=f.size}
  for(const f of fs)if(f.mask!==initial[f.j]){f.edited24=true;stats.changed24+=f.size}
 }


 }
 // Explain the actual chosen transitions, independently of the path weights.
 const last=[null,null],jacks=[0,0];
 for(let j=0;j<m;j++){
  const f=fs[j],prev=fs[j-1],left=last[0],right=last[1],both=f.size===2&&![1,2].includes(f.mask);
  const pair=f.size===2&&!both,lk=pair?items[f.a+(f.mask&1)].k:0,rk=pair?items[f.a+1-(f.mask&1)].k:0;
  const twist=pair&&Math.abs(angle[lk*7+rk])>2.1;
  for(let i=f.a;i<f.b;i++){
   const z=items[i],s=side(f.mask,i-f.a,z),p=s?right:left,o=s?left:right;
   const dt=p?f.t-p.t:2,free=p?f.t-p.end:2,dir=p?delta(p.k,z.k):0,d=Math.abs(dir);
   const adjacent=!!p&&p.g===j-1,lock=!!o&&o.end>f.t+eps,lagging=lag>eps&&!!o&&o.len>.105&&o.end>f.t-lag-eps;
   const same=adjacent&&p.k===z.k,reach=!!p&&((d===3&&free<.135)||(d===2&&free<.104)||(d>0&&free<.028&&dt>.085&&p.len>.08));
   const repeat=same&&dt<=.127?jacks[s]+1:1;
   const busy=free< -eps||lock&&o.k===z.k,conflict=f.size>2||both||busy||pair&&lk===rk;
   const jack=repeat>=3&&dt<.113;
   const distal=s!==z.home&&Math.abs(x[z.k])===2;
   const lifting=adjacent&&d===1&&j>1&&dir===delta(fs[j-2].k,p.k)&&
     fs[j-2].size===1&&prev.size===1&&f.size===1&&f.gap<.175&&prev.gap<.175&&
     y[z.k]>y[p.k]&&items[fs[j-2].a].note.hand===(s?'R':'L');
   const rush=!!p&&d===1&&dt>eps&&dt<.040-eps;
   const hard=!!(conflict||reach||jack||twist||lifting||rush);
   const alt=!!o&&o.g===j-1&&prev.size===1&&f.size===1;
   const hint=!fixed&&!z.manual&&z.h===s;
   let why;
   if(f.size>2||both)why='同拍超出可用手数';
   else if(pair&&lk===rk)why='同键重叠';
   else if(busy)why=lock&&o.k===z.k||p&&p.k===z.k?'长条中有同键起按':'长条仍在占手';
   else if(twist)why='双臂大幅交叉';
   else if(jack)why='高速同键连击';
   else if(rush)why=(lock?'锁手急滑 ':'急滑 ')+p.k+'→'+z.k+' · '+Math.round(dt*1000)+' 毫秒';
   else if(reach)why=(lock?'锁手时':'短时间')+'跨 '+d+' 格';
   else if(fixed)why='固定键区';
   else if(lifting)why=lock?'锁手下的上滑':'连续上滑，建议复核';
   else if(lock)why=o.k+' 号锁手，另一手接键';
   else if(dragon&&f.size===1)why='龙B · 主手连打';
   else if(profile==='uncross')why=distal?'少交叉 · 给另一只手留位':z.home===s?'少交叉 · 同侧接键':'少交叉 · 跨区衔接';
   else if(route)why='全谱最短路径 · '+(d?y[z.k]>y[p.k]?'抬手移位':y[z.k]<y[p.k]?'顺势下落':'横向移动':p?'原位接键':'起手');
   else if(swap&&alt&&f.sixteenth)why='全换 · 十六分交替';
   else if(split&&z.split21&&o?.g===j-1&&o.k===z.k)why='拆手 · 同键十六分交替';
   else if(pages&&f.stroke21&&z.home===s)why='分页 · '+(s?'右区':'左区')+'接滑';
   else if(sliding&&f.stroke21&&f.relay21&&alt)why='换手接下一段滑键';
   else if(sliding&&f.stroke21&&f.inside21&&adjacent)why='单手连滑 · '+f.stroke21+' 键';
   else if(f.glide20?.edge&&adjacent&&f.glide20.g>.25)why='跟随整段下滑';
   else if(z.sweep15&&adjacent&&z.sweep15.prev===p.id)why=z.sweep15.relay?'换手接下滑':f.size===2||prev?.size===2?'顺势滑过双押':'顺向连滑';
   else if(z.link&&s===z.flow&&(f.bridge||adjacent&&dir===z.linkStep))why=f.bridge?'双押衔接两段下滑':'顺势滑过双押';
   else if(f.ribbons15&&alt)why='连续长条换手，给条尾留时间';
   else if(f.phrase15&&alt&&f.phrase15>.32)why='延续上组的交替节奏';
   else if(z.reserve===s)why='同键再按，另一手准备下一组';
   else if(z.pivot===s)why='连续双押，保留下方支点';
   else if(distal&&alt&&f.sync>=.4)why='跨到 '+z.k+' 号保持交替';
   else if(distal&&f.slide&&adjacent&&dir===f.slide)why='延续滑动方向';
   else if(same&&dt>=.122)why='原手回按，省去换手位移';
   else if(same&&f.duplet)why='成对短抖，另一手提前就位';
   else if(same&&dt<=.122)why='同手抖两下，准备下一组';
   else if(f.size===2&&(f.double>=4||fs[j+1]?.double>=4&&fs[j+1].parallel))why='连续双押，限制手臂绕转';
   else if(f.size===2)why=f.double?'短双押连滑':'双押分手';
   else if((lagging||o&&release20(o,f)>0&&f.t-o.end<release20(o,f)+.045)&&f.size===1)why='给条尾留时间，空闲手接键';
   else if(f.landing||f.bottomTransfer&&!adjacent||f.up&&!adjacent)why='换手接上滑';
   else if(f.restart)why='反滑接力';
   else if(f.catchTail&&adjacent&&d===1&&z.home===s)why='顺滑接短条';
   else if(f.slide&&adjacent&&dir===f.slide)why='顺向连滑';
   else if(alt&&o.k===z.k)why='纵连交替';
   else if(f.trill)why='两侧交替，保持各自键位';
   else if(alt&&f.sync>.25)why='保持散点交替';
   else if(z.len>0)why='长条起按';
   else if(z.home!==s)why='跨区接键';
   else why='就近接键';
   if(f.edited25&&!hard)why='整段发力 · '+why;
   else if(f.edited24&&!hard)why='前后衔接 · '+why;
   else if(f.revised21&&!hard)why='多路优选 · '+why;
   if(hint)why=(guide[z.id].mirror?'镜像参考':'相似段参考')+' · '+why;
   if(z.manual)why='手动标记 · '+why;
   const note=z.note;
   note.hand=s?'R':'L';note.handHard=hard;note.handReason=why;
   note.handConflict=!!conflict;note.handHint=hint?guide[z.id].src+1:0;
   if(!last[s]||last[s].end<=z.end+eps){last[s]=z;jacks[s]=repeat}
   if(s)stats.right++;else stats.left++;
   if(z.home!==s)stats.cross++;
   if(z.manual)stats.manual++;
   if(hard)stats.hard++
  }
 }
 return stats
}
// Additive wrist-motion cost. Call makeEffort14 after classifying the groups.
// No chart mutations. All values are relative beam costs, not human joint limits.
function makeEffort14(groups,items,options={}){
 const w=options.motionWeights||{},phase=options.profile==='pulse'?.4:options.profile==='effort'?1.25:1;
 const clamp=x=>Math.max(0,Math.min(1,x));
 const ring=[0,0,5,4,1,2,3],dir=(a,b)=>(ring[b]-ring[a]+9)%6-3;
 const accel=w.accel??.8,brake=w.brake??.6,pass=w.pass??2.5;
 const guard=w.guard??1.05,lift=w.lift??1.2,chord=w.chord??.6,beat=w.beat??1.75;
 const travel=w.travel??.28,short=w.short??1;
 // For each pair of signed 60-degree steps, compare the change between
 // straight displacement vectors. E.g. +2,+2 also requires substantial
 // braking although its signed direction did not reverse. A stationary hand
 // carries no motion. +3 and -3 have identical displacement.
 const jerk=new Float64Array(49),dist=[0,1,Math.sqrt(3),2];
 for(let a=-3;a<=3;a++)for(let b=-3;b<=3;b++){
  const u=dist[Math.abs(a)],v=dist[Math.abs(b)],d=dist[Math.abs((a+b+9)%6-3)];
  jerk[(a+3)*7+b+3]=Math.sqrt(Math.max(0,2*(u*u+v*v)-d*d))
 }

 // Predicted arm position in the final approach. A crossed reach against a
 // moving hand is different from a prepared reach or an intentional sweep.
 const lateral15=[0,-1,-2,-1,1,2,1],height15=[0,1,0,-1,1,0,-1];
 const crossing15=w.crossing15??22,reverse15=w.reverse15??18,extension15=w.extension15??8;
 return function motion14(z,s,p,o,prevDir,stroke,f,otherLock){
  if(z.link||!p||otherLock||z.pin>=0||z.h>=0||f.anchor<100||f.trill||f.double>=3)return 0;
  const t=f.t-p.t,free=f.t-p.end;
  if(t>.335||free< -1e-6)return 0;
  const step=dir(p.k,z.k),d=Math.abs(step),v=Math.abs(prevDir),prev=p.g===f.j-1;
  const rapid=clamp((.23-t)/.071),scattered=f.size===1&&!f.slide&&f.sync>.55;
  const pace=scattered?phase:1;
  let c=0;
  if(d&&v&&rapid&&Math.max(d,v)>=2){
   const amount=jerk[(prevDir+3)*7+step+3];
   if(amount>2.2){
    const both=d>=2&&v>=2,scale=both?1:.50;
    c+=accel*rapid*scale*(amount-2.2)*(f.size===2?chord:pace);
    if(both&&amount>=3.45&&stroke>=2)c+=brake*rapid*(f.size===2?chord:pace);
   }
  }
  if(o&&o.k===z.k&&f.t-o.end>=.052&&Math.abs(z.b-o.b-.5)<.022&&p.k!==z.k){
   if(f.size===1&&o.g===f.j-1)c+=pass*(d>=2?1:.45);
   if(f.size===2&&groups[o.g].size===1&&o.g===f.j-1&&d>=2&&z.k!==2&&z.k!==5)c+=pass*.5;
  }
  if(z.k===(s?2:5)&&p.k!==z.k)c+=guard*(scattered?.5:1);
  if(lift&&d===1&&v===1&&step===prevDir&&t<=.175&&
    (s===0&&step===1&&(z.k===2||z.k===1)||s===1&&step===-1&&(z.k===4||z.k===5)))c+=lift;
  if(scattered&&prev&&d>0&&z.sweep15?.prev!==p.id)c+=beat;
  if(d){
   c+=travel*dist[d]*dist[d]*(.17/Math.max(.055,free));
   if(d>=2)c+=short*clamp(((d===3?.155:.113)-free)/.037)
  }

  // Only unassisted, fast single taps. Respect linked sweeps, the hold
  // release, manual marks and the current alternating guide.
  if(f.run>=6&&f.size===1&&f.gap<.136&&f.sync>.50&&!f.slide&&!f.catchTail&&!f.restart&&
     o&&o.pin<0&&o.h<0&&p.pin<0&&p.h<0&&!p.len&&!o.len&&!z.len&&
     groups[o.g].size===1&&groups[p.g].size===1&&!o.link&&!p.link){
   const speed15=.92*clamp((.116-f.gap)/.032);
   const entering=s!==z.home;
   if(entering&&o.home===s&&o.g===f.j-1&&p.home===s&&p.g===f.j-2&&d>=2&&
      height15[z.k]>=0&&height15[o.k]>=0){
    // Compare the incoming palm to the shoulder line while the preceding
    // wrist is still present. Crossing at different heights is easier.
    const advance=clamp((o.t+.045-p.end)/Math.max(.01,free));
    const projected=lateral15[p.k]+advance*(lateral15[z.k]-lateral15[p.k]);
    const through=clamp(.60+(s?-projected:projected)*.80);
    const aligned=1-.33*Math.abs(height15[z.k]-height15[o.k]);
    c+=speed15*through*aligned*crossing15;
   }else if(prev&&d===1&&o.g===f.j-2&&height15[p.k]>0){
    // Don't evade the approach cost by snapping the same wrist back across
    // the top, or spending two successive strokes deeper on the far side.
    if(p.home!==z.home&&step===-prevDir)c+=speed15*reverse15;
    else if(entering&&p.home!==s&&o.home===s&&height15[z.k]===0&&step===prevDir)
     c+=speed15*extension15;
   }
  }
  return c
 }
}
// @pose-costs • generated via node build-anatomy.cjs from arm-view.js
const costPose13=[0,2.12,0,0,0,0,0,0,0,0,0,0,0,0.07,0,0,0,0,1.02,0.83,0.55,0,0,0,0.83,0.96,1.28,2.12,0,0.07,0.55,1.28,2.84,0,0,0];
const costChange13=new Uint8Array([0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,9,0,0,0,0,0,0,7,0,5,0,0,3,0,0,0,0,0,10,0,0,0,0,0,0,6,0,2,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,15,0,0,0,0,4,3,1,0,0,0,6,4,0,2,0,0,6,19,0,26,2,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,6,1,0,0,0,0,1,8,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,2,0,0,0,0,8,6,0,0,0,0,11,3,0,0,0,0,0,16,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,9,0,0,0,0,4,2,0,0,0,0,8,3,0,4,0,0,0,9,0,0,0,0,0,14,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,11,10,2,0,0,2,1,3,4,0,0,9,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,5,0,0,0,0,5,8,0,0,0,0,21,3,0,0,0,0,2,25,1,2,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,8,11,0,0,0,0,6,3,16,0,0,2,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,11,0,0,0,0,0,0,5,3,0,0,0,0,3,5,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,6,9,0,0,0,0,19,8,0,0,0,0,0,7,3,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,7,2,3,0,2,25,2,4,11,0,0,23,1,0,0,0,0,0,0,6,35,0,3,24,0,0,6,0,0,0,0,0,0,0,0,0,12,19,19,0,7,16,2,3,17,0,0,22,2,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,4,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,4,8,0,0,0,0,2,3,9,0,0,9,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,6,19,0,0,0,0,9,8,7,0,0,0,0,0,3,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,9,1,0,0,0,0,1,5,0,0,0,0,0,0,8,0,0,0,0,0,7,7,12,9,12,0,5,12,8,6,9,8,0,9,6,8,3,2,6,0,12,9,2,5,2,0,0,8,6,2,0,7,5,0,0,0,5,3,2,2,6,0,2,18,1,1,12,14,0,8,21,1,2,0,1,0,2,2,17,0,0,4,0,2,21,18,0,14,21,0,0,0,3,0,0,2,1,0,0,0,0,0,1,15,0,13,0,0,4,0,0,0,0,3,15,2,0,0,0,2,20,18,0,4,2,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,2,9,0,0,0,0,11,1,0,0,0,0,10,3,0,14,0,0,2,4,0,0,0,0,0,0,0,0,0,0,2,0,0,0,0,0,25,23,0,0,0,0,7,2,1,0,0,0,2,4,0,0,0,0,3,11,0,0,0,0,0,4,14,3,18,8,2,0,21,2,1,21,2,2,0,2,1,1,2,17,21,0,6,12,0,0,18,0,0,14,1,0,0,5,2,0,0,0,4,8,3,3,4,0,4,3,4,13,4,4,0,3,13,3,4,1,3,0,4,4,1,1,0,0,0,4,3,0,0,4,4,0,0,0,0,0,0,0,3,0,0,18,0,0,8,16,0,7,11,0,10,0,0,0,0,3,19,0,0,6,0,2,18,16,0,19,20,0,0,0,2,0,0,5,0,0,0,0,0,0,0,0,0,0,0,0,3,10,0,0,9,0,0,0,6,0,0,7,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,7,0,0,3,0,0,16,22,0,24,0,0,12,2,2,0,0,0,19,3,0,6,0,0,19,17,0,35,6,0,0,0,4,0,0,13,0,0,2,0,0,0,3,2,0,2,0,0,4,15,20,0,1,1,0,2,18,0,0,15,0,0,0,3,0,0,0,6,19,0,18,7,0,0,20,0,0,11,3,2,0,0,0,0,10,19,18,0,3,8,0,0,16,0,0,16,0,0,0,0,0,0,0,0,0,1,0,0,0,0,3,0,5,4,0,6,0,0,4,8,0,0,0,0,0,0,0,2,0,0,0,6,0,0,0,0,3,0,0,2,26,0,0,0,0,0,2,0,0,0,0,0,0,0,0,0,4,6,6,0,0,0,3,4,19,0,0,15,1,0,0,0,0,0,0,0,2,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,5,21,2,0,0,0,8,3,25,0,0,5,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]);

// B. 人工标记、相似段与镜像参考（原样）
const FingerMemory=(()=>{
 const flip=k=>k<=3?k+3:k-3;
 function signature(chart){
  let a=2166136261,b=73123;
  const step=v=>{a=Math.imul(a^v,16777619);b=Math.imul(b+v,65599)^a>>>11};
  for(const r of chart.rows){
   step(r.key);step(Math.round(10000*r.t));step(Math.round(10000*r.end))
  }
  return chart.rows.length+'-'+(a>>>0).toString(36)+'-'+(b>>>0).toString(36)
 }
 function lessons(chart,edits,mode){
  const hints=Object.create(null),pinIds=Object.keys(edits).map(Number);
  if(mode==='off'||!pinIds.length||chart.groups.length<4)return hints;
  const groups=chart.groups,N=groups.length,items=chart.rows;
  const p=items.map(r=>r.beginBeat??r.b??r.t*chart.bpm/60);
  const dur=n=>Math.round(24*((n.finalBeat??n.e??n.end*chart.bpm/60)-p[n.idx]));
  // Signatures include the other hand's held lanes. Match rhythm by
  // beat subdivision, then compare actual seconds so a slow section cannot
  // teach a physically very different fast section without a speed check.
  const shapes=[],flips=[],gaps=[],busy=new Float64Array(7).fill(-Infinity);
  for(let j=0;j<N;j++){
   const g=groups[j],s=[],f=[],pending=[],mir=[];
   for(let k=1;k<=6;k++){
    if(busy[k]>g.t+1e-6){pending.push(k);mir.push(flip(k))}
   }
   for(let q of g.ns){s.push(q.key+'.'+dur(q));f.push(flip(q.key)+'.'+dur(q));busy[q.key]=Math.max(busy[q.key],q.end)}
   shapes.push(pending.join('')+'|'+s.sort().join(','));
   flips.push(mir.sort().join('')+'|'+f.sort().join(','));
   gaps.push(j?Math.round(24*(p[g.ns[0].idx]-p[groups[j-1].ns[0].idx])):0)
  }
  const index=new Map(),modes=mode==='mirror'?[false,true]:[false];
  // Use compact windows; extend each candidate on either side for confidence.
  // Off-centre windows catch a repeated motif immediately after a rest.
  function key(seq,i){
   return seq[i]+';'+gaps[i+1]+';'+seq[i+1]+';'+gaps[i+2]+';'+seq[i+2]+';'+gaps[i+3]+';'+seq[i+3]
  }
  for(const id of pinIds){
   const n=items[id];if(!n)continue;
   for(const mirror of modes){
    const seq=mirror?flips:shapes;
    for(let off=0;off<=3;off++){
     const i=n.group-off;
     if(i<0||i+3>=N||groups[i+3].t-groups[i].t>1.65)continue;
     const id4=key(seq,i);
     let list=index.get(id4);if(!list)index.set(id4,list=[]);
     list.push({id,mirror,off})
    }
   }
  }
  for(let i=0;i<=N-4;i++){
   const list=index.get(key(shapes,i));
   if(!list)continue;
   let examined=0;
   // Upper bound by source position: no future decision may rewrite history.
   let lo=0,hi=list.length;
   while(lo<hi){let k=lo+hi>>1;if(items[list[k].id].group<=i-1)lo=k+1;else hi=k}
   for(let k=lo-1;k>=0&&examined<48;k--,examined++){
    const {id,mirror,off}=list[k],src=items[id],a=src.group,b=i+off,seq=mirror?flips:shapes;
    if(b-a<4||a+3-off>=i)continue;
    const lane=mirror?flip(src.key):src.key;
    const z=groups[b].ns.find(q=>q.key===lane);
    if(!z||edits[z.idx])continue;
    let left=off,right=3-off;
    const stepOK=(u,v)=>gaps[u]===gaps[v]&&Math.abs((groups[u].t-groups[u-1].t)/(groups[v].t-groups[v-1].t)-1)<.18;
    let valid=true;
    for(let j=1-off;j<=right;j++)if(!stepOK(a+j,b+j)){valid=false;break}
    if(!valid)continue;
    while(left+right+1<b-a&&left<5&&a>left&&seq[a-left-1]===shapes[b-left-1]&&stepOK(a-left,b-left))left++;
    while(left+right+1<b-a&&right<6&&b+right+1<N&&seq[a+right+1]===shapes[b+right+1]&&stepOK(a+right+1,b+right+1))right++;
    const size=1+left+right;
    const idFrom=z.idx,rank=size*3+Math.min(left,right)*2+(mirror?0:1);
    if(hints[idFrom]&&rank<=hints[idFrom].rank)continue;
    // Four matching events are accepted only when they contain actual
    // movement. Don't learn a permanent hand preference from a long jack.
    let lanes=new Set(shapes.slice(b-left,b+right+1));
    if(lanes.size===2&&groups[b].ns.length===1){
     let periodic=true;
     for(let u=b-left+2;u<=b+right;u++)if(shapes[u]!==shapes[u-2])periodic=false;
     if(periodic)continue
    }
    if(lanes.size<2||size===4&&(lanes.size<3||mirror||!left||!right))continue;
    let marked=edits[id];
    const hand=mirror?(marked==='L'?'R':'L'):marked;
    const preceding=groups[a-1],last=preceding?.ns[0];
    const fast=left>0&&preceding.ns.length===1&&groups[a].ns.length===1&&groups[a].t-preceding.t<=.148&&last.dur<.023;
    const prev=fast?+((last.hand==='R')!==mirror):null;
    const keep=fast&&last.hand===marked;
    hints[idFrom]={src:id,mirror,hand,size,rank,prev,keep,weight:(size>=6?15:size===5?12:7.75)*(mirror?.96:1)}
   }
  }
  return hints
 }
 function plan(chart,preferences,marks={},prefix=''){
  const mode=preferences.profile||'smart';
  const fixed=mode==='fixed';
  chart.rows.forEach((r,i)=>r.idx=i);
  const use=!fixed&&preferences.learn!=='off'&&Object.keys(marks).length;
  if(use&&typeof prefix==='string'&&prefix.length===chart.rows.length&&!/[^LR]/.test(prefix)){
   chart.rows.forEach((r,i)=>r.hand=prefix[i]);
  }else if(use){
   // Resolve the demonstration first, before looking for future matches.
   // A learned decision cannot create new training data in this pass.
   assignHands(chart,{mode:'smart',profile:mode,overrides:marks,prefix,lag:preferences.lag,avoidJumps:preferences.avoidJumps});
  }
  const hints=use?lessons(chart,marks,preferences.learn):{};
  const stats=assignHands(chart,{mode:fixed?'fixed':'smart',profile:mode,overrides:marks,prefix,hints,lag:preferences.lag,avoidJumps:preferences.avoidJumps});
  return {stats,hints,signature:chart.rows.map(x=>x.hand).join('')}
 }
 return {signature,lessons,plan}
})()

// C. Standalone API
const modes = Object.freeze({
  smart: '均衡', effort: '最短路径', pulse: '全换', split: '拆手优先',
  slide: '滑键优先', pages: '分页优先', dragon: '龙B',
  search: '多路优选', uncross: '少交叉', fixed: '固定'
});

function check(condition, message) {
  if (!condition) throw new TypeError(message);
}
function number(value, label) {
  check(Number.isFinite(value), label + ' 应为有限数字');
  return value;
}
function positive(value, label) {
  check(number(value, label) > 0, label + ' 应大于 0');
  return value;
}
function object(x) {
  return x !== null && typeof x === 'object' && !Array.isArray(x);
}

// The timeline includes the initial BPM, all later tempo changes and one
// global audio anchor. Visual scroll effects never change a press time.
function studioClock(chart, converter) {
  if (converter !== undefined) {
    check(typeof converter === 'function', 'beatToTime 需要函数 (chart, beat) => seconds');
    return beat => number(converter(chart, beat), 'beatToTime 返回值');
  }
  const nodes = chart.timings ?? [];
  check(Array.isArray(nodes), 'timings 需要数组');
  const starts = [0], seconds = [0], rates = [chart.bpm];
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i], label = 'timings[' + i + ']';
    check(object(node) && number(node.beat, label + '.beat') > starts[i],
          label + ' 应按正拍数严格递增，首拍速度请填 chart.bpm');
    starts.push(node.beat);
    seconds.push(seconds[i] + (node.beat - starts[i]) * 60 / rates[i]);
    rates.push(positive(node.bpm, label + '.bpm'));
  }
  function toSec(beat) {
    let lo = 0, hi = starts.length;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1;
      if (beat < starts[mid]) hi = mid;
      else lo = mid;
    }
    return seconds[lo] + (beat - starts[lo]) * 60 / rates[lo];
  }
  const anchor = toSec(number(chart.audioBeat ?? 0, 'audioBeat'));
  const offset = number(chart.offset ?? 0, 'offset') / 1000;
  return beat => toSec(beat) - anchor - offset;
}

function solve(input, options, studio) {
  check(object(input) && Array.isArray(input.notes), '请传入含 notes 数组的谱面对象');
  check(object(options), '参数需要对象');
  check(input.notes.length <= 200000, '单次最多 200000 个输入项');
  check(input.mode !== 'show', '仅适用于经典六键，秀谱需要单独处理');
  const bpm = positive(input.bpm, 'bpm');
  const { profile = 'smart', lag = 65, avoidJumps = true, learn = 'mirror',
          marks = {}, prefix = '' } = options;
  check(Object.prototype.hasOwnProperty.call(modes, profile) && typeof profile === 'string',
        '未知 profile，请查看 FenglvHands.modes');
  check(number(lag, 'lag') >= 0 && lag <= 130, 'lag 需在 0 至 130 毫秒之间');
  check(typeof avoidJumps === 'boolean', 'avoidJumps 需要布尔值');
  check(['off','same','mirror'].includes(learn), 'learn 支持 off、same、mirror');
  check(typeof prefix === 'string' && /^[LR]*$/.test(prefix), 'prefix 只能含 L、R');
  check(object(marks) && Object.prototype.toString.call(marks) === '[object Object]',
        'marks 需要一个由原始数组下标到 L 或 R 的普通对象');
  const clock = studio ? studioClock(input, options.beatToTime) : null;
  const rows = [], skipped = [];
  for (let i = 0; i < input.notes.length; i++) {
    const n = input.notes[i], label = 'notes[' + i + ']';
    check(object(n), label + ' 需要音符对象');
    const key = studio ? (Number.isInteger(n.lane) ? n.lane + 1 : NaN) : n.key;
    check(Number.isInteger(key) && key >= 1 && key <= 6,
          label + (studio ? '.lane 需要 0～5 整数' : '.key 需要 1～6 整数'));
    let t, end, beat, endBeat;
    if (studio) {
      beat = number(n.beat, label + '.beat');
      endBeat = n.end == null ? beat : number(n.end, label + '.end');
      check(beat >= 0 && endBeat >= beat, label + ' 开始拍不得为负，结束拍不能早于开始拍');
      if (n.end != null && endBeat === beat) { skipped.push(i); continue; }
      t = clock(beat);
      end = n.end == null ? t : clock(endBeat);
    } else {
      t = number(n.t, label + '.t');
      end = n.end == null ? t : number(n.end, label + '.end');
      beat = number(n.beat ?? t * bpm / 60, label + '.beat');
      endBeat = number(n.endBeat ?? (beat + (end - t) * bpm / 60), label + '.endBeat');
    }
    check(Number.isFinite(t) && Number.isFinite(end) && end >= t && endBeat >= beat &&
          (end === t) === (endBeat === beat), label + ' 起止时间或拍数不一致');
    rows.push({ key, t, end, dur: end - t, b: beat, beginBeat: beat, finalBeat: endBeat, inputIndex: i });
  }
  // Same order and group tolerance as the player. Row references are shared
  // between rows and groups, never with the caller's editor objects.
  rows.sort((a,b) => a.t - b.t || a.key - b.key);
  const groups = [], indices = new Map();
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    let g = groups[groups.length - 1];
    if (!g || Math.abs(g.t - r.t) > 1e-8) {
      g = {idx: groups.length, t: r.t, b: r.b, ns: []};
      groups.push(g);
    }
    g.ns.push(r);
    r.group = g.idx;
    indices.set(r.inputIndex, i);
  }
  check(prefix.length <= rows.length, 'prefix 长于有效音符序列');
  check(!prefix.length || prefix.length === rows.length ||
        rows[prefix.length].group !== rows[prefix.length - 1].group, 'prefix 不应截断同拍组');
  const pins = Object.create(null);
  for (const [k, hand] of Object.entries(marks)) {
    check(/^(0|[1-9]\d*)$/.test(k) && indices.has(+k), 'marks[' + k + '] 不存在或指向假键');
    check(hand === 'L' || hand === 'R', 'marks[' + k + '] 只能是 L 或 R');
    const idx = indices.get(+k);
    check(idx >= prefix.length || prefix[idx] === hand, 'marks[' + k + '] 与锁定前缀冲突');
    pins[idx] = hand;
  }
  const result = FingerMemory.plan({bpm, rows, groups},
    { profile, lag, avoidJumps, learn }, pins, prefix);
  const hardGroups = new Set(), conflictGroups = new Set();
  let conflicts = 0;
  const notes = rows.map((r, i) => {
    if (r.handHard) hardGroups.add(r.group);
    if (r.handConflict) { conflicts++; conflictGroups.add(r.group); }
    const hintFrom = r.handHint ? rows[r.handHint - 1].inputIndex : null;
    const id = input.notes[r.inputIndex].id;
    return {
      inputIndex: r.inputIndex, id: typeof id === 'string' || Number.isFinite(id) ? id : null,
      sortedIndex: i, groupIndex: r.group, key: r.key, t: r.t, end: r.end,
      beat: r.beginBeat, endBeat: r.finalBeat, hand: r.hand, hard: r.handHard,
      conflict: r.handConflict, reason: r.handReason, hintFrom, manual: pins[i] !== undefined
    };
  });
  return {
    profile, signature: result.signature, skipped, notes,
    stats: { ...result.stats, total: rows.length, groups: groups.length,
      conflicts, conflictGroups: conflictGroups.size, hardGroups: hardGroups.size,
      hardPer100: rows.length ? 100 * result.stats.hard / rows.length : 0 }
  };
}
function analyze(chart, options = {}) { return solve(chart, options, false); }
function analyzeStudio(chart, options = {}) { return solve(chart, options, true); }
return Object.freeze({version:'26.0.0', modes, analyze, analyzeStudio});
});
