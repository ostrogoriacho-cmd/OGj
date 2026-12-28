export const connected=!!document.querySelector('meta[name="og-mode"][content="connected"]');
export async function api(op:string,body:unknown={}){
  if(!connected)throw Error('Для этой операции запустите версию с ботом.');
  const response=await fetch('/api/'+op,{method:'POST',headers:{'Content-Type':'application/json','X-OG':'1'},body:JSON.stringify(body)});
  const result=await response.json();
  if(!response.ok){
    if(response.status===401&&op!=='login')window.dispatchEvent(new Event('og-signout'));
    throw Error(result.error||'Не удалось сохранить данные.');
  }
  return result;
}
export function explain(error:unknown){
  return error instanceof Error&&error.message!=='Failed to fetch'?error.message:'Нет связи с программой. Запустите «Открыть журналы.cmd» ещё раз.';
}
