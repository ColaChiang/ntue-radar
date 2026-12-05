// All network access is isolated here. Same-origin API served by FastAPI.
export async function request(path, body, options={}) {
  const config={cache:'no-store',signal:AbortSignal.timeout(20000)};
  if(body!==undefined){
    config.method=options.method||'POST';
    config.headers={'Content-Type':'application/json'};
    config.body=JSON.stringify(body);
  }
  const response=await fetch('/api/'+path,config);
  if(!response.ok){
    const data=await response.json().catch(()=>({}));
    const err=new Error(typeof data.detail==='string'?data.detail:'請求失敗，請檢查欄位或稍後再試。');
    err.status=response.status;throw err;
  }
  return response.json();
}
export const api={
  state:()=>request('state'),
  review:body=>request('reviews',body),
  question:body=>request('questions',body),
  reply:(id,body)=>request('questions/'+encodeURIComponent(id)+'/replies',body),
  comment:(id,body)=>request('questions/'+encodeURIComponent(id)+'/comments',body),
  editQuestion:(qid,body)=>request('questions/'+encodeURIComponent(qid),body,{method:'PATCH'}),
  editReview:(rid,body)=>request('reviews/'+encodeURIComponent(rid),body,{method:'PATCH'}),
  editReply:(qid,rid,body)=>request('questions/'+encodeURIComponent(qid)+'/replies/'+encodeURIComponent(rid),body,{method:'PATCH'})
};
