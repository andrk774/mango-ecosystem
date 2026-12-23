"""Rehearse interrupted writes with the real browser flow and simulated flash.
MANGO_IMAGES may contain local dev.bin and s3.bin merged images from Flow.
"""

import os
import shutil
from pathlib import Path
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    page = browser.new_page()
    page.goto("http://127.0.0.1:" + os.getenv("MANGO_PORT", "8790") + "/#Flow")
    page.wait_for_selector("#toolsFlow")
    page.on("dialog", lambda d: d.accept())
    page.evaluate(
        """()=>{
      const port={getInfo:()=>({usbVendorId:1,usbProductId:2})};
      Object.defineProperty(navigator,'serial',{value:{requestPort:async()=>port}});
      const file=document.createElement('input');
      file.type="file"; file.id="testFile"; document.body.append(file);
      window.rehearse=async board=>{
        const file=document.querySelector('#testFile').files[0];
        const image=file?new Uint8Array(await file.arrayBuffer()):new Uint8Array(4194304).fill(0x5a);
        if(image.length!==4194304)throw Error("Expected 4 MiB");
        if(!file){
          const table=image.subarray(0x8000,0x9000);
          table.fill(255);
          table.set([170,80,1,2,0,144,0,0,0,80,0,0,110,118,115,0]);
          table.set([170,80,0,16,0,0,1,0,0,0,16,0,97,112,112,0],32);
        }
        const memory=new Uint8Array(image.length).fill(255);
        let close=0,boot=0,limit=0,writes=0;
        LabKit.Transport.prototype.disconnect=async()=>{close++};
        Object.assign(LabKit.ESPLoader.prototype,{
          async main(){this.chip={CHIP_NAME:board==="dev"?"ESP32":"ESP32-S3"}},
          async detectFlashSize(){return "4MB"},
          async readFlash(offset,size){
            if(offset!==0x8000||size!==4096)throw Error("Partition table");
            return memory.slice(offset,offset+size);
          },
          async writeFlash(props){
            writes++;
            const [{address,data}]=props.fileArray;
            if(address!==0 || props.eraseAll || !props.compress) throw Error("Unexpected flash options");
            memory.set(data.subarray(0,limit));
            if(limit<data.length)throw Error("Simulated interruption");
          },
          async after(){boot++}
        });
        const log=()=>engineeringData().flashes[0];
        memory.set(image);
        const ask=window.confirm;
        let warning="";
        window.confirm=msg=>{warning=msg;return false};
        try{await flash(board,image,()=>{})}finally{window.confirm=ask}
        if(!warning.includes("nvs")||writes||boot||close!==1)throw Error("Unsafe settings write");
        close=0;
        for(const cut of [0,4096,32768,65536,image.length-1]){
          memory.fill(255); limit=cut;
          const before=boot;
          try{await flash(board,image,()=>{});throw Error("Should fail")}
          catch(e){if(!e.message.includes("Simulated interruption")) throw e}
          if(log().board!==board || !log().result.startsWith("error") || boot!==before)throw Error("False success");
          claimStudioPort(port)();
          limit=image.length;
          await flash(board,image,()=>{});
          if(boot!==before+1 || close!==writes || log().result!=="write complete" ||
             !memory.every((v,i)=>v===image[i])) throw Error("Recovery mismatch");
        }
        return [writes,close,boot];
      }
    }"""
    )
    for board in ("dev", "s3"):
        images = os.getenv("MANGO_IMAGES")
        if images:
            page.set_input_files("#testFile", Path(images) / (board + ".bin"))
        assert page.evaluate("board=>rehearse(board)", board) == [10, 10, 5]
        print(
            board,
            "compiled" if images else "fixture",
            "· 5 simulated interruptions + full rewrites OK",
        )
    browser.close()
