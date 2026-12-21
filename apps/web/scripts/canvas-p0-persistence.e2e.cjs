#!/usr/bin/env node
const assert = require('node:assert/strict')

function requiredEnv(name) {
  const value = String(process.env[name] || '').trim()
  if (!value) throw new Error(`${name} is required`)
  return value
}

function normalizeBaseUrl(value) {
  return String(value || '').replace(/\/+$/, '')
}

function tokenStorageValue(raw) {
  const token = String(raw || '').trim()
  if (!token) throw new Error('CANVAS_E2E_TOKEN is required')
  try {
    const parsed = JSON.parse(token)
    if (parsed && typeof parsed === 'object' && typeof parsed.data === 'string') {
      return JSON.stringify({ data: parsed.data, expire: parsed.expire ?? null })
    }
  } catch {}
  return JSON.stringify({ data: token, expire: null })
}

function authHeader(raw) {
  const token = String(raw || '').trim()
  try {
    const parsed = JSON.parse(token)
    if (parsed && typeof parsed === 'object' && typeof parsed.data === 'string') return `Bearer ${parsed.data}`
  } catch {}
  return `Bearer ${token}`
}

async function fetchJson(url, options) {
  const res = await fetch(url, options)
  const text = await res.text()
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { data = text }
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ${url}: ${typeof data === 'string' ? data : JSON.stringify(data)}`)
  }
  return data
}

async function waitForDebug(page) {
  await page.waitForFunction(() => !!window.__canvasPersistDebug?.dump, null, { timeout: 30000 })
  await page.waitForFunction(() => {
    const dump = window.__canvasPersistDebug?.dump?.()
    return !!dump && dump.canvasId && dump.connected
  }, null, { timeout: 30000 })
}

async function waitForNode(page, id, expectedUrl, expectedPosition) {
  await page.waitForFunction(({ id, expectedUrl, expectedPosition }) => {
    const api = window.__canvasPersistDebug
    const node = api?.getNode?.(id)
    if (!node) return false
    const contentOk = String(node.content || '') === expectedUrl
    const pos = node.position || {}
    const positionOk = Math.abs(Number(pos.x || 0) - expectedPosition.x) < 1 && Math.abs(Number(pos.y || 0) - expectedPosition.y) < 1
    return contentOk && positionOk
  }, { id, expectedUrl, expectedPosition }, { timeout: 30000 })
}

function collectBadConsole(page, label, bucket) {
  page.on('console', (msg) => {
    const text = msg.text()
    if (text.includes('[canvas-persist]') && text.includes('failed')) bucket.push(`${label}: ${text}`)
    if (text.includes('[canvas-collab] rejected temporary media url')) bucket.push(`${label}: ${text}`)
  })
  page.on('pageerror', (err) => bucket.push(`${label}: pageerror ${err.message}`))
}

async function main() {
  const baseUrl = normalizeBaseUrl(process.env.CANVAS_E2E_BASE_URL || 'http://localhost:12002')
  const apiUrl = normalizeBaseUrl(process.env.CANVAS_E2E_API_URL || 'http://localhost:3000/api')
  const rawToken = requiredEnv('CANVAS_E2E_TOKEN')
  const assetUrl = requiredEnv('CANVAS_E2E_ASSET_URL')
  assert.match(assetUrl, /^https?:\/\//i, 'CANVAS_E2E_ASSET_URL must be http(s)')
  assert(!/^blob:|^data:/i.test(assetUrl), 'CANVAS_E2E_ASSET_URL must not be temporary')

  let chromium
  try {
    ;({ chromium } = require('@playwright/test'))
  } catch (error) {
    throw new Error('Missing @playwright/test. Run pnpm --dir chat install first. ' + error.message)
  }

  const createRes = await fetchJson(`${apiUrl}/canvas/create`, {
    method: 'POST',
    headers: {
      Authorization: authHeader(rawToken),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ title: `P0持久化审计-${Date.now()}` }),
  })
  const canvasId = String(createRes?.canvasId || createRes?.data?.canvasId || '')
  assert(canvasId, 'canvas/create should return canvasId')

  const storageValue = tokenStorageValue(rawToken)
  const browser = await chromium.launch({ headless: process.env.CANVAS_E2E_HEADFUL === '1' ? false : true })
  const badConsole = []
  const nodeId = `p0-audit-${Date.now()}`
  const initialPosition = { x: 160, y: 180 }
  const movedPosition = { x: 420, y: 260 }

  try {
    const contextA = await browser.newContext()
    await contextA.addInitScript((value) => window.localStorage.setItem('SECRET_TOKEN', value), storageValue)
    const pageA = await contextA.newPage()
    collectBadConsole(pageA, 'A', badConsole)
    await pageA.goto(`${baseUrl}/canvas?canvasId=${encodeURIComponent(canvasId)}&new=1`, { waitUntil: 'domcontentloaded' })
    await waitForDebug(pageA)

    const upsert = await pageA.evaluate(({ nodeId, assetUrl, initialPosition }) => {
      return window.__canvasPersistDebug.upsertAuditImageNode({ id: nodeId, url: assetUrl, position: initialPosition })
    }, { nodeId, assetUrl, initialPosition })
    assert.equal(upsert.accepted, true, 'audit node_add should be accepted')

    const moved = await pageA.evaluate(({ nodeId, movedPosition }) => {
      return window.__canvasPersistDebug.moveNode(nodeId, movedPosition)
    }, { nodeId, movedPosition })
    assert.equal(moved.accepted, true, 'audit node_move should be accepted')

    await waitForNode(pageA, nodeId, assetUrl, movedPosition)
    await pageA.reload({ waitUntil: 'domcontentloaded' })
    await waitForDebug(pageA)
    await waitForNode(pageA, nodeId, assetUrl, movedPosition)

    const dumpAfterReload = await pageA.evaluate(() => window.__canvasPersistDebug.dump())
    assert.equal(dumpAfterReload.noBrokenEdges.ok, true, 'edges should not point to missing nodes')
    assert.equal(dumpAfterReload.failedNodes.length, 0, 'there should be no failed persisted nodes')

    const contextB = await browser.newContext()
    await contextB.addInitScript((value) => window.localStorage.setItem('SECRET_TOKEN', value), storageValue)
    const pageB = await contextB.newPage()
    collectBadConsole(pageB, 'B', badConsole)
    await pageB.goto(`${baseUrl}/canvas?canvasId=${encodeURIComponent(canvasId)}`, { waitUntil: 'domcontentloaded' })
    await waitForDebug(pageB)
    await waitForNode(pageB, nodeId, assetUrl, movedPosition)

    const nodeB = await pageB.evaluate((nodeId) => window.__canvasPersistDebug.getNode(nodeId), nodeId)
    assert.equal(nodeB.type, 'image')
    assert.equal(nodeB.content, assetUrl)
    assert(!/^blob:|^data:/i.test(String(nodeB.content || '')), 'node content should not be temporary')

    if (badConsole.length) {
      throw new Error(`Bad canvas console events:\n${badConsole.join('\n')}`)
    }

    console.log('[canvas-p0-e2e] passed', { canvasId, nodeId })
  } finally {
    await browser.close()
  }
}

main().catch((error) => {
  console.error('[canvas-p0-e2e] failed')
  console.error(error)
  process.exit(1)
})
