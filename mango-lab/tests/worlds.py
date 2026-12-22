"""Run after npm run build, with the current dist/race.cjs running on FPV_PORT."""
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
import os, sys, tempfile, shutil
out=Path(sys.argv[1] if len(sys.argv)>1 else tempfile.mkdtemp())
out.mkdir(exist_ok=True,parents=True)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=shutil.which("chromium"),args=['--enable-unsafe-swiftshader','--use-angle=swiftshader'])
 a=b.new_page(viewport={'width':850,'height':570})
 a.set_default_timeout(20000)
 errors=[]
 a.on('pageerror',lambda e:errors.append(str(e)))
 a.on('console',lambda e:errors.append(e.text[:500]) if e.type=='error' and '404' not in e.text else None)
 url='http://127.0.0.1:'+os.getenv('FPV_PORT','8791')+'/'
 a.goto(url)
 a.wait_for_selector('#fly:enabled')
 q=a.locator
 click=a.click
 def snap(name):
  a.wait_for_timeout(300)
  a.screenshot(path=out/(name+'.png'))
 def act(key):
  click('[data-act="'+key+'"]')
 a.evaluate('navigator.serviceWorker.ready.then(()=>true)')
 a.context.set_offline(True)
 a.reload()
 a.wait_for_selector('#fly:enabled')
 assert a.evaluate("!window.mangoRace")
 a.context.set_offline(False)
 print('Offline PWA opened',flush=True)
 a.reload()
 a.wait_for_selector('#fly:enabled')
 act("library")
 click("#publishMap")
 expect(q('#shared button').first).to_be_visible()
 click("#shared button")
 click('#edit')
 click('#world')
 snap('Builder')
 a.select_option("#brush","block")
 box=q('#builder').bounding_box()
 a.mouse.click(box['x']+box['width']*.28,box['y']+box['height']*.45)
 click('#checkPath')
 print('3D editor',q('#hint').inner_text(),flush=True)
 click('#undo')
 click('#rollMap')
 click('#back')
 click('#save')
 click('[data-track="0"]')
 act('hangar')
 click('[data-model="7"]')
 click('#apply')
 expect(q('#machine')).to_contain_text("Octa")
 for i in range(1,21):
  a.evaluate(f'''()=>{{document.querySelector('#location').click();document.querySelector('[data-place="{i}"]').click()}}''')
  a.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))')
  if i==3:snap("Dubai")
  if i==11:snap("Coast")
  assert not errors,errors
 print('20 worlds rendered',flush=True)
 click('#location')
 click('[data-place="2"]')
 act('cinema')
 a.select_option('#visweather','rain')
 a.select_option('#vissignal','analog')
 a.select_option('#visquality','high')
 a.check('#visdetails')
 click('#visSave')
 act('modes')
 click('[data-task=free]')
 a.wait_for_selector('#telemetry span')
 snap('Cockpit')
 click('#special')
 click('#sheet [data-record="0"]')
 with a.expect_download(timeout=25000) as rec:
  click('#movie')
 assert rec.value.path().read_bytes()[:4]==b'\x1aE\xdf\xa3'
 print('WebM',rec.value.path().stat().st_size,flush=True)
 act('exit')
 act('cinema')
 a.select_option('#visweather','clear')
 a.select_option('#vissignal','clean')
 a.select_option('#visquality','eco')
 click('#visSave')
 act('modes')
 click('[data-task=photo]')
 with a.expect_download() as ph:
  click('#special')
 assert ph.value.path().read_bytes().startswith(b'\x89PNG')
 act('exit')
 for training in [False,True]:
  js='document.querySelector(\'[data-act=school]\').click();document.querySelector(\'[data-act=practice]\').click()' if training else 'document.querySelector(\'[data-act=modes]\').click()'
  a.evaluate('()=>{'+js+'}')
  ids=q('[data-task]').evaluate_all('els=>els.map(e=>e.dataset.task)')
  click('#dismiss')
  for key in ids:
   a.evaluate('()=>{'+js+f';document.querySelector("[data-task={key}]").click()}}')
   a.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))')
   assert a.is_visible('#hud') and not errors,(errors,key)
   a.evaluate('document.querySelector("#hud [data-act=exit]").click()')
  print('Modes opened',ids,flush=True)
 assert not errors,errors
 b.close()
