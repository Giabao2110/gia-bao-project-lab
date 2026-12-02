import {createWorkflow,workflowEvents,advanceWorkflow,createCanary,canaryEvents,advanceCanary} from './core.mjs';
const $=id=>document.getElementById(id);
const labels={idle:'Chưa chạy',running:'Đang chạy',ok:'Thành công',error:'Lỗi',timeout:'Timeout'};
let workflow=null,canary=null,wTimers=[],cTimers=[],wBusy=false,cBusy=false;
const clear=timers=>{timers.forEach(clearTimeout);timers.length=0;};
function appendText(parent,tag,text,className){const element=document.createElement(tag);element.textContent=text;if(className)element.className=className;parent.append(element);return element;}
function renderTrace(id,rows){const root=$(id);root.replaceChildren();if(!rows.length){appendText(root,'li','Chưa có lượt chạy.');return;}
  for(const row of rows){const li=document.createElement('li');appendText(li,'time',`${row.at} ms mô phỏng${row.actual===undefined?'':` · quan sát ${row.actual} ms`}`);appendText(li,'span',row.message);root.append(li);}}
function renderWorkflow(){
  const root=$('peer-cards');root.replaceChildren();
  const peers=workflow?.peers||['Alpha','Beta','Gamma'].map(name=>({name,status:'idle',reason:'Chạy workflow để xem lý do chọn.',duration:0}));
  for(const peer of peers){const card=appendText(root,'article','','peer');const head=appendText(card,'div','','peer-header');appendText(head,'h3',peer.name);const badge=appendText(head,'span',labels[peer.status],'status');badge.dataset.status=peer.status;
    appendText(card,'p',peer.reason);appendText(card,'p',peer.duration?`${peer.duration} ms mô phỏng${peer.late?' · late result đã bỏ qua':''}`:'Chưa có phản hồi','timing');}
  $('counts').textContent=workflow?`${workflow.records.length} raw → ${workflow.results.length} unique`:'Chưa có bản ghi';
  $('results').replaceChildren();for(const record of workflow?.results||[])appendText($('results'),'li',`${record.title} · ${record.source}`);
  if(!workflow?.results.length)appendText($('results'),'li',workflow?'Chưa nhận được kết quả tốt.':'Chạy workflow để xem partial results và dedup.');
  renderTrace('workflow-trace',workflow?.trace||[]);$('run').disabled=wBusy;$('recover').disabled=wBusy||!workflow||workflow.mode==='healthy';
}
function runWorkflow(recovery=false){
  clear(wTimers);try{workflow=createWorkflow($('goal').value,recovery?'healthy':$('mode').value,Number($('deadline').value));}catch(error){$('workflow-message').textContent=error.message;$('goal').focus();return;}
  if(recovery)$('mode').value='healthy';wBusy=true;const start=performance.now();
  workflow.trace.push({at:0,message:'Khởi động Alpha, Beta, Gamma cùng lúc bằng timer mô phỏng.'});
  $('workflow-message').textContent='Đang gọi ba peer… Các timer chạy độc lập.';renderWorkflow();
  const events=workflowEvents(workflow);events.forEach((event,index)=>wTimers.push(setTimeout(()=>{
    workflow=advanceWorkflow(workflow,event);workflow.trace.at(-1).actual=Math.round(performance.now()-start);
    if(event.kind==='deadline')$('workflow-message').textContent='Đã chốt partial results tại deadline. Phản hồi đến muộn sẽ bị bỏ qua.';
    if(index===events.length-1){wBusy=false;$('workflow-message').textContent=workflow.peers.some(p=>p.status==='timeout')?'Hoàn tất lượt mô phỏng. Peer timeout không đóng góp thêm bản ghi.':'Hoàn tất. Có thể thay cấu hình hoặc thử recovery.';}
    renderWorkflow();
  },event.at)));
}
function resetWorkflow(){clear(wTimers);workflow=null;wBusy=false;$('workflow-message').textContent='Đã reset timer local và dữ liệu của lượt mô phỏng.';renderWorkflow();}
$('workflow-form').addEventListener('submit',event=>{event.preventDefault();if(!wBusy)runWorkflow();});
$('recover').addEventListener('click',()=>{if(!wBusy)runWorkflow(true);});$('reset').addEventListener('click',resetWorkflow);
document.querySelectorAll('[data-preset]').forEach(button=>button.addEventListener('click',()=>{resetWorkflow();$('goal').value=button.dataset.preset;$('goal').focus();}));
function renderCanary(){
  $('version').textContent=canary?.version||'v1';renderTrace('canary-trace',canary?.trace||[]);
  $('canary-description').textContent=canary?.trace.at(-1)?.message||'Chưa đưa ứng viên v2 vào canary.';
  $('canary-fail').disabled=cBusy;$('canary-good').disabled=cBusy;
}
function runCanary(fail){clear(cTimers);canary=createCanary(fail);cBusy=true;const start=performance.now();$('canary-message').textContent='Đang thử canary v2; bản ổn định vẫn v1.';renderCanary();
  for(const event of canaryEvents(canary))cTimers.push(setTimeout(()=>{canary=advanceCanary(canary,event);canary.trace.at(-1).actual=Math.round(performance.now()-start);
    if(event.phase==='healthy'){cBusy=false;$('canary-message').textContent=canary.rolledBack?'Rollback hoàn tất · healthy v1. Thử recovery để đưa v2 lên.':'Recovery hoàn tất · healthy v2.';}else $('canary-message').textContent=canary.trace.at(-1).message;
    renderCanary();},event.at));
}
$('canary-fail').addEventListener('click',()=>runCanary(true));$('canary-good').addEventListener('click',()=>runCanary(false));
function resetCanary(){clear(cTimers);canary=null;cBusy=false;$('canary-message').textContent='Đã reset · bản ổn định v1';renderCanary();}
$('canary-reset').addEventListener('click',resetCanary);
for(const name of ['workflow','canary'])$(name+'-tab').addEventListener('click',()=>{for(const item of ['workflow','canary']){$(item+'-tab').setAttribute('aria-pressed',String(item===name));$(item+'-panel').hidden=item!==name;}});
window.addEventListener('pagehide',()=>{resetWorkflow();resetCanary();});renderWorkflow();renderCanary();
