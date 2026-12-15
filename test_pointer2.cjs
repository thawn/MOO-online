const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await page.setContent(`
    <div id="target" style="width:200px;height:200px;background:red;">Click me</div>
    <script>
      document.getElementById('target').addEventListener('pointerdown', (e) => {
        console.log('pointerdown: button=' + e.button + ' pointerId=' + e.pointerId + ' clientX=' + e.clientX + ' clientY=' + e.clientY);
        e.currentTarget.setPointerCapture(e.pointerId);
        console.log('setPointerCapture called');
        document.addEventListener('pointermove', handleMove, { once: true });
        document.addEventListener('pointerup', handleUp, { once: true });
      });
      function handleMove(e) {
        console.log('pointermove on document: clientX=' + e.clientX + ' clientY=' + e.clientY);
        const els = document.elementsFromPoint(e.clientX, e.clientY);
        console.log('elementsFromPoint count:', els.length);
        for (const el of els) console.log('  -', el.tagName, el.className);
      }
      function handleUp(e) {
        console.log('pointerup on document: clientX=' + e.clientX + ' clientY=' + e.clientY);
      }
    </script>
  `);
  const logs = [];
  page.on('console', (msg) => logs.push(msg.text()));
  const box = await page.locator('#target').boundingBox();
  await page.mouse.move(box.x + 50, box.y + 50);
  await page.mouse.down();
  await page.mouse.move(box.x + 100, box.y + 100, { steps: 3 });
  await page.mouse.up();
  await page.waitForTimeout(500);
  logs.forEach((l) => console.log(l));
  await browser.close();
})();
