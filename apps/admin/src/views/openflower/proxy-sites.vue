<script lang="ts" setup>
import { onMounted, ref } from "vue"
import { ElMessage } from "element-plus"
import apiConfig from "@/api/modules/config"

type NewApiProxySite = {
  name: string
  origin: string
  authorizationCode: string
}

const proxySites = ref<NewApiProxySite[]>([])
const loading = ref(false)
const saving = ref(false)

function createAuthorizationCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("")
}

function normalizeOrigin(input: string) {
  try {
    const url = new URL(input.trim())
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.pathname !== "/" || url.search || url.hash) return ""
    return url.origin
  } catch {
    return ""
  }
}

async function loadProxySites() {
  loading.value = true
  try {
    const response = await apiConfig.queryConfig({ keys: ["newApiProxySites"] })
    const raw = response.data?.newApiProxySites || "[]"
    proxySites.value = JSON.parse(raw)
  } catch {
    proxySites.value = []
    ElMessage.error("代理站点配置读取失败")
  } finally {
    loading.value = false
  }
}

function addProxySite() {
  proxySites.value.push({ name: "", origin: "", authorizationCode: createAuthorizationCode() })
}

function regenerateAuthorizationCode(index: number) {
  proxySites.value[index].authorizationCode = createAuthorizationCode()
}

async function copyAuthorizationCode(code: string) {
  await navigator.clipboard.writeText(code)
  ElMessage.success("授权码已复制")
}

async function saveProxySites() {
  const normalized: NewApiProxySite[] = []
  const seen = new Set<string>()
  for (const [index, site] of proxySites.value.entries()) {
    const origin = normalizeOrigin(site.origin)
    const authorizationCode = site.authorizationCode.trim()
    if (!origin || !authorizationCode) {
      ElMessage.error(`第 ${index + 1} 个站点缺少有效 Origin 或授权码`)
      return
    }
    if (seen.has(origin)) {
      ElMessage.error(`站点 Origin 重复：${origin}`)
      return
    }
    seen.add(origin)
    normalized.push({ name: site.name.trim() || origin, origin, authorizationCode })
  }

  saving.value = true
  try {
    await apiConfig.setConfig({
      settings: [{ configKey: "newApiProxySites", configVal: JSON.stringify(normalized) }],
    })
    proxySites.value = normalized
    ElMessage.success("KM Flower 代理站点配置已保存")
  } finally {
    saving.value = false
  }
}

onMounted(loadProxySites)
</script>

<template>
  <div>
    <page-main>
      <el-alert
        :closable="false"
        show-icon
        type="warning"
        title="授权码以明文保存在 KM Flower 配置表中，请复制到对应 new-api 主站的 OPENMOSAIC_SSO_CLIENT_SECRET；该主站的代理站默认继承授权。"
      />
    </page-main>
    <el-card v-loading="loading" style="margin: 20px">
      <template #header>
        <div class="flex justify-between">
          <b>new-api 代理站点授权</b>
          <div>
            <el-button plain @click="addProxySite">添加站点</el-button>
            <el-button type="primary" :loading="saving" @click="saveProxySites">保存配置</el-button>
          </div>
        </div>
      </template>

      <el-empty v-if="!proxySites.length" description="暂无已授权的 new-api 站点">
        <el-button type="primary" plain @click="addProxySite">添加第一个站点</el-button>
      </el-empty>
      <el-table v-else :data="proxySites" border>
        <el-table-column label="站点名称" min-width="150">
          <template #default="scope">
            <el-input v-model="scope.row.name" placeholder="代理站点名称" />
          </template>
        </el-table-column>
        <el-table-column label="new-api Origin" min-width="260">
          <template #default="scope">
            <el-input v-model="scope.row.origin" placeholder="https://proxy.example.com" />
          </template>
        </el-table-column>
        <el-table-column label="授权码" min-width="390">
          <template #default="scope">
            <el-input v-model="scope.row.authorizationCode">
              <template #append>
                <el-button @click="copyAuthorizationCode(scope.row.authorizationCode)">复制</el-button>
              </template>
            </el-input>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="150" fixed="right">
          <template #default="scope">
            <el-button text @click="regenerateAuthorizationCode(scope.$index)">重新生成</el-button>
            <el-button type="danger" text @click="proxySites.splice(scope.$index, 1)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>
    </el-card>
  </div>
</template>
