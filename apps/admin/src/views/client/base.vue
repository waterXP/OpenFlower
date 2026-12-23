<script lang="ts" setup>
import { DEFAULT_SITE_NAME, brandImage, customBrandImage } from '@openflower/ui/home'
import { previewUpload } from '@/api/upload-preview'
import { uploadHeaders } from '@/api/upload'
import { onMounted, reactive, ref } from "vue"
import { ElMessage, type UploadProps } from "element-plus"
import type { FormInstance, FormRules } from "element-plus"
import apiConfig from "@/api/modules/config"

const formInline = reactive({
  siteName: "",
  siteTitleName: "",
  vxNumberImg: "",
  qqNumber: "",
  vxNumber: "",
  robotAvatar: "",
  userDefautlAvatar: "",
  filingNumber: "",
  companyName: "",
  buyCramiAddress: "",
  siteRobotName: "",
  isShowAppCatIcon: "",
  clientFavoIconPath: "",
  clientLogoPath: "",
  clientHomePath: "",
  clientIntegralIcon: "",
  clientIntegralName: "",
  darkClientLogoPath: "",
  gptsKey: "",
  discoverBg: "",
  mjDrawName: "",
  model3Name: "",
  model4Name: "",
  defaultUserConcurrencyLimit: "",

})
const rules = ref<FormRules>({
  siteName: [
    {
      required: true,
      trigger: "blur",
      message: "请填写网站名称",
    },
  ],
})
const formRef = ref<FormInstance>()

async function queryAllconfig() {
  const res = await apiConfig.queryConfig({
    keys: Object.keys(formInline),
  })
  Object.assign(formInline, res.data)
}

function handlerUpdateConfig() {
  formRef.value?.validate(async (valid) => {
    if (valid) {
      try {
        await apiConfig.setConfig({ settings: fotmatSetting(formInline) })
        ElMessage.success("变更配置信息成功")
      } catch (error) {}
      queryAllconfig()
    } else {
      ElMessage.error("请填写完整信息")
    }
  })
}

function fotmatSetting(settings: any) {
  return Object.keys(settings).map((key) => {
    return {
      configKey: key,
      configVal: settings[key],
    }
  })
}
const uploadUrl = ref(`${import.meta.env.VITE_APP_API_BASEURL}/upload/file`)

const brandImages = [
  { key: 'robotAvatar', label: '机器人头像' },
  { key: 'userDefautlAvatar', label: '用户默认头像' },
  { key: 'clientLogoPath', label: '浅色模式 Logo' },
  { key: 'darkClientLogoPath', label: '深色模式 Logo' },
  { key: 'clientFavoIconPath', label: '浏览器标签页图标' },
] as const

const beforeAvatarUpload: UploadProps["beforeUpload"] = (rawFile) => {
  const allowedTypes = ["image/png", "image/jpeg", "image/gif", "image/webp"]

  if (!allowedTypes.includes(rawFile.type)) {
    ElMessage.error("当前系统仅支持 PNG、JPEG、GIF、和 WebP 格式的图片!")
    return false
  } else if (rawFile.size / 1024 > 300) {
    ElMessage.error("当前限制文件最大不超过 300KB!")
    return false
  }
}

onMounted(() => {
  queryAllconfig()
})
</script>

<template>
  <div>
    <page-main>
      <el-alert
        :closable="false"
        show-icon
        title="用户端基础配置说明"
        description="网站名称显示在导航栏和首页。浏览器标签页优先显示网站标题，留空时使用网站名称。点击图片可更换头像或图标。保存设置后，请刷新用户端查看。"
        type="success"
      />
    </page-main>
    <el-card style="margin: 20px">
      <template #header>
        <div class="flex justify-between">
          <b>系统基础设置</b>
          <el-button class="button" text @click="handlerUpdateConfig">
            保存设置
          </el-button>
        </div>
      </template>
      <el-form
        ref="formRef"
        :rules="rules"
        :model="formInline"
        label-width="150px"
      >
        <h5>网站基础信息配置</h5>
        <el-row>
          <el-col :xs="24" :md="20" :lg="15" :xl="12">
            <el-form-item label="网站名称" prop="siteName">
              <el-input
                v-model="formInline.siteName"
                :placeholder="`网站名称【${DEFAULT_SITE_NAME}】`"
                clearable
              />
            </el-form-item>
          </el-col>
        </el-row>
        <el-row>
          <el-col :xs="24" :md="20" :lg="15" :xl="12">
            <el-form-item label="网站标题" prop="siteTitleName">
              <el-input
                v-model="formInline.siteTitleName"
                placeholder="留空时使用网站名称和页面标题"
                clearable
              />
            </el-form-item>
          </el-col>
        </el-row>
        <el-row>
          <el-col :xs="24" :md="20" :lg="15" :xl="12">
            <el-form-item label="网站QQ客服" prop="qqNumber">
              <el-input
                v-model="formInline.qqNumber"
                placeholder="网站客服QQ号"
                clearable
              />
            </el-form-item>
          </el-col>
        </el-row>
        <el-row>
          <el-col :xs="24" :md="20" :lg="15" :xl="12">
            <el-form-item label="网站VX客服" prop="vxNumber">
              <el-input
                v-model="formInline.vxNumber"
                placeholder="网站客服VX号"
                clearable
              />
            </el-form-item>
          </el-col>
        </el-row>
        <el-row>
          <el-col :xs="24" :md="24" :lg="24" :xl="24">
            <el-form-item label="微信客服二维码" prop="vxNumberImg">
              <!--              <el-input v-model="formInline.clientLogoPath" placeholder="请填写您要设置的网站LOGO图片链接" clearable />-->
              <el-upload
                class="avatar-uploader"
                :action="uploadUrl" :headers="uploadHeaders(uploadUrl)"
                :show-file-list="false"
                :on-success="
                  (res) => {
                    formInline.vxNumberImg = res.data
                  }
                "
                :before-upload="beforeAvatarUpload"
              >
                <img
                  v-if="formInline.vxNumberImg"
                  :src="previewUpload(formInline.vxNumberImg)"
                  style="width: 100px"
                  class="avatar"
                />
                <el-icon v-else class="avatar-uploader-icon">
                  <Plus />
                </el-icon>
              </el-upload>
            </el-form-item>
          </el-col>
        </el-row>
        <el-row v-for="field in brandImages" :key="field.key">
          <el-col :xs="24" :md="20" :lg="15" :xl="12">
            <el-form-item :label="field.label" :prop="field.key">
              <el-upload
                class="avatar-uploader"
                :action="uploadUrl"
                :headers="uploadHeaders(uploadUrl)"
                :show-file-list="false"
                :on-success="res => { formInline[field.key] = res.data }"
                :before-upload="beforeAvatarUpload"
              >
                <img
                  :src="previewUpload(brandImage(field.key, formInline))"
                  :alt="field.label"
                  style="width: 100px"
                  class="avatar"
                />
              </el-upload>
              <el-button
                v-if="customBrandImage(formInline[field.key])"
                text
                type="primary"
                @click="formInline[field.key] = ''"
              >
                恢复默认
              </el-button>
            </el-form-item>
          </el-col>
        </el-row>
        <el-row>
          <el-col :xs="24" :md="20" :lg="15" :xl="12">
            <el-form-item label="网站公司信息" prop="companyName">
              <el-input
                v-model="formInline.companyName"
                placeholder="填写网站备案信息的公司名称"
                clearable
              />
            </el-form-item>
          </el-col>
        </el-row>
        <el-row>
          <el-col :xs="24" :md="20" :lg="15" :xl="12">
            <el-form-item label="网站备案号" prop="filingNumber">
              <el-input
                v-model="formInline.filingNumber"
                placeholder="填写网站备案信息的备案号"
                clearable
              />
            </el-form-item>
          </el-col>
        </el-row>
        <!-- <el-row>
          <el-col :xs="24" :md="20" :lg="15" :xl="12">
            <el-form-item label="网站购卡地址" prop="buyCramiAddress">
              <el-input v-model="formInline.buyCramiAddress" placeholder="您的网站发卡地址、用于配合卡密使用，用户点击购买卡密的跳转地址、不填写不展示购卡按钮！" clearable />
            </el-form-item>
          </el-col>
        </el-row> -->
        <el-row>
          <el-col :xs="24" :md="20" :lg="15" :xl="12">
            <el-form-item label="机器人名称" prop="siteRobotName">
              <el-input
                v-model="formInline.siteRobotName"
                placeholder="默认[Ai Robot]、首页默认展示状态下的名称"
                clearable
              />
            </el-form-item>
          </el-col>
        </el-row>
        <!-- <el-row>
          <el-col :xs="24" :md="20" :lg="15" :xl="12">
            <el-form-item label="应用分类侧边栏图标" prop="isShowAppCatIcon">
              <el-tooltip content="是否展示应用中心的分类侧边栏图标、配置仅在pc端有效！" placement="top" :show-after="500">
                <el-switch
                  v-model="formInline.isShowAppCatIcon"
                  active-value="1"
                  inactive-value="0"
                />
              </el-tooltip>
            </el-form-item>
          </el-col>
        </el-row> -->

        <el-divider />
        <h5>算力配置</h5>
        <el-row>
          <el-col :xs="24" :md="20" :lg="15" :xl="12">
            <el-form-item label="默认并发上限" prop="defaultUserConcurrencyLimit">
              <el-input
                v-model="formInline.defaultUserConcurrencyLimit"
                placeholder="0或空表示使用系统默认(当前2)"
                clearable
              />
            </el-form-item>
          </el-col>
        </el-row>
        <el-row>
          <el-col :xs="24" :md="24" :lg="24" :xl="24">
            <el-form-item label="积分图标" prop="clientIntegralIcon">
              <el-input
                v-model="formInline.clientIntegralIcon"
                placeholder="仅可输入Emoji，默认为 ⚡"
                clearable
              />
            </el-form-item>
          </el-col>
        </el-row>
        <el-row>
          <el-col :xs="24" :md="24" :lg="24" :xl="24">
            <el-form-item label="艺术积分名称">
              <el-input
                v-model="formInline.mjDrawName"
                placeholder="默认为积分（注意：这只会改变用户端的展示，管理端依旧使用积分作为标识）"
                clearable
              />
            </el-form-item>
            <el-form-item label="基础积分名称">
              <el-input
                v-model="formInline.model3Name"
                placeholder="默认为积分（注意：这只会改变用户端的展示，管理端依旧使用积分作为标识）"
                clearable
              />
            </el-form-item>
            <el-form-item label="高级积分名称">
              <el-input
                v-model="formInline.model4Name"
                placeholder="默认为积分（注意：这只会改变用户端的展示，管理端依旧使用积分作为标识）"
                clearable
              />
            </el-form-item>
            <!-- <el-form-item label="积分名称" prop="clientIntegralName">
              <el-input
                v-model="formInline.clientIntegralName"
                placeholder="默认为积分（注意：这只会改变用户端的展示，管理端依旧使用积分作为标识）"
                clearable
              />
            </el-form-item> -->
          </el-col>
        </el-row>

        <el-divider />
        <el-row>
          <el-col :xs="24" :md="20" :lg="15" :xl="12">
            <el-form-item label="指定首页" prop="clientHomePath">
              <el-input
                v-model="formInline.clientHomePath"
                placeholder="不指定默认为/home"
                clearable
              />
            </el-form-item>
          </el-col>
        </el-row>
      </el-form>
    </el-card>
  </div>
</template>
