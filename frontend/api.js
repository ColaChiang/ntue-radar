// All network access is isolated here. Same-origin API served by FastAPI.
export async function request(path, body) {
  const response = await fetch('/api/' + path, body === undefined ? {cache:'no-store',signal:AbortSignal.timeout(20000)} : {
    method:'POST', signal:AbortSignal.timeout(20000), headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)
  });
  if (!response.ok) {
    const data = await response.json().catch(()=>({}));
    throw new Error(typeof data.detail === 'string' ? data.detail : '請求失敗，請檢查欄位或稍後再試。');
  }
  return response.json();
}
export const api = {state:()=>request('state'),review:body=>request('reviews',body),question:body=>request('questions',body),reply:(id,body)=>request('questions/'+encodeURIComponent(id)+'/replies',body),comment:(id,body)=>request('questions/'+encodeURIComponent(id)+'/comments',body)};
