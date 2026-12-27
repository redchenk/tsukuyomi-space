<script setup>
import { computed, onActivated, onMounted, ref } from 'vue';
import { readPublicJson } from '../api/client';
import { uiText } from '../i18n/runtime';
import TsButton from './TsButton.vue';
import TsToggle from './TsToggle.vue';
import TsIcon from './TsIcon.vue';
import MobileSheet from './MobileSheet.vue';

const props = defineProps({ collection: { type: String, required: true }, active: String });
const emit = defineEmits(['select']);
const list = ref([]), busy = ref(false), failed = ref(false), open = ref(false), trigger = ref(null);
const first = computed(() => {
  const row = list.value.slice(0, 5);
  if (props.active && !row.some(t => t.name === props.active)) {
    row.unshift(list.value.find(t => t.name === props.active) || { name: props.active });
  }
  return row;
});
async function refresh() {
  if (busy.value) return;
  busy.value = true;
  failed.value = false;
  try {
    const result = await readPublicJson('/api/content-analysis/topics/' + props.collection);
    if (!Array.isArray(result.data)) throw new Error();
    list.value = result.data;
  } catch { failed.value = true; }
  finally { busy.value = false; }
}
function select(tag) {
  open.value = false;
  emit('select', tag === props.active ? '' : tag);
}
onMounted(refresh);
onActivated(refresh);
defineExpose({ refresh });
</script>

<template>
  <div v-if="first.length || failed" class="topic-filter" :aria-busy="busy">
    <TsButton ref="trigger" size="sm" variant="ghost" aria-haspopup="dialog" :aria-expanded="open"
      @click="open = true; refresh()"><TsIcon name="sparkles" :size="15" />{{ uiText('全部标签') }}<TsIcon name="chevronDown" :size="13" /></TsButton>
    <div class="topic-strip">
      <TsToggle v-for="tag in first" :key="tag.name" variant="choice" size="sm" :pressed="active === tag.name"
        @update:pressed="select(tag.name)">{{ uiText(tag.name) }}<TsIcon v-if="active === tag.name" name="x" :size="13" /></TsToggle>
    </div>
    <MobileSheet v-if="open" open :title="uiText('全部标签')" :return-focus="trigger" :close-label="uiText('关闭')" @close="open = false">
      <div v-if="failed" role="alert" class="ui-inline-message">{{ uiText('标签暂时无法加载') }}<TsButton size="sm" @click="refresh">{{ uiText('重试') }}</TsButton></div>
      <div class="topic-library" :aria-busy="busy">
        <TsToggle v-for="tag in list" :key="tag.name" size="sm" variant="choice" :pressed="active === tag.name"
          @update:pressed="select(tag.name)">{{ uiText(tag.name) }}<small>{{ tag.count }}</small></TsToggle>
      </div>
    </MobileSheet>
  </div>
</template>
