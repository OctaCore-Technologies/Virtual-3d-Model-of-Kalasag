const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs');
const baseURL=process.env.MODEL_URL||'http://127.0.0.1:8000/index.html';
const artifactDir=process.env.ARTIFACT_DIR;
if(artifactDir)fs.mkdirSync(artifactDir,{recursive:true});
let browser;
(async()=>{
browser=await chromium.launch({headless:true,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
const check=async(name,expression,arg)=>{assert(await page.evaluate(expression,arg),name);console.log('PASS',name)};
const snapshot=async name=>{if(artifactDir)await page.screenshot({path:path.join(artifactDir,name+'.png'),timeout:60000})};
// Settled: the free cam has finished its glide (or the orbit has reached its target) and the parts have stopped moving.
const settle=()=>page.waitForFunction(()=>(free?!glide:Math.abs(th-thT)<.02&&Math.abs(ph-phT)<.02&&Math.abs(r-rT)<.05&&cameraTarget.distanceTo(tg)<.08)&&Math.abs(sep-sepT)<.005&&Math.abs(xr-xrT)<.005,{},{timeout:45000});
// The current viewpoint's region projects inside the canvas.
const framed=()=>{const v=VIEWPOINTS[activeNode].find(x=>x[0]===currentVp());placeParts(sepT);const b=regionBox(v[2]);placeParts(sep);cam.updateMatrixWorld();
 for(let i=0;i<8;i++){const q=new T.Vector3(i&1?b.max.x:b.min.x,i&2?b.max.y:b.min.y,i&4?b.max.z:b.min.z).project(cam);if(Math.abs(q.x)>1.02||Math.abs(q.y)>1.02||q.z>1)return false}return !b.isEmpty()};
// No two visible part labels overlap on screen in a label mode.
const noOverlap=async m=>{const n=await page.evaluate(async m=>{labelMode=m;await new Promise(r=>setTimeout(r,300));const rs=[...tags.querySelectorAll('.tag')].filter(t=>t.style.display!=='none').map(t=>t.getBoundingClientRect());let n=0;
 for(let i=0;i<rs.length;i++)for(let j=i+1;j<rs.length;j++){const a=rs[i],b=rs[j];if(a.left<b.right-1&&b.left<a.right-1&&a.top<b.bottom-1&&b.top<a.bottom-1)n++}labelMode='hover';return rs.length>5?n:-1},m);
 assert.equal(n,0,'labels overlap in '+m+' mode');console.log('PASS no overlapping labels ('+m+') on',await page.evaluate(()=>activeNode+' '+viewKind[activeNode]))};
const wiresAttached=()=>{if(activeNode==='distress')return leads.every(l=>{if(!parts.includes(l.a)||!parts.includes(l.b))return false;const v=new T.Vector3().fromBufferAttribute(l.mesh.geometry.attributes.position,0);wiring.localToWorld(v);return v.distanceTo(attachPoint(l.a,l.ap))<.06});
 const L=activeNode==='relay'?relayLeads:consoleLeads;return L.length>10&&L.every(l=>{const h=l.h||consoleHarness,v=new T.Vector3().fromBufferAttribute(l.mesh.geometry.attributes.position,0);h.localToWorld(v);return v.distanceTo(l.a.obj.localToWorld(new T.Vector3(...l.ap)))<.06+(l.r||0)})};

// Multisim and Interfaces are hidden from visitors (the hidden attribute on their tabs). The checks of their pages turn the
// switch on in this page first (a new page load hides them again).
const showTab=g=>page.evaluate(g=>{document.querySelector(`#nav-groups [data-group="${g}"]`).hidden=false},g);
// The section row (Devices, Real-world simulation, …) and the device row (Distress Node, Relay Tower, Console) are plain buttons.
const section=name=>page.locator('#nav-groups').getByRole('button',{name,exact:true}).click();
const device=name=>page.locator('#node-tabs').getByRole('button',{name,exact:true}).click();
// How many parts each device lists, worked out from the layout data instead of a fixed number: one part per layout row, except
// that rows of one kind share one (BT1-A…C are one cell pack), the standoffs go with the perfboard, and a resistor / capacitor
// zone that the page splits (PASSIVES with no keep) gives way to its resistors and capacitors, one part each (passiveList);
// plus the parts drawn without a layout row of their own, by name, so a rename shows up here.
await page.addInitScript(()=>{
 window.__drawnOnly={node:['Fixed rear enclosure & gasket','ABS front cover & recessed panel','Wall mounting plate & anchors','TRAPPED flip guard','Internal wiring harness'],
  relay:['IP66 junction box','3.2 m tripod (C-stand)','3 m low-loss coax (N ↔ SMA)','Mast clamps and U-bolts','12 V battery lead'],console:['Transceiver case']};
 window.__expectedParts=k=>{const d=LAY.devices[k],all=[...d.parts,...(d.external||[]),...(d.site?.parts||[])],pv=PASSIVES[k],split=pv&&!pv.keep?pv.block:null;
  return new Set(all.filter(p=>p.look!=='standoff'&&p.ref!==split).map(p=>p.ref.replace(/-[A-Z]$/,''))).size+passiveList(k).length+__drawnOnly[k].length};
 window.__partsOk=(k,list)=>list.length===__expectedParts(k)&&__drawnOnly[k].every(n=>list.some(p=>p.name===n))&&passiveList(k).every(s=>list.some(p=>p.name===`${s.ref} ${s.value} · ${s.short}`));
});

await page.goto(baseURL+'#relay');await settle();
await check('the tab bar shows only Devices and Real-world simulation',()=>[...document.querySelectorAll('#nav-groups [data-group]')].filter(b=>b.getClientRects().length).map(b=>b.textContent).join('|')==='Devices|Real-world simulation'&&!Nav.shown('multisim')&&!Nav.shown('interfaces')&&$('.nav-set[data-for="multisim"]').hidden&&$('.nav-set[data-for="interfaces"]').hidden);
await check('relay opens in free cam at the Box viewpoint',()=>activeNode==='relay'&&free&&!glide&&currentVp()==='box'&&$('#orbit').getAttribute('aria-pressed')==='false'&&$('#ar-wrap').hidden&&$('#pan-control').hidden&&__partsOk('relay',activeParts));
await check('relay viewpoints replace the old framing presets',()=>[...document.querySelectorAll('#viewpoints button')].map(b=>b.textContent).join('|')==='Box|Inside the box|Antenna|Battery case|Whole tower'&&!document.querySelector('#relay-focus'));
await check('coax route along the mast fits the 3 m cable',()=>{const m=coax.children[0].geometry.parameters.path.getLength()/7;return m>1.5&&m<=3});
for(const name of ['Box','Inside the box','Antenna','Battery case','Whole tower']){await page.getByRole('button',{name,exact:true}).click();await settle();await check('relay viewpoint lands on the device: '+name,framed)}
await check('Inside the box turned on X-ray',()=>xrT===1);
await snapshot('kalasag-relay-whole-tower');
await page.getByRole('button',{name:'Assembled',exact:true}).click();await page.getByRole('button',{name:'Box',exact:true}).click();await settle();
await page.getByRole('button',{name:'Orbit',exact:true}).click();await settle();
await check('Orbit toggle shows auto-rotate and the mast-height slider',()=>!free&&$('#orbit').getAttribute('aria-pressed')==='true'&&!$('#ar-wrap').hidden&&!$('#pan-control').hidden&&cameraTarget.distanceTo(vpLook)<.1);
const canvas=await page.locator('#cv').boundingBox(),x=canvas.x+canvas.width*.7,y=canvas.y+canvas.height*.5;
const r0=await page.evaluate(()=>rT);await page.mouse.move(x,y);await page.mouse.wheel(0,-150);await page.waitForTimeout(500);const radius=await page.evaluate(()=>rT);
assert(radius<r0,'orbit wheel zooms in');console.log('PASS orbit wheel zooms in');
await page.keyboard.down('Shift');await page.mouse.down();await page.mouse.move(x,y-90,{steps:5});await page.mouse.up();await page.keyboard.up('Shift');
await check('shift drag raises the orbit target while keeping the zoom',r1=>panYT>0&&rT===r1,radius);
const th0=await page.evaluate(()=>thT);await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+60,y+10,{steps:5});await page.mouse.up();await check('mouse orbit',t0=>thT!==t0,th0);
await page.getByRole('button',{name:'Reset view',exact:true}).click();await settle();await check('reset returns to the first viewpoint',()=>currentVp()==='box'&&panYT===0&&!free);
await device('Console');await settle();
await check('a tab switch returns to free cam',()=>free&&$('#orbit').getAttribute('aria-pressed')==='false'&&$('#ar-wrap').hidden&&currentVp()==='desk');
await check('console lists every part of its layout data as a selectable 3D component',()=>activeParts===consoleParts&&__partsOk('console',consoleParts)&&activePick.length>100&&!stage.classList.contains('console-mode'));
const nConsole=await page.evaluate(()=>consoleParts.length);
for(let i=0;i<nConsole;i++){await page.locator('#list button').nth(i).click();await check('console selection '+(i+1),()=>sel&&info.querySelector('h2').textContent===sel.name)}
assert(await page.locator('#ctl').isVisible(),'Hardware inspection controls remain visible');
for(const name of ['Desk','Top','Inside','Antenna']){await page.getByRole('button',{name,exact:true}).click();await settle();await check('console viewpoint lands on the device: '+name,framed)}
await page.getByRole('button',{name:'Desk',exact:true}).click();await settle();
await page.getByRole('button',{name:'X-ray',exact:true}).click();await settle();await check('console X-ray exposes case',()=>consoleLid.children[0].material.opacity<.15);
await snapshot('kalasag-console-xray');
await page.getByRole('button',{name:'Exploded',exact:true}).click();await settle();
await check('console exploded: lid clear to the right, modules lifted, wires attached',()=>consoleLid.position.x>10&&cpEsp.obj.position.z>4&&wiresAttached());
await check('console exploded view is framed',framed);await noOverlap('parts');await noOverlap('side');
await snapshot('kalasag-console-exploded');
await showTab('interfaces');await section('Interfaces');await page.getByRole('button',{name:'Dashboard',exact:true}).click();await page.getByRole('button',{name:'Send test alert'}).click();await page.waitForTimeout(4000);
await check('test incident metadata and automatic acknowledgement',()=>flowState===3&&!dispatchHelp.disabled&&$('#incident-spatial').textContent.includes('304')&&$('#incident-ack').textContent.includes('Acknowledged')&&$('#incident-received').textContent!=='—');
await snapshot('kalasag-dashboard');
await page.getByRole('button',{name:'Dispatch response'}).click();await check('dispatch final state',()=>flowState===4&&dispatchHelp.disabled&&$('#incident-count').textContent==='0'&&$('#incident-dispatch').textContent.startsWith('Dispatched'));
await page.getByRole('button',{name:'Send test alert'}).click();await page.getByRole('button',{name:'Reset',exact:true}).click();await page.waitForTimeout(1600);await check('reset cancels pending timers',()=>flowState===0&&$('#incident-spatial').textContent==='—');
await check('the drawing viewer is closed on the Dashboard',()=>$('#drawing-view').hidden);await section('Devices');await settle();
await page.setViewportSize({width:390,height:844});await device('Relay Tower');await settle();
await page.getByRole('button',{name:'Whole tower',exact:true}).click();await settle();await check('whole tower fits the mobile viewport',framed);
await snapshot('kalasag-relay-mobile');
const cdp=await page.context().newCDPSession(page);const rect=await page.locator('#cv').boundingBox(),ty=rect.y+rect.height*.6;
const touch=async()=>{await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:120,y:ty,id:1},{x:240,y:ty,id:2}]});
 await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:100,y:ty-40,id:1},{x:260,y:ty-40,id:2}]});await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})};
const before=await page.evaluate(()=>fly.pos.toArray());await touch();
await check('two fingers move the free cam on mobile',p0=>free&&fly.pos.distanceTo(new T.Vector3(...p0))>.01&&pts.size===0,before);
await page.getByRole('button',{name:'Orbit',exact:true}).click();await settle();const r2=await page.evaluate(()=>rT);await touch();
await check('two-finger pan and pinch in orbit on mobile',r1=>panYT>0&&rT<r1&&pts.size===0,r2);
await page.locator('#mast-height').fill('4');await page.locator('#mast-height').dispatchEvent('input');await check('height slider reaches the mast top',()=>Math.abs(vpLook.y+panYT-14)<.01);
await page.getByRole('button',{name:'Antenna',exact:true}).click();await settle();await device('Console');await device('Relay Tower');await settle();
await check('each tab keeps its viewpoint, in free cam',()=>currentVp()==='antenna'&&free);
await page.getByRole('button',{name:'Reset view',exact:true}).click();await settle();await page.getByRole('button',{name:'X-ray',exact:true}).click();await settle();
await check('relay dynamic wiring is preserved',wiresAttached);
await page.getByRole('button',{name:'Exploded',exact:true}).click();await settle();
await check('relay exploded: J2 out through the top wall with the coax still on it, wires attached',()=>{const j2=relayRef.J2.obj.localToWorld(new T.Vector3(...coaxJ2));return relayRef.J2.obj.position.y>2&&j2.distanceTo(coaxPts[0])<1e-4&&wiresAttached()});
await noOverlap('parts');
await device('Console');await page.getByRole('button',{name:'3D model',exact:true}).click();await page.getByRole('button',{name:'Exploded',exact:true}).click();await settle();await snapshot('kalasag-console-mobile-exploded');
await showTab('interfaces');await section('Interfaces');await page.getByRole('button',{name:'Dashboard',exact:true}).click();assert(!(await page.locator('aside').isVisible()),'Dashboard uses the full workspace');await section('Devices');await page.getByRole('button',{name:'3D model',exact:true}).click();await page.locator('#list button').nth(0).click();
await device('Distress Node');await settle();await check('distress BOM components and removed additions',()=>{
 const names=parts.map(p=>p.name);
 return __partsOk('node',parts)&&['ESP32-S3 N16R8 board','ICM-20948 9-axis IMU board (Adafruit 4554 or same)','3 dBi 915 MHz whip antenna','SMA bulkhead J2','Power switch SW4','DC jack J1','TP5000 LiFePO4 charger','5 V wall adapter','DS3231 RTC module'].every(n=>names.includes(n))&&
 ['ESP32-C3 SuperMini','PCF8574 I/O expander','Low-gain helical antenna','5 V cable entry','SW-420 vibration sensor','LiFePO4 power-path charger','MCP23017 I/O expander','3.3 V buck-boost regulator','3.3 V power distribution','Clear hinged button cover'].every(n=>!names.includes(n))&&wall.visible&&root.visible;
});
await check('node U1 stands upright with the USB end down; relay and console U1 lie flat',()=>{const s=o=>new T.Box3().setFromObject(o).getSize(new T.Vector3());const n=s(byName('ESP32-S3 N16R8 board').obj),r=s(relayController.obj),c=s(cpEsp.obj);return n.y>n.x*2&&r.x>r.y*2&&c.x>c.z*2&&N.P(N.get('U1').terminals.USB)[1]<N.c('U1')[1]});
await check('spec strings name only GPIOs that the Rev C nets use',()=>[[parts,N],[relayParts,RB],[consoleParts,CN]].every(([ps,f])=>{const used=new Set(f.d.nets.flatMap(n=>n.links.flat()).filter(s=>typeof s==='string'&&/\.GPIO\d+$/.test(s)).map(s=>s.split('.GPIO')[1]));return ps.every(p=>[...p.spec.matchAll(/GPIO(\d+)/g)].every(m=>used.has(m[1])))}));
await check('every part with a register row links to the parts register',()=>{const ps=[...parts,...relayParts,...consoleParts].filter(p=>p.reg);return ps.length>0&&ps.every(p=>regBlock(p).querySelector(`a[href="${registerCSV}"]`))});
await check('three full-size backup cells are displayed',()=>{const p=byName('IFR18650 LiFePO4 backup cells');let cells=0;p.obj.traverse(o=>{if(o.isMesh&&o.geometry.type==='CylinderGeometry'&&o.geometry.parameters.height===6.5)cells++});return cells===3&&p.spec.includes('1S3P')});
const legend=await page.locator('#light-legend').innerHTML();
await page.waitForTimeout(4500);
assert.equal(await page.locator('#light-legend').innerHTML(),legend);
await check('legend labels remain visible and RGB LED stays unlit',()=>!$('#light-legend').hidden&&$('#light-legend').children.length===5&&rgb.m.emissiveIntensity===0&&rgb.m.color.getHex()===0xc6d2d8);
await check('only blinking legend states animate',()=>[...document.querySelectorAll('#light-legend i')].every((dot,i)=>getComputedStyle(dot).animationName===(i<2?'legend-blink':'none')));
await page.emulateMedia({reducedMotion:'reduce'});
await check('legend respects reduced motion',()=>[...document.querySelectorAll('#light-legend i')].every(dot=>getComputedStyle(dot).animationName==='none'&&getComputedStyle(dot,'::after').animationName==='none'));
await page.emulateMedia({reducedMotion:'no-preference'});
await check('all three RTC boards include EEPROM geometry',()=>[nodeRtc,relayRtc.obj,cpRtc.obj].every(g=>{let count=0;g.traverse(o=>{if(o.isMesh&&o.material.map)count++});return count>=6}));
for(const name of ['Front','Top','Inside','Left','Back']){await page.getByRole('button',{name,exact:true}).click();await settle();await check('node viewpoint lands on the device: '+name,framed)}
await check('the wall fades from the Back viewpoint',()=>wall.material.transparent&&wall.material.opacity<.5);
await page.getByRole('button',{name:'Front',exact:true}).click();await page.getByRole('button',{name:'Exploded',exact:true}).click();await settle();
await check('distress exploded wires remain attached to existing components',wiresAttached);
await check('no two wires overlap: every wire found a clear route',()=>routeStats.calls>0&&routeStats.fallbacks===0);
await check('distress exploded layers step toward the lid and the lid moves clear',()=>{const z=ref=>N.ex.of(ref)[2];return z('TP5000')<z('BT1-A')&&z('BT1-A')<z('PCB1')&&z('PCB1')<z('U1')&&N.ex.lid[0]>N.d.box.outside[0]&&cover.position.x>15});
await check('distress exploded view is framed',framed);await noOverlap('parts');await noOverlap('side');
await snapshot('kalasag-distress-exploded');
await page.getByRole('button',{name:'X-ray',exact:true}).click();await settle();
await check('three cells fit between the mobile legend and controls',()=>{
 cam.updateMatrixWorld();const b=new T.Box3().setFromObject(byName('IFR18650 LiFePO4 backup cells').obj),rect=stage.getBoundingClientRect();
 for(const x of [b.min.x,b.max.x])for(const y of [b.min.y,b.max.y])for(const z of [b.min.z,b.max.z]){const v=new T.Vector3(x,y,z).project(cam),py=rect.top+(-v.y*.5+.5)*rect.height;if(Math.abs(v.x)>1||py<$('.ttl').getBoundingClientRect().bottom||py>$('#ctl').getBoundingClientRect().top)return false}return true;
});
await snapshot('kalasag-distress-bom-xray');
await check('relay battery sits outside the mast box',()=>relayParts.some(p=>p.name==='Battery case at the tripod foot')&&relayParts.find(p=>p.name==='12 V 7 Ah battery').obj.parent===relayRoot&&relayParts.find(p=>p.name==='Inline 3 A fuse F1'));
await check('every register-backed part shows its register row',()=>[...parts,...relayParts,...consoleParts].filter(p=>p.reg).length>=50);
await page.setViewportSize({width:1440,height:1000});
for(const tab of ['Distress Node','Relay Tower','Console']){await device(tab);await page.getByRole('button',{name:'True scale',exact:true}).click();await settle();
 await check('a view switch returns to free cam: '+tab,()=>measuredOn()&&free);
 await check('measured part labels list their wires: '+tab,()=>measuredOn()&&activeParts.some(p=>(p.chips||[]).some(c=>/GPIO\d+ →/.test(c.textContent))));
 await page.locator('#m-dims').click();await page.locator('#m-dims').click();
 await check('the Dimensions toggle returns to its state: '+tab,()=>$('#m-dims').checked);
 for(const b of await page.locator('#viewpoints button').all()){await b.click();await settle();await check('measured viewpoint lands on the device: '+tab+' '+await b.textContent(),framed)}
 await page.locator('#viewpoints button').first().click();await page.getByRole('button',{name:'Exploded',exact:true}).click();await settle();
 await check('measured parts use the packed exploded offsets: '+tab,()=>activeParts.some(p=>p.offset&&p.offset.length()>1)&&activeParts.every(p=>!p.offset||p.obj.position.distanceTo(p.offset)<.01));await noOverlap('parts');
 await page.getByRole('button',{name:'3D model',exact:true}).click()}
await device('Distress Node');await page.getByRole('button',{name:'True scale',exact:true}).click();await page.waitForTimeout(500);
await check('same-kind parts share one label',()=>activeParts.some(p=>p.members&&p.members.length===4)&&activeParts.some(p=>p.members&&p.members.length===3));
await page.locator('#lbm').selectOption('side');await page.waitForTimeout(400);
await check('side labels sit at the edges with leader lines',()=>activeParts.filter(p=>p.tag.style.display!=='none').length>10&&$('#leaders path').getAttribute('d').length>100);
await page.locator('#lbm').selectOption('hover');await page.mouse.move(1,1);await page.waitForTimeout(300);
await check('hover mode hides labels until a part is pointed at',()=>activeParts.every(p=>p.tag.style.display==='none'||p===sel));
for(const [doc,kind] of [['Schematic','schematic'],['Layout','layout']]){await page.getByRole('button',{name:doc,exact:true}).click();
  await page.waitForFunction(k=>{const i=document.querySelector('#drawing-view img'),s=i&&i.getAttribute('src')||'';return i.complete&&i.naturalWidth>100&&!document.querySelector('#drawing-view .dv-stage').hidden&&(k==='schematic')===s.includes('-schematic-')},kind);
  await check(`${doc} opens as a page with every ${kind} page tab`,k=>!$('#drawing-view').hidden&&$('#drawing-view').classList.contains('docked')&&$('#drawing-view .dv-pages').children.length===KALASAG_DRAWINGS.devices.node[k].length&&location.hash===`#/devices/distress/${k}`,kind)}
await page.locator('#drawing-view .dv-pages button').nth(1).click();await check('a page tab updates the route',()=>location.hash==='#/devices/distress/layout/2');
await device('Relay Tower');await check('the view stays picked across devices',()=>activeNode==='relay'&&location.hash==='#/devices/relay/layout'&&!$('#drawing-view').hidden);
await page.goBack();await check('Back returns to the previous route',()=>location.hash==='#/devices/distress/layout/2'&&activeNode==='distress');await page.goForward();await check('Forward works',()=>location.hash==='#/devices/relay/layout');
await snapshot('kalasag-layout-page');
// Current flow: each device as a 2D wiring drawing with dots, the currents simulated from the datasheets and the power budget.
const drawnAll=k=>new Set([...document.querySelectorAll('#cf-view g.wire')].map(g=>g.dataset.w.replace('−',''))).size===wireModel(k).wires.length;
await page.getByRole('button',{name:'Current flow',exact:true}).click();
await check('Current flow opens as a page with every relay wire drawn',k=>CurrentFlow.shown&&location.hash==='#/devices/relay/current'&&$('#app').classList.contains('page-full')&&drawnAll(k),'relay');
await check('the page says the currents are simulated, not measured',()=>$('#cf-view .cf-sim').textContent==='Simulation from datasheets'&&$('#cf-view .cf-sim').title.includes('not from measurements'));
await check('Kirchhoff, power balance and the expected values hold in all 112 states of the three devices',()=>{const c=CurrentFlow.checks();return c.ok&&c.runs===112&&c.expected.length===30&&c.expected.every(x=>x.ok)});
await check('key values: node transmit 167.694 mA, relay divider 100 µA, console buzzer 29 mA',()=>Math.abs(CurrentFlow.solve('node',{power:'cut',act:'tx',v:3.2,button:'SW2',led:'R'}).load*1e3-167.694)<1e-3
  &&Math.abs(CurrentFlow.solve('relay',{act:'listen',v:12}).items.find(i=>i.part==='R1').I*1e6-100)<.1&&Math.abs(CurrentFlow.solve('console',{act:'buzz',v:5}).items.find(i=>i.src==='buz').I*1e3-29.09)<.01);
await page.locator('#cf-view .cf-seg button',{hasText:'Transmitting'}).click();
await check('a state switch updates the totals and the dots',()=>$('#cf-view .cf-big').textContent.includes('104.267 mA')&&document.querySelectorAll('#cf-view path[stroke="#ffd21f"]').length>20);
await device('Console');
await check('the view stays picked across devices: console current flow',k=>location.hash==='#/devices/console/current'&&CurrentFlow.state().key==='console'&&drawnAll(k),'console');
await page.locator('#cf-view .cf-seg button',{hasText:'Listening'}).click();
const wp=await page.evaluate(()=>{const p=document.querySelector('#cf-view g.wire[data-w="w15"] path.wire-hit'),q=p.getPointAtLength(p.getTotalLength()*.2),m=p.getScreenCTM();return[m.a*q.x+m.c*q.y+m.e,m.b*q.x+m.d*q.y+m.f]});
await page.mouse.click(wp[0],wp[1]);
await check('clicking a wire shows its current, voltage and source',()=>{const t=$('#cf-view .cf-side').innerText;return t.includes('U1 3V3 — U2 VCC')&&t.includes('10.00 mA · 3.300 V')&&t.includes('Kirchhoff')});
await device('Distress Node');
await check('the node drawing has every wire, the adapter lead as two cores',k=>drawnAll(k)&&document.querySelectorAll('#cf-view g.wire').length===wireModel(k).wires.length+1,'node');
await snapshot('kalasag-current-flow');
await page.getByRole('button',{name:'3D model',exact:true}).click();await check('leaving Current flow hides it',()=>!CurrentFlow.shown&&location.hash==='#/devices/distress/3d');
await showTab('multisim');await section('Multisim');await check('Multisim opens sub-circuit 1 as a page',()=>location.hash==='#/multisim/1'&&!$('#drawing-view .dv-doc').hidden&&$('#drawing-view .dv-doc h3').textContent.startsWith('Sub-circuit 1')&&$('#app').classList.contains('page-full'));
await page.locator('.nav-set[data-for="multisim"] button').nth(2).click();await check('the second row picks the sub-circuit',()=>location.hash==='#/multisim/3'&&$('#drawing-view .dv-doc h3').textContent.startsWith('Sub-circuit 3'));
for(const route of ['#/devices/console/schematic/2','#/devices/relay/current','#/simulation/control','#relay']){await page.goto(baseURL+route);await settle();
 await check('route opens directly: '+route,r=>{const want=r==='#relay'?'#/devices/relay/3d':r;return location.hash===want&&(r.includes('dashboard')?stage.classList.contains('console-mode'):r.includes('simulation')?Site.on:r.includes('current')?CurrentFlow.shown:!CurrentFlow.shown)},route)}
// A hidden section's address opens Devices: on a new page load the first device's 3D model; typed in the address bar or from
// the simulation's links, Devices where it was last. Data flow no longer points to the Survivor UI.
for(const route of ['#/multisim/5','#/interfaces/dashboard']){await page.goto('about:blank');await page.goto(baseURL+route);await settle();
 await check('a hidden section\'s address opens Devices: '+route,()=>location.hash==='#/devices/distress/3d'&&$('#nav-groups [data-group="devices"]').getAttribute('aria-current')==='page'&&[...document.querySelectorAll('#nav-sub .nav-set')].every(s=>s.hidden===(s.dataset.for!=='devices'))&&!stage.classList.contains('console-mode')&&!$('#app').classList.contains('page-full')&&$('#drawing-view').hidden&&$('#survivor-ui').hidden)}
await page.goto(baseURL+'#/devices/relay/schematic');await settle();
for(const route of ['#/multisim/1','#/interfaces/survivor']){await page.evaluate(r=>{location.hash=r},route);await page.waitForTimeout(300);
 await check('typed in, a hidden section\'s address keeps the device and view: '+route,()=>location.hash==='#/devices/relay/schematic'&&activeNode==='relay'&&!$('#drawing-view').hidden&&!$('#app').classList.contains('page-full')&&$('#survivor-ui').hidden)}
await page.evaluate(()=>Nav.go('#/interfaces/dashboard'));await check('the simulation\'s Dashboard link keeps Devices too',()=>location.hash==='#/devices/relay/schematic'&&!stage.classList.contains('console-mode'));
await page.evaluate(()=>{location.hash='#/simulation/dataflow'});await page.waitForFunction(()=>/No alert sent yet/.test(document.querySelector('#site-flow')?.textContent||''),{},{timeout:30000});
await check('Data flow does not point to the hidden Survivor UI',()=>!$('#site-flow').hidden&&/No alert sent yet\. Press Play \(Simulation control\)\.$/.test([...document.querySelectorAll('#site-flow p.sub')].map(p=>p.textContent).find(t=>/No alert/.test(t))||'')&&!/Interfaces/.test($('#site-flow').textContent));
// Real-world simulation on the illustrative map: the map, pointing labels, the Auto relay rule, a full run, a lost packet and retry, the relay
// network, Data flow and the Survivor UI.
const tab=k=>page.locator(`#site-panel .sp-tabs [data-tab="${k}"]`).click();
const pick=(sel,v)=>page.evaluate(([s,v])=>{const e=document.querySelector('#site-panel '+s);e.value=v;e.dispatchEvent(new Event('change',{bubbles:true}))},[sel,v]);
await page.goto(baseURL+'?map=illustrative#/simulation/placement');await settle();
await check('the map shows four settings, five relay spots, the hall and its illustrative note',()=>Site.on&&Site.places().join()==='A,B,C,D'&&document.querySelectorAll('.site-label.spot').length===5&&document.querySelectorAll('.site-label.area').length>=10&&/not a survey of Barangay 175/.test($('#site-scene-note').textContent)&&Site.relaySpot().key==='P1');
await check('a 1.63 m (5 ft 4 in) person stands by every tower that is up, on the same roof',()=>{let n=0,ok=true;scene.traverse(o=>{const p=o.userData.person;if(!p)return;n++;const b=new T.Box3().setFromObject(p);ok=ok&&p.visible===o.visible&&Math.abs(b.max.y-b.min.y-16.3)<.5&&Math.abs(b.min.y-o.position.y)<.5});return n===5&&ok});
await check('five tabs: Scenario (Simulation control only), Nodes & towers, Radio, Heatmap, View',()=>[...document.querySelectorAll('#site-panel .sp-tabs button')].map(b=>b.textContent).join()==='Scenario,Nodes & towers,Radio,Heatmap,View');
await check('the Go to row replaces the device viewpoints',()=>[...document.querySelectorAll('#site-goto button')].map(b=>b.textContent).join()==='Whole site,Barangay hall,NHA blocks,Nodes ▾,Towers ▾');
await check('the map is instanced: few draw calls at the whole site',()=>renderer.info.render.calls<300);
await check('no switch for estimated houses on the illustrative map',()=>!document.querySelector('#site-panel [data-set="houses"]'));
await check('labels point at their objects with leader lines by default',()=>Site.state.labels==='point'&&$('#site-labels path').getAttribute('d').length>100);
await tab('view');await page.locator('#site-panel [data-set="labels"]').selectOption('over');await page.waitForTimeout(200);
await check('Over it centres the labels without lines, and the choice is remembered',()=>$('#site-labels path').getAttribute('d')===''&&localStorage.getItem('kalasag-site-labels')==='over');
await page.locator('#site-panel [data-set="labels"]').selectOption('off');await page.waitForTimeout(200);await check('Labels off hides them',()=>$('#site-labels').hidden);
await page.locator('#site-panel [data-set="labels"]').selectOption('point');
await page.evaluate(()=>{const d=Site.links().A.d;const e=document.querySelector('#site-panel [data-house="A"]');e.value='back';e.dispatchEvent(new Event('change',{bubbles:true}));window.__moved=Site.links().A.d!==d});await check('a house spot switch moves its node',()=>window.__moved);
await tab('nodes');for(const [k,want] of [['P1','P2'],['P2','H'],['H','E']]){await page.locator(`#site-panel [data-access="${k}"]`).uncheck();await check(`Auto moves the relay to ${want} when ${k} is not accessible`,w=>Site.relaySpot().key===w,want)}
for(const k of ['P1','P2','H'])await page.locator(`#site-panel [data-access="${k}"]`).check();
await page.getByRole('button',{name:'Simulation control',exact:true}).click();await page.locator('#site-panel [data-act="play"]').click();
await page.evaluate(()=>{let n=0;while(Site.state.playing&&n++<400)Site.update(.25)});
await check('a full run reaches green',()=>Site.state.result==='done'&&Site.state.nodes.B.led==='green'&&Site.state.alerts.B.hops.every(h=>h.state==='ack')&&Site.state.alerts.B.kind==='Confirmed');
await check('the other awake nodes send AUTO and the operator takes the confirmed TRAPPED first',()=>['A','C','D'].every(k=>Site.state.alerts[k]?.kind==='AUTO')&&Site.state.log.findIndex(([,x])=>/^Operator: TRAPPED, confirmed/.test(x))<Site.state.log.findIndex(([,x])=>/^Operator: AUTO/.test(x)));
await page.evaluate(()=>{const e=document.querySelector('#site-panel [data-set="button"]');e.value='SAFE';e.dispatchEvent(new Event('change',{bubbles:true}));Site.reset();Site.play();let n=0;while(Site.state.playing&&n++<600)Site.update(.25);e.value='TRAPPED';e.dispatchEvent(new Event('change',{bubbles:true}))});
await check('SAFE is logged and no team is sent (proposed rule)',()=>Site.state.alerts.B.kind==='SAFE'&&Site.state.alerts.B.end==='logged'&&Site.state.alerts.B.hops.at(-1).state==='pending');
await page.evaluate(()=>{const e=document.querySelector('#site-panel [data-set="intensity"]');e.value='IV';e.dispatchEvent(new Event('change',{bubbles:true}));Site.reset();Site.play();let n=0;while(Site.state.playing&&n++<600)Site.update(.25);e.value='VII';e.dispatchEvent(new Event('change',{bubbles:true}))});
await check('a press with no shaking felt is Unverified, checked, then answered',()=>Site.state.alerts.B.kind==='Unverified'&&Site.state.log.some(([,x])=>/checks first/.test(x))&&Site.state.nodes.B.led==='green');
await page.evaluate(()=>{const p=document.querySelector('#site-panel [data-preset="worst"]');window.__m=Site.links().C.margin;p.click();window.__w=[Site.relaySpot().key,Site.links().C.margin];document.querySelector('#site-panel [data-preset="nominal"]').click()});
await check('the Worst case preset leaves one tower, at E, and cuts the margins; Nominal brings the network back',()=>window.__w[0]==='E'&&window.__w[1]<window.__m-20&&Site.relaySpot().key==='P1'&&Site.state.net==='network');
await pick('[data-set="relayPick"]','E');await pick('[data-set="house"]','C');await page.locator('#site-panel [data-act="reset"]').click();await page.locator('#site-panel [data-act="play"]').click();
await page.evaluate(()=>{let n=0;while(Site.state.playing&&n++<600)Site.update(.25)});
await check('one tower at E: the ground link to the console is below 0 dB, so frames are lost, retried and stored for another round',()=>Site.link('E','console').margin<0&&Site.state.log.some(([,x])=>/lost/.test(x))&&Site.state.log.some(([,x])=>/retry/.test(x))&&Site.state.log.some(([,x])=>/tries again in 15 s/.test(x)));
await check('the same seed gives the same run',()=>{const a=Site.state.log.map(([t,x])=>t+x).join('|');Site.reset();Site.play();let n=0;while(Site.state.playing&&n++<600)Site.update(.25);return Site.state.log.map(([t,x])=>t+x).join('|')===a});
await page.getByRole('button',{name:'Data flow',exact:true}).click();await page.waitForTimeout(400);
await check('Data flow shows the hops, the packet and the log in step with the run',()=>!$('#site-flow').hidden&&$('#site-flow').querySelectorAll('.badge-st').length===Site.state.alerts[Site.state.focus].hops.length&&$('#site-flow .badge-st').classList.contains(Site.state.alerts[Site.state.focus].hops[0].state)&&$('#site-flow li').length>5&&$('#site-flow .chips button').length===Object.keys(Site.state.alerts).length);
await snapshot('kalasag-data-flow');
await pick('[data-set="relayPick"]','auto');await page.locator('#site-panel [data-act="reset"]').click();
await showTab('interfaces');await section('Interfaces');await page.getByRole('button',{name:'Survivor UI',exact:true}).click();await page.locator('#sv-house').selectOption('A');
await page.locator('#survivor-ui [data-btn="NEED HELP"]').focus();await page.keyboard.down(' ');await page.waitForTimeout(3300);await page.keyboard.up(' ');
await check('a 3 s hold on the Survivor UI sends from that house and runs the rest',()=>Site.state.alerts.A?.button==='NEED HELP'&&Site.state.nodes.A.led!=='off'&&Site.state.playing);
await page.evaluate(()=>{let n=0;while(Site.state.playing&&n++<400)Site.update(.25)});await page.waitForTimeout(300);
await check('the Survivor UI LED follows the run to green',()=>$('#sv-rgb').classList.contains('green'));
await check('TRAPPED needs the guard lifted',()=>$('#survivor-ui [data-btn="TRAPPED"]').disabled);
await snapshot('kalasag-survivor-ui');
await page.goto(baseURL+'?map=illustrative#/simulation/control');await settle();await tab('nodes');
await page.locator('#site-panel [data-net="network"]').click();await page.locator('#site-panel [data-act="reset"]').click();await page.locator('#site-panel [data-act="play"]').click();
await page.evaluate(()=>{let n=0;while(Site.state.playing&&n++<800)Site.update(.25)});
await check('Network: the alert goes tower to tower, and the ACKs and help come back along the route',()=>Site.state.result==='done'&&Site.state.alerts.B.route.length>1&&Site.state.alerts.B.hops.every(h=>h.state==='ack')&&Site.state.log.some(([,x])=>/receives the House B alert from relay/.test(x))&&Site.state.log.some(([,x])=>/has the help message for House B and passes it on/.test(x)));
await page.locator('#site-panel [data-net="one"]').click();await check('As built: 1 tower sends every node straight through P1 to the console',()=>Object.values(Site.route().node).every(r=>r.path.length===3&&r.path[1]==='P1'));
await page.locator('#site-panel [data-net="network"]').click();await page.locator('#site-panel [data-access="M"]').uncheck();
await check('blocking a spot reroutes around it',()=>Object.values(Site.route().node).every(r=>!r.path.includes('M')));
await page.locator('#site-panel [data-access="M"]').check();
await pick('[data-floor="D"]','1');await page.evaluate(()=>{window.__f1=Site.links().D.margin});await pick('[data-floor="D"]','5');
await check('D on Floor 5 has more margin than on Floor 1',()=>Site.links().D.margin>window.__f1);
await tab('view');await page.locator('#site-panel [data-act="demo"]').click();await check('Reset demo brings back the defaults',()=>Site.state.net==='network'&&Site.state.house==='B'&&Site.state.floors.D===3&&Object.values(Site.state.nodeOn).every(Boolean)&&!Site.state.started&&!free);
// The Barangay 175 map: the default, its nodes and spots, the ground, a full run, and the switch.
await page.goto(baseURL+'?map=brgy175#/simulation/control');await settle();
await check('Barangay 175: ten nodes (five in the NHA), four relay spots (E held back), the boundary, 11,331 outlines, 6,948 detected houses and the NHA traced again',()=>Site.map.id==='brgy175'&&Site.places().join()==='N,N2,N3,N4,N5,A,B,C,O1,O2'&&document.querySelectorAll('.site-label.spot').length===4&&Site.map.buildings.length===18314&&Site.map.buildings.filter(b=>b.found).length===6948&&Site.map.buildings.filter(b=>b.traced).length===35&&Site.map.fill.length===1228&&Site.map.boundary.length>100&&['OpenStreetMap','Overture','Meta/WRI','Google Open Buildings','Esri, Vantor'].every(x=>$('.mm-credit').textContent.includes(x)));
await check('few enough draw calls for the whole barangay',()=>renderer.info.render.calls<600);
await check('colour-coded labels with their pictures: ten nodes, four relay spots, the console; links as signal bars',()=>document.querySelectorAll('.site-label.node .ic').length===10&&document.querySelectorAll('.site-label.spot .ic').length===4&&!!document.querySelector('.site-label.console .ic')&&[...document.querySelectorAll('.site-label.link')].every(e=>e.querySelectorAll('.ic path').length===3)&&[...document.querySelectorAll('#site-labels>svg path')].map(p=>p.getAttribute('class')||'').join()==='node,relay,console,');
await check('a 1.63 m (5 ft 4 in) person stands by every tower that is up, on the same roof',()=>{let n=0,ok=true;scene.traverse(o=>{const p=o.userData.person;if(!p)return;n++;const b=new T.Box3().setFromObject(p);ok=ok&&p.visible===o.visible&&Math.abs(b.max.y-b.min.y-16.3)<.5&&Math.abs(b.min.y-o.position.y)<.5});return n===4&&ok});
await check('the water runs downhill along every mapped creek (culverts are not cut)',()=>Site.map.water.filter(w=>w.kind!=='culvert').every(w=>{let last=Infinity;for(let i=1;i<w.pts.length;i++){const [a,b]=w.pts[i-1],[c,d]=w.pts[i],n=Math.ceil(Math.hypot(c-a,d-b));for(let k=0;k<=n;k++){const y=Site.map.groundY(a+(c-a)*k/n,b+(d-b)*k/n);if(y>last+.02)return false;last=Math.min(last,y)}}return true}));
await check('every house\'s foundation reaches the ground at its corners, and the beds are cut up to about 3.4 m under the banks',()=>{const G=Site.map.terrain;let deep=0;for(const w of Site.map.water)if(w.kind!=='culvert')for(const [x,z] of w.pts)deep=Math.max(deep,G.bank(x,z)-G.at(x,z));const foot=b=>{const c=Math.cos(b.rot||0),n=Math.sin(b.rot||0);return [[-.5,-.5],[.5,-.5],[-.5,.5],[.5,.5]].every(([p,q])=>b.base-(b.foot||0)<=G.at(b.x+p*b.w*c+q*b.d*n,b.z-p*b.w*n+q*b.d*c)+.02)};return Site.map.buildings.every(foot)&&deep>2&&deep<3.6});
await check('its Go to row',()=>[...document.querySelectorAll('#site-goto button')].map(b=>b.textContent).join()==='Whole barangay,Barangay hall,Console desk,NHA,Nodes ▾,Towers ▾');
await check('the hall stands at the south-east corner of Camia × Doña Aurora, the NHA about 1 km west and lower',()=>{const h=Site.map.hall,n=Site.map.places[0].block;return h.x>5&&h.x<30&&h.z>15&&h.z<45&&Math.hypot(n.x-h.x,n.z-h.z)>900&&Math.hypot(n.x-h.x,n.z-h.z)<1150&&n.base<h.base-10});
await check('the whole barangay shows one label for the five NHA nodes',()=>Site.labelGroups().map(g=>g.name+g.keys.length+g.grouped).join()==='NHA5true'&&[...document.querySelectorAll('.site-label.group')].some(e=>e.style.visibility==='visible'&&e.textContent==='NHA · 5 nodes'));
await check('free cam stays above the ground',()=>{setFree(true);fly.pos.set(-9000,-5000,2000);flyStep(0);const ok=cam.position.y>=Site.floor(cam.position.x,cam.position.z)+2.9;setFree(false);return ok});
await page.evaluate(()=>{Site.reset();Site.play();let n=0;while(Site.state.playing&&n++<800)Site.update(.25)});
await check('the NHA alert reaches green through P1 and R, O1 through H, P1 and R',()=>['N','N2','N3','N4','N5','A','B','C','O1'].every(k=>Site.state.nodes[k].led==='green')&&Site.state.alerts.N.route.join()==='P1,R'&&Site.state.alerts.O1.route.join()==='H,P1,R');
await check('the margins as in the README',()=>{const want={N:47.54,N2:53.22,N3:49.99,N4:51.46,N5:34.26,A:39.49,B:20.66,C:39.19,O1:6.89,O2:-3.76,P1:62.86,M:72.32,H:67.35,R:67.38},L=Site.links();return Object.entries(want).every(([k,v])=>Math.abs(L[k].margin-v)<.02)});
// Move towers: a moved tower stands on the ground or a roof, the links follow after the short wait, and a drop near its
// first spot puts it back exactly (the README margins again).
await page.evaluate(async()=>{const P1=Site.map.relays.find(s=>s.key==='P1'),E=Site.map.relays.find(s=>s.key==='E'),home=[...P1.at];window.__mv={before:Site.link('P1','R').margin};Site.moveTower('P1',E.at[0],E.at[1]);window.__mv.pending=Site.movePending;await new Promise(r=>setTimeout(r,600));window.__mv.ground=Site.endOf('P1').h<6;window.__mv.after=Site.link('P1','R').margin;window.__mv.settled=!Site.movePending;Site.moveTower('P1',home[0]+1,home[1]+1);await new Promise(r=>setTimeout(r,600));window.__mv.back=Site.link('P1','R').margin});
await check('a dragged tower waits, then stands on the ground at E with a weaker link to R, and snaps back onto its spot',()=>{const m=window.__mv;return m.pending&&m.settled&&m.ground&&m.after<m.before-10&&Math.abs(m.back-62.86)<.02});
// Add a tower: T1 joins the routes, Homes covered counts with the heatmap off, Remove takes it away again.
await page.evaluate(async()=>{const E=Site.map.relays.find(s=>s.key==='E');const k=Site.addTower(E.at[0],E.at[1]);await new Promise(r=>setTimeout(r,600));window.__add={k,in:Site.route().towers.includes(k),row:!!document.querySelector('#site-panel tr[data-row="relay:'+k+'"]'),count:Site.heat&&Site.heat.busy>0||!!Site.heat?.coverage};Site.removeTower(k);await new Promise(r=>setTimeout(r,100));window.__add.gone=!Site.route().towers.includes(k)&&!document.querySelector('#site-panel tr[data-row="relay:'+k+'"]')&&!Site.added.length});
await check('Add a tower puts T1 in the network and its row, counts homes with the heatmap off, and Remove takes it away',()=>{const a=window.__add;return a.k==='T1'&&a.in&&a.row&&a.count&&a.gone});
await check('Barangay 175 has the barangay\'s shape: nothing outside the boundary takes a tower',()=>{const B=Site.map.bounds;return !!Site.map.inside&&!Site.map.inside(B.x0+5,B.z0+5)&&Site.addTower(B.x0+5,B.z0+5)===null&&!Site.added.length});
await check('the see-through map turns on and off and keeps the links',()=>{const L=Site.links().P1.margin;Site.setLook('grid');const on=Site.look==='grid';Site.setLook('solid');return on&&Site.look==='solid'&&Site.links().P1.margin===L});
await page.evaluate(async()=>{const E=Site.map.relays.find(s=>s.key==='E');Site.moveTower('P1',E.at[0],E.at[1]);await new Promise(r=>setTimeout(r,600));const q=s=>document.querySelector('#site-panel '+s).textContent;window.__t=[q('tr[data-row="relay:P1"] th small'),q('[data-set="relayPick"] option[value="P1"]'),q('[data-heat="src"] optgroup[label="One relay tower"] option[value="P1"]')];Site.resetSpots();window.__t.push(q('tr[data-row="relay:P1"] th small'))});
await check('a moved tower\'s row and both tower lists say where it stands, and go back with it',()=>window.__t[0]==='moved, on the ground'&&window.__t.slice(1,3).every(t=>t.includes('moved, on the ground'))&&window.__t[3]===Site.map.relays.find(s=>s.key==='P1').where);
await check('O2 is the weakest node: below 0 dB to P1',()=>Site.link('O2','P1').margin<0&&Site.places().every(k=>k==='O2'||Site.links()[k].margin>Site.links().O2.margin));
await check('the canopy: over 30,000 trees, and a path through them loses more than a clear one',()=>Site.map.trees.length>30000&&Site.map.obstacles([-690,-4,400],[-690,-4,620]).fol>20);
await snapshot('kalasag-brgy175');
// Move towers with the real pointer (WEB-02, WEB-05): a 2 px wiggle on a tower is still a click; a drag keeps the grabbed
// point under the pointer; the drop puts the tower on what its foot is seen over, at the same place on the screen.
await page.locator('#site-goto button',{hasText:/^NHA$/}).click();await settle();
const scr=(x,y,z)=>{const v=new T.Vector3(x*10,y*10,z*10).project(cam),r=cv.getBoundingClientRect();return[r.left+(v.x+1)/2*r.width,r.top+(1-v.y)/2*r.height]};
const grab=await page.evaluate(scrSrc=>{const scr=eval(scrSrc);Site.resetSpots();Site.setMoveMode(true);const s=Site.spotAt('P1');for(const dy of [5,2,.45]){const p=scr(s.at[0],s.g+s.y+dy,s.at[1]);if(document.elementFromPoint(...p)===cv)return{p,dy,s}}return null},scr.toString());
assert(grab,'a part of tower P1 shows on the canvas in the NHA view');
await page.mouse.move(...grab.p);await page.mouse.down();await page.mouse.move(grab.p[0]+2,grab.p[1]);
await check('move towers: a 2 px wiggle on a tower does not move it',g=>{const s=Site.spotAt('P1');return s.at[0]===g.s.at[0]&&s.at[1]===g.s.at[1]},grab);
const to=[grab.p[0]+60,grab.p[1]+30];await page.mouse.move(...to,{steps:8});
const carried=await page.evaluate(([g,scrSrc])=>{const scr=eval(scrSrc),s=Site.spotAt('P1');return{at:s.at,grabbed:scr(s.at[0],g.s.g+g.s.y+g.dy,s.at[1]),foot:scr(s.at[0],s.g+s.y,s.at[1])}},[grab,scr.toString()]);
await check('move towers: the grabbed point stays under the pointer (no jump)',([c,to])=>Math.hypot(c.grabbed[0]-to[0],c.grabbed[1]-to[1])<2,[carried,to]);
await page.mouse.up();await page.waitForTimeout(600);
await check('move towers: the drop lands on the roof or ground under the foot as seen, and the foot stays put on the screen',([c,scrSrc])=>{const scr=eval(scrSrc),s=Site.spotAt('P1'),b=Site.buildingAt(s.at[0],s.at[1]),f=scr(s.at[0],s.g+s.y,s.at[1]);return !Site.movePending&&(b?s.y===b.H:s.y===0)&&Math.hypot(f[0]-c.foot[0],f[1]-c.foot[1])<2},[carried,scr.toString()]);
await page.evaluate(()=>{Site.resetSpots();Site.setMoveMode(false)});
// Estimated houses: look only by default; off hides them; count puts them in the radio (they change no link).
await check('estimated houses: shown by default, not in the radio',()=>Site.map.houses==='show'&&scene.getObjectByName('estimated-houses').visible);
await tab('view');for(const h of ['off','count','show']){await page.evaluate(()=>{window.__l=JSON.stringify(Object.entries(Site.links()).map(([k,l])=>[k,l.margin.toFixed(6)]))});await pick('[data-set="houses"]',h);await check('estimated houses: '+h,h=>Site.map.houses===h&&scene.getObjectByName('estimated-houses').visible===(h!=='off')&&JSON.stringify(Object.entries(Site.links()).map(([k,l])=>[k,l.margin.toFixed(6)]))===window.__l,h)}
// The signal heatmap.
const traced=()=>page.waitForFunction(()=>Site.heat&&Site.heat.busy===0&&Site.heat.coverage?.done===Site.heat.homes,{},{timeout:240000});
await tab('heat');await page.locator('#site-panel [data-heat-show="paint"]').click();await traced();
await check('Painted: the legend shows, and the homes are counted (about 74, 21 and 6 %)',()=>{const c=Site.heat.coverage;return !$('.mm-heat').hidden&&c.of===11882&&Math.abs(c.counts[0]/c.of-.735)<.01&&Math.abs(c.counts[1]/c.of-.208)<.01&&Math.abs(c.counts[2]/c.of-.057)<.01});
await check('at each node\'s antenna the heatmap gives the weaker direction of its link',()=>{const h0=Site.state.heat.h.node,ok=Site.places().every(k=>{const e=Site.endOf(k),t=Site.route().node[k].path[1];Site.state.heat.h.node=e.h;Site.setHeat({src:t});const p=Site.heat.probe(e.pt[0],e.pt[2],e.pt[1]);return Math.abs(p.margin-Math.min(Site.link(k,t).margin,Site.link(t,k).margin))<1e-6});Site.state.heat.h.node=h0;Site.setHeat({src:'towers'});return ok});
await traced();await check('a wall-loss slider recolours it without tracing again',()=>{const e=document.querySelector('#site-panel [data-radio="wall"]'),v=e.value;e.value=20;e.dispatchEvent(new Event('input',{bubbles:true}));const ok=Site.heat.busy===0;e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));return ok&&Site.heat.busy===0});
await check('the colour scale changes the picture only: the legend follows, nothing is traced again',()=>{const e=document.querySelector('#site-panel [data-heat="palette"]'),g0=Site.heat.gradient;e.value='viridis';e.dispatchEvent(new Event('change',{bubbles:true}));const ok=Site.heat.gradient!==g0&&Site.heat.busy===0&&$('.mm-heat .bar').style.background.includes('68, 1, 84');e.value='links';e.dispatchEvent(new Event('change',{bubbles:true}));return ok&&Site.state.heat.palette==='links'});
await page.locator('#site-panel [data-heat-show="both"]').click();await page.waitForTimeout(2500);
await check('Raised: the surface stands above the ground at P1, and the markers stand on it',()=>{const e=Site.endOf('P1');return Site.heat.raised()&&Site.heat.riseAt(e.pt[0],e.pt[2])>20});
await snapshot('kalasag-brgy175-heatmap');
await page.locator('#site-panel [data-heat-show="off"]').click();await check('Off hides the heatmap and its legend',()=>$('.mm-heat').hidden&&Site.heat.uniforms.uHeatOn.value===0);
await page.waitForTimeout(600);await check('the view is drawn sharp again when it stands still',()=>Site.pace.now===1);
await page.setViewportSize({width:390,height:844});await page.waitForTimeout(700);await check('phone width: nothing is wider than the page, with the side panel open and folded',async()=>{const b=document.querySelector('#side-tab'),w=()=>document.documentElement.scrollWidth<=innerWidth&&innerWidth<=390,a=w();b.click();await new Promise(r=>setTimeout(r,700));const c=w();b.click();await new Promise(r=>setTimeout(r,700));return a&&c});
await page.setViewportSize({width:1440,height:1000});
await page.emulateMedia({colorScheme:'light'});await page.waitForTimeout(400);await check('light theme: the scene\'s background follows it',()=>scene.background.getHSL({}).l>.6);await page.emulateMedia({colorScheme:null});
await page.goto(baseURL+'#/devices/relay/3d');await settle();
const flyStart=await page.evaluate(()=>cam.position.toArray());await page.keyboard.down('w');await page.waitForTimeout(500);await page.keyboard.up('w');
assert(await page.evaluate(p0=>free&&cam.position.distanceTo(new T.Vector3(...p0))>.05,flyStart),'free cam flies forward');console.log('PASS free cam flies forward with W');
await page.getByRole('button',{name:'Orbit',exact:true}).click();await check('the Orbit toggle switches back to the orbit camera',()=>!free&&$('#orbit').getAttribute('aria-pressed')==='true');
assert.deepEqual(errors,[]);console.log('PASS no browser JavaScript or console errors');await browser.close();
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{if(browser)await browser.close()});
