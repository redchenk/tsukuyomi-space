<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useEventListener, useResizeObserver } from '@vueuse/core';
import policy from '../../../shared/privacy-policy.json';
import TsButtonLink from '../components/TsButtonLink.vue';
import TsIcon from '../components/TsIcon.vue';
import TsSectionHeading from '../components/TsSectionHeading.vue';

const props = defineProps({ lang: { type: String, default: 'zh' } });
const copy = computed(() => policy[props.lang === 'zh' ? 'zh' : 'en']);
const reading = ref(null);
const indexNav = ref(null);
const active = ref(0);
const number = i => String(i + 1).padStart(2, '0');
let frame;
function sync() {
  if (frame != null) return;
  frame = requestAnimationFrame(() => {
    frame = null;
    const sections = reading.value?.querySelectorAll('section');
    if (!sections?.length) return;
    const edge = window.innerWidth <= 895 ? 114 : 148;
    let next = 0;
    for (let i = 0; i < sections.length; i++) {
      if (sections[i].getBoundingClientRect().top > edge) break;
      next = i;
    }
    if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 1) next = sections.length - 1;
    active.value = next;
  });
}
watch(active, () => {
  const current = indexNav.value?.querySelector('[aria-current]');
  if (!current) return;
  const rail = indexNav.value;
  const outer = rail.getBoundingClientRect();
  const inner = current.getBoundingClientRect();
  if (inner.top < outer.top || inner.bottom > outer.bottom) rail.scrollTop += inner.top - outer.top - 12;
  if (inner.left < outer.left || inner.right > outer.right) rail.scrollLeft += inner.left - outer.left - 10;
}, { flush: 'post' });
useResizeObserver(reading, sync);
useEventListener('scroll', sync, { passive: true });
onBeforeUnmount(() => cancelAnimationFrame(frame));
</script>
<template>
  <main data-ui-layout="content" class="page edition-page privacy-page policy-page">
    <header class="section-heading privacy-heading">
      <TsSectionHeading :title="copy.title" prefix="Your" section="Privacy" />
      <div class="heading-tools"><RouterLink class="inner-return" to="/delete-account">
        {{ lang === 'zh' ? '申请注销账号' : 'Request account deletion' }}<TsIcon name="arrowUpRight" :size="15" />
      </RouterLink></div>
    </header>
    <div class="policy-rail">
      <aside>
        <p>目录</p>
        <nav ref="indexNav" :aria-label="$ui('政策目录')">
          <RouterLink v-for="(section, i) in copy.sections" :key="section.title" :to="'#privacy-' + (i + 1)"
            :aria-current="active === i ? 'location' : undefined"><span>{{ number(i) }}</span>{{ section.title }}</RouterLink>
        </nav>
      </aside>
      <article ref="reading" :lang="lang === 'zh' ? 'zh-Hans' : 'en'">
        <div class="policy-intro"><h2>{{ copy.intro }}</h2><time :datetime="policy.updatedAt">{{ policy.updatedAt }}</time></div>
        <div class="policy-contact"><TsIcon name="info" :size="16" />{{ policy.app }}<a :href="'mailto:' + policy.contact">{{ policy.contact }}</a></div>
        <section v-for="(section, i) in copy.sections" :id="'privacy-' + (i+1)" :key="section.title" class="privacy-section">
          <h2><small>{{ number(i) }}</small>{{ section.title }}</h2>
          <p v-for="paragraph in section.paragraphs" :key="paragraph">{{ paragraph }}</p>
        </section>
        <TsButtonLink to="/about#privacy"><TsIcon name="arrowLeft" :size="16" />关于月读</TsButtonLink>
      </article>
    </div>
  </main>
</template>
