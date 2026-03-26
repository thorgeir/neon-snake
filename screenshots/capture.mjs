import { chromium } from 'playwright';

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 980 }, deviceScaleFactor: 1.5 });
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' });
await page.keyboard.press('ArrowRight');
await page.waitForTimeout(1200);
await page.screenshot({ path: 'screenshots/neon-snake.png', fullPage: true });
await browser.close();
