"use strict";
const $=id=>document.getElementById(id);
const labels={weather:"Weather intelligence",grid:"SCADA snapshot",exposure:"GIS & vegetation",quality:"Input quality check",prediction:"ML + network impact",monitoring:"Input drift screening",validation:"Forecast validation",report:"Draft report",approval:"Human approval"};
const statusLabels={idle:"Ready",running:"Running",awaiting_review:"Awaiting review",approved:"Approved",rejected:"Rejected",blocked:"Blocked",error:"Error"};
const fmt=n=>Number.isFinite(n)?Math.round(n).toLocaleString("en-US"):"—";
const pct=n=>Number.isFinite(n)?(n*100).toFixed(1)+"%":"—";
const riskColor=p=>!Number.isFinite(p)?"#9aabba":p<.25?"#158d81":p<.5?"#deb04a":p<.75?"#e17c38":"#c94c4a";
let meta, job=null, selected="S01", points=[], busy=false, pollTimer;
function node(tag,text,cls){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;}
let runs, replay, frames;
async function api(url, body) {
  if (url === "/api/meta") {
    const response = await fetch("./runs.json?v=55c405d");
    if (!response.ok) throw Error("Unable to load simulation data.");
    runs = await response.json();
    return runs.meta;
  }
  if (body) {
    if (body.scenario) replay = body.scenario;
    frames = runs[replay][body.scenario ? "start" : String(body.approved)].slice();
    return {id: replay};
  }
  const state = frames.shift();
  return {id: replay, state, active: frames.length > 0};
}
function showError(e){$("alert").hidden=false;$("alert").textContent=e.message||String(e);}
function inputs(){
 const s=meta.scenarios.find(x=>x.id===$("scenario").value);$("inputs").replaceChildren();
 for(let [key,val] of [["Nominal gust",s.wind+" mph"],["Nominal rain",s.rain+" mm"],["Soil moisture",pct(s.soil)],["Nominal load",s.load+"%"]]){
  const n=node("div",undefined,"input");n.append(node("span",key),node("b",val));$("inputs").append(n);
 }
}
function getState(){return job?.state||{};}
function showWorkflow(s,active){
 const tr=s.trace||[];const completed=new Set(tr.filter(x=>!x.startsWith("supervisor")).map(x=>x.split(":")[0]));
 const lastRoute=[...tr].reverse().find(t=>t.startsWith("supervisor -> "));
 const next=lastRoute?.slice(14).split(":")[0];
 $("workflow").replaceChildren();
 for(let [key,label] of Object.entries(labels)){
  let c="",symbol="·";
  if(completed.has(key)){c="done";symbol="✓";}
  if((key==="quality"&&s.quality&&!s.quality.passed)||(key==="validation"&&s.validation&&!s.validation.passed)||(key==="approval"&&s.status==="rejected")){c="fail";symbol="!";}
  else if(key==="approval"&&s.status==="awaiting_review"&&!active){c="paused";symbol="Ⅱ";}
  else if(next===key&&active&&!completed.has(key)){c="live";symbol="→";}
  const el=node("div",undefined,"node "+c);el.append(node("span",symbol,"dot"),node("span",label));$("workflow").append(el);
 }
}
// Synthetic WGS84 [latitude, longitude] at each section's downstream end.
const locations = {
 SOURCE:[42.38119,-71.44720], S01:[42.37974,-71.43525],
 S02:[42.38191,-71.42360], S03:[42.38085,-71.41215],
 S04:[42.38293,-71.40025], S05:[42.38162,-71.38870],
 S06:[42.38667,-71.42590], S07:[42.39182,-71.42335],
 S08:[42.39700,-71.42655], S09:[42.37550,-71.40990],
 S10:[42.37120,-71.41225], S11:[42.38773,-71.40185],
 S12:[42.39326,-71.39955]
};
const center=[42.38340,-71.41620];
const mapZoom=width=>width<450?12:13;
function project(id,width,height){
 const [lat,lon]=locations[id];
 // Bing embed levels use a 256-pixel world at zoom zero.
 const scale=256*2**mapZoom(width);
 const northing=degrees=>Math.asinh(Math.tan(degrees*Math.PI/180))/(2*Math.PI);
 return {x:width/2+scale*(lon-center[1])/360,
         y:height/2+scale*(northing(center[0])-northing(lat))};
}
function draw(){
 if(!meta)return;
 const canvas=$("circuit"),rect=canvas.getBoundingClientRect(),w=rect.width,h=rect.height,dpr=window.devicePixelRatio||1;
 if(!w||!h)return;
 canvas.width=w*dpr;canvas.height=h*dpr;
 const ctx=canvas.getContext("2d");ctx.scale(dpr,dpr);
 const assets=meta.assets, s=getState(), risks=new Map((s.prediction?.section_results||[]).map(r=>[r.section_id,r]));
 const pos=(id,x,y)=>$("basemap").checked ? project(id,w,h)
   : {x:27+x*(w-81)/5,y:35+(3-y)*(h-95)/5};
 const map=new Map(assets.map(a=>[a.section_id,pos(a.section_id,a.x,a.y)]));
 map.set("SOURCE",pos("SOURCE",0,0));
 if ($("basemap").checked) {
  // Keep the schematic readable and leave the Bing attribution strip clear.
  ctx.fillStyle="rgba(255,255,255,.18)";
  ctx.fillRect(0,0,w,h-28);
  ctx.shadowColor="white";
  ctx.shadowBlur=4;
 } else {
 ctx.strokeStyle="#e2e9ef";ctx.lineWidth=1;
 for(let x=0;x<w;x+=22){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,h);ctx.stroke();}
 for(let y=0;y<h;y+=22){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke();}
 }
 points=[];
 for(let a of assets){
  const q=map.get(a.section_id),p=map.get(a.parent_id),r=risks.get(a.section_id)?.[$("riskType").value];
  if(!p)continue;
  ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(q.x,q.y);ctx.lineWidth=6;ctx.strokeStyle="white";ctx.stroke();ctx.lineWidth=3;ctx.strokeStyle=riskColor(r);ctx.stroke();
 }
 const source=map.get("SOURCE");
 points.push({id:"SOURCE",...source});
 if(selected==="SOURCE"){ctx.strokeStyle="#1b4264";ctx.strokeRect(source.x-13,source.y-13,26,26);}
 ctx.fillStyle="#29475f";ctx.fillRect(source.x-9,source.y-9,18,18);
 ctx.font="10px sans-serif";ctx.strokeStyle="white";ctx.lineWidth=3;ctx.strokeText("SOURCE",source.x-17,source.y+22);ctx.fillText("SOURCE",source.x-17,source.y+22);
 for(let a of assets){
  const p=map.get(a.section_id),r=risks.get(a.section_id)?.[$("riskType").value];
  if(a.section_id===selected){ctx.beginPath();ctx.arc(p.x,p.y,13,0,2*Math.PI);ctx.lineWidth=2;ctx.strokeStyle="#1b4264";ctx.stroke();}
  ctx.beginPath();ctx.arc(p.x,p.y,8,0,2*Math.PI);ctx.fillStyle=riskColor(r);ctx.fill();ctx.lineWidth=2;ctx.strokeStyle="white";ctx.stroke();
  points.push({id:a.section_id,x:p.x,y:p.y});
  if($("basemap").checked && w<450 && a.section_id!==selected)continue;
  ctx.fillStyle="rgba(255,255,255,.9)";ctx.fillRect(p.x+9,p.y-16,44,27);
  ctx.fillStyle="#243b52";ctx.font="bold 10px sans-serif";ctx.fillText(a.section_id,p.x+11,p.y-5);
  ctx.font="10px sans-serif";ctx.fillStyle="#536d80";ctx.fillText(Number.isFinite(r)?pct(r):a.customers+" cust.",p.x+11,p.y+8);
 }
 const coordinates=locations[selected].map(n=>n.toFixed(4)).join(", ");
 if(selected==="SOURCE")$("detail").textContent="SOURCE · Simulated substation · "+coordinates;
 const a=assets.find(a=>a.section_id===selected),r=risks.get(selected);
 if(a){const wdata=s.weather?.find(x=>x.section_id===selected),g=s.grid?.find(x=>x.section_id===selected);
  $("detail").textContent=selected+" · "+coordinates+" · "+a.customers+" customers · "+a.age_years+" yrs · vegetation "+pct(a.vegetation)+(wdata?" · wind "+(Number.isFinite(wdata.gust_mph)?wdata.gust_mph.toFixed(1)+" mph":"missing"):"")+(g?" · load "+g.load_pct.toFixed(1)+"%":"")+(r?" · individual failure "+pct(r.failure_probability)+" · interruption "+pct(r.customer_group_interruption_probability):"");
 }
}
function bar(parent,label,v,color,cls="bar-row"){
 const row=node("div",undefined,cls),track=node("div",undefined,"bar-track"),fill=node("div",undefined,"bar-fill");
 fill.style.width=Math.max(0,Math.min(100,v*100))+"%";fill.style.background=color;track.append(fill);row.append(node("span",label),track,node("b",pct(v)));parent.append(row);
}
function render(){
 const s=getState(),active=!!job?.active,p=s.prediction,status=active?"running":s.status||"idle";
 $("status").className="status "+status;$("status").textContent=statusLabels[status]||status;
 $("subtitle").textContent=s.scenario?meta.scenarios.find(x=>x.id===s.scenario).name+" · 24-hour forecast · HOU-DEMO-01":"Run a scenario to inspect the agent's decisions and predicted impacts.";
 $("run").disabled=active||busy||s.status==="awaiting_review";$("scenario").disabled=active||busy||s.status==="awaiting_review";
 $("review").hidden=active||s.status!=="awaiting_review";$("approve").disabled=busy;$("reject").disabled=busy;
 $("expected").textContent=p?fmt(p.expected_customers):"—";$("prob").textContent=p?pct(p.probability_any_interruption):"—";
 $("impactPct").textContent=p?pct(p.expected_customers/2400)+" of 2,400 customers":"of 2,400 customers";
 $("interval").textContent=p?fmt(p.p10_customers)+"–"+fmt(p.p90_customers):"—";
 const passed=s.validation?.passed,blocked=s.quality?.passed===false||passed===false;
 $("guard").textContent=blocked?"Blocked":passed?"Passed":s.quality?.passed?"Checking":"—";
 $("guard").style.color=blocked?"#b43e2c":passed?"#087e78":"";
 $("guardDetail").textContent=blocked?"Publication prohibited":passed?"Validation complete":active?"Executing checks":"Awaiting execution";
 const warnings=[job?.error,...(s.quality?.errors||[]),s.validation?.passed===false?s.validation.reason:null].filter(Boolean);
 $("alert").hidden=!warnings.length;$("alert").textContent=warnings.length?"Forecast blocked / error: "+warnings.join("; ")+(p?" — displayed estimates are diagnostic only.":""):"";
 $("trackingInfo").textContent=meta.mlflow_enabled?(job?.mlflow_run_id?"MLflow run: "+job.mlflow_run_id.slice(0,10)+"…":"MLflow tracking enabled"):"MLflow tracking off";
 $("mlflowLink").hidden=!meta.mlflow_enabled;
 showWorkflow(s,active);draw();
 const tr=s.trace||[],container=$("trace");
 if(container.dataset.length!==String(tr.length)){
  container.replaceChildren();container.dataset.length=tr.length;
  if(!tr.length)container.append(node("div","Run a forecast to see the supervisor route worker nodes.","empty"));
  tr.forEach((t,i)=>{const r=node("div",undefined,"event"),body=node("div");const [title,...rest]=t.split(":");body.append(node("b",title),node("span",rest.join(":").trim()));r.append(node("span",String(i+1).padStart(2,"0"),"index"),body);container.append(r);});
  container.scrollTop=container.scrollHeight;
 }
 $("traceCount").textContent=tr.length+" events";
 const rank=$("ranking"),key=$("riskType").value;rank.replaceChildren();rank.className=p?"ranking":"ranking empty";
 $("rankingCaption").textContent=key==="failure_probability"?"Probability of individual line section failure":"Probability of customer group interruption";
 if(p){[...p.section_results].sort((a,b)=>b[key]-a[key]).forEach(r=>bar(rank,r.section_id,r[key],riskColor(r[key])));}else rank.textContent="No prediction yet.";
 const m=s.monitoring,mon=$("monitoring");mon.replaceChildren();mon.className=m?"":"empty";$("monitorStatus").textContent=m?(m.warning?"OOD detected":"Within support"):"Not run";
 if(m){for(let [k,v] of Object.entries(m.features))bar(mon,k.replaceAll("_"," "),v.outside_fraction,v.outside_fraction>.5?"#c94c4a":"#158d81","monitor-row");}
 else mon.textContent="Waiting for the monitoring node.";
 $("metrics").replaceChildren();
 if(m){for(let [k,v] of [["ROC-AUC",m.holdout_metrics.roc_auc],["PR-AUC",m.holdout_metrics.pr_auc],["Brier score",m.holdout_metrics.brier]]){const box=node("div");box.append(node("small",k),node("b",v.toFixed(3)));$("metrics").append(box);}}
 $("csv").disabled=!p;$("audit").disabled=!job||active;$("report").disabled=active||s.status!=="approved";
 $("reportText").textContent=s.status==="approved"?"Validated forecast approved for simulated publication.":s.status==="awaiting_review"?"Draft is ready. Approve or reject in the control panel.":status==="blocked"?"Guardrails prevented publication. Audit data remains available.":"Only a validated, human-approved forecast can be exported as an approved report.";
}
async function poll(id){
 try{job=await api("/api/run/"+id);render();if(job.active)pollTimer=setTimeout(()=>poll(id),160);}
 catch(e){busy=false;showError(e);$("run").disabled=false;$("scenario").disabled=false;}
}
async function start(){
 busy=true;$("run").disabled=true;$("scenario").disabled=true;clearTimeout(pollTimer);
 try{const r=await api("/api/run",{scenario:$("scenario").value});busy=false;await poll(r.id);}
 catch(e){busy=false;$("run").disabled=false;$("scenario").disabled=false;showError(e);}
}
async function decision(approved){
 busy=true;render();
 try{await api("/api/run/"+job.id+"/decision",{approved});busy=false;await poll(job.id);}
 catch(e){busy=false;render();showError(e);}
}
function download(name,data,type){
 const url=URL.createObjectURL(new Blob([data],{type})),a=node("a");a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
$("scenario").addEventListener("change",inputs);$("run").onclick=start;$("approve").onclick=()=>decision(true);$("reject").onclick=()=>decision(false);
$("riskType").onchange=()=>render();
$("circuit").addEventListener("click",e=>{const rect=e.target.getBoundingClientRect(),p=points.map(p=>({...p,d:Math.hypot(p.x-e.clientX+rect.left,p.y-e.clientY+rect.top)})).sort((a,b)=>a.d-b.d).find(p=>p.d<17);if(p){selected=p.id;draw();}});
$("csv").onclick=()=>{const p=getState().prediction;if(!p)return;const rows=p.section_results;download("diagnostic_section_risk.csv",["section_id,failure_probability,customer_group_interruption_probability",...rows.map(r=>[r.section_id,r.failure_probability,r.customer_group_interruption_probability].join(","))].join("\n"),"text/csv");};
$("audit").onclick=()=>download("simulation_audit.json",JSON.stringify(getState(),null,2),"application/json");
$("report").onclick=()=>{if(getState().status==="approved")download("approved_report.json",JSON.stringify(getState().report,null,2),"application/json");};
let resizeMapTimer;
function updateBasemap(){
 const frame=$("bingMap"), canvas=$("circuit");
 frame.hidden=!$("basemap").checked;
 if(frame.hidden){frame.removeAttribute("src");return;}
 const w=canvas.clientWidth,h=canvas.clientHeight;
 if(!w||!h)return;
 const url="https://www.bing.com/maps/embed?h="+h+"&w="+w+"&cp="+center.join("~")+"&lvl="+mapZoom(w)+"&typ=d&sty=a&src=SHELL&FORM=MBEDV8";
 if(frame.src!==url)frame.src=url;
}
$("basemap").onchange=()=>{updateBasemap();draw();};
new ResizeObserver(()=>{
 draw();
 clearTimeout(resizeMapTimer);
 resizeMapTimer=setTimeout(updateBasemap,150);
}).observe($("circuit"));
(async()=>{try{meta=await api("/api/meta");for(let s of meta.scenarios){const o=node("option",s.name);o.value=s.id;$("scenario").append(o);}$("scenario").value="storm";$("mode").textContent=meta.mode;inputs();render();}catch(e){showError(e);$("run").disabled=true;}})();
