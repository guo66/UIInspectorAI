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
        <el-table-column v-if="!compact" label="增强配置" width="120">
          <template #default="{ row }">
            <el-tag v-if="enhancementCount(row)" size="small" type="primary" effect="light">
              {{ enhancementCount(row) }} 项
            </el-tag>
            <span v-else class="muted">未配置</span>
          </template>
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
      <el-alert
        v-if="fieldErrors.length"
        type="error"
        :closable="false"
        show-icon
        class="form-errors"
        title="保存被拒绝，请按下列字段修改后重试"
      >
        <ul class="form-errors__list">
          <li v-for="(item, index) in fieldErrors" :key="index">
            <span class="mono">{{ item.path }}</span>：{{ item.message }}
          </li>
        </ul>
      </el-alert>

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

        <ProjectEnhancementForm
          v-model:interaction="form.interactionConfig"
          v-model:expectations="form.apiExpectations"
          v-model:visual="form.visualConfig"
          :routes="form.routes"
        />

        <ProjectBaselines
          v-if="editingId"
          :project-id="editingId"
          :routes="form.routes"
          :refresh-key="baselineRefresh"
        />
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
import {
  VISUAL_DEFAULT_MIN_CLUSTER_PIXELS,
  VISUAL_DEFAULT_PIXEL_TOLERANCE,
  VISUAL_DEFAULT_THRESHOLD,
  type ApiExpectation,
  type InteractionConfig,
  type ProjectDto,
  type VisualConfig,
} from '@shared';
import { projectsApi, type ProjectPayload } from '@/api/projects';
import { ApiError, toastError } from '@/api/client';
import { useCompactColumns } from '@/composables/useCompactColumns';
import { formatShortTime } from '@/utils/time';
import EmptyState from '@/components/EmptyState.vue';
import LoadingState from '@/components/LoadingState.vue';
import ErrorState from '@/components/ErrorState.vue';
import ProjectEnhancementForm from '@/components/ProjectEnhancementForm.vue';
import ProjectBaselines from '@/components/ProjectBaselines.vue';

interface ProjectForm extends ProjectPayload {
  interactionConfig: InteractionConfig;
  apiExpectations: ApiExpectation[];
  visualConfig: VisualConfig;
}

const projects = ref<ProjectDto[]>([]);
const loading = ref(false);
const failed = ref(false);
const saving = ref(false);
const dialogVisible = ref(false);
const editingId = ref<string | null>(null);
const formRef = ref<FormInstance>();
const compact = useCompactColumns();
const fieldErrors = ref<{ path: string; message: string }[]>([]);
const baselineRefresh = ref(0);

const form = reactive<ProjectForm>(emptyForm());

function defaultInteraction(): InteractionConfig {
  return { version: 1, submitEnabled: false, steps: [] };
}

function defaultVisual(): VisualConfig {
  return {
    enabled: true,
    threshold: VISUAL_DEFAULT_THRESHOLD,
    pixelTolerance: VISUAL_DEFAULT_PIXEL_TOLERANCE,
    minClusterPixels: VISUAL_DEFAULT_MIN_CLUSTER_PIXELS,
  };
}

function emptyForm(): ProjectForm {
  return {
    name: '',
    baseUrl: '',
    loginUrl: '',
    loginType: 'form',
    username: '',
    password: '',
    routes: [{ name: '首页', path: '/' }],
    aiEnabled: true,
    interactionConfig: defaultInteraction(),
    apiExpectations: [],
    visualConfig: defaultVisual(),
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

/** 列表只统计已配置的增强项，空配置不显示徽标 */
function enhancementCount(row: ProjectDto): number {
  const steps = row.interactionConfig?.steps?.length ?? 0;
  const expectations = row.apiExpectations?.length ?? 0;
  const submitOn = row.interactionConfig?.submitEnabled ? 1 : 0;
  const visualOff = row.visualConfig && row.visualConfig.enabled === false ? 1 : 0;
  return steps + expectations + submitOn + visualOff;
}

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
  const [removed] = form.routes.splice(index, 1);
  fieldErrors.value = [];
  if (!removed) return;
  // 删页面时必须同时裁剪引用该页面的交互步骤：否则保存配置会因 routePath 不存在被 400 拒绝（设计 §5-6）
  const pruned = form.interactionConfig.steps.filter((step) => step.routePath === removed.path);
  if (pruned.length > 0) {
    form.interactionConfig.steps = form.interactionConfig.steps.filter((step) => step.routePath !== removed.path);
    ElMessage.info(`已同时移除 ${pruned.length} 个引用「${removed.name || removed.path}」的交互步骤`);
  }
}

function resetForm() {
  Object.assign(form, emptyForm());
  editingId.value = null;
  fieldErrors.value = [];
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
    interactionConfig: {
      version: 1,
      submitEnabled: row.interactionConfig?.submitEnabled ?? false,
      steps: (row.interactionConfig?.steps ?? []).map((step) => ({ ...step })),
    },
    apiExpectations: (row.apiExpectations ?? []).map((expectation) => ({
      ...expectation,
      requiredFields: (expectation.requiredFields ?? []).map((field) => ({ ...field })),
    })),
    visualConfig: { ...defaultVisual(), ...(row.visualConfig ?? {}) },
  });
  dialogVisible.value = true;
}

/** 服务端字段级错误：Zod details 形如 [{ path: ['steps', 0, 'selector'], message }] */
function collectFieldErrors(error: unknown): { path: string; message: string }[] {
  if (!(error instanceof ApiError) || !Array.isArray(error.details)) return [];
  return error.details
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item) => {
      // 服务端 parseWith 已把 path 拼成字符串（如 interactionConfig.steps.0.selector）；
      // 兼容数组与缺失两种历史形态，避免把字段级错误显示成笼统的「配置」
      const rawPath = item.path;
      const path = Array.isArray(rawPath)
        ? rawPath.join('.')
        : typeof rawPath === 'string' && rawPath.length > 0
          ? rawPath
          : '配置';
      return { path, message: typeof item.message === 'string' ? item.message : '配置非法' };
    });
}

async function submit() {
  const valid = await formRef.value?.validate().catch(() => false);
  if (!valid) return;

  fieldErrors.value = [];
  const payload: ProjectPayload = {
    ...form,
    routes: form.routes.filter((r) => r.name && r.path),
    interactionConfig: {
      version: 1,
      submitEnabled: form.interactionConfig.submitEnabled,
      steps: form.interactionConfig.steps.map((step) => ({
        type: step.type,
        selector: step.selector,
        routePath: step.routePath,
        expect: step.expect ?? 'any',
        timeoutMs: step.timeoutMs ?? undefined,
        label: step.label || undefined,
      })),
    },
    apiExpectations: form.apiExpectations.map((expectation) => ({
      ...expectation,
      name: expectation.name || undefined,
      method: expectation.method || undefined,
      requiredFields: expectation.requiredFields.filter((field) => field.path),
    })),
    visualConfig: { ...form.visualConfig },
  };
  if (!payload.password) delete payload.password;

  saving.value = true;
  try {
    if (editingId.value) {
      await projectsApi.update(editingId.value, payload);
      ElMessage.success('已保存');
      baselineRefresh.value += 1;
    } else {
      await projectsApi.create(payload);
      ElMessage.success('已创建');
    }
    dialogVisible.value = false;
    await load();
  } catch (err) {
    const errors = collectFieldErrors(err);
    if (errors.length > 0) {
      fieldErrors.value = errors;
      ElMessage.error('保存被拒绝：配置存在字段级错误，请按提示修改');
    } else {
      toastError(err);
    }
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

.form-errors {
  margin-bottom: var(--uiai-space-3);
}

.form-errors__list {
  margin: 0;
  padding-left: var(--uiai-space-4);
}
</style>
