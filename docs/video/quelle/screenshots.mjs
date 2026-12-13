// Nimmt die Screenshots der echten App auf (390×844 @2x, Demo-Reise aus den E2E-Tests, Netzwerk gestubbt).
// Alle README-Bilder nach docs/screenshots:  node docs/video/quelle/screenshots.mjs
// Nur einzelne / Zusatzbilder (x-…) in einen Ordner:  node docs/video/quelle/screenshots.mjs <ordner> home x-taxi
// Voraussetzung: npm install (playwright-core) und ein Chromium.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../../package.json', import.meta.url));
const { chromium } = require('playwright-core');
const ROOT = new URL('../../../Trip-Planer/', import.meta.url).pathname;
const OUT = process.argv[2] || new URL('../../screenshots/', import.meta.url).pathname.replace(/\/$/, '');
const MIME = { '.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.woff':'font/woff','.ttf':'font/ttf' };
const day = n => { const x = new Date(); x.setDate(x.getDate()+n); return `${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}-${String(x.getDate()).padStart(2,'0')}`; };
const SEED = {
  tp_onboarded:'1', tp_start:day(2), tp_tripname:'Japan im Herbst', tp_tripcountry:'Japan', tp_tripcountry_manual:'1', tp_crawled:'1',
  tp_places: JSON.stringify([
    { id:1, name:'Tokio', nights:4, lat:35.6762, lng:139.6503, hotel:'Hotel Gracery', taxiAddr:'ホテルグレイスリー新宿 東京都新宿区歌舞伎町1-19-1', hotelLat:35.6955, hotelLng:139.7006, transport:'Flug · LH 716' },
    { id:2, name:'Kyoto', nights:3, lat:35.0116, lng:135.7681, hotel:'Royal Park', hotelLat:35.0094, hotelLng:135.76, transport:'Zug', transit:{ train:'Nozomi 215', dep:'09:33', seat:'12A', note:'JR Pass' } },
    { id:3, name:'Osaka', nights:2, lat:34.6937, lng:135.5023, hotel:'Cross Hotel', hotelLat:34.6702, hotelLng:135.5017, transport:'Mietwagen' } ]),
  tp_acts: JSON.stringify([
    { id:11, topPlace:'Tokio', type:'🏯 Sehenswürdigkeit', title:'Senso-ji Tempel', desc:'Tempel', lat:35.7148, lng:139.7967, favorite:true, day:day(3), dayOrder:0, time:'09:00' },
    { id:12, topPlace:'Tokio', type:'🍣 Restaurant', title:'Ichiran Ramen', desc:'Ramen', lat:35.6595, lng:139.7005, favorite:false, day:day(3), dayOrder:1, time:'19:00' },
    { id:13, topPlace:'Kyoto', type:'🏯 Sehenswürdigkeit', title:'Fushimi Inari', desc:'Schrein', lat:34.9671, lng:135.7727, favorite:true, day:'', dayOrder:0, time:'' } ]),
  tp_budget: JSON.stringify({ travelers:[{id:'t1',name:'Anna'},{id:'t2',name:'Ben'}], budget:{ Hotel:1000, Essen:500 }, entries:[
    { id:'b1', cat:'Hotel', desc:'Hotel', place:'Tokio', date:day(2), amount:520, cur:'EUR', origAmount:520, paidBy:'t1', splitAmong:['t1','t2'] },
    { id:'b2', cat:'Essen', desc:'Sushi', place:'Tokio', date:day(3), amount:80, cur:'EUR', origAmount:80, paidBy:'t2', splitAmong:['t1','t2'] } ] }),
  tp_journal: JSON.stringify([
    { id:'j1', date:day(0), place:'Kyoto', text:'Fushimi Inari bei Sonnenaufgang. Die Tore nie vergessen.', created:Date.now() },
    { id:'j2', date:day(-1), place:'Tokio', text:'Senso-ji am Morgen, Ramen am Abend.', created:Date.now()-86400000 } ]),
};
const server = http.createServer((req,res)=>{ let p=decodeURIComponent(new URL(req.url,'http://x').pathname); if(p==='/')p='/index.html';
  const f=path.join(ROOT,p); if(!f.startsWith(ROOT)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){res.writeHead(404);return res.end();}
  res.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream'}); fs.createReadStream(f).pipe(res); });
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base=`http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const ctx = await browser.newContext({ serviceWorkers:'block', viewport:{width:390,height:844}, deviceScaleFactor:2, locale:'de-DE', colorScheme:'light', timezoneId:'Europe/Berlin' });
const page = await ctx.newPage();
const errors=[]; page.on('pageerror',e=>errors.push(e.message));
const ALLOW = /fonts\.googleapis|fonts\.gstatic|tile\.openstreetmap|arcgisonline|basemaps\.cartocdn|wikimedia\.org|wikipedia\.org|translate\.googleapis\.com|translate\.google\.com/;
await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, r=>{ const u=r.request().url();
  const json=b=>r.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(b)});
  if(/api\.frankfurter.*\.\./.test(u)){ const rates={}; for(let i=30;i>=0;i--) rates[day(-i)]={JPY:156+4*Math.sin(i/5),USD:1.1}; return json({base:'EUR',start_date:day(-30),end_date:day(0),rates}); }
  if(/api\.frankfurter/.test(u)) return json({base:'EUR',date:day(0),rates:{JPY:160,USD:1.1,GBP:0.85,CHF:0.95}});
  if(/api\.open-meteo/.test(u)){ const t=[],c=[],mx=[],mn=[],pp=[]; for(let i=-2;i<16;i++){t.push(day(i));c.push([1,2,3,61,0][(i+5)%5]);mx.push(20-(i%4));mn.push(9+(i%3));pp.push([10,30,20,60,5][(i+5)%5]);}
    return json({daily:{time:t,weather_code:c,temperature_2m_max:mx,temperature_2m_min:mn,precipitation_probability_max:pp}}); }
  if(ALLOW.test(u)) return r.continue();
  return r.abort(); });
await page.addInitScript(s=>{ try{ if(window.top!==window)return; }catch(e){return;} if(localStorage.getItem('__seeded'))return;
  localStorage.setItem('__seeded','1'); Object.entries(s).forEach(([k,v])=>localStorage.setItem(k,v)); sessionStorage.setItem('tp_crawled_session','1'); }, SEED);
await page.goto(base+'index.html');
await page.waitForFunction(()=>typeof switchView==='function' && document.getElementById('hero-num')?.innerText!=='–');
await page.evaluate(()=>document.fonts.ready);
await page.addStyleTag({content:'*,*::before,*::after{transition:none!important;animation-duration:0s!important;animation-delay:0s!important;caret-color:transparent!important}'});
const settle=ms=>page.waitForTimeout(ms);
const shot=async n=>{ await settle(500); await page.screenshot({path:`${OUT}/${n}.jpg`,type:'jpeg',quality:85}); console.log('ok',n); };
const go=async(v,t)=>{ await page.evaluate(([v,t])=>switchView(v,t),[v,t]); await page.evaluate(()=>window.scrollTo(0,0)); await settle(700); };
const only = process.argv.slice(3);
const want = n => only.length ? only.includes(n) : !n.startsWith('x-');
if(want('home')){ await go('view-home','Start'); await shot('home'); }
if(want('karte')){ await go('view-map','Karte'); await settle(3500); await shot('karte'); }
if(want('stationen')){ await go('view-places','Stationen'); await shot('stationen'); }
if(want('aktivitaeten')){ await go('view-activities','Aktivitäten'); await settle(800); await shot('aktivitaeten'); }
if(want('tagesplan')){ await go('view-dayplan','Tagesplan'); const b=page.locator(`#dayPlanList .dp-d[data-day="${day(3)}"]`); if(await b.count()) await b.click(); await settle(1000); await shot('tagesplan'); }
if(want('waehrung')){ await go('view-currency','Währungsrechner'); const i=page.locator('#view-currency input').first(); await i.fill('10000'); await i.dispatchEvent('input'); await settle(800); await page.evaluate(()=>document.activeElement?.blur()); await shot('waehrung'); }
if(want('reisekosten')){ await go('view-budget','Reisekosten'); await shot('reisekosten'); }
if(want('sprachfuehrer')){ await go('view-phrases','Sprachführer'); await shot('sprachfuehrer'); }
if(want('dokumente')){ await go('view-documents','Dokumente'); await shot('dokumente'); }
if(want('tagebuch')){ await go('view-journal','Tagebuch'); await shot('tagebuch'); }
if(want('sos')){ await go('view-emergency','Notfall'); await shot('sos'); }
if(want('menu')){ await go('view-dayplan','Tagesplan'); await page.click('#menuBtn'); await settle(600);
  await shot('menu'); }
if(want('x-pack')){ await go('view-home','Start'); await page.evaluate(()=>{ const s=loadPackStore(); const it=s.lists[0].items; it.slice(0,3).forEach(i=>i.done=true); savePackStore(s); renderPack&&renderPack(); }).catch(e=>console.log(e.message)); await page.click('#packHandle'); await settle(900); await shot('x-pack'); await page.click('#packHandle').catch(()=>{}); await page.keyboard.press('Escape'); await settle(400); }
if(want('x-taxi')){ await go('view-home','Start'); await page.evaluate(()=>taxiCard.openPlace(1)); await settle(1500); await shot('x-taxi'); await page.keyboard.press('Escape'); await settle(400); }
if(want('x-wizard')){ await go('view-places','Stationen'); await page.evaluate(()=>openRouteWizard()); await settle(600); await page.fill('#rw-wishes, #modal-routewizard textarea', 'Tempel und Streetfood, ein Tag Natur, entspanntes Tempo – Start Tokio, Ende Osaka.').catch(e=>console.log(e.message)); await page.evaluate(()=>document.activeElement?.blur()); await settle(400); await shot('x-wizard'); await page.keyboard.press('Escape'); await settle(400); }
if(want('x-share')){ await go('view-home','Start'); await page.evaluate(()=>featureShare.open()); await settle(1500); await shot('x-share'); await page.keyboard.press('Escape'); await settle(400); }
if(want('x-plantop')){ await go('view-dayplan','Tagesplan'); await shot('x-plantop'); }
if(want('x-dark')){ await page.emulateMedia({colorScheme:'dark'}); await go('view-home','Start'); await shot('x-dark'); await page.emulateMedia({colorScheme:'light'}); }
console.log('errors', JSON.stringify(errors));
await browser.close(); server.close();
