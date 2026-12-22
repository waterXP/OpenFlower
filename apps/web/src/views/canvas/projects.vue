<script setup lang="ts">
import { previewMediaUrl } from '@/utils/previewMediaUrl'
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { NButton, NModal, useMessage, useDialog, NPopover } from 'naive-ui'
import { SvgIcon } from '@/components/common'
import { fetchCanvasListByTeam, fetchCanvasCreate, fetchCanvasDelete, fetchCanvasUpdate, fetchProjectList, fetchProjectCreate, fetchProjectUpdate, fetchProjectDelete, fetchMoveCanvas, fetchTrashList, fetchTrashRestore, fetchTrashPermanentDelete } from '@/api/canvasProject'
import { fetchCanvasTemplateList, type CanvasTemplateItem } from '@/api/canvasTemplate'
import CanvasTemplateGalleryModal from './components/modals/CanvasTemplateGalleryModal.vue'
import CanvasCover from './components/CanvasCover.vue'
import { getMyJoinedTeamsAPI, initTeamAPI } from '@/api/team'
import { fetchGetPackageAPI } from "@/api/crami"
import { useAuthStore, useGlobalStore } from '@/store'
import { t } from '@/locales'
import WishUpload from '@/components/common/WishUpload.vue'
import CreationStudioShell from '@/components/creation/CreationStudioShell.vue'
import UserInfo from '@/layout/components/UserInfo.vue'
import { findReturnProject, hasReturnProjectTarget } from './utils/projectNavigation'

// --- Mock Types ---
interface Project {
  id: number | string
  name: string
  description?: string
  theme?: string
  coverImage?: string
  canvasCount: number
  updateTime: number
  isDefault?: boolean
}

// --- State ---
const router = useRouter()
const route = useRoute()
const ms = useMessage()
const dialog = useDialog()
const authStore = useAuthStore()
const globalStore = useGlobalStore()
const restoringProjectNavigation = ref(hasReturnProjectTarget(
  sessionStorage.getItem('returnToProjectId'),
  route.query.projectId as any,
))

// Team Data
const joinedTeams = ref<any[]>([])
const activeTeamId = ref<number | null>(null)
const showTeamPopover = ref(false)

const currentTeamInfo = computed(() => {
  return joinedTeams.value.find(t => t.team.id === activeTeamId.value)?.team || { name: '' }
})

async function switchTeam(teamId: number) {
  if (activeTeamId.value === teamId) {
    showTeamPopover.value = false
    return
  }
  activeTeamId.value = teamId
  // 保存选中的团队到 localStorage，下次进入页面时记住
  localStorage.setItem('lastActiveTeamId', String(teamId))
  await loadProjects()
  await loadCanvases()
  showTeamPopover.value = false
}

// Project Data (Mock)
const projects = ref<Project[]>([])
const currentProject = ref<Project | null>(null)
const projectSearch = ref('')

// Canvas Data
const allCanvases = ref<any[]>([]) // We'll load a bunch for the demo
const canvasLoading = ref(false)
const canvasSearch = ref('')
const creatingCanvas = ref(false)

// Create Project Modal
const showCreateProject = ref(false)
const newProjectName = ref('')
const newProjectDesc = ref('')
const selectedTheme = ref('blue')
const creatingProject = ref(false)

// 预设的渐变色配置
const themeColors = [
  { value: 'blue', bg: 'linear-gradient(135deg, #3b82f6 0%, #2563eb 100%)' },
  { value: 'purple', bg: 'linear-gradient(135deg, #8b5cf6 0%, #7c3aed 100%)' },
  { value: 'green', bg: 'linear-gradient(135deg, #10b981 0%, #059669 100%)' },
  { value: 'orange', bg: 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)' },
  { value: 'pink', bg: 'linear-gradient(135deg, #ec4899 0%, #db2777 100%)' },
  { value: 'dark', bg: 'linear-gradient(135deg, #3f3f46 0%, #27272a 100%)' }, // 默认黑
]

function getThemeBg(themeValue: string | undefined) {
  const t = themeColors.find(c => c.value === themeValue)
  return t ? t.bg : ''
}

// Rename Project Modal
const showRenameProject = ref(false)
const renameProjectName = ref('')
const projectToRename = ref<Project | null>(null)

// Rename Canvas Modal
const showRenameCanvas = ref(false)
const renameCanvasName = ref('')
const canvasToRename = ref<any | null>(null)

// Canvas Cover Logic (Reused)
const showSetCoverModal = ref(false)
const currentItemForCover = ref<any | null>(null)
const coverUrl = ref('')

// Canvas Move Logic
const showMoveCanvasModal = ref(false)
const canvasToMove = ref<any | null>(null)
const targetProjectId = ref<string | number>('')

// Project Card Menu Expand State
const expandedProjectId = ref<string | number | null>(null)

// Canvas Card Menu Expand State
const expandedCanvasId = ref<string | null>(null)

// 回收站相关状态
const showTrashView = ref(false)
const trashCanvases = ref<any[]>([])
const trashLoading = ref(false)
const isTeamOwner = ref(false)


// Helper function to get project display name
function getProjectDisplayName(p: Project): string {
  if (p.isDefault) {
    return t('canvas.projects.myDrafts')
  }
  return p.name
}

// --- Computed ---
const currentTeamProjects = computed(() => {
  let list = projects.value
  if (projectSearch.value) {
    const k = projectSearch.value.toLowerCase()
    list = list.filter(p => {
      const displayName = getProjectDisplayName(p).toLowerCase()
      return displayName.includes(k)
    })
  }
  return list
})

const filteredCanvases = computed(() => {
  let list = allCanvases.value

  // Filter by search
  if (canvasSearch.value) {
    const k = canvasSearch.value.toLowerCase()
    list = list.filter(c => String(c.title || '').toLowerCase().includes(k))
  }

  // In a real app, filter by project ID
  // For mock:
  // If currentProject is Default -> Show all canvases that DON'T have a valid projectId (or all of them for now as per requirement)
  if (currentProject.value?.isDefault) {
     return list.filter(c => !c.canvasProjectId)
  } else {
      // Show canvases belonging to this custom project
      const pid = currentProject.value?.id
      return list.filter(c => c.canvasProjectId === pid)
  }
})

// Register Promo Toast
const showRegisterPromo = ref(false)
let registerPromoTimer: number | null = null

function hideRegisterPromo() {
  showRegisterPromo.value = false
  if (registerPromoTimer) {
    clearTimeout(registerPromoTimer)
    registerPromoTimer = null
  }
}

function triggerRegisterPromo() {
  if (authStore.isLogin) return
  hideRegisterPromo()
  showRegisterPromo.value = true
  registerPromoTimer = window.setTimeout(() => {
    hideRegisterPromo()
  }, 15000)
}

function handleRegisterPromoClick() {
  hideRegisterPromo()
  authStore.setLoginDialog(true)
}

watch(
  () => authStore.isLogin,
  (logged) => {
    if (logged) hideRegisterPromo()
  },
)

onBeforeUnmount(() => {
  hideRegisterPromo()
})

// --- Methods: Initialization ---
onMounted(async () => {
  await loadTeams()
  if (activeTeamId.value) {
    await loadProjects()
    await loadCanvases()
  }
  handleUrlParams()
  // Trigger register promo for unauthenticated users
  if (!authStore.isLogin) {
    triggerRegisterPromo()
  }
  // 处理 URL 中的 projectId 参数（从画布编辑界面返回时使用）
  handleProjectIdParam()
})

function handleProjectIdParam() {
  // 优先从 sessionStorage 读取返回的项目 ID，其次从 URL 参数中读取
  const storedProjectId = sessionStorage.getItem('returnToProjectId')
  const routeProjectId = Array.isArray(route.query.projectId) ? route.query.projectId[0] : route.query.projectId
  const projectIdParam = storedProjectId || routeProjectId

  if (projectIdParam) {
    const targetProject = findReturnProject(projects.value, projectIdParam as string)
    if (targetProject) {
      currentProject.value = targetProject
    }
    // 清除 sessionStorage 和 URL 参数
    if (storedProjectId) {
      sessionStorage.removeItem('returnToProjectId')
    }
    if (route.query.projectId) {
      const query = { ...route.query }
      delete query.projectId
      router.replace({ query })
    }
  }
  // 清除 returnToTeamId（已在 loadTeams 中使用）
  sessionStorage.removeItem('returnToTeamId')
  restoringProjectNavigation.value = false
}

async function handleUrlParams() {
  const { action, pkgId } = route.query
  if (action === 'subscribe' && pkgId) {
    if (!authStore.isLogin) {
      authStore.setLoginDialog(true)
    } else {
      performSubscription(String(pkgId))
    }
  }
}

async function performSubscription(pkgId: string) {
  try {
    const res: any = await fetchGetPackageAPI({ status: 1, size: 100 })
    const list = res?.data?.rows || []
    const pkg = list.find((p: any) => String(p.id) === pkgId)
    if (pkg) {
      globalStore.updateOrderInfo({ pkgInfo: pkg })
      globalStore.updatePayDialog(true)

      // Clean up URL query to prevent re-triggering
      const query = { ...route.query }
      delete query.action
      delete query.pkgId
      router.replace({ query })
    }
  } catch (error) {
    console.error('Subscription error:', error)
  }
}

// Watch for login success to resume subscription
watch(() => authStore.isLogin, (newVal) => {
  if (newVal && route.query.action === 'subscribe') {
    handleUrlParams()
  }
})

async function loadProjects() {
  const defaultProj = createDefaultProject()
  try {
     const res: any = await fetchProjectList({ teamId: Number(activeTeamId.value) })
     const rawList = Array.isArray(res) ? res : (res?.data || [])
     const list = rawList.map((p: any) => ({
        ...p,
        updateTime: p.updatedAt ? new Date(p.updatedAt).getTime() : Date.now(),
        canvasCount: Number(p.canvasCount || 0)
     }))
     projects.value = [defaultProj, ...list]
  } catch {
     projects.value = [defaultProj]
  }
}

// Removed initMockProjects logic


function createDefaultProject(): Project {
  // Initial fallback name, will be updated by display function
  return {
    id: 'default',
    name: '我的草稿', // This is just a placeholder, actual display uses getProjectDisplayName
    canvasCount: 0,
    updateTime: Date.now(),
    isDefault: true
  }
}

function saveProjects() {
  localStorage.setItem('canvas_mock_projects', JSON.stringify(projects.value))
}

async function loadTeams() {
  try { await initTeamAPI<any>() } catch {}
  const rsp: any = await getMyJoinedTeamsAPI<any>()
  const rows = rsp?.rows || rsp?.data?.rows || []
  joinedTeams.value = Array.isArray(rows) ? rows : []

  // 优先级：1. sessionStorage 中的 returnToTeamId（面包屑返回）
  //         2. localStorage 中保存的上次选中的团队
  //         3. owner 角色的团队
  //         4. 列表中的第一个团队
  const returnToTeamId = sessionStorage.getItem('returnToTeamId')
  const savedTeamId = localStorage.getItem('lastActiveTeamId')
  const ownerMembership = joinedTeams.value.find(t => String(t?.role || '') === 'owner')

  let targetTeamId: number | null = null

  if (returnToTeamId) {
    const tid = Number(returnToTeamId)
    if (joinedTeams.value.some(t => t.team?.id === tid)) {
      targetTeamId = tid
    }
  }

  if (!targetTeamId && savedTeamId) {
    const tid = Number(savedTeamId)
    if (joinedTeams.value.some(t => t.team?.id === tid)) {
      targetTeamId = tid
    }
  }

  if (!targetTeamId) {
    targetTeamId = Number(ownerMembership?.team?.id || joinedTeams.value[0]?.team?.id || 0)
  }

  activeTeamId.value = targetTeamId
}

// 新用户引导:模板 Gallery
const templateOnboardingVisible = ref(false)
const templateOnboardingList = ref<CanvasTemplateItem[]>([])
const templateOnboardingLoading = ref(false)
const templateOnboardingFetched = ref(false)
// 标记 key 按用户隔离,避免不同账号在同一浏览器互相污染
function getOnboardingKey() {
  const u: any = (authStore as any)?.userInfo || {}
  const uid = u.id ?? u.userId ?? u.username ?? u.email
  return uid ? `templateOnboardingSeen:${uid}` : ''
}
function markOnboardingSeen() {
  const key = getOnboardingKey()
  if (!key) return
  try { localStorage.setItem(key, '1') } catch {}
}
async function openTemplateOnboarding() {
  templateOnboardingVisible.value = true
  if (templateOnboardingFetched.value) return
  try {
    templateOnboardingLoading.value = true
    const rsp: any = await fetchCanvasTemplateList()
    templateOnboardingList.value = Array.isArray(rsp?.list) ? rsp.list : Array.isArray(rsp?.data?.list) ? rsp.data.list : []
    templateOnboardingFetched.value = true
  } catch {
    templateOnboardingList.value = []
  } finally {
    templateOnboardingLoading.value = false
  }
}
function onTemplateOnboardingClose(v: boolean) {
  templateOnboardingVisible.value = v
  if (!v) markOnboardingSeen()
}
function onSelectOnboardingTemplate(tpl: CanvasTemplateItem) {
  if (!tpl?.id) return
  markOnboardingSeen()
  templateOnboardingVisible.value = false
  router.push({ path: '/canvas/preview', query: { templateId: String(tpl.id) } })
}

async function loadCanvases() {
  canvasLoading.value = true
  try {
    // Fetch a large batch to simulate "All Canvases"
    const res: any = await fetchCanvasListByTeam({ teamId: Number(activeTeamId.value), page: 1, size: 100 })
    const rows = res?.rows || res?.data?.rows || res?.data?.list || res?.list || []

    // 保存团队拥有者状态
    isTeamOwner.value = !!res?.isOwner

    // Merge backend data with local mock project data if needed
    // For now we just store them
    allCanvases.value = rows

    // Update default project stats (count unclassified)
    const def = projects.value.find(p => p.isDefault)
    if (def) {
      const unclassified = rows.filter((c: any) => !c.canvasProjectId)
      def.canvasCount = unclassified.length
      def.updateTime = unclassified.length > 0 ? new Date(unclassified[0].updatedAt).getTime() : Date.now()
      if (unclassified.length > 0) def.coverImage = unclassified[0].snapshotUrl
    }

    // Update other projects stats from fetched list (optional, backend list already included counts, but this is fresher)
    // We can rely on loadProjects for project counts, or update locally here.
    // Local update:
    projects.value.forEach(p => {
       if (!p.isDefault) {
          const count = rows.filter((c: any) => c.canvasProjectId === p.id).length
          p.canvasCount = count
          // Update cover if needed
       }
    })

    // 新用户首次引导:无任何画布 + 当前用户未标记看过模板 → 自动弹出模板 Gallery
    // 新注册自动登录场景下 authStore.userInfo 可能还在 in-flight,先确保拉到 userId
    try {
      if (rows.length === 0) {
        if (!getOnboardingKey()) {
          try { await authStore.getUserInfo() } catch {}
        }
        const key = getOnboardingKey()
        if (key && !localStorage.getItem(key)) {
          openTemplateOnboarding()
        }
      }
    } catch {}
  } finally {
    canvasLoading.value = false
  }
}

// --- 回收站相关方法 ---
async function loadTrash() {
  if (!activeTeamId.value) return
  trashLoading.value = true
  try {
    const res: any = await fetchTrashList({ teamId: Number(activeTeamId.value), page: 1, size: 100 })
    trashCanvases.value = res?.data?.rows || []
    isTeamOwner.value = !!res?.data?.isOwner
  } catch (error) {
    trashCanvases.value = []
  } finally {
    trashLoading.value = false
  }
}

function openTrashView() {
  showTrashView.value = true
  currentProject.value = null
  loadTrash()
}

function closeTrashView() {
  showTrashView.value = false
  trashCanvases.value = []
}

async function handleRestoreCanvas(c: any) {
  try {
    await fetchTrashRestore({ canvasId: c.canvasId })
    ms.success(t('canvas.projects.restored'))
    await loadTrash()
    await loadCanvases()
  } catch {
    ms.error(t('canvas.projects.restoreFailed'))
  }
}

async function handlePermanentDelete(c: any) {
  dialog.warning({
    title: t('canvas.projects.permanentDelete'),
    content: t('canvas.projects.confirmPermanentDelete'),
    positiveText: t('canvas.projects.delete'),
    negativeText: t('canvas.projects.cancel'),
    onPositiveClick: async () => {
      try {
        await fetchTrashPermanentDelete({ canvasId: c.canvasId })
        trashCanvases.value = trashCanvases.value.filter(canvas => canvas.canvasId !== c.canvasId)
        ms.success(t('canvas.projects.deleted'))
      } catch {
        ms.error(t('canvas.projects.deleteFailed'))
      }
    }
  })
}

// --- Methods: Project Actions ---

function handleCreateProject() {
  newProjectName.value = ''
  newProjectDesc.value = ''
  selectedTheme.value = 'blue'
  showCreateProject.value = true
}

async function confirmCreateProject() {
  if (creatingProject.value)
    return
  if (!newProjectName.value.trim())
    return

  creatingProject.value = true
  try {
    await fetchProjectCreate({
      name: newProjectName.value,
      description: newProjectDesc.value,
      theme: selectedTheme.value,
      teamId: Number(activeTeamId.value),
    })

    // Reload projects
    await loadProjects()
    saveProjects() // might not strictly need this anymore but keeps local consistent
    showCreateProject.value = false
    newProjectName.value = ''
    newProjectDesc.value = ''
    selectedTheme.value = 'blue'
    ms.success(t('canvas.projects.projectCreated'))
  }
  catch {
    ms.error(t('canvas.projects.createFailed'))
  }
  finally {
    creatingProject.value = false
  }
}


function openProject(p: Project) {
  currentProject.value = p
}

function backToRoot() {
  currentProject.value = null
  loadCanvases() // reload to refresh stats
}

function deleteProject(p: Project) {
  if (p.isDefault) return
  dialog.warning({
    title: t('canvas.projects.deleteProject'),
    content: t('canvas.projects.confirmDeleteProject'),
    positiveText: t('canvas.projects.delete'),
    negativeText: t('canvas.projects.cancel'),
    onPositiveClick: async () => {
      await fetchProjectDelete({ id: Number(p.id) })
      // Reload everything
      await loadProjects()
      await loadCanvases()
      if (currentProject.value?.id === p.id) currentProject.value = null
      ms.success(t('canvas.projects.projectDeleted'))
    }
  })
}

// Rename Project
function handleRenameProject(p: Project) {
  projectToRename.value = p
  renameProjectName.value = p.name
  showRenameProject.value = true
}

async function confirmRenameProject() {
  if (!renameProjectName.value.trim() || !projectToRename.value) return

  try {
     await fetchProjectUpdate({ id: Number(projectToRename.value.id), name: renameProjectName.value })
     await loadProjects()
     showRenameProject.value = false
     ms.success(t('canvas.projects.projectRenamed'))
  } catch {}
}


// --- Methods: Canvas Actions ---
async function handleCreateCanvas() {
  if (creatingCanvas.value) return
  if (!activeTeamId.value) return
  if (!authStore.isLogin) { authStore.setLoginDialog(true); return }

  creatingCanvas.value = true
  try {
    const cr: any = await fetchCanvasCreate({ teamId: Number(activeTeamId.value) } as any)
    const canvasId = cr?.canvasId || cr?.data?.canvasId
    if (!canvasId) return

    // Bind to current project
    if (currentProject.value && !currentProject.value.isDefault) {
       await fetchMoveCanvas({ canvasId, canvasProjectId: Number(currentProject.value.id) })
    }

    router.push({ path: '/canvas', query: { canvasId: String(canvasId), new: '1' } })
  } catch (e) {
  } finally {
    creatingCanvas.value = false
  }
}

function navigateToCanvas(c: any) {
   router.push({ path: '/canvas', query: { canvasId: String(c.canvasId || c.id) } })
}

function handleDeleteCanvas(c: any) {
  dialog.warning({
    title: t('canvas.projects.deleteCanvas'),
    content: t('canvas.projects.confirmDeleteCanvas'),
    positiveText: t('canvas.projects.delete'),
    negativeText: t('canvas.projects.cancel'),
    onPositiveClick: async () => {
      await fetchCanvasDelete({ canvasId: c.canvasId })
      allCanvases.value = allCanvases.value.filter(canvas => canvas.canvasId !== c.canvasId)
      ms.success(t('canvas.projects.deleted'))
      closeCanvasMenu()
    }
  })
}

// Rename Canvas
function handleRenameCanvas(c: any) {
  canvasToRename.value = c
  renameCanvasName.value = c.title || ''
  showRenameCanvas.value = true
}

async function confirmRenameCanvas() {
  if (!renameCanvasName.value.trim() || !canvasToRename.value) return

  try {
    await fetchCanvasUpdate({
      canvasId: canvasToRename.value.canvasId,
      title: renameCanvasName.value.trim()
    })
    // Update local state
    const canvas = allCanvases.value.find(c => c.canvasId === canvasToRename.value.canvasId)
    if (canvas) {
      canvas.title = renameCanvasName.value.trim()
    }
    await loadCanvases() // Reload to ensure consistency
    showRenameCanvas.value = false
    ms.success(t('canvas.projects.canvasTitleUpdated'))
    closeCanvasMenu()
  } catch (e) {
    ms.error(t('canvas.projects.updateFailed'))
  }
}

// Formatters
function formatTime(ts: number | string) {
  const d = new Date(ts)
  return d.toLocaleDateString()
}

function formatTeamName(name: string) {
  if (!name) return t('canvas.projects.untitledTeam')
  const match = name.match(/^(.*)的团队$/)
  if (match) {
    const ownerName = match[1] === '我的' ? t('userCenter.me') : match[1]
    return `${ownerName}的团队`
  }
  return name
}

async function onConfirmSetCover() {
  if (!currentItemForCover.value) return
  try {
     await fetchCanvasUpdate({ canvasId: currentItemForCover.value.canvasId, snapshotUrl: coverUrl.value })
     currentItemForCover.value.snapshotUrl = coverUrl.value
     showSetCoverModal.value = false
     ms.success(t('canvas.projects.coverUpdated'))
  } catch {}
}

async function confirmMoveCanvas() {
  if (!canvasToMove.value || !targetProjectId.value) return

  // 'default' string id maps to null in backend
  const targetId = targetProjectId.value === 'default' ? null : Number(targetProjectId.value)

  try {
     // @ts-ignore
     await fetchMoveCanvas({ canvasId: canvasToMove.value.canvasId, canvasProjectId: targetId })

     // Update local state without full reload
     // Or just reload
     await loadCanvases()
     // Also reload projects to update counts
     await loadProjects()

     showMoveCanvasModal.value = false
     ms.success(t('canvas.projects.moveSuccess'))
  } catch {}
}

// Project Card Menu Toggle
function toggleProjectMenu(projectId: string | number, event?: Event) {
  if (event) {
    event.stopPropagation()
  }
  if (expandedProjectId.value === projectId) {
    expandedProjectId.value = null
  } else {
    expandedProjectId.value = projectId
  }
}

function closeProjectMenu() {
  expandedProjectId.value = null
}

// Canvas Card Menu Toggle
function toggleCanvasMenu(canvasId: string, event?: Event) {
  if (event) {
    event.stopPropagation()
  }
  if (expandedCanvasId.value === canvasId) {
    expandedCanvasId.value = null
  } else {
    expandedCanvasId.value = canvasId
  }
}

function closeCanvasMenu() {
  expandedCanvasId.value = null
}

// Click outside to close menu (updated to handle both project and canvas menus)
function handleClickOutside(event: MouseEvent) {
  const target = event.target as HTMLElement
  if (!target.closest('.project-menu-container') && !target.closest('.canvas-menu-container')) {
    closeProjectMenu()
    closeCanvasMenu()
  }
}

onMounted(() => {
  document.addEventListener('click', handleClickOutside)
})

onBeforeUnmount(() => {
  document.removeEventListener('click', handleClickOutside)
})
</script>

<template>
  <div class="projects-shell h-full bg-[#0f0f11] text-gray-200">
    <CreationStudioShell title="画布" :show-panel="false" :show-toolbar="false">
      <template #content>
        <div class="projects-shell__body h-full min-h-0">
          <div class="project-manager h-full overflow-y-auto bg-[#0f0f11] text-gray-200">

    <!-- Top Bar: Teams & Stats -->
    <div v-if="!restoringProjectNavigation" class="sticky top-0 z-20 bg-[#0f0f11]/90 backdrop-blur-md border-b border-white/5 px-3 sm:px-6 py-4 flex items-center justify-between">
      <div class="flex items-center gap-4">
        <div class="font-bold text-xl text-white tracking-wide flex items-center">
           <!-- Team Switcher (Root View) -->
           <n-popover
             v-if="!currentProject"
             v-model:show="showTeamPopover"
             trigger="click"
             placement="bottom-start"
             :show-arrow="false"
             raw
             class="!bg-transparent !p-0 !shadow-none !border-none"
           >
              <template #trigger>
                 <div class="flex items-center gap-3 px-2 py-1.5 -ml-2 rounded-lg hover:bg-white/5 cursor-pointer transition-colors border border-transparent hover:border-white/5 group select-none">
                    <!-- Avatar -->
                    <div class="w-7 h-7 rounded-md bg-gradient-to-br from-[#edcf83] to-[#d7b667] flex items-center justify-center text-black text-xs font-bold shadow-[0_0_10px_rgba(237,207,131,0.2)]">
                       {{ currentTeamInfo.name?.charAt(0).toUpperCase() || 'T' }}
                    </div>
                    <!-- Name & Arrow -->
                    <div class="flex items-center gap-2">
                       <span class="font-bold text-white text-lg tracking-wide">{{ formatTeamName(currentTeamInfo.name) }}</span>
                       <SvgIcon icon="mdi:chevron-down" class="text-gray-500 group-hover:text-white transition-colors" :class="{ 'rotate-180': showTeamPopover }" />
                    </div>
                 </div>
              </template>

              <!-- Dropdown Content -->
              <div class="w-[280px] bg-[#1A1A1D] border border-[#333] rounded-xl shadow-2xl overflow-hidden flex flex-col mt-2">


                 <!-- List -->
                 <div class="py-2 max-h-[320px] overflow-y-auto custom-scrollbar">
                    <div
                      v-for="t in joinedTeams"
                      :key="t.team.id"
                      class="px-3 mx-2 my-0.5 py-2 rounded-lg flex items-center justify-between cursor-pointer transition-colors hover:bg-[#27272A] group"
                      :class="activeTeamId === t.team.id ? 'bg-[#27272A]' : ''"
                      @click="switchTeam(Number(t.team.id))"
                    >
                       <div class="flex items-center gap-3">
                          <div class="w-6 h-6 rounded bg-[#333] flex items-center justify-center text-xs text-white/70 font-medium">
                             {{ t.team.name?.charAt(0).toUpperCase() }}
                          </div>
                          <span class="text-sm text-gray-300 group-hover:text-white font-medium">
                             {{ formatTeamName(t.team.name) }}
                          </span>
                       </div>

                       <SvgIcon v-if="activeTeamId === t.team.id" icon="mdi:check" class="text-[#edcf83]" />
                    </div>
                 </div>


              </div>
           </n-popover>

            <!-- Project Breadcrumb (Sub-view) -->
            <span v-else class="flex items-center gap-2">
              <span class="text-gray-500 hover:text-white cursor-pointer transition-colors" @click="backToRoot">{{ t('canvas.projects.allProjects') }}</span>
              <SvgIcon icon="mdi:chevron-right" class="text-gray-600" />
              <span class="text-[#edcf83]">{{ getProjectDisplayName(currentProject) }}</span>
            </span>
        </div>
      </div>

      <div class="flex items-center gap-2 sm:gap-3">
         <!-- 回收站图标按钮 (在回收站视图中隐藏) -->
         <button
           v-if="!showTrashView"
           @click="openTrashView"
           class="w-9 h-9 rounded-full bg-[#1A1A1D] border border-white/10 hover:border-red-500/50 hover:bg-red-500/10 hidden sm:flex items-center justify-center transition-all group"
           :title="t('canvas.projects.trashBin')"
         >
           <SvgIcon icon="mdi:delete-restore" class="text-lg text-gray-400 group-hover:text-red-400 transition-colors" />
         </button>

         <!-- 搜索框 (在回收站视图中隐藏) -->
         <div v-if="!showTrashView" class="relative group hidden md:block">
            <input
              v-if="!currentProject"
              v-model="projectSearch"
              :placeholder="t('canvas.projects.searchProject')"
              class="w-48 h-9 bg-[#1A1A1D] border border-white/10 rounded-full px-4 text-xs focus:border-[#edcf83]/50 focus:w-64 transition-all outline-none"
            />
            <input
              v-else
              v-model="canvasSearch"
              :placeholder="t('canvas.projects.searchCanvas')"
              class="w-48 h-9 bg-[#1A1A1D] border border-white/10 rounded-full px-4 text-xs focus:border-[#edcf83]/50 focus:w-64 transition-all outline-none"
            />
         </div>
         <UserInfo v-if="authStore.isEmbeddedAuthorizedLogin" show-user account-only class="projects-account-control" />
      </div>
    </div>

    <!-- Content Area -->
    <div v-if="!restoringProjectNavigation" class="p-6 max-w-[1600px] mx-auto">

      <!-- VIEW 1: PROJECT LIST -->
      <div v-if="!currentProject && !showTrashView" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 gap-6">

        <!-- New Project Card -->
        <div
          class="aspect-[4/3] rounded-xl border-2 border-dashed border-[#333] hover:border-[#edcf83] hover:bg-[#edcf83]/5 cursor-pointer flex flex-col items-center justify-center gap-3 transition-all group"
          @click="handleCreateProject"
        >
          <div class="w-10 h-10 rounded-full bg-[#1A1A1D] flex items-center justify-center group-hover:bg-[#edcf83] transition-colors">
            <SvgIcon icon="mdi:plus" class="text-xl text-gray-400 group-hover:text-black" />
          </div>
          <span class="text-sm font-medium text-gray-400 group-hover:text-[#edcf83]">{{ t('canvas.projects.createProject') }}</span>
        </div>

        <!-- Project Cards -->
        <template v-for="p in currentTeamProjects" :key="p.id">
          <div
            class="stack-card-container group cursor-pointer"
            @click="openProject(p)"
          >
            <!-- Stack Effect Layers -->
            <div class="stack-layer layer-2"></div>
            <div class="stack-layer layer-1"></div>

            <!-- Main Card -->
            <div class="relative bg-[#1A1A1D] border border-white/10 rounded-xl overflow-hidden aspect-[4/3] flex flex-col transition-transform group-hover:-translate-y-1">
              <!-- Cover -->
              <div class="h-[65%] w-full bg-[#111] relative overflow-hidden" :style="!p.coverImage && p.theme ? { background: getThemeBg(p.theme) } : {}">
                 <img v-if="p.coverImage" :src="previewMediaUrl(p.coverImage)" class="w-full h-full object-cover opacity-60 group-hover:scale-105 transition-transform duration-500" />
                 <div v-else-if="!p.theme" class="w-full h-full flex items-center justify-center bg-white/5">
                   <SvgIcon icon="mdi:folder-outline" class="text-4xl text-white/10" />
                 </div>
                 <!-- If theme exists, add a subtle pattern or icon? For now just the gradient is clean/modern -->
                 <div class="absolute inset-0 bg-gradient-to-t from-[#1A1A1D] to-transparent opacity-80"></div>
              </div>
              <!-- Info -->
              <div class="flex-1 p-4 flex flex-col justify-between relative">
                 <div class="flex flex-col gap-0.5">
                   <div class="flex items-start justify-between">
                     <div class="font-bold text-white truncate pr-2 leading-tight">{{ getProjectDisplayName(p) }}</div>
                     <SvgIcon v-if="p.isDefault" icon="mdi:inbox" class="text-[#edcf83]" />
                   </div>
                   <div v-if="p.description" class="text-xs text-gray-500 truncate opacity-80">{{ p.description }}</div>
                 </div>

                 <div class="text-xs text-gray-500 flex justify-between items-end mt-2">
                   <span>{{ p.canvasCount }}{{ t('canvas.projects.canvasCount') }}</span>
                   <span class="font-mono opacity-60">{{ formatTime(p.updateTime) }}</span>
                 </div>
              </div>

              <!-- Project Actions Menu (Top Right) -->
              <div
                v-if="!p.isDefault"
                class="project-menu-container absolute top-2 right-2 z-10 flex items-center"
                :class="expandedProjectId === p.id ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'"
                @click.stop
              >
                <!-- Three Dots Button (Default State) -->
                <button
                  v-if="expandedProjectId !== p.id"
                  class="w-8 h-8 rounded-full bg-black/40 hover:bg-black/60 text-white/70 hover:text-white flex items-center justify-center transition-all duration-200 backdrop-blur-sm"
                  @click="toggleProjectMenu(p.id, $event)"
                  :title="t('canvas.projects.moreActions')"
                >
                  <SvgIcon icon="mdi:dots-horizontal" class="text-lg" />
                </button>

                <!-- Expanded Actions (Animated) -->
                <div
                  v-else
                  class="flex items-center gap-2 animate-expand-left"
                >
                  <!-- Rename Button -->
                  <button
                    class="w-8 h-8 rounded-full bg-black/60 hover:bg-[#edcf83] text-white hover:text-black flex items-center justify-center transition-all duration-200 backdrop-blur-sm shadow-lg hover:scale-110 animate-slide-in-left"
                    @click="handleRenameProject(p); closeProjectMenu()"
                    :title="t('canvas.projects.rename')"
                    style="animation-delay: 0.05s"
                  >
                    <SvgIcon icon="mdi:pencil" class="text-base" />
                  </button>
                  <!-- Delete Button (仅创建者或团队owner可见) -->
                  <button
                    v-if="(p as any).canDelete"
                    class="w-8 h-8 rounded-full bg-black/60 hover:bg-red-500 text-white hover:text-white flex items-center justify-center transition-all duration-200 backdrop-blur-sm shadow-lg hover:scale-110 animate-slide-in-left"
                    @click="deleteProject(p); closeProjectMenu()"
                    :title="t('canvas.projects.delete')"
                    style="animation-delay: 0.1s"
                  >
                    <SvgIcon icon="mdi:trash-can-outline" class="text-base" />
                  </button>
                  <!-- Close Button (Optional - X icon to close) -->
                  <button
                    class="w-8 h-8 rounded-full bg-black/60 hover:bg-white/20 text-white flex items-center justify-center transition-all duration-200 backdrop-blur-sm shadow-lg hover:scale-110 animate-slide-in-left"
                    @click="closeProjectMenu()"
                    :title="t('canvas.projects.close')"
                    style="animation-delay: 0.15s"
                  >
                    <SvgIcon icon="mdi:close" class="text-base" />
                  </button>
                </div>
              </div>
            </div>
          </div>


        </template>
      </div>


      <!-- VIEW 2: PROJECT DETAIL (CANVAS LIST) -->
      <div v-else-if="currentProject && !showTrashView">
         <div class="flex items-start justify-between mb-6">
           <div class="flex flex-col gap-1">
             <h2 class="text-2xl font-bold text-white flex items-center gap-3">
                {{ getProjectDisplayName(currentProject) }}
                <div v-if="!currentProject.isDefault" class="flex gap-2 text-gray-500 text-sm"></div>
             </h2>
             <div v-if="currentProject.description" class="text-sm text-gray-500 max-w-3xl leading-relaxed">
               {{ currentProject.description }}
             </div>
           </div>
         </div>

         <!-- Canvas Grid -->
         <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 gap-5">

            <!-- Create Canvas Card -->
            <div
              class="aspect-[4/3] rounded-xl border-2 border-dashed border-[#333] flex flex-col items-center justify-center gap-3 transition-all group"
              :class="creatingCanvas ? 'opacity-60 cursor-not-allowed pointer-events-none' : 'cursor-pointer hover:border-[#edcf83] hover:bg-[#edcf83]/5'"
              :aria-disabled="creatingCanvas"
              @click="handleCreateCanvas"
            >
              <div class="w-12 h-12 rounded-full bg-[#1A1A1D] flex items-center justify-center group-hover:bg-[#edcf83] transition-colors border border-white/10">
                <SvgIcon icon="mdi:plus" class="text-2xl text-gray-400 group-hover:text-black" />
              </div>
              <span class="text-sm font-medium text-gray-400 group-hover:text-[#edcf83]">{{ t('canvas.projects.createCanvas') }}</span>
            </div>

            <!-- Existing Canvas Cards -->
            <div
              v-for="c in filteredCanvases"
              :key="c.id"
              class="group relative bg-[#1A1A1D] rounded-xl overflow-hidden border border-white/5 hover:border-[#edcf83]/50 transition-all hover:shadow-[0_0_20px_rgba(237,207,131,0.1)] cursor-pointer aspect-[4/3]"
              @click="navigateToCanvas(c)"
            >
               <!-- Full Image -->
               <CanvasCover :src="c.snapshotUrl" class="w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity" />

               <!-- Metadata Overlay (Hidden until hover) -->
               <div class="absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300 flex flex-col justify-end p-4">
                  <div class="text-white font-bold text-lg truncate transform translate-y-2 group-hover:translate-y-0 transition-transform duration-300">{{ c.title || t('canvas.projects.untitledCanvas') }}</div>
                  <div class="text-xs text-gray-300 mt-1 flex justify-between items-center transform translate-y-2 group-hover:translate-y-0 transition-transform duration-300 delay-75">
                     <span class="flex items-center gap-1">
                        <SvgIcon icon="mdi:account" class="text-xs" />
                        {{ c.ownerUsername || 'Me' }}
                     </span>
                     <span>{{ formatTime(c.updatedAt) }}</span>
                  </div>
               </div>

               <!-- Canvas Actions Menu (Top Right) -->
               <div
                 class="canvas-menu-container absolute top-2 right-2 z-20 flex items-center"
                 :class="expandedCanvasId === c.canvasId ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'"
                 @click.stop
               >
                 <!-- Three Dots Button (Default State) -->
                 <button
                   v-if="expandedCanvasId !== c.canvasId"
                   class="w-8 h-8 rounded-full bg-black/40 hover:bg-black/60 text-white/70 hover:text-white flex items-center justify-center transition-all duration-200 backdrop-blur-sm"
                   @click="toggleCanvasMenu(c.canvasId, $event)"
                   :title="t('canvas.projects.moreActions')"
                 >
                   <SvgIcon icon="mdi:dots-horizontal" class="text-lg" />
                 </button>

                 <!-- Expanded Actions (Animated) -->
                 <div
                   v-else
                   class="flex items-center gap-2 animate-expand-left"
                 >
                   <!-- Move Button -->
                   <button
                     class="w-8 h-8 rounded-full bg-black/60 hover:bg-[#edcf83] text-white hover:text-black flex items-center justify-center transition-all duration-200 backdrop-blur-sm shadow-lg hover:scale-110 animate-slide-in-left"
                     @click="canvasToMove = c; targetProjectId = currentProject?.id || 'default'; showMoveCanvasModal = true; closeCanvasMenu()"
                     :title="t('canvas.projects.moveToProject')"
                     style="animation-delay: 0.05s"
                   >
                     <SvgIcon icon="mdi:folder-move" class="text-base" />
                   </button>
                   <!-- Edit Button -->
                   <button
                     class="w-8 h-8 rounded-full bg-black/60 hover:bg-[#edcf83] text-white hover:text-black flex items-center justify-center transition-all duration-200 backdrop-blur-sm shadow-lg hover:scale-110 animate-slide-in-left"
                     @click="handleRenameCanvas(c)"
                     :title="t('canvas.projects.editTitle')"
                     style="animation-delay: 0.1s"
                   >
                     <SvgIcon icon="mdi:pencil" class="text-base" />
                   </button>
                   <!-- Delete Button (仅创建者或团队owner可见) -->
                   <button
                     v-if="c.canDelete"
                     class="w-8 h-8 rounded-full bg-black/60 hover:bg-red-500 text-white hover:text-white flex items-center justify-center transition-all duration-200 backdrop-blur-sm shadow-lg hover:scale-110 animate-slide-in-left"
                     @click="handleDeleteCanvas(c)"
                     :title="t('canvas.projects.delete')"
                     style="animation-delay: 0.15s"
                   >
                     <SvgIcon icon="mdi:trash-can-outline" class="text-base" />
                   </button>
                   <!-- Close Button -->
                   <button
                     class="w-8 h-8 rounded-full bg-black/60 hover:bg-white/20 text-white flex items-center justify-center transition-all duration-200 backdrop-blur-sm shadow-lg hover:scale-110 animate-slide-in-left"
                     @click="closeCanvasMenu()"
                     :title="t('canvas.projects.close')"
                     style="animation-delay: 0.2s"
                   >
                     <SvgIcon icon="mdi:close" class="text-base" />
                   </button>
                 </div>
               </div>
            </div>

         </div>

         <!-- Empty State (Only if no canvases and not including the create card) -->
         <!-- Since Create card is always there, we don't strictly need a huge empty state, but if filtered results are 0 (e.g. search mismatch), we should show something.
              However, the logic above puts Create Card inside the grid. So filteredCanvases check needs to separate layout.
          -->
      </div>

      <!-- VIEW 3: TRASH BIN (回收站视图) -->
      <div v-if="showTrashView" class="trash-view">
        <!-- 回收站头部 -->
        <div class="flex items-center justify-between mb-6">
          <div class="flex items-center gap-3">
            <button
              class="w-10 h-10 rounded-full bg-[#1A1A1D] hover:bg-white/10 flex items-center justify-center transition-colors"
              @click="closeTrashView"
            >
              <SvgIcon icon="mdi:arrow-left" class="text-xl text-gray-400" />
            </button>
            <div>
              <h2 class="text-2xl font-bold text-white flex items-center gap-2">
                {{ t('canvas.projects.trashBin') }}
              </h2>
              <p class="text-sm text-gray-500 mt-1">{{ t('canvas.projects.trashDescription') }}</p>
            </div>
          </div>
        </div>

        <!-- 回收站内容 -->
        <div v-if="trashLoading" class="flex justify-center py-20">
          <div class="animate-spin w-8 h-8 border-2 border-[#edcf83] border-t-transparent rounded-full"></div>
        </div>

        <div v-else-if="trashCanvases.length === 0" class="text-center py-20">
          <SvgIcon icon="mdi:delete-empty" class="text-6xl text-gray-600 mx-auto mb-4" />
          <p class="text-gray-500">{{ t('canvas.projects.trashEmpty') }}</p>
        </div>

        <div v-else class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 gap-5">
          <div
            v-for="c in trashCanvases"
            :key="c.canvasId"
            class="group relative bg-[#1A1A1D] rounded-xl overflow-hidden border border-white/5 hover:border-red-500/30 transition-all aspect-[4/3]"
          >
            <!-- 画布封面 -->
            <CanvasCover :src="c.snapshotUrl" class="w-full h-full object-cover opacity-50" />

            <!-- 信息覆盖层 -->
            <div class="absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-transparent flex flex-col justify-end p-4">
              <div class="text-white font-bold truncate">{{ c.title || t('canvas.projects.untitledCanvas') }}</div>
              <div class="text-xs text-gray-400 mt-1 flex justify-between">
                <span>{{ c.ownerUsername || 'Me' }}</span>
                <span>{{ t('canvas.projects.deletedAt') }}: {{ formatTime(c.deletedAt) }}</span>
              </div>

              <!-- 操作按钮 -->
              <div class="flex gap-2 mt-3">
                <button
                  v-if="c.canRestore"
                  class="flex-1 py-2 rounded-lg bg-[#edcf83] hover:bg-[#edcf83]/80 text-black text-sm font-medium flex items-center justify-center gap-1 transition-colors"
                  @click="handleRestoreCanvas(c)"
                >
                  <SvgIcon icon="mdi:restore" class="text-base" />
                  {{ t('canvas.projects.restore') }}
                </button>
                <button
                  v-if="c.canDelete"
                  class="py-2 px-3 rounded-lg bg-red-500/20 hover:bg-red-500 text-red-400 hover:text-white text-sm flex items-center justify-center transition-colors"
                  @click="handlePermanentDelete(c)"
                  :title="t('canvas.projects.permanentDelete')"
                >
                  <SvgIcon icon="mdi:delete-forever" class="text-base" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Create Project Modal -->
    <NModal
      v-model:show="showCreateProject"
      :mask-closable="true"
      class="custom-modal"
    >
      <!-- 自定义卡片容器 -->
      <div class="w-[480px] bg-[#141416] rounded-2xl border border-gray-800 shadow-2xl overflow-hidden flex flex-col">

        <!-- 1. 头部 -->
        <div class="px-6 py-5 border-b border-white/5 flex justify-between items-center bg-[#1A1A1D]">
          <h3 class="text-white font-bold text-lg">{{ t('canvas.projects.createProjectSpace') }}</h3>
          <div
            class="w-8 h-8 rounded-full hover:bg-white/10 flex items-center justify-center cursor-pointer transition text-gray-400 hover:text-white"
            @click="showCreateProject = false"
          >
            <SvgIcon icon="mdi:close" class="text-lg" />
          </div>
        </div>

        <!-- 2. 表单内容区 -->
        <div class="p-6 space-y-6">

          <!-- 项目名称 -->
          <div class="space-y-2">
            <label class="text-xs text-gray-400 font-medium ml-1">{{ t('canvas.projects.projectName') }} <span class="text-[#edcf83]">*</span></label>
            <div class="group relative">
              <input
                v-model="newProjectName"
                type="text"
                :placeholder="t('canvas.projects.projectNamePlaceholder')"
                class="w-full bg-[#1F1F23] text-white text-sm rounded-xl px-4 py-3 outline-none border border-transparent focus:border-[#edcf83]/50 focus:bg-[#27272A] transition-all placeholder-gray-600 pr-10"
                @keydown.enter="confirmCreateProject"
                autofocus
              />
              <SvgIcon icon="mdi:folder-outline" class="absolute right-4 top-3.5 text-gray-600 group-focus-within:text-[#edcf83] transition-colors" />
            </div>
          </div>

          <!-- 项目描述 -->
          <div class="space-y-2">
            <label class="text-xs text-gray-400 font-medium ml-1">{{ t('canvas.projects.projectDescription') }}</label>
            <textarea
              v-model="newProjectDesc"
              rows="3"
              :placeholder="t('canvas.projects.projectDescriptionPlaceholder')"
              class="w-full bg-[#1F1F23] text-white text-sm rounded-xl px-4 py-3 outline-none border border-transparent focus:border-[#edcf83]/50 focus:bg-[#27272A] transition-all placeholder-gray-600 resize-none"
            ></textarea>
          </div>

          <!-- 封面颜色/主题选择 (亮点功能) -->
          <div class="space-y-2">
            <label class="text-xs text-gray-400 font-medium ml-1">{{ t('canvas.projects.coverTheme') }}</label>
            <div class="flex gap-3">
              <!-- 循环渲染预设颜色 -->
              <div
                v-for="color in themeColors"
                :key="color.value"
                @click="selectedTheme = color.value"
                class="w-8 h-8 rounded-full cursor-pointer relative flex items-center justify-center transition-transform hover:scale-110"
                :class="[selectedTheme === color.value ? 'ring-2 ring-offset-2 ring-offset-[#141416] ring-[#edcf83]' : '']"
                :style="{ background: color.bg }"
              >
                <!-- 选中打勾 -->
                <SvgIcon v-if="selectedTheme === color.value" icon="mdi:check" class="text-white text-xs drop-shadow-md" />
              </div>
            </div>
          </div>

        </div>

        <!-- 3. 底部按钮 -->
        <div class="px-6 py-4 bg-[#1A1A1D] border-t border-white/5 flex justify-end gap-3">
          <button
            class="px-5 py-2.5 rounded-xl text-sm font-medium text-gray-400 hover:text-white hover:bg-white/5 transition"
            @click="showCreateProject = false"
          >
            {{ t('canvas.projects.cancel') }}
          </button>
          <button
            class="px-6 py-2.5 rounded-xl text-sm font-bold text-black bg-[#edcf83] hover:bg-[#f6dda0] transition shadow-[0_0_15px_rgba(237,207,131,0.2)] flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
            :disabled="creatingProject || !newProjectName.trim()"
            @click="confirmCreateProject"
          >
            <SvgIcon :icon="creatingProject ? 'mdi:loading' : 'mdi:plus'" class="text-sm" :class="{ 'animate-spin': creatingProject }" />
            {{ t('canvas.projects.createProjectButton') }}
          </button>
        </div>

      </div>
    </NModal>

    <!-- Rename Project Modal -->
    <NModal
      v-model:show="showRenameProject"
      :mask-closable="true"
      class="custom-modal"
    >
      <!-- 自定义卡片容器 -->
      <div class="w-[480px] bg-[#141416] rounded-2xl border border-gray-800 shadow-2xl overflow-hidden flex flex-col">

        <!-- 1. 头部 -->
        <div class="px-6 py-5 border-b border-white/5 flex justify-between items-center bg-[#1A1A1D]">
          <h3 class="text-white font-bold text-lg">{{ t('canvas.projects.renameProject') }}</h3>
          <div
            class="w-8 h-8 rounded-full hover:bg-white/10 flex items-center justify-center cursor-pointer transition text-gray-400 hover:text-white"
            @click="showRenameProject = false"
          >
            <SvgIcon icon="mdi:close" class="text-lg" />
          </div>
        </div>

        <!-- 2. 表单内容区 -->
        <div class="p-6 space-y-4">
          <div class="space-y-2">
            <label class="text-xs text-gray-400 font-medium ml-1">{{ t('canvas.projects.projectName') }} <span class="text-[#edcf83]">*</span></label>
            <div class="group relative">
              <input
                v-model="renameProjectName"
                type="text"
                :placeholder="t('canvas.projects.renameProjectPlaceholder')"
                class="w-full bg-[#1F1F23] text-white text-sm rounded-xl px-4 py-3 outline-none border border-transparent focus:border-[#edcf83]/50 focus:bg-[#27272A] transition-all placeholder-gray-600 pr-10"
                @keydown.enter="confirmRenameProject"
                autofocus
              />
              <SvgIcon icon="mdi:folder-outline" class="absolute right-4 top-3.5 text-gray-600 group-focus-within:text-[#edcf83] transition-colors" />
            </div>
          </div>
        </div>

        <!-- 3. 底部按钮 -->
        <div class="px-6 py-4 bg-[#1A1A1D] border-t border-white/5 flex justify-end gap-3">
          <button
            class="px-5 py-2.5 rounded-xl text-sm font-medium text-gray-400 hover:text-white hover:bg-white/5 transition"
            @click="showRenameProject = false"
          >
            {{ t('canvas.projects.cancel') }}
          </button>
          <button
            class="px-6 py-2.5 rounded-xl text-sm font-bold text-black bg-[#edcf83] hover:bg-[#f6dda0] transition shadow-[0_0_15px_rgba(237,207,131,0.2)] flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
            :disabled="!renameProjectName.trim()"
            @click="confirmRenameProject"
          >
            <SvgIcon icon="mdi:check" class="text-sm" />
            {{ t('canvas.projects.confirm') }}
          </button>
        </div>

      </div>
    </NModal>

    <!-- Rename Canvas Modal -->
    <NModal
      v-model:show="showRenameCanvas"
      :mask-closable="true"
      class="custom-modal"
    >
      <!-- 自定义卡片容器 -->
      <div class="w-[480px] bg-[#141416] rounded-2xl border border-gray-800 shadow-2xl overflow-hidden flex flex-col">

        <!-- 1. 头部 -->
        <div class="px-6 py-5 border-b border-white/5 flex justify-between items-center bg-[#1A1A1D]">
          <h3 class="text-white font-bold text-lg">{{ t('canvas.projects.editCanvasTitle') }}</h3>
          <div
            class="w-8 h-8 rounded-full hover:bg-white/10 flex items-center justify-center cursor-pointer transition text-gray-400 hover:text-white"
            @click="showRenameCanvas = false"
          >
            <SvgIcon icon="mdi:close" class="text-lg" />
          </div>
        </div>

        <!-- 2. 表单内容区 -->
        <div class="p-6 space-y-4">
          <div class="space-y-2">
            <label class="text-xs text-gray-400 font-medium ml-1">{{ t('canvas.projects.canvasTitle') }} <span class="text-[#edcf83]">*</span></label>
            <div class="group relative">
              <input
                v-model="renameCanvasName"
                type="text"
                :placeholder="t('canvas.projects.canvasTitlePlaceholder')"
                class="w-full bg-[#1F1F23] text-white text-sm rounded-xl px-4 py-3 outline-none border border-transparent focus:border-[#edcf83]/50 focus:bg-[#27272A] transition-all placeholder-gray-600 pr-10"
                @keydown.enter="confirmRenameCanvas"
                autofocus
              />
              <SvgIcon icon="mdi:file-document-edit-outline" class="absolute right-4 top-3.5 text-gray-600 group-focus-within:text-[#edcf83] transition-colors" />
            </div>
          </div>
        </div>

        <!-- 3. 底部按钮 -->
        <div class="px-6 py-4 bg-[#1A1A1D] border-t border-white/5 flex justify-end gap-3">
          <button
            class="px-5 py-2.5 rounded-xl text-sm font-medium text-gray-400 hover:text-white hover:bg-white/5 transition"
            @click="showRenameCanvas = false"
          >
            {{ t('canvas.projects.cancel') }}
          </button>
          <button
            class="px-6 py-2.5 rounded-xl text-sm font-bold text-black bg-[#edcf83] hover:bg-[#f6dda0] transition shadow-[0_0_15px_rgba(237,207,131,0.2)] flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
            :disabled="!renameCanvasName.trim()"
            @click="confirmRenameCanvas"
          >
            <SvgIcon icon="mdi:check" class="text-sm" />
            {{ t('canvas.projects.confirm') }}
          </button>
        </div>

      </div>
    </NModal>

    <!-- Cover Modal -->
    <n-modal v-model:show="showSetCoverModal" preset="card" :title="t('canvas.projects.setCoverTitle')" class="w-[460px]">
      <div class="flex flex-col items-center gap-4">
        <WishUpload
          v-model:url="coverUrl"
          :max="1"
          :astrict-types="['image/png','image/jpg','image/jpeg','image/bmp','image/webp']"
          :custom-style="true"
          :show-upload="!coverUrl"
        >
          <template #content>
            <div class="w-[320px] h-[320px] rounded-lg bg-[#f3f4f6] dark:bg-[#181818] border border-transparent dark:border-[#333] flex items-center justify-center">
              <div class="flex flex-col items-center text-[#6b7280] dark:text-[#9ca3af]">
                <SvgIcon icon="tabler:cloud-upload" class="text-[28px] mb-2" />
                <div class="text-sm">{{ t('canvas.projects.clickToUpload') }}</div>
              </div>
            </div>
          </template>
          <template #priview>
            <div class="w-[320px] h-[320px] rounded-lg overflow-hidden border border-transparent dark:border-[#333]">
              <img :src="previewMediaUrl(coverUrl)" alt="Cover preview" class="w-full h-full object-cover" />
            </div>
          </template>
        </WishUpload>
        <div class="flex items-center justify-end gap-2 w-full">
          <NButton quaternary @click="showSetCoverModal=false">{{ t('canvas.projects.cancel') }}</NButton>
          <NButton type="primary" color="#edcf83" class="!text-black" @click="onConfirmSetCover">{{ t('canvas.projects.confirm') }}</NButton>
        </div>
      </div>
    </n-modal>

    <!-- Move Canvas Modal -->
    <NModal
      v-model:show="showMoveCanvasModal"
      :mask-closable="true"
      class="custom-modal"
    >
      <!-- 自定义卡片容器 -->
      <div class="w-[480px] bg-[#141416] rounded-2xl border border-gray-800 shadow-2xl overflow-hidden flex flex-col">

        <!-- 1. 头部 -->
        <div class="px-6 py-5 border-b border-white/5 flex justify-between items-center bg-[#1A1A1D]">
          <h3 class="text-white font-bold text-lg">{{ t('canvas.projects.moveCanvasTo') }}</h3>
          <div
            class="w-8 h-8 rounded-full hover:bg-white/10 flex items-center justify-center cursor-pointer transition text-gray-400 hover:text-white"
            @click="showMoveCanvasModal = false"
          >
            <SvgIcon icon="mdi:close" class="text-lg" />
          </div>
        </div>

        <!-- 2. 项目列表内容区 -->
        <div class="p-6 flex flex-col gap-2 max-h-[400px] overflow-y-auto custom-scrollbar">
          <div
            v-for="p in projects"
            :key="p.id"
            class="px-4 py-3 rounded-xl flex items-center justify-between cursor-pointer transition-all duration-200 border"
            :class="targetProjectId === p.id
              ? 'bg-[#edcf83]/10 border-[#edcf83]/50 shadow-[0_0_10px_rgba(237,207,131,0.2)]'
              : 'bg-[#1F1F23] border-transparent hover:border-[#edcf83]/30 hover:bg-[#edcf83]/5'"
            @click="targetProjectId = p.id"
          >
            <div class="flex items-center gap-3 flex-1">
              <div
                class="w-10 h-10 rounded-lg flex items-center justify-center transition-colors"
                :class="p.isDefault
                  ? 'bg-[#edcf83]/20 text-[#edcf83]'
                  : 'bg-[#27272A] text-gray-400'"
              >
                <SvgIcon
                  :icon="p.isDefault ? 'mdi:inbox' : 'mdi:folder-outline'"
                  class="text-xl"
                />
              </div>
              <div class="flex flex-col flex-1 min-w-0">
                <span class="text-white text-sm font-medium truncate">
                  {{ getProjectDisplayName(p) }}
                </span>
                <span class="text-xs text-gray-500 mt-0.5">
                  {{ p.canvasCount }}{{ t('canvas.projects.canvasCount') }}
                </span>
              </div>
            </div>
            <div
              class="w-5 h-5 rounded-full border-2 flex items-center justify-center transition-all duration-200 ml-3 flex-shrink-0"
              :class="targetProjectId === p.id
                ? 'bg-[#edcf83] border-[#edcf83] shadow-[0_0_8px_rgba(237,207,131,0.4)]'
                : 'border-gray-600 hover:border-gray-500'"
            >
              <SvgIcon
                v-if="targetProjectId === p.id"
                icon="mdi:check"
                class="text-black text-xs font-bold"
              />
            </div>
          </div>
        </div>

        <!-- 3. 底部按钮 -->
        <div class="px-6 py-4 bg-[#1A1A1D] border-t border-white/5 flex justify-end gap-3">
          <button
            class="px-5 py-2.5 rounded-xl text-sm font-medium text-gray-400 hover:text-white hover:bg-white/5 transition"
            @click="showMoveCanvasModal = false"
          >
            {{ t('canvas.projects.cancel') }}
          </button>
          <button
            class="px-6 py-2.5 rounded-xl text-sm font-bold text-black bg-[#edcf83] hover:bg-[#f6dda0] transition shadow-[0_0_15px_rgba(237,207,131,0.2)] flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
            :disabled="!targetProjectId"
            @click="confirmMoveCanvas"
          >
            <SvgIcon icon="mdi:folder-move" class="text-sm" />
            {{ t('canvas.projects.confirmMove') }}
          </button>
        </div>

      </div>
    </NModal>

    <!-- Register Promo Toast -->
    <Transition name="toast-slide">
      <div
        v-if="showRegisterPromo"
        class="marketing-toast"
      >
        <div class="toast-header">
          <div>
            <div class="toast-title">{{ t('activity.marketing.toastTitle') }}</div>
            <div class="toast-highlight">
              <svg class="toast-icon" viewBox="0 0 24 24">
                <path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"></path>
              </svg>
              200
            </div>
          </div>
          <button class="close-btn" @click="hideRegisterPromo">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </div>

        <p class="toast-desc">
          {{ t('activity.marketing.toastDesc') }}
        </p>

        <div class="toast-actions">
          <button class="btn-secondary" @click="hideRegisterPromo">{{ t('activity.marketing.later') }}</button>
          <button class="btn-primary" @click="handleRegisterPromoClick">{{ t('activity.marketing.claim') }}</button>
        </div>
      </div>
    </Transition>

    <CanvasTemplateGalleryModal
      :show="templateOnboardingVisible"
      :templates="templateOnboardingList"
      :loading="templateOnboardingLoading"
      @update:show="onTemplateOnboardingClose"
      @select-template="onSelectOnboardingTemplate"
    />

          </div>
        </div>
      </template>
    </CreationStudioShell>
  </div>
</template>

<style scoped>
.stack-card-container {
  position: relative;
  width: 100%;
  aspect-ratio: 4 / 3;
}

.stack-layer {
  position: absolute;
  inset: 0;
  background: #1A1A1D;
  border: 1px solid rgba(255,255,255,0.05);
  border-radius: 12px;
  transition: all 0.3s ease;
  z-index: 0;
}

.layer-1 {
  transform: translateY(4px) scale(0.96);
  opacity: 0.6;
}

.layer-2 {
  transform: translateY(8px) scale(0.92);
  opacity: 0.3;
}

.group:hover .layer-1 {
  transform: translateY(6px) scale(0.96);
  opacity: 0.7;
}

.group:hover .layer-2 {
  transform: translateY(12px) scale(0.92);
  opacity: 0.4;
}

/* 自定义弹窗样式 */
:deep(.custom-modal .n-modal-body-wrapper) {
  display: flex;
  align-items: center;
  justify-content: center;
}

/* Project Menu Animations */
@keyframes expand-left {
  from {
    opacity: 0;
    transform: translateX(10px) scale(0.8);
  }
  to {
    opacity: 1;
    transform: translateX(0) scale(1);
  }
}

@keyframes slide-in-left {
  from {
    opacity: 0;
    transform: translateX(20px) scale(0.9);
  }
  to {
    opacity: 1;
    transform: translateX(0) scale(1);
  }
}

.animate-expand-left {
  animation: expand-left 0.3s cubic-bezier(0.34, 1.56, 0.64, 1) forwards;
}

.animate-slide-in-left {
  animation: slide-in-left 0.25s cubic-bezier(0.34, 1.56, 0.64, 1) forwards;
  opacity: 0;
}

.project-menu-container {
  transition: opacity 0.2s ease;
}

/* --- [COMPONENT] 右下角营销气泡 (The "Electric Pulse" Style) --- */
.marketing-toast {
    --accent: #edcf83;
    --accent-glow: rgba(237,207,131, 0.4);
    --text-dim: #888888;

    position: fixed;
    bottom: 40px;
    right: 40px;
    width: 320px;
    background: #000;
    border: 1px solid #222;
    border-radius: 16px;
    padding: 24px;
    z-index: 12000;

    /* 悬浮发光感 */
    box-shadow: 0 10px 40px -10px rgba(0, 0, 0, 0.8),
                0 0 0 1px rgba(255, 255, 255, 0.1),
                0 0 30px rgba(237,207,131, 0.05);

    display: flex;
    flex-direction: column;
    gap: 16px;
}

.toast-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
}

.toast-title {
    font-size: 16px;
    color: #fff;
    font-weight: 500;
    margin-bottom: 4px;
    text-align: left;
}
.toast-highlight {
    font-size: 36px;
    font-weight: 800;
    color: var(--accent);
    line-height: 1;
    letter-spacing: -1px;
    text-shadow: 0 0 15px var(--accent-glow);
    display: flex;
    align-items: center;
    gap: 8px;
}

.toast-icon {
    width: 24px;
    height: 24px;
    fill: var(--accent);
    animation: pulse 2s infinite;
}

.toast-desc {
    font-size: 13px;
    color: var(--text-dim);
    line-height: 1.5;
    text-align: left;
}

.close-btn {
    background: none;
    border: none;
    color: #444;
    cursor: pointer;
    padding: 4px;
    transition: color 0.2s;
    display: flex;
    align-items: center;
    justify-content: center;
}
.close-btn:hover { color: #fff; }

.toast-actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
    margin-top: 8px;
}

.btn-secondary {
    background: transparent;
    border: 1px solid #333;
    color: #888;
    padding: 10px;
    border-radius: 8px;
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    transition: all 0.2s;
}
.btn-secondary:hover {
    border-color: #666;
    color: #fff;
}

.btn-primary {
    background: var(--accent);
    border: none;
    color: #000;
    padding: 10px;
    border-radius: 8px;
    font-size: 13px;
    font-weight: 700;
    cursor: pointer;
    transition: all 0.2s;
    box-shadow: 0 0 15px var(--accent-glow);
}
.btn-primary:hover {
    transform: translateY(-1px);
    box-shadow: 0 4px 20px var(--accent-glow);
}

@keyframes pulse {
    0%, 100% { transform: scale(1); opacity: 1; }
    50% { transform: scale(0.9); opacity: 0.7; }
}

/* Toast Slide Animation */
.toast-slide-enter-active,
.toast-slide-leave-active {
  transition: all 0.6s cubic-bezier(0.16, 1, 0.3, 1);
}

.toast-slide-enter-from {
  opacity: 0;
  transform: translateY(20px);
}

.toast-slide-leave-to {
  opacity: 0;
  transform: translateY(20px);
}
</style>
