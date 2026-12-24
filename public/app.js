import { parseAmount, formatMoney, calculateLedger } from './split.js';
import { captureExpenseDrafts, inspectDraft, reconcileDrafts, gatheringKey } from './draft-sync.js';
import { CONTENT_TEXT_FIELDS, DEFAULT_CONTENT, isContentImageSource } from './content.js';

const $ = id => document.getElementById(id);
const paths = {
  plus:'<path d="M12 5v14M5 12h14"/>',
  copy:'<rect x="8" y="8" width="13" height="13" rx="3"/><path d="M15 5V3H5a2 2 0 0 0-2 2v10h2"/>',
  search:'<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>',
  pencil:'<path d="m15 5 4 4M4 16l-1 5 5-1L21 7l-4-4Z"/>',
  bowl:'<path d="M3 12h18a9 9 0 0 1-18 0Zm5 9h8M5 12q2-8 10-4 4 0 4 4M12 7l6-5m-2 6 6-3"/>',
  grid:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  shield:'<path d="M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  history:'<path d="M3 11a9 9 0 1 1 2.7 7M3 4v7h7"/><path d="M12 7v5l3 2"/>',
  chevron:'<path d="m6 9 6 6 6-6"/>',
  lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/><path d="M12 14v3"/>',
  people:'<circle cx="9" cy="7" r="3"/><path d="M3 20v-3a6 6 0 0 1 12 0v3M16 4a3 3 0 0 1 0 6M21 20v-3a6 6 0 0 0-4-5.65"/>',
  receipt:'<path d="M5 3v18l3-2 4 2 4-2 3 2V3l-3 2-4-2-4 2z"/><path d="M9 9h6M9 13h6"/>',
  check:'<path d="m5 12 4 4L19 6"/>',
  close:'<path d="m6 6 12 12M6 18 18 6"/>',
  arrow:'<path d="M6 18 18 6M7 6h11v11"/>',
  dinner:'<path d="M4 3v6a3 3 0 0 0 6 0V3M7 3v18M20 21V3c-4 2-5 5-5 9h5"/>',
  drink:'<path d="M7 3h10l1 6a6 6 0 0 1-12 0zM12 15v6M8 21h8M6.5 8h11"/>',
  parking:'<path d="m5 7 2-4h10l2 4 2 4v7H3v-7zM3 10h18M5 18v3M19 18v3M6 14h2M16 14h2"/>',
  coins:'<ellipse cx="9" cy="6" rx="6" ry="3"/><path d="M3 6v4c0 1.7 2.7 3 6 3 1 0 2-.1 3-.4M3 10v4c0 1.7 2.7 3 6 3M3 14v4c0 1.7 2.7 3 6 3"/><ellipse cx="16" cy="14" rx="5" ry="2.5"/><path d="M11 14v4c0 1.4 2.2 2.5 5 2.5s5-1.1 5-2.5v-4"/>'
};
const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true">${paths[name] || paths.receipt}</svg>`;
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const moneyDigits = cents => formatMoney(cents).replace('¥', '');
const colorClass = (member, index = 0) => ({'#c9683f':'amber','#50837a':'green','#6883a1':'blue','#a2789f':'purple'}[String(member.color).toLowerCase()] || ['green','purple','blue','amber'][index % 4]);
const kind = expense => /酒|饮|茶|汁|可乐|咖啡|wine|drink/i.test(expense.title) ? 'drink' : /停车|车费|打车|car|parking/i.test(expense.title) ? 'parking' : /饭|粉|粥|面|汤/.test(expense.title) ? 'bowl' : /费|其他/.test(expense.title)?'receipt':'dinner';
const expenseTitle = expense => expense?.title || '';
const expensePaidCents = id => (state?.advances||[]).filter(item=>item.expenseId===id).reduce((sum,item)=>sum+item.amountCents,0);
const avatarSource = member => typeof member?.avatarUrl === 'string' && /^\/media\/[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.(png|jpg|webp)$/.test(member.avatarUrl) ? member.avatarUrl : '';
const avatarMarkup = (member, classes='') => `<div class="avatar ${classes}" aria-hidden="true">${avatarSource(member)?`<img src="${esc(avatarSource(member))}" alt="">`:esc(member.name?.slice(-1)||'人')}</div>`;
const copyContent = value => structuredClone(value);
let content = copyContent(DEFAULT_CONTENT), contentDraft = copyContent(DEFAULT_CONTENT), contentLoaded = false;
let adminTab = 'members', contentSaving = false, contentSaveFailed = false, contentConflict = null, pendingLeave = null, uploadGeneration = 0;
const contentUploads = new Set();
let contentPreviewField = 'heroTitleLine1';
let authGeneration = 0;
let state = null, user = null, csrfToken = '', ledger = null, accounts = [], currentView = 'ledger';
let saveTimer, toastTimer, savingPromise = null, saveFailed = false, detailMemberId = null, editMemberId = null;
const dirty = new Map(), revisions = new Map(), invalidInputs = new Map();
let participantExpenseId = null, participantDraft = new Set(), editExpenseId = null;
let expenseEditorDraft = new Set(), expenseEditorSaving = false, expenseEditorBillKey = null;
let resetBillVersion = null, resetBillKey = null, resetBillSaving = false;
let memberAvatarDraft = '', memberAvatarUploading = false, memberAvatarGeneration = 0, memberSaving = false;
let authIdentity = '', auditLogs = [], auditLoading = false, auditError = '', auditHasMore = false, auditBefore = null, auditGeneration = 0;
let editAccountId = null, accountSaving = false, accountEditGeneration = 0, accountListGeneration = 0;
let syncError='',serverState=null, pendingRemote=null, recovery=null, syncRunning=false, lastSyncAt=null, quitting=false, resettingAccountId=null, editAdvanceId=null;
const pendingWrites=new Set(),editedForms=new Set();
const editorFields=CONTENT_TEXT_FIELDS.filter(field=>!['guestTitle','guestDescription','loginTitle','loginDescription'].includes(field.key));
const adminTabs=['members','accounts','security','content','logs'];
const canEditLedger=()=>canManageLedger()&&!quitting&&!recovery;
const editableDialogs=['settle-dialog','participants-dialog','member-dialog','expense-dialog','account-dialog','advance-dialog','reset-password-dialog','reset-bill-dialog'];
let releasesLoaded = false, releasesLoading = false, releaseLoadAttempt = 0;
const isAdmin = () => user?.role === 'admin';
const canManageLedger = () => ['admin','editor'].includes(user?.role);
const canAccessAdminTab = tab => adminTabs.includes(tab)&&canManageLedger()&&(isAdmin()||['members','security'].includes(tab));
const beijingTime = new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});

document.querySelectorAll('[data-icon]').forEach(element => { element.innerHTML = icon(element.dataset.icon); });
$('people-grid').innerHTML = '<div class="loading-card">正在准备聚餐账单…</div>';
$('expense-grid').innerHTML = '<div class="loading-card">正在读取费用…</div>';

async function trackedFetch(path,options={}) {
  const writing=options.method&&options.method!=='GET';
  if(writing&&quitting&&path!=='/api/logout')throw new Error('正在退出登录，请稍候。');
  const request=fetch(path,options);
  if(writing)pendingWrites.add(request);
  try{return await request;}finally{pendingWrites.delete(request);}
}
async function api(path, { method = 'GET', body } = {}) {
  const generation=authGeneration;
  let response;
  try {
    response = await trackedFetch(path, { method, credentials:'same-origin', headers:{ ...(body ? {'Content-Type':'application/json'} : {}), ...(method !== 'GET' ? {'x-csrf-token':csrfToken} : {}) }, ...(body ? {body:JSON.stringify(body)} : {}) });
  } catch(error) { if(quitting)throw error;throw Object.assign(new Error('连接中断，修改尚未保存。请检查网络后重试。'), {status:0}); }
  const result = await response.json().catch(() => ({}));
  if(generation!==authGeneration)throw Object.assign(new Error('登录状态已改变，请重试。'),{status:0});
  if (!response.ok) {
    const error = Object.assign(new Error(result.message || '操作未完成，请稍后重试。'), {status:response.status, data:result});
    if (response.status === 401 && path !== '/api/login') { sealPrivateView(); }
    throw error;
  }
  return result;
}
function draftSnapshot(base=serverState||state) {
  const raw=new Map([...invalidInputs.keys()].map(id=>[id,document.querySelector(`[data-amount="${CSS.escape(id)}"]`)?.value??'']));
  return captureExpenseDrafts(base,state,dirty.keys(),raw);
}
function modalEditing() { return editableDialogs.some(id=>$(id).open)||$('draft-dialog').open||$('logout-dialog').open; }
function localPending() { return editedForms.size||dirty.size||invalidInputs.size||savingPromise||pageContentDirty()||contentSaving||contentUploads.size||memberAvatarUploading||memberSaving||accountSaving||modalEditing(); }
function renderSync() {
  $('sync-time').textContent=syncError?syncError:lastSyncAt?`上次同步 ${new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(lastSyncAt)}`:'等待同步';
  $('sync-refresh').disabled=syncRunning;
  $('remote-update').hidden=!pendingRemote&&!recovery;
  if((pendingRemote||recovery)&&$('settle-dialog').open){
    clearCopy();$('copy-feedback').textContent='账单有更新，请关闭窗口后核对。';
    $('cover-save').disabled=true;
    $('settlement-plan').innerHTML='';
  }
  $('remote-update-message').textContent=recovery?'草稿已保留，请处理与最新账单的差异。':'其他人更新了账单，当前编辑已保留。';
}
function acceptRemote(remote) {
  if(gatheringKey(state)!==gatheringKey(remote))$('dish-search').value='';
  state=structuredClone(remote);serverState=structuredClone(remote);pendingRemote=null;recovery=null;lastSyncAt=new Date();
  renderExpenses();renderAdmin();renderSync();
}
function receiveConflict(remote) {
  clearTimeout(saveTimer);
  const drafts=recovery?.drafts||draftSnapshot();
  pendingRemote=remote;
  recovery={remote,drafts};saveFailed=true;
  saveStatus('账单有更新 · 草稿已保留','error');updateExpenseControls();renderSync();
  if(!quitting&&!modalEditing())openDraftRecovery();
}
function openDraftRecovery() {
  if(!pendingRemote&&!recovery)return;
  const remote=pendingRemote||recovery.remote,drafts=recovery?.drafts||draftSnapshot();
  if(!drafts.length){if(modalEditing()||pageContentDirty()||editedForms.size){toast('请先保存或清空当前表单，关闭编辑窗口，再载入最新账单。');return;}recovery=null;acceptRemote(remote);toast('已同步最新账单');return;}
  recovery={remote,drafts};clearTimeout(saveTimer);
  $('draft-list').innerHTML=drafts.map(draft=>{
    const item=inspectDraft(remote,draft),names=draft.participantIds.map(id=>state.members.find(m=>m.id===id)?.name||'已删除成员').join('、')||'无人参与';
    return `<article class="draft-card"><h3>${esc(draft.title)}</h3><div class="draft-comparison"><div><small>你的草稿</small><strong>${draft.raw!==null?esc(draft.raw):formatMoney(draft.amountCents)}</strong><span>${esc(names)}</span></div><div><small>服务器最新</small><strong>${item.expense?formatMoney(item.expense.amountCents):'已删除'}</strong><span>${item.expense?esc(item.expense.participantIds.map(id=>remote.members.find(m=>m.id===id)?.name||'未知成员').join('、')):''}</span></div></div>${item.conflicts.length?`<p class="draft-warning">${esc(item.conflicts.join('、'))}已被其他人修改，请确认。</p>`:''}${item.reason?`<p class="draft-warning">${esc(item.reason)} 你仍可复制上面的输入。</p>`:''}${draft.raw!==null?'<p class="admin-form-note">含未通过校验的原始金额，恢复后需先修正。</p>':''}<label class="check-label"><input type="checkbox" data-restore-draft="${esc(draft.id)}" ${item.canRestore?'':'disabled'}>恢复我修改的字段</label></article>`;
  }).join('');showError('draft-error','');if(!$('draft-dialog').open)$('draft-dialog').showModal();
}
async function syncRemote(manual=false) {
  if(!user||!state||syncRunning||document.hidden&&!manual||quitting)return;
  syncRunning=true;renderSync();
  try{
    const [remote,remoteContent]=await Promise.all([api('/api/state'),api('/api/content')]);
    lastSyncAt=new Date();syncError='';
    if(remote.version>(serverState?.version||0)){
      if(localPending()){if(!pendingRemote||remote.version>=pendingRemote.version)pendingRemote=remote;if(recovery&&remote.version>=recovery.remote.version)recovery.remote=remote;}
      else acceptRemote(remote);
    }
    if(remoteContent.version>content.version&&!pageContentDirty()&&!contentSaving&&!contentUploads.size){content=copyContent(remoteContent);contentLoaded=true;resetContentDraft();applyContent();}
    if(manual){if(pendingRemote)openDraftRecovery();else toast('已同步最新账单');}
  }catch(error){if(manual)toast(error.message);syncError='同步失败 · 可手动重试';}
  finally{syncRunning=false;renderSync();}
}
function showError(id, message) { $(id).textContent = message; $(id).hidden = !message; }
function toast(message) { clearTimeout(toastTimer); $('toast').textContent = message; $('toast').hidden = false; toastTimer = setTimeout(() => { $('toast').hidden = true; },3500); }
function saveStatus(message, status='') { $('save-status').textContent = message; $('save-status').dataset.status = status; }
function openLogin() { switchView('ledger'); $('login-form').elements.username.focus(); }
function renderAuth() {
  const identity = user ? `${user.id}:${user.username}:${user.role}` : '';
  if (identity !== authIdentity) { authIdentity = identity; accounts = []; accountListGeneration++; closeAccountEditor(); resetAuditLogs(); }
  $('accounts-section').hidden = !isAdmin();
  adminTabs.forEach(tab=>{$(`${tab}-tab`).hidden=!canAccessAdminTab(tab);});
  if(!canAccessAdminTab(adminTab))adminTab='members';
  renderAdminTabs();
  document.querySelectorAll('[data-admin-shortcut]').forEach(button=>{button.hidden=!canManageLedger();});

  $('access-view').hidden=Boolean(user)||currentView==='releases';
  $('ledger-view').hidden=!user||currentView!=='ledger';
  $('balance-bar').hidden=!user||!state;
  $('auth-button').hidden=!user;
  $('auth-button').innerHTML = user?`${icon('people')}<span>${esc(user.username)}</span>退出`:'登录';
  $('auth-button').setAttribute('aria-label',user?`退出登录，当前账户 ${user.username}`:'登录');
  $('expense-edit-hint').textContent = user?'点金额或人名可修改':'登录后可编辑';
  $('admin-nav').hidden=!user;
  $('admin-nav').querySelector('.nav-lock').innerHTML = icon(canManageLedger() ? 'arrow' : 'lock');
  if (state) {renderAdmin();renderAdvances();}
  if (state) updateExpenseControls();
  updateContentStatus();
  if (!canManageLedger() && currentView === 'admin') switchView('ledger');
  if(!user)$('sessions-list').innerHTML='';
}
function emptyCard(message, actionLabel='添加成员',tab='members') {
  return `<div class="empty-card"><span class="empty-card-icon">${icon('people')}</span><h3>${esc(message)}</h3><button class="button button-outline" type="button" data-open-admin-tab="${esc(tab)}" data-open-add-form>${esc(actionLabel)}</button></div>`;
}
function renderSummary() {
  if (!state) return;
  renderBreadcrumb();
  ledger = calculateLedger(state);
  const showPeople = state.expenses.length > 0;
  $('people-section').hidden = !showPeople;
  $('expense-edit-hint').hidden=!showPeople||state.expenses.length>=6;
  $('search-box').hidden=state.expenses.length<6;
  $('add-expense').disabled=!canEditLedger();
  $('add-expense').innerHTML=icon('plus')+(state.members.length?'记一笔':'添加成员');
  $('hero-total').textContent = moneyDigits(ledger.totalCents);
  $('hero-total').classList.toggle('is-large', moneyDigits(ledger.totalCents).length > 8);
  $('bar-total').textContent = formatMoney(ledger.totalCents);
  $('bar-allocated').textContent = formatMoney(ledger.allocatedCents);
  for(const id of ['bar-total','bar-allocated'])$(id).classList.toggle('is-large',$(id).textContent.length>10);
  $('balance-result').classList.toggle('unbalanced', !ledger.balanced);
  $('balance-label').textContent = ledger.balanced ? '分账已核对' : '金额尚未配平';
  $('balance-difference').textContent = `差额 ${formatMoney(Math.abs(ledger.differenceCents))}`;
  const memberNames=paymentNames(ledger.people);
  $('people-grid').innerHTML = !showPeople ? '' : ledger.people.length ? ledger.people.map((person,index) => `<article class="person-card color-${colorClass(person,index)}"><div class="person-top">${avatarMarkup(person)}</div><button class="person-name" data-person="${esc(person.id)}" aria-label="查看${esc(memberNames.get(person.id))}的费用明细，应付合计 ${formatMoney(person.totalCents)}">${esc(memberNames.get(person.id))}${icon('arrow')}</button><div class="person-amount-label" title="应付合计">${person.items.filter(item=>item.participating).length} 笔分摊</div><div class="person-amount ${moneyDigits(person.totalCents).length>8?'is-large':''}"><span>¥</span>${moneyDigits(person.totalCents)}</div>${state.advances?.length?`<div class="person-net"><span>已垫付 ${formatMoney(person.paidCents||0)}</span><strong>${ledger.settlementReady?'':'暂算'}${(person.netCents||0)>0?'应收':'待付'} ${formatMoney(Math.abs(person.netCents??-person.totalCents))}</strong></div>`:''}</article>`).join('') : emptyCard('还没有聚餐成员','添加成员','members');
  ledger.expenses.forEach(expense => {
    const card = document.querySelector(`[data-expense="${CSS.escape(expense.id)}"]`);
    if (!card) return;
    card.querySelector('.participants-count').textContent = expense.participantCount===ledger.people.length?'全员':`${expense.participantCount} 人`;
    const names=expense.allocations.map(item=>memberNames.get(item.memberId)).join('、')||'选择参与人';
    card.querySelector('.participants-summary').textContent=names;
    card.querySelector('[data-select-participants]').setAttribute('aria-label',`${expense.title}，修改参与人，当前为${names}`);
    const range = expense.remainderCents ? `${formatMoney(expense.baseCents)}–${formatMoney(expense.baseCents+1)}` : formatMoney(expense.baseCents);
    card.querySelector('.expense-allocation').innerHTML = `<span${expense.remainderCents ? ' class="has-remainder"' : ''}>${expense.remainderCents ? `含 ${expense.remainderCents} 分尾差` : '每人分摊'}</span><strong>${expense.participantCount ? range : '暂无分摊'}</strong>`;
    card.classList.toggle('is-pending', dirty.has(expense.id));
  });
  filterDishes();
  renderAdvances();
  if (!showPeople && $('detail-dialog').open) { $('detail-dialog').close(); detailMemberId = null; }
  else if ($('detail-dialog').open && detailMemberId) renderDetail(detailMemberId);
}
function renderExpenses() {
  $('expense-edit-hint').textContent=user?'点金额或人名可修改':'登录后可编辑';
  if($('participants-dialog').open)$('participants-dialog').close();
  invalidInputs.clear();
  if(state.expenses.length<6)$('dish-search').value='';
  $('expense-grid').innerHTML = state.expenses.length ? [...state.expenses].reverse().map(expense => {
    const id=esc(expense.id), title=esc(expenseTitle(expense));
    return `<article class="dish" data-expense="${id}" data-kind="${kind(expense)}">
      <span class="dish-icon">${icon(kind(expense))}</span>
      <h3>${title}</h3>
      <button class="dish-edit" type="button" aria-label="编辑${title}" data-edit-expense="${id}">${icon('pencil')}</button>
      <div class="dish-money">
        <label class="amount-control"><span aria-hidden="true">¥</span>
          <input class="amount-input${expense.amountCents>=10000000?' large':''}" aria-label="${title}金额（元）" id="amount-${id}" data-amount="${id}" type="text" inputmode="decimal" value="${(expense.amountCents/100).toFixed(2)}" maxlength="12" aria-describedby="error-${id}" autocomplete="off">
        </label>
      </div>
      <button type="button" class="dish-picker" data-select-participants="${id}">${icon('people')}<span class="participants-count"></span><span class="participants-summary"></span>${icon('chevron')}</button>
      <div class="expense-allocation"></div>
      <div class="field-error" id="error-${id}" role="alert" hidden></div>
    </article>`;
  }).join('') : `<div class="empty-card"><span class="empty-card-icon">${icon(state.members.length?'dinner':'people')}</span>
    <h3>${state.members.length?'准备记第一笔':'先添加一起吃饭的人'}</h3>
    <p>${state.members.length?'点击「记一笔」，填入菜名和金额，勾选吃过的人。':'成员只需添加一次，下次聚餐还能继续用。'}</p></div>`;
  updateExpenseControls();renderSummary();
}
function filterDishes() {
  const query=$('dish-search').value.trim().toLowerCase();
  let matches=0;
  document.querySelectorAll('[data-expense]').forEach(card=>{
    const name=card.querySelector('h3').textContent, people=card.querySelector('.participants-summary').textContent;
    card.hidden=!invalidInputs.has(card.dataset.expense)&&![name,people].some(value=>value.toLowerCase().includes(query));
    if(!card.hidden)matches++;
  });
  $('search-empty').hidden=!query||Boolean(matches);
}
$('dish-search').addEventListener('input',filterDishes);
function updateExpenseControls() {
  $('settlement-section').disabled=!canEditLedger();
  document.querySelectorAll('[data-amount]').forEach(input=>{input.disabled=!canEditLedger();});
  document.querySelectorAll('[data-edit-expense]').forEach(button=>{button.hidden=!canManageLedger();button.disabled=!canEditLedger();});
  $('add-expense').hidden=false;
  $('add-expense').disabled=Boolean(user)&&!canEditLedger();
  $('reset-bill').hidden=!isAdmin()||!state?.expenses.length;$('reset-bill').disabled=!canEditLedger()||!state?.expenses.length&&!state?.advances?.length;
}
function fieldError(expenseId,message) {
  const input = document.querySelector(`[data-amount="${CSS.escape(expenseId)}"]`);
  if (!input) return;
  input.setAttribute('aria-invalid',String(Boolean(message)));
  input.closest('.amount-control').classList.toggle('invalid',Boolean(message));
  showError(`error-${expenseId}`,message);
  if (message) invalidInputs.set(expenseId,message); else invalidInputs.delete(expenseId);
}
function markDirty(expense) {
  const revision = (revisions.get(expense.id)||0)+1;
  revisions.set(expense.id,revision); dirty.set(expense.id,revision); saveFailed = false;
  saveStatus('等待保存…','saving'); renderSummary();
  clearTimeout(saveTimer); saveTimer = setTimeout(() => { flushSaves().catch(()=>{}); },500);
}
async function flushSaves() {
  clearTimeout(saveTimer);
  if(quitting)return;
  if(recovery)throw new Error('请先处理保留的草稿，再继续保存。');
  if(savingPromise){await savingPromise;if(dirty.size&&!recovery)return flushSaves();return;}
  if(!dirty.size)return;
  if(!canEditLedger())throw new Error(user?'当前账单不可编辑。':'登录后才能保存修改。');
  savingPromise=(async()=>{
    while(dirty.size&&!quitting&&!recovery){
      const entry=[...dirty.entries()].find(([id])=>!invalidInputs.has(id));
      if(!entry)break;
      const [expenseId,revision]=entry,expense=state.expenses.find(item=>item.id===expenseId);
      if(!expense){dirty.delete(expenseId);continue;}
      const body={amountCents:expense.amountCents,participantIds:[...expense.participantIds],version:state.version};
      saveStatus('正在保存…','saving');
      try{
        const remote=await api(`/api/expenses/${encodeURIComponent(expenseId)}`,{method:'PATCH',body});
        if((revisions.get(expenseId)||0)===revision)dirty.delete(expenseId);
        const nextBase=structuredClone(serverState||state),savedExpense=nextBase.expenses.find(item=>item.id===expenseId);
        if(savedExpense)Object.assign(savedExpense,{amountCents:body.amountCents,participantIds:[...body.participantIds]});
        const drafts=draftSnapshot(nextBase), restored=reconcileDrafts(remote,drafts,new Set(drafts.filter(d=>inspectDraft(remote,d).canRestore).map(d=>d.id)));
        state=restored.state;serverState=structuredClone(remote);lastSyncAt=new Date();
        if(pendingRemote&&pendingRemote.version<=remote.version)pendingRemote=null;
        renderSummary();renderSync();
      }catch(error){
        saveFailed=true;
        if(error.status===409&&error.data.state)receiveConflict(error.data.state);
        else{
          const notice=error.status===401?'登录已过期，私有账单已从当前页面清除。请重新登录。':`${error.message} 当前输入仍保留。`;
          $('global-error').innerHTML=`${esc(notice)} <button class="save-retry" id="retry-save">${error.status===401?'重新登录':'重试保存'}</button>`;$('global-error').hidden=false;saveStatus('尚未保存','error');renderSummary();
        }
        throw error;
      }
    }
    if(!recovery){saveFailed=false;showError('global-error','');saveStatus(invalidInputs.size?'请检查金额输入':dirty.size?'尚未保存':'全部修改已保存',invalidInputs.size||dirty.size?'error':'');}
  })();
  try{await savingPromise;}finally{savingPromise=null;}
}
function renderDetail(memberId) {
  const person=ledger.people.find(item=>item.id===memberId);
  if(!person){$('detail-dialog').close();return;}
  detailMemberId=memberId;
  const displayName=paymentNames(ledger.people).get(person.id);
  const items=person.items.filter(item=>item.participating);
  $('detail-content').innerHTML=`${avatarMarkup(person,`detail-avatar color-${colorClass(person)}`)}<h2 id="detail-heading">${esc(displayName)}的费用明细</h2>${person.note?`<p class="dialog-description">${esc(person.note)}</p>`:''}<div class="detail-caption">应付合计 · 人民币</div><div class="detail-total ${moneyDigits(person.totalCents).length>8?'is-large':''}"><span>¥</span>${moneyDigits(person.totalCents)}</div><div class="detail-list">${items.length?items.map(item=>{
    const expense=state.expenses.find(exp=>exp.id===item.expenseId);
    return `<div class="detail-row"><span class="expense-icon">${icon(kind(expense))}</span><div><div class="detail-row-title">${esc(expenseTitle(item))}${item.remainderExtra?'<span class="remainder-pill">尾差 +¥0.01</span>':''}</div><div class="detail-row-note">总额 ${formatMoney(expense.amountCents)} · ${item.participantCount} 人分摊${item.remainderExtra?`<br>基础份额 ${formatMoney(item.baseCents)} + 尾差 ¥0.01`:''}</div></div><strong class="detail-row-amount">${formatMoney(item.amountCents)}</strong></div>`;
  }).join(''):'<p class="detail-empty">没有参与任何菜品或费用</p>'}</div>${state.advances?.length?`<div class="detail-payment-summary"><div><span>已记录垫付</span><strong>${formatMoney(person.paidCents||0)}</strong></div><div><span>${ledger.settlementReady?'':'暂算'}${(person.netCents||0)>0?'应收':'待付'}</span><strong>${formatMoney(Math.abs(person.netCents??-person.totalCents))}</strong></div>${!ledger.settlementReady?'<p>垫付尚未录全，净额暂供参考。</p>':''}</div>`:''}`;
}
function nextNavigationTab(tabs,current,key) {
  if(!tabs.length)return null;
  if(key==='Home')return tabs[0];
  if(key==='End')return tabs.at(-1);
  if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(key))return null;
  const forward=['ArrowRight','ArrowDown'].includes(key);
  return tabs[(Math.max(0,tabs.indexOf(current))+(forward?1:-1)+tabs.length)%tabs.length];
}
function renderBreadcrumb() {
  const labels={members:'聚餐成员',accounts:'登录账户',security:'账户安全',content:'页面编辑',logs:'操作日志'};
  const parent=currentView==='admin'?'管理后台':currentView==='ledger'?'分账':'聚餐空间';
  const title=currentView==='admin'?labels[adminTab]:currentView==='releases'?'更新日志':content.texts.gatheringName;
  document.querySelector('.breadcrumb').innerHTML=`${esc(parent)} <span>/</span> <strong>${esc(title)}</strong>`;
}
function switchView(view) {
  if(!['ledger','admin','releases'].includes(view)||(view==='admin'&&!canManageLedger()))return;
  currentView=view;
  ['ledger','admin','releases'].forEach(key=>{
    $(`${key}-view`).hidden=view!==key||(key!=='releases'&&!user);
    $(`${key}-nav`).classList.toggle('active',view===key);
    if(view===key)$(`${key}-nav`).setAttribute('aria-current','page');else $(`${key}-nav`).removeAttribute('aria-current');
  });
  $('access-view').hidden=Boolean(user)||view==='releases';
  if(!user&&view==='releases')$('login-form').reset();
  $('balance-bar').hidden=!user||!state;
  renderBreadcrumb();if(view==='releases')loadReleases();window.scrollTo({top:0,behavior:'instant'});
}
function releaseDate(value) {
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return '';
  const date=new Date(`${value}T00:00:00Z`);
  if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==value)return '';
  return `<time datetime="${esc(value)}">${Number(value.slice(0,4))} 年 ${Number(value.slice(5,7))} 月 ${Number(value.slice(8))} 日</time>`;
}
function releaseChanges(changes) {
  return `<ul class="release-changes">${changes.map(change=>`<li>${esc(change)}</li>`).join('')}</ul>`;
}
async function loadReleases() {
  if(releasesLoaded||releasesLoading)return;
  releasesLoading=true;
  $('releases-error').hidden=true;$('releases-status').hidden=false;
  $('releases-status').textContent='正在加载更新记录…';$('releases-retry').disabled=true;
  try {
    const attempt=releaseLoadAttempt++;
    const {CURRENT_VERSION,RELEASES}=await import(attempt?`./releases.js?retry=${attempt}`:'./releases.js');
    if(typeof CURRENT_VERSION!=='string'||!Array.isArray(RELEASES)||!RELEASES.length)throw new Error('invalid releases');
    const records=RELEASES.filter(item=>item&&typeof item.version==='string'&&typeof item.title==='string'&&Array.isArray(item.changes)&&item.changes.every(change=>typeof change==='string'));
    const current=records.find(item=>item.version===CURRENT_VERSION);
    if(!current)throw new Error('missing current release');
    $('current-release').innerHTML=`<article class="release-current-card" aria-labelledby="current-release-heading"><div class="release-current-top"><span class="release-current-label">当前版本</span><span class="release-version">${esc(current.version)}</span>${releaseDate(current.date)}</div><h2 id="current-release-heading">${esc(current.title)}</h2>${releaseChanges(current.changes)}</article>`;
    const history=records.filter(item=>item!==current);
    $('release-history-list').innerHTML=history.map(item=>`<details class="release-history-card"><summary><span class="release-history-meta"><strong>${esc(item.version)}</strong>${releaseDate(item.date)}</span><span class="release-history-title">${esc(item.title)}</span><span class="release-expand" aria-hidden="true">${icon('chevron')}</span></summary>${releaseChanges(item.changes)}</details>`).join('');
    $('release-history').hidden=!history.length;
    releasesLoaded=true;$('releases-status').hidden=true;
  } catch {
    $('releases-status').hidden=true;$('releases-error').hidden=false;
    $('releases-error-message').textContent='更新记录暂时无法加载，请稍后重试。';
  } finally {releasesLoading=false;$('releases-retry').disabled=false;}
}
async function openReleases() {
  if(currentView==='releases'){loadReleases();return;}
  if(invalidInputs.size){toast('请先修正标红的金额，再查看更新日志。');return;}
  try {await flushSaves();switchView('releases');}
  catch(error){toast(`查看更新日志前需要完成保存：${error.message}`);}
}
function renderAdmin() {
  if(!state)return;
  ['member-form'].forEach(id=>$(id).querySelectorAll('input,select,button').forEach(el=>el.disabled=!canEditLedger()));
  $('return-bill').hidden=!state.members.length;
  $('admin-members').innerHTML = state.members.length?[...state.members].sort((a,b)=>a.order-b.order).map((member,index) => `<div class="admin-row">${avatarMarkup(member,`admin-member-avatar color-${colorClass(member,index)}`)}<div class="admin-row-info"><strong>${esc(member.name)}</strong><p>${member.note?`${esc(member.note)} · `:''}尾差顺序 ${index+1}</p></div><div class="admin-row-actions"><button class="admin-edit" ${canEditLedger()?'':'disabled'} data-edit-member="${esc(member.id)}">编辑</button>${isAdmin()?`<button class="admin-delete" ${canEditLedger()?'':'disabled'} data-delete-member="${esc(member.id)}">删除</button>`:''}</div></div>`).join(''):'<p class="admin-empty">尚未添加成员，请在上方填写成员姓名。</p>';
  $('admin-accounts').innerHTML = isAdmin() ? accounts.map(account => `<div class="admin-row"><div class="avatar admin-member-avatar">${icon('people')}</div><div class="admin-row-info"><strong>${esc(account.username)}</strong><p>${account.id===user?.id?'当前登录账户':'由管理员分配'}</p></div><span class="admin-role">${account.role==='admin'?'管理员':'编辑者'}</span><div class="admin-row-actions"><button class="admin-edit" data-edit-account="${esc(account.id)}">编辑</button><button class="admin-edit" data-reset-password="${esc(account.id)}">重设密码</button><button class="admin-delete" data-delete-account="${esc(account.id)}" ${account.id===user?.id?'disabled':''}>删除</button></div></div>`).join('') : '';
}
async function adminAction(action,form=null) {
  showError('admin-error','');
  const button = form?.querySelector('[type="submit"]');
  if (button) button.disabled=true;
  try { await flushSaves(); if(invalidInputs.size)throw new Error('请先修正金额，或放弃修改。');await action();serverState=structuredClone(state); renderExpenses(); renderAdmin(); toast('管理设置已保存'); if(form){form.reset();editedForms.delete(form.id);if(form.id==='member-form'){form.elements.name.focus();toast('成员已添加，可继续输入或返回记账');}} }
  catch(error) { showError(currentView==='admin'?'admin-error':'global-error',error.message); if(error.status===409 && error.data.state) receiveConflict(error.data.state); }
  finally { if(button) button.disabled=false; }
}
function pageContentDirty() {
  return JSON.stringify({texts:contentDraft.texts,images:contentDraft.images}) !== JSON.stringify({texts:content.texts,images:content.images});
}
function setContentImage(element, image) {
  if (!element) return;
  const valid = isContentImageSource(image.src, true);
  element.hidden = !image.src || !valid;
  if (image.src && valid) element.src = image.src; else element.removeAttribute('src');
  element.alt = image.alt || '';
  element.style.objectFit = image.fit === 'cover' ? 'cover' : 'contain';
  element.style.objectPosition = ['top','bottom'].includes(image.position) ? image.position : 'center';
}
function applyContent() {
  document.title = content.texts.documentTitle;
  document.querySelectorAll('[data-content]').forEach(element => {
    if (Object.hasOwn(content.texts,element.dataset.content)) element.textContent=content.texts[element.dataset.content];
  });
  document.querySelector('.brand').setAttribute('aria-label',`${content.texts.brandName}首页`);
  setContentImage($('sidebar-image'),content.images.sidebar);
  setContentImage($('brand-image'),content.images.brand);
  $('brand-mark').hidden=Boolean(content.images.brand.src);
  renderBreadcrumb();
  if(state) renderSummary();
}
function updateContentStatus() {
  const pending=pageContentDirty(), busy=contentSaving||Boolean(contentUploads.size), canSave=user?.role==='admin'&&contentLoaded;
  $('content-dirty-dot').hidden=!pending;
  const previewStatus=document.querySelector('.content-preview-top>span');
  previewStatus.textContent=!contentLoaded?'默认内容预览':pending?'预览未保存':'已保存的内容';
  previewStatus.dataset.saved=String(contentLoaded&&!pending);
  $('content-version').textContent=`页面版本 ${content.version}`;
  const status=$('content-editor-status');
  status.textContent=contentSaving?'正在保存页面…':contentUploads.size?'正在上传图片…':!contentLoaded?'页面内容尚未加载':contentConflict?'版本冲突 · 草稿已保留':contentSaveFailed?'保存失败 · 草稿已保留':pending?'有未保存的修改':'内容已保存';
  status.dataset.status=!contentLoaded||contentSaveFailed||contentConflict?'error':busy?'saving':pending?'dirty':'';
  $('content-save').disabled=!canSave||busy||!pending||Boolean(contentConflict);
  $('content-revert').disabled=contentSaving||(!pending&&!contentUploads.size);
  $('content-defaults').disabled=contentSaving||!contentLoaded;
  $('content-overwrite').disabled=!canSave||busy;
  $('content-use-latest').disabled=contentSaving;
  $('content-form').querySelectorAll('[data-content-field],[data-image-setting]').forEach(input=>{input.disabled=contentSaving||!canSave;});
  document.querySelectorAll('[data-upload-image]').forEach(input=>{
    input.disabled=contentSaving||!canSave||contentUploads.has(input.dataset.uploadImage);
    input.closest('.content-upload-label').dataset.disabled=String(input.disabled);
  });
  document.querySelectorAll('[data-reset-image],[data-remove-image]').forEach(button=>{button.disabled=contentSaving||!canSave;});
}
function renderContentEditor() {
  // Old guest/login copy remains stored for compatibility. It cannot be shown before authentication.
  const groups=[...new Set(editorFields.map(field=>field.group))];
  const previousOpen=[...$('content-text-fields').querySelectorAll('details[open]')].map(element=>element.dataset.group);
  $('content-text-fields').innerHTML=groups.map((group,index)=>`<section class="content-editor-card"><details data-group="${esc(group)}" ${previousOpen.length?previousOpen.includes(group)?'open':'':index<2?'open':''}><summary><span>${String(index+1).padStart(2,'0')} · ${esc(group)}</span></summary><div class="content-fields-grid">${editorFields.filter(field=>field.group===group).map(field=>`<label class="content-field ${field.multiline||field.maxLength>100?'content-field-wide':''}"><span class="content-field-caption"><span>${esc(field.label)}</span><small id="count-${esc(field.key)}">${contentDraft.texts[field.key].length}/${field.maxLength}</small></span>${field.multiline?`<textarea data-content-field="${esc(field.key)}" name="${esc(field.key)}" maxlength="${field.maxLength}" required rows="3" aria-describedby="count-${esc(field.key)}">${esc(contentDraft.texts[field.key])}</textarea>`:`<input data-content-field="${esc(field.key)}" name="${esc(field.key)}" maxlength="${field.maxLength}" value="${esc(contentDraft.texts[field.key])}" required aria-describedby="count-${esc(field.key)}">`}</label>`).join('')}</div></details></section>`).join('');
  $('content-image-fields').innerHTML=['sidebar','brand'].map(key=>{
    const image=contentDraft.images[key];
    return `<div class="content-image-editor"><div class="content-image-heading"><strong>${key==='sidebar'?'侧栏插画':'品牌标志'}</strong><small>${key==='sidebar'?'左下角 · 正方形画框':'可选 · 替换左上角图标'}</small></div><div class="content-image-row"><div class="content-image-thumbnail"><img id="thumbnail-${key}" alt="${esc(image.alt)}" ${image.src?`src="${esc(image.src)}"`:'hidden'}><span id="empty-${key}" class="content-image-empty" aria-hidden="true" ${image.src?'hidden':''}>✳</span></div><div class="content-image-tools"><label class="button button-outline content-upload-label"><span id="upload-label-${key}">选择图片</span><input id="upload-${key}" data-upload-image="${key}" type="file" accept="image/png,image/jpeg,image/webp" aria-label="上传${key==='sidebar'?'侧栏插画':'品牌标志'}"></label><button class="button button-outline" type="button" data-reset-image="${key}">恢复默认</button>${key==='brand'?'<button class="button button-outline" type="button" data-remove-image="brand">移除标志</button>':''}<p id="upload-hint-${key}" class="content-upload-hint">${key==='sidebar'?'建议使用接近正方形的图片。完整显示可保留画面。':'未上传时显示原有品牌图标。'}<br>选图后仍需点击「保存页面」。</p></div></div><div class="content-image-controls"><label>显示方式<select data-image-setting="fit" data-image-key="${key}"><option value="contain" ${image.fit==='contain'?'selected':''}>完整显示原图</option><option value="cover" ${image.fit==='cover'?'selected':''}>填满画框（可能裁切）</option></select></label><label>图片对齐<select data-image-setting="position" data-image-key="${key}"><option value="center" ${image.position==='center'?'selected':''}>居中</option><option value="top" ${image.position==='top'?'selected':''}>顶部</option><option value="bottom" ${image.position==='bottom'?'selected':''}>底部</option></select></label><label class="content-image-alt">图片替代文字<input data-image-setting="alt" data-image-key="${key}" maxlength="120" value="${esc(image.alt)}" placeholder="向无法看到图片的人描述画面"></label></div></div>`;
  }).join('');
  renderContentPreview();updateContentStatus();
}
function renderContentPreview() {
  const texts=contentDraft.texts;
  const mapping={'preview-brand-name':'brandName','preview-workspace':'workspaceLabel','preview-title-first':'heroTitleLine1','preview-title-second':'heroTitleLine2','preview-people-heading':'peopleHeading','preview-expenses-heading':'expensesHeading'};
  Object.entries(mapping).forEach(([id,key])=>{$(id).textContent=texts[key];});
  const activeField=CONTENT_TEXT_FIELDS.find(field=>field.key===contentPreviewField)||CONTENT_TEXT_FIELDS[0];
  $('preview-field-label').textContent=`当前文字 · ${activeField.label}`;
  $('preview-field-value').textContent=texts[activeField.key];
  setContentImage($('preview-sidebar-image'),contentDraft.images.sidebar);
  setContentImage($('preview-brand-image'),contentDraft.images.brand);
  $('preview-brand-mark').hidden=Boolean(contentDraft.images.brand.src);
  ['sidebar','brand'].forEach(key=>{
    setContentImage($(`thumbnail-${key}`),contentDraft.images[key]);
    if($(`empty-${key}`))$(`empty-${key}`).hidden=Boolean(contentDraft.images[key].src);
  });
}
function renderAdminTabs() {
  renderBreadcrumb();
  adminTabs.forEach(key=>{
    const active=key===adminTab&&canAccessAdminTab(key);
    $(`${key}-tab`).classList.toggle('active',active);
    $(`${key}-tab`).setAttribute('aria-selected',String(active));
    $(`${key}-tab`).tabIndex=active?0:-1;
    $(`${key}-panel`).hidden=!active;
  });
}
function setAdminTab(tab) {
  if(!canAccessAdminTab(tab))return;
  adminTab=tab;renderAdminTabs();
  if(tab==='content')updateContentStatus();
  if(tab==='security')loadSessions();
  if(tab==='logs'&&!auditLogs.length&&!auditLoading)loadAuditLogs();
}
function resetAuditLogs() {
  auditGeneration++;auditLogs=[];auditLoading=false;auditError='';auditHasMore=false;auditBefore=null;
  renderAuditLogs();
}
function auditTime(value) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? beijingTime.format(date) : '时间未知';
}
function renderAuditLogs() {
  const permitted=isAdmin();
  const visibleLogs=permitted?auditLogs:[];
  $('audit-list').innerHTML=visibleLogs.length?visibleLogs.map(entry=>`<article class="audit-log-card"><div class="audit-log-top"><time datetime="${esc(entry.createdAt)}">${esc(auditTime(entry.createdAt))}</time><span class="audit-log-account">${icon('people')}<strong>${esc(entry.username||'未知账号')}</strong><span>${entry.role==='admin'?'管理员':entry.role==='editor'?'编辑者':'访客'}</span></span></div><p class="audit-log-summary">${esc(entry.summary||entry.action||'操作记录')}</p><div class="audit-log-network"><span>登录 IP <code>${esc(entry.loginIp||entry.ip||'未记录')}</code></span>${entry.ip&&entry.loginIp&&entry.ip!==entry.loginIp?`<span>操作 IP <code>${esc(entry.ip)}</code></span>`:''}</div></article>`).join(''):`<div class="audit-empty"><span class="empty-card-icon">${icon('receipt')}</span><h3>${auditLoading?'正在读取操作记录…':auditError?'暂时无法读取日志':'暂无操作日志'}</h3><p>${auditLoading?'请稍候':auditError?'请点击刷新重试。':'新的登录和管理操作会显示在这里。'}</p></div>`;
  showError('audit-error',permitted?auditError:'');
  $('audit-status').textContent=!permitted?'':auditLoading?'正在读取…':visibleLogs.length?`已显示 ${visibleLogs.length} 条记录${auditHasMore?'':' · 已全部加载'}`:'';
  $('audit-list').setAttribute('aria-busy',String(permitted&&auditLoading));
  $('audit-refresh').disabled=!permitted||auditLoading;
  $('audit-more').hidden=!permitted||!auditHasMore;
  $('audit-more').disabled=auditLoading;
  $('audit-more').textContent=auditLoading?'正在加载…':'加载更早记录';
}
async function loadAuditLogs(more=false) {
  if(!isAdmin()||auditLoading||(more&&!auditHasMore))return;
  const generation=++auditGeneration,identity=authIdentity;
  auditLoading=true;auditError='';renderAuditLogs();
  try {
    const query=new URLSearchParams({limit:'50'});
    if(more&&auditBefore)query.set('before',auditBefore);
    const result=await api(`/api/admin/logs?${query}`);
    if(generation!==auditGeneration||identity!==authIdentity||!isAdmin())return;
    if(!Array.isArray(result.logs))throw new Error('日志返回格式异常，请刷新重试。');
    const entries=result.logs.filter(entry=>entry&&typeof entry==='object');
    auditLogs=more?[...auditLogs,...entries.filter(entry=>!auditLogs.some(existing=>existing.id===entry.id))]:entries;
    auditBefore=typeof result.nextBefore==='string'?result.nextBefore:null;
    auditHasMore=Boolean(result.hasMore&&auditBefore);
  } catch(error) {
    if(generation!==auditGeneration||identity!==authIdentity||!isAdmin())return;
    auditError=error.message;
  } finally {
    if(generation===auditGeneration&&identity===authIdentity&&isAdmin()){auditLoading=false;renderAuditLogs();}
  }
}
function resetContentDraft(source=content) {
  uploadGeneration++;
  contentUploads.clear();
  contentDraft=copyContent(source);contentDraft.version=content.version;
  contentConflict=null;contentSaveFailed=false;
  $('content-conflict').hidden=true;showError('content-editor-error','');renderContentEditor();
}
function requestContentLeave(action) {
  if(contentSaving){toast('页面正在保存，请稍候。');return;}
  if(!pageContentDirty()&&!contentUploads.size){action();return;}
  pendingLeave=action;
  $('content-leave-dialog').showModal();
}
function contentLoadError(message) {
  $('content-load-message').textContent=`${contentLoaded?'页面内容刷新失败，仍显示上次读取的内容。':'页面内容读取失败，当前展示默认内容。'}${message}`;
  $('retry-content').hidden=false;
  $('content-load-error').hidden=false;
  updateContentStatus();
}
async function reloadContent() {
  const button=$('retry-content');button.disabled=true;
  try {
    content=copyContent(await api('/api/content'));contentLoaded=true;resetContentDraft();applyContent();$('content-load-error').hidden=true;$('retry-content').hidden=false;toast('已载入页面内容');
  } catch(error){contentLoadError(error.message);}
  finally{button.disabled=false;}
}
async function saveContent(confirmedVersion=null) {
  if(contentSaving||contentUploads.size||!contentLoaded||user?.role!=='admin')return;
  if(contentConflict&&confirmedVersion===null){toast('请先选择如何处理最新版本和当前草稿。');return;}
  for(const field of editorFields) {
    const input=$('content-form').querySelector(`[data-content-field="${field.key}"]`);
    input.setCustomValidity(input.value.trim()?'':'请填写内容，不能只输入空格。');
  }
  const invalid=$('content-form').querySelector(':invalid');
  if(invalid){const section=invalid.closest('details');if(section)section.open=true;invalid.focus();$('content-form').reportValidity();return;}
  const payload=copyContent(contentDraft);
  payload.version=confirmedVersion??content.version;
  Object.keys(payload.texts).forEach(key=>{payload.texts[key]=payload.texts[key].trim();});
  Object.values(payload.images).forEach(image=>{image.alt=image.alt.trim();});
  contentSaving=true;contentSaveFailed=false;showError('content-editor-error','');updateContentStatus();
  try {
    content=copyContent(await api('/api/admin/content',{method:'PATCH',body:payload}));contentLoaded=true;
    contentDraft=copyContent(content);contentConflict=null;$('content-conflict').hidden=true;$('content-load-error').hidden=true;
    applyContent();renderContentEditor();toast('页面内容已保存，所有人将看到更新后的内容');saveStatus('页面内容已保存');
  } catch(error) {
    contentSaveFailed=true;
    if(error.status===409&&error.data.content){contentConflict=copyContent(error.data.content);$('content-conflict').hidden=false;showError('content-editor-error','');toast('页面已在其他窗口更新，请选择如何处理草稿');$('content-conflict').scrollIntoView({block:'nearest',behavior:'instant'});}
    else {
      showError('content-editor-error',`${error.message} 当前草稿已保留。`);toast('页面尚未保存，当前草稿已保留');
      if(error.status===401){$('content-load-message').textContent='登录已失效，私有页面内容已清除。请重新登录。';$('retry-content').hidden=true;$('content-load-error').hidden=false;}
    }
  } finally {contentSaving=false;updateContentStatus();}
}
async function uploadContentImage(key,file,input) {
  if(!isAdmin()||!file||contentSaving||contentUploads.has(key))return;
  showError('content-editor-error','');
  if(!['image/png','image/jpeg','image/webp'].includes(file.type)){showError('content-editor-error','请选择 PNG、JPEG 或 WebP 图片。');toast('请选择 PNG、JPEG 或 WebP 图片');input.value='';return;}
  if(file.size>5*1024*1024||!file.size){showError('content-editor-error','图片不能为空，且每张不能超过 5 MB。');toast('图片不能为空，且每张不能超过 5 MB');input.value='';return;}
  const generation=uploadGeneration;
  contentUploads.add(key);updateContentStatus();$(`upload-label-${key}`).textContent='正在上传…';
  try {
    const previewData=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error('图片无法读取，请重新选择。'));reader.readAsDataURL(file);});
    const decoded=new Image();decoded.src=previewData;await decoded.decode();
    if(!decoded.naturalWidth||!decoded.naturalHeight)throw new Error('图片无法读取，请重新选择。');
    if(generation!==uploadGeneration)return;
    const response=await trackedFetch('/api/admin/images',{method:'POST',credentials:'same-origin',headers:{'Content-Type':file.type,'x-csrf-token':csrfToken},body:file});
    const result=await response.json().catch(()=>({}));
    if(!response.ok)throw Object.assign(new Error(result.message||'图片上传失败，请稍后重试。'),{status:response.status});
    if(!isContentImageSource(result.url))throw new Error('上传结果无效，请重试。');
    if(generation!==uploadGeneration)return;
    contentDraft.images[key].src=result.url;contentSaveFailed=false;renderContentPreview();toast('图片已加入草稿，请保存页面');
    $(`upload-hint-${key}`).textContent=`已上传 ${file.name}，点击「保存页面」后生效。`;
  } catch(error) {
    if(generation!==uploadGeneration)return;
    showError('content-editor-error',`${error.message||'图片无法读取，请换一张有效图片。'} 原有草稿已保留。`);toast('图片未能上传，原有草稿已保留');
    if(error.status===401){user=null;csrfToken='';renderAuth();$('content-load-message').textContent='登录已失效，私有页面内容已清除。请重新登录。';$('retry-content').hidden=true;$('content-load-error').hidden=false;}
  } finally {
    if(generation===uploadGeneration){contentUploads.delete(key);input.value='';$(`upload-label-${key}`).textContent='选择图片';updateContentStatus();}
  }
}
$('content-form').addEventListener('input',event=>{
  const input=event.target;
  if(input.dataset.contentField){
    contentDraft.texts[input.dataset.contentField]=input.value;contentPreviewField=input.dataset.contentField;input.setCustomValidity('');
    const field=CONTENT_TEXT_FIELDS.find(item=>item.key===input.dataset.contentField);
    $(`count-${field.key}`).textContent=`${input.value.length}/${field.maxLength}`;
  } else if(input.dataset.imageSetting)contentDraft.images[input.dataset.imageKey][input.dataset.imageSetting]=input.value;
  else return;
  contentSaveFailed=false;renderContentPreview();updateContentStatus();
});
$('content-form').addEventListener('focusin',event=>{if(event.target.dataset.contentField){contentPreviewField=event.target.dataset.contentField;renderContentPreview();}});
$('content-form').addEventListener('change',event=>{
  const input=event.target;
  if(input.dataset.uploadImage)uploadContentImage(input.dataset.uploadImage,input.files[0],input);
  else if(input.dataset.imageSetting){contentDraft.images[input.dataset.imageKey][input.dataset.imageSetting]=input.value;contentSaveFailed=false;renderContentPreview();updateContentStatus();}
});
$('content-form').addEventListener('click',event=>{
  const reset=event.target.closest('[data-reset-image]'),remove=event.target.closest('[data-remove-image]');
  if(!reset&&!remove)return;
  const key=reset?.dataset.resetImage||remove.dataset.removeImage;
  if(contentUploads.has(key)){toast('这张图片正在上传，请稍候再操作。');return;}
  contentDraft.images[key]=copyContent(DEFAULT_CONTENT.images[key]);renderContentEditor();
});
$('content-form').addEventListener('submit',event=>{event.preventDefault();saveContent();});
$('content-defaults').addEventListener('click',()=>{resetContentDraft(DEFAULT_CONTENT);toast('已恢复默认内容到草稿，保存后生效');});
$('content-revert').addEventListener('click',()=>{resetContentDraft();toast('已撤销未保存的页面修改');});
$('content-use-latest').addEventListener('click',()=>{
  if(!contentConflict)return;content=copyContent(contentConflict);resetContentDraft();applyContent();toast('已载入最新页面内容');
});
$('content-overwrite').addEventListener('click',()=>{if(contentConflict)saveContent(contentConflict.version);});
$('retry-content').addEventListener('click',()=>requestContentLeave(reloadContent));
function requestAdminTab(tab,focus=false) {
  if(!canAccessAdminTab(tab))return;
  const action=()=>{setAdminTab(tab);if(focus)$(`${tab}-tab`).focus();};
  if(adminTab==='content'&&tab!=='content')requestContentLeave(action);else action();
}
adminTabs.forEach(tab=>$(`${tab}-tab`).addEventListener('click',()=>requestAdminTab(tab)));
$('audit-refresh').addEventListener('click',()=>loadAuditLogs());
$('audit-more').addEventListener('click',()=>loadAuditLogs(true));
document.querySelector('.admin-tabs').addEventListener('keydown',event=>{
  const tabs=adminTabs.filter(tab=>canAccessAdminTab(tab));
  const tab=nextNavigationTab(tabs,adminTab,event.key);
  if(!tab)return;event.preventDefault();
  requestAdminTab(tab,true);
});
$('content-stay').addEventListener('click',()=>{$('content-leave-dialog').close();pendingLeave=null;});
$('content-discard-leave').addEventListener('click',()=>{const action=pendingLeave;pendingLeave=null;resetContentDraft();$('content-leave-dialog').close();if(action)action();});
$('content-leave-dialog').addEventListener('cancel',()=>{pendingLeave=null;});

function normalizeColor(value) { return {green:'#50837A',purple:'#A2789F',amber:'#C9683F',blue:'#6883A1'}[value]||value; }

$('expense-grid').addEventListener('input',event => {
  const input=event.target.closest('[data-amount]'); if(!input||!canEditLedger()) return;
  const expense=state.expenses.find(item=>item.id===input.dataset.amount);
  input.classList.toggle('large',input.value.length>8);
  try {
    const amount=parseAmount(input.value);
    if(amount<expensePaidCents(expense.id))throw new Error(`金额不能低于已记录垫付 ${formatMoney(expensePaidCents(expense.id))}。请先调整垫付记录。`);
    if(amount>0&&!expense.participantIds.length)throw new Error('请先点击「选择参与人」并确认至少一位参与人，再填写金额。');
    fieldError(expense.id,'');
    if(amount!==expense.amountCents){expense.amountCents=amount;markDirty(expense);}
    else if(dirty.has(expense.id))markDirty(expense);
    else if(!dirty.size&&!savingPromise&&!invalidInputs.size)saveStatus('全部修改已保存');
  }
  catch(error) { fieldError(expense.id,`${error.message} 总计沿用上一次有效金额。`); saveStatus('请检查金额输入','error'); }
});
$('expense-grid').addEventListener('focusout',event => {
  const input=event.target.closest('[data-amount]'); if(!input||!state||invalidInputs.has(input.dataset.amount)) return;
  const expense=state.expenses.find(item=>item.id===input.dataset.amount); if(!expense)return; input.value=(expense.amountCents/100).toFixed(2);input.classList.toggle('large',input.value.length>8);
});
function updateParticipantDraft() {
  const expense=state.expenses.find(item=>item.id===participantExpenseId);
  if(!expense)return;
  let cents=expense.amountCents;
  try{cents=parseAmount(document.querySelector(`[data-amount="${CSS.escape(expense.id)}"]`).value);}catch{}
  previewAllocation('picker-preview',cents,participantDraft);
  $('participants-selected-count').textContent=`已选 ${participantDraft.size} 人`;
  showError('participants-error','');
  const selected=ledger.people.filter(member=>participantDraft.has(member.id));
  const labels=paymentNames(ledger.people);
  const remainder=selected.length?cents%selected.length:0;
  $('participants-remainder').textContent=remainder?`本笔尾差 ${remainder} 分，由${selected.slice(0,remainder).map(member=>labels.get(member.id)).join('、')}各多分摊 ¥0.01。`:'';
}
function openParticipants(expenseId) {
  const expense=state.expenses.find(item=>item.id===expenseId);if(!expense)return;
  participantExpenseId=expenseId;participantDraft=new Set(expense.participantIds);
  $('participants-heading').textContent=`${expense.title} · ${canEditLedger()?'选择参与分摊的人':'参与人'}`;
  const members=(ledger||calculateLedger(state)).people;
  const labels=paymentNames(members);
  $('participants-list').innerHTML=members.length?members.map((member,index)=>`<label class="participant-option"><input type="checkbox" data-picker-member="${esc(member.id)}" ${participantDraft.has(member.id)?'checked':''} ${canEditLedger()?'':'disabled'}><span class="checkbox-box">${icon('check')}</span>${avatarMarkup(member,`picker-avatar color-${colorClass(member,index)}`)}<span class="participant-option-name">${esc(labels.get(member.id))}</span></label>`).join(''):'<p class="admin-empty">还没有成员，请先在管理后台添加。</p>';
  $('participants-all').disabled=!canEditLedger()||!members.length;
  $('participants-clear').disabled=!canEditLedger()||!members.length;
  $('participants-confirm').hidden=!canEditLedger();
  updateParticipantDraft();$('participants-dialog').showModal();
}
$('expense-grid').addEventListener('click',event=>{const picker=event.target.closest('[data-select-participants]'),edit=event.target.closest('[data-edit-expense]');if(picker)openParticipants(picker.dataset.selectParticipants);if(edit)openExpenseEditor(edit.dataset.editExpense);});
$('participants-list').addEventListener('change',event=>{const input=event.target.closest('[data-picker-member]');if(!input||!canEditLedger())return;if(input.checked)participantDraft.add(input.dataset.pickerMember);else participantDraft.delete(input.dataset.pickerMember);updateParticipantDraft();});
function setAllParticipants(selected) {
  if(!canEditLedger())return;
  participantDraft=new Set(selected?state.members.map(member=>member.id):[]);
  $('participants-list').querySelectorAll('[data-picker-member]').forEach(input=>{input.checked=selected;});updateParticipantDraft();
}
$('participants-all').addEventListener('click',()=>setAllParticipants(true));
$('participants-clear').addEventListener('click',()=>setAllParticipants(false));
$('participants-form').addEventListener('submit',event=>{
  event.preventDefault();if(!canEditLedger())return;
  const expense=state.expenses.find(item=>item.id===participantExpenseId);if(!expense){$('participants-dialog').close();return;}
  const ids=[...state.members].sort((a,b)=>a.order-b.order).filter(member=>participantDraft.has(member.id)).map(member=>member.id);
  const amountInput=document.querySelector(`[data-amount="${CSS.escape(expense.id)}"]`);
  let enteredAmount=null;try{enteredAmount=parseAmount(amountInput.value);}catch{}
  if(enteredAmount!==null&&enteredAmount<expensePaidCents(expense.id)){showError('participants-error','费用金额不能低于已记录的垫付，请先调整金额或垫付记录。');return;}
  if((enteredAmount??expense.amountCents)>0&&!ids.length){showError('participants-error','有金额的费用至少需要一位参与人。');return;}
  const changed=JSON.stringify([...expense.participantIds].sort())!==JSON.stringify([...ids].sort())||(enteredAmount!==null&&enteredAmount!==expense.amountCents);
  expense.participantIds=ids;
  if(enteredAmount!==null){expense.amountCents=enteredAmount;fieldError(expense.id,'');}
  if(changed)markDirty(expense);
  $('participants-dialog').close();
});
$('participants-dialog').addEventListener('close',()=>{participantExpenseId=null;participantDraft.clear();});

$('people-grid').addEventListener('click',event => { const button=event.target.closest('[data-person]'); if(button){renderDetail(button.dataset.person);$('detail-dialog').showModal();} });
document.querySelectorAll('[data-close-dialog]').forEach(button=>button.addEventListener('click',()=>$(button.dataset.closeDialog).close()));
document.querySelectorAll('dialog').forEach(dialog=>dialog.addEventListener('click',event=>{ if(event.target===dialog){if(dialog.id==='expense-dialog'&&editedForms.has('expense-edit-form'))return;const rect=dialog.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)dialog.close();} }));

async function logout(discard=false) {
  if(!user){openLogin();return;}
  if(!discard&&(localPending()||$('participants-dialog').open)){showError('logout-error','');$('logout-dialog').showModal();return;}
  quitting=true;clearTimeout(saveTimer);uploadGeneration++;memberAvatarGeneration++;contentUploads.clear();memberAvatarUploading=false;memberSaving=false;updateContentStatus();$('logout-discard').disabled=true;showError('logout-error','');
  try{
    await Promise.allSettled([...pendingWrites,...(savingPromise?[savingPromise]:[])]);
    await api('/api/logout',{method:'POST',body:{}});
    sealPrivateView();toast('已退出登录');
  }catch(error){showError('logout-error',error.message);if(!$('logout-dialog').open)$('logout-dialog').showModal();}
  finally{quitting=false;$('logout-discard').disabled=false;updateExpenseControls();}
}
function clearLocalEdits(){
  clearTimeout(saveTimer);editedForms.clear();dirty.clear();revisions.clear();invalidInputs.clear();recovery=null;pendingRemote=null;saveFailed=false;
  pendingLeave=null;memberAvatarGeneration++;memberAvatarUploading=false;memberSaving=false;memberAvatarDraft='';editMemberId=null;
  contentUploads.clear();contentSaving=false;resetContentDraft();
  document.querySelectorAll('dialog[open]').forEach(dialog=>dialog.close());
  ['password-form','reset-password-form','member-form','expense-edit-form','advance-form'].forEach(id=>$(id).reset());
  showError('global-error','');renderSync();
}
$('auth-button').addEventListener('click',()=>{if(!user)openLogin();else logout();});
$('logout-discard').addEventListener('click',()=>logout(true));
$('login-form').addEventListener('submit',async event=> {
  event.preventDefault();const form=event.currentTarget;const button=form.querySelector('[type="submit"]');button.disabled=true;showError('login-error','');
  try {
    const values=Object.fromEntries(new FormData(form));
    const result=await api('/api/login',{method:'POST',body:values});
    authGeneration++;user=result.user;csrfToken=result.csrfToken;
    await loadPrivateData();form.reset();showError('access-error','');
    toast(`欢迎回来，${user.username}`);saveStatus('全部修改已保存');
  }
  catch(error){if(user)sealPrivateView();showError('login-error',error.message);}
  finally{button.disabled=false;}
});
$('global-error').addEventListener('click',event=> {if(event.target.id==='retry-save'){if(!user)openLogin();else if(recovery)openDraftRecovery();else flushSaves().catch(()=>{});}});
$('ledger-nav').addEventListener('click',()=>requestContentLeave(()=>switchView('ledger')));
$('releases-nav').addEventListener('click',()=>requestContentLeave(openReleases));
$('releases-retry').addEventListener('click',loadReleases);
async function openAdmin(tab=null,openAddForm=false) {
  if(!user){openLogin();return;}if(!canManageLedger())return;
  tab=tab??(canAccessAdminTab(adminTab)?adminTab:'members');
  if(!canAccessAdminTab(tab))return;
  if(invalidInputs.size){toast('请先修正标红的金额，再打开管理后台。');return;}
  const identity=authIdentity;
  try{
    await flushSaves();if(isAdmin())await loadAccounts();if(identity!==authIdentity||!canManageLedger())return;
    const action=()=>{
      if(identity!==authIdentity||!canAccessAdminTab(tab))return;
      renderAdmin();setAdminTab(tab);switchView('admin');
      if(openAddForm){
        const formId={members:'member',accounts:'account'}[tab];
        if(formId){$(`${formId}-add-details`).open=true;$(`${formId}-form`).querySelector('input').focus();}
      }
    };
    if(currentView==='admin'&&adminTab===tab)action();else requestContentLeave(action);
  }
  catch(error){showError('global-error',error.message);}
}
$('admin-nav').addEventListener('click',()=>openAdmin());
document.addEventListener('click',event=>{const button=event.target.closest('[data-open-admin-tab],[data-open-admin]');if(button)openAdmin(button.dataset.openAdminTab||null,button.hasAttribute('data-open-add-form'));});
$('return-bill').addEventListener('click',()=>switchView('ledger'));
$('member-form').addEventListener('submit',event=>{event.preventDefault();if(!canEditLedger())return;const form=event.currentTarget;const values=Object.fromEntries(new FormData(form));values.color=normalizeColor(values.color);adminAction(async()=>{state=await api('/api/admin/members',{method:'POST',body:{...values,version:state.version}});},form);});
$('account-form').addEventListener('submit',event=>{event.preventDefault();if(!isAdmin())return;const form=event.currentTarget,identity=authIdentity;const values=Object.fromEntries(new FormData(form));adminAction(async()=>{const result=await api('/api/admin/accounts',{method:'POST',body:values});if(identity===authIdentity&&isAdmin()){accountListGeneration++;accounts=result.accounts;}},form);});
function previewAllocation(target,cents,ids) {
  const people=(ledger||calculateLedger(state)).people;
  const selected=people.filter(item=>ids.has(item.id));
  const labels=paymentNames(people);
  const count=selected.length;
  let text='勾选参与人后预览每人金额';
  if(count){
    const extra=cents%count, base=Math.floor(cents/count);
    text=extra?`${selected.slice(0,extra).map(item=>labels.get(item.id)).join('、')}${extra>1?' 各':''} ${formatMoney(base+1)}，其余每人 ${formatMoney(base)}。尾差按成员顺序分配。`:`${count} 人分摊，每人 ${formatMoney(base)}`;
  }
  $(target).textContent=text;
}
function previewExpense(){
  $('expense-participant-count').textContent=`已选 ${expenseEditorDraft.size} 人`;
  const input=$('expense-edit-form').elements.amount.value;
  let cents;
  try{cents=parseAmount(input);}catch(error){
    $('expense-preview').textContent=input?error.message:'填写金额后预览每人分摊';
    return;
  }
  previewAllocation('expense-preview',cents,expenseEditorDraft);
}
$('expense-edit-form').elements.amount.addEventListener('input',previewExpense);
$('expense-previous').addEventListener('click',()=>{
  if(!canEditLedger()||expenseEditorSaving||editExpenseId||!state.expenses.length)return;
  expenseEditorDraft=new Set(state.expenses.at(-1).participantIds);
  editedForms.add('expense-edit-form');renderExpenseParticipantChoices();
});
function renderExpenseParticipantChoices() {
  const members=(ledger||calculateLedger(state)).people;
  const labels=paymentNames(members);
  $('expense-participant-list').innerHTML=members.map((member,index)=>`<label class="participant-option"><input type="checkbox" data-expense-member="${esc(member.id)}" ${expenseEditorDraft.has(member.id)?'checked':''}><span class="checkbox-box">${icon('check')}</span>${avatarMarkup(member,`picker-avatar color-${colorClass(member,index)}`)}<span class="participant-option-name">${esc(labels.get(member.id))}</span></label>`).join('');
  previewExpense();
}
async function openExpenseEditor(id=null) {
  if(!user){openLogin();return;}if(!canEditLedger()||expenseEditorSaving)return;
  try {
    await flushSaves();if(invalidInputs.size)throw new Error('请先修正标红的金额，再添加或编辑菜品。');
    if(!canEditLedger())return;
    if(!state.members.length){toast('请先添加参与聚餐的成员');await openAdmin('members',true);return;}
    const expense=id?state.expenses.find(item=>item.id===id):null;
    if(id&&!expense)throw new Error('这笔菜品或费用已被删除，请先同步账单。');
    editExpenseId=expense?.id||null;expenseEditorBillKey=gatheringKey(state);
    expenseEditorDraft=new Set(expense?expense.participantIds:state.members.map(member=>member.id));
    const form=$('expense-edit-form');form.reset();editedForms.delete(form.id);
    form.elements.title.value=expense?.title||'';form.elements.amount.value=expense?(expense.amountCents/100).toFixed(2):'';
    $('expense-edit-heading').textContent=expense?'编辑费用':'记一笔';
    $('expense-previous').hidden=Boolean(expense)||!state.expenses.length;
    $('expense-next').hidden=Boolean(expense);
    $('remove-dish').hidden=!expense||!isAdmin();
    $('expense-edit-save').textContent=expense?'保存修改':'保存';$('expense-edit-save').disabled=false;
    showError('expense-edit-error','');renderExpenseParticipantChoices();$('expense-dialog').showModal();form.elements.title.focus();
  }catch(error){toast(error.message);}
}
function setExpenseEditorParticipants(selected) {
  if(!canEditLedger()||expenseEditorSaving)return;
  expenseEditorDraft=new Set(selected?state.members.map(member=>member.id):[]);editedForms.add('expense-edit-form');renderExpenseParticipantChoices();
}
async function saveExpenseEditor(another=false) {
  if(!canEditLedger()||expenseEditorSaving||!$('expense-dialog').open)return;
  const form=$('expense-edit-form'),expenseId=editExpenseId,billKey=expenseEditorBillKey;
  showError('expense-edit-error','');expenseEditorSaving=true;$('expense-edit-save').disabled=true;$('expense-next').disabled=true;$('remove-dish').disabled=true;
  try {
    const title=form.elements.title.value.trim(),amountCents=parseAmount(form.elements.amount.value);
    if(!title)throw new Error('请填写菜品或费用名称。');
    const participantIds=[...state.members].sort((a,b)=>a.order-b.order).filter(member=>expenseEditorDraft.has(member.id)).map(member=>member.id);
    if(amountCents>0&&!participantIds.length)throw new Error('请至少勾选一位参与分摊的人。');
    if(expenseId&&amountCents<expensePaidCents(expenseId))throw new Error(`金额不能低于已记录垫付 ${formatMoney(expensePaidCents(expenseId))}。请先调整垫付记录。`);
    await flushSaves();if(invalidInputs.size)throw new Error('请先修正账单中标红的金额。');
    if(!canEditLedger())throw new Error('账单有更新，当前输入已保留。请关闭窗口处理最新账单后重试。');
    if(billKey!==gatheringKey(state))throw new Error('本次账单已被清空，请关闭窗口后重新添加。当前输入仍保留。');
    $('expense-dialog').inert=true;
    const remote=await api(`/api/admin/expenses${expenseId?`/${encodeURIComponent(expenseId)}`:''}`,{method:expenseId?'PATCH':'POST',body:{version:state.version,title,amountCents,participantIds}});
    $('expense-dialog').inert=false;
    if(!expenseId)$('dish-search').value='';
    acceptRemote(remote);saveStatus('全部修改已保存');
    if(another&&!expenseId&&$('expense-dialog').open){
      form.reset();editedForms.delete(form.id);
      expenseEditorDraft=new Set(state.members.map(member=>member.id));
      $('expense-previous').hidden=false;
      renderExpenseParticipantChoices();
      $('expense-preview').textContent=`已保存「${title}」。下一笔默认全员参与。`;
      form.elements.title.focus();
    }else{
      $('expense-dialog').close();toast(expenseId?'费用已更新':'已添加到本次账单');
    }
  }catch(error){
    if(error.status===409&&error.data.state)receiveConflict(error.data.state);
    showError('expense-edit-error',error.status===409?'账单已更新，当前输入已保留。请关闭窗口，核对最新账单后再添加或编辑。':error.message);
  }finally{$('expense-dialog').inert=false;expenseEditorSaving=false;$('expense-edit-save').disabled=false;$('expense-next').disabled=false;$('remove-dish').disabled=false;}
}
async function deleteExpense(id) {
  if(!isAdmin()||!canEditLedger())return;
  const expense=state.expenses.find(item=>item.id===id);if(!expense)return;
  if(expensePaidCents(id)){showError('expense-edit-error','请先在「去结算」中删除这笔费用的垫付记录。');return;}
  if(!confirm(`删除「${expense.title}」？所有人的应付金额将重新计算。`))return;
  $('expense-dialog').close();
  await adminAction(async()=>{state=await api(`/api/admin/expenses/${encodeURIComponent(id)}`,{method:'DELETE',body:{version:state.version}});});
}
async function openResetBill() {
  if(!isAdmin()||!canEditLedger()||resetBillSaving)return;
  try {
    await flushSaves();if(invalidInputs.size)throw new Error('请先修正标红的金额，再清空账单。');
    if(!isAdmin()||!canEditLedger())return;
    resetBillVersion=state.version;resetBillKey=gatheringKey(state);
    $('reset-bill-summary').textContent=`将删除本次 ${state.expenses.length} 笔菜品或费用${state.advances?.length?`和 ${state.advances.length} 笔垫付记录`:''}。现有 ${state.members.length} 位成员和登录账户会保留，清空后可以直接记下一次聚餐。此操作不能撤销。`;
    showError('reset-bill-error','');$('reset-bill-confirm').disabled=false;$('reset-bill-dialog').showModal();
  }catch(error){toast(error.message);}
}
async function confirmResetBill() {
  if(!isAdmin()||!canEditLedger()||resetBillSaving||!$('reset-bill-dialog').open)return;
  const version=resetBillVersion,billKey=resetBillKey;resetBillSaving=true;$('reset-bill-confirm').disabled=true;showError('reset-bill-error','');
  try {
    await flushSaves();if(invalidInputs.size)throw new Error('请先修正账单中的金额。');
    if(!isAdmin()||!canEditLedger())throw new Error('账单有更新，请取消后核对再清空。');
    if(billKey!==gatheringKey(state))throw new Error('本次账单已发生变化，请取消后核对再清空。');
    const remote=await api('/api/admin/bill/reset',{method:'POST',body:{version}});
    dirty.clear();revisions.clear();invalidInputs.clear();$('reset-bill-dialog').close();acceptRemote(remote);saveStatus('本次账单已清空');toast('账单已清空，成员已保留');
  }catch(error){if(error.status===409&&error.data.state)receiveConflict(error.data.state);showError('reset-bill-error',error.status===409?'账单已更新，请取消后核对再清空。':error.message);}
  finally{resetBillSaving=false;$('reset-bill-confirm').disabled=false;}
}
$('add-expense').addEventListener('click',()=>state&&!state.members.length?openAdmin('members',true):openExpenseEditor());
$('remove-dish').addEventListener('click',()=>{if(editExpenseId&&!expenseEditorSaving)deleteExpense(editExpenseId);});
$('expense-select-all').addEventListener('click',()=>setExpenseEditorParticipants(true));
$('expense-select-none').addEventListener('click',()=>setExpenseEditorParticipants(false));
$('expense-participant-list').addEventListener('change',event=>{
  const input=event.target.closest('[data-expense-member]');if(!input||!canEditLedger()||expenseEditorSaving)return;
  if(input.checked)expenseEditorDraft.add(input.dataset.expenseMember);else expenseEditorDraft.delete(input.dataset.expenseMember);
  editedForms.add('expense-edit-form');previewExpense();
});
$('expense-edit-form').addEventListener('submit',event=>{event.preventDefault();saveExpenseEditor(event.submitter?.id==='expense-next');});
$('expense-dialog').addEventListener('cancel',event=>{if(expenseEditorSaving)event.preventDefault();});
$('expense-dialog').addEventListener('close',()=>{editedForms.delete('expense-edit-form');editExpenseId=null;expenseEditorBillKey=null;expenseEditorDraft.clear();$('expense-edit-form').reset();});
$('reset-bill').addEventListener('click',openResetBill);$('reset-bill-confirm').addEventListener('click',confirmResetBill);
$('reset-bill-dialog').addEventListener('close',()=>{resetBillVersion=null;resetBillKey=null;});

function renderMemberAvatarPreview() {
  const member={name:$('member-edit-form').elements.name.value,avatarUrl:memberAvatarDraft};
  $('member-avatar-preview').innerHTML=avatarSource(member)?`<img src="${esc(avatarSource(member))}" alt="">`:esc(member.name.slice(-1)||'人');
  $('member-avatar-preview').className=`avatar member-avatar-preview color-${colorClass({color:$('member-edit-form').elements.color.value})}`;
  $('member-avatar-remove').disabled=memberSaving||memberAvatarUploading||!memberAvatarDraft;
  $('member-avatar-input').disabled=memberSaving||memberAvatarUploading;
  $('member-avatar-upload-label').dataset.disabled=String(memberSaving||memberAvatarUploading);
  $('member-edit-form').querySelector('[type="submit"]').disabled=memberSaving||memberAvatarUploading;
}
function openMemberEditor(member) {
  memberAvatarGeneration++;memberAvatarUploading=false;memberSaving=false;editMemberId=member.id;memberAvatarDraft=avatarSource(member);
  const form=$('member-edit-form');form.elements.name.value=member.name;form.elements.note.value=member.note||'';form.elements.color.value=member.color.toUpperCase();if(!form.elements.color.value)form.elements.color.value='#50837A';
  $('member-avatar-input').value='';$('member-avatar-status').textContent='PNG / JPEG / WebP，最多 5 MB';showError('member-edit-error','');renderMemberAvatarPreview();$('member-dialog').showModal();
}
$('admin-members').addEventListener('click',event=> {
  if(!canEditLedger())return;
  const edit=event.target.closest('[data-edit-member]'),remove=event.target.closest('[data-delete-member]');
  if(edit){const member=state.members.find(item=>item.id===edit.dataset.editMember);if(member)openMemberEditor(member);}
  if(remove&&isAdmin()){const member=state.members.find(item=>item.id===remove.dataset.deleteMember);if(confirm(`删除聚餐成员「${member.name}」？其参与的费用将由其余参与者重新分摊。`))adminAction(async()=>{state=await api(`/api/admin/members/${encodeURIComponent(member.id)}`,{method:'DELETE',body:{version:state.version}});});}
});
$('member-edit-form').addEventListener('input',event=>{if(['name','color'].includes(event.target.name))renderMemberAvatarPreview();});
$('member-avatar-remove').addEventListener('click',()=>{if(memberAvatarUploading||memberSaving)return;memberAvatarDraft='';$('member-avatar-status').textContent='保存成员后移除头像';renderMemberAvatarPreview();});
$('member-avatar-input').addEventListener('change',async event=>{
  const input=event.target,file=input.files[0];if(!canEditLedger()||!file||memberAvatarUploading||memberSaving)return;showError('member-edit-error','');
  if(!['image/png','image/jpeg','image/webp'].includes(file.type)||!file.size||file.size>5*1024*1024){showError('member-edit-error','请选择不超过 5 MB 的 PNG、JPEG 或 WebP 图片。');input.value='';return;}
  const generation=memberAvatarGeneration,memberId=editMemberId;memberAvatarUploading=true;$('member-avatar-status').textContent='正在上传头像…';renderMemberAvatarPreview();
  try{
    const response=await trackedFetch('/api/member-avatars',{method:'POST',credentials:'same-origin',headers:{'Content-Type':file.type,'x-csrf-token':csrfToken},body:file});
    const result=await response.json().catch(()=>({}));if(!response.ok)throw Object.assign(new Error(result.message||'头像上传失败，请重试。'),{status:response.status});
    if(generation!==memberAvatarGeneration||memberId!==editMemberId||!$('member-dialog').open)return;
    if(!avatarSource({avatarUrl:result.url}))throw new Error('上传结果无效，请重新选择头像。');
    memberAvatarDraft=result.url;$('member-avatar-status').textContent='头像已上传，保存成员后生效';
  }catch(error){
    if(generation!==memberAvatarGeneration)return;showError('member-edit-error',error.message);$('member-avatar-status').textContent='上传失败，原头像保留';
    if(error.status===401){user=null;csrfToken='';renderAuth();}
  }finally{if(generation===memberAvatarGeneration){memberAvatarUploading=false;input.value='';renderMemberAvatarPreview();}}
});
$('member-dialog').addEventListener('close',()=>{memberAvatarGeneration++;memberAvatarUploading=false;editMemberId=null;});
$('member-edit-form').addEventListener('submit',async event=> {
  event.preventDefault();if(!canEditLedger()||memberAvatarUploading||memberSaving||!editMemberId)return;
  const form=event.currentTarget,memberId=editMemberId,generation=memberAvatarGeneration,values={...Object.fromEntries(new FormData(event.currentTarget)),avatarUrl:memberAvatarDraft};memberSaving=true;renderMemberAvatarPreview();showError('member-edit-error','');
  try{await flushSaves();if(invalidInputs.size)throw new Error('请先修正账单中的金额，或放弃修改。');state=await api(`/api/admin/members/${encodeURIComponent(memberId)}`,{method:'PATCH',body:{...values,version:state.version}});serverState=structuredClone(state);renderExpenses();renderAdmin();if(generation===memberAvatarGeneration){$('member-dialog').close();toast('成员信息已更新');}}
  catch(error){
    if(error.status===409&&error.data.state){receiveConflict(error.data.state);if(generation===memberAvatarGeneration)showError('member-edit-error','账单已更新，成员输入仍保留。关闭此窗口处理最新账单后，可再次编辑成员。');}
    else if(generation===memberAvatarGeneration)showError('member-edit-error',error.message);
  }
  finally{if(generation===memberAvatarGeneration){memberSaving=false;renderMemberAvatarPreview();}}
});

async function loadAccounts() {
  if(!isAdmin())return;
  const identity=authIdentity,generation=++accountListGeneration;
  const result=await api('/api/admin/accounts');
  if(identity===authIdentity&&generation===accountListGeneration&&isAdmin())accounts=result.accounts;
}
function closeAccountEditor() {
  accountEditGeneration++;editAccountId=null;accountSaving=false;
  if($('account-dialog').open)$('account-dialog').close();
  $('account-edit-form').reset();showError('account-edit-error','');
  $('account-edit-form').elements.role.querySelector('option[value="editor"]').disabled=false;
  $('account-edit-note').textContent='';$('account-edit-save').disabled=false;
}
function updateAccountEditNote() {
  const account=accounts.find(item=>item.id===editAccountId);if(!account)return;
  const self=account.id===user?.id,form=$('account-edit-form');
  const lastAdmin=account.role==='admin'&&accounts.filter(item=>item.role==='admin').length===1;
  const changed=form.elements.username.value.trim()!==account.username||form.elements.role.value!==account.role;
  $('account-edit-note').textContent=`${lastAdmin?'至少保留一位管理员，此账户不能改为编辑者。 ':''}${self?'保存修改后你将退出登录，请用最新用户名和原密码重新登录。':'保存修改后，该账户需要用最新用户名和原密码重新登录。'}`;
  $('account-edit-save').textContent=self&&changed?'保存并退出登录':'保存账户';
}
function openAccountEditor(account) {
  if(!isAdmin())return;
  closeAccountEditor();editAccountId=account.id;
  const form=$('account-edit-form');form.elements.username.value=account.username;form.elements.role.value=account.role;
  form.elements.role.querySelector('option[value="editor"]').disabled=account.role==='admin'&&accounts.filter(item=>item.role==='admin').length===1;
  updateAccountEditNote();$('account-dialog').showModal();
}
function accountSessionEnded() {
  sealPrivateView();toast('账户已更新。请使用最新用户名和原密码重新登录。');
}
$('account-edit-form').addEventListener('input',updateAccountEditNote);
$('account-edit-form').addEventListener('change',updateAccountEditNote);
$('account-dialog').addEventListener('close',()=>{accountEditGeneration++;editAccountId=null;accountSaving=false;$('account-edit-form').reset();showError('account-edit-error','');});
$('account-edit-form').addEventListener('submit',async event=>{
  event.preventDefault();if(!isAdmin()||accountSaving||!editAccountId)return;
  const identity=authIdentity,generation=accountEditGeneration,accountId=editAccountId,form=event.currentTarget;
  const body={username:form.elements.username.value.trim(),role:form.elements.role.value};
  accountSaving=true;$('account-edit-save').disabled=true;showError('account-edit-error','');
  try {
    await flushSaves();if(invalidInputs.size)throw new Error('请先修正账单中的金额，或放弃修改。');if(identity!==authIdentity||!isAdmin())return;
    const result=await api(`/api/admin/accounts/${encodeURIComponent(accountId)}`,{method:'PATCH',body});
    if(identity!==authIdentity||!isAdmin())return;
    if(result.sessionRevoked){accountSessionEnded();return;}
    await loadAccounts();if(identity!==authIdentity||!isAdmin())return;
    renderAdmin();if(generation===accountEditGeneration){closeAccountEditor();toast('账户信息已更新，密码保持不变');}
  } catch(error) {
    if(identity===authIdentity&&isAdmin()&&generation===accountEditGeneration)showError('account-edit-error',error.message);
  } finally {
    if(generation===accountEditGeneration){accountSaving=false;$('account-edit-save').disabled=false;}
  }
});
$('admin-accounts').addEventListener('click',event=>{
  if(!isAdmin())return;
  const edit=event.target.closest('[data-edit-account]'),remove=event.target.closest('[data-delete-account]');
  if(edit){const account=accounts.find(item=>item.id===edit.dataset.editAccount);if(account)openAccountEditor(account);}
  if(remove){const account=accounts.find(item=>item.id===remove.dataset.deleteAccount),identity=authIdentity;if(account&&confirm(`删除登录账户「${account.username}」？该账户将立即无法继续编辑。`))adminAction(async()=>{const result=await api(`/api/admin/accounts/${encodeURIComponent(account.id)}`,{method:'DELETE',body:{}});if(identity===authIdentity&&isAdmin()){accountListGeneration++;accounts=result.accounts;}});}
});
function clearCopy(){
  $('copy-feedback').textContent='';
  $('copy-fallback').value='';
  $('copy-fallback').hidden=true;
}
function paymentNames(people){
  const cleanName=name=>name.replace(/[\u0000-\u001f\u007f\u2028-\u202e\u2066-\u2069]/g,' ').trim();
  const labels=people.map(person=>cleanName(person.name));
  return new Map(people.map((person,index)=>{
    const name=labels[index];
    const label=labels.indexOf(name)===labels.lastIndexOf(name)?name:`${name}（成员 ${index+1}）`;
    return [person.id,label];
  }));
}
function billText(){
  const names=paymentNames(ledger.people);
  const lines=[`${content.texts.gatheringName} · 合计 ${formatMoney(ledger.totalCents)}`,'','各自应付'];
  for(const p of ledger.people){
    if(!p.items.some(item=>item.participating)&&!p.paidCents)continue;
    lines.push(`${names.get(p.id)}  ${formatMoney(p.totalCents)}${p.paidCents?'（已垫付 '+formatMoney(p.paidCents)+'）':''}`);
  }
  if(ledger.settlementReady){
    lines.push('',ledger.settlements.length?'建议转账':'已抵清，无需转账');
    for(const t of ledger.settlements){
      lines.push(`${names.get(t.fromMemberId)} → ${names.get(t.toMemberId)}  ${formatMoney(t.amountCents)}`);
    }
  }else if(ledger.totalCents){
    lines.push('','垫付尚未记全，以上为各人分摊金额。');
  }
  return lines.join('\n');
}
function ensureCurrentBill(){
  if(!user||!ledger||!ledger.balanced||!canEditLedger()||pendingRemote||dirty.size||invalidInputs.size||savingPromise)
    throw new Error('账单有变动，请关闭窗口，核对最新账单后再结算。');
}
$('settlement-section').addEventListener('click',async()=>{
  try{
    if(invalidInputs.size)throw new Error('请先修正标红的金额。');
    await flushSaves();ensureCurrentBill();
    const generation=authGeneration;
    const latest=await api('/api/state');
    if(generation!==authGeneration||currentView!=='ledger'||modalEditing()||!state?.expenses.length)return;
    ensureCurrentBill();
    if(latest.version<state.version){toast('账单正在更新，请重新确认。');return;}
    if(latest.version>state.version){
      acceptRemote(latest);toast('其他人更新了账单，请核对金额后再结算。');return;
    }
    $('record-details').open=false;
    $('settle-dialog').showModal();renderAdvances();
  }catch(error){toast(error.message);}
});
$('settle-dialog').addEventListener('cancel',event=>{if(coverSaving)event.preventDefault();});
$('settle-dialog').addEventListener('close',()=>{
  clearCopy();showError('cover-error','');
  $('cover-payer').innerHTML='';
  for(const id of ['settlement-summary','settlement-plan','advance-list'])$(id).innerHTML='';
});
$('copy-bill').addEventListener('click',async()=>{
  clearCopy();
  try{ensureCurrentBill();}catch(error){$('copy-feedback').textContent=error.message;return;}
  const text=billText(), generation=authGeneration, version=state.version;
  try{
    await navigator.clipboard.writeText(text);
    if(generation===authGeneration&&version===state?.version&&!pendingRemote)$('copy-feedback').textContent='已复制，可粘贴到群聊。';
  }catch{
    if(generation!==authGeneration||version!==state?.version||pendingRemote||!$('settle-dialog').open)return;
    $('copy-feedback').textContent='请手动复制下方文字。';
    $('copy-fallback').hidden=false;$('copy-fallback').value=text;$('copy-fallback').select();
  }
});
let coverSaving=false;
$('cover-form').addEventListener('submit',async event=>{
  event.preventDefault();if(coverSaving||!$('settle-dialog').open)return;
  const memberId=$('cover-payer').value;
  if(!memberId||!ledger?.unrecordedCents)return;
  try{
    ensureCurrentBill();
    const version=state.version;
    coverSaving=true;$('settle-dialog').inert=true;$('cover-save').disabled=true;$('cover-payer').disabled=true;
    $('add-advance').disabled=true;$('copy-bill').disabled=true;$('record-details').inert=true;
    showError('cover-error','');
    const remote=await api('/api/admin/bill/cover',{method:'POST',body:{version,memberId}});
    acceptRemote(remote);
    $('settle-dialog').scrollTop=0;
  }catch(error){
    if(error.status===409&&error.data.state)receiveConflict(error.data.state);
    if(user)showError('cover-error',error.message);
  }finally{
    coverSaving=false;$('settle-dialog').inert=false;$('cover-save').disabled=Boolean(pendingRemote);$('cover-payer').disabled=false;
    $('add-advance').disabled=false;$('copy-bill').disabled=false;$('record-details').inert=false;
  }
});
function renderSettlementControls(advances){
  $('settlement-section').hidden=!state.expenses.length;
  if(!$('settle-dialog').open)return;
  clearCopy();showError('cover-error','');
  $('cover-save').disabled=coverSaving;
  $('cover-form').hidden=!canEditLedger()||!ledger.unrecordedCents;
  $('add-advance').hidden=$('cover-form').hidden;
  $('cover-label').textContent=advances.length?'剩余金额由谁垫付？':'谁付了整单？';
  const labels=paymentNames(ledger.people);
  $('cover-payer').innerHTML='<option value="">选择付款人</option>'+ledger.people.map(person=>
    `<option value="${esc(person.id)}">${esc(labels.get(person.id))}</option>`).join('');
  $('cover-save').textContent=`确认垫付 ${formatMoney(ledger.unrecordedCents)}`;
  $('record-details').hidden=!advances.length;
  $('record-label').textContent=`垫付记录（${advances.length}）`;
}
function renderAdvances() {
  if(!state||!ledger)return;
  const advances=state.advances||[];
  renderSettlementControls(advances);
  if(!$('settle-dialog').open)return;
  $('settlement-summary').innerHTML=`<div><span>总费用</span><strong>${formatMoney(ledger.totalCents)}</strong></div><div><span>已垫付</span><strong>${formatMoney(ledger.paidCents||0)}</strong></div><div><span>待补记</span><strong>${formatMoney(ledger.unrecordedCents??ledger.totalCents)}</strong></div>`;
  $('settlement-plan').innerHTML=settlementMarkup(ledger);
  const labels=paymentNames(ledger.people);
  $('advance-list').innerHTML=advances.length?advances.map(item=>`<article class="advance-row"><span class="expense-icon">${icon('coins')}</span><div class="admin-row-info"><strong>${esc(labels.get(item.memberId)||'未知成员')} · ${formatMoney(item.amountCents)}</strong><p>${esc(state.expenses.find(e=>e.id===item.expenseId)?.title||'费用')}${item.note?` · ${esc(item.note)}`:''}</p></div>${canEditLedger()?`<div class="admin-row-actions"><button class="admin-edit" data-edit-advance="${esc(item.id)}">编辑</button>${isAdmin()?`<button class="admin-delete" data-delete-advance="${esc(item.id)}">删除</button>`:''}</div>`:''}</article>`).join(''):'<p class="admin-empty">还没有垫付记录。记录实际付款人后，可核对每个人应收或待付的金额。</p>';
}
function settlementMarkup(calculated) {
  const names=paymentNames(calculated.people);
  if(!calculated.totalCents)return '<p class="settlement-notice">尚无费用，无需结算。</p>';
  if(!calculated.settlementReady)return '<p class="settlement-notice">记全垫付后，就能看到谁该转给谁。</p>';
  if(!calculated.settlements?.length)return '<p class="settlement-notice success">所有人的垫付与分摊份额相抵，无需互相转账。</p>';
  return `<div class="settlement-ready"><strong>结算建议</strong><p>根据各人垫付和应付金额抵扣，仅供核对。</p>${calculated.settlements.map(item=>`<div class="settlement-transfer"><span>${esc(names.get(item.fromMemberId)||'成员')} <span aria-hidden="true">→</span> ${esc(names.get(item.toMemberId)||'成员')}</span><strong>${formatMoney(item.amountCents)}</strong></div>`).join('')}</div>`;
}
function openAdvanceEditor(id=null) {
  if(!canEditLedger()||coverSaving||pendingRemote)return;
  const entry=(state.advances||[]).find(item=>item.id===id),form=$('advance-form');editAdvanceId=entry?.id||null;form.reset();
  $('advance-heading').textContent=entry?'编辑垫付记录':'记录垫付';
  form.elements.expenseId.innerHTML=state.expenses.map(item=>`<option value="${esc(item.id)}">${esc(item.title)}</option>`).join('');
  const names=paymentNames(ledger.people);
  form.elements.memberId.innerHTML=ledger.people.map(item=>`<option value="${esc(item.id)}">${esc(names.get(item.id))}</option>`).join('');
  if(!entry){
    form.elements.expenseId.value=ledger.expenses.find(exp=>exp.unrecordedCents>0)?.id||'';
    form.elements.memberId.innerHTML='<option value="">选择付款人</option>'+form.elements.memberId.innerHTML;
  }
  if(entry){form.elements.expenseId.value=entry.expenseId;form.elements.memberId.value=entry.memberId;form.elements.amount.value=(entry.amountCents/100).toFixed(2);form.elements.note.value=entry.note||'';}
  showError('advance-error','');updateAdvanceCapacity();$('advance-dialog').showModal();
}
function updateAdvanceCapacity(){
  const expense=state?.expenses.find(item=>item.id===$('advance-form').elements.expenseId.value);
  const paid=(state?.advances||[]).filter(item=>item.expenseId===expense?.id&&item.id!==editAdvanceId).reduce((sum,item)=>sum+item.amountCents,0);
  $('fill-capacity').disabled=!expense||expense.amountCents<=paid;
  $('fill-capacity').dataset.cents=String(expense?expense.amountCents-paid:0);
  $('advance-capacity').textContent=expense?`本笔费用 ${formatMoney(expense.amountCents)}，其余垫付已记 ${formatMoney(paid)}，最多可录 ${formatMoney(expense.amountCents-paid)}。`:'请先添加费用与聚餐成员。';
}
async function loadSessions(){
  if(!user)return;const identity=authIdentity;$('sessions-refresh').disabled=true;showError('sessions-error','');
  try{const result=await api('/api/account/sessions');if(identity!==authIdentity)return;$('sessions-list').innerHTML=result.sessions.map(item=>`<article class="session-row"><div><strong>${esc(item.loginIp||'未知 IP')} ${item.current?'<span class="status-pill">当前登录</span>':''}</strong><p>登录 ${esc(auditTime(Number(item.issuedAt)*1000))}<br>到期 ${esc(auditTime(Number(item.expiresAt)*1000))}</p></div><button class="admin-delete" type="button" data-revoke-session="${esc(item.id)}" data-current-session="${Boolean(item.current)}">${item.current?'退出当前设备':'撤销登录'}</button></article>`).join('')||'<p class="admin-empty">没有有效登录记录。</p>';}
  catch(error){showError('sessions-error',error.message);}finally{$('sessions-refresh').disabled=false;}
}
async function finishSecurityLogout(message){
  sealPrivateView();toast(message);
}
$('sync-refresh').addEventListener('click',()=>syncRemote(true));$('review-update').addEventListener('click',openDraftRecovery);
$('draft-use-server').addEventListener('click',()=>$('draft-list').querySelectorAll('[data-restore-draft]').forEach(input=>input.checked=false));
$('draft-use-local').addEventListener('click',()=>$('draft-list').querySelectorAll('[data-restore-draft]').forEach(input=>input.checked=!input.disabled));
$('draft-confirm').addEventListener('click',async()=>{
  if(!recovery)return;showError('draft-error','');
  const selected=new Set([...$('draft-list').querySelectorAll('[data-restore-draft]:checked')].map(input=>input.dataset.restoreDraft));
  try{
    // Refresh immediately before applying a choice, so deleted or cleared bill drafts cannot be restored.
    const latest=await api('/api/state'),original=recovery.drafts;
    if(latest.version!==recovery.remote.version){pendingRemote=latest;recovery.remote=latest;openDraftRecovery();showError('draft-error','账单刚刚又有更新，请根据最新数据重新确认。');return;}
    const result=reconcileDrafts(latest,original,selected);clearTimeout(saveTimer);dirty.clear();invalidInputs.clear();revisions.clear();
    serverState=structuredClone(latest);state=result.state;recovery=null;pendingRemote=null;saveFailed=false;$('draft-dialog').close();
    renderExpenses();renderAdmin();
    for(const id of result.restored){const draft=original.find(item=>item.id===id),inspection=inspectDraft(latest,draft);if(inspection.merged.amountCents!==inspection.expense.amountCents||JSON.stringify(inspection.merged.participantIds)!==JSON.stringify(inspection.expense.participantIds)){revisions.set(id,1);dirty.set(id,1);}if(result.rawInputs.has(id)){const input=document.querySelector(`[data-amount="${CSS.escape(id)}"]`);input.value=result.rawInputs.get(id);fieldError(id,'原始输入已恢复，请检查金额后再保存。');}}
    renderSummary();renderSync();saveStatus(invalidInputs.size?'草稿已恢复 · 请检查金额':dirty.size?'正在恢复草稿…':'已同步最新账单',invalidInputs.size?'error':'');
    if(dirty.size)flushSaves().catch(()=>{});
  }catch(error){showError('draft-error',error.message);}
});
$('fill-capacity').addEventListener('click',()=>{
  updateAdvanceCapacity();
  $('advance-form').elements.amount.value=(Number($('fill-capacity').dataset.cents)/100).toFixed(2);
});
$('add-advance').addEventListener('click',()=>openAdvanceEditor());$('advance-form').elements.expenseId.addEventListener('change',updateAdvanceCapacity);
$('advance-dialog').addEventListener('close',()=>{editAdvanceId=null;$('advance-form').reset();});
$('advance-form').addEventListener('submit',async event=>{
  event.preventDefault();if(!canEditLedger())return;const form=event.currentTarget,button=form.querySelector('[type="submit"]'),id=editAdvanceId;button.disabled=true;showError('advance-error','');
  try{await flushSaves();if(invalidInputs.size)throw new Error('请先修正账单中的金额。');const values=Object.fromEntries(new FormData(form)),amountCents=parseAmount(values.amount);if(amountCents<=0)throw new Error('垫付金额必须大于零。');const remote=await api(`/api/admin/advances${id?`/${encodeURIComponent(id)}`:''}`,{method:id?'PATCH':'POST',body:{version:state.version,expenseId:values.expenseId,memberId:values.memberId,amountCents,note:values.note}});$('advance-dialog').close();acceptRemote(remote);toast('垫付记录已保存');}
  catch(error){if(error.status===409&&error.data.state)receiveConflict(error.data.state);showError('advance-error',error.message);}finally{button.disabled=false;}
});
$('advance-list').addEventListener('click',event=>{const edit=event.target.closest('[data-edit-advance]'),remove=event.target.closest('[data-delete-advance]');if(edit)openAdvanceEditor(edit.dataset.editAdvance);if(remove&&isAdmin()&&canEditLedger()&&confirm('删除这笔垫付记录？结算建议会重新计算。'))adminAction(async()=>{state=await api(`/api/admin/advances/${encodeURIComponent(remove.dataset.deleteAdvance)}`,{method:'DELETE',body:{version:state.version}});});});
$('sessions-refresh').addEventListener('click',loadSessions);
$('password-form').addEventListener('submit',async event=>{
  event.preventDefault();if(!user)return;const form=event.currentTarget,button=form.querySelector('[type="submit"]');showError('password-error','');
  if(form.elements.newPassword.value!==form.elements.confirmPassword.value){showError('password-error','两次输入的新密码不一致。');return;}
  if(!confirm('修改密码会退出此账号的全部设备，确认继续？'))return;button.disabled=true;
  try{await flushSaves();if(invalidInputs.size)throw new Error('请先修正金额，或放弃修改并重新登录后再修改密码。');await api('/api/account/password',{method:'POST',body:{currentPassword:form.elements.currentPassword.value,newPassword:form.elements.newPassword.value}});form.reset();await finishSecurityLogout('密码已修改，请使用新密码重新登录。');}
  catch(error){showError('password-error',error.message);}finally{button.disabled=false;}
});
$('admin-accounts').addEventListener('click',event=>{const button=event.target.closest('[data-reset-password]');if(!button||!isAdmin())return;const account=accounts.find(item=>item.id===button.dataset.resetPassword);if(!account)return;resettingAccountId=account.id;$('reset-password-form').reset();$('reset-password-description').textContent=`重设「${account.username}」的密码会退出该账号的全部设备。请输入你自己的管理员密码进行验证。`;showError('reset-password-error','');$('reset-password-dialog').showModal();});
$('reset-password-dialog').addEventListener('close',()=>{resettingAccountId=null;$('reset-password-form').reset();});
$('reset-password-form').addEventListener('submit',async event=>{
  event.preventDefault();if(!isAdmin()||!resettingAccountId)return;const form=event.currentTarget,button=form.querySelector('[type="submit"]'),id=resettingAccountId;showError('reset-password-error','');
  if(form.elements.newPassword.value!==form.elements.confirmPassword.value){showError('reset-password-error','两次输入的新密码不一致。');return;}button.disabled=true;
  try{await flushSaves();if(invalidInputs.size)throw new Error('请先修正账单金额。');const result=await api(`/api/admin/accounts/${encodeURIComponent(id)}/password`,{method:'POST',body:{adminPassword:form.elements.adminPassword.value,newPassword:form.elements.newPassword.value}});$('reset-password-dialog').close();if(result.sessionRevoked)await finishSecurityLogout('密码已重设，请使用新密码重新登录。');else toast('密码已重设，该账户的全部设备已退出。');}
  catch(error){showError('reset-password-error',error.message);}finally{button.disabled=false;}
});
$('sessions-list').addEventListener('click',async event=>{const button=event.target.closest('[data-revoke-session]');if(!button||!user)return;const current=button.dataset.currentSession==='true';if(current&&localPending()){showError('sessions-error','当前有未保存的输入，请用右上角退出并放弃修改，或先完成保存。');return;}if(!confirm(current?'确认退出当前设备？':'确认撤销这次登录？'))return;button.disabled=true;try{await api(`/api/account/sessions/${encodeURIComponent(button.dataset.revokeSession)}`,{method:'DELETE',body:{}});if(current)await finishSecurityLogout('当前设备已退出登录。');else{toast('已撤销该次登录。');loadSessions();}}catch(error){showError('sessions-error',error.message);button.disabled=false;}});
$('sessions-revoke-all').addEventListener('click',async()=>{if(!user||!confirm('确认退出该账号的全部设备（包括当前设备）？'))return;try{await flushSaves();if(invalidInputs.size)throw new Error('请先修正金额，或使用右上角退出并放弃修改。');await api('/api/account/sessions/revoke-all',{method:'POST',body:{}});await finishSecurityLogout('该账号的全部设备已退出。');}catch(error){showError('sessions-error',error.message);}});
document.addEventListener('click',event=>{const reset=event.target.closest('[data-reset-form]');if(!reset)return;const id=reset.dataset.resetForm;editedForms.delete(id);$(id).reset();toast('已清空未提交的表单输入');});
document.addEventListener('input',event=>{const form=event.target.closest('form');if(form&&['member-form','expense-edit-form'].includes(form.id))editedForms.add(form.id);});
window.addEventListener('pageshow',event=>{if(event.persisted)init();});
window.addEventListener('focus',()=>syncRemote());document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncRemote();});
setInterval(()=>syncRemote(),5000);

window.addEventListener('beforeunload',event=>{if(editedForms.size||recovery||dirty.size||savingPromise||invalidInputs.size||pageContentDirty()||contentUploads.size||contentSaving){event.preventDefault();event.returnValue='';}});
window.addEventListener('online',()=>{if(user&&dirty.size)flushSaves().catch(()=>{});});

function sealPrivateView() {
  authGeneration++;user=null;csrfToken='';
  clearCopy();$('dish-search').value='';$('cover-payer').innerHTML='';
  for(const id of ['cover-save','expense-preview','picker-preview','record-label','cover-error','advance-error','expense-edit-error','login-error','toast'])$(id).textContent='';
  $('toast').hidden=true;$('login-error').hidden=true;
  $('fill-capacity').dataset.cents='0';
  $('record-details').open=false;
  $('member-add-details').open=false;
  $('account-add-details').open=false;
  for(const id of ['admin-error','member-edit-error','sessions-error','account-edit-error','reset-password-error','password-error','reset-bill-error','participants-error','draft-error'])showError(id,'');
  clearLocalEdits();closeAccountEditor();resetAuditLogs();accountListGeneration++;
  state=null;serverState=null;ledger=null;accounts=[];lastSyncAt=null;syncError='';
  participantDraft.clear();expenseEditorDraft.clear();detailMemberId=null;
  content=copyContent(DEFAULT_CONTENT);contentDraft=copyContent(DEFAULT_CONTENT);contentLoaded=false;contentConflict=null;
  ['people-grid','expense-grid','admin-members','admin-accounts','detail-content','participants-list','expense-participant-list','draft-list','sessions-list','advance-list','settlement-plan','settlement-summary','member-avatar-preview'].forEach(id=>$(id).innerHTML='');
  ['member-edit-form','account-form','account-edit-form','login-form','content-form','participants-form'].forEach(id=>$(id).reset());
  $('member-avatar-input').value='';$('advance-form').elements.expenseId.innerHTML='';$('advance-form').elements.memberId.innerHTML='';
  ['hero-total','bar-total','bar-allocated','balance-difference','participants-heading','participants-remainder','reset-password-description','reset-bill-summary','advance-capacity'].forEach(id=>$(id).textContent='');
  $('access-error').hidden=true;$('content-load-error').hidden=true;$('settlement-section').hidden=true;$('people-section').hidden=true;
  applyContent();renderContentEditor();renderAuth();switchView(currentView==='releases'?'releases':'ledger');saveStatus('请登录查看账单');
}
async function loadPrivateData() {
  const generation=authGeneration;
  const [remote,page]=await Promise.all([api('/api/state'),api('/api/content')]);
  if(generation!==authGeneration||!user)return;
  content=copyContent(page);contentDraft=copyContent(page);contentLoaded=true;
  applyContent();renderContentEditor();acceptRemote(remote);renderAuth();
  $('content-load-error').hidden=true;showError('global-error','');
}

async function init(){
  sealPrivateView();
  try {
    const session=await api('/api/session');
    if(!session.user)return;
    authGeneration++;user=session.user;csrfToken=session.csrfToken||'';
    await loadPrivateData();saveStatus('全部修改已保存');
  } catch(error){sealPrivateView();showError('access-error',error.message);}
}
init();
