<route lang="yaml">
meta:
    title: 动态菜单
</route>

<script lang="ts" setup>
import { onMounted, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import type { FormInstance } from 'element-plus';
import apiMenu from '@/api/modules/menu';
import { menuCateApi } from "@/api/modules/menuCate";
import IconifyIcon from '@/components/IconifyIcon/index.vue';
import ImageUpload from '@/components/ImageUpload/index.vue';

const menuPlatform = ref(1);
const formRef = ref<FormInstance>();
const visible = ref(false);
const activeMenuId = ref(0);
const menuIcon = ref('');
const menuTipText = ref('');
const menuTipOrder = ref(0);
const visibleIcon = ref(false);

const newMenuForm = () => ({
    menuTipText: '',
    menuIframeUrl: '',
    isJump: false,
    isShow: true,
    menuIcon: '',
    menuPath: '',
    order: 1000,
    isNeedAuth: false,
    isSystem: true,
    isToolbox: false,
    isToolTop: false,
    menuImg: '',
    menuDesc: '',
    menuCateId: undefined,
    badge: null,
    badgeColor: '#ffffff'
});
const formInline = ref(newMenuForm());

const rules = {
    menuTipText: [{ required: true, trigger: 'blur', message: '请填写菜单名称' }],
    menuIframeUrl: [{ required: true, trigger: 'blur', message: '请填写三方网页地址' }],
    isJump: [{ required: true, trigger: 'blur', message: '请确认是否跳转' }],
    isShow: [{ required: true, trigger: 'blur', message: '请确认是否打开菜单' }],
    menuIcon: [{ required: true, trigger: 'blur', message: '请填写ICON图标' }],
    order: [{ required: true, trigger: 'blur', message: '请填写排序ID' }],
    menuPath: [{ required: true, trigger: 'blur', message: '请填写菜单路径' }],
    isSystem: [
        // { required: true, trigger: "blur", message: "请确认是否是系统内地址" },
    ],
    isNeedAuth: [{ required: true, trigger: 'blur', message: '请确认是否需要权限' }],
    menuCateId: [{ required: true, trigger: "blur", message: "请选择所属分类" }],
};
watch(menuPlatform, val => {
    queryMenu();
});

const dialogTitle = computed(() => {
    return activeMenuId.value > 0 ? '编辑菜单' : '添加菜单';
});

const confirmBtnMsg = computed(() => {
    return activeMenuId.value > 0 ? '确认修改' : '确认添加';
});

const menuList = ref([]);

async function queryMenu() {
    const res = await apiMenu.quertMenu({ menuPlatform: menuPlatform.value });
    menuList.value = res.data;
}

function handlerCloseDialog(formEl: FormInstance | undefined) {
    formEl?.resetFields();
    activeMenuId.value = 0;
}

async function handleShowMenu(row: any) {
    const { id } = row;
    await apiMenu.visibleMenu({ id });
    ElMessage.success('操作成功！');
    queryMenu();
}

async function handleDelete(row: any) {
    await apiMenu.delMenu({ id: row.id });
    ElMessage.success('操作成功！');
    queryMenu();
}

async function handleAddMenu() {
    formRef.value?.resetFields();
    formInline.value = newMenuForm();
    activeMenuId.value = 0;
    visible.value = true;
}

async function handleConfirm(formEl: FormInstance | undefined) {
    formEl?.validate(async valid => {
        if (!valid) {
            return;
        }
        const res = await apiMenu.setMenu({
            ...formInline.value,
            id: activeMenuId.value,
            menuPlatform: menuPlatform.value,
            badge: formInline.value.badge || null,
            badgeColor: formInline.value.badgeColor || '#ffffff',
        });
        if (res.data === false) {
            ElMessage.error('菜单未更新，请刷新后重试');
            return;
        }
        ElMessage.success('操作成功！');
        formEl.resetFields();
        visible.value = false;
        queryMenu();
    });
}

type MenuSwitch = 'isToolbox' | 'isToolTop';
const pendingSwitches = ref(new Map<number, MenuSwitch>());

async function changeMenu(id: number, field: MenuSwitch, value: boolean) {
    if (pendingSwitches.value.has(id)) return false;
    pendingSwitches.value.set(id, field);
    try {
        const res = await apiMenu.setMenu({ id, [field]: value });
        if (res.data !== true) {
            ElMessage.error('菜单未更新，请刷新后重试');
            return false;
        }
        ElMessage.success('操作成功！');
        return true;
    } catch {
        // 请求拦截器已提示错误，阻止开关改变当前值。
        return false;
    } finally {
        pendingSwitches.value.delete(id);
    }
}

function handleEditMenu(row: any) {
    activeMenuId.value = row.id;
    formInline.value = {
        ...row,
        isSystem: !row.menuPath,
    };
    visible.value = true;
}

async function handleEditIcon(row: any) {
    console.log('row: ', row);
    const { id, menuIcon: icon, menuTipText: text, order } = row;
    menuIcon.value = icon;
    menuTipText.value = text;
    menuTipOrder.value = order;
    activeMenuId.value = id;
    visibleIcon.value = true;
}

async function handleConfirmUpdateIcon() {
    if (!menuIcon.value || !menuTipText.value || !menuTipOrder.value) {
        return ElMessage.error('请填写ICON编码');
    }
    const params = {
        id: activeMenuId.value,
        menuIcon: menuIcon.value,
        menuTipText: menuTipText.value,
        order: menuTipOrder.value
    };
    await apiMenu.updateIcon(params);
    ElMessage.success('操作成功！');
    queryMenu();
    visibleIcon.value = false;
}
const menuCates = ref<Api.MenuCategory[]>([]);
const getMenuCateName = (id: number) => {
  const cate = menuCates.value.find((item) => item.id === id);
  return cate ? cate.name : "还没有选择呢~";
};
onMounted(async () => {
    queryMenu();
  const { data } = await menuCateApi.list();
  const { rows } = data;
  menuCates.value = rows;
});
</script>

<template>
    <div>
        <page-main>
            <el-alert
                :closable="false"
                show-icon
                title="动态菜单配置说明"
                description="请至少配置一个、如果不配置默认设置对话页面、排序ID越小越靠前、PC端、移动端和顶部菜单是三套独立的设置、顶部菜单将显示在chat页面logo右侧、图标选择请在此处： https://icon-sets.iconify.design/ 找到或搜索到喜欢的图标之后可以复制下方的图标编号 例如material-symbols:chat-outline、更加详细文档参考官方演示站公告文档地址！"
                type="success"
            />
        </page-main>
        <el-card style="margin: 20px">
            <template #header>
                <div class="flex justify-between">
                    <b>客户端动态菜单设置</b>
                    <div class="flex items-center">
                        <el-radio-group v-model="menuPlatform" size="large">
                            <el-radio-button :value="1"> PC端 </el-radio-button>
                            <el-radio-button :value="0"> 移动端 </el-radio-button>
                            <el-radio-button :value="2"> 顶部菜单 </el-radio-button>
                        </el-radio-group>
                        <el-button size="large" class="ml-5" @click="handleAddMenu">
                            添加菜单
                            <el-icon class="ml-3">
                                <Plus />
                            </el-icon>
                        </el-button>
                    </div>
                </div>
            </template>
            <el-table :data="menuList" row-key="id" style="width: 100%">
                <el-table-column prop="menuTipText" label="菜单文本" fixed />
        <el-table-column prop="menuType" label="所属分类">
          <template #default="scope">
            {{ getMenuCateName(scope.row.menuCateId) }}
          </template>
        </el-table-column>
                <el-table-column prop="menuType" label="菜单类型">
                    <template #default="scope">
                        <el-tag :type="scope.row.menuType ? 'success' : 'danger'">
                            {{ scope.row.menuType === 0 ? '系统预设' : '自定义菜单' }}
                        </el-tag>
                    </template>
                </el-table-column>
                <el-table-column prop="isJump" label="是否打开新窗口">
                    <template #default="scope">
                        <el-tag :type="scope.row.isJump ? 'success' : 'danger'">
                            {{ scope.row.isJump ? '是' : '否' }}
                        </el-tag>
                    </template>
                </el-table-column>
                <el-table-column prop="isShow" label="是否显示菜单">
                    <template #default="scope">
                        <el-tag :type="scope.row.isShow ? 'success' : 'danger'">
                            {{ scope.row.isShow ? '是' : '否' }}
                        </el-tag>
                    </template>
                </el-table-column>
                <el-table-column prop="isToolbox" label="是否显示在工具箱">
                    <template #default="scope">
                        <el-switch
                            v-model="scope.row.isToolbox"
                            :before-change="() => changeMenu(scope.row.id, 'isToolbox', !scope.row.isToolbox)"
                            :loading="pendingSwitches.get(scope.row.id) === 'isToolbox'"
                            :disabled="pendingSwitches.has(scope.row.id)"
                            :active-value="true"
                            :inactive-value="false"
                        >
                        </el-switch>

                        <!-- <el-tag :type="scope.row.isToolbox ? 'success' : 'danger'">
              {{ scope.row.isToolbox ? "是" : "否" }}
            </el-tag> -->
                    </template>
                </el-table-column>
                <el-table-column prop="isToolTop" label="是否显示在工具箱置顶">
                    <template #default="scope">
                        <el-switch
                            v-model="scope.row.isToolTop"
                            :before-change="() => changeMenu(scope.row.id, 'isToolTop', !scope.row.isToolTop)"
                            :loading="pendingSwitches.get(scope.row.id) === 'isToolTop'"
                            :disabled="pendingSwitches.has(scope.row.id)"
                            :active-value="true"
                            :inactive-value="false"
                        >
                        </el-switch>
                        <!-- <el-tag :type="scope.row.isToolTop ? 'success' : 'danger'">
              {{ scope.row.isToolTop ? "是" : "否" }}
            </el-tag> -->
                    </template>
                </el-table-column>
                <el-table-column prop="menuImg" label="工具箱图片">
                    <template #default="scope">
                        <el-image v-if="scope.row.menuImg" :src="scope.row.menuImg" />
                        <span v-else>暂无图片</span>
                    </template>
                </el-table-column>
                <el-table-column prop="menuDesc" label="工具箱描述">
                    <template #default="scope">
                        <el-text class="" truncated v-if="scope.row.menuDesc">
                            {{ scope.row.menuDesc }}
                        </el-text>
                        <span v-else>暂无描述</span>
                    </template>
                </el-table-column>

                <el-table-column prop="isNeedAuth" label="是否需要登录访问">
                    <template #default="scope">
                        <el-tag :type="scope.row.isNeedAuth ? 'success' : 'danger'">
                            {{ scope.row.isNeedAuth ? '是' : '否' }}
                        </el-tag>
                    </template>
                </el-table-column>
                <el-table-column prop="menuIcon" label="菜单图标">
                    <template #default="scope">
                        <IconifyIcon style="font-size: 24px" :icon="scope.row.menuIcon" />
                    </template>
                </el-table-column>
                <el-table-column prop="order" label="排序" />
                <el-table-column prop="menuPath" label="菜单路径">
                    <template #default="scope">
                        {{ scope.row.menuPath || '---' }}
                    </template>
                </el-table-column>
                <el-table-column prop="menuIframeUrl" label="三方网页链接">
                    <template #default="scope">
                        {{ scope.row.menuIframeUrl || '---' }}
                    </template>
                </el-table-column>
                <el-table-column label="操作" fixed="right" width="300">
                    <template #default="scope">
                        <div class="flex items-center">
                            <el-button size="small" @click="handleEditMenu(scope.row)">
                                编辑菜单
                            </el-button>
                            <el-button
                                v-if="!scope.row.menuType && false"
                                size="small"
                                @click="handleEditIcon(scope.row)"
                            >
                                修改默认
                            </el-button>
                            <el-button
                                :type="scope.row.isShow ? 'danger' : 'success'"
                                size="small"
                                @click="handleShowMenu(scope.row)"
                            >
                                {{ scope.row.isShow ? '隐藏菜单' : '打开菜单' }}
                            </el-button>
                            <el-popconfirm
                                v-if="scope.row.menuType"
                                title="是否删除当前菜单？"
                                @confirm="handleDelete(scope.row)"
                            >
                                <template #reference>
                                    <el-button type="danger" size="small"> 删除菜单 </el-button>
                                </template>
                            </el-popconfirm>
                        </div>
                    </template>
                </el-table-column>
            </el-table>
        </el-card>

        <el-dialog
            v-model="visible"
            :close-on-click-modal="false"
            :title="dialogTitle"
            width="570"
            @close="handlerCloseDialog(formRef)"
        >
            <el-form ref="formRef" label-width="140" :rules="rules" :model="formInline">
                <el-form-item label="是否打开菜单" prop="isShow">
                    <el-switch v-model="formInline.isShow" />
                </el-form-item>
                <el-form-item label="是否属于三方网页" prop="isSystem">
                    <el-switch v-model="formInline.isSystem" />
                </el-form-item>
        <el-form-item label="所属分类" prop="menuCateId">
          <el-select
            v-model="formInline.menuCateId"
            placeholder="请选择所属分类"
            size="small"
            style="width: 240px"
          >
            <el-option
              v-for="item in menuCates"
              :key="item.id"
              :label="item.name"
              :value="item.id"
            />
          </el-select>
        </el-form-item>
                <el-form-item label="是否显示在工具箱" prop="isToolbox">
                    <el-switch
                        v-model="formInline.isToolbox"
                        :active-value="true"
                        :inactive-value="false"
                    />
                </el-form-item>
                <el-form-item label="工具箱是否置顶" prop="isToolTop" v-if="formInline.isToolbox">
                    <el-switch
                        v-model="formInline.isToolTop"
                        :active-value="true"
                        :inactive-value="false"
                    />
                </el-form-item>
                <el-form-item label="工具箱描述" prop="menuDesc" v-if="formInline.isToolbox">
                    <el-input v-model="formInline.menuDesc" placeholder="请填写菜单提示文字" />
                </el-form-item>
                <el-form-item label="工具箱图片" prop="menuDesc" v-if="formInline.isToolbox">
                    <ImageUpload v-model:url="formInline.menuImg" />
                </el-form-item>
                <el-form-item label="菜单文本提示信息" prop="menuTipText">
                    <el-input v-model="formInline.menuTipText" placeholder="请填写菜单提示文字" />
                </el-form-item>
                <el-form-item label="菜单图标编号" prop="menuIcon">
                    <el-input v-model="formInline.menuIcon" placeholder="请填写菜单ICON图标" />
                </el-form-item>
                <el-form-item
                    v-if="formInline.isSystem"
                    label="加载三方网页地址"
                    prop="menuIframeUrl"
                >
                    <el-input
                        v-model="formInline.menuIframeUrl"
                        placeholder="请填写加载的三方网页地址"
                    />
                </el-form-item>
                <el-form-item label="数字编号排序" prop="order">
                    <el-input
                        v-model="formInline.order"
                        type="number"
                        placeholder="请填写排序Id、越小越靠前"
                    />
                </el-form-item>
                <el-form-item v-if="!formInline.isSystem" label="系统内菜单路径" prop="menuPath">
                    <el-input v-model="formInline.menuPath" placeholder="请填写系统内置菜单地址" />
                </el-form-item>
                <el-form-item label="是否打开新窗口" prop="isJump">
                    <el-switch v-model="formInline.isJump" />
                </el-form-item>
                <el-form-item label="是否需要登录访问" prop="isNeedAuth">
                    <el-switch v-model="formInline.isNeedAuth" />
                </el-form-item>
                <el-form-item label="徽标" prop="badge">
                    <el-input
                        v-model="formInline.badge"
                        placeholder="请填写徽标内容"
                        maxlength="2"
                    />
                    <span class="text-gray-400"
                        >为空则不显示徽标，徽标内容最少一个字，最多两个字</span
                    >
                </el-form-item>
                <el-form-item label="徽标颜色" prop="badgeColor">
                    <el-color-picker v-model="formInline.badgeColor" />
                </el-form-item>
            </el-form>
            <template #footer>
                <span class="dialog-footer">
                    <el-button @click="visible = false">我再想想</el-button>
                    <el-button type="primary" @click="handleConfirm(formRef)">
                        {{ confirmBtnMsg }}
                    </el-button>
                </span>
            </template>
        </el-dialog>

        <el-dialog
            v-model="visibleIcon"
            title="修改默认信息"
            width="570"
            @close="handlerCloseDialog(formRef)"
        >
            <div style="display: flex; align-items: center">
                <span style="width: 130px">修改ICON编码:</span>
                <el-input v-model="menuIcon" placeholder="请填写要修改的ICON编码" />
            </div>
            <div style="display: flex; align-items: center; margin-top: 12px">
                <span style="width: 130px">修改菜单名称:</span>
                <el-input v-model="menuTipText" placeholder="请填写要修改的菜单名称" />
            </div>
            <div style="display: flex; align-items: center; margin-top: 12px">
                <span style="width: 130px">修改菜单排序:</span>
                <el-input v-model="menuTipOrder" placeholder="请修改菜单排序 越大越靠前" />
            </div>

            <template #footer>
                <span class="dialog-footer">
                    <el-button @click="visibleIcon = false">我再想想</el-button>
                    <el-button type="primary" @click="handleConfirmUpdateIcon">
                        确认修改
                    </el-button>
                </span>
            </template>
        </el-dialog>
    </div>
</template>
