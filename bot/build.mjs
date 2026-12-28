import fs from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
const require=createRequire(import.meta.url);
const {build}=createRequire(require.resolve('vite'))('esbuild');
for(const [file,out] of [['server.mjs','service.cjs'],['check.mjs','bot-check.cjs']]){
  if(!fs.existsSync('bot/'+file))continue;
  await build({entryPoints:['bot/'+file],bundle:true,platform:'node',target:'node24',format:'cjs',
    outfile:'dist/'+out,legalComments:'eof',define:{'process.env.NODE_ENV':'"production"'},
    footer:{js:file==='server.mjs'?'if(require.main===module)void module.exports.main(__dirname);':''}});
}
fs.copyFileSync('bot/node_modules/nodemailer/LICENSE','dist/Nodemailer-LICENSE.txt');
const launcher=fs.readFileSync('bot/launcher.cmd','utf8').replace(/^\uFEFF/,'').replace(/\r*\n/g,'\r\n');
fs.writeFileSync('dist/Открыть журналы.cmd',launcher);
fs.writeFileSync('dist/Остановить журналы.cmd',launcher.replace('OG_MODE=start','OG_MODE=stop'));
if(fs.existsSync('bot/guide.html'))fs.copyFileSync('bot/guide.html','dist/Инструкция.html');
