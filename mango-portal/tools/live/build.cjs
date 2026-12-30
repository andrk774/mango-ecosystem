const {buildSync}=require('esbuild')
const {mkdirSync,copyFileSync,cpSync}=require('node:fs')
process.chdir(__dirname)
const common={absWorkingDir:__dirname,conditions:['production'],bundle:true,minify:true,legalComments:'eof',define:{'process.env.NODE_ENV':'"production"'}}
const out='../../public/live'
mkdirSync(out,{recursive:true})
copyFileSync('index.html',out+'/index.html')
const fs=require('node:fs')
const source='node_modules/@excalidraw/excalidraw/dist/prod/fonts'
const index={},files=[]
let offset=65536
for(const file of fs.readdirSync(source,{recursive:true}).filter(f=>f.endsWith('.woff2')).sort()){
  const font=fs.readFileSync(source+'/'+file)
  index['fonts/'+file.replaceAll('\\','/')]=[offset,font.length]
  offset+=font.length
  files.push(font)
}
const header=Buffer.from(JSON.stringify(index).padEnd(65536,' '))
if(header.length!==65536)throw Error('Expand the font index before building')
fs.writeFileSync(out+'/fonts.bin',Buffer.concat([header,...files]))
buildSync({...common,entryPoints:['app.jsx'],outfile:out+'/app.js',platform:'browser',target:'es2022',
  banner:{js:'window.EXCALIDRAW_ASSET_PATH="/work/live/";'},loader:{'.woff2':'dataurl'}})
buildSync({...common,entryPoints:['hub.cjs'],outfile:'../../src/live-hub.cjs',platform:'node',target:'node24',external:['bufferutil','utf-8-validate']})

// Pin the fallback to our authenticated origin as well as the primary font path.
const path=out+'/app.js'
const app=fs.readFileSync(path,'utf8')
const start=app.indexOf('`https://esm.sh/')
const end=app.indexOf('/dist/prod/`',start)
if(start<0||end<start||end-start>200)throw Error('Check font fallback')
fs.writeFileSync(path,app.slice(0,start)+'(location.origin+"/work/live/")'+app.slice(end+12))
