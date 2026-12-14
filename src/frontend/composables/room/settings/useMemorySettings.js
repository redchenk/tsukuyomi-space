import { withRequestTimeout } from '../../../utils/requestTimeout.mjs';
import { readJson } from '../../../services/room/roomStorage';
import { memorySearchOptions } from '../../../services/room/roomMemoryRequest.mjs';
import { uiText } from '../../../i18n/runtime';
import memoryRetrieval from '../../../../../shared/room-memory-retrieval.cjs';
import { computed, nextTick, onBeforeUnmount, reactive, ref } from 'vue';
import { authFetch, authHeaders, getSession, noStoreUrl, parseResponse } from '../../../api/client';
import { publishLocalRoomMemoryUpdate, startRoomMemorySync } from '../../../services/room/roomMemorySync';
import { accountLocalMemoryKey, guestMemoryFingerprint, memoryImportBatches, readMemorySource, writeMemorySource } from '../../../services/room/roomMemorySource.mjs';
import { copyGuestMemoriesToAccount, readLocalMemoryRecords } from '../../../services/room/roomLocalMemory';

export function useMemorySettings({ showToast, persistSettings, rememberSaved }) {
  const MEMORY_DB_NAME = 'tsukuyomi-room-memory';
  const { DEFAULT_MEMORY_RETRIEVAL_LIMIT, MAX_MEMORY_RETRIEVAL_LIMIT, normalizeMemoryRetrievalLimit } = memoryRetrieval;
  const MEMORY_STORE = 'memories';
  const ROOM_MEMORY_UPDATED_KEY = 'roomMemoryLastUpdatedAt';
  let stopRoomMemorySync = () => {};
  let memoryRefreshTimer = 0;
  const memoryCount = ref(0);
  const memoryList = ref([]);
  const memoryLoading = ref(false);
  const memoryError = ref('');
  const memoryFilteredTotal = ref(0);
  const memoryHasMore = ref(false);
  const memoryContentLimit = ref(12000);
  const MEMORY_PAGE_SIZE = 80;
  let memoryListRequestId = 0;
  let memoryEditRequestId = 0;
  let memoryCountRequestId = 0;
  const relationshipLoading = ref(false);
  const relationshipError = ref('');
  let memoryChoiceRequestId = 0;
  let memoryImportController = null;
  let memoryPageDisposed = false;
  const memoryVector = reactive({ backend: '', enabled: false, pending: 0, failed: 0, embedding: '', local: null });
  const storedUser = ref(readStoredUser());
  const memorySourceMode = ref(readMemorySource(storedUser.value?.id || '').mode);
  const memoryChoice = reactive({ visible: false, loading: false, pending: false, guestRows: [], localCount: 0, cloudCount: null, fingerprint: '', error: '', progress: '' });
  const memory = reactive({ enabled: true, retrievalLimit: DEFAULT_MEMORY_RETRIEVAL_LIMIT, query: '', type: '', editing: null, expanded: {}, managerOpen: false });
  const memoryEditor = ref(null);
  const memorySummaryInput = ref(null);
  const memoryEditingOriginal = ref('');
  const memorySavePending = ref(false);
  const memorySaveError = ref('');

  function memoryEditSnapshot(value) {
    if (!value) return '';
    return JSON.stringify({
      id: value.id,
      type: value.type,
      summary: value.summary,
      content: value.content,
      importance: Number(value.importance),
      confidence: Number(value.confidence),
      tags: value.tags
    });
  }
  const hasMemoryDraft = computed(() => Boolean(memory.editing && memoryEditSnapshot(memory.editing) !== memoryEditingOriginal.value));
  const roomUser = computed(() => storedUser.value);
  const visitorKey = computed(() => {
    if (roomUser.value?.id) return memorySourceMode.value === 'local' ? accountLocalMemoryKey(roomUser.value.id) : `user:${roomUser.value.id}`;
    let id = localStorage.getItem('roomMemoryGuestId');
    if (!id) {
      id = `guest-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem('roomMemoryGuestId', id);
    }
    return `guest:${id}`;
  });
  const canUseServerMemory = computed(() => Boolean(roomUser.value?.id) && memorySourceMode.value === 'cloud');
  const memoryModeLabel = computed(() => canUseServerMemory.value ? '服务端私有记忆' : '本地浏览器记忆');
  const memoryVectorLabel = computed(() => {
    if (!canUseServerMemory.value) return '本地记忆';
    if (memoryVector.local) return `${memoryVector.local.ready ? '本地语义向量' : '语义服务暂不可用 · 原文检索兜底'} · ${memoryVector.local.indexed} 条已索引${memoryVector.pending ? ` · ${memoryVector.pending} 条待处理` : ''}`;
    if (memoryVector.mem0?.enabled) return memoryVector.mem0.lastError ? 'Mem0 暂不可用 · 本地检索兜底' : 'Mem0 本机持久化检索';
    if (!memoryVector.enabled) return 'SQLite 向量检索';
    if (memoryVector.failed) return `Milvus ${memoryVector.failed} 条同步失败`;
    if (memoryVector.pending) return `Milvus ${memoryVector.pending} 条待同步`;
    return 'Milvus 已同步';
  });
  const memoryLocationText = computed(() => canUseServerMemory.value
    ? '记忆保存在当前账号中，并用于后续对话。登录前的本地记忆只有选择合并后才会上传。'
    : roomUser.value?.id ? '当前使用此账号在本浏览器的本地记忆，不上传新记忆；已有云端记忆继续保留。'
      : '当前为访客，记忆仅保存在这台设备的当前浏览器中。');
  const memoryTypeOptions = [
    { value: '', label: '全部类型' },
    { value: 'profile', label: '用户画像' },
    { value: 'preference', label: '偏好规则' },
    { value: 'project', label: '项目记忆' },
    { value: 'episodic', label: '事件记忆' },
    { value: 'semantic', label: '语义记忆' },
    { value: 'conversation', label: '对话片段' }
  ];
  function readStoredUser() {
    return getSession()?.user || null;
  }

  function memoryAuthHeaders(extra = {}) {
    return authHeaders({ Accept: 'application/json', ...extra });
  }

  function memoryTypeLabel(type) {
    return memoryTypeOptions.find((item) => item.value === type)?.label || type || uiText('未分类');
  }

  function refreshMemoryState() {
    storedUser.value = readStoredUser();
    memorySourceMode.value = readMemorySource(storedUser.value?.id || '').mode;
    loadMemoryCount();
    if (memory.managerOpen) loadVisibleMemories();
  }

  function memoryIdentity() {
    const id = String(getSession()?.user?.id || '');
    return `${id}|${readMemorySource(id).mode}`;
  }

  function requireMemoryIdentity(identity) {
    if (memoryPageDisposed || identity !== memoryIdentity()) throw new Error('登录身份或记忆来源已变化，请重新操作');
  }

  function requireDisplayedMemoryIdentity(identity) {
    requireMemoryIdentity(identity);
    if (identity !== `${String(roomUser.value?.id || '')}|${memorySourceMode.value}`) {
      throw new Error('登录身份或记忆来源已变化，请刷新后重新操作');
    }
  }

  function resetMemoryIdentity() {
    memoryListRequestId += 1;
    memoryEditRequestId += 1;
    memoryCountRequestId += 1;
    memoryChoiceRequestId += 1;
    memoryImportController?.abort();
    memoryList.value = [];
    memoryCount.value = 0;
    memoryLoading.value = false;
    memory.expanded = {};
    cancelMemoryEdit();
    memoryChoice.visible = false;
    memoryChoice.error = '';
    refreshMemoryState();
    void refreshMemoryChoice();
  }

  async function refreshMemoryChoice(force = false) {
    const accountId = String(getSession()?.user?.id || '');
    if (!accountId || memoryPageDisposed) { memoryChoice.visible = false; return; }
    const requestId = ++memoryChoiceRequestId;
    let localLoaded = false;
    memoryChoice.loading = true;
    try {
      const guestId = localStorage.getItem('roomMemoryGuestId');
      const [guestRows, localRows] = await Promise.all([
        readLocalMemoryRecords(guestId ? `guest:${guestId}` : ''),
        readLocalMemoryRecords(accountLocalMemoryKey(accountId))
      ]);
      const fingerprint = await guestMemoryFingerprint(guestRows);
      if (requestId !== memoryChoiceRequestId || String(getSession()?.user?.id || '') !== accountId || memoryPageDisposed) return;
      Object.assign(memoryChoice, { guestRows, localCount: localRows.length, fingerprint, error: '' });
      localLoaded = true;
      memoryChoice.visible = force || Boolean(guestRows.length && readMemorySource(accountId).fingerprint !== fingerprint);
      memoryChoice.loading = false;
      if (!memoryChoice.visible) return;
      const { response, result } = await withRequestTimeout(async signal => {
        const response = await authFetch(noStoreUrl('/api/room/memory/status'), { headers: memoryAuthHeaders(), cache: 'no-store', signal });
        return { response, result: await parseResponse(response) };
      }, { timeoutMs: 8000 });
      if (requestId !== memoryChoiceRequestId || String(getSession()?.user?.id || '') !== accountId || memoryPageDisposed) return;
      memoryChoice.cloudCount = response.ok && result.success ? Number(result.data?.count || 0) : null;
      if (response.ok && result.success) memoryContentLimit.value = Number(result.data?.maxContentLength) || 12000;
    } catch (error) {
      if (!localLoaded && requestId === memoryChoiceRequestId && !memoryPageDisposed) {
        memoryChoice.visible = true;
        memoryChoice.error = `读取记忆状态失败：${error.message}。原数据仍保留，请重试。`;
      }
    } finally {
      if (requestId === memoryChoiceRequestId) memoryChoice.loading = false;
    }
  }

  async function chooseMemorySource(choice) {
    if (memoryChoice.pending || memorySavePending.value) return;
    if (hasMemoryDraft.value) { memoryChoice.error = '请先保存或取消正在编辑的记忆，再切换来源。'; return; }
    const accountId = String(getSession()?.user?.id || '');
    if (!accountId) return;
    const identity = memoryIdentity();
    memoryChoice.pending = true;
    memoryChoice.error = '';
    memoryChoice.progress = '';
    try {
      requireDisplayedMemoryIdentity(identity);
      const guestId = localStorage.getItem('roomMemoryGuestId');
      const guestRows = await readLocalMemoryRecords(guestId ? `guest:${guestId}` : '');
      const fingerprint = await guestMemoryFingerprint(guestRows);
      requireMemoryIdentity(identity);
      if (choice === 'local') {
        await copyGuestMemoriesToAccount(accountId, guestRows);
      } else if (choice === 'merge') {
        const localRows = await readLocalMemoryRecords(accountLocalMemoryKey(accountId));
        requireMemoryIdentity(identity);
        // Account-local edited copies take precedence over their guest originals.
        const copiedGuestIds = new Set(localRows.map(row => row.id.startsWith(`user-local:${accountId}:import:`) ? row.id.slice(`user-local:${accountId}:import:`.length) : ''));
        const rows = [...guestRows.filter(row => !copiedGuestIds.has(row.id)), ...localRows];
        const batches = memoryImportBatches(rows, memoryContentLimit.value);
        for (let index = 0; index < batches.length; index++) {
          requireMemoryIdentity(identity);
          memoryChoice.progress = `正在合并第 ${index + 1} / ${batches.length} 批记忆…`;
          memoryImportController = new AbortController();
          const timer = setTimeout(() => memoryImportController?.abort(), 20000);
          try {
            const response = await authFetch('/api/room/memory/import', { method: 'POST',
              headers: memoryAuthHeaders({ 'Content-Type': 'application/json' }), signal: memoryImportController.signal,
              body: JSON.stringify({ expectedUserId: accountId, records: batches[index] }) });
            const result = await parseResponse(response);
            requireMemoryIdentity(identity);
            if (!response.ok || !result.success) throw new Error(result.message || `HTTP ${response.status}`);
          } finally { clearTimeout(timer); memoryImportController = null; }
        }
      }
      requireMemoryIdentity(identity);
      writeMemorySource(accountId, { mode: choice === 'local' ? 'local' : 'cloud', fingerprint });
      memoryChoiceRequestId += 1;
      memorySourceMode.value = choice === 'local' ? 'local' : 'cloud';
      memoryChoice.visible = false;
      cancelMemoryEdit();
      memory.expanded = {};
      memoryListRequestId += 1;
      memoryList.value = [];
      memoryChoice.progress = '';
      window.dispatchEvent(new CustomEvent('tsukuyomi:room-memory-source-updated'));
      publishLocalRoomMemoryUpdate(null, 'source-changed');
      // The selection is already committed. A slow status/list refresh must not
      // keep the chooser busy or prevent returning to the room.
      refreshMemoryState();
      showToast(choice === 'local' ? '已使用当前浏览器的本地记忆，云端记忆保留' : choice === 'merge' ? '本地记忆已合并至当前账号，可跨设备使用' : '已使用云端记忆，本地原件仍保留');
    } catch (error) {
      if (String(getSession()?.user?.id || '') === accountId && !memoryPageDisposed) {
        memoryChoice.error = error.name === 'AbortError' ? '合并请求超时或已中止，请重试。本地原件保留，已成功的批次不会重复导入。'
          : `操作未完成：${error.message}。本地原件保留，重试不会重复导入已成功的批次。`;
      }
    } finally { memoryChoice.pending = false; memoryChoice.progress = ''; }
  }

  function onRoomMemoryUpdated(event) {
    if (memory.enabled === false) return;
    const action = String(event?.detail?.action || '');
    const memoryIds = Array.isArray(event?.detail?.memoryIds) ? event.detail.memoryIds.map(String) : [];
    const editingId = String(memory.editing?.id || '');
    if (editingId && (action === 'cleared' || (action === 'deleted' && memoryIds.includes(editingId)))) {
      memoryEditRequestId += 1;
      memory.editing = null;
      memoryEditingOriginal.value = '';
      memorySaveError.value = '';
      memory.expanded[editingId] = false;
    }
    clearTimeout(memoryRefreshTimer);
    memoryRefreshTimer = setTimeout(refreshMemoryState, 80);
  }

  function openMemoryDb() {
    if (!('indexedDB' in window)) return Promise.resolve(null);
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(MEMORY_DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        const store = db.objectStoreNames.contains(MEMORY_STORE)
          ? request.transaction.objectStore(MEMORY_STORE)
          : db.createObjectStore(MEMORY_STORE, { keyPath: 'id' });
        if (!store.indexNames.contains('userKey')) store.createIndex('userKey', 'userKey', { unique: false });
        if (!store.indexNames.contains('createdAt')) store.createIndex('createdAt', 'createdAt', { unique: false });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('IndexedDB open failed'));
    });
  }

  function requestToPromise(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('IndexedDB request failed'));
    });
  }

  function txToPromise(tx) {
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
    });
  }

  async function loadMemoryCount() {
    const requestId = ++memoryCountRequestId, identity = memoryIdentity();
    relationshipError.value = '';
    let db;
    try {
      if (canUseServerMemory.value) {
        const response = await authFetch(noStoreUrl('/api/room/memory/status'), {
          headers: memoryAuthHeaders(),
          cache: 'no-store'
        });
        const result = await parseResponse(response);
        if (!response.ok || !result.success) throw new Error(result.message || `HTTP ${response.status}`);
        requireMemoryIdentity(identity);
        if (requestId !== memoryCountRequestId) return;
        memoryCount.value = result.data?.count || 0;
        memoryContentLimit.value = Number(result.data?.maxContentLength) || 12000;
        memoryVector.backend = result.data?.vectorStore?.backend || '';
        memoryVector.enabled = Boolean(result.data?.vectorStore?.enabled);
        memoryVector.pending = Number(result.data?.vectorSync?.pending || 0);
        memoryVector.failed = Number(result.data?.vectorSync?.failed || 0);
        memoryVector.embedding = result.data?.embedding?.activeModel || '';
        memoryVector.mem0 = result.data?.mem0 || null;
        memoryVector.local = result.data?.localIntelligence || null;
        return;
      }
      Object.assign(memoryVector, { backend: '', enabled: false, pending: 0, failed: 0, embedding: '', mem0: null, local: null });
      db = await openMemoryDb();
      if (!db) return;
      requireMemoryIdentity(identity);
      const tx = db.transaction(MEMORY_STORE, 'readonly');
      const index = tx.objectStore(MEMORY_STORE).index('userKey');
      const records = await requestToPromise(index.getAll(IDBKeyRange.only(visitorKey.value)));
      requireMemoryIdentity(identity);
      if (requestId !== memoryCountRequestId) return;
      memoryCount.value = records.length;
    } catch (_) {
      if (requestId === memoryCountRequestId && identity === memoryIdentity()) memoryCount.value = 0;
    } finally { db?.close(); }
  }

  async function loadOlderRelationship() {
    const identity = memoryIdentity(), revision = memoryCountRequestId;
    const current = memoryVector.local?.relationship, cursor = current?.nextCursor;
    if (!cursor || relationshipLoading.value) return;
    relationshipLoading.value = true;
    relationshipError.value = '';
    try {
      const response = await authFetch(noStoreUrl(`/api/room/relationship?before=${encodeURIComponent(cursor)}`), { headers: memoryAuthHeaders(), cache: 'no-store' });
      const result = await parseResponse(response);
      requireMemoryIdentity(identity);
      if (revision !== memoryCountRequestId) return;
      if (!response.ok || !result.success) throw new Error(result.message || `HTTP ${response.status}`);
      // Refresh when an edit/retry changed the ledger while paging, so the
      // displayed cumulative values all belong to the same score snapshot.
      if (result.data.ledgerRevision !== current.ledgerRevision || result.data.totalDelta !== current.totalDelta || result.data.totalRecords !== current.totalRecords) {
        await loadMemoryCount();
        relationshipError.value = '互动记录已更新，请重新查看。';
        return;
      }
      const ids = new Set(current.records.map(record => record.turnId));
      current.records.push(...result.data.records.filter(record => !ids.has(record.turnId)));
      current.nextCursor = result.data.nextCursor;
    } catch (error) {
      if (identity === memoryIdentity() && revision === memoryCountRequestId) relationshipError.value = error.message;
    } finally { relationshipLoading.value = false; }
  }

  async function retryLocalMemory() {
    const identity = memoryIdentity();
    if (!canUseServerMemory.value) return;
    try {
      const response = await authFetch('/api/room/memory/local/retry', { method: 'POST', headers: memoryAuthHeaders() });
      const result = await parseResponse(response);
      requireMemoryIdentity(identity);
      if (!response.ok || !result.success) throw new Error(result.message || '重试失败');
      await loadMemoryCount();
      showToast('已将失败任务重新加入后台队列');
    } catch { showToast('暂时无法重新处理，请稍后再试', 'error'); }
  }

  async function loadServerMemories({ append = false } = {}) {
    storedUser.value = readStoredUser();
    if (!canUseServerMemory.value) {
      memoryList.value = [];
      return;
    }
    if (append && (memoryLoading.value || !memoryHasMore.value)) return;
    const requestId = ++memoryListRequestId;
    const identity = memoryIdentity();
    memoryLoading.value = true;
    memoryError.value = '';
    try {
      const params = new URLSearchParams({
        view: 'manage',
        limit: String(MEMORY_PAGE_SIZE),
        offset: String(append ? memoryList.value.length : 0)
      });
      if (memory.query.trim()) params.set('q', memory.query.trim());
      if (memory.type) params.set('type', memory.type);
      const response = await authFetch('/api/room/memory/search', memorySearchOptions(params));
      const result = await parseResponse(response);
      if (!response.ok || !result.success) throw new Error(result.message || `HTTP ${response.status}`);
      if (requestId !== memoryListRequestId || identity !== memoryIdentity()) return;
      const page = Array.isArray(result.data?.items) ? result.data.items : [];
      memoryList.value = append ? [...memoryList.value, ...page] : page;
      memoryFilteredTotal.value = Number(result.data?.total) || 0;
      memoryHasMore.value = Boolean(result.data?.hasMore);
    } catch (error) {
      if (requestId !== memoryListRequestId) return;
      if (!append) {
        memoryList.value = [];
        memoryFilteredTotal.value = 0;
        memoryHasMore.value = false;
      }
      memoryError.value = error.message || '读取记忆失败';
      showToast(`读取记忆失败：${error.message}`, 'error');
    } finally {
      if (requestId === memoryListRequestId) memoryLoading.value = false;
    }
  }

  async function loadLocalMemories({ append = false } = {}) {
    if (append && (memoryLoading.value || !memoryHasMore.value)) return;
    const requestId = ++memoryListRequestId;
    const identity = memoryIdentity(), userKey = visitorKey.value;
    let db;
    memoryLoading.value = true;
    memoryError.value = '';
    try {
      db = await openMemoryDb();
      if (!db) {
        memoryList.value = [];
        memoryCount.value = 0;
        memoryFilteredTotal.value = 0;
        memoryHasMore.value = false;
        return;
      }
      const tx = db.transaction(MEMORY_STORE, 'readonly');
      const index = tx.objectStore(MEMORY_STORE).index('userKey');
      requireMemoryIdentity(identity);
      const records = await requestToPromise(index.getAll(IDBKeyRange.only(userKey)));
      const query = memory.query.trim().toLowerCase();
      const type = memory.type.trim();
      const filtered = records
        .filter((item) => !type || item.type === type)
        .filter((item) => {
          if (!query) return true;
          return `${item.summary || ''}\n${item.content || ''}\n${item.visitorName || ''}`.toLowerCase().includes(query);
        })
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
      if (requestId !== memoryListRequestId || identity !== memoryIdentity()) return;
      const offset = append ? memoryList.value.length : 0;
      const page = filtered.slice(offset, offset + MEMORY_PAGE_SIZE)
        .map((item) => ({
          ...item,
          type: item.type || 'conversation',
          importance: Number(item.importance ?? 0.5),
          confidence: Number(item.confidence ?? 0.8),
          tags: Array.isArray(item.tags) ? item.tags : []
        }));
      memoryList.value = append ? [...memoryList.value, ...page] : page;
      memoryCount.value = records.length;
      memoryFilteredTotal.value = filtered.length;
      memoryHasMore.value = offset + page.length < filtered.length;
    } catch (error) {
      if (requestId !== memoryListRequestId) return;
      if (!append) {
        memoryList.value = [];
        memoryFilteredTotal.value = 0;
        memoryHasMore.value = false;
      }
      memoryError.value = error.message || '读取本地记忆失败';
      showToast(`读取本地记忆失败：${error.message}`, 'error');
    } finally {
      db?.close();
      if (requestId === memoryListRequestId) memoryLoading.value = false;
    }
  }

  async function loadVisibleMemories(options = {}) {
    storedUser.value = readStoredUser();
    if (canUseServerMemory.value) return loadServerMemories(options);
    return loadLocalMemories(options);
  }

  function loadMoreMemories() {
    return loadVisibleMemories({ append: true });
  }

  function saveMemory() {
    memory.retrievalLimit = normalizeMemoryRetrievalLimit(memory.retrievalLimit);
    if (!persistSettings('roomMemorySettings', { enabled: Boolean(memory.enabled), retrievalLimit: memory.retrievalLimit }, '记忆设置')) return false;
    rememberSaved('memory');
    loadMemoryCount();
    showToast(memory.enabled ? '长期记忆已开启' : '长期记忆已关闭');
    return true;
  }

  async function syncMemoryVectors() {
    if (!canUseServerMemory.value) {
      showToast('登录后才能同步账号私有向量记忆', 'error');
      return;
    }
    try {
      const response = await authFetch('/api/room/memory/vector-sync', {
        method: 'POST',
        headers: memoryAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ limit: 500 })
      });
      const result = await parseResponse(response);
      if (!response.ok || !result.success) throw new Error(result.message || `HTTP ${response.status}`);
      await loadMemoryCount();
      showToast(result.message || '向量记忆已同步');
    } catch (error) {
      showToast(`向量同步失败：${error.message}`, 'error');
    }
  }

  async function openMemoryItem(item) {
    const identity = memoryIdentity();
    try {
      requireDisplayedMemoryIdentity(identity);
      const detail = item.content || !canUseServerMemory.value ? item : await fetchMemoryDetail(item.id);
      requireMemoryIdentity(identity);
      memory.expanded[item.id] = true;
      const index = memoryList.value.findIndex((entry) => entry.id === item.id);
      if (index >= 0) memoryList.value[index] = { ...memoryList.value[index], ...detail };
      return detail;
    } catch (error) {
      showToast(`读取原文失败：${error.message}`, 'error');
      return null;
    }
  }

  async function fetchMemoryDetail(id) {
    const response = await authFetch(noStoreUrl(`/api/room/memory/${encodeURIComponent(id)}`), {
      headers: memoryAuthHeaders(),
      cache: 'no-store'
    });
    const result = await parseResponse(response);
    if (!response.ok || !result.success) throw new Error(result.message || `HTTP ${response.status}`);
    return result.data;
  }

  async function editMemory(item) {
    if (memorySavePending.value || memoryChoice.pending) return;
    if (hasMemoryDraft.value && memory.editing?.id !== item.id
      && !window.confirm('当前记忆尚未保存，切换会丢失修改。确定继续吗？')) return;
    const requestId = ++memoryEditRequestId;
    const detail = await openMemoryItem(item);
    if (!detail || requestId !== memoryEditRequestId) return;
    memory.editing = {
      id: detail.id,
      type: detail.type || 'conversation',
      summary: detail.summary || '',
      content: detail.content || '',
      importance: Number(detail.importance ?? 0.5),
      confidence: Number(detail.confidence ?? 0.8),
      tags: (detail.tags || []).join(', ')
    };
    memoryEditingOriginal.value = memoryEditSnapshot(memory.editing);
    memorySaveError.value = '';
    await nextTick();
    memoryEditor.value?.scrollIntoView({
      behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'center'
    });
    memorySummaryInput.value?.focus({ preventScroll: true });
  }

  async function toggleMemoryContent(item) {
    if (memory.expanded[item.id]) {
      memory.expanded[item.id] = false;
      return;
    }
    await openMemoryItem(item);
  }

  function cancelMemoryEdit() {
    memoryEditRequestId += 1;
    memory.editing = null;
    memoryEditingOriginal.value = '';
    memorySaveError.value = '';
  }

  async function saveMemoryEdit() {
    if (!memory.editing || memorySavePending.value || memoryChoice.pending) return false;
    memorySaveError.value = '';
    const identity = memoryIdentity(), userKey = visitorKey.value;
    const requestId = memoryEditRequestId;
    const draft = {
      id: memory.editing.id,
      type: memory.editing.type,
      summary: String(memory.editing.summary ?? ''),
      content: String(memory.editing.content ?? ''),
      importance: Number(memory.editing.importance),
      confidence: Number(memory.editing.confidence),
      tags: String(memory.editing.tags || '').split(',').map((item) => item.trim()).filter(Boolean)
    };
    try {
      requireDisplayedMemoryIdentity(identity);
      if ([memory.editing.importance, memory.editing.confidence].some(value => value === '' || value == null)
        || ![draft.importance, draft.confidence].every(value => Number.isFinite(value) && value >= 0 && value <= 1)) {
        throw new Error('重要度和置信度请填写 0 到 1 的数值');
      }
      if (!draft.summary.trim() || !draft.content.trim()) throw new Error('记忆摘要和内容不能为空');
      if (draft.summary.length > 800) throw new Error('记忆摘要不能超过 800 字');
      if (canUseServerMemory.value && draft.content.length > memoryContentLimit.value) {
        throw new Error(`单条记忆内容不能超过 ${memoryContentLimit.value} 字，原记录未修改`);
      }
      memorySavePending.value = true;
      if (!canUseServerMemory.value) {
        const db = await openMemoryDb();
        if (!db) throw new Error('IndexedDB 不可用');
        try {
        requireMemoryIdentity(identity);
        const existing = await requestToPromise(db.transaction(MEMORY_STORE, 'readonly').objectStore(MEMORY_STORE).get(draft.id));
        requireMemoryIdentity(identity);
        if (!existing || existing.userKey !== userKey) throw new Error('记忆不存在');
        const tx = db.transaction(MEMORY_STORE, 'readwrite');
        tx.objectStore(MEMORY_STORE).put({
          ...existing,
          ...draft,
          manuallyEdited: true,
          updatedAt: new Date().toISOString()
        });
        await txToPromise(tx);
        requireMemoryIdentity(identity);
        if (requestId !== memoryEditRequestId) return false;
        memory.editing = null;
        memoryEditingOriginal.value = '';
        memory.expanded[draft.id] = false;
        publishLocalRoomMemoryUpdate({ id: draft.id });
        await loadLocalMemories();
        showToast('本地记忆已更新');
        return true;
        } finally { db.close(); }
      }
      const response = await authFetch(`/api/room/memory/${encodeURIComponent(draft.id)}`, {
        method: 'PUT',
        headers: memoryAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(draft)
      });
      const result = await parseResponse(response);
      requireMemoryIdentity(identity);
      if (requestId !== memoryEditRequestId) return false;
      if (!response.ok || !result.success) throw new Error(result.message || `HTTP ${response.status}`);
      memory.editing = null;
      memoryEditingOriginal.value = '';
      memory.expanded[draft.id] = false;
      await loadVisibleMemories();
      showToast('记忆已更新');
      return true;
    } catch (error) {
      memorySaveError.value = error.message || '请稍后重试';
      showToast(`保存失败：${error.message}`, 'error');
      return false;
    } finally {
      memorySavePending.value = false;
    }
  }

  async function deleteMemoryItem(item) {
    if (memoryChoice.pending || memorySavePending.value) return;
    if (!confirm('确定删除这条长期记忆吗？')) return;
    const identity = memoryIdentity(), userKey = visitorKey.value;
    try {
      requireDisplayedMemoryIdentity(identity);
      if (!canUseServerMemory.value) {
        const db = await openMemoryDb();
        if (!db) throw new Error('IndexedDB 不可用');
        try {
        requireMemoryIdentity(identity);
        const tx = db.transaction(MEMORY_STORE, 'readwrite');
        const store = tx.objectStore(MEMORY_STORE), request = store.get(item.id);
        request.onsuccess = () => {
          if (identity !== memoryIdentity() || request.result?.userKey !== userKey) { tx.abort(); return; }
          store.delete(item.id);
        };
        await txToPromise(tx);
        requireMemoryIdentity(identity);
        publishLocalRoomMemoryUpdate(item, 'deleted');
        showToast('本地记忆已删除');
        await loadLocalMemories();
        return;
        } finally { db.close(); }
      }
      const response = await authFetch(`/api/room/memory/${encodeURIComponent(item.id)}`, {
        method: 'DELETE',
        headers: memoryAuthHeaders()
      });
      const result = await parseResponse(response);
      requireMemoryIdentity(identity);
      if (!response.ok || !result.success) throw new Error(result.message || `HTTP ${response.status}`);
      showToast('记忆已删除');
      await loadMemoryCount();
      await loadVisibleMemories();
    } catch (error) {
      showToast(`删除失败：${error.message}`, 'error');
    }
  }

  async function clearMemory() {
    if (memoryChoice.pending || memorySavePending.value) return;
    const identity = memoryIdentity(), userKey = visitorKey.value;
    try {
      requireDisplayedMemoryIdentity(identity);
      if (canUseServerMemory.value) {
        const response = await authFetch(`/api/room/memory?expectedUserId=${encodeURIComponent(roomUser.value.id)}`, {
          method: 'DELETE',
          headers: memoryAuthHeaders()
        });
        const result = await parseResponse(response);
        requireMemoryIdentity(identity);
        if (!response.ok || !result.success) throw new Error(result.message || `HTTP ${response.status}`);
        memoryCount.value = 0;
        memoryList.value = [];
        memoryEditRequestId += 1;
        memory.editing = null;
        memoryEditingOriginal.value = '';
        memorySaveError.value = '';
        memory.expanded = {};
        showToast(`已清空 ${result.data?.count || 0} 条服务端记忆`);
        return;
      }
      const db = await openMemoryDb();
      if (!db) return;
      try {
      requireMemoryIdentity(identity);
      const tx = db.transaction(MEMORY_STORE, 'readwrite');
      const index = tx.objectStore(MEMORY_STORE).index('userKey');
      const records = await requestToPromise(index.getAll(IDBKeyRange.only(userKey)));
      if (identity !== memoryIdentity()) { tx.abort(); throw new Error('登录身份或记忆来源已变化'); }
      records.forEach((record) => tx.objectStore(MEMORY_STORE).delete(record.id));
      await txToPromise(tx);
      requireMemoryIdentity(identity);
      memoryCount.value = 0;
      memoryList.value = [];
      memoryEditRequestId += 1;
      memory.editing = null;
      memoryEditingOriginal.value = '';
      memorySaveError.value = '';
      memory.expanded = {};
      publishLocalRoomMemoryUpdate(null, 'cleared');
      showToast(`已清空 ${records.length} 条本地记忆`);
      } finally { db.close(); }
    } catch (error) {
      showToast(`清空失败：${error.message}`, 'error');
    }
  }

  function restore() {
    storedUser.value = readStoredUser();
    Object.assign(memory, { enabled: true, retrievalLimit: DEFAULT_MEMORY_RETRIEVAL_LIMIT, ...readJson('roomMemorySettings', {}) });
    memory.retrievalLimit = normalizeMemoryRetrievalLimit(memory.retrievalLimit);
  }

  function start() {
    stopRoomMemorySync = startRoomMemorySync();
    void refreshMemoryChoice();
    window.addEventListener('tsukuyomi:room-memory-updated', onRoomMemoryUpdated);
  }

  onBeforeUnmount(() => {
    memoryPageDisposed = true;
    memoryImportController?.abort();
    stopRoomMemorySync();
    window.removeEventListener('tsukuyomi:room-memory-updated', onRoomMemoryUpdated);
    clearTimeout(memoryRefreshTimer);
  });

  return {
    memory, memoryChoice, memoryModeLabel, memoryLocationText, memorySourceMode, canUseServerMemory,
    memorySavePending, hasMemoryDraft, roomUser, refreshMemoryChoice, chooseMemorySource,
    cancelMemoryEdit, saveMemoryEdit, loadVisibleMemories, saveMemory, onRoomMemoryUpdated,
    ROOM_MEMORY_UPDATED_KEY, resetMemoryIdentity, loadMemoryCount, storedUser, restore, start,
    panel: {
      memory, MAX_MEMORY_RETRIEVAL_LIMIT, roomUser, memoryModeLabel, memoryLocationText, memoryCount,
      memoryVector, memoryVectorLabel, relationshipError, relationshipLoading, loadOlderRelationship,
      loadMemoryCount, retryLocalMemory, memoryLoading, memoryTypeOptions, loadVisibleMemories,
      memorySavePending, saveMemoryEdit, canUseServerMemory, memoryContentLimit, memorySaveError,
      cancelMemoryEdit, memoryList, memoryError, memoryTypeLabel, toggleMemoryContent, editMemory,
      deleteMemoryItem, memoryFilteredTotal, memoryHasMore, loadMoreMemories, syncMemoryVectors,
      clearMemory, memoryEditor, memorySummaryInput
    }
  };
}
