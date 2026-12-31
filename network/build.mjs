import {build} from 'esbuild';
import {cpSync,mkdirSync,existsSync} from 'node:fs';
mkdirSync('dist/server',{recursive:true});
const parts={};
for(const name of ['client','world']){
  const bundle=await build({entryPoints:['worker/'+name+'.js'],bundle:true,format:'esm',write:false,
    external:['/town.js'],minify:name==='world',legalComments:'inline'});
  parts[name]=bundle.outputFiles[0].text;
}
await build({entryPoints:['worker/index.js'],bundle:true,format:'esm',outfile:'dist/server/index.js',
  plugins:[{name:'embed',setup(b){
    b.onResolve({filter:/^\.\/(client|world)\.txt$/},a=>({path:a.path.slice(2,-4),namespace:'ui'}));
    b.onLoad({filter:/.*/,namespace:'ui'},a=>({contents:parts[a.path],loader:'text'}));
  }}],loader:{'.html':'text','.css':'text'}});
cpSync('drizzle','dist/drizzle',{recursive:true});
if(existsSync('.openai/hosting.json'))cpSync('.openai','dist/.openai',{recursive:true});
