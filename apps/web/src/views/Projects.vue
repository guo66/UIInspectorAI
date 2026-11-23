<template>
  <div class="page">
    <header class="page-header">
      <div>
        <h1 class="page-title">项目管理</h1>
        <p class="page-desc">配置被巡检系统的访问地址、登录信息与巡检页面</p>
      </div>
      <el-button type="primary" @click="openCreate">新增项目</el-button>
    </header>

    <div class="card">
      <div class="table-toolbar">
        <span class="table-toolbar__meta">共 {{ projects.length }} 个项目</span>
        <div class="table-toolbar__actions">
          <el-button :loading="loading" @click="load">刷新</el-button>
        </div>
      </div>

      <ErrorState
        v-if="failed"
        title="项目列表加载失败"
        description="无法连接服务或接口返回异常，请检查后端服务后重试。"
        :loading="loading"
        @retry="load"
      />
      <LoadingState v-else-if="loading && projects.length === 0" :rows="5" label="正在加载项目列表" />
      <el-table v-else :data="projects" row-key="id">
        <el-table-column label="项目名称" :min-width="compact ? 150 : 180" :fixed="compact ? false : 'left'">
          <template #default="{ row }">
            <span class="truncate" :title="row.name">{{ row.name }}</span>
          </template>
        </el-table-column>
        <el-table-column v-if="!compact" label="访问地址" min-width="220">
          <template #default="{ row }">
            <span class="mono truncate" :title="row.baseUrl">{{ row.baseUrl }}</span>
          </template>
        </el-table-column>
        <el-table-column label="登录方式" width="110">
          <template #default="{ row }">
            <el-tag size="small" type="info" effect="plain">{{ loginTypeLabel(row.loginType) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column v-if="!compact" label="巡检页面" width="100">
          <template #default="{ row }">{{ row.routes.length }} 个</template>
        </el-table-column>
        <el-table-column v-if="!compact" label="密码" width="96">
          <template #default="{ row }">
            <el-tag v-if="row.hasPassword" size="small" type="success" effect="light">已配置</el-tag>
            <span v-else class="muted">-</span>
          </template>
        </el-table-column>
        <el-table-column label="最近巡检" min-width="170">
          <template #default="{ row }">
            <template v-if="row.lastInspectionStatus">
              <el-tag size="small" :type="statusType(row.lastInspectionStatus)">{{ statusLabel(row.lastInspectionStatus) }}</el-tag>
              <span class="muted inline-hint">{{ formatShortTime(row.lastInspectionAt) }}</span>
            </template>
            <span v-else class="muted">未巡检</span>
          </template>
        </el-table-column>
        <el-table-column label="操作" :width="compact ? 108 : 132" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openEdit(row)">编辑</el-button>
            <el-button link type="danger" @click="remove(row)">删除</el-button>
          </template>
        </el-table-column>
        <template #empty>
          <div class="table-state">
            <EmptyState
              title="还没有项目"
              description="新增被巡检系统后即可选择项目发起巡检。"
              action-text="新增项目"
              @action="openCreate"
            />
          </div>
        </template>
      </el-table>
    </div>

    <el-dialog v-model="dialogVisible" :title="editingId ? '编辑项目' : '新增项目'" width="720px" top="6vh">
      <el-form ref="formRef" :model="form" :rules="rules" label-width="110px">
        <section class="form-section">
          <h2 class="form-section__title">基础信息</h2>
          <el-form-item label="项目名称" prop="name">
            <el-input v-model="form.name" placeholder="例如：订单管理系统" maxlength="60" show-word-limit />
          </el-form-item>
          <el-form-item label="访问地址" prop="baseUrl">
            <el-input v-model="form.baseUrl" placeholder="http://127.0.0.1:4000" />
          </el-form-item>
          <el-form-item label="登录方式" prop="loginType">
            <el-radio-group v-model="form.loginType">
              <el-radio value="form">账号密码表单</el-radio>
              <el-radio value="cookie">Cookie / StorageState</el-radio>
              <el-radio value="none">无需登录</el-radio>
            </el-radio-group>
          </el-form-item>
          <el-form-item label="巡检页面">
            <div class="routes">
              <div v-for="(route, index) in form.routes" :key="index" class="route-row">
                <el-input v-model="route.name" placeholder="页面名称" class="route-name" />
                <el-input v-model="route.path" placeholder="/orders 或完整 URL" />
                <el-button link type="danger" :disabled="form.routes.length <= 1" @click="removeRoute(index)">
                  删除
                </el-button>
              </div>
              <el-button link type="primary" @click="addRoute">+ 添加页面</el-button>
            </div>
          </el-form-item>
          <el-form-item label="AI 诊断">
            <el-switch v-model="form.aiEnabled" active-text="启用" inactive-text="关闭" />
          </el-form-item>
        </section>

        <section v-if="form.loginType === 'form'" class="form-section">
          <h2 class="form-section__title">登录配置</h2>
          <el-form-item label="登录地址" prop="loginUrl">
            <el-input v-model="form.loginUrl" placeholder="http://127.0.0.1:4000/login" />
          </el-form-item>
          <el-form-item label="测试账号">
            <el-input v-model="form.username" placeholder="demo" />
          </el-form-item>
          <el-form-item label="测试密码">
            <el-input
              v-model="form.password"
              type="password"
              show-password
              :placeholder="editingId ? '留空表示不修改原密码' : '请输入测试密码'"
            />
          </el-form-item>
        </section>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="submit">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import { ElMessage, ElMessageBox, type FormInstance, type FormRules } from 'element-plus';
import type { ProjectDto } from '@shared';
import { projectsApi, type ProjectPayload } from '@/api/projects';
import { toastError } from '@/api/client';
import { useCompactColumns } from '@/composables/useCompactColumns';
import { formatShortTime } from '@/utils/time';
import EmptyState from '@/components/EmptyState.vue';
import LoadingState from '@/components/LoadingState.vue';
import ErrorState from '@/components/ErrorState.vue';

const projects = ref<ProjectDto[]>([]);
const loading = ref(false);
const failed = ref(false);
const saving = ref(false);
const dialogVisible = ref(false);
const editingId = ref<string | null>(null);
const formRef = ref<FormInstance>();
const compact = useCompactColumns();

const form = reactive<ProjectPayload>(emptyForm());

function emptyForm(): ProjectPayload {
  return {
    name: '',
    baseUrl: '',
    loginUrl: '',
    loginType: 'form',
    username: '',
    password: '',
    routes: [{ name: '首页', path: '/' }],
    aiEnabled: true,
  };
}

const rules: FormRules = {
  name: [{ required: true, message: '请输入项目名称', trigger: 'blur' }],
  baseUrl: [{ required: true, message: '请输入访问地址', trigger: 'blur' }],
};

const LOGIN_LABELS: Record<string, string> = { form: '表单登录', cookie: 'Cookie', none: '免登录' };
const STATUS_LABELS: Record<string, string> = {
  pending: '排队中',
  running: '执行中',
  success: '成功',
  partial: '部分成功',
  failed: '失败',
};

const loginTypeLabel = (v: string) => LOGIN_LABELS[v] ?? v;
const statusLabel = (v: string) => STATUS_LABELS[v] ?? v;
const statusType = (v: string) =>
  v === 'success' ? 'success' : v === 'failed' ? 'danger' : v === 'partial' ? 'warning' : 'info';

async function load() {
  loading.value = true;
  failed.value = false;
  try {
    projects.value = await projectsApi.list();
  } catch {
    failed.value = true;
  } finally {
    loading.value = false;
  }
}

function addRoute() {
  form.routes.push({ name: '', path: '/' });
}

function removeRoute(index: number) {
  form.routes.splice(index, 1);
}

function resetForm() {
  Object.assign(form, emptyForm());
  editingId.value = null;
  formRef.value?.clearValidate();
}

function openCreate() {
  resetForm();
  dialogVisible.value = true;
}

function openEdit(row: ProjectDto) {
  resetForm();
  editingId.value = row.id;
  Object.assign(form, {
    name: row.name,
    baseUrl: row.baseUrl,
    loginUrl: row.loginUrl ?? '',
    loginType: row.loginType,
    username: row.username ?? '',
    password: '',
    routes: row.routes.map((r) => ({ ...r })),
    aiEnabled: row.aiEnabled,
  });
  dialogVisible.value = true;
}

async function submit() {
  const valid = await formRef.value?.validate().catch(() => false);
  if (!valid) return;

  const payload: ProjectPayload = { ...form, routes: form.routes.filter((r) => r.name && r.path) };
  if (!payload.password) delete payload.password;

  saving.value = true;
  try {
    if (editingId.value) {
      await projectsApi.update(editingId.value, payload);
      ElMessage.success('已保存');
    } else {
      await projectsApi.create(payload);
      ElMessage.success('已创建');
    }
    dialogVisible.value = false;
    await load();
  } catch (err) {
    toastError(err);
  } finally {
    saving.value = false;
  }
}

async function remove(row: ProjectDto) {
  try {
    await ElMessageBox.confirm(`确认删除项目「${row.name}」？其巡检记录也会一并删除。`, '删除确认', {
      type: 'warning',
    });
  } catch {
    return;
  }
  try {
    await projectsApi.remove(row.id);
    ElMessage.success('已删除');
    await load();
  } catch (err) {
    toastError(err);
  }
}

onMounted(load);
</script>

<style scoped>
.routes {
  width: 100%;
}

.route-row {
  display: flex;
  gap: var(--uiai-space-2);
  align-items: center;
  margin-bottom: var(--uiai-space-2);
}

.route-name {
  width: 180px;
  flex: none;
}
</style>
