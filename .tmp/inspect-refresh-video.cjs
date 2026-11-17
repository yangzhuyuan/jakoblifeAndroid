const fs = require('node:fs');
const { chromium } = require('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1105-1297-0_26.1105.1297.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage();
    const video = fs.readFileSync('C:/Users/27474/xwechat_files/wxid_jg1rfb2upl3y12_d4a0/msg/video/2026-11/fc1207d51757fe148b80866c62848e2e.mp4');
    await page.setContent('<video muted></video><canvas></canvas>');
    const meta = await page.evaluate(async src => {
      const v = document.querySelector('video');
      v.src = src;
      await new Promise((resolve, reject) => { v.onloadeddata = resolve; v.onerror = reject; });
      return { duration: v.duration, width: v.videoWidth, height: v.videoHeight };
    }, 'data:video/mp4;base64,' + video.toString('base64'));
    console.log(meta);
    for (let t = 0.1; t < meta.duration; t += 0.2) {
      const png = await page.evaluate(async time => {
        const v = document.querySelector('video'), c = document.querySelector('canvas');
        await new Promise(resolve => { v.onseeked = resolve; v.currentTime = time; });
        c.width = v.videoWidth; c.height = v.videoHeight;
        c.getContext('2d').drawImage(v, 0, 0);
        return c.toDataURL('image/png').split(',')[1];
      }, t);
      fs.writeFileSync('.tmp/refresh-detail-' + t.toFixed(1) + '.png', Buffer.from(png, 'base64'));
    }
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
