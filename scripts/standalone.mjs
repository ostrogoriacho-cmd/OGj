// Make a single local demo. Fail if Vite starts producing extra lazy chunks.
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const dir = fileURLToPath(new URL('../dist/',import.meta.url));
const read = f=>fs.readFileSync(path.join(dir,f),'utf8');
const files = fs.readdirSync(path.join(dir,'assets'));
if(files.length!==2 || !files.some(x=>x.endsWith('.js')) || !files.some(x=>x.endsWith('.css'))) {
  throw Error('Expected exactly one JS bundle and one stylesheet');
}
const js = read('assets/'+files.find(x=>x.endsWith('.js'))).replaceAll('</script','<\\/script');
const css = read('assets/'+files.find(x=>x.endsWith('.css')));
const html=read('index.html')
  .replace(/<script [^>]+><\/script>/,'')
  .replace(/<link rel="stylesheet".+?>/,()=>'<style>'+css+'</style>')
  .replace('</body>',()=>'<script type="module">'+js+'</script></body>');
if (html.includes('/assets/') || !html.includes('type="module"')) throw Error('Packing failed');
const license=fs.readFileSync(path.join(dir,'../src/Liberation-OFL.txt'),'utf8');
fs.writeFileSync(path.join(dir,'OG-Journals.html'),html+'\n<!-- Liberation Sans\n'+license+'\n-->');
