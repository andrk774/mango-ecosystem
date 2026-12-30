import React from 'react'
import {createRoot} from 'react-dom/client'
import {Excalidraw,CaptureUpdateAction,restoreElements} from '@excalidraw/excalidraw'
import '@excalidraw/excalidraw/index.css'
import './style.css'
import * as Y from 'yjs'
import {WebsocketProvider} from 'y-websocket'
import {IndexeddbPersistence,clearDocument} from 'y-indexeddb'

const {space,key}=document.body.dataset
const cache='mango-work-'+key
const status=document.querySelector('output'),note=document.querySelector('#note'),save=document.querySelector('#save')
const doc=new Y.Doc(),text=doc.getText('body'),drawing=doc.getMap('drawing')
let persistence,api,online=false,blocked=false
function renderStatus(){
  status.textContent=blocked?'Доступ закрыт или превышен лимит. Скопируйте записи перед выходом.':
    online?'Подключено':persistence?'Без сети · копия на устройстве':'Нет связи · оставьте вкладку открытой'
  note.disabled=blocked||(!online&&!persistence&&!note.value)
}
async function local(){
  save.disabled=true
  try{
    if(save.checked){
      persistence=new IndexeddbPersistence(cache,doc)
      await persistence.whenSynced
      localStorage.setItem(cache,'1')
    }else{
      localStorage.removeItem(cache)
      await persistence?.destroy()
      persistence=null
      await clearDocument(cache)
    }
    renderStatus()
  }catch{save.checked=false;persistence=null;status.textContent='Не удалось изменить настройки сохранения'}
  finally{save.disabled=false}
}
save.onchange=local
try{save.checked=localStorage.getItem(cache)==='1'}catch{save.disabled=true}
text.observe((event,tx)=>{
  if(tx.origin===note)return
  const a=note.selectionStart,b=note.selectionEnd
  const translate=position=>{
    let offset=0,result=position
    for(const op of event.delta){
      if(op.retain)offset+=op.retain
      if(op.insert&&offset<=position)result+=op.insert.length
      if(op.delete){result-=Math.min(op.delete,Math.max(position-offset,0));offset+=op.delete}
    }
    return result
  }
  note.value=text.toString()
  note.setSelectionRange(translate(a),translate(b))
})
note.oninput=()=>{
  const before=text.toString(),after=note.value
  let start=0,end=0
  while(start<before.length&&before[start]===after[start])start++
  while(end<Math.min(before.length,after.length)-start&&before[before.length-1-end]===after[after.length-1-end])end++
  if(start&&/[\uD800-\uDBFF]/.test(before[start-1]))start--
  if(end&&/[\uDC00-\uDFFF]/.test(before[before.length-end]))end--
  doc.transact(()=>{
    if(before.length>start+end)text.delete(start,before.length-start-end)
    if(after.length>start+end)text.insert(start,after.slice(start,after.length-end))
  },note)
}
function clean(el){
  if(!el||typeof el.id!=='string'||!['rectangle','diamond','ellipse','line','arrow','freedraw','text','frame'].includes(el.type))return null
  return {...el,link:null,customData:undefined}
}
function draw(){
  if(!api)return
  const elements=restoreElements(Array.from(drawing.values(),clean).filter(Boolean),null)
  api.updateScene({elements,captureUpdate:CaptureUpdateAction.NEVER})
}
drawing.observe((e,tx)=>{if(tx.origin!==api)draw()})
function change(elements){
  if(!api||blocked)return
  doc.transact(()=>{
    for(const el of elements){
      const safe=clean(el),previous=drawing.get(el.id)
      if(safe&&(!previous||el.version>previous.version))drawing.set(el.id,safe)
    }
  },api)
}
async function start(){
  if(save.checked)await local()
  const provider=new WebsocketProvider(location.origin.replace(/^http/,'ws')+'/work/live',space,doc,{disableBc:true})
  provider.on('sync',value=>{online=value;renderStatus()})
  provider.on('connection-close',ev=>{
    online=false
    if(ev?.code===1008){blocked=true;provider.disconnect()}
    renderStatus()
  })
  const root=createRoot(document.querySelector('#drawing'))
  root.render(<Excalidraw langCode="ru-RU" excalidrawAPI={value=>{api=value;queueMicrotask(draw)}} onChange={change}
    initialData={{appState:{currentItemFontFamily:2}}}
    UIOptions={{tools:{image:false},canvasActions:{loadScene:false,saveToActiveFile:false,export:false}}}
    onPaste={data=>!data.files?.length} validateEmbeddable={false}/>)
}
start().catch(()=>{status.textContent='Ошибка запуска. Обновите страницу.'})
