// Independent synthetic event model. No services, threads, or model calls.
export function createWorkflow(goal, mode='healthy', deadline=1500) {
  goal=String(goal).trim().slice(0,160);
  if(!goal) throw new Error('Nhập một mục tiêu để chạy workflow.');
  if(!['healthy','failed','slow'].includes(mode)||![1200,1500,1800].includes(Number(deadline))) throw new Error('Cấu hình demo không hợp lệ.');
  const words=goal.toLowerCase().split(/\s+/).filter(Boolean).slice(0,3).join(', ');
  return {goal,mode,deadline:Number(deadline),phase:'running',records:[],results:[],trace:[],
    peers:['Alpha','Beta','Gamma'].map((name,i)=>({name,status:'running',duration:0,late:false,
      reason:i===0?'Nguồn mẫu chính; khớp mục tiêu':i===1?'Nguồn bổ sung; kiểm tra bản ghi trùng':`Nguồn xác nhận; từ khóa: ${words}`}))};
}
export function workflowEvents(s) {
  return [{kind:'peer',peer:0,at:700},{kind:'peer',peer:1,at:1000},
    {kind:'peer',peer:2,at:s.mode==='slow'?2400:s.mode==='failed'?900:1300},
    {kind:'deadline',at:s.deadline}].sort((a,b)=>a.at-b.at);
}
function aggregate(s) {
  const seen=new Set(); s.records=[]; s.results=[];
  s.peers.forEach((p,i)=>{if(p.status==='ok') for(const record of p.records||[]){
    const row={...record,source:p.name};s.records.push(row);
    if(!seen.has(row.id)){seen.add(row.id);s.results.push(row);}
  }});
}
export function advanceWorkflow(previous,event) {
  const s=structuredClone(previous);const add=message=>s.trace.push({at:event.at,message});
  if(event.kind==='deadline') {
    s.peers.forEach(p=>{if(p.status==='running'){p.status='timeout';p.duration=s.deadline;}});
    s.phase='complete';add(`Deadline ${s.deadline} ms: chốt kết quả đã nhận; không chờ peer còn chạy.`);
  } else {
    const p=s.peers[event.peer];
    if(p.status==='timeout'||event.at>s.deadline){p.late=true;add(`${p.name}: phản hồi muộn tại ${event.at} ms, bỏ qua; kết quả đã chốt giữ nguyên.`);return s;}
    if(p.status!=='running') return s;
    p.duration=event.at;
    if(event.peer===2&&s.mode==='failed'){p.status='error';add(`${p.name}: lỗi mô phỏng PEER_FAILED; giữ kết quả peer khác.`);}
    else {
      p.status='ok';
      p.records=event.peer===0?[{id:'sample-a',title:`${s.goal} · bản ghi A`}]:event.peer===1?
        [{id:'sample-a',title:`${s.goal} · bản ghi A (trùng)`},{id:'sample-b',title:`${s.goal} · bản ghi B`}]:
        [{id:'sample-c',title:`${s.goal} · bản ghi C`}];
      add(`${p.name}: nhận ${p.records.length} bản ghi tổng hợp.`);
    }
  }
  aggregate(s);return s;
}
export function createCanary(fail=true){return {fail:Boolean(fail),phase:'starting',version:'v1',rolledBack:false,trace:[]};}
export function canaryEvents(s){return [{at:400,phase:'checking'},{at:900,phase:s.fail?'failed':'passed'},
  {at:1400,phase:s.fail?'rolling-back':'promoting'},{at:1800,phase:'healthy'}];}
export function advanceCanary(previous,event){
  const s=structuredClone(previous);s.phase=event.phase;
  const labels={checking:'Kiểm tra canary v2; các replica còn lại vẫn v1.',failed:'Health check mô phỏng thất bại; chặn rollout.',
    passed:'Canary đạt health check mô phỏng.', 'rolling-back':'Rollback canary về bản ổn định v1.',promoting:'Đưa các replica mô phỏng lên v2.',
    healthy:s.fail?'Healthy trên v1; v2 bị từ chối. Có thể thử lại với canary tốt.':'Healthy trên v2; rollout mô phỏng hoàn tất.'};
  if(event.phase==='healthy'){s.version=s.fail?'v1':'v2';s.rolledBack=s.fail;}
  s.trace.push({at:event.at,message:labels[event.phase]});return s;
}
