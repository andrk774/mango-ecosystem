import {chromium} from '@playwright/test';

// CI can use the system Chromium instead of a separately installed Chrome.
export function launchBrowser() {
  const executablePath = process.env.PLAYWRIGHT_EXECUTABLE_PATH || process.env.CHROME_PATH;
  return chromium.launch({headless: true, ...(executablePath ? {executablePath} : {channel: 'chrome'})});
}
