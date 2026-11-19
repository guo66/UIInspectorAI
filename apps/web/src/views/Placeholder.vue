<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h2 class="page-title">{{ title }}</h2>
        <p class="page-desc">该模块计划在{{ stage }}实现</p>
      </div>
    </div>
    <el-empty :description="`${title} 尚未实现（${stage}）`" />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';

const route = useRoute();
const title = computed(() => (route.meta?.title as string | undefined) ?? '功能');
const stage = computed(() => (route.meta?.stage as string | undefined) ?? '后续阶段');
</script>
