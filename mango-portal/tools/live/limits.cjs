'use strict'
// The gateway and application must agree on one canonical workspace key.
function workspace(url) {
  const ids=url.searchParams.getAll('space')
  return ids.length===1&&/^[1-9]\d{0,12}$/.test(ids[0])?Number(ids[0]):null
}

// Account for in-flight authorizations before awaiting Redis. Reserve a room
// only after membership is checked. Releases are safe on both error and close.
function capacity({connections=96,perMember=6,perSpace=32,spaces=48,handshakes=16}={}){
  let active=0,pending=0
  const users=new Map(),rooms=new Map()
  function adjust(map,key,delta){
    const count=(map.get(key)||0)+delta
    if(count)map.set(key,count)
    else map.delete(key)
  }
  function begin(){
    if(pending>=handshakes||active+pending>=connections)return null
    pending++
    let state='waiting',owner,room
    function release(){
      if(state==='waiting')pending--
      if(state==='active'){
        active--
        adjust(users,owner,-1)
        adjust(rooms,room,-1)
      }
      state='closed'
    }
    function confirm(id,space){
      if(state!=='waiting')return false
      if(!id||(users.get(id)||0)>=perMember||(rooms.get(space)||0)>=perSpace||
        (!rooms.has(space)&&rooms.size>=spaces)){
        release()
        return false
      }
      owner=id
      room=space
      state='active'
      pending--
      active++
      adjust(users,owner,1)
      adjust(rooms,room,1)
      return true
    }
    return {confirm,release}
  }
  return {begin}
}
module.exports={capacity,workspace}
