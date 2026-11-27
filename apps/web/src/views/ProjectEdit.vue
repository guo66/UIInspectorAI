<template>
  <div class="page project-edit">
    <header class="page-header page-header--with-back">
      <div class="page-head-main">
        <el-button class="page-back" text @click="back">← 返回列表</el-button>
        <div>
          <h1 class="page-title">{{ isCreate ? '新增项目' : '编辑项目' }}</h1>
          <p class="page-desc">
            {{
              isCreate
                ? '先填写网站地址与登录信息，保存后再自动发现页面和交互。'
                : '按模块检查配置；改完点右下角「保存并应用」后巡检才使用新配置。'
            }}
          </p>
        </div>
        <el-tag v-if="!isCreate && draftRevision" size="small" effect="plain">草稿 v{{ draftRevision }}</el-tag>
      </div>
    </header>

    <LoadingState v-if="loading" :rows="8" label="正在加载项目配置" />
    <ErrorState
      v-else-if="loadFailed"
      title="项目加载失败"
      description="无法读取项目或巡检方案，请检查后端服务后重试。"
      :loading="loading"
      @retry="load"
    />
    <el-form v-else :model="form" label-width="110px" class="edit-form">
      <section class="card module">
        <div class="card-body">
          <header class="module-head">
            <span class="module-step">1</span>
            <div class="module-head__text">
              <h2 class="module-title">基础信息</h2>
              <p class="module-desc">先告诉系统要巡检哪个网站。</p>
            </div>
          </header>
          <el-form-item label="项目名称">
            <el-input v-model="form.name" placeholder="例如：订单管理系统" maxlength="60" show-word-limit class="field-md" />
          </el-form-item>
          <el-form-item label="访问地址">
            <el-input v-model="form.baseUrl" placeholder="https://example.com" class="field-lg" />
            <p class="form-hint">填系统首页地址即可，不要填具体菜单页；内网地址需要后端 ALLOWED_HOSTS 放行。</p>
          </el-form-item>
          <el-form-item label="AI 诊断">
            <el-switch v-model="form.aiEnabled" />
            <span class="form-hint form-hint--inline">开启后由 AI 解读截图、Console 与接口异常；关闭不影响巡检本身。</span>
          </el-form-item>
        </div>
      </section>

      <section class="card module">
        <div class="card-body">
          <header class="module-head">
            <span class="module-step">2</span>
            <div class="module-head__text">
              <h2 class="module-title">登录配置</h2>
              <p class="module-desc">巡检前需要先登录你的系统，账号只用于本机执行，不会出现在报告里。</p>
            </div>
          </header>
          <el-form-item label="登录方式">
            <el-radio-group v-model="form.loginType">
              <el-radio value="form">账号密码表单</el-radio>
              <el-radio value="cookie">Cookie / StorageState</el-radio>
              <el-radio value="none">无需登录</el-radio>
            </el-radio-group>
          </el-form-item>
          <template v-if="form.loginType === 'form'">
            <el-form-item label="登录地址">
              <el-input v-model="form.loginUrl" placeholder="https://example.com/login" class="field-lg" />
            </el-form-item>
            <el-form-item label="测试账号">
              <el-input v-model="form.username" placeholder="只读测试账号" class="field-md" />
            </el-form-item>
            <el-form-item label="测试密码">
              <el-input
                v-model="form.password"
                type="password"
                show-password
                :placeholder="isCreate ? '请输入测试密码' : '留空表示不修改原密码'"
                class="field-md"
              />
            </el-form-item>
            <el-form-item label="机构名称">
              <div class="stack-fields">
                <el-input v-model="form.loginConfig.orgName" placeholder="选填，如：小果子tt机构" maxlength="120" class="field-md" />
                <p class="form-hint form-hint--block">登录后如果弹出「选择登录机构」，填写页面上的机构名称，巡检会自动选择并点确认。</p>
              </div>
            </el-form-item>
            <el-form-item label="登录成功文字">
              <div class="stack-fields">
                <el-input v-model="form.loginConfig.successText" placeholder="选填，如：工作台" maxlength="120" class="field-md" />
                <p class="form-hint form-hint--block">登录后页面上会出现的文字，用于确认已进入系统；留空自动判断。</p>
              </div>
            </el-form-item>
            <el-collapse class="login-advanced">
              <el-collapse-item name="login-selectors" title="更多登录设置（工程师，选填）">
                <p class="form-hint form-hint--block">
                  一般无需填写：账号框、密码框和登录按钮会自动识别。仅在页面结构特殊时补充。
                </p>
                <el-form-item label="用户名">
                  <el-input v-model="form.loginConfig.usernameSelector" placeholder="留空自动识别，如 #mobile" maxlength="300" />
                </el-form-item>
                <el-form-item label="密码">
                  <el-input v-model="form.loginConfig.passwordSelector" placeholder="留空自动识别，如 #password" maxlength="300" />
                </el-form-item>
                <el-form-item label="提交按钮">
                  <el-input
                    v-model="form.loginConfig.submitSelector"
                    placeholder="留空自动识别，如 button.ant-btn-primary"
                    maxlength="300"
                  />
                </el-form-item>
                <el-form-item label="成功判定">
                  <div class="stack-fields">
                    <el-input v-model="form.loginConfig.successSelector" placeholder="页面文案，如 text=工作台" maxlength="300" />
                    <el-input v-model="form.loginConfig.successUrlPattern" placeholder="或 URL 片段，如 /dashboard" maxlength="300" />
                  </div>
                </el-form-item>
                <el-form-item label="登录后点击">
                  <div class="stack-fields">
                    <div v-for="(_, index) in form.loginConfig.postLoginClicks" :key="index" class="inline-row">
                      <el-input
                        v-model="form.loginConfig.postLoginClicks[index]"
                        placeholder="如 text=机构名称 或 button:has-text(&quot;确认&quot;)"
                        maxlength="300"
                      />
                      <el-button link type="danger" @click="removePostLoginClick(index)">删除</el-button>
                    </div>
                    <el-button
                      link
                      type="primary"
                      :disabled="form.loginConfig.postLoginClicks.length >= MAX_POST_LOGIN_CLICKS"
                      @click="addPostLoginClick"
                    >
                      + 添加登录后点击
                    </el-button>
                  </div>
                </el-form-item>
                <p class="form-hint">
                  仅在页面需要额外点击（同意协议、二次确认等）时填写，最多 {{ MAX_POST_LOGIN_CLICKS }} 步；机构选择请用上面的「机构名称」。
                </p>
              </el-collapse-item>
            </el-collapse>
          </template>
          <p v-else-if="form.loginType === 'cookie'" class="form-hint">
            Cookie 登录请通过浏览器插件导入登录态发起巡检；此处只需保存项目基础信息。
          </p>
          <p v-else class="form-hint">无需登录：巡检会直接访问各页面。</p>
        </div>
      </section>

      <section class="card module">
        <div class="card-body">
          <header class="module-head">
            <span class="module-step">3</span>
            <div class="module-head__text">
              <h2 class="module-title">巡检页面</h2>
              <p class="module-desc">
                「自动发现页面」会让 Agent 登录系统，扫描菜单和链接后自动填写下面的页面；也可以手动添加。
              </p>
            </div>
            <div class="module-actions">
              <el-button
                type="primary"
                :loading="discoveringAll"
                :disabled="isCreate || saving || Boolean(discoveringKey)"
                @click="discoverAll"
              >
                {{ discoveringAll ? '正在发现…' : '自动发现页面' }}
              </el-button>
            </div>
          </header>

          <el-alert
            v-if="isCreate"
            type="info"
            :closable="false"
            show-icon
            class="module-alert"
            title="先保存项目，再自动发现页面与逐页交互。"
          />

          <div v-if="pages.length > 0" class="page-cards">
            <article v-for="(page, index) in pages" :key="page.key" class="page-card">
              <div class="page-card__head">
                <span class="page-index">{{ index + 1 }}</span>
                <el-input v-model="page.name" placeholder="页面名称" maxlength="60" class="page-name" />
                <el-input v-model="page.path" placeholder="例如 /orders 或 /login#/workpanel" maxlength="500" class="page-path" />
                <el-tag size="small" effect="plain">{{ page.states.length }} 个交互</el-tag>
                <el-button
                  size="small"
                  :loading="discoveringKey === page.key"
                  :disabled="isCreate || saving || Boolean(discoveringKey) || !page.path.trim()"
                  @click="discoverPage(page)"
                >
                  发现交互
                </el-button>
                <el-button link type="danger" @click="removePage(page)">删除</el-button>
              </div>

              <div class="page-card__meta">
                <el-switch v-model="page.enabled" active-text="纳入巡检" />
                <span class="muted">
                  {{ page.states.length }} 个自动发现交互 · {{ page.steps.length }} 个顺序步骤
                </span>
              </div>

              <el-collapse v-if="!isCreate" class="page-card__detail">
                <el-collapse-item :name="page.key" :title="`查看与编辑交互（${page.states.length + page.steps.length}）`">
                  <div class="state-list">
                    <div v-for="state in page.states" :key="state.id" class="state-row">
                      <el-checkbox v-model="state.enabled" />
                      <span class="state-row__text" :title="state.reason || ''">{{ stateActionText(state) }}</span>
                      <el-tag size="small" effect="plain">{{ state.name }}</el-tag>
                      <el-tag v-if="state.sideEffect" size="small" type="warning" effect="plain">有副作用</el-tag>
                      <el-button link type="danger" @click="removeState(page, state)">删除</el-button>
                    </div>
                    <p v-if="page.states.length === 0" class="muted">
                      还没有交互：点上方「发现交互」由 Agent 生成，或手动添加一个。
                    </p>
                    <el-button link type="primary" :disabled="!page.path.trim()" @click="openPicker(page)">
                      + 手动添加交互
                    </el-button>
                  </div>

                  <el-collapse class="page-steps">
                    <el-collapse-item title="顺序步骤（工程师）" name="steps">
                      <PlanStepEditor
                        v-model="page.steps"
                        :project-id="projectId"
                        :route-path="page.path"
                        :submit-enabled="submitEnabled"
                      />
                    </el-collapse-item>
                  </el-collapse>
                </el-collapse-item>
              </el-collapse>
              <p v-else class="form-hint">保存项目后，可在此页面发现或手动添加交互。</p>
            </article>
          </div>
          <EmptyState
            v-else
            dense
            title="还没有巡检页面"
            description="点右上角「自动发现页面」让 Agent 扫描，或手动添加一个页面。"
          />

          <div class="page-actions">
            <el-button @click="addPage">+ 手动添加页面</el-button>
            <el-button
              v-if="!isCreate"
              link
              :disabled="Boolean(discoveringKey) || discoveringAll"
              @click="dedupeInteractions"
            >
              清理重复交互
            </el-button>
            <span class="muted">共 {{ pages.length }} 个页面，{{ enabledPageCount }} 个会参与巡检</span>
          </div>

          <el-form-item v-if="!isCreate" label="允许提交">
            <el-switch v-model="submitEnabled" />
            <span class="form-hint form-hint--inline">开启后巡检会在提交步骤真实提交表单（写操作），请只在测试环境使用。</span>
          </el-form-item>
        </div>
      </section>

      <section class="card module">
        <div class="card-body">
          <header class="module-head">
            <span class="module-step">4</span>
            <div class="module-head__text">
              <h2 class="module-title">高级设置（选填）</h2>
              <p class="module-desc">接口结构期望与视觉比对；不确定时保持默认即可。</p>
            </div>
          </header>
          <ProjectEnhancementForm v-model:expectations="form.apiExpectations" v-model:visual="form.visualConfig" />
        </div>
      </section>

      <section v-if="!isCreate" class="card module">
        <div class="card-body">
          <ProjectBaselines :project-id="projectId" :routes="routesForBaseline" :refresh-key="baselineRefresh" />
        </div>
      </section>
    </el-form>

    <div v-if="!loading && !loadFailed" class="edit-bar">
      <el-button text @click="back">取消</el-button>
      <el-button v-if="!isCreate" :loading="saving" :disabled="discoveringAll || Boolean(discoveringKey)" @click="save(false)">
        仅保存草稿
      </el-button>
      <el-button
        type="primary"
        :loading="saving"
        :disabled="discoveringAll || Boolean(discoveringKey)"
        @click="save(true)"
      >
        {{ isCreate ? '保存并进入配置' : '保存并应用' }}
      </el-button>
    </div>

    <ElementPickerDialog
      v-model="pickerVisible"
      :project-id="projectId"
      :route-path="pickerPage?.path ?? ''"
      @select="addStateFromCandidate"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import {
  VISUAL_DEFAULT_MIN_CLUSTER_PIXELS,
  VISUAL_DEFAULT_PIXEL_TOLERANCE,
  VISUAL_DEFAULT_THRESHOLD,
  canonicalizePath,
  type ApiExpectation,
  type InspectionPlanDto,
  type InteractionStep,
  type LoginConfig,
  type PlanPage,
  type PlanState,
  type ProjectDto,
  type VisualConfig,
} from '@shared';
import { projectsApi, type ElementCandidate, type ProjectPayload } from '@/api/projects';
import { plansApi, type PlanPagePayload } from '@/api/plans';
import { ApiError, toastError } from '@/api/client';
import EmptyState from '@/components/EmptyState.vue';
import LoadingState from '@/components/LoadingState.vue';
import ErrorState from '@/components/ErrorState.vue';
import ProjectEnhancementForm from '@/components/ProjectEnhancementForm.vue';
import ProjectBaselines from '@/components/ProjectBaselines.vue';
import PlanStepEditor from '@/components/PlanStepEditor.vue';
import ElementPickerDialog from '@/components/ElementPickerDialog.vue';

interface LoginConfigForm {
  usernameSelector: string;
  passwordSelector: string;
  submitSelector: string;
  successSelector: string;
  successUrlPattern: string;
  orgName: string;
  successText: string;
  postLoginClicks: string[];
}

interface ProjectFormState {
  name: string;
  baseUrl: string;
  loginUrl: string;
  loginType: 'form' | 'cookie' | 'none';
  username: string;
  password: string;
  aiEnabled: boolean;
  loginConfig: LoginConfigForm;
  apiExpectations: ApiExpectation[];
  visualConfig: VisualConfig;
}

interface PageDraft {
  /** 本地 key：服务端页面用 id，新页面用临时值 */
  key: string;
  id: string;
  name: string;
  path: string;
  enabled: boolean;
  steps: InteractionStep[];
  states: PlanState[];
}

const MAX_POST_LOGIN_CLICKS = 5;
const LOGIN_SELECTOR_KEYS = [
  'usernameSelector',
  'passwordSelector',
  'submitSelector',
  'successSelector',
  'successUrlPattern',
  'orgName',
  'successText',
] as const;

const route = useRoute();
const router = useRouter();
const projectId = computed(() => String(route.params.id ?? ''));
const isCreate = computed(() => route.name === 'project-create');

const loading = ref(false);
const loadFailed = ref(false);
const saving = ref(false);
const discoveringAll = ref(false);
const discoveringKey = ref('');
const planId = ref('');
const draftRevision = ref(0);
const submitEnabled = ref(false);
const pages = ref<PageDraft[]>([]);
const originalLoginConfig = ref<LoginConfig | null>(null);
const baselineRefresh = ref(0);
const pickerVisible = ref(false);
const pickerPage = ref<PageDraft | null>(null);
let nextPageKey = 0;

const form = reactive<ProjectFormState>(emptyForm());

const enabledPageCount = computed(() => pages.value.filter((page) => page.enabled).length);
const routesForBaseline = computed(() => pages.value.map((page) => ({ name: page.name, path: page.path })));

function defaultVisual(): VisualConfig {
  return {
    enabled: true,
    threshold: VISUAL_DEFAULT_THRESHOLD,
    pixelTolerance: VISUAL_DEFAULT_PIXEL_TOLERANCE,
    minClusterPixels: VISUAL_DEFAULT_MIN_CLUSTER_PIXELS,
  };
}

function emptyLoginConfig(): LoginConfigForm {
  return {
    usernameSelector: '',
    passwordSelector: '',
    submitSelector: '',
    successSelector: '',
    successUrlPattern: '',
    orgName: '',
    successText: '',
    postLoginClicks: [],
  };
}

function emptyForm(): ProjectFormState {
  return {
    name: '',
    baseUrl: '',
    loginUrl: '',
    loginType: 'form',
    username: '',
    password: '',
    aiEnabled: true,
    loginConfig: emptyLoginConfig(),
    apiExpectations: [],
    visualConfig: defaultVisual(),
  };
}

function newPage(name = '', path = ''): PageDraft {
  nextPageKey += 1;
  return { key: `new_${nextPageKey}`, id: '', name, path, enabled: true, steps: [], states: [] };
}

function toPageDraft(page: PlanPage): PageDraft {
  return {
    key: page.id,
    id: page.id,
    name: page.name,
    path: page.path,
    enabled: page.enabled,
    steps: page.steps.map((step) => ({ ...step })),
    states: page.states.map((state) => ({ ...state, steps: state.steps.map((step) => ({ ...step })) })),
  };
}

function applyPlan(plan: InspectionPlanDto): void {
  planId.value = plan.id;
  draftRevision.value = plan.revision;
  submitEnabled.value = plan.plan.submitEnabled;
  pages.value = plan.plan.pages.map(toPageDraft);
}

function hydrateProject(project: ProjectDto): void {
  form.name = project.name;
  form.baseUrl = project.baseUrl;
  form.loginUrl = project.loginUrl ?? '';
  form.loginType = project.loginType;
  form.username = project.username ?? '';
  form.password = '';
  form.aiEnabled = project.aiEnabled;
  form.loginConfig = {
    usernameSelector: project.loginConfig?.usernameSelector ?? '',
    passwordSelector: project.loginConfig?.passwordSelector ?? '',
    submitSelector: project.loginConfig?.submitSelector ?? '',
    successSelector: project.loginConfig?.successSelector ?? '',
    successUrlPattern: project.loginConfig?.successUrlPattern ?? '',
    orgName: project.loginConfig?.orgName ?? '',
    successText: project.loginConfig?.successText ?? '',
    postLoginClicks: [...(project.loginConfig?.postLoginClicks ?? [])],
  };
  form.apiExpectations = (project.apiExpectations ?? []).map((expectation) => ({
    ...expectation,
    requiredFields: (expectation.requiredFields ?? []).map((field) => ({ ...field })),
  }));
  form.visualConfig = { ...defaultVisual(), ...(project.visualConfig ?? {}) };
  originalLoginConfig.value = project.loginConfig ? { ...project.loginConfig } : null;
}

function resetToCreate(): void {
  Object.assign(form, emptyForm());
  originalLoginConfig.value = null;
  planId.value = '';
  draftRevision.value = 0;
  submitEnabled.value = false;
  pages.value = [newPage('首页', '/')];
  loadFailed.value = false;
}

async function load(): Promise<void> {
  if (isCreate.value) {
    loading.value = false;
    resetToCreate();
    return;
  }
  loading.value = true;
  loadFailed.value = false;
  try {
    const project = await projectsApi.get(projectId.value);
    hydrateProject(project);
    const draft = await plansApi.draft(projectId.value);
    applyPlan(draft);
  } catch {
    loadFailed.value = true;
  } finally {
    loading.value = false;
  }
}

onMounted(() => void load());
watch(
  () => route.params.id,
  () => void load(),
);

function back(): void {
  void router.push({ name: 'projects' });
}

function addPostLoginClick(): void {
  form.loginConfig.postLoginClicks.push('');
}

function removePostLoginClick(index: number): void {
  form.loginConfig.postLoginClicks.splice(index, 1);
}

/**
 * 只提交表单里可编辑的选择器字段并保留 cookies/storageStateJson；
 * 原本有配置、本次全部清空时提交空对象以清除，原本没有则不带该字段。
 */
function buildLoginConfig(): LoginConfig | undefined {
  if (form.loginType !== 'form') return undefined;

  const loginConfig: LoginConfig = { ...(originalLoginConfig.value ?? {}) };
  for (const key of LOGIN_SELECTOR_KEYS) {
    const value = form.loginConfig[key].trim();
    if (value) loginConfig[key] = value;
    else delete loginConfig[key];
  }

  const clicks = form.loginConfig.postLoginClicks.map((item) => item.trim()).filter(Boolean);
  if (clicks.length > 0) loginConfig.postLoginClicks = clicks;
  else delete loginConfig.postLoginClicks;

  if (Object.keys(loginConfig).length === 0 && !originalLoginConfig.value) return undefined;
  return loginConfig;
}

function pagesPayload(): PlanPagePayload[] {
  return pages.value.map((page) => ({
    id: page.id || undefined,
    name: page.name.trim(),
    path: page.path.trim(),
    enabled: page.enabled,
    steps: page.steps.map((step) => ({ ...step, routePath: page.path.trim() })),
    states: page.states.map((state) => ({
      ...state,
      steps: state.steps.map((step) => ({ ...step, routePath: page.path.trim() })),
    })),
  }));
}

function pagesHaveSubmit(): boolean {
  return pages.value.some((page) =>
    [...page.steps, ...page.states.flatMap((state) => state.steps)].some((step) => step.type === 'submit'),
  );
}

function warn(message: string): false {
  ElMessage.warning(message);
  return false;
}

function validatePages(): boolean {
  if (pages.value.length === 0) return warn('请至少保留一个巡检页面');
  for (const [index, page] of pages.value.entries()) {
    if (!page.name.trim()) return warn(`第 ${index + 1} 个页面还没填名称`);
    if (!page.path.trim()) return warn(`第 ${index + 1} 个页面还没填路径`);
    if (!page.path.startsWith('/') && !/^https?:\/\//i.test(page.path)) {
      return warn(`页面路径需以 / 开头或为完整 URL：${page.path}`);
    }
  }

  const seen = new Set<string>();
  for (const page of pages.value) {
    const canonical = canonicalizePath(page.path.trim());
    if (seen.has(canonical)) return warn(`页面路径重复：${page.path}，请先删除重复项`);
    seen.add(canonical);
  }
  return true;
}

function validate(): boolean {
  if (!form.name.trim()) return warn('请填写项目名称');
  if (!form.baseUrl.trim()) return warn('请填写项目访问地址');
  if (form.loginType === 'form') {
    if (!form.loginUrl.trim()) return warn('请填写登录地址');
    if (!form.username.trim()) return warn('请填写测试账号');
    if (!form.password && isCreate.value) return warn('请填写测试密码');
  }
  if (!validatePages()) return false;
  if (!submitEnabled.value && pagesHaveSubmit()) return warn('有页面配置了提交步骤，请开启「允许提交表单」');
  return true;
}

function projectBasePayload(): Omit<ProjectPayload, 'routes'> {
  const payload: Omit<ProjectPayload, 'routes'> = {
    name: form.name.trim(),
    baseUrl: form.baseUrl.trim(),
    loginUrl: form.loginUrl.trim(),
    loginType: form.loginType,
    username: form.username.trim() || undefined,
    aiEnabled: form.aiEnabled,
    loginConfig: buildLoginConfig(),
    apiExpectations: form.apiExpectations.map((expectation) => ({
      ...expectation,
      name: expectation.name || undefined,
      method: expectation.method || undefined,
      requiredFields: expectation.requiredFields.filter((field) => field.path),
    })),
    visualConfig: { ...form.visualConfig },
  };
  if (form.password) payload.password = form.password;
  return payload;
}

async function createProject(): Promise<void> {
  const pagePayloads = pagesPayload();
  const created = await projectsApi.create({
    ...projectBasePayload(),
    routes: pagePayloads.map((page) => ({ name: page.name, path: page.path })),
  });
  ElMessage.success('项目已创建，接下来可以自动发现页面与交互');
  await router.replace(`/projects/${created.id}/edit`);
}

async function save(apply: boolean): Promise<void> {
  if (saving.value || !validate()) return;
  if (apply && enabledPageCount.value === 0) {
    ElMessage.warning('至少启用一个巡检页面后再应用');
    return;
  }
  saving.value = true;
  try {
    if (isCreate.value) {
      await createProject();
      return;
    }
    await projectsApi.update(projectId.value, projectBasePayload());
    const saved = await plansApi.savePages(projectId.value, planId.value, pagesPayload(), submitEnabled.value);
    applyPlan(saved);
    if (apply) {
      const active = await plansApi.activate(projectId.value, saved.id);
      applyPlan(active);
      ElMessage.success(`已保存并应用方案 v${active.revision}`);
    } else {
      ElMessage.success('草稿已保存；点「保存并应用」后巡检才使用新配置');
    }
    baselineRefresh.value += 1;
  } catch (error) {
    notifyError(error);
  } finally {
    saving.value = false;
  }
}

function notifyError(error: unknown): void {
  if (error instanceof ApiError && Array.isArray(error.details)) {
    const messages = error.details
      .map((item) => item as { path?: string; message?: string })
      .filter((item) => item.message)
      .slice(0, 3)
      .map((item) => (item.path ? `${item.path}：${item.message}` : item.message));
    if (messages.length > 0) {
      ElMessage.error(messages.join('；'));
      return;
    }
  }
  toastError(error);
}

function addPage(): void {
  if (discoveringAll.value || discoveringKey.value) return;
  pages.value.push(newPage());
}

async function removePage(page: PageDraft): Promise<void> {
  if (discoveringAll.value || discoveringKey.value) return;
  if (pages.value.length <= 1) {
    ElMessage.warning('至少保留一个巡检页面');
    return;
  }
  try {
    await ElMessageBox.confirm(`确认删除「${page.name || page.path || '未命名页面'}」？保存后生效。`, '删除页面', {
      type: 'warning',
    });
  } catch {
    return;
  }
  pages.value = pages.value.filter((item) => item.key !== page.key);
}

function mergeDiscovered(discovered: PlanPage[], previous: PageDraft[]): PageDraft[] {
  const previousByCanonical = new Map(previous.map((page) => [canonicalizePath(page.path), page]));
  return discovered.map((page) => {
    const prev = previousByCanonical.get(page.canonical);
    return {
      key: page.id,
      id: page.id,
      name: prev?.name.trim() || page.name,
      path: page.path,
      enabled: prev?.enabled ?? page.enabled,
      steps: prev && prev.steps.length > 0 ? prev.steps : page.steps,
      states: prev?.states ?? [],
    };
  });
}

async function discoverAll(): Promise<void> {
  if (isCreate.value || discoveringAll.value || saving.value) return;
  try {
    await ElMessageBox.confirm(
      'Agent 会登录系统，自动扫描菜单和链接，并按扫描结果重建下面的页面列表；同路径页面已发现的交互会保留。',
      '自动发现页面',
      { type: 'info', confirmButtonText: '开始发现' },
    );
  } catch {
    return;
  }

  discoveringAll.value = true;
  try {
    const previous = pages.value;
    const result = await plansApi.discover(projectId.value);
    planId.value = result.plan.id;
    pages.value = mergeDiscovered(result.plan.plan.pages, previous);
    const saved = await plansApi.savePages(projectId.value, planId.value, pagesPayload(), submitEnabled.value);
    applyPlan(saved);
    ElMessage.success(
      `已自动发现 ${saved.plan.pages.length} 个页面（扫描 ${result.scanned} 个链接、展开 ${result.menuClicks} 个菜单）`,
    );
  } catch (error) {
    notifyError(error);
  } finally {
    discoveringAll.value = false;
  }
}

async function discoverPage(page: PageDraft): Promise<void> {
  if (isCreate.value || discoveringKey.value || saving.value || !page.path.trim()) return;
  if (!validatePages()) return;
  const pagePath = page.path.trim();
  discoveringKey.value = page.key;
  try {
    // 先落盘最新页面配置，逐页发现基于服务端草稿执行
    const saved = await plansApi.savePages(projectId.value, planId.value, pagesPayload(), submitEnabled.value);
    planId.value = saved.id;
    const result = await plansApi.discoverInteractions(projectId.value, pagePath);
    if (result.plan) {
      applyPlan(result.plan);
      ElMessage.success(`「${page.name || pagePath}」发现 ${result.statesAdded} 个交互（检查 ${result.controls} 个控件）`);
    } else {
      ElMessage.info(`「${page.name || pagePath}」没有新增交互（检查 ${result.controls} 个控件）`);
    }
  } catch (error) {
    notifyError(error);
  } finally {
    discoveringKey.value = '';
  }
}

function openPicker(page: PageDraft): void {
  pickerPage.value = page;
  pickerVisible.value = true;
}

async function dedupeInteractions(): Promise<void> {
  if (isCreate.value || !planId.value || discoveringKey.value || discoveringAll.value) return;
  try {
    await ElMessageBox.confirm('同一页面上重复的交互只保留首个，确认清理？', '清理重复交互', { type: 'info' });
  } catch {
    return;
  }
  saving.value = true;
  try {
    const saved = await plansApi.savePages(projectId.value, planId.value, pagesPayload(), submitEnabled.value);
    const deduped = await plansApi.dedupe(projectId.value, saved.id);
    applyPlan(deduped);
    ElMessage.success('已清理重复交互');
  } catch (error) {
    notifyError(error);
  } finally {
    saving.value = false;
  }
}

function addStateFromCandidate(candidate: ElementCandidate): void {
  const page = pickerPage.value;
  if (!page) return;
  if (page.states.length >= 40) {
    ElMessage.warning('单页最多 40 个交互状态');
    return;
  }
  const label = candidate.text.replace(/\s+/g, '').slice(0, 60) || candidate.role;
  page.states.push({
    id: `state_${crypto.randomUUID().slice(0, 8)}`,
    name: label,
    enabled: true,
    steps: [
      {
        type: candidate.action,
        selector: candidate.selector,
        routePath: page.path.trim(),
        expect: 'any',
        timeoutMs: 3000,
        label,
        ...(candidate.action === 'fill' ? { value: candidate.value ?? '测试' } : {}),
      },
    ],
  });
  pickerVisible.value = false;
}

function removeState(page: PageDraft, state: PlanState): void {
  page.states = page.states.filter((item) => item.id !== state.id);
}

function stateActionText(state: PlanState): string {
  return state.steps
    .map((step) => {
      const label = step.label || step.selector || state.name;
      return step.type === 'fill' ? `填写「${label}」=「${step.value ?? ''}」` : `点击「${label}」`;
    })
    .join(' → ');
}
</script>

<style scoped>
.project-edit {
  max-width: 1120px;
}

.module + .module {
  margin-top: var(--uiai-space-5);
}

.module-head {
  display: flex;
  align-items: flex-start;
  gap: var(--uiai-space-3);
  margin-bottom: var(--uiai-space-4);
}

.module-step {
  display: grid;
  flex: none;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: var(--uiai-radius-round);
  background: var(--uiai-primary-subtle);
  color: var(--uiai-primary);
  font: var(--uiai-font-body);
  font-weight: var(--uiai-font-weight-semibold);
}

.module-head__text {
  min-width: 0;
}

.module-title {
  margin: 0;
  font: var(--uiai-font-title);
}

.module-desc {
  margin: var(--uiai-space-1) 0 0;
  color: var(--uiai-text-3);
  font: var(--uiai-font-caption);
}

.module-actions {
  display: flex;
  flex: none;
  gap: var(--uiai-space-2);
  margin-left: auto;
}

.module-alert {
  margin-bottom: var(--uiai-space-3);
}

.field-md {
  width: 320px;
  max-width: 100%;
}

.field-lg {
  width: 520px;
  max-width: 100%;
}

.form-hint {
  margin: var(--uiai-space-1) 0 0;
  color: var(--uiai-text-3);
  font: var(--uiai-font-caption);
}

.form-hint--inline {
  margin-left: var(--uiai-space-2);
}

.form-hint--block {
  margin: 0 0 var(--uiai-space-3);
}

.login-advanced {
  margin: var(--uiai-space-2) 0 var(--uiai-space-3);
}

.stack-fields {
  display: grid;
  gap: var(--uiai-space-2);
  width: 100%;
}

.inline-row {
  display: flex;
  gap: var(--uiai-space-2);
  align-items: center;
}

.page-cards {
  display: grid;
  gap: var(--uiai-space-3);
}

.page-card {
  padding: var(--uiai-space-3);
  border: 1px solid var(--uiai-border);
  border-radius: var(--uiai-radius-sm);
  background: var(--uiai-surface-subtle);
}

.page-card__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--uiai-space-2);
}

.page-index {
  display: grid;
  flex: none;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: var(--uiai-radius-round);
  background: var(--uiai-surface);
  border: 1px solid var(--uiai-border);
  color: var(--uiai-text-3);
  font: var(--uiai-font-caption);
}

.page-name {
  width: 180px;
  flex: none;
}

.page-path {
  flex: 1 1 260px;
  min-width: 200px;
}

.page-card__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--uiai-space-2) var(--uiai-space-4);
  margin-top: var(--uiai-space-2);
}

.page-card__detail {
  margin-top: var(--uiai-space-2);
  --el-collapse-header-height: 36px;
}

.state-list {
  display: grid;
  gap: var(--uiai-space-2);
}

.state-row {
  display: flex;
  align-items: center;
  gap: var(--uiai-space-2);
}

.state-row__text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font: var(--uiai-font-body);
}

.page-steps {
  margin-top: var(--uiai-space-2);
  --el-collapse-header-height: 32px;
}

.page-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--uiai-space-3);
  margin-top: var(--uiai-space-3);
}

.edit-bar {
  position: sticky;
  bottom: 0;
  display: flex;
  justify-content: flex-end;
  gap: var(--uiai-space-2);
  padding: var(--uiai-space-3) var(--uiai-space-4);
  margin-top: var(--uiai-space-5);
  border: 1px solid var(--uiai-border);
  border-radius: var(--uiai-radius-md);
  background: var(--uiai-surface-translucent);
  backdrop-filter: saturate(180%) blur(8px);
  box-shadow: var(--uiai-shadow-sm);
}

@media (max-width: 767px) {
  .module-head {
    flex-wrap: wrap;
  }

  .module-actions {
    flex: 1 0 100%;
    margin-left: 0;
  }

  .page-name,
  .page-path {
    width: 100%;
    flex: 1 0 100%;
  }

  .edit-bar {
    justify-content: stretch;
  }

  .edit-bar .el-button {
    flex: 1;
  }
}
</style>
