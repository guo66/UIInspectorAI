<template>
  <section class="plan-section">
    <div class="plan-head">
      <h2 class="plan-title">巡检方案</h2>
      <el-tag v-if="active" size="small" type="success" effect="light">v{{ active.revision }} · 执行中</el-tag>
      <span v-if="active" class="plan-meta">{{ pages.length }} 个页面</span>
      <span class="plan-spacer" />
      <el-button size="small" type="primary" :loading="discovering" :disabled="interacting" @click="discover">
        发现页面
      </el-button>
      <el-button size="small" :loading="interacting" :disabled="discovering" @click="discoverInteractions">
        发现交互
      </el-button>
    </div>

    <p class="plan-hint">
      发现会登录项目并只读扫描首页链接、菜单和跳转页；「发现交互」再补同 URL 的弹窗/Tab/筛选状态。生成草稿后勾选/改名、展开页面编辑步骤，再激活。
    </p>

    <el-table v-if="pages.length" :data="pages" size="small" row-key="id">
      <el-table-column label="页面" min-width="130">
        <template #default="{ row }">
          <span class="truncate" :title="row.name">{{ row.name }}</span>
        </template>
      </el-table-column>
      <el-table-column label="路径" min-width="170">
        <template #default="{ row }">
          <span class="mono truncate" :title="row.path">{{ row.path }}</span>
        </template>
      </el-table-column>
      <el-table-column label="身份" min-width="150">
        <template #default="{ row }">
          <span class="mono truncate" :title="row.canonical">{{ row.canonical }}</span>
        </template>
      </el-table-column>
      <el-table-column label="步骤" width="70">
        <template #default="{ row }">{{ row.steps?.length ?? 0 }}</template>
      </el-table-column>
      <el-table-column label="状态" width="80">
        <template #default="{ row }">
          <el-tag size="small" :type="row.enabled ? 'success' : 'info'" effect="plain">
            {{ row.enabled ? '启用' : '停用' }}
          </el-tag>
        </template>
      </el-table-column>
    </el-table>
    <p v-else class="plan-hint">该项目还没有可执行页面。</p>

    <div v-if="plans.length > 1" class="plan-history">
      <span class="plan-meta">历史版本</span>
      <el-select v-model="selectedId" size="small" class="plan-select">
        <el-option
          v-for="plan in plans"
          :key="plan.id"
          :value="plan.id"
          :label="`v${plan.revision} · ${statusLabel(plan.status)}`"
        />
      </el-select>
      <el-button size="small" :disabled="!selectedId || selectedId === active?.id" @click="activate">
        激活此版本
      </el-button>
    </div>

    <div v-if="draft" class="plan-draft">
      <div class="plan-head">
        <h3 class="plan-draft-title">草稿 v{{ draft.revision }}</h3>
        <el-tag size="small" type="warning" effect="plain">待确认</el-tag>
        <span class="plan-meta">{{ draftPages.length }} 个候选页面 · {{ draftStateCount }} 个交互步骤</span>
        <el-button size="small" :loading="savingDraft" @click="dedupeDraft">清理重复</el-button>
        <el-switch v-model="draftSubmitEnabled" size="small" active-text="允许提交" />
      </div>
      <el-table :data="draftPages" size="small" row-key="id">
        <el-table-column type="expand" width="36">
          <template #default="{ row }">
            <div class="state-list">
              <p class="state-list__label">交互步骤</p>
              <div v-for="state in row.states" :key="state.id" class="state-row">
                <el-checkbox v-model="state.enabled" />
                <span class="state-row__text" :title="state.reason || ''">
                  {{ stateActionText(state) }}
                </span>
                <el-tag size="small" effect="plain">{{ state.name }}</el-tag>
                <el-tag v-if="state.sideEffect" size="small" type="warning" effect="plain">有副作用</el-tag>
                <el-button link type="danger" @click="removeState(row, state.id)">删除</el-button>
              </div>
              <el-button link type="primary" @click="openStatePicker(row)">+ 添加交互</el-button>
            </div>
            <el-collapse class="page-steps">
              <el-collapse-item title="页面顺序步骤（高级）" name="page-steps">
                <PlanStepEditor
                  v-model="row.steps"
                  :project-id="props.projectId"
                  :route-path="pageOf(row.id)?.path ?? ''"
                  :submit-enabled="draftSubmitEnabled"
                />
              </el-collapse-item>
            </el-collapse>
          </template>
        </el-table-column>
        <el-table-column label="启用" width="60">
          <template #default="{ row }">
            <el-checkbox v-model="row.enabled" />
          </template>
        </el-table-column>
        <el-table-column label="名称" min-width="140">
          <template #default="{ row }">
            <el-input v-model="row.name" size="small" maxlength="60" />
          </template>
        </el-table-column>
        <el-table-column label="路径" min-width="180">
          <template #default="{ row }">
            <span class="mono truncate" :title="pageOf(row.id)?.path">{{ pageOf(row.id)?.path }}</span>
          </template>
        </el-table-column>
        <el-table-column label="身份" min-width="150">
          <template #default="{ row }">
            <span class="mono truncate" :title="pageOf(row.id)?.canonical">{{ pageOf(row.id)?.canonical }}</span>
          </template>
        </el-table-column>
        <el-table-column label="步骤" width="70">
          <template #default="{ row }">{{ row.steps.length }}</template>
        </el-table-column>
        <el-table-column label="交互" width="70">
          <template #default="{ row }">{{ row.states.length }}</template>
        </el-table-column>
      </el-table>
      <ElementPickerDialog
        v-model="statePickerVisible"
        :project-id="props.projectId"
        :route-path="statePickerPage?.path ?? ''"
        @select="addState"
      />
      <div class="plan-history">
        <el-button size="small" :loading="savingDraft" @click="saveDraft">保存草稿</el-button>
        <el-button size="small" type="primary" :loading="savingDraft" @click="activateDraft">激活方案</el-button>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import type { InspectionPlanDto, InteractionStep, PlanState, PlanStatus } from '@shared';
import { plansApi } from '@/api/plans';
import { toastError } from '@/api/client';
import type { ElementCandidate } from '@/api/projects';
import ElementPickerDialog from '@/components/ElementPickerDialog.vue';
import PlanStepEditor from '@/components/PlanStepEditor.vue';

const props = defineProps<{ projectId: string }>();
const emit = defineEmits<{ activated: [plan: InspectionPlanDto] }>();

interface DraftPage {
  id: string;
  name: string;
  path: string;
  enabled: boolean;
  steps: InteractionStep[];
  states: PlanState[];
}

const active = ref<InspectionPlanDto | null>(null);
const plans = ref<InspectionPlanDto[]>([]);
const draft = ref<InspectionPlanDto | null>(null);
const draftPages = ref<DraftPage[]>([]);
const draftStateCount = computed(() => draftPages.value.reduce((sum, page) => sum + page.states.length, 0));
const draftSubmitEnabled = ref(false);
const selectedId = ref('');
const discovering = ref(false);
const interacting = ref(false);
const statePickerVisible = ref(false);
const statePickerPage = ref<DraftPage | null>(null);
const savingDraft = ref(false);

const pages = computed(() => active.value?.plan.pages ?? []);

const STATUS_LABELS: Record<PlanStatus, string> = {
  draft: '草稿',
  active: '执行中',
  archived: '已归档',
};

const statusLabel = (status: PlanStatus) => STATUS_LABELS[status];

function pageOf(id: string) {
  return draft.value?.plan.pages.find((page) => page.id === id);
}

function emitActivated(plan: InspectionPlanDto | null): void {
  if (plan) emit('activated', plan);
}

function toDraftPages(plan: InspectionPlanDto | null): DraftPage[] {
  return (plan?.plan.pages ?? []).map((page) => ({
    id: page.id,
    name: page.name,
    path: page.path,
    enabled: page.enabled,
    steps: page.steps.map((step) => ({ ...step })),
    states: page.states.map((state) => ({ ...state, steps: state.steps.map((step) => ({ ...step })) })),
  }));
}

async function load() {
  try {
    const [current, all] = await Promise.all([plansApi.active(props.projectId), plansApi.list(props.projectId)]);
    active.value = current;
    plans.value = all;
    draft.value = all.find((plan) => plan.status === 'draft') ?? null;
    draftPages.value = toDraftPages(draft.value);
    draftSubmitEnabled.value = draft.value?.plan.submitEnabled ?? false;
    selectedId.value = all.find((plan) => plan.status === 'archived')?.id ?? '';
  } catch (err) {
    toastError(err);
  }
}

async function discover() {
  discovering.value = true;
  try {
    const result = await plansApi.discover(props.projectId);
    draft.value = result.plan;
    draftPages.value = toDraftPages(result.plan);
    draftSubmitEnabled.value = result.plan.plan.submitEnabled;
    ElMessage.success(
      `已生成草稿：${result.plan.plan.pages.length} 个页面（扫描 ${result.scanned} 个链接、展开 ${result.menuClicks} 个菜单、补 ${result.jumpsAdded} 个跳转页）`,
    );
    await nextTick();
    document.querySelector('.plan-draft')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  } catch (err) {
    toastError(err);
  } finally {
    discovering.value = false;
  }
}

async function discoverInteractions() {
  interacting.value = true;
  try {
    const result = await plansApi.discoverInteractions(props.projectId);
    const unchanged = result.attempted - result.urlChanged;
    const source = result.aiUsed ? 'AI 分析' : result.aiError ? 'AI 失败，规则扫描' : '规则扫描';
    if (result.plan) {
      draft.value = result.plan;
      draftPages.value = toDraftPages(result.plan);
      draftSubmitEnabled.value = result.plan.plan.submitEnabled;
      ElMessage.success(
        `${source} ${result.controls} 个控件：新增 ${result.added} 个页面、${result.statesAdded} 个交互步骤，${result.duplicates} 个已存在`,
      );
      await nextTick();
      document.querySelector('.plan-draft')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    } else if (result.controls === 0) {
      ElMessage.warning('没有找到符合安全白名单的可点击控件（查询/筛选/详情/展开/Tab 等）');
    } else {
      ElMessage.warning(
        `${source} ${result.controls} 个控件：${result.duplicates} 个跳转到已有页面，${unchanged} 个未改变 URL，没有新增页面`,
      );
    }
  } catch (err) {
    toastError(err);
  } finally {
    interacting.value = false;
  }
}

function openStatePicker(page: DraftPage): void {
  statePickerPage.value = page;
  statePickerVisible.value = true;
}

function addState(candidate: ElementCandidate): void {
  const page = statePickerPage.value;
  if (!page) return;
  if (page.states.length >= 40) {
    ElMessage.warning('单页最多 40 个交互步骤');
    return;
  }
  const label = candidate.text.replace(/\s+/g, '').slice(0, 60) || candidate.role;
  page.states.push({
    id: `state_${crypto.randomUUID().slice(0, 8)}`,
    name: label,
    enabled: true,
    steps: [
      {
        type: 'click',
        selector: candidate.selector,
        routePath: page.path,
        expect: 'any',
        timeoutMs: 3000,
        label,
      },
    ],
  });
}

function stateActionText(state: PlanState): string {
  return state.steps
    .map((step) => {
      const label = step.label || step.selector || state.name;
      return step.type === 'fill' ? `填写「${label}」=「${step.value ?? ''}」` : `点击「${label}」`;
    })
    .join(' → ');
}

function removeState(page: DraftPage, stateId: string): void {
  page.states = page.states.filter((state) => state.id !== stateId);
}

async function dedupeDraft(): Promise<void> {
  if (!draft.value) return;
  savingDraft.value = true;
  try {
    const updated = await plansApi.dedupe(props.projectId, draft.value.id);
    draft.value = updated;
    draftPages.value = toDraftPages(updated);
    draftSubmitEnabled.value = updated.plan.submitEnabled;
    ElMessage.success('已清理重复交互');
  } catch (err) {
    toastError(err);
  } finally {
    savingDraft.value = false;
  }
}

async function saveDraft(): Promise<boolean> {
  if (!draft.value) return false;
  if (
    !draftSubmitEnabled.value &&
    draftPages.value.some((page) =>
      [...page.steps, ...page.states.flatMap((state) => state.steps)].some((step) => step.type === 'submit'),
    )
  ) {
    ElMessage.warning('存在提交步骤，请先打开“允许提交”');
    return false;
  }
  if (draftPages.value.some((page) => page.steps.some((step) => !step.selector.trim()))) {
    ElMessage.warning('有交互步骤还没有选择页面元素');
    return false;
  }
  savingDraft.value = true;
  try {
    const updated = await plansApi.update(
      props.projectId,
      draft.value.id,
      draftPages.value,
      draftSubmitEnabled.value,
    );
    draft.value = updated;
    draftPages.value = toDraftPages(updated);
    draftSubmitEnabled.value = updated.plan.submitEnabled;
    ElMessage.success('草稿已保存');
    return true;
  } catch (err) {
    toastError(err);
    return false;
  } finally {
    savingDraft.value = false;
  }
}

async function activateDraft() {
  if (!draft.value) return;
  if (!draftPages.value.some((page) => page.enabled)) {
    ElMessage.warning('至少启用一个页面后再激活');
    return;
  }
  const saved = await saveDraft();
  if (!saved || !draft.value) return;
  const target = draft.value;
  try {
    await plansApi.activate(props.projectId, target.id);
    ElMessage.success('已激活新方案');
    await load();
    emitActivated(target);
  } catch (err) {
    toastError(err);
  }
}

async function activate() {
  if (!selectedId.value) return;
  const target = plans.value.find((plan) => plan.id === selectedId.value) ?? null;
  try {
    await plansApi.activate(props.projectId, selectedId.value);
    ElMessage.success('已切换执行方案');
    await load();
    emitActivated(target);
  } catch (err) {
    toastError(err);
  }
}

onMounted(load);
watch(() => props.projectId, load);
</script>

<style scoped>
.plan-section {
  border-top: 1px solid var(--uiai-border);
  padding-top: var(--uiai-space-4);
  margin-top: var(--uiai-space-4);
}

.plan-head {
  display: flex;
  align-items: center;
  gap: var(--uiai-space-2);
  margin-bottom: var(--uiai-space-2);
}

.plan-spacer {
  flex: 1;
}

.plan-title {
  margin: 0;
  font: var(--uiai-font-title);
}

.plan-meta {
  color: var(--uiai-text-3);
  font: var(--uiai-font-caption);
}

.plan-hint {
  margin: 0 0 var(--uiai-space-2);
  color: var(--uiai-text-2);
  font: var(--uiai-font-caption);
}

.plan-history {
  display: flex;
  align-items: center;
  gap: var(--uiai-space-2);
  margin-top: var(--uiai-space-3);
}

.plan-select {
  width: 200px;
}

.plan-draft {
  border-top: 1px dashed var(--uiai-border);
  margin-top: var(--uiai-space-4);
  padding-top: var(--uiai-space-3);
}

.plan-draft-title {
  margin: 0;
  font: var(--uiai-font-title);
}

.state-list {
  display: grid;
  gap: var(--uiai-space-1);
  padding: var(--uiai-space-2) var(--uiai-space-3) 0;
}

.state-list__label {
  margin: 0;
  color: var(--uiai-text-3);
  font: var(--uiai-font-caption);
}

.state-list > .el-button {
  justify-self: start;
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
  margin: 0 var(--uiai-space-3) var(--uiai-space-2);
  --el-collapse-header-height: 32px;
}
</style>
