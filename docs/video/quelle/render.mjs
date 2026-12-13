// Rendert die Video-Komposition Bild für Bild (Chromium) und kodiert sie mit ffmpeg.
// Querformat:  node docs/video/quelle/render.mjs video stumm.mp4
// Hochformat:  HTML=index-v.html VW=1080 VH=1920 node docs/video/quelle/render.mjs video stumm-v.mp4
// Kontrollbilder: node docs/video/quelle/render.mjs stills 3.5,12.0   (Ordner stills/ vorher anlegen)
import { createRequire } from 'node:module'; import { spawn } from 'node:child_process';
const require = createRequire(new URL('../../../package.json', import.meta.url));
const HERE = new URL('.', import.meta.url).pathname;
const { chromium } = require('playwright-core');
const mode = process.argv[2]; const HTML=process.env.HTML||'index.html'; const VW=+(process.env.VW||1920), VH=+(process.env.VH||1080); 
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const page = await browser.newPage({ viewport:{width:VW,height:VH}, deviceScaleFactor:1 });
page.on('pageerror', e=>console.log('PAGEERR', e.message));
await page.goto('file://' + HERE + HTML);
await page.evaluate(()=>window.ready);
const FPS=30, BAR=4*60/120.19, DUR=22*BAR, N=Math.round(DUR*FPS);
if (mode==='stills') {
  for (const t of process.argv[3].split(',').map(Number)) {
    await page.evaluate(t=>render(t), t); await page.screenshot({ path:`${process.env.STILLS||'stills'}/t${t.toFixed(2)}.jpg`, type:'jpeg', quality:80 });
  }
} else {
  const ff = spawn('ffmpeg', ['-y','-loglevel','error','-f','image2pipe','-framerate',String(FPS),'-c:v','mjpeg','-i','-','-c:v','libx264','-pix_fmt','yuv420p','-crf','17','-preset','medium','-r',String(FPS), process.argv[3]], { stdio:['pipe','inherit','inherit'] });
  for (let f=0; f<N; f++) {
    await page.evaluate(t=>render(t), f/FPS);
    const buf = await page.screenshot({ type:'jpeg', quality:95 });
    if (!ff.stdin.write(buf)) await new Promise(r=>ff.stdin.once('drain', r));
    if (f%150===0) console.log('frame', f, '/', N);
  }
  ff.stdin.end(); await new Promise(r=>ff.on('close', r));
  console.log('frames', N, 'dur', DUR);
}
await browser.close();
