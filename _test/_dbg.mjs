import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const ws = path.resolve(path.dirname(process.execPath), '..', '..', 'workspace', 'node_modules');
const jsdomMod = await import(pathToFileURL(path.join(ws, 'jsdom', 'lib', 'api.js')).href);
const { JSDOM, VirtualConsole } = jsdomMod;
const vc = new VirtualConsole();
vc.on('jsdomError', (e) => console.log('[jsdomError]', e.message));
const SRC = fs.readFileSync('E:/Projects/ST创作/世界基底（自动）/世界基底-自动-设定编辑器脚本.js','utf8');
const parentDom = new JSDOM('<!doctype html><html><body id="toppage"></body></html>', { virtualConsole: vc });
const parentWin = parentDom.window;
const iframeDom = new JSDOM('<!doctype html><html><body id="scripthost"></body></html>', { virtualConsole: vc });
const iframeWin = iframeDom.window;
Object.defineProperty(iframeWin, 'parent', { value: parentWin, configurable: true });
const meta = {};
const ctx = { chatMetadata: meta, getCurrentChatId: () => 'c1', chat: [{is_user:true,mes:'开始'}],
  event_types:{MESSAGE_RECEIVED:'mr',CHAT_CHANGED:'cc',CHAT_LOADED:'cl',GENERATION_AFTER_COMMANDS:'g',MESSAGE_SWIPED:'ms'},
  extension_prompt_types:{NONE:-1,IN_CHAT:1,BEFORE_PROMPT:2},
  eventSource:{on(){},removeListener(){}}, setExtensionPrompt(){}, saveMetadata(){} };
const btnHandlers = {};
parentWin.toastr = { info(){},success(m){console.log('toast:',m)},warning(m){console.log('warn:',m)},error(m){console.log('err:',m)} };
parentWin.prompt = ()=>'x'; parentWin.confirm = ()=>true;
const sandbox = { SillyTavern:{getContext:()=>ctx}, console, window:iframeWin, document:iframeWin.document,
  navigator:iframeWin.navigator, appendInexistentScriptButtons(){}, eventOnButton:(n,cb)=>{btnHandlers[n]=cb;} };
sandbox.globalThis = sandbox; sandbox.addEventListener = ()=>{};
new Function('globalThis','window','document','navigator','SillyTavern','console','appendInexistentScriptButtons','eventOnButton', SRC)
  (sandbox, iframeWin, iframeWin.document, iframeWin.navigator, sandbox.SillyTavern, console, sandbox.appendInexistentScriptButtons, sandbox.eventOnButton);
btnHandlers['编辑世界基底（自动）']();
const P = () => parentWin.document.getElementById('sjda-panel');
console.log('tabs =', Array.from(P().querySelectorAll('[data-sjda-tab]')).map(t=>t.getAttribute('data-sjda-tab')+':'+t.className));
const tab = P().querySelector('[data-sjda-tab="cur"]');
tab.dispatchEvent(new parentWin.MouseEvent('click',{bubbles:true}));
console.log('after =', P().querySelector('[data-sjda-tab="cur"]').className);
console.log('cards =', P().querySelectorAll('.sjda-card').length);
console.log('toolrow =', !!P().querySelector('.sjda-toolrow'));
console.log('body =', P().querySelector('[data-sjda-body]').innerHTML.slice(0,160));
