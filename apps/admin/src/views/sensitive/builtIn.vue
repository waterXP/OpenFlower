<route lang="yaml">
meta:
  title: 内置敏感词设置
  </route>

<script lang="ts" setup>
import { onMounted, reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'
import type { FormInstance, FormRules } from 'element-plus'
import apiConfig from '@/api/modules/config'

const formInline = reactive({
  rocketaiBuiltInSensitiveStatus: '',
  rocketaiBuiltInSensitiveApiBase: '',
  rocketaiBuiltInSensitiveAuthKey: '',
})

const rules = ref<FormRules>({
  rocketaiBuiltInSensitiveStatus: [{ required: true, trigger: 'blur', message: '请选择是否启用官方敏感词审核' }],
  rocketaiBuiltInSensitiveApiBase: [{ required: true, trigger: 'blur', message: '请填写官方敏感词审核Api地址' }],
  rocketaiBuiltInSensitiveAuthKey: [{ required: true, trigger: 'blur', message: '请填写官方敏感词审核授权Key' }],
})

const formRef = ref<FormInstance>()

async function queryAllconfig() {
  const res = await apiConfig.queryConfig({ keys: ['rocketaiBuiltInSensitiveStatus', 'rocketaiBuiltInSensitiveAuthKey', 'rocketaiBuiltInSensitiveApiBase'] })
  Object.assign(formInline, res.data)
}

function handlerUpdateConfig() {
  formRef.value?.validate(async (valid) => {
    if (valid) {
      try {
        await apiConfig.setConfig({ settings: fotmatSetting(formInline) })
        ElMessage.success('变更配置信息成功')
      }
      catch (error) {}
      queryAllconfig()
    }
    else {
      ElMessage.error('请填写完整信息')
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

onMounted(() => {
  queryAllconfig()
})
</script>

<template>
  <div>
    <page-main>
      <el-alert :closable="false" show-icon title="KM Flower 敏感词说明" description="平台提供的敏感词检测服务；如需使用，请先配置服务地址和授权信息。" type="success" />
    </page-main>
    <el-card style="margin: 20px;">
      <template #header>
        <div class="flex justify-between">
          <b>百度文本审核参数设置</b>
          <el-button class="button" text @click="handlerUpdateConfig">
            保存设置
          </el-button>
        </div>
      </template>
      <el-form ref="formRef" :rules="rules" :model="formInline" label-width="150px">
        <el-row>
          <el-col :xs="24" :md="20" :lg="15" :xl="12">
            <el-form-item label="开启此敏感词设置" prop="rocketaiBuiltInSensitiveStatus">
              <el-tooltip content="开启将打开敏感词检测、如果同时开启其他敏感词将会通过菜单顺序仅同时开启一个！" placement="top" :show-after="500">
                <el-switch
                  v-model="formInline.rocketaiBuiltInSensitiveStatus"
                  active-value="1"
                  inactive-value="0"
                />
              </el-tooltip>
            </el-form-item>
          </el-col>
        </el-row>
        <el-row>
          <el-col :xs="24" :md="20" :lg="15" :xl="12">
            <el-form-item label="文本审核ApiKey" prop="rocketaiBuiltInSensitiveApiBase">
              <el-input v-model="formInline.rocketaiBuiltInSensitiveApiBase" placeholder="请填写官方敏感词审核Api地址" clearable />
            </el-form-item>
          </el-col>
        </el-row>

        <el-row>
          <el-col :xs="24" :md="20" :lg="15" :xl="12">
            <el-form-item label="文本审核SecretKey" prop="rocketaiBuiltInSensitiveAuthKey">
              <el-input v-model="formInline.rocketaiBuiltInSensitiveAuthKey" placeholder="请填写官方敏感词审核授权Key" clearable />
            </el-form-item>
          </el-col>
        </el-row>
      </el-form>
    </el-card>
  </div>
</template>
