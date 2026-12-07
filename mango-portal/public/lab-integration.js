const target = document.querySelector('meta[name=lab-parent]').content;
const base = document.querySelector('meta[name=mango-admin-base]')?.content || '';
let stopped = false, timer;
async function check() {
  let status = {ready: false, loginRequired: false};
  try {
    const response = await fetch(base + '/lab/integration/status?parent=' + encodeURIComponent(target), {cache: 'no-store', signal: AbortSignal.timeout(5000)});
    if (response.ok) {
      const data = await response.json();
      status = {ready: data.ready === true, loginRequired: data.loginRequired === true};
    }
  } catch { /* A failed check must hide the service. */ }
  if (stopped) return;
  parent.postMessage({type: 'mango-android-lab', ...status}, target);
  timer = setTimeout(check, 5000);
}
addEventListener('pagehide', () => {stopped = true; clearTimeout(timer);});
void check();
