<script setup lang="ts">
import { userAvatar } from '@openflower/ui/home'
import { previewMediaUrl } from '@/utils/previewMediaUrl'
import { ref, onMounted, computed } from 'vue'
import { useMessage, NInput, NAvatar, NTable, NModal, NSkeleton } from 'naive-ui'
import { useAuthStore } from '@/store'
import { initTeamAPI, getTeamMembersAPI, searchUserExactAPI, addTeamMemberAPI, removeTeamMemberAPI, getMyJoinedTeamsAPI, getTeamInfoAPI, updateTeamInfoAPI } from '@/api/team'
import { t } from '@/locales'

const ms = useMessage()
const auth = useAuthStore()
const members = ref<any[]>([])
const loading = ref(true) // Start with true
const showInvite = ref(false)
const username = ref('')
const searchResult = ref<any>(null)
const noResult = ref(false)
const joinedTeams = ref<any[]>([])
const joinedTeamsMine = computed(() => (joinedTeams.value || []).filter((t: any) => String(t.role || '') !== 'owner'))
const teamInfo = ref<any>(null)
const showRename = ref(false)
const renameName = ref('')
const isFull = computed(() => {
  if (!teamInfo.value) return false
  const limit = teamInfo.value.memberLimit || 1
  const count = teamInfo.value.memberCount || 1
  return count >= limit
})

async function load() {
  loading.value = true
  try { await initTeamAPI<any>() } catch {}

  // Parallel requests
  const p1 = getTeamMembersAPI<any>().then(rsp => {
    const rows = (rsp as any)?.rows || (rsp as any)?.data?.rows || []
    members.value = rows
  }).catch(() => {})

  const p2 = getMyJoinedTeamsAPI<any>().then(jr => {
    joinedTeams.value = (jr as any)?.rows || (jr as any)?.data?.rows || []
  }).catch(() => {})

  const p3 = getTeamInfoAPI<any>().then(ti => {
    teamInfo.value = (ti as any)?.data || ti
  }).catch(() => {})

  await Promise.all([p1, p2, p3])
  loading.value = false
}

async function searchUser() {
  searchResult.value = null
  const name = username.value.trim()
  if (!name) return
  const rsp = await searchUserExactAPI<any>(name)
  const u = (rsp as any)?.user || (rsp as any)?.data?.user || null
  searchResult.value = u
  noResult.value = !u
}

async function addMember() {
  const name = username.value.trim()
  if (!name) return
  try { await addTeamMemberAPI<any>(name); ms.success(t('userCenter.addSuccess')); showInvite.value = false; username.value=''; await load() } catch (e:any) { ms.error(e?.message || t('userCenter.addFailed')) }
}

async function removeMember(userId: number) {
  try { await removeTeamMemberAPI<any>(userId); ms.success(t('userCenter.removed')); await load() } catch (e:any) { ms.error(e?.message || t('userCenter.removeFailed')) }
}

function openRename() {
  renameName.value = String(teamInfo.value?.name || '')
  showRename.value = true
}

async function submitRename() {
  const name = String(renameName.value || '').trim()
  if (!name) { try { ms.warning(t('userCenter.teamNameEmpty')) } catch {}; return }
  const teamId = teamInfo.value?.id ?? teamInfo.value?.team?.id ?? teamInfo.value?.teamId
  if (!teamId) { try { ms.error(t('userCenter.teamIdNotFound')) } catch {}; return }
  try {
    await updateTeamInfoAPI<any>({ teamId: Number(teamId), name })
    try { ms.success(t('userCenter.teamNameUpdated')) } catch {}
    showRename.value = false
    await load()
  } catch (e:any) {
    try { ms.error(e?.message || t('userCenter.renameFailed')) } catch {}
  }
}

onMounted(load)
</script>
<template>
  <div class="h-full bg-transparent flex flex-col gap-6">
    <!-- Team Info Card -->
    <div class="bg-[#1c1c1e] rounded-2xl border border-white/5 p-6">
      <div class="flex items-center justify-between mb-6">
        <div class="flex items-center gap-3">
          <NSkeleton v-if="loading" width="150px" height="28px" :sharp="false" class="bg-white/10" />
          <h2 v-else class="text-xl font-bold text-white">{{ teamInfo?.name || t('userCenter.teamSettings') }}</h2>

          <button
            class="px-3 py-1 text-xs rounded-md bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white transition-colors border border-white/5"
            @click="openRename"
            :disabled="loading"
          >
            {{ t('userCenter.editName') }}
          </button>

          <!-- Usage Info -->
           <div v-if="!loading && teamInfo" class="text-xs text-gray-400 bg-white/5 px-2 py-1 rounded border border-white/5 ml-2">
            {{ t('userCenter.membersUsage', { current: teamInfo.memberCount || 1, max: teamInfo.memberLimit || 1 }) }}
          </div>
        </div>
        <button
          class="px-4 py-2 rounded-lg bg-teal-500 hover:bg-teal-400 text-white font-medium text-sm transition-colors shadow-lg shadow-teal-500/20 disabled:opacity-50 disabled:cursor-not-allowed"
          @click="showInvite = true"
          :disabled="loading || isFull"
          :title="isFull ? t('userCenter.teamFull') : ''"
        >
          {{ t('userCenter.inviteMembers') }}
        </button>
      </div>

      <!-- Owner Info -->
      <div class="flex items-center gap-4 p-4 rounded-xl bg-white/5 border border-white/5 mb-6">
        <NSkeleton v-if="loading" circle width="48px" height="48px" class="bg-white/10" />
        <NAvatar v-else :src="previewMediaUrl(userAvatar(auth.userInfo.avatar))" :size="48" class="border-2 border-white/10" />

        <div v-if="loading" class="flex flex-col gap-2">
           <NSkeleton width="100px" height="20px" class="bg-white/10" />
           <NSkeleton width="60px" height="16px" class="bg-white/10" />
        </div>
        <div v-else>
          <div class="font-bold text-white text-lg">{{ auth.userInfo.username || t('userCenter.currentUser') }}</div>
          <div class="text-teal-400 text-xs font-medium bg-teal-500/10 px-2 py-0.5 rounded inline-block mt-1">{{ t('userCenter.owner') }}</div>
        </div>
      </div>

      <!-- Members Table -->
      <div class="rounded-xl border border-white/5 overflow-hidden">
        <div v-if="loading" class="p-4 flex flex-col gap-4">
           <div v-for="i in 3" :key="i" class="flex items-center justify-between">
              <div class="flex items-center gap-4">
                 <NSkeleton circle width="32px" height="32px" class="bg-white/10" />
                 <NSkeleton width="120px" height="20px" class="bg-white/10" />
              </div>
              <NSkeleton width="60px" height="20px" class="bg-white/10" />
           </div>
        </div>
        <NTable v-else :bordered="false" class="dark-table">
          <thead>
            <tr>
              <th>{{ t('userCenter.avatar') }}</th>
              <th>{{ t('userCenter.username') }}</th>
              <th>{{ t('userCenter.role') }}</th>
              <th>{{ t('userCenter.joinTime') }}</th>
              <th>{{ t('userCenter.actions') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="m in members" :key="m.id">
              <td><NAvatar :src="previewMediaUrl(userAvatar(m.user?.avatar))" size="small" /></td>
              <td><span class="text-gray-200">{{ m.user?.username }}</span></td>
              <td>
                <span class="px-2 py-0.5 rounded text-xs" :class="m.role === 'owner' ? 'bg-teal-500/10 text-teal-400' : 'bg-white/5 text-gray-400'">
                  {{ m.role }}
                </span>
              </td>
              <td><span class="text-gray-500 text-xs">{{ m.createdAt }}</span></td>
              <td>
                <button
                  v-if="m.role !== 'owner'"
                  class="text-red-400 hover:text-red-300 text-xs transition-colors"
                  @click="removeMember(m.userId)"
                >
                  {{ t('userCenter.remove') }}
                </button>
              </td>
            </tr>
            <tr v-if="!members.length">
              <td colspan="5" class="text-center py-8 text-gray-500">{{ t('userCenter.noMembers') }}</td>
            </tr>
          </tbody>
        </NTable>
      </div>
    </div>

    <!-- Joined Teams -->
    <div v-if="joinedTeamsMine.length" class="bg-[#1c1c1e] rounded-2xl border border-white/5 p-6">
      <div class="text-base font-bold text-white mb-4">{{ t('userCenter.teamsJoined') }}</div>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div v-for="tm in joinedTeamsMine" :key="tm.teamId" class="flex items-center justify-between p-4 rounded-xl bg-white/5 border border-white/5 hover:border-white/10 transition-colors">
          <div class="flex items-center gap-3">
            <NAvatar :src="previewMediaUrl(userAvatar(tm.owner?.avatar))" />
            <div>
              <div class="font-medium text-white">{{ tm.team?.name || ('#' + tm.teamId) }}</div>
              <div class="text-xs text-gray-500">{{ t('userCenter.teamOwner') }}{{ tm.owner?.username || tm.team?.ownerId }}</div>
            </div>
          </div>
          <div class="text-xs text-gray-400 bg-white/5 px-2 py-1 rounded">{{ t('userCenter.myRole') }}{{ tm.role }}</div>
        </div>
      </div>
    </div>

    <!-- Invite Modal -->
    <NModal v-model:show="showInvite" preset="card" :title="t('userCenter.inviteMembers')" :mask-closable="true" style="width: 400px" class="dark-modal">
      <div class="flex flex-col gap-4">
        <div class="flex items-center gap-2">
          <NInput v-model:value="username" :placeholder="t('userCenter.searchUserPlaceholder')" class="dark-input flex-1" @keydown.enter="searchUser" />
          <button class="px-4 py-1.5 rounded-lg bg-teal-500 hover:bg-teal-400 text-white text-sm transition-colors" @click="searchUser">{{ t('userCenter.search') }}</button>
        </div>
        <div v-if="noResult" class="text-gray-500 text-xs text-center py-4">{{ t('userCenter.userNotFound') }}</div>
        <div v-if="searchResult" class="flex items-center justify-between p-3 rounded-lg bg-white/5 border border-white/5 mt-2">
          <div class="flex items-center gap-3">
            <NAvatar :src="previewMediaUrl(userAvatar(searchResult.avatar))" />
            <div class="font-medium text-white">{{ searchResult.username }}</div>
          </div>
          <button class="px-3 py-1 rounded bg-teal-500/10 hover:bg-teal-500/20 text-teal-400 text-xs transition-colors" @click="addMember">{{ t('userCenter.add') }}</button>
        </div>
      </div>
    </NModal>

    <!-- Rename Modal -->
    <NModal v-model:show="showRename" preset="card" :title="t('userCenter.renameTeam')" :mask-closable="true" style="width: 400px" class="dark-modal">
      <div class="flex flex-col gap-4">
        <NInput v-model:value="renameName" :placeholder="t('userCenter.enterNewTeamName')" class="dark-input" @keydown.enter="submitRename" />
        <div class="flex items-center justify-end gap-3 mt-2">
          <button class="px-4 py-1.5 rounded-lg text-gray-400 hover:text-white text-sm transition-colors" @click="showRename=false">{{ t('userCenter.cancel') }}</button>
          <button class="px-4 py-1.5 rounded-lg bg-teal-500 hover:bg-teal-400 text-white text-sm transition-colors" @click="submitRename">{{ t('userCenter.save') }}</button>
        </div>
      </div>
    </NModal>
  </div>
</template>

<style scoped>
/* Dark Table Styles */
:deep(.dark-table) {
  background-color: transparent !important;
}
:deep(.dark-table .n-data-table-th) {
  background-color: rgba(255, 255, 255, 0.05) !important;
  color: #9ca3af !important;
  border-bottom: 1px solid rgba(255, 255, 255, 0.05) !important;
  font-weight: normal;
}
:deep(.dark-table .n-data-table-td) {
  background-color: transparent !important;
  border-bottom: 1px solid rgba(255, 255, 255, 0.05) !important;
}
:deep(.dark-table .n-data-table-tr:hover .n-data-table-td) {
  background-color: rgba(255, 255, 255, 0.02) !important;
}

/* Dark Input Styles */
:deep(.dark-input) {
  background-color: rgba(0, 0, 0, 0.2) !important;
  border: 1px solid rgba(255, 255, 255, 0.1) !important;
  border-radius: 8px;
}
:deep(.dark-input:hover), :deep(.dark-input.n-input--focus) {
  border-color: rgba(20, 184, 166, 0.5) !important;
  background-color: rgba(0, 0, 0, 0.3) !important;
}
:deep(.dark-input .n-input__input-el) {
  color: #fff !important;
}

/* Dark Modal Styles (Global override might be needed, but scoped here for content) */
:deep(.dark-modal .n-card) {
  background-color: #1c1c1e !important;
  border: 1px solid rgba(255, 255, 255, 0.1) !important;
}
:deep(.dark-modal .n-card-header__main) {
  color: #fff !important;
}
</style>
