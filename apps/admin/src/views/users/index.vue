<route lang="yaml">
meta:
  title: 用户管理
</route>

<script lang="ts" setup>
import { userAvatar } from '@openflower/ui/home'
import { previewUpload } from '@/api/upload-preview'
import { onMounted, reactive, ref } from "vue";
import type { FormInstance, FormRules, UploadFile } from "element-plus";
import { ElMessage, ElMessageBox } from "element-plus";
import ApiUsre, { type BatchGenerateResult } from "@/api/modules/user";
import ApiPackage from "@/api/modules/package";
import type { UserStatus } from "@/constants/index";
import {
  USER_STATUS_MAP,
  USER_STATUS_OPTIONS,
  USER_STATUS_TYPE_MAP,
} from "@/constants/index";
import { utcToShanghaiTime } from "@/utils/utcformatTime";

const formRef = ref<FormInstance>();
const total = ref(0);
const visible = ref(false);
const loading = ref(false);
const visibleCrami = ref(false);
const activeUserId = ref(0);
const cramiRef = ref<FormInstance>();

const form = reactive({
  status: 0,
  id: 0,
});

const formCrami = reactive({
  model3Count: 0,
  model4Count: 0,
  drawMjCount: 0,
  days: 0,
});

const formInline = reactive({
  username: "",
  email: "",
  status: "",
  phone: "",
  page: 1,
  size: 15,
});

interface BanlanceInfo {
  drawMjCount: number;
  createdAt: Date;
  updatedAt: Date;
  id: number;
  model4Count: number;
  useChats: number;
  usePaints: number;
  useTokens: number;
  userId: number;
  model3Count: number;
}

interface UserItem {
  avatar: string;
  email: string;
  id: number;
  inviteCode: string;
  lastLoginIp: string;
  role: string;
  sign: string;
  status: UserStatus;
  username: string;
  createdAt: Date;
  updatedAt: Date;
  balanceInfo: BanlanceInfo;
}

const rules = reactive<FormRules>({
  model3Count: [
    { required: true, message: "请填写赠送基础模型额度", trigger: "blur" },
  ],
  model4Count: [
    { required: true, message: "请填写赠送高级模型额度", trigger: "blur" },
  ],
  drawMjCount: [
    { required: true, message: "请填写赠绘画积分额度", trigger: "blur" },
  ],
});

const tableData = ref<UserItem[]>([]);
const packageOptions = ref<any[]>([]);

async function queryAllPackage() {
  try {
    const res: any = await ApiPackage.queryAllPackage({ status: 1, size: 100 });
    packageOptions.value = res.data?.rows || [];
  } catch (error) {}
}

async function queryAllUserList() {
  try {
    loading.value = true;
    const res = await ApiUsre.queryAllUser(formInline);
    const { rows, count } = res.data;
    loading.value = false;
    total.value = count;
    tableData.value = rows;
  } catch (error) {
    loading.value = false;
  }
}

function handleUpdateStatus(row: UserItem) {
  visible.value = true;
  form.status = row.status;
  form.id = row.id;
}

function handleSendCrami(row: UserItem) {
  visibleCrami.value = true;
  activeUserId.value = row.id;
}

async function handlerUpateUserStatus() {
  const res: any = await ApiUsre.updateUserStatus(form);
  res.success && ElMessage({ type: "success", message: "变更用户状态成功！" });
  visible.value = false;
  queryAllUserList();
}

function handlerReset(formEl: FormInstance | undefined) {
  formEl?.resetFields();
  queryAllUserList();
}

async function handlerResetUserPass(row: any) {
  const { id } = row;
  const res: any = await ApiUsre.resetUserPassword({ id });
  if (!res.success || !res.data?.resetToken) return;
  const link = new URL("/password-reset.html", window.location.origin);
  link.hash = new URLSearchParams({ userId: String(id), token: res.data.resetToken }).toString();
  await ElMessageBox.alert(link.toString(), "请通过用户已验证的联系方式转交此链接，15 分钟内有效", {
    confirmButtonText: "关闭",
    dangerouslyUseHTMLString: false,
  });
}

function handlerCloseDialog(formEl: FormInstance | undefined) {
  activeUserId.value = 0;
  formEl?.resetFields();
}

async function handlerSubmitSend(formEl: FormInstance | undefined) {
  formEl?.validate(async (valid) => {
    if (!valid) {
      return;
    }
    await ApiUsre.sendUserCrami({ ...formCrami, userId: activeUserId.value });
    ElMessage.success("赠送用户成功！");
    visibleCrami.value = false;
    queryAllUserList();
  });
}

import Papa from "papaparse";

const visibleImport = ref(false);
const importLoading = ref(false);
const importRef = ref<FormInstance>();
const uploadRef = ref();
const formImport = reactive({
  file: null as File | null,
  packageId: null as number | null,
});
const importRules = reactive<FormRules>({
  file: [
    { required: true, message: "请选择导入的 CSV 文件", trigger: "change" },
  ],
});

const visibleImportResult = ref(false);
const importResult = ref({ successCount: 0, failCount: 0, results: [] });

const visibleGenerate = ref(false);
const generateLoading = ref(false);
const generateRef = ref<FormInstance>();
const formGenerate = reactive({
  prefix: "",
  count: 50,
  password: "",
  drawMjCount: 0,
  packageId: null as number | null,
});
const generateRules = reactive<FormRules>({
  prefix: [{ required: true, message: "请填写账号前缀", trigger: "blur" }],
  count: [{ required: true, message: "请选择生成数量", trigger: "blur" }],
  password: [{ required: true, message: "请填写统一密码", trigger: "blur" }],
  drawMjCount: [{ required: true, message: "请填写赠送额度", trigger: "blur" }],
});

const visibleGenerateResult = ref(false);
const generateResult = ref<BatchGenerateResult>({
  successCount: 0,
  failCount: 0,
  generated: [],
  errors: [],
});

function handleFileChange(uploadFile: UploadFile) {
  formImport.file = uploadFile.raw ?? null;
}

function handleFileRemove() {
  formImport.file = null;
}

function handlerCloseImportDialog() {
  formImport.file = null;
  formImport.packageId = null;
  importRef.value?.resetFields();
  uploadRef.value?.clearFiles();
}

function downloadTemplate() {
  const csvContent =
    "用户名,邮箱,手机号,密码,算力额度\n示例用户,user@example.com,,,50";
  const blob = new Blob(["\uFEFF" + csvContent], {
    type: "text/csv;charset=utf-8;",
  });
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  link.setAttribute("href", url);
  link.setAttribute("download", "用户导入模板.csv");
  link.style.visibility = "hidden";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function handlerSubmitImport() {
  if (!formImport.file) {
    ElMessage.error("请先选择文件！");
    return;
  }

  importLoading.value = true;
  Papa.parse(formImport.file, {
    header: true,
    skipEmptyLines: true,
    complete: async (results) => {
      const data = results.data;
      if (data.length > 500) {
        ElMessage.error("单次最多只允许导入 500 条数据！");
        importLoading.value = false;
        return;
      }

      const users = [];
      for (let i = 0; i < data.length; i++) {
        const row: any = data[i];
        const name = (row["用户名"] || row["姓名"] || row.name || "").trim();
        const email = (row["邮箱"] || row.email || "").trim();
        const phone = (row["手机号"] || row.phone || "").trim();
        const password = (row["密码"] || row.password || "").trim();
        const rawQuota = (row["算力额度"] || row.drawMjCount || "").toString().trim();

        // 整行为空则跳过（CSV 末尾空行等情况）
        if (!name && !email && !password && !rawQuota && !phone) {
          continue;
        }

        const rowNum = i + 2; // CSV 第1行是表头，数据从第2行开始
        if (!name) {
          ElMessage.error(`第 ${rowNum} 行：姓名不能为空`);
          importLoading.value = false;
          return;
        }
        if (!email) {
          ElMessage.error(`第 ${rowNum} 行：邮箱不能为空`);
          importLoading.value = false;
          return;
        }
        if (!password) {
          ElMessage.error(`第 ${rowNum} 行：密码不能为空`);
          importLoading.value = false;
          return;
        }
        const drawMjCount = parseInt(rawQuota, 10);
        if (!rawQuota || isNaN(drawMjCount) || drawMjCount < 0) {
          ElMessage.error(`第 ${rowNum} 行：算力额度"${rawQuota}"不是有效的正整数`);
          importLoading.value = false;
          return;
        }
        users.push({ name, email, password, phone, drawMjCount });
      }

      try {
        const res: any = await ApiUsre.batchImportUsers({
          users,
          packageId: formImport.packageId || undefined,
        });
        visibleImport.value = false;
        importResult.value = res.data || res;
        visibleImportResult.value = true;
        queryAllUserList();
      } catch (error) {
        ElMessage.error("导入出错，请检查日志");
      } finally {
        importLoading.value = false;
      }
    },
    error: () => {
      ElMessage.error("解析 CSV 文件失败");
      importLoading.value = false;
    },
  });
}

function handlerCloseGenerateDialog() {
  formGenerate.packageId = null;
  generateRef.value?.resetFields();
}

async function handlerSubmitGenerate() {
  generateRef.value?.validate(async (valid) => {
    if (valid) {
      generateLoading.value = true;
      try {
        const res = await ApiUsre.batchGenerateUsers({
          ...formGenerate,
          packageId: formGenerate.packageId ?? undefined,
        });
        visibleGenerate.value = false;
        generateResult.value = "data" in res ? res.data : res;
        visibleGenerateResult.value = true;
        queryAllUserList();
      } catch (error) {
        ElMessage.error("生成账号失败");
      } finally {
        generateLoading.value = false;
      }
    }
  });
}

function downloadGenerateResult() {
  const header = "账号名,邮箱,密码\n";
  const rows = generateResult.value.generated
    .map((user) => `${user.username},${user.email},${user.password}`)
    .join("\n");
  const blob = new Blob(["\uFEFF" + header + rows], {
    type: "text/csv;charset=utf-8;",
  });
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  link.setAttribute("href", url);
  link.setAttribute("download", `批量生成_${formGenerate.prefix}账号表.csv`);
  link.style.visibility = "hidden";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

onMounted(() => {
  queryAllUserList();
  queryAllPackage();
});
</script>

<template>
  <div>
    <page-main>
      <el-form ref="formRef" :inline="true" :model="formInline">
        <el-form-item label="用户名称" prop="username">
          <el-input
            v-model="formInline.username"
            placeholder="用户姓名[模糊搜索]"
            clearable
          />
        </el-form-item>
        <el-form-item label="用户邮箱" prop="email">
          <el-input
            v-model="formInline.email"
            placeholder="用户邮箱[模糊搜索]"
            clearable
          />
        </el-form-item>
        <el-form-item label="手机号码" prop="phone">
          <el-input
            v-model="formInline.phone"
            placeholder="手机号码[模糊搜索]"
            clearable
          />
        </el-form-item>
        <el-form-item label="用户状态" prop="status">
          <el-select
            style="width: 200px"
            v-model="formInline.status"
            placeholder="请选择"
            clearable
          >
            <el-option
              v-for="item in USER_STATUS_OPTIONS"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" @click="queryAllUserList"> 查询 </el-button>
          <el-button @click="handlerReset(formRef)"> 重置 </el-button>
        </el-form-item>
        <div class="flex float-right space-x-2">
          <el-button type="success" @click="visibleImport = true">
            导入用户
          </el-button>
          <el-button type="warning" @click="visibleGenerate = true">
            批量生成账号
          </el-button>
        </div>
      </el-form>
    </page-main>

    <page-main style="width: 100%">
      <el-table
        v-loading="loading"
        stripe
        :data="tableData"
        style="width: 100%"
        size="large"
      >
        <el-table-column prop="avatar" label="用户头像" fixed width="120">
          <template #default="scope">
            <el-avatar :src="previewUpload(userAvatar(scope.row.avatar))" />
          </template>
        </el-table-column>
        <el-table-column fixed prop="username" label="用户名称" width="150" />
        <el-table-column
          prop="email"
          label="用户邮箱"
          width="250"
          align="left"
        />
        <el-table-column
          prop="phone"
          label="用户手机号"
          width="250"
          align="left"
        >
          <template #default="scope">
            {{ scope.row?.phone || "未绑定手机号" }}
          </template>
        </el-table-column>
        <!-- @vue-generic {UserItem} -->
        <el-table-column
          prop="status"
          label="用户状态"
          width="120"
          align="center"
        >
          <template #default="{ row }">
            <el-tag :type="USER_STATUS_TYPE_MAP[row.status]">
              {{ USER_STATUS_MAP[row.status] }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column
          prop="balanceInfo.model3Count"
          label="基础模型"
          width="120"
          align="center"
        />
        <el-table-column
          prop="balanceInfo.model4Count"
          label="高级模型"
          width="120"
          align="center"
        />
        <el-table-column
          prop="balanceInfo.drawMjCount"
          label="绘画余额"
          width="120"
          align="center"
        />
        <el-table-column
          prop="balanceInfo.expirationTime"
          label="会员到期时间"
          width="170"
          align="center"
        >
          <template #default="scope">
            <el-tag type="success">
              {{
                scope.row?.balanceInfo?.expirationTime
                  ? utcToShanghaiTime(
                      scope.row.balanceInfo.expirationTime,
                    )
                  : "非会员"
              }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column
          prop="balanceInfo.memberModel3Count"
          label="基础模型[会员]"
          width="120"
          align="center"
        />
        <el-table-column
          prop="balanceInfo.memberModel4Count"
          label="高级模型[会员]"
          width="120"
          align="center"
        />
        <el-table-column
          prop="balanceInfo.memberDrawMjCount"
          label="绘画余额[会员]"
          width="120"
          align="center"
        />
        <el-table-column
          prop="balanceInfo.useModel3Count"
          label="已用基础模型"
          width="160"
          align="center"
        >
          <template #default="scope">
            {{
              `${scope.row.balanceInfo?.useModel3Count || 0}次 | ${scope.row.balanceInfo?.useModel3Token || 0} Token`
            }}
          </template>
        </el-table-column>
        <el-table-column
          prop="balanceInfo.useModel4Count"
          label="已用高级模型"
          width="160"
          align="center"
        >
          <template #default="scope">
            {{
              `${scope.row.balanceInfo?.useModel4Count || 0}次 | ${scope.row.balanceInfo?.useModel4Token || 0} Token`
            }}
          </template>
        </el-table-column>
        <el-table-column
          prop="balanceInfo.useDrawMjToken"
          label="已用绘画积分"
          width="160"
          align="center"
        >
          <template #default="scope">
            {{ `${scope.row.balanceInfo?.useDrawMjToken || 0} Token` }}
          </template>
        </el-table-column>
        <!-- <el-table-column prop="lastLoginIp" label="最后登录IP" width="140" align="center" /> -->
        <el-table-column
          prop="createdAt"
          label="注册时间"
          width="200"
          align="center"
        >
          <template #default="scope">
            {{ utcToShanghaiTime(scope.row.createdAt, "YYYY-MM-DD hh:mm:ss") }}
          </template>
        </el-table-column>
        <!-- @vue-generic {UserItem} -->
        <el-table-column fixed="right" label="操作" width="250" align="center">
          <template #default="scope">
            <el-button
              link
              type="primary"
              size="small"
              @click="handleUpdateStatus(scope.row)"
            >
              修改状态
            </el-button>
            <el-popconfirm
              title="确认停用现有密码并生成 15 分钟有效的一次性重设链接？"
              confirm-button-text="确认重置"
              @confirm="handlerResetUserPass(scope.row)"
            >
              <template #reference>
                <el-button link type="danger"> 重置密码 </el-button>
              </template>
            </el-popconfirm>
            <el-button
              link
              type="primary"
              size="small"
              @click="handleSendCrami(scope.row)"
            >
              赠送卡密
            </el-button>
          </template>
        </el-table-column>
      </el-table>
      <el-row class="flex justify-end mt-5">
        <el-pagination
          v-model:current-page="formInline.page"
          v-model:page-size="formInline.size"
          class="mr-5"
          :page-sizes="[15, 30, 50, 100]"
          layout="total, sizes, prev, pager, next, jumper"
          :total="total"
          @size-change="queryAllUserList"
          @current-change="queryAllUserList"
        />
      </el-row>
    </page-main>

    <el-dialog v-model="visible" title="变更用户状态" width="500px">
      <el-form :model="form" :inline="true">
        <el-form-item label="用户状态" label-width="90px">
          <el-select
            style="width: 150px"
            v-model="form.status"
            placeholder="请选择用户状态"
            clearable
          >
            <el-option
              v-for="item in USER_STATUS_OPTIONS"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" @click="handlerUpateUserStatus">
            确认变更
          </el-button>
        </el-form-item>
      </el-form>
    </el-dialog>

    <el-dialog
      v-model="visibleCrami"
      title="主动赠送用户"
      width="450px"
      @close="handlerCloseDialog(cramiRef)"
    >
      <el-form
        ref="cramiRef"
        :model="formCrami"
        :rules="rules"
        label-width="115px"
      >
        <el-form-item label="基础模型积分" prop="model3Count">
          <el-input
            v-model.number="formCrami.model3Count"
            type="number"
            placeholder="赠送基础模型积分"
          />
        </el-form-item>
        <el-form-item label="高级模型积分" prop="model4Count">
          <el-input
            v-model.number="formCrami.model4Count"
            type="number"
            placeholder="赠送高级模型积分"
          />
        </el-form-item>
        <el-form-item label="绘画额度积分" prop="drawMjCount">
          <el-input
            v-model.number="formCrami.drawMjCount"
            type="number"
            placeholder="赠送绘画额度积分"
          />
        </el-form-item>
        <el-form-item label="积分有效时间" prop="days">
          <el-input
            v-model.number="formCrami.days"
            type="number"
            placeholder="赠送积分的有效时间,-1代表永久"
          />
        </el-form-item>
        <el-form-item class="flex justify-end" />
      </el-form>
      <template #footer>
        <el-button @click="visibleCrami = false"> 放弃赠送 </el-button>
        <el-button type="primary" @click="handlerSubmitSend(cramiRef)">
          确认赠送
        </el-button>
      </template>
    </el-dialog>

    <el-dialog
      v-model="visibleImport"
      title="导入用户"
      width="600px"
      @close="handlerCloseImportDialog"
    >
      <el-form
        ref="importRef"
        :model="formImport"
        :rules="importRules"
        label-width="120px"
      >
        <el-form-item label="默认开通套餐" prop="packageId">
          <el-select
            v-model="formImport.packageId"
            placeholder="为导入的用户统一开通的体验套餐"
            clearable
            style="width: 100%"
          >
            <el-option
              v-for="item in packageOptions"
              :key="item.id"
              :label="item.name"
              :value="item.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="下载模板">
          <el-link type="primary" :underline="false" @click="downloadTemplate"
            >点击下载导入模板 (CSV)</el-link
          >
        </el-form-item>
        <el-form-item label="选择文件" prop="file">
          <el-upload
            ref="uploadRef"
            class="upload-demo"
            action=""
            :auto-upload="false"
            :show-file-list="true"
            :limit="1"
            accept=".csv"
            :on-change="handleFileChange"
            :on-remove="handleFileRemove"
          >
            <template #trigger>
              <el-button type="primary">选择 CSV 文件</el-button>
            </template>
            <template #tip>
              <div class="el-upload__tip">
                只能上传 CSV 格式文件，单次最多导入 500 条
              </div>
            </template>
          </el-upload>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="visibleImport = false">取消</el-button>
        <el-button
          type="primary"
          :loading="importLoading"
          @click="handlerSubmitImport"
        >
          确认导入
        </el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="visibleImportResult" title="导入结果" width="800px">
      <p class="mb-4">
        成功 <b>{{ importResult.successCount }}</b> 条，失败
        <b>{{ importResult.failCount }}</b> 条：
      </p>
      <el-table
        :data="importResult.results"
        style="width: 100%"
        max-height="400"
      >
        <el-table-column prop="email" label="邮箱" width="220" />
        <el-table-column prop="username" label="用户名" width="150" />
        <el-table-column label="状态" width="100">
          <template #default="scope">
            <el-tag :type="scope.row.success ? 'success' : 'danger'">
              {{ scope.row.success ? "成功" : "失败" }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="reason" label="失败原因" />
      </el-table>
      <template #footer>
        <el-button type="primary" @click="visibleImportResult = false"
          >确定</el-button
        >
      </template>
    </el-dialog>

    <el-dialog
      v-model="visibleGenerate"
      title="批量生成账号"
      width="550px"
      @close="handlerCloseGenerateDialog"
    >
      <el-form
        ref="generateRef"
        :model="formGenerate"
        :rules="generateRules"
        label-width="130px"
      >
        <el-form-item label="账号前缀" prop="prefix">
          <el-input
            v-model="formGenerate.prefix"
            placeholder="例如：test2024_"
          />
        </el-form-item>
        <el-form-item label="生成数量" prop="count">
          <el-input-number v-model="formGenerate.count" :min="1" :max="500" />
        </el-form-item>
        <el-form-item label="统一密码" prop="password">
          <el-input
            v-model="formGenerate.password"
            placeholder="这批账号统一使用的登录密码"
          />
        </el-form-item>
        <el-form-item label="赠送绘画额度" prop="drawMjCount">
          <el-input-number v-model="formGenerate.drawMjCount" :min="0" />
          <div class="text-xs text-gray-400 ml-2 mt-1">
            基础模型及高级模型系统会自动使用注册默认赠送额度
          </div>
        </el-form-item>
        <el-form-item label="开通套餐" prop="packageId">
          <el-select
            v-model="formGenerate.packageId"
            placeholder="为生成的账号统一开通的体验套餐"
            clearable
            style="width: 100%"
          >
            <el-option
              v-for="item in packageOptions"
              :key="item.id"
              :label="item.name"
              :value="item.id"
            />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="visibleGenerate = false">取消</el-button>
        <el-button
          type="primary"
          :loading="generateLoading"
          @click="handlerSubmitGenerate"
        >
          开始生成
        </el-button>
      </template>
    </el-dialog>

    <el-dialog
      v-model="visibleGenerateResult"
      title="生成账号成功"
      width="700px"
    >
      <div class="mb-4 flex justify-between items-center">
        <span
          >成功生成了 <b>{{ generateResult.successCount }}</b> 个账号！</span
        >
        <el-button type="success" size="small" @click="downloadGenerateResult"
          >导出 CSV 进行分发</el-button
        >
      </div>
      <el-table
        :data="generateResult.generated"
        style="width: 100%"
        max-height="400"
      >
        <el-table-column prop="username" label="账号名" />
        <el-table-column prop="email" label="邮箱" />
        <el-table-column prop="password" label="密码" />
      </el-table>
      <template #footer>
        <el-button type="primary" @click="visibleGenerateResult = false"
          >确定</el-button
        >
      </template>
    </el-dialog>
  </div>
</template>
