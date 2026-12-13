import { ipcMain } from 'electron'
import { findEgoExecutable } from '@geekgeekrun/utils/ego-path.mjs'
import { createCookieAssistantWindow, cookieAssistantWindow } from '../window/cookieAssistantWindow';

export async function loginWithCookieAssistant({ windowOption } = {}) {
  return new Promise((resolve, reject) => {
    createCookieAssistantWindow({ ...windowOption })

    let processDone = false
    function handler() {
      processDone = true
      cookieAssistantWindow.close()
    }
    ipcMain.once('cookie-saved', handler)
    cookieAssistantWindow.once('closed', () => {
      ipcMain.off('cookie-saved', handler)
      const egoMode = process.env.GGR_BROWSER_RESOLVED === 'ego' ||
        (process.env.GGR_BROWSER !== 'puppeteer' && Boolean(findEgoExecutable({ kind: 'app' })))
      if (processDone || egoMode) {
        resolve(true)
      } else {
        reject(new Error('USER_CANCELLED_LOGIN'))
      }
    })
  })
}
