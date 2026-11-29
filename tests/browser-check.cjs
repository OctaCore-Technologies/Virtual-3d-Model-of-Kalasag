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

await page.goto(baseURL+'#relay');await settle();
await check('relay opens in free cam at the Box viewpoint',()=>activeNode==='relay'&&free&&!glide&&currentVp()==='box'&&$('#orbit').getAttribute('aria-pressed')==='false'&&$('#ar-wrap').hidden&&$('#pan-control').hidden&&activeParts.length===18);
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
await page.getByRole('tab',{name:'Console',exact:true}).click();await settle();
await check('a tab switch returns to free cam',()=>free&&$('#orbit').getAttribute('aria-pressed')==='false'&&$('#ar-wrap').hidden&&currentVp()==='desk');
await check('console has eleven selectable 3D components',()=>activeParts===consoleParts&&consoleParts.length===11&&activePick.length>100&&!stage.classList.contains('console-mode'));
for(let i=0;i<11;i++){await page.locator('#list button').nth(i).click();await check('console selection '+(i+1),()=>sel&&info.querySelector('h2').textContent===sel.name)}
assert(await page.locator('#ctl').isVisible(),'Hardware inspection controls remain visible');
for(const name of ['Desk','Top','Inside','Antenna']){await page.getByRole('button',{name,exact:true}).click();await settle();await check('console viewpoint lands on the device: '+name,framed)}
await page.getByRole('button',{name:'Desk',exact:true}).click();await settle();
await page.getByRole('button',{name:'X-ray',exact:true}).click();await settle();await check('console X-ray exposes case',()=>consoleLid.children[0].material.opacity<.15);
await snapshot('kalasag-console-xray');
await page.getByRole('button',{name:'Exploded',exact:true}).click();await settle();
await check('console exploded: lid clear to the right, modules lifted, wires attached',()=>consoleLid.position.x>10&&cpEsp.obj.position.z>4&&wiresAttached());
await check('console exploded view is framed',framed);await noOverlap('parts');await noOverlap('side');
await snapshot('kalasag-console-exploded');
await page.getByRole('tab',{name:'Interfaces',exact:true}).click();await page.getByRole('button',{name:'Dashboard',exact:true}).click();await page.getByRole('button',{name:'Send test alert'}).click();await page.waitForTimeout(4000);
await check('test incident metadata and automatic acknowledgement',()=>flowState===3&&!dispatchHelp.disabled&&$('#incident-spatial').textContent.includes('304')&&$('#incident-ack').textContent.includes('Acknowledged')&&$('#incident-received').textContent!=='—');
await snapshot('kalasag-dashboard');
await page.getByRole('button',{name:'Dispatch response'}).click();await check('dispatch final state',()=>flowState===4&&dispatchHelp.disabled&&$('#incident-count').textContent==='0'&&$('#incident-dispatch').textContent.startsWith('Dispatched'));
await page.getByRole('button',{name:'Send test alert'}).click();await page.getByRole('button',{name:'Reset',exact:true}).click();await page.waitForTimeout(1600);await check('reset cancels pending timers',()=>flowState===0&&$('#incident-spatial').textContent==='—');
await check('the drawing viewer is closed on the Dashboard',()=>$('#drawing-view').hidden);await page.getByRole('tab',{name:'Devices',exact:true}).click();await settle();
await page.setViewportSize({width:390,height:844});await page.getByRole('tab',{name:'Relay Tower',exact:true}).click();await settle();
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
await page.getByRole('button',{name:'Antenna',exact:true}).click();await settle();await page.getByRole('tab',{name:'Console',exact:true}).click();await page.getByRole('tab',{name:'Relay Tower',exact:true}).click();await settle();
await check('each tab keeps its viewpoint, in free cam',()=>currentVp()==='antenna'&&free);
await page.getByRole('button',{name:'Reset view',exact:true}).click();await settle();await page.getByRole('button',{name:'X-ray',exact:true}).click();await settle();
await check('relay dynamic wiring is preserved',wiresAttached);
await page.getByRole('button',{name:'Exploded',exact:true}).click();await settle();
await check('relay exploded: J2 out through the top wall with the coax still on it, wires attached',()=>{const j2=relayRef.J2.obj.localToWorld(new T.Vector3(...coaxJ2));return relayRef.J2.obj.position.y>2&&j2.distanceTo(coaxPts[0])<1e-4&&wiresAttached()});
await noOverlap('parts');
await page.getByRole('tab',{name:'Console',exact:true}).click();await page.getByRole('button',{name:'3D model',exact:true}).click();await page.getByRole('button',{name:'Exploded',exact:true}).click();await settle();await snapshot('kalasag-console-mobile-exploded');
await page.getByRole('tab',{name:'Interfaces',exact:true}).click();await page.getByRole('button',{name:'Dashboard',exact:true}).click();assert(!(await page.locator('aside').isVisible()),'Dashboard uses the full workspace');await page.getByRole('tab',{name:'Devices',exact:true}).click();await page.getByRole('button',{name:'3D model',exact:true}).click();await page.locator('#list button').nth(0).click();
await page.getByRole('tab',{name:'Distress Node',exact:true}).click();await settle();await check('distress BOM components and removed additions',()=>{
 const names=parts.map(p=>p.name);
 return parts.length===26&&['ESP32-S3 N16R8 DevKit','ICM-20948 9-axis IMU board (Adafruit 4554 or same)','3 dBi 915 MHz whip antenna','SMA bulkhead J2','Power switch SW4','DC jack J1','TP5000 LiFePO4 charger','5 V wall adapter','1/4 W 1% resistors','Electrolytic supply capacitors','DS3231 RTC module'].every(n=>names.includes(n))&&
 ['ESP32-C3 SuperMini','PCF8574 I/O expander','Low-gain helical antenna','5 V cable entry','SW-420 vibration sensor','LiFePO4 power-path charger','MCP23017 I/O expander','3.3 V buck-boost regulator','3.3 V power distribution','Clear hinged button cover'].every(n=>!names.includes(n))&&wall.visible&&root.visible;
});
await check('node U1 stands upright with the USB end down; relay and console U1 lie flat',()=>{const s=o=>new T.Box3().setFromObject(o).getSize(new T.Vector3());const n=s(byName('ESP32-S3 N16R8 DevKit').obj),r=s(relayController.obj),c=s(cpEsp.obj);return n.y>n.x*2&&r.x>r.y*2&&c.x>c.z*2&&N.P(N.get('U1').terminals.USB)[1]<N.c('U1')[1]});
await check('spec strings name only GPIOs that the Rev C nets use',()=>[[parts,N],[relayParts,RB],[consoleParts,CN]].every(([ps,f])=>{const used=new Set(f.d.nets.flatMap(n=>n.links.flat()).filter(s=>typeof s==='string'&&/\.GPIO\d+$/.test(s)).map(s=>s.split('.GPIO')[1]));return ps.every(p=>[...p.spec.matchAll(/GPIO(\d+)/g)].every(m=>used.has(m[1])))}));
await check('all components link to sheet authority',()=>[...parts,...relayParts,...consoleParts].every(p=>p.source.links.some(l=>l[1]===componentSheet)));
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
await check('relay battery sits outside the mast box',()=>relayParts.some(p=>p.name==='Battery case at the tripod foot')&&relayParts.find(p=>p.name==='12 V 7 Ah battery').obj.parent===relayRoot&&relayParts.find(p=>p.name==='Inline 2 A fuse F1'));
await check('every register-backed part shows its register row',()=>[...parts,...relayParts,...consoleParts].filter(p=>p.reg).length>=50);
await page.setViewportSize({width:1440,height:1000});
for(const tab of ['Distress Node','Relay Tower','Console']){await page.getByRole('tab',{name:tab,exact:true}).click();await page.getByRole('button',{name:'True scale',exact:true}).click();await settle();
 await check('a view switch returns to free cam: '+tab,()=>measuredOn()&&free);
 await check('measured part labels list their wires: '+tab,()=>measuredOn()&&activeParts.some(p=>(p.chips||[]).some(c=>/GPIO\d+ →/.test(c.textContent))));
 for(const id of ['m-dims','m-links','m-power']){await page.locator('#'+id).click();await page.locator('#'+id).click()}
 await check('measured toggles return to their state: '+tab,()=>$('#m-dims').checked&&$('#m-links').checked&&!$('#m-power').checked);
 for(const b of await page.locator('#viewpoints button').all()){await b.click();await settle();await check('measured viewpoint lands on the device: '+tab+' '+await b.textContent(),framed)}
 await page.locator('#viewpoints button').first().click();await page.getByRole('button',{name:'Exploded',exact:true}).click();await settle();
 await check('measured parts use the packed exploded offsets: '+tab,()=>activeParts.some(p=>p.offset&&p.offset.length()>1)&&activeParts.every(p=>!p.offset||p.obj.position.distanceTo(p.offset)<.01));await noOverlap('parts');
 await page.getByRole('button',{name:'3D model',exact:true}).click()}
await page.getByRole('tab',{name:'Distress Node',exact:true}).click();await page.getByRole('button',{name:'True scale',exact:true}).click();await page.waitForTimeout(500);
await check('same-kind parts share one label',()=>activeParts.some(p=>p.members&&p.members.length===4)&&activeParts.some(p=>p.members&&p.members.length===3));
await page.locator('#lbm').selectOption('side');await page.waitForTimeout(400);
await check('side labels sit at the edges with leader lines',()=>activeParts.filter(p=>p.tag.style.display!=='none').length>10&&$('#leaders path').getAttribute('d').length>100);
await page.locator('#lbm').selectOption('hover');await page.mouse.move(1,1);await page.waitForTimeout(300);
await check('hover mode hides labels until a part is pointed at',()=>activeParts.every(p=>p.tag.style.display==='none'||p===sel));
for(const [doc,kind] of [['Schematic','schematic'],['Layout','layout']]){await page.getByRole('button',{name:doc,exact:true}).click();
  await page.waitForFunction(k=>{const i=document.querySelector('#drawing-view img'),s=i&&i.getAttribute('src')||'';return i.complete&&i.naturalWidth>100&&!document.querySelector('#drawing-view .dv-stage').hidden&&(k==='schematic')===s.includes('-schematic-')},kind);
  await check(`${doc} opens as a page with every ${kind} page tab`,k=>!$('#drawing-view').hidden&&$('#drawing-view').classList.contains('docked')&&$('#drawing-view .dv-pages').children.length===KALASAG_DRAWINGS.devices.node[k].length&&location.hash===`#/devices/distress/${k}`,kind)}
await page.locator('#drawing-view .dv-pages button').nth(1).click();await check('a page tab updates the route',()=>location.hash==='#/devices/distress/layout/2');
await page.getByRole('tab',{name:'Relay Tower',exact:true}).click();await check('the view stays picked across devices',()=>activeNode==='relay'&&location.hash==='#/devices/relay/layout'&&!$('#drawing-view').hidden);
await page.goBack();await check('Back returns to the previous route',()=>location.hash==='#/devices/distress/layout/2'&&activeNode==='distress');await page.goForward();await check('Forward works',()=>location.hash==='#/devices/relay/layout');
await snapshot('kalasag-layout-page');
await page.getByRole('tab',{name:'Multisim',exact:true}).click();await check('Multisim opens sub-circuit 1 as a page',()=>location.hash==='#/multisim/1'&&!$('#drawing-view .dv-doc').hidden&&$('#drawing-view .dv-doc h3').textContent.startsWith('Sub-circuit 1')&&$('#app').classList.contains('page-full'));
await page.locator('.nav-set[data-for="multisim"] button').nth(2).click();await check('the second row picks the sub-circuit',()=>location.hash==='#/multisim/3'&&$('#drawing-view .dv-doc h3').textContent.startsWith('Sub-circuit 3'));
for(const route of ['#/devices/console/schematic/2','#/multisim/5','#/interfaces/dashboard','#/simulation/control','#relay']){await page.goto(baseURL+route);await settle();
 await check('route opens directly: '+route,r=>{const want=r==='#relay'?'#/devices/relay/3d':r;return location.hash===want&&(r.includes('dashboard')?stage.classList.contains('console-mode'):r.includes('simulation')?Site.on:true)},route)}
// Real-world simulation: the map, pointing labels, the Auto relay rule, a full run, a lost packet and retry, the relay
// network, Data flow and the Survivor UI.
await page.goto(baseURL+'#/simulation/placement');await settle();
await check('the map shows four settings, five relay spots, the hall and its illustrative note',()=>Site.on&&Site.places().join()==='A,B,C,D'&&document.querySelectorAll('.site-label.spot').length===5&&document.querySelectorAll('.site-label.area').length>=10&&/not a survey of Barangay 175/.test($('#site-scene-note').textContent)&&Site.relaySpot().key==='P1');
await check('the site viewpoints replace the device ones',()=>[...document.querySelectorAll('#viewpoints button')].map(b=>b.textContent).join()==='Whole site,A · dense area,B · subdivision,C · main road,D · NHA,P1,P2,H,M,E,Hall');
await check('the map is instanced: few draw calls at the whole site',()=>renderer.info.render.calls<300);
await check('labels point at their objects with leader lines by default',()=>Site.state.labels==='point'&&$('#site-labels path').getAttribute('d').length>100);
await page.locator('#site-panel [data-set="labels"]').selectOption('over');await page.waitForTimeout(200);
await check('Over it centres the labels without lines, and the choice is remembered',()=>$('#site-labels path').getAttribute('d')===''&&localStorage.getItem('kalasag-site-labels')==='over');
await page.locator('#site-panel [data-set="labels"]').selectOption('off');await page.waitForTimeout(200);await check('Labels off hides them',()=>$('#site-labels').hidden);
await page.locator('#site-panel [data-set="labels"]').selectOption('point');
await page.evaluate(()=>{const d=Site.links().A.d;const e=document.querySelector('#site-panel [data-house="A"]');e.value='back';e.dispatchEvent(new Event('change',{bubbles:true}));window.__moved=Site.links().A.d!==d});await check('a house spot switch moves its node',()=>window.__moved);
for(const [k,want] of [['P1','P2'],['P2','H'],['H','E']]){await page.locator(`#site-panel [data-access="${k}"]`).uncheck();await check(`Auto moves the relay to ${want} when ${k} is not accessible`,w=>Site.relaySpot().key===w,want)}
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
await page.locator('#site-panel [data-set="relayPick"]').selectOption('E');await page.locator('#site-panel [data-set="house"]').selectOption('C');await page.locator('#site-panel [data-act="reset"]').click();await page.locator('#site-panel [data-act="play"]').click();
await page.evaluate(()=>{let n=0;while(Site.state.playing&&n++<600)Site.update(.25)});
await check('one tower at E: the ground link to the console is below 0 dB, so frames are lost, retried and stored for another round',()=>Site.link('E','console').margin<0&&Site.state.log.some(([,x])=>/lost/.test(x))&&Site.state.log.some(([,x])=>/retry/.test(x))&&Site.state.log.some(([,x])=>/tries again in 15 s/.test(x)));
await check('the same seed gives the same run',()=>{const a=Site.state.log.map(([t,x])=>t+x).join('|');Site.reset();Site.play();let n=0;while(Site.state.playing&&n++<600)Site.update(.25);return Site.state.log.map(([t,x])=>t+x).join('|')===a});
await page.getByRole('button',{name:'Data flow',exact:true}).click();await page.waitForTimeout(400);
await check('Data flow shows the hops, the packet and the log in step with the run',()=>!$('#site-flow').hidden&&$('#site-flow').querySelectorAll('.badge-st').length===Site.state.alerts[Site.state.focus].hops.length&&$('#site-flow .badge-st').classList.contains(Site.state.alerts[Site.state.focus].hops[0].state)&&$('#site-flow li').length>5&&$('#site-flow .chips button').length===Object.keys(Site.state.alerts).length);
await snapshot('kalasag-data-flow');
await page.locator('#site-panel [data-set="relayPick"]').selectOption('auto');await page.locator('#site-panel [data-act="reset"]').click();
await page.getByRole('tab',{name:'Interfaces',exact:true}).click();await page.getByRole('button',{name:'Survivor UI',exact:true}).click();await page.locator('#sv-house').selectOption('A');
await page.locator('#survivor-ui [data-btn="NEED HELP"]').focus();await page.keyboard.down(' ');await page.waitForTimeout(3300);await page.keyboard.up(' ');
await check('a 3 s hold on the Survivor UI sends from that house and runs the rest',()=>Site.state.alerts.A?.button==='NEED HELP'&&Site.state.nodes.A.led!=='off'&&Site.state.playing);
await page.evaluate(()=>{let n=0;while(Site.state.playing&&n++<400)Site.update(.25)});await page.waitForTimeout(300);
await check('the Survivor UI LED follows the run to green',()=>$('#sv-rgb').classList.contains('green'));
await check('TRAPPED needs the guard lifted',()=>$('#survivor-ui [data-btn="TRAPPED"]').disabled);
await snapshot('kalasag-survivor-ui');
await page.goto(baseURL+'#/simulation/control');await settle();
await page.locator('#site-panel [data-net="network"]').click();await page.locator('#site-panel [data-act="reset"]').click();await page.locator('#site-panel [data-act="play"]').click();
await page.evaluate(()=>{let n=0;while(Site.state.playing&&n++<800)Site.update(.25)});
await check('Network: the alert goes tower to tower, and the ACKs and help come back along the route',()=>Site.state.result==='done'&&Site.state.alerts.B.route.length>1&&Site.state.alerts.B.hops.every(h=>h.state==='ack')&&Site.state.log.some(([,x])=>/receives the House B alert from relay/.test(x))&&Site.state.log.some(([,x])=>/has the help message for House B and passes it on/.test(x)));
await page.locator('#site-panel [data-net="one"]').click();await check('As built: 1 tower sends every node straight through P1 to the console',()=>Object.values(Site.route().node).every(r=>r.path.length===3&&r.path[1]==='P1'));
await page.locator('#site-panel [data-net="network"]').click();await page.locator('#site-panel [data-access="M"]').uncheck();
await check('blocking a spot reroutes around it',()=>Object.values(Site.route().node).every(r=>!r.path.includes('M')));
await page.locator('#site-panel [data-access="M"]').check();
await page.locator('#site-panel [data-set="floor"]').selectOption('1');await page.evaluate(()=>{window.__f1=Site.links().D.margin});await page.locator('#site-panel [data-set="floor"]').selectOption('5');
await check('D on Floor 5 has more margin than on Floor 1',()=>Site.links().D.margin>window.__f1);
await page.locator('#site-panel [data-act="demo"]').click();await check('Reset demo brings back the defaults',()=>Site.state.net==='network'&&Site.state.house==='B'&&Number(Site.state.floor)===3&&!Site.state.started&&!free);
await page.goto(baseURL+'#/devices/relay/3d');await settle();
const flyStart=await page.evaluate(()=>cam.position.toArray());await page.keyboard.down('w');await page.waitForTimeout(500);await page.keyboard.up('w');
assert(await page.evaluate(p0=>free&&cam.position.distanceTo(new T.Vector3(...p0))>.05,flyStart),'free cam flies forward');console.log('PASS free cam flies forward with W');
await page.getByRole('button',{name:'Orbit',exact:true}).click();await check('the Orbit toggle switches back to the orbit camera',()=>!free&&$('#orbit').getAttribute('aria-pressed')==='true');
assert.deepEqual(errors,[]);console.log('PASS no browser JavaScript or console errors');await browser.close();
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{if(browser)await browser.close()});
