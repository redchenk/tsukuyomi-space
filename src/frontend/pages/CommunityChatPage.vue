<script setup>
import TsButton from '../components/TsButton.vue';
import { FocusScope } from 'reka-ui';
import { dismissMenu } from '../runtime/menuMotion';
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import TsIcon from '../components/TsIcon.vue';
import MobileSheet from '../components/MobileSheet.vue';
import shared from '../../../shared/community-chat.cjs';
import { chatCopy } from '../data/communityChatCopy';
import { chatRequest, connectChannel } from '../services/communityChat';
import { applyGrowthResult, loadGrowth } from '../services/userGrowth';
import { useMediaQuery, useTextareaAutosize } from '@vueuse/core';
import { useModalDialog } from '../composables/useModalDialog';
import TsIconButton from '../components/TsIconButton.vue';
import { uiText } from '../i18n/runtime';
import lobby from '../assets/walk/canal.webp?banner';
import ai from '../assets/commons/wiki-scene.webp?banner';
import games from '../assets/commons/train.webp?banner';
import studio from '../assets/commons/pixel.webp?banner';
import tech from '../assets/commons/paper.webp?banner';
import portrait from '../assets/sakura/yachiyo-portrait.webp';

const props = defineProps({lang:String,user:Object});
const emit = defineEmits(['go']);
const route = useRoute(), router = useRouter();
const copy = computed(() => chatCopy[props.lang] || chatCopy.zh);
const channel = computed(() => shared.channels.find(c => c.id === route.query.channel) || shared.channels[0]);
const channelArt = { lobby, ai, games, studio, tech };
const channelNames = { lobby: '月读大厅', ai: 'AI 交流', games: '游戏搭子', studio: '创作工坊', tech: '技术闲谈' };
const label = c => props.lang === 'zh' ? channelNames[c.id] : c[props.lang] || c.zh;
const icon = c => ({ lobby: 'messages', studio: 'penTool' })[c.id] || c.icon;
const mention = computed(() => ({zh:'@八千代',en:'@Yachiyo',ja:'@ヤチヨ'}[props.lang] || '@八千代'));
const messages = ref([]), members = ref([]), status = ref('connecting'), older = ref(false), loadingOlder = ref(false);
const { input: draft, textarea: input } = useTextareaAutosize();
const reply = ref(null), working = ref(false), feedback = ref(''), feed = ref(null);
const sheet = ref(''), action = ref(null), reports = ref([]), activeToday = ref(0), unread = ref({}), newBelow = ref(false);
const rewarded = ref(false), moderator = computed(() => ['admin','super_admin'].includes(props.user?.role));
const compact = useMediaQuery('(max-width: 760px)');
const wide = useMediaQuery('(min-width: 1100px)');
const rosterPinned = ref(true);
const membersOpen = computed(() => wide.value ? rosterPinned.value : sheet.value === 'members');
const searching = ref(false), query = ref(''), searchField = ref(null), searchToggle = ref(null);
const filter = computed(() => query.value.trim().toLocaleLowerCase());
const results = computed(() => filter.value
  ? messages.value.filter(m => !m.removed && [speaker(m),m.content].some(text => text?.toLocaleLowerCase().includes(filter.value)))
  : messages.value);
const characters = computed(() => [...draft.value.trim()].length);
const avatars = computed(() => {
  const images = new Map();
  if (props.user?.avatar) images.set(props.user.id, props.user.avatar);
  for (const m of messages.value) if (m.userId && m.avatar && !m.removed) images.set(m.userId, m.avatar);
  return images;
});
let priorOffset = 0;
function changeSearch() {
  searching.value = !searching.value;
  if (searching.value) {
    priorOffset = feed.value?.scrollTop || 0;
    nextTick(() => searchField.value?.focus());
  } else {
    query.value = '';
    nextTick(() => {
      if (feed.value) feed.value.scrollTop = priorOffset;
      searchToggle.value?.$el?.focus();
    });
  }
}
watch(filter, value => { if (value && feed.value) feed.value.scrollTop = 0; }, { flush:'post' });
function toggleRoster() {
  if (wide.value) rosterPinned.value = !rosterPinned.value;
  else sheet.value = membersOpen.value ? '' : 'members';
}
const drawer = useModalDialog(() => compact.value && ['channels', 'members'].includes(sheet.value));
watch([compact, wide], () => { sheet.value = ''; });

function closeChannelMenu() {
  if (wide.value) rosterPinned.value = false;
  else dismissMenu(drawer.value, () => { sheet.value = ''; });
}
function closeOnBackdrop(event) {
  if (event.target !== drawer.value) return;
  const bounds = drawer.value.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom) closeChannelMenu();
}

const drafts = new Map();
let disconnect, epoch = 0, pending = null, hasSnapshot = false;
const speaker = m => m.userId ? m.nickname : copy.value.yachiyo;
const time = value => new Date(value).toLocaleTimeString(props.lang || 'zh', {hour:'2-digit',minute:'2-digit'});
const date = value => new Date(value).toLocaleDateString(props.lang || 'zh',{month:'short',day:'numeric'});
function bottom() { if (filter.value) return; if (feed.value) feed.value.scrollTop = feed.value.scrollHeight; newBelow.value=false; }
function nearBottom() { if (filter.value) return false; const e=feed.value; return !e || e.scrollHeight-e.scrollTop-e.clientHeight < 85; }
function upsert(message) {
  const index = messages.value.findIndex(m => m.id === message.id);
  if (index >= 0) messages.value[index] = message;
  else if (!messages.value.length || messages.value.at(-1).id < message.id) messages.value.push(message);
  else messages.value.splice(messages.value.findIndex(m => m.id > message.id), 0, message);
  if (message.removed) {
    for (const m of messages.value) if (m.replyTo === message.id) m.quote=null;
    if (reply.value?.id === message.id) reply.value=null;
  }
  return index < 0;
}
function handle(packet) {
  if (packet.type === 'snapshot') {
    const firstId = packet.messages[0]?.id;
    if (!hasSnapshot || (packet.hasOlder && messages.value.at(-1)?.id < firstId)) {
      const lastId = packet.messages.at(-1)?.id || 0;
      // A POST can finish while the initial GET is still in flight.
      messages.value = packet.messages.concat(messages.value.filter(m => m.id > lastId));
      older.value = packet.hasOlder;
      hasSnapshot = true;
      nextTick(bottom);
    } else {
      // A stream can take over after HTTP has rendered. Keep older pages and
      // the reader's scroll position while reconciling the overlapping window.
      const follow = nearBottom();
      let added = false;
      for (const message of packet.messages) {
        if (upsert(message)) added = true;
      }
      if (added && follow) nextTick(bottom);
      else if (added) newBelow.value = true;
    }
  } else if (packet.type === 'presence') members.value=packet.members;
  else if (packet.type === 'activity') unread.value[packet.channel]=true;
  else if (packet.type === 'message') {
    const follow = nearBottom();
    if (upsert(packet.message)) {
      if (follow) nextTick(bottom); else newBelow.value=true;
    }
  }
}
watch([() => channel.value.id, () => props.user?.id],([id,userId], previous) => {
  const version = ++epoch;
  hasSnapshot = false;
  if (previous?.[0] && previous[1] === userId) drafts.set(previous[0], {text:draft.value,reply:reply.value,pending});
  else drafts.clear();
  disconnect?.();
  const saved = drafts.get(id);
  draft.value=saved?.text || ''; reply.value=saved?.reply || null; pending=saved?.pending || null;
  searching.value=false; query.value='';
  messages.value=[]; members.value=[]; older.value=false; unread.value[id]=false; status.value='connecting';
  sheet.value=''; action.value=null; newBelow.value=false; working.value=false; loadingOlder.value=false; feedback.value='';
  disconnect=connectChannel(id,p => { if (version===epoch) handle(p); },s => { if (version===epoch) status.value=s; });
  rewarded.value=false;
  if (userId) loadGrowth().then(s => { if (version===epoch) rewarded.value=!!s?.today.tasks.find(t => t.key==='daily_chatroom')?.completed; }).catch(() => {});
},{immediate:true});
onBeforeUnmount(() => { epoch++; disconnect?.(); });
function select(c) {
  sheet.value = '';
  router.replace({path:'/chatroom',query:{channel:c.id}});
}
function login() { emit('go','/login?redirect='+encodeURIComponent(route.fullPath)); }
function callYachiyo() {
  if (compact.value) sheet.value = '';
  if (!props.user) return login();
  if (!shared.mentionsYachiyo(draft.value)) draft.value = mention.value + ' ' + draft.value;
  nextTick(() => input.value?.focus());
}
async function earlier() {
  if (loadingOlder.value || !messages.value.length) return;
  const version=epoch, scroll=feed.value, height=scroll.scrollHeight, top=scroll.scrollTop;
  loadingOlder.value=true;
  try {
    const data=await chatRequest(channel.value.id+'/history?before='+messages.value[0].id);
    if (version!==epoch) return;
    const seen=new Set(messages.value.map(m=>m.id));
    messages.value.unshift(...data.messages.filter(m=>!seen.has(m.id))); older.value=data.hasOlder;
    await nextTick(); if (version === epoch && !filter.value) scroll.scrollTop=top+scroll.scrollHeight-height;
  } catch (e) { if (version===epoch) feedback.value=e.message; }
  finally { if (version===epoch) loadingOlder.value=false; }
}
async function send() {
  if (!props.user) return login();
  const content=draft.value.trim(), replyTo=reply.value?.id || null;
  if (working.value || !content || characters.value > 2000) return;
  const version=epoch, id=channel.value.id, user=props.user.id;
  if (!pending || pending.content !== content || pending.replyTo !== replyTo) {
    const bytes=crypto.getRandomValues(new Uint8Array(16));
    const hex=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
    pending={content,replyTo,requestId:[hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-')};
  }
  const submission=pending;
  working.value=true; feedback.value='';
  try {
    const result=await chatRequest(id+'/messages','POST',submission);
    if (props.user?.id !== user) return;
    if (result.growth) applyGrowthResult(result.growth);
    if (version!==epoch) { if (drafts.get(id)?.pending === submission) drafts.delete(id); return; }
    if (!messages.value.some(m=>m.id===result.message.id)) upsert(result.message);
    draft.value=''; reply.value=null; pending=null;
    if (result.growth?.award.awarded) { rewarded.value=true; feedback.value=copy.value.earned+' +'+result.growth.award.xp+' XP'; }
    searching.value = false; query.value = '';
    await nextTick(); if (version === epoch) bottom();
  } catch (e) { if (version===epoch) feedback.value=e.message; }
  finally { if (version===epoch) working.value=false; }
}
function keydown(e) {
  if (e.key==='Enter' && !e.shiftKey && !e.isComposing && e.keyCode!==229 && !matchMedia('(pointer:coarse)').matches) {
    e.preventDefault(); send();
  }
}
function chooseReply(m) {
  action.value=null; sheet.value='';
  if (searching.value) changeSearch();
  reply.value=m; if (props.user) nextTick(()=>input.value?.focus()); else login();
}
function showActions(m) { action.value=m; sheet.value='actions'; }
async function moderate() {
  sheet.value='manage';
  try { const data=await chatRequest('reports'); reports.value=data.items; activeToday.value=data.activeToday; }
  catch(e) {feedback.value=e.message;}
}
async function command(m, name) {
  try {
    const suffix={report:'/report',dismiss:'/report',mute:'/mute',remove:''}[name];
    const response=await chatRequest('messages/'+m.id+suffix,['remove','dismiss'].includes(name)?'DELETE':'POST');
    if (name==='remove' && response.channel===channel.value.id) upsert(response);
    if (name==='report') feedback.value=copy.value.reported;
    if (name==='mute') feedback.value=copy.value.muted;
    if (sheet.value==='manage') await moderate(); else sheet.value='';
  } catch(e) { sheet.value=''; feedback.value=e.message; }
}
</script>

<template>
  <main data-ui-layout="workspace" class="moon-chat">
    <FocusScope as-child loop :present="compact && ['channels', 'members'].includes(sheet)" @mount-auto-focus.prevent @unmount-auto-focus.prevent>
      <dialog data-menu-surface ref="drawer" class="mc-drawer" :class="{ 'mc-drawer-right': membersOpen }"
        :aria-label="membersOpen ? copy.online : copy.channels"
        @cancel.prevent="closeChannelMenu" @click="closeOnBackdrop"></dialog>
    </FocusScope>

    <Teleport v-if="!compact || (drawer && sheet === 'channels')" :to="drawer" :disabled="!compact">
      <aside class="mc-sidebar">
        <header class="mc-server">
          <img class="mc-server-art" :src="lobby" alt="" decoding="async" data-image-bloom="off">
          <component :is="compact ? 'h2' : 'h1'">{{ copy.title }}</component>
          <TsButton variant="icon" v-if="compact" type="button" class="mc-icon" data-modal-close :aria-label="copy.close" @click="closeChannelMenu"><TsIcon name="x"/></TsButton>
        </header>
        <nav class="mc-channels" :aria-label="copy.channels">
          <h2 class="mc-label">{{ copy.channels }}</h2>
          <button data-ui-part="row" v-for="c in shared.channels" :key="c.id" type="button" :aria-current="c.id === channel.id ? 'page' : undefined" @click="select(c)">
            <TsIcon :name="icon(c)" :size="18" /><span>{{ label(c) }}</span>
            <i v-if="unread[c.id]" class="mc-unread" role="img" :aria-label="copy.jump"></i>
          </button>
        </nav>
        <div class="mc-sidebar-bottom">
          <div class="mc-connection"><i :class="{on:status==='live'}"></i>{{ copy[status] }}</div>
          <div class="mc-xp">
            <span class="mc-xp-icon"><TsIcon :name="rewarded?'check':'sparkles'" :size="18"/></span>
            <span><strong>{{ copy.growth }}</strong><small>{{ rewarded ? copy.awarded : copy.xp+' +'+shared.dailyXp+' XP' }}</small></span>
            <TsButton variant="icon" v-if="moderator" type="button" class="mc-icon" :title="copy.manage" :aria-label="copy.manage" @click="moderate"><TsIcon name="shield" :size="19"/></TsButton>
          </div>
        </div>
      </aside>
    </Teleport>

    <section class="mc-main" :aria-label="label(channel)">
      <nav v-if="compact" class="mc-ribbon" :aria-label="copy.channels">
        <button data-ui-part="navigation" v-for="c in shared.channels" :key="c.id" type="button"
          :aria-current="c.id === channel.id ? 'page' : undefined" @click="select(c)">
          <TsIcon :name="icon(c)" :size="16" />{{ label(c) }}<i v-if="unread[c.id]" class="mc-unread" role="img" :aria-label="copy.jump"></i>
        </button>
      </nav>
      <header class="mc-heading">
        <component :is="compact ? 'h1' : 'h2'">
          <button data-ui-part="disclosure" v-if="compact" type="button" class="mc-picker" :aria-label="copy.choose+' · '+label(channel)" aria-haspopup="dialog" :aria-expanded="sheet==='channels'" @click="sheet='channels'">
            <TsIcon :name="icon(channel)" :size="20" />{{ label(channel) }}<TsIcon name="chevronDown" :size="15"/>
          </button>
          <template v-else><TsIcon :name="icon(channel)" :size="20" />{{ label(channel) }}</template>
        </component>
        <span class="mc-status" role="status" :data-state="status">{{ copy[status] }}</span>
        <TsIconButton ref="searchToggle" class="mc-search-toggle" :aria-expanded="searching" :label="searching ? uiText('结束查找') : uiText('查找消息')"
          :icon="searching ? 'x' : 'search'" @click="changeSearch" />
        <TsButton variant="quiet" class="mc-icon mc-presence-trigger" type="button" :title="copy.online" :aria-label="copy.online" :aria-expanded="membersOpen" @click="toggleRoster">
          <TsIcon name="users" :size="20"/><span v-if="members.length">{{ members.length }}</span>
        </TsButton>
      </header>

      <div v-if="searching" class="mc-finder" role="search">
        <TsIcon name="search" :size="17" />
        <input ref="searchField" v-model="query" :aria-label="uiText('查找消息')" type="search" maxlength="80" autocomplete="off"
          :placeholder="$ui('查找已加载的消息或昵称')" @keydown.esc.prevent="!$event.isComposing && changeSearch()">
        <output v-if="filter">{{ results.length }}</output>
      </div>
      <div ref="feed" class="mc-feed" tabindex="0" role="log" :aria-label="label(channel)" aria-live="polite" @scroll="nearBottom() && (newBelow=false)">
        <div class="mc-timeline">
          <div v-if="!filter && !older" class="mc-cover">
            <img :src="channelArt[channel.id]" alt="" decoding="async" fetchpriority="high" data-image-bloom="off">
            <span>{{ copy.topics[channel.id] }}</span>
          </div>
          <TsButton variant="secondary" v-if="older" class="mc-older" type="button" :disabled="loadingOlder" :aria-busy="loadingOlder" @click="earlier">{{ copy.older }}</TsButton>
          <div v-if="filter && !results.length" class="mc-intro">
            <span class="mc-intro-mark"><TsIcon name="search" :size="24" /></span>
            <h3>没有找到消息</h3>
            <TsButton variant="ghost" @click="changeSearch">返回本频道</TsButton>
          </div>
          <div v-else-if="!messages.length" class="mc-intro" :aria-busy="status === 'connecting'">
            <span class="mc-intro-mark"><TsIcon :name="icon(channel)" :size="24"/></span>
            <h3>{{ status === 'live' ? copy.first : copy[status] }}</h3>
            <p>{{ status === 'live' ? copy.invite : label(channel) }}</p>
          </div>
          <template v-for="(m,index) in results" :key="m.id">
            <div v-if="!index || date(results[index-1].createdAt)!==date(m.createdAt)" class="mc-day"><span>{{ date(m.createdAt) }}</span></div>
            <article class="mc-message" :class="{'mc-bot':!m.userId}" :data-id="m.id">
              <span class="mc-avatar"><img v-if="!m.userId||m.avatar" :src="m.userId?m.avatar:portrait" alt="" loading="lazy"><template v-else>{{ [...(speaker(m)||'?')][0] }}</template></span>
              <div class="mc-message-body">
                <header><strong>{{ speaker(m) }}</strong><small class="mc-badge">{{ m.userId?'Lv.'+m.level:'AI' }}</small><time :datetime="new Date(m.createdAt).toISOString()">{{ time(m.createdAt) }}</time></header>
                <blockquote v-if="m.replyTo && !m.removed">↳ {{ m.quote || copy.removed }}</blockquote>
                <p :class="{quiet:m.removed}">{{ m.removed?copy.removed:m.content }}</p>
                <small v-if="m.aiStatus==='pending'||m.aiStatus==='failed'" class="mc-ai-status">{{ m.aiStatus==='pending'?copy.waiting:copy.failed }}</small>
              </div>
              <TsIconButton v-if="!m.removed" class="mc-reply" :label="copy.reply" icon="reply" @click="chooseReply(m)" />
              <TsButton variant="icon" v-if="!m.removed && user" type="button" class="mc-icon mc-more" :aria-label="copy.actions" @click="showActions(m)"><TsIcon name="ellipsis" :size="18"/></TsButton>
            </article>
          </template>
        </div>
      </div>

      <div class="mc-compose-wrap">
        <TsButton variant="secondary" v-if="newBelow && !filter" type="button" class="mc-new" @click="bottom">{{ copy.jump }} ↓</TsButton>
        <p v-if="feedback" class="mc-feedback" role="status">{{ feedback }}</p>
        <form v-if="user" class="mc-compose" @submit.prevent="send">
          <div v-if="reply" class="mc-quote">{{ copy.reply }} · {{ speaker(reply) }} <TsButton variant="secondary" type="button" :aria-label="copy.cancel" @click="reply=null"><TsIcon name="x" :size="16"/></TsButton></div>
          <div class="mc-input-row">
            <textarea ref="input" v-model="draft" rows="1" maxlength="4000" :disabled="working" :aria-label="copy.placeholder+' #'+label(channel)"
              :aria-invalid="characters > 2000" :placeholder="copy.placeholder+' '+label(channel)+'…'" @keydown="keydown"></textarea>
            <button data-ui-part="tool" type="button" class="mc-mention" :title="mention+' · '+copy.free" :aria-label="mention+' · '+copy.free" @click="callYachiyo">
              <span>{{ mention }}</span><small>{{ copy.free }}</small>
            </button>
            <small class="mc-count" :class="{ 'is-full': characters > 2000 }">{{ characters }}/2000</small>
            <TsButton variant="primary" type="submit" class="mc-send" :aria-busy="working" :title="copy.send"
              :aria-label="copy.send" :disabled="working || !characters || characters > 2000"><TsIcon name="send" :size="16"/>{{ copy.send }}</TsButton>
          </div>
        </form>
        <div v-else class="mc-guest"><p>{{ copy.guest }}</p><TsButton variant="secondary" type="button" @click="login">{{ copy.login }} <TsIcon name="arrowRight" :size="16"/></TsButton></div>
      </div>
    </section>

    <Teleport v-if="!compact || drawer" :to="drawer" :disabled="!compact">
      <MenuTransition :enabled="!compact"><aside v-if="membersOpen" class="mc-roster">
        <header><h2>{{ copy.online }} <small v-if="members.length">{{ members.length }}</small></h2>
          <TsButton variant="icon" class="mc-icon" type="button" data-modal-close :aria-label="copy.close" @click="closeChannelMenu"><TsIcon name="x" :size="18"/></TsButton></header>
        <div class="mc-roster-scroll">
          <button data-ui-part="tool" type="button" class="mc-assistant" :title="copy.ask" @click="callYachiyo">
            <img :src="portrait" alt="" width="36" height="36"><span><strong>{{ copy.yachiyo }}</strong><small>{{ copy.ai }} · {{ copy.free }}</small></span><TsIcon name="sparkles" :size="16"/>
          </button>
          <h3 v-if="members.length" class="mc-label">{{ members.length }} {{ copy.here }}</h3>
          <p v-if="!members.length">{{ copy.noMembers }}</p>
          <div v-for="member in members" :key="member.id" class="mc-member">
            <span class="mc-avatar">
              <img v-if="avatars.get(member.id)" :src="avatars.get(member.id)" alt="" loading="lazy" decoding="async">
              <template v-else>{{ [...(member.name || '?')][0] }}</template>
            </span>
            <span>{{ member.name }}<small v-if="member.id === user?.id">{{ $ui('我') }}</small></span>
          </div>
        </div>
      </aside></MenuTransition>
    </Teleport>
    <MobileSheet :open="sheet==='manage' || sheet==='actions'" :title="sheet==='manage'?copy.manage:copy.actions" :close-label="copy.close" @close="sheet=''">
      <div class="mc-sheet">
        <template v-if="sheet==='actions'&&action"><p>{{ speaker(action) }} · {{ action.content.slice(0,96) }}</p>
          <TsButton variant="secondary" @click="chooseReply(action)">{{ copy.reply }}</TsButton><TsButton variant="secondary" v-if="action.userId===user?.id||moderator" @click="command(action,'remove')">{{ copy.withdraw }}</TsButton><TsButton variant="secondary" v-if="action.userId!==user?.id" @click="command(action,'report')">{{ copy.report }}</TsButton></template>
        <template v-if="sheet==='manage'"><p>{{ copy.active }} · {{ activeToday }}</p><p v-if="!reports.length">{{ copy.noReports }}</p><div v-for="m in reports" :key="m.id"><strong>{{ speaker(m) }} · {{ m.reports }}</strong><p>{{ m.content }}</p>
          <TsButton variant="secondary" @click="command(m,'dismiss')">{{ copy.dismiss }}</TsButton><TsButton variant="secondary" @click="command(m,'remove')">{{ copy.withdraw }}</TsButton><TsButton variant="secondary" v-if="m.userId" @click="command(m,'mute')">{{ copy.mute }}</TsButton></div></template>
      </div>
    </MobileSheet>
  </main>
</template>
