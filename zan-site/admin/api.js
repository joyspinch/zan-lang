const token=location.hash.slice(1)||sessionStorage.getItem('access');
if (token) sessionStorage.setItem('access',token);
history.replaceState(null,'',location.pathname+location.search);
export async function call(path,body) {
  const response=await fetch(path,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${token}`,
    'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',cache:'no-store'});
  const data=await response.json();
  if (!response.ok) throw Error(data.error||'访问已失效，请使用终端中的本次启动链接。');
  return data;
}
