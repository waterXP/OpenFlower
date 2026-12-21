<script setup lang="ts">
import { ref, watch, computed, nextTick, onBeforeUnmount } from 'vue'
import { NModal, NButton, NSlider } from 'naive-ui'
import * as THREE from 'three'
import { t } from '@/locales'

type AngleValue = {
  horizontal_angle: number
  vertical_angle: number
  zoom: number
}

const props = defineProps<{ show: boolean; value?: AngleValue | null; imageUrl?: string | null; loading?: boolean }>()
const emit = defineEmits<{ (e: 'update:show', v: boolean): void; (e: 'update:value', v: AngleValue): void; (e: 'confirm', v: AngleValue): void }>()

const containerRef = ref<HTMLDivElement | null>(null)
const isDragging = ref(false)
const lastPos = ref<{ x: number; y: number } | null>(null)
const current = ref<AngleValue>({ horizontal_angle: 20, vertical_angle: 20, zoom: 5 })
let renderer: THREE.WebGLRenderer | null = null
let scene: THREE.Scene | null = null
let camera: THREE.PerspectiveCamera | null = null
let cube: THREE.Mesh | null = null
let cubeMaterials: THREE.Material[] = []
let faceCanvases: HTMLCanvasElement[] = []
let faceTextures: THREE.CanvasTexture[] = []
let currentImageUrl = ''
let currentImageEl: HTMLImageElement | null = null
let animationId: number | null = null
let resizeObserver: ResizeObserver | null = null
const targetViewRatio = 0.3

function clamp(val: number, min: number, max: number) {
  if (!Number.isFinite(val)) return min
  return Math.max(min, Math.min(max, val))
}

function roundTo(val: number, digits = 1) {
  const m = Math.pow(10, digits)
  return Math.round(val * m) / m
}

function normalizeHorizontal(val: number) {
  const raw = ((val % 360) + 360) % 360
  return roundTo(raw, 1)
}

function normalizeValue(input?: AngleValue | null): AngleValue {
  const base = input || { horizontal_angle: 20, vertical_angle: 20, zoom: 5 }
  const h = normalizeHorizontal(Number(base.horizontal_angle ?? 0))
  const v = roundTo(clamp(Number(base.vertical_angle ?? 0), -30, 90), 1)
  const z = roundTo(clamp(Number(base.zoom ?? 5), 0, 10), 1)
  return { horizontal_angle: h, vertical_angle: v, zoom: z }
}

function syncValue(next: AngleValue, shouldEmit = true) {
  const normalized = normalizeValue(next)
  current.value = normalized
  applyToScene()
  if (shouldEmit) emit('update:value', normalized)
}

const horizontalAngle = computed(() => current.value.horizontal_angle)
const verticalAngle = computed(() => current.value.vertical_angle)
const zoom = computed(() => current.value.zoom)

const faceLabels = ['R', 'L', 'U', 'D', '', 'B'] // Right, Left, Up, Down, Front, Back
const faceShowImage = [false, false, false, false, true, false]

function drawImageCover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, w: number, h: number) {
  const iw = img.naturalWidth || img.width || 1
  const ih = img.naturalHeight || img.height || 1
  const scale = Math.max(w / iw, h / ih)
  const dw = iw * scale
  const dh = ih * scale
  const dx = (w - dw) / 2
  const dy = (h - dh) / 2
  ctx.drawImage(img, dx, dy, dw, dh)
}

function renderFace(label: string, canvas: HTMLCanvasElement, img?: HTMLImageElement | null, showImage = false) {
  const size = canvas.width
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, size, size)
  if (showImage && img) {
    drawImageCover(ctx, img, size, size)
    return
  }
  ctx.fillStyle = 'rgba(128, 128, 128, 0.28)'
  ctx.fillRect(0, 0, size, size)
  if (label) {
    ctx.font = 'bold 140px sans-serif'
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(label, size / 2, size / 2)
  }
}

function buildMaterials() {
  const baseOpacity = 1
  const makeMat = (map?: THREE.Texture | null) => new THREE.MeshStandardMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: baseOpacity,
    metalness: 0.15,
    roughness: 0.5,
    map: map || null,
  })
  faceCanvases = faceLabels.map(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 512
    canvas.height = 512
    return canvas
  })
  faceTextures = faceCanvases.map((c) => {
    const tex = new THREE.CanvasTexture(c)
    tex.needsUpdate = true
    return tex
  })

  faceLabels.forEach((label, i) => renderFace(label, faceCanvases[i], currentImageEl, faceShowImage[i]))

  // BoxGeometry material order: +x, -x, +y, -y, +z, -z
  return faceTextures.map((tex) => makeMat(tex))
}

function initScene() {
  if (renderer || !containerRef.value) return
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(window.devicePixelRatio || 1)
  containerRef.value.appendChild(renderer.domElement)
  renderer.domElement.style.width = '100%'
  renderer.domElement.style.height = '100%'
  renderer.domElement.style.display = 'block'

  scene = new THREE.Scene()
  camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100)

  const geometry = new THREE.BoxGeometry(1, 1, 1)
  cubeMaterials = buildMaterials()
  cube = new THREE.Mesh(geometry, cubeMaterials)
  const edges = new THREE.EdgesGeometry(geometry)
  const edgeLines = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.25 }))
  cube.add(edgeLines)

  scene.add(cube)

  const ambient = new THREE.AmbientLight(0xffffff, 0.6)
  const dir = new THREE.DirectionalLight(0xffffff, 0.8)
  dir.position.set(3, 4, 5)
  scene.add(ambient)
  scene.add(dir)

  resizeObserver = new ResizeObserver(() => updateSize())
  resizeObserver.observe(containerRef.value)
}

function updateSize() {
  if (!renderer || !camera || !containerRef.value) return
  const width = Math.max(1, containerRef.value.clientWidth || containerRef.value.getBoundingClientRect().width)
  const height = Math.max(1, containerRef.value.clientHeight || containerRef.value.getBoundingClientRect().height)
  renderer.setSize(width, height, false)
  camera.aspect = width / height
  camera.updateProjectionMatrix()
}

function getBaseDistance() {
  if (!camera) return 3
  const fovRad = THREE.MathUtils.degToRad(camera.fov)
  const denom = Math.tan(fovRad / 2) || 0.0001
  return 1 / (2 * targetViewRatio * denom)
}

function applyToScene() {
  if (!cube || !camera) return
  const h = THREE.MathUtils.degToRad(-horizontalAngle.value)
  const v = THREE.MathUtils.degToRad(verticalAngle.value)
  cube.rotation.set(v, h, 0)

  const baseDist = getBaseDistance()
  const minDist = baseDist * 0.7
  const maxDist = baseDist * 1.45
  const zoomT = clamp(zoom.value / 10, 0, 1)
  const dist = maxDist - zoomT * (maxDist - minDist)
  camera.position.set(0, 0, dist)
  camera.lookAt(0, 0, 0)
}

function updateCubeImage(url?: string | null) {
  if (!cube) return
  const nextUrl = String(url || '')
  if (nextUrl === currentImageUrl) return
  currentImageUrl = nextUrl
  currentImageEl = null
  if (!nextUrl) {
    faceLabels.forEach((label, i) => renderFace(label, faceCanvases[i], null, faceShowImage[i]))
    faceTextures.forEach((tex) => { tex.needsUpdate = true })
    return
  }
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.onload = () => {
    currentImageEl = img
    faceLabels.forEach((label, i) => renderFace(label, faceCanvases[i], img, faceShowImage[i]))
    faceTextures.forEach((tex) => { tex.needsUpdate = true })
  }
  img.onerror = () => {
    currentImageEl = null
    faceLabels.forEach((label, i) => renderFace(label, faceCanvases[i], null, faceShowImage[i]))
    faceTextures.forEach((tex) => { tex.needsUpdate = true })
  }
  img.src = nextUrl
}

function renderLoop() {
  if (!renderer || !scene || !camera) return
  renderer.render(scene, camera)
  animationId = requestAnimationFrame(renderLoop)
}

function startRender() {
  if (animationId != null) return
  renderLoop()
}

function stopRender() {
  if (animationId == null) return
  cancelAnimationFrame(animationId)
  animationId = null
}

function disposeScene() {
  stopRender()
  try { resizeObserver?.disconnect() } catch {}
  resizeObserver = null
  faceTextures.forEach((tex) => {
    try { tex.dispose() } catch {}
  })
  faceTextures = []
  faceCanvases = []
  cubeMaterials.forEach((mat) => {
    const m = mat as THREE.MeshStandardMaterial
    try { m.dispose() } catch {}
  })
  cubeMaterials = []
  if (renderer) {
    try { renderer.dispose() } catch {}
  }
  renderer = null
  scene = null
  camera = null
  cube = null
}

function close() {
  emit('update:show', false)
}

function confirmGenerate() {
  emit('confirm', current.value)
}

function onPointerDown(e: PointerEvent) {
  if (!props.show) return
  e.preventDefault()
  isDragging.value = true
  lastPos.value = { x: e.clientX, y: e.clientY }
  try { (e.currentTarget as HTMLElement | null)?.setPointerCapture?.(e.pointerId) } catch {}
}

function onPointerMove(e: PointerEvent) {
  if (!isDragging.value || !lastPos.value) return
  e.preventDefault()
  const dx = e.clientX - lastPos.value.x
  const dy = e.clientY - lastPos.value.y
  lastPos.value = { x: e.clientX, y: e.clientY }
  const next = {
    horizontal_angle: horizontalAngle.value - dx * 0.4,
    vertical_angle: verticalAngle.value + dy * 0.3,
    zoom: zoom.value,
  }
  syncValue(next)
}

function onPointerUp() {
  isDragging.value = false
  lastPos.value = null
}

function onWheel(e: WheelEvent) {
  if (!props.show) return
  e.preventDefault()
  e.stopPropagation()
  const delta = e.deltaY > 0 ? -0.3 : 0.3
  syncValue({ ...current.value, zoom: zoom.value + delta })
}

function setPreset(payload: Partial<AngleValue>) {
  syncValue({ ...current.value, ...payload })
}

watch(() => props.show, async (v) => {
  if (v) {
    await nextTick()
    initScene()
    if (renderer && containerRef.value && renderer.domElement.parentElement !== containerRef.value) {
      containerRef.value.appendChild(renderer.domElement)
    }
    updateSize()
    syncValue(normalizeValue(props.value), false)
    applyToScene()
    updateCubeImage(props.imageUrl)
    startRender()
  } else {
    stopRender()
  }
})

watch(() => props.value, (v) => {
  if (!props.show || isDragging.value) return
  if (!v) return
  syncValue(v, false)
})

watch(() => props.imageUrl, (v) => {
  if (!props.show) return
  updateCubeImage(v)
})

onBeforeUnmount(() => {
  disposeScene()
})
</script>

<template>
  <NModal
    :show="props.show"
    :mask-closable="true"
    :closable="false"
    :auto-focus="false"
    :trap-focus="true"
    @update:show="(v:boolean)=>emit('update:show', v)"
  >
    <div
      class="relative w-[min(900px,92vw)] h-[min(600px,78vh)] rounded-3xl overflow-hidden border border-white/10 shadow-[0_40px_100px_-20px_rgba(0,0,0,0.8)]"
      style="background: rgba(20, 20, 20, 0.6); backdrop-filter: blur(40px); -webkit-backdrop-filter: blur(40px);"
    >
      <!-- top bar -->
      <div class="absolute top-0 left-0 right-0 flex items-center justify-between z-20 px-[30px] py-[20px] pointer-events-none">
        <div class="flex items-center gap-3 text-white/90">
          <SvgIcon icon="tabler:cube" class="w-[18px] h-[18px] opacity-70" />
          <div class="text-[16px] font-semibold text-white/90">{{ t('canvas.nodes.multiAngleAdjust') }}</div>
        </div>
        <button class="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 border border-white/10 flex items-center justify-center text-white/90 pointer-events-auto" @click="close">
          <SvgIcon icon="tabler:x" class="w-4 h-4" />
        </button>
      </div>

      <!-- content -->
      <div class="absolute inset-0 pt-[80px] pb-[60px] px-6">
        <div class="relative w-full h-full flex gap-6">
          <div class="flex-1 flex flex-col items-center gap-3">
            <div
              ref="containerRef"
              class="w-[420px] h-[420px] rounded-2xl"
              style="touch-action: none;"
              @pointerdown="onPointerDown"
              @pointermove="onPointerMove"
              @pointerup="onPointerUp"
              @pointerleave="onPointerUp"
              @wheel="onWheel"
            ></div>
            <div class="text-xs text-white/60">{{ t('canvas.nodes.multiAngleTip') }}</div>
          </div>
          <div class="w-[280px] flex-shrink-0 flex flex-col gap-4 text-white/80">
            <div class="grid grid-cols-4 gap-2">
              <button class="px-2 py-1.5 rounded-[12px] text-[11px] font-semibold bg-white/5 hover:bg-white/10 text-center" @click="setPreset({ horizontal_angle: 0, vertical_angle: 0 })">{{ t('canvas.nodes.viewFront') }}</button>
              <button class="px-2 py-1.5 rounded-[12px] text-[11px] font-semibold bg-white/5 hover:bg-white/10 text-center" @click="setPreset({ horizontal_angle: 90, vertical_angle: 0 })">{{ t('canvas.nodes.viewRight') }}</button>
              <button class="px-2 py-1.5 rounded-[12px] text-[11px] font-semibold bg-white/5 hover:bg-white/10 text-center" @click="setPreset({ horizontal_angle: 180, vertical_angle: 0 })">{{ t('canvas.nodes.viewBack') }}</button>
              <button class="px-2 py-1.5 rounded-[12px] text-[11px] font-semibold bg-white/5 hover:bg-white/10 text-center" @click="setPreset({ horizontal_angle: 270, vertical_angle: 0 })">{{ t('canvas.nodes.viewLeft') }}</button>
              <button class="px-2 py-1.5 rounded-[12px] text-[11px] font-semibold bg-white/5 hover:bg-white/10 text-center" @click="setPreset({ vertical_angle: 60 })">{{ t('canvas.nodes.viewTop') }}</button>
              <button class="px-2 py-1.5 rounded-[12px] text-[11px] font-semibold bg-white/5 hover:bg-white/10 text-center" @click="setPreset({ vertical_angle: -30 })">{{ t('canvas.nodes.viewBottom') }}</button>
              <button class="px-2 py-1.5 rounded-[12px] text-[11px] font-semibold bg-white/10 hover:bg-white/15 text-center" @click="setPreset({ horizontal_angle: 0, vertical_angle: 0, zoom: 5 })">{{ t('common.reset') }}</button>
            </div>
            <div class="flex flex-col gap-4 mt-2">
              <div>
                <div class="text-[11px] text-white/60 mb-1">{{ t('canvas.nodes.horizontalAngle') }}</div>
                <div class="flex items-center gap-3">
                  <NSlider :value="horizontalAngle" :min="0" :max="360" :step="1" @update:value="(v:number)=>syncValue({ ...current, horizontal_angle: v })" />
                  <div class="w-[72px] text-right text-[12px] text-white/90 tabular-nums">{{ Math.round(horizontalAngle) }}°</div>
                </div>
              </div>
              <div>
                <div class="text-[11px] text-white/60 mb-1">{{ t('canvas.nodes.verticalAngle') }}</div>
                <div class="flex items-center gap-3">
                  <NSlider :value="verticalAngle" :min="-30" :max="90" :step="1" @update:value="(v:number)=>syncValue({ ...current, vertical_angle: v })" />
                  <div class="w-[72px] text-right text-[12px] text-white/90 tabular-nums">{{ Math.round(verticalAngle) }}°</div>
                </div>
              </div>
              <div>
                <div class="text-[11px] text-white/60 mb-1">{{ t('canvas.nodes.zoom') }}</div>
                <div class="flex items-center gap-3">
                  <NSlider :value="zoom" :min="0" :max="10" :step="0.1" @update:value="(v:number)=>syncValue({ ...current, zoom: v })" />
                  <div class="w-[72px] text-right text-[12px] text-white/90 tabular-nums">{{ zoom.toFixed(1) }}</div>
                </div>
              </div>
            </div>
            <div class="mt-auto flex items-center justify-end pt-2">
              <NButton size="small" type="primary" class="!px-5 !py-3 !rounded-full text-[13px]" :loading="props.loading" @click="confirmGenerate">
                <SvgIcon icon="tabler:check" class="w-4 h-4 mr-1" />
                <span class="font-semibold">{{ t('canvas.nodes.confirmGenerate') }}</span>
              </NButton>
            </div>
          </div>
        </div>
      </div>

      <!-- bottom buttons removed; now in right panel -->
    </div>
  </NModal>
</template>
