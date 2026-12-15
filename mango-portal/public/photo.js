// Image data never leaves the current tab. Ignore fully transparent pixels.
export function analyse(data){
 let count=0,light=0;
 const levels=new Uint32Array(256),bins=new Map();
 for(let i=0;i<data.length;i+=4){
  if(!data[i+3])continue;
  const r=data[i],g=data[i+1],b=data[i+2],value=Math.round(.2126*r+.7152*g+.0722*b);
  levels[value]++;light+=value;count++;
  const key=(r>>5)*64+(g>>5)*8+(b>>5);
  if(!bins.has(key))bins.set(key,[0,0,0,0]);
  const bin=bins.get(key);bin[0]++;bin[1]+=r;bin[2]+=g;bin[3]+=b;
 }
 if(!count)throw Error('В кадре нет видимых пикселей.');
 const percentile=f=>{
  let n=0;
  for(let i=0;i<256;i++){n+=levels[i];if(n>=count*f)return i;}
 };
 const colors=[...bins.values()].sort((a,b)=>b[0]-a[0]).slice(0,6)
  .map(([n,...rgb])=>'#'+rgb.map(c=>Math.round(c/n).toString(16).padStart(2,'0')).join(''));
 return {brightness:Math.round(light/count/2.55),low:percentile(.02),high:percentile(.98),colors};
}

// Tone mapping and a five-point sharpening kernel read the original pixels on every pass.
export function processPhoto(input,output,width,{light,contrast,color,sharp}){
 const row=width*4,gain=1+contrast/100,saturation=1+color/100,kernel=sharp/200;
 for(let i=0;i<input.length;i+=4){
  output[i+3]=input[i+3];
  const gray=.2126*input[i]+.7152*input[i+1]+.0722*input[i+2];
  const inside=kernel&&i>=row&&i<input.length-row&&i%row!==0&&(i+4)%row!==0
   &&input[i-1]&&input[i+7]&&input[i-row+3]&&input[i+row+3];
  for(let j=i;j<i+3;j++){
   const edge=inside?4*input[j]-input[j-4]-input[j+4]-input[j-row]-input[j+row]:0;
   output[j]=128+(gray+saturation*(input[j]-gray)-128)*gain+light+kernel*edge;
  }
 }
}
const range=(key,title,min,max,start)=>`<label><span class="line">${title}<output for="${key}">${start}</output></span>
 <input type="range" min="${min}" max="${max}" value="${start}" id="${key}"></label>`;
const controls={
 enhance:`<div class="actions"><button type="button" id="auto">Автокоррекция</button>
  <button type="reset">Сбросить</button></div>${range('light','Яркость',-100,100,0)}
  ${range('contrast','Контраст',-80,100,0)}${range('color','Насыщенность',-100,100,0)}
  ${range('sharp','Резкость',0,100,0)}<button type="button" id="before" aria-pressed="false">Показать оригинал</button>`,
 studio:`<label>Основа<select id="mode"><option value="name">Инициалы</option><option value="image">Снимок</option></select></label>
  <div class="stack" id="initials"><label>Имя или инициалы<input id="name" maxlength="60" placeholder="Имя Фамилия"></label>
  <label>Цвет фона<input type="color" value="#196555" id="bg"></label></div>
  <div class="stack" id="crop" hidden>${range('zoom','Масштаб, %',100,300,100)}${range('x','По горизонтали',0,100,50)}${range('y','По вертикали',0,100,50)}</div>
  <label>Форма<select id="shape"><option value="circle">Круг</option><option value="square">Квадрат</option></select></label>
  <p>PNG · 768 × 768 пикселей</p>`,
 vision:`<h2>Анализ цвета</h2><div id="analysis" class="stack"><p>Загрузите фотографию, чтобы увидеть оценку освещения и основные цвета.</p></div>`
};
export function photoTools({root,page,message,download}){
 const $=s=>root.querySelector(s),num=id=>Number($('#'+id).value);
 const avatar=page==='studio',vision=page==='vision';
 root.innerHTML=`<section id="photo"><div class="panel stack" id="previewArea">
  <label>Выберите изображение<input type="file" id="file" accept="image/jpeg,image/png,image/webp"></label>
  <small>JPEG, PNG или WebP · до 12 МБ и 24 Мп. Обработка в пределах 2048 пикселей по длинной стороне.</small>
  <div class="placeholder">${avatar?'Введите имя или выберите фото':'Здесь появится ваш снимок'}</div>
  <canvas hidden id="preview" aria-label="Предпросмотр результата"></canvas><small id="size"></small>
  </div><form id="controls" class="panel stack">${controls[page]}
  <button id="export" type="button" class="primary" disabled>${vision?'Скачать отчёт JSON':'Скачать PNG'}</button></form></section>`;
 const canvas=$('#preview'),ctx=canvas.getContext('2d',{willReadFrequently:true});
 const form=$('#controls');
 let bitmap=null,original,report,sourceSize,showBefore=false,frame,loading=0;
 const before=value=>{
  showBefore=value;
  $('#before').textContent=value?'Вернуться к обработке':'Показать оригинал';
  $('#before').setAttribute('aria-pressed',String(value));
 };
 function preview(ready){
  canvas.hidden=!ready;$('.placeholder').hidden=ready;
  $('#export').disabled=!ready||showBefore;
 }
 function drawAvatar(){
  canvas.width=canvas.height=768;
  const photo=$('#mode').value==='image';
  $('#crop').hidden=!photo;$('#initials').hidden=photo;
  const name=$('#name').value.trim().split(/\s+/);
  const text=(name.length>1?name.slice(0,2).map(s=>Array.from(s)[0]).join(''):Array.from(name[0]).slice(0,2).join('')).toUpperCase();
  if(photo?!bitmap:!text){preview(false);return;}
  if($('#shape').value==='circle'){
   ctx.beginPath();ctx.arc(384,384,384,0,2*Math.PI);ctx.clip();
  }
  if(photo){
   const side=Math.min(bitmap.width,bitmap.height)*100/num('zoom');
   ctx.drawImage(bitmap,(bitmap.width-side)*num('x')/100,(bitmap.height-side)*num('y')/100,side,side,0,0,768,768);
  }else{
   const bg=$('#bg').value;
   ctx.fillStyle=bg;ctx.fillRect(0,0,768,768);
   const channels=bg.slice(1).match(/../g).map(s=>parseInt(s,16));
   ctx.fillStyle=channels[0]*.299+channels[1]*.587+channels[2]*.114>154?'#0b2020':'white';
   ctx.textBaseline='middle';ctx.textAlign='center';ctx.font='700 324px system-ui';ctx.fillText(text,384,390,560);
  }
  preview(true);
 }
 function draw(){
  for(const el of form.querySelectorAll('input[type=range]'))$('output[for='+el.id+']').value=el.value;
  if(avatar)return drawAvatar();
  if(!original)return;
  if(vision){
   $('#analysis').innerHTML=`<p>Яркость · <strong>${report.brightness}%</strong></p>
    <p>Диапазон яркости 96% видимых пикселей · ${report.low}–${report.high} из 255</p>
    <p>${report.brightness<30?'Снимок тёмный. Попробуйте увеличить яркость.':report.brightness>80?'Кадр светлый. Проверьте детали в светах.':'Яркость в среднем диапазоне.'}
    ${report.high-report.low<60?'Низкий контраст. Попробуйте автокоррекцию в Enhance.':''}</p>
    <h3>Частые цвета</h3><canvas id="palette" width="600" height="90"></canvas>
    <p>${report.colors.join(' · ')}</p><a href="/work/enhance">Перейти в Enhance →</a>`;
   const palette=$('#palette').getContext('2d'),width=600/report.colors.length;
   report.colors.forEach((color,i)=>{palette.fillStyle=color;palette.fillRect(i*width,0,width,90);});
  }else if(showBefore)ctx.putImageData(original,0,0);
  else{
   const result=ctx.createImageData(canvas.width,canvas.height);
   processPhoto(original.data,result.data,canvas.width,{light:num('light'),contrast:num('contrast'),color:num('color'),sharp:num('sharp')});
   ctx.putImageData(result,0,0);
  }
  preview(true);
 }
 form.onsubmit=e=>e.preventDefault();
 form.oninput=()=>{if(showBefore)before(false);cancelAnimationFrame(frame);frame=requestAnimationFrame(draw);};
 form.onreset=()=>{before(false);requestAnimationFrame(draw);};
 if(page==='enhance'){
  $('#before').onclick=()=>{before(!showBefore);draw();};
  $('#auto').onclick=()=>{
   if(!report){message('Выберите снимок.',true);return;}
   const gain=Math.min(1.8,Math.max(1,225/(report.high-report.low||225)));
   $('#contrast').value=Math.round((gain-1)*100);
   $('#light').value=Math.round((128-(report.high+report.low)/2)*gain*.7);
   $('#color').value=8;$('#sharp').value=18;
   before(false);draw();
  };
 }
 $('#file').onchange=async e=>{
  const file=e.target.files[0];
  if(!file)return;
  e.target.value='';
  const version=++loading;
  let next;
  try{
   if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>12*1024*1024)throw Error();
   next=await createImageBitmap(file);
   if(version!==loading)return;
   const {width,height}=next;
   if(width*height>24000000||Math.max(width,height)>16000)throw Error();
   const factor=Math.min(1,2048/Math.max(width,height));
   const scratch=document.createElement('canvas');
   scratch.width=Math.max(1,Math.round(width*factor));scratch.height=Math.max(1,Math.round(height*factor));
   const context=scratch.getContext('2d');
   context.drawImage(next,0,0,scratch.width,scratch.height);
   const pixels=context.getImageData(0,0,scratch.width,scratch.height);
   const stats=analyse(pixels.data);
   sourceSize={width,height};bitmap=scratch;original=pixels;report=stats;
   $('#size').textContent='Исходник '+width+' × '+height+(avatar?'':' · Обработка '+scratch.width+' × '+scratch.height);
   if(avatar)$('#mode').value='image';
   else{
    canvas.width=scratch.width;canvas.height=scratch.height;ctx.putImageData(original,0,0);
    if(!vision)form.reset();
   }
   message('');draw();
  }catch{
   if(version===loading)message('Не удалось прочитать снимок. Выберите видимое изображение допустимого размера.',true);
  }finally{next?.close();}
 };
 $('#export').onclick=()=>{
  if(vision)return download(JSON.stringify({sourceSize,processed:{width:canvas.width,height:canvas.height},...report},null,2),'mango-vision.json');
  draw();
  if(!canvas.hidden&&!showBefore)canvas.toBlob(blob=>blob?download(blob,'mango-'+page+'.png'):message('Сохранение не удалось.',true));
 };
}
