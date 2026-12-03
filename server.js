// VEVA NODE — panel server mini untuk Termux. Tanpa npm install.
// Jalankan: VEVA_PASS=passwordmu node server.js   (butuh Node >= 22.5 untuk fitur Database)
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'),
  cp = require('child_process'), crypto = require('crypto');

const PORT = +process.env.PORT || 8080;
const ROOT = path.resolve(process.env.VEVA_ROOT || os.homedir());
const DATA = path.join(__dirname, 'data'), WWW = path.join(DATA, 'www');
fs.mkdirSync(WWW, { recursive: true });
if (!fs.existsSync(path.join(WWW, 'index.html')))
  fs.writeFileSync(path.join(WWW, 'index.html'), '<h1>VEVA NODE site aktif</h1>');
const PASS = process.env.VEVA_PASS || crypto.randomBytes(4).toString('hex');
const TOKEN = crypto.createHash('sha256').update('veva:' + PASS).digest('hex');
let db = null;
try { db = new (require('node:sqlite').DatabaseSync)(path.join(DATA, 'veva.db')); } catch (e) {}

// ---- monitoring ----
let cpuPct = 0, last = cpuTimes();
function cpuTimes() { let i = 0, t = 0; for (const c of os.cpus()) { for (const k in c.times) t += c.times[k]; i += c.times.idle; } return { i, t }; }
setInterval(() => { const n = cpuTimes(); cpuPct = Math.round(100 * (1 - (n.i - last.i) / ((n.t - last.t) || 1))); last = n; }, 2000);
const sh = (c, ms = 4000) => new Promise(r => cp.exec(c, { timeout: ms }, (e, o) => r(e ? '' : o)));
async function stats() {
  const df = (await sh('df -k "' + ROOT + '" | tail -1')).trim().split(/\s+/);
  let bat = null; try { bat = JSON.parse(await sh('termux-battery-status')); } catch (e) {}
  const ip = [].concat(...Object.values(os.networkInterfaces())).filter(x => x.family === 'IPv4' && !x.internal).map(x => x.address);
  return { cpu: cpuPct, load: os.loadavg(), cores: os.cpus().length, memTotal: os.totalmem(), memFree: os.freemem(),
    uptime: os.uptime(), disk: df.length > 4 ? { total: +df[1] * 1024, used: +df[2] * 1024 } : null, bat, ip, node: process.version,
    procs: (await sh('ps -A -o pid,rss,args 2>/dev/null | head -12')).trim() };
}

// ---- helpers ----
function safe(p) {
  const r = path.resolve(ROOT, String(p || '').replace(/^\/+/, ''));
  if (r !== ROOT && !r.startsWith(ROOT + path.sep)) throw new Error('Di luar ROOT');
  return r;
}
const body = (req, max = 2e8) => new Promise((ok, no) => { const a = []; let n = 0;
  req.on('data', d => { n += d.length; if (n > max) { no(new Error('Terlalu besar')); req.destroy(); } else a.push(d); });
  req.on('end', () => ok(Buffer.concat(a))); req.on('error', no); });
const json = async req => { try { return JSON.parse((await body(req, 5e6)).toString() || '{}'); } catch (e) { return {}; } };
const send = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.txt': 'text/plain' };

// ---- process manager (project tetap hidup + auto-restart) ----
const APPS_F = path.join(DATA, 'apps.json'), run = {};
let apps = []; try { apps = JSON.parse(fs.readFileSync(APPS_F, 'utf8')); } catch (e) {}
const saveApps = () => fs.writeFileSync(APPS_F, JSON.stringify(apps, null, 1));
function startApp(a) {
  const r = run[a.id] = run[a.id] || { logs: [], restarts: 0 };
  if (r.proc) return;
  r.stopped = false; r.started = Date.now();
  const log = d => { for (const l of String(d).split('\n')) if (l) r.logs.push(l); if (r.logs.length > 300) r.logs.splice(0, r.logs.length - 300); };
  let c; try { c = cp.spawn('sh', ['-c', a.cmd], { cwd: safe(a.cwd), detached: true, env: process.env }); } catch (e) { log('ERR ' + e.message); return; }
  r.proc = c; c.stdout.on('data', log); c.stderr.on('data', log);
  c.on('error', e => log('ERR ' + e.message));
  c.on('close', code => {
    r.proc = null; log('[exit ' + code + ']');
    if (Date.now() - r.started > 60000) r.restarts = 0;
    if (!r.stopped && a.auto) { r.restarts++; r.timer = setTimeout(() => { if (apps.find(x => x.id === a.id)) startApp(a); }, Math.min(3000 * r.restarts, 30000)); }
  });
}
function stopApp(id) { const r = run[id]; if (!r) return; r.stopped = true; clearTimeout(r.timer); if (r.proc) { try { process.kill(-r.proc.pid); } catch (e) { try { r.proc.kill(); } catch (x) {} } } }
apps.filter(a => a.auto !== false).forEach(startApp);
process.on('uncaughtException', e => console.error('uncaught:', e.message));
for (const sg of ['SIGINT', 'SIGTERM']) process.on(sg, () => { Object.keys(run).forEach(stopApp); setTimeout(() => process.exit(0), 400); });

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'), p = u.pathname;
  try {
    if (p === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(HTML); }
    if (p.startsWith('/site/')) { // hosting statis dari data/www
      let f = path.join(WWW, decodeURIComponent(p.slice(6)) || 'index.html');
      if (!f.startsWith(WWW)) { res.writeHead(403); return res.end(); }
      if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
      if (!fs.existsSync(f)) { res.writeHead(404); return res.end('404'); }
      res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); return fs.createReadStream(f).pipe(res);
    }
    if (p === '/api/login') { const b = await json(req); return b.pass === PASS ? send(res, 200, { token: TOKEN }) : send(res, 401, { error: 'salah' }); }
    if ((req.headers['x-token'] || u.searchParams.get('t')) !== TOKEN) return send(res, 401, { error: 'unauthorized' });

    if (p === '/api/stats') return send(res, 200, await stats());
    if (p === '/api/fs/list') {
      const d = safe(u.searchParams.get('path'));
      const items = fs.readdirSync(d, { withFileTypes: true }).map(e => { let s = {}; try { s = fs.statSync(path.join(d, e.name)); } catch (x) {}
        return { name: e.name, dir: e.isDirectory(), size: s.size || 0, mtime: s.mtimeMs || 0 }; })
        .sort((a, b) => b.dir - a.dir || a.name.localeCompare(b.name));
      return send(res, 200, { path: path.relative(ROOT, d), items });
    }
    if (p === '/api/fs/read') { const f = safe(u.searchParams.get('path'));
      if (fs.statSync(f).size > 2e6) return send(res, 400, { error: 'File >2MB, pakai download' });
      return send(res, 200, { text: fs.readFileSync(f, 'utf8') }); }
    if (p === '/api/fs/write') { const b = await json(req); fs.writeFileSync(safe(b.path), b.text || ''); return send(res, 200, { ok: 1 }); }
    if (p === '/api/fs/mkdir') { const b = await json(req); fs.mkdirSync(safe(b.path), { recursive: true }); return send(res, 200, { ok: 1 }); }
    if (p === '/api/fs/delete') { const b = await json(req); const f = safe(b.path); if (f === ROOT) throw new Error('Tidak boleh'); fs.rmSync(f, { recursive: true, force: true }); return send(res, 200, { ok: 1 }); }
    if (p === '/api/fs/rename') { const b = await json(req); fs.renameSync(safe(b.from), safe(b.to)); return send(res, 200, { ok: 1 }); }
    if (p === '/api/fs/download') { const f = safe(u.searchParams.get('path'));
      res.writeHead(200, { 'content-disposition': 'attachment; filename="' + path.basename(f) + '"' }); return fs.createReadStream(f).pipe(res); }
    if (p === '/api/fs/upload') { const f = safe(u.searchParams.get('path')); fs.writeFileSync(f, await body(req)); return send(res, 200, { ok: 1 }); }

    if (p === '/api/term') { // streaming output
      const b = await json(req);
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-cache' });
      const c = cp.spawn('sh', ['-c', b.cmd || 'true'], { cwd: safe(b.cwd), env: process.env });
      const kill = setTimeout(() => c.kill('SIGKILL'), 300000);
      c.stdout.pipe(res, { end: false }); c.stderr.pipe(res, { end: false });
      c.on('close', code => { clearTimeout(kill); res.end('\n[exit ' + code + ']'); });
      res.on('close', () => c.kill());
      return;
    }
    if (p === '/api/db') {
      if (!db) return send(res, 400, { error: 'node:sqlite tidak ada. Update Node (pkg upgrade nodejs), butuh >= 22.5' });
      const b = await json(req), sql = String(b.sql || '').trim();
      try {
        if (/^(select|pragma|with|explain)/i.test(sql)) return send(res, 200, { rows: db.prepare(sql).all() });
        const r = db.prepare(sql).run(); return send(res, 200, { info: 'OK, changes: ' + r.changes });
      } catch (e) { return send(res, 400, { error: e.message }); }
    }
    if (p === '/api/apps') return send(res, 200, apps.map(a => { const r = run[a.id] || {}; return Object.assign({}, a, { running: !!r.proc, pid: r.proc && r.proc.pid, restarts: r.restarts || 0, uptime: r.proc ? (Date.now() - r.started) / 1000 : 0 }); }));
    if (p === '/api/apps/save') { const b = await json(req); if (!b.cmd) throw new Error('Perintah kosong');
      const a = { id: crypto.randomBytes(3).toString('hex'), name: b.name || b.cmd.slice(0, 20), cmd: b.cmd, cwd: b.cwd || '', auto: b.auto !== false };
      safe(a.cwd); apps.push(a); saveApps(); startApp(a); return send(res, 200, { ok: 1 }); }
    if (p === '/api/apps/act') { const b = await json(req), a = apps.find(x => x.id === b.id); if (!a) throw new Error('App tidak ada');
      if (b.act === 'stop') stopApp(a.id);
      else if (b.act === 'start') startApp(a);
      else if (b.act === 'restart') { stopApp(a.id); setTimeout(() => startApp(a), 800); }
      else if (b.act === 'delete') { stopApp(a.id); apps = apps.filter(x => x !== a); delete run[a.id]; saveApps(); }
      return send(res, 200, { ok: 1 }); }
    if (p === '/api/apps/logs') { const r = run[u.searchParams.get('id')]; return send(res, 200, { logs: r ? r.logs.join('\n') : '' }); }
    send(res, 404, { error: 'not found' });
  } catch (e) { if (!res.headersSent) send(res, 500, { error: e.message }); else res.end(); }
}).listen(PORT, '0.0.0.0', () => {
  console.log('\n VEVA NODE aktif di port ' + PORT + '\n Password : ' + PASS + '\n ROOT     : ' + ROOT + '\n Site     : /site/  (folder data/www)\n');
});

const HTML = `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>VEVA NODE</title><style>
:root{--t:#f4f7ff;--m:rgba(235,242,255,.62);--a:#7df9c8;--r:#ff7a8a;--gb:rgba(255,255,255,.22)}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
body{margin:0;min-height:100vh;color:var(--t);font:14px/1.45 -apple-system,system-ui,sans-serif;padding-bottom:104px;background:#070b1a;overflow-x:hidden}
body::before{content:"";position:fixed;inset:-25%;z-index:-1;background:radial-gradient(40% 35% at 20% 20%,#6a5cff 0,transparent 70%),radial-gradient(35% 40% at 80% 25%,#00c8ff 0,transparent 70%),radial-gradient(40% 40% at 70% 85%,#ff4fa3 0,transparent 70%),radial-gradient(35% 35% at 15% 80%,#2dffb0 0,transparent 70%);filter:blur(36px) saturate(150%);opacity:.8;animation:fl 24s ease-in-out infinite alternate}
@keyframes fl{to{transform:translate(5%,-4%) rotate(10deg) scale(1.15)}}
header{padding:20px 18px 12px;font-weight:800;font-size:19px;letter-spacing:.2em;background:linear-gradient(90deg,#fff,var(--a));-webkit-background-clip:text;background-clip:text;color:transparent}
section{display:none;padding:0 14px}section.on{display:block;animation:in .35s ease}
@keyframes in{from{opacity:0;transform:translateY(8px)}}
.card,nav{background:linear-gradient(135deg,rgba(255,255,255,.17),rgba(255,255,255,.05));-webkit-backdrop-filter:blur(26px) saturate(190%);backdrop-filter:blur(26px) saturate(190%);border:1px solid var(--gb);box-shadow:0 10px 34px rgba(0,0,0,.3),inset 0 1px 0 rgba(255,255,255,.45),inset 0 -1px 0 rgba(255,255,255,.07)}
.card{border-radius:24px;padding:14px;margin-bottom:12px}
nav{position:fixed;left:12px;right:12px;bottom:14px;display:flex;padding:6px;border-radius:28px;z-index:9}
nav button{flex:1;padding:11px 0;background:none;border:0;color:var(--m);font-size:12px;border-radius:22px;transition:.25s}
nav button.on{color:#fff;font-weight:700;background:rgba(255,255,255,.2);box-shadow:inset 0 1px 0 rgba(255,255,255,.5),0 2px 10px rgba(0,0,0,.2)}
.bar{height:10px;background:rgba(255,255,255,.12);border-radius:6px;overflow:hidden;margin:6px 0 10px;box-shadow:inset 0 1px 3px rgba(0,0,0,.3)}
.bar i{display:block;height:100%;border-radius:6px;background:linear-gradient(90deg,#7df9c8,#4fc3ff);box-shadow:0 0 12px rgba(125,249,200,.6);transition:width .6s}
button.b{background:linear-gradient(180deg,rgba(255,255,255,.32),rgba(255,255,255,.1));color:#fff;border:1px solid rgba(255,255,255,.35);border-radius:14px;padding:9px 14px;font-weight:600;margin:3px 3px 3px 0;box-shadow:inset 0 1px 0 rgba(255,255,255,.5),0 4px 14px rgba(0,0,0,.2);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px)}
button.b:active{transform:scale(.96)}button.d{background:linear-gradient(180deg,rgba(255,122,138,.55),rgba(255,122,138,.2))}
input,textarea{width:100%;background:rgba(0,0,0,.25);color:var(--t);border:1px solid rgba(255,255,255,.2);border-radius:14px;padding:11px 12px;font:13px ui-monospace,monospace;outline:0;margin-bottom:4px}
input:focus,textarea:focus{border-color:var(--a);box-shadow:0 0 0 3px rgba(125,249,200,.2)}
textarea{min-height:140px}
pre{background:rgba(0,0,0,.35);border:1px solid rgba(255,255,255,.1);border-radius:14px;padding:11px;overflow:auto;max-height:50vh;font-size:12px;white-space:pre-wrap;word-break:break-all;margin:8px 0 0}
.row{display:flex;align-items:center;gap:10px;padding:11px 4px;border-bottom:1px solid rgba(255,255,255,.1)}.row span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.row small,small{color:var(--m)}.row a{padding:4px}
table{border-collapse:collapse;font-size:12px}td,th{border:1px solid rgba(255,255,255,.15);padding:5px 9px;text-align:left}.sc{overflow:auto}
.pill{font-size:11px;padding:2px 9px;border-radius:20px;margin-left:6px;border:1px solid rgba(255,255,255,.3)}.pill.on{background:rgba(125,249,200,.25);color:var(--a)}.pill.off{background:rgba(255,122,138,.2);color:var(--r)}
</style></head><body><header>VEVA NODE</header>
<section id="s0" class="on"><div id="mon"></div></section>
<section id="s1"><div class="card"><b id="cwd">/</b><div>
<button class="b" id="up">⬆ Naik</button><button class="b" id="mk">+ Folder</button><button class="b" id="nf">+ File</button>
<button class="b" id="ul">Upload</button><input type="file" id="fi" hidden></div></div><div class="card" id="fl"></div>
<div class="card" id="ed" style="display:none"><b id="en"></b><textarea id="et" style="min-height:260px"></textarea>
<button class="b" id="es">Simpan</button><button class="b d" id="ec">Tutup</button></div></section>
<section id="s2"><div class="card"><input id="ci" placeholder="$ perintah (ls, node -v, pkg install ...)" autocapitalize="off"><button class="b" id="cr">Jalankan</button><button class="b d" id="cx">Bersihkan</button></div><pre id="co"></pre></section>
<section id="s5"><div class="card"><input id="an" placeholder="Nama (mis. bot-wa)"><input id="ac" placeholder="Perintah (mis. node index.js)"><input id="ad" placeholder="Folder relatif ROOT (mis. veva-md)"><label><input type="checkbox" id="aa" checked style="width:auto"> Auto-restart bila mati</label><br><button class="b" id="as">+ Tambah &amp; Jalankan</button></div><div id="al"></div><div class="card" id="lg" style="display:none"><b id="ln"></b><pre id="lp"></pre><button class="b d" id="lc">Tutup</button></div></section>
<section id="s3"><div class="card"><textarea id="sq" placeholder="SELECT * FROM sqlite_master;"></textarea>
<button class="b" id="sr">Run SQL</button><button class="b" id="st">Daftar tabel</button></div><div class="card sc" id="so"></div></section>
<section id="s4"><div class="card">Hosting statis: taruh file di <code>data/www</code>, buka <a style="color:var(--a)" href="/site/" target="_blank">/site/</a>.<br><br>Edit lewat tab File (folder VEVA_ROOT lalu data/www) atau upload.</div></section>
<nav id="nv"></nav><script>
var $=function(s){return document.querySelector(s)},T=localStorage.vt||'',cwd='',tcwd='';
function esc(s){return String(s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function fmt(n){var u=['B','KB','MB','GB'],i=0;while(n>=1024&&i<3){n/=1024;i++}return n.toFixed(i?1:0)+u[i]}
async function api(u,o){o=o||{};o.headers=Object.assign({'x-token':T},o.headers||{});var r=await fetch(u,o);if(r.status==401){await login();throw 0}return r}
async function login(){var p=prompt('Password VEVA NODE');if(!p)return;var r=await fetch('/api/login',{method:'POST',body:JSON.stringify({pass:p})});if(r.ok){T=(await r.json()).token;localStorage.vt=T;location.reload()}else alert('Salah')}
function post(u,b){return api(u,{method:'POST',body:JSON.stringify(b)})}
var tabs=['Monitor','File','Term','Apps','DB','Site'];
$('#nv').innerHTML=tabs.map(function(t,i){return '<button data-i="'+i+'"'+(i?'':' class="on"')+'>'+t+'</button>'}).join('');
$('#nv').onclick=function(e){var i=e.target.dataset.i;if(i==null)return;document.querySelectorAll('section').forEach(function(s,j){s.classList.toggle('on',j==i)});
document.querySelectorAll('nav button').forEach(function(b,j){b.classList.toggle('on',j==i)});if(i==1)ls();if(i==3)apps()};
function bar(l,v,t){return '<div>'+l+' <small>'+t+'</small></div><div class="bar"><i style="width:'+Math.min(v,100)+'%"></i></div>'}
async function mon(){try{var s=await (await api('/api/stats')).json(),mu=s.memTotal-s.memFree,h='';
h+='<div class="card">'+bar('CPU',s.cpu,s.cpu+'% · '+s.cores+' core · load '+s.load.map(function(x){return x.toFixed(2)}).join(' '))+bar('RAM',mu/s.memTotal*100,fmt(mu)+' / '+fmt(s.memTotal));
if(s.disk)h+=bar('Disk',s.disk.used/s.disk.total*100,fmt(s.disk.used)+' / '+fmt(s.disk.total));
if(s.bat)h+=bar('Baterai',s.bat.percentage,s.bat.percentage+'% '+(s.bat.status||'')+' '+(s.bat.temperature||'')+'°C');
h+='</div><div class="card">Uptime: '+Math.floor(s.uptime/3600)+' jam<br>IP: '+s.ip.join(', ')+'<br>Node '+s.node+'</div><div class="card"><pre>'+esc(s.procs)+'</pre></div>';$('#mon').innerHTML=h}catch(e){}}
mon();setInterval(function(){if($('#s0').classList.contains('on'))mon()},3000);
async function ls(){var r=await (await api('/api/fs/list?path='+encodeURIComponent(cwd))).json();if(r.error)return alert(r.error);cwd=r.path;$('#cwd').textContent='/'+cwd;
$('#fl').innerHTML=r.items.map(function(f){return '<div class="row" data-n="'+esc(f.name)+'" data-d="'+(f.dir?1:0)+'"><span>'+(f.dir?'📁 ':'📄 ')+esc(f.name)+'</span><small>'+(f.dir?'':fmt(f.size))+'</small>'+
(f.dir?'':'<a data-a="dl" style="color:var(--a)">⬇</a>')+'<a data-a="rn">✎</a><a data-a="rm" style="color:var(--r)">🗑</a></div>'}).join('')||'<small>Kosong</small>'}
function pj(n){return (cwd?cwd+'/':'')+n}
$('#fl').onclick=async function(e){var row=e.target.closest('.row');if(!row)return;var n=row.dataset.n,a=e.target.dataset.a;
if(a=='rm'){if(confirm('Hapus '+n+'?')){await post('/api/fs/delete',{path:pj(n)});ls()}return}
if(a=='dl'){location='/api/fs/download?t='+T+'&path='+encodeURIComponent(pj(n));return}
if(a=='rn'){var x=prompt('Nama baru',n);if(x){await post('/api/fs/rename',{from:pj(n),to:pj(x)});ls()}return}
if(row.dataset.d=='1'){cwd=pj(n);ls()}else{var r=await (await api('/api/fs/read?path='+encodeURIComponent(pj(n)))).json();if(r.error)return alert(r.error);
$('#en').textContent=pj(n);$('#et').value=r.text;$('#ed').style.display='block'}};
$('#es').onclick=async function(){await post('/api/fs/write',{path:$('#en').textContent,text:$('#et').value});alert('Tersimpan')};
$('#ec').onclick=function(){$('#ed').style.display='none'};
$('#up').onclick=function(){cwd=cwd.split('/').slice(0,-1).join('/');ls()};
$('#mk').onclick=async function(){var n=prompt('Nama folder');if(n){await post('/api/fs/mkdir',{path:pj(n)});ls()}};
$('#nf').onclick=async function(){var n=prompt('Nama file');if(n){await post('/api/fs/write',{path:pj(n),text:''});ls()}};
$('#ul').onclick=function(){$('#fi').click()};
$('#fi').onchange=async function(){var f=this.files[0];if(!f)return;await api('/api/fs/upload?path='+encodeURIComponent(pj(f.name)),{method:'POST',body:f});this.value='';ls()};
async function run(){var c=$('#ci').value.trim();if(!c)return;$('#ci').value='';var o=$('#co');o.textContent+='\\n$ '+c+'\\n';
var cd=/^cd(\\s|$)/.test(c),cmd=cd?c+' && pwd':c,buf='';
var r=await api('/api/term',{method:'POST',body:JSON.stringify({cmd:cmd,cwd:tcwd})}),rd=r.body.getReader(),dc=new TextDecoder();
for(;;){var x=await rd.read();if(x.done)break;var t=dc.decode(x.value);buf+=t;o.textContent+=t;o.scrollTop=o.scrollHeight}
if(cd){var m=buf.split('\\n')[0];if(m.indexOf(ROOTP)==0)tcwd=m.slice(ROOTP.length).replace(/^\\//,'')}}
var ROOTP=${JSON.stringify(ROOT)};
$('#cr').onclick=run;$('#ci').onkeydown=function(e){if(e.key=='Enter')run()};$('#cx').onclick=function(){$('#co').textContent=''};
async function sql(q){var r=await (await post('/api/db',{sql:q})).json();var o=$('#so');
if(r.error)return o.innerHTML='<span style="color:var(--r)">'+esc(r.error)+'</span>';if(r.info)return o.textContent=r.info;
if(!r.rows.length)return o.textContent='(kosong)';var k=Object.keys(r.rows[0]);
o.innerHTML='<table><tr>'+k.map(function(x){return '<th>'+esc(x)+'</th>'}).join('')+'</tr>'+r.rows.map(function(w){return '<tr>'+k.map(function(x){return '<td>'+esc(w[x])+'</td>'}).join('')+'</tr>'}).join('')+'</table>'}
$('#sr').onclick=function(){sql($('#sq').value)};$('#st').onclick=function(){sql("SELECT name,type FROM sqlite_master WHERE type IN ('table','view')")};
var logId='';
async function apps(){try{var r=await (await api('/api/apps')).json();$('#al').innerHTML=r.map(function(a){return '<div class="card" data-id="'+a.id+'"><b>'+esc(a.name)+'</b><span class="pill '+(a.running?'on':'off')+'">'+(a.running?'running':'stopped')+'</span><br><small>'+esc(a.cmd)+(a.running?' · pid '+a.pid+' · '+Math.floor(a.uptime/60)+'m · restart '+a.restarts:'')+'</small><div>'+(a.running?'<button class="b" data-a="restart">Restart</button><button class="b d" data-a="stop">Stop</button>':'<button class="b" data-a="start">Start</button>')+'<button class="b" data-a="logs">Log</button><button class="b d" data-a="delete">Hapus</button></div></div>'}).join('')||'<div class="card"><small>Belum ada app. Tambahkan project yang harus terus hidup.</small></div>'}catch(e){}}
$('#al').onclick=async function(e){var c=e.target.closest('.card'),a=e.target.dataset.a;if(!c||!a)return;
if(a=='logs'){logId=c.dataset.id;$('#ln').textContent=c.querySelector('b').textContent;$('#lg').style.display='block';return showLog()}
if(a=='delete'&&!confirm('Hapus app ini?'))return;await post('/api/apps/act',{id:c.dataset.id,act:a});setTimeout(apps,900)};
async function showLog(){if(!logId)return;var r=await (await api('/api/apps/logs?id='+logId)).json(),p=$('#lp');p.textContent=r.logs||'(belum ada log)';p.scrollTop=p.scrollHeight}
$('#lc').onclick=function(){logId='';$('#lg').style.display='none'};
$('#as').onclick=async function(){var r=await (await post('/api/apps/save',{name:$('#an').value,cmd:$('#ac').value,cwd:$('#ad').value,auto:$('#aa').checked})).json();if(r.error)return alert(r.error);$('#an').value=$('#ac').value='';apps()};
setInterval(function(){if($('#s5').classList.contains('on')){apps();showLog()}},3000);
</script></body></html>`;
