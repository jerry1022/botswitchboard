import {build} from 'esbuild';
import {cpSync,mkdirSync,existsSync} from 'node:fs';
mkdirSync('dist/server',{recursive:true});
const client=await build({entryPoints:['worker/client.js'],bundle:true,format:'esm',write:false});
await build({entryPoints:['worker/index.js'],bundle:true,format:'esm',outfile:'dist/server/index.js',plugins:[{name:'embed',setup(b){b.onResolve({filter:/client\.txt$/},()=>({path:'client',namespace:'ui'}));b.onLoad({filter:/.*/,namespace:'ui'},()=>({contents:client.outputFiles[0].text,loader:'text'}));}}],loader:{'.html':'text','.txt':'text','.css':'text'}});
cpSync('drizzle','dist/drizzle',{recursive:true});
if(existsSync('.openai/hosting.json'))cpSync('.openai','dist/.openai',{recursive:true});
