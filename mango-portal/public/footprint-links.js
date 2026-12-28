// Included only after opt-in. Never transmit the link, path, page text or search term.
(() => {
  const csrf=document.currentScript?.dataset.csrf;
  if (!csrf) return;
  const badge=document.querySelector('.footprint-link [data-alert-label]');
  const active=new AbortController();
  let timer;
  function stop() {
    active.abort();
    clearInterval(timer);
    if (badge) badge.textContent='';
  }
  async function refresh() {
    if (document.hidden || active.signal.aborted) return;
    try {
      const result=await fetch('/api/footprint/notice',{
        mode:'same-origin',credentials:'same-origin',cache:'no-store',redirect:'error',signal:active.signal
      });
      if (result.status===401) return stop();
      if (!result.ok) return;
      const {enabled,unread}=await result.json();
      if (!enabled) return stop();
      if (badge && Number.isSafeInteger(unread)) {
        badge.textContent=unread>0?' · '+badge.dataset.alertLabel+' ('+unread+')':'';
      }
    } catch {}
  }
  timer=setInterval(refresh,60000);
  window.addEventListener('pageshow',event=>{if (event.persisted) void refresh();},{signal:active.signal});
  document.addEventListener('visibilitychange',refresh,{signal:active.signal});
  const targets=new Map([['social','socialnet'],['messenger','messenger'],['cloud','cloudbox'],['id','id']]
    .map(([subdomain,service])=>['https://'+subdomain+'.'+location.hostname,service]));
  document.addEventListener('click',event=>{
    if (!event.isTrusted||event.defaultPrevented) return;
    const anchor=event.target.closest?.('a[href]');
    if (!anchor) return;
    const service=targets.get(anchor.origin);
    if (service) void fetch('/api/footprint/launch',{
      method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},
      credentials:'same-origin',mode:'same-origin',redirect:'error',keepalive:true,
      body:JSON.stringify({service})
    }).catch(()=>{});
  },{signal:active.signal});
})();
