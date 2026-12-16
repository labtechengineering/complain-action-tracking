(()=>{'use strict';const $=id=>document.getElementById(id), esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const jobId=new URLSearchParams(location.search).get('id')||new URLSearchParams(location.search).get('job');let detail,media=[];const responseQueues=new Map(),responseDrafts=new Map(),editingResponses=new Set();let activePickers=[];let mediaRoundReady=false;let departmentHighlightTimer;let trackerDepartment=new URLSearchParams(location.search).get('department')||'';let categoryNames=new Map();let receivingDepartments=[];let completedRounds=new Map();
const jobQuery=new URLSearchParams(location.search);
const fromAllJobs=jobQuery.get('from')==='all-jobs';
if(fromAllJobs){
 const back=document.querySelector('.job-home'),url=new URLSearchParams({view:'all'}),scope=jobQuery.get('scope');
 if(['department','mine'].includes(scope))url.set('scope',scope);
 back.href='dashboard.html?'+url.toString();
 back.textContent='กลับรายการงานทั้งหมด';
}else if(jobQuery.get('from')==='notifications'){
 const back=document.querySelector('.job-home');
 back.href='dashboard.html?view=notifications';
 back.textContent='กลับประวัติการแจ้งเตือน';
}
function requestEditError(e){const text=e?.message||String(e);if(text.includes('INVALID_DAMAGE_AMOUNT_THB'))return 'กรอกมูลค่าความเสียหายเป็นจำนวนบาทตั้งแต่ 0 และทศนิยมไม่เกิน 2 ตำแหน่ง';if(text.includes('VERSION_CONFLICT'))return 'มีคนแก้ไขข้อมูลระหว่างเปิดหน้านี้ กรุณาเปิดแก้ไขใหม่';if(text.includes('REQUEST_ROUTING_LOCKED')||text.includes('JOB_ALREADY_ACCEPTED_OR_ACTIVE'))return 'มีแผนกรับงานแล้ว กรุณาเปิดฟอร์มใหม่เพื่อแก้เฉพาะรายละเอียดใบแจ้ง';if(text.includes('DEPARTMENT_HAS_SAVED_WORK_KEEP_ASSIGNED'))return 'แผนกนี้มีคำตอบหรือไฟล์เดิมอยู่ ต้องคงแผนกนี้ไว้เพื่อรักษาข้อมูล สามารถเพิ่มแผนกอื่นได้';if(text.includes('SELF_RESPONSE_EXISTING_OWNER'))return 'แผนกผู้แจ้งมีผู้รับงานหรือข้อมูลคำตอบแล้ว';if(text.includes('SELF_RESPONSE_ISSUE_CLOSED'))return 'ปัญหานี้ปิดแล้ว';if(['PGRST202','42883'].includes(String(e?.code||'')))return 'กรุณารัน SQL ชุดแก้ไขข้อมูลใบแจ้งก่อน';return text;}
async function openRequestHeaderEditor(appendOnly=false){
 if($('requestHeaderEditor')){$('requestHeaderEditor').scrollIntoView({behavior:'smooth',block:'start'});return;}
 const values=appendOnly?await Promise.all([QA.api.getSettings(),rpc('qa_vnext_receivers',{})]).then(([settings,receivers])=>({
  issues:[],receivers,categories:settings.categories.map(c=>({...c,is_other:/^OTHERS?$/i.test(c.code)||/(อื่น|\bothers?\b)/i.test(c.name)}))
 })) : await rpc('qa_request_full_v1',{p_job_id:jobId});
 const form=document.createElement('form');form.id='requestHeaderEditor';form.className='request-header-editor no-print';
 form.innerHTML='<h3>แก้ไขใบแจ้ง</h3><div class="request-header-grid"><label>ประเภทงาน<select name="source_type" required><option value="PRODUCTION">PRODUCTION</option><option value="AFTERSALES">AFTERSALES</option></select></label><label>Serial Number<input name="serial_no" maxlength="500"></label><label>ลูกค้า<input name="customer_name" maxlength="200"></label><label>ประเทศ<input name="country" maxlength="120"></label><label class="request-header-wide">Remark<textarea name="requester_remark" maxlength="20000"></textarea></label></div><div class="request-issues"></div><button type="button" class="secondary request-add-issue">+ เพิ่มปัญหา</button><p class="request-editor-status" role="status"></p><div class="request-header-actions"><button type="submit">บันทึกใบแจ้ง</button><button type="button" class="secondary request-header-cancel">ยกเลิก</button></div>';
 for(const key of ['source_type','serial_no','customer_name','country','requester_remark'])form.elements.namedItem(key).value=values[key]||'';
 if(appendOnly){
  form.querySelector('h3').textContent='เพิ่มปัญหาในใบงานนี้';
  form.querySelector('.request-header-grid').remove();
  form.querySelector('button[type=submit]').textContent='บันทึกปัญหา';
 }
 const cards=[],pickers=[],notes=[];let dirty=false,busy=false,savedResult=null;
 const submitLabel=appendOnly?'บันทึกปัญหา':'บันทึกใบแจ้ง';
 let requestId;
 const feedback=(message,bad=false)=>{const node=form.querySelector('.request-editor-status');node.textContent=message;node.style.color=bad?'#b91c1c':'#166534';};
 const unload=e=>{if(dirty||busy){e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',unload);
 form.addEventListener('input',()=>dirty=true);form.addEventListener('change',()=>dirty=true);
 form._dispose=()=>{if(previewObserver)for(const element of form.querySelectorAll('[data-job-media-preview]'))previewObserver.unobserve(element);pickers.forEach(p=>p.destroy());window.removeEventListener('beforeunload',unload);if($('allIssues'))$('allIssues').hidden=false;};
 const categories=values.categories||[];
 const routingLocked=!appendOnly&&values.routing_locked===true;
 form.querySelector('.request-add-issue').hidden=routingLocked;
 async function addCard(issue={}){
  const card=document.createElement('section');card.className='request-issue-card';card.dataset.issueId=issue.issue_id||'';
  const row={card,issue,entries:[],picker:null};cards.push(row);
  card.innerHTML='<div class="request-issue-heading"><h4></h4>'+(!issue.issue_id?'<button type="button" class="secondary request-remove-issue">ลบปัญหาที่เพิ่ม</button>':'')+'</div><div class="request-header-grid"><label>ประเภทปัญหา<select class="request-category" required><option value="">เลือกประเภทปัญหา</option>'+categories.filter(c=>c.active!==false||c.code===issue.category_code).map(c=>'<option value="'+esc(c.code)+'">'+esc(c.name||c.code)+'</option>').join('')+'</select></label><label class="request-other-label" hidden>ระบุประเภทอื่นๆ<input class="request-other" maxlength="120"></label><label class="request-header-wide">รายละเอียดปัญหา<textarea class="request-description" required maxlength="20000"></textarea></label></div><div class="qa-issue-classification"></div><div class="request-issue-dates-cost"><label class="request-due-field">วันกำหนดเสร็จ<input class="request-issue-due" type="date"></label>'+(!canEditDamage()||issue.issue_id?'':'<label>มูลค่าความเสียหาย (บาท)<input class="request-issue-damage" type="text" inputmode="decimal" pattern="[0-9]{1,10}([.][0-9]{1,2})?" maxlength="13" title="ตัวเลขตั้งแต่ 0 บาท ทศนิยมไม่เกิน 2 ตำแหน่ง"></label>')+'</div><fieldset class="request-receivers"><legend>ฝ่ายรับเรื่อง · เลือกได้หลายแผนก</legend></fieldset><div class="request-existing-media"></div><div class="request-issue-picker"></div>';
  window.QAIssueClassification?.mount(card.querySelector('.qa-issue-classification'),{
   key:crypto.randomUUID(),severity:issue.severity_code,occurrence:issue.occurrence_type,required:!issue.issue_id
  });
  if(appendOnly&&canSelfRespond()){
   const self=document.createElement('label');self.className='qa-issue-self';
   self.innerHTML='<input class="request-self" type="checkbox"> ผู้แจ้งตอบปัญหานี้เอง';
   card.querySelector('.request-receivers').before(self);
  }
  const renumber=()=>cards.forEach((r,n)=>r.card.querySelector('h4').textContent='ปัญหา '+(r.issue.issue_number||n+1)+(r.issue.issue_id?'':' (ใหม่)'));renumber();
  const category=card.querySelector('.request-category'),other=card.querySelector('.request-other');category.value=issue.category_code||'';other.value=issue.category_other||'';card.querySelector('.request-description').value=issue.description||'';
  const deadline=card.querySelector('.request-issue-due');
  deadline.value=issue.issue_id?(issue.request_due_date||values.request_due_date||''):'';
  deadline.required=!issue.issue_id||Boolean(deadline.value);
  const syncOther=()=>{const show=!!categories.find(c=>c.code===category.value)?.is_other;card.querySelector('.request-other-label').hidden=!show;other.required=show;if(!show)other.value='';};category.onchange=syncOther;syncOther();
  const current=issue.departments||[],receivers=new Map((values.receivers||[]).filter(r=>r.enabled!==false).map(r=>[String(r.department_code||r.code),r]));for(const code of current)if(!receivers.has(code))receivers.set(code,{code,enabled:false});
  const receiverGroup=card.querySelector('.request-receivers');
  if(routingLocked)receiverGroup.querySelector('legend').textContent='ฝ่ายรับเรื่อง';
  for(const [code,r] of receivers){
   const checked=current.includes(code);
   if(routingLocked&&!checked)continue;
   const protectedDepartment=checked&&(values.protected_departments||[]).includes(code);
   const disabled=routingLocked||protectedDepartment||r.enabled===false;
   const label=document.createElement('label');
   label.className='request-department-choice';
   label.innerHTML='<input type="checkbox" value="'+esc(code)+'" '+(checked?'checked ':'')+
    (disabled?'disabled':'')+'>'+esc(code)+(protectedDepartment&&!routingLocked?' (มีข้อมูลเดิม)':r.enabled===false&&!routingLocked?' (ปิดรับงาน)':'');
   receiverGroup.append(label);
  }
  if(routingLocked&&!current.length)receiverGroup.append('ยังไม่มีฝ่ายรับเรื่อง');
  card.querySelector('.request-remove-issue')?.addEventListener('click',()=>{if(busy||appendOnly&&cards.length===1)return;if(row.entries.length&&!confirm('ลบปัญหาที่เพิ่มนี้พร้อมไฟล์ที่ยังไม่ได้บันทึก?'))return;row.picker?.destroy();cards.splice(cards.indexOf(row),1);card.remove();renumber();dirty=true;});
  form.querySelector('.request-issues').append(card);
  const old=media.filter(m=>m.scope==='ISSUE'&&String(m.issue_id)===String(issue.issue_id));
  if(old.length){card.querySelector('.request-existing-media').innerHTML='<b>ไฟล์เดิม</b>'+mediaFor([issue.issue_id],null,false);for(const m of old){const label=document.createElement('label');label.textContent='หมายเหตุไฟล์ '+(old.indexOf(m)+1);const input=document.createElement('textarea');input.value=m.note||'';input.maxLength=2000;label.append(input);card.querySelector('.request-existing-media').append(label);notes.push({id:m.attachment_id,input,saved:m.note||''});}}
  row.picker=QAMediaPicker.mount(card.querySelector('.request-issue-picker'),{entries:row.entries,existing:{images:old.filter(m=>m.kind==='IMAGE').length,videos:old.filter(m=>m.kind==='VIDEO').length},onChange:()=>{dirty=true;if(form.querySelector('.request-editor-status').textContent===QAMediaPicker.preparingMessage&&!pickers.some(p=>p.isPreparing()))feedback('');},onError:m=>feedback(m,true)});pickers.push(row.picker);
  return row;
 }
 if(appendOnly)await addCard();else for(const issue of values.issues||[])await addCard(issue);
 form.querySelector('.request-add-issue').onclick=async()=>{if(busy||savedResult)return;const row=await addCard();dirty=true;row.card.scrollIntoView({behavior:'smooth',block:'center'});row.card.querySelector('select').focus();};
 form.querySelector('.request-header-cancel').onclick=()=>{if(busy)return;if(dirty&&!confirm(savedResult?'ข้อมูลใบแจ้งบันทึกแล้ว แต่ยังมีไฟล์ค้างส่ง ต้องการปิดฟอร์มหรือไม่?':'ยกเลิกข้อมูลที่แก้ไขและไฟล์ที่ยังไม่ได้บันทึก?'))return;form._dispose();form.remove();if(savedResult)void render();};
 form.onsubmit=async event=>{event.preventDefault();if(busy)return;if(pickers.some(p=>p.isPreparing())){feedback(QAMediaPicker.preparingMessage);return;}if(!savedResult&&!form.reportValidity())return;
  let payload;
  if(!savedResult){
   const issues=cards.map(({card,issue})=>{
    const self=card.querySelector('.request-self')?.checked===true;
    const damage=card.querySelector('.request-issue-damage');
    const departments=[...card.querySelectorAll('.request-receivers input:checked')].map(n=>n.value);
    if(self&&!departments.includes(detail.from_department))departments.unshift(detail.from_department);
    return {issue_id:issue.issue_id||null,category_code:card.querySelector('.request-category').value,
     category_other:card.querySelector('.request-other').value.trim(),description:card.querySelector('.request-description').value.trim(),
     request_due_date:card.querySelector('.request-issue-due').value||null,
     departments,...(damage?{damage_amount_thb:damage.value||null}:{}),
     ...(window.QAIssueClassification?QAIssueClassification.read(card):{}),...(self?{self_response:true}:{})};
   });
   if((appendOnly&&!issues.length)||issues.some(i=>!i.category_code||!i.description||(!i.issue_id&&!i.departments.length))){
    feedback('กรอกประเภทและรายละเอียดให้ครบ แล้วเลือกฝ่ายรับเรื่องอย่างน้อย 1 แผนกหรือเลือกตอบเอง',true);return;
   }
   if(appendOnly)payload={p_job_id:jobId,p_issues:issues,p_request_id:requestId||=crypto.randomUUID()};
   else payload={p_job_id:jobId,p_values:{
    header:Object.fromEntries(['source_type','serial_no','customer_name','country','requester_remark'].map(k=>[k,form.elements.namedItem(k).value])),issues
   },p_expected_version:values.version,p_expected_snapshot:values.snapshot};
  }
  busy=true;const button=form.querySelector('[type=submit]');button.disabled=true;for(const input of form.querySelectorAll('.request-issue-picker input[type=file]'))input.disabled=true;form.querySelector('.request-add-issue').disabled=true;form.querySelector('.request-header-cancel').disabled=true;
  try{
   if(!savedResult){feedback('กำลังบันทึกใบแจ้ง...');savedResult=await rpc(appendOnly?'qa_r16_append_issues':'qa_request_full_v1',payload);
    for(const [n,row] of cards.entries())row.issue={...row.issue,...savedResult.saved_issues[n]};queueRequestEvents(savedResult.receiver_events||[]);
    for(const input of form.querySelectorAll('input,select,textarea,.request-remove-issue'))input.disabled=true;
   }
   feedback('บันทึกใบแจ้งแล้ว กำลังบันทึกไฟล์แนบ...');
   for(const row of cards){for(const entry of row.entries)await uploadRequestEntry(row.issue.issue_number,entry);row.picker.render();}
   for(const note of notes)if(note.input.value!==note.saved){await rpc('qa_v38_media_set_note',{p_attachment_id:note.id,p_note:note.input.value});note.saved=note.input.value;}
   dirty=false;form._dispose();
   const issueId=savedResult.saved_issues[0]?.issue_id;
   await render(appendOnly?{issueId,navigate:true}:{});
   setNote(appendOnly?'เพิ่มปัญหาในใบงานเรียบร้อย':'บันทึกใบแจ้งและไฟล์แนบเรียบร้อย');await sendRequestLines();
  }catch(e){feedback((savedResult?'ข้อมูลใบแจ้งบันทึกแล้ว มีไฟล์หรือหมายเหตุที่ยังไม่สำเร็จ กดบันทึกไฟล์ที่ค้างอีกครั้ง: ':'บันทึกไม่สำเร็จ: ')+requestEditError(e),true);button.textContent=savedResult?'บันทึกไฟล์ที่ค้างอีกครั้ง':submitLabel;button.disabled=false;if(!savedResult)for(const input of form.querySelectorAll('.request-issue-picker input[type=file]'))input.disabled=false;form.querySelector('.request-add-issue').disabled=!!savedResult;form.querySelector('.request-header-cancel').disabled=false;
  }finally{busy=false;}
 };
 $('details').append(form);if($('allIssues'))$('allIssues').hidden=true;observePreviews(form);form.scrollIntoView({behavior:'smooth',block:'start'});(form.elements.namedItem('source_type')||form.querySelector('.request-category')).focus();
}
async function uploadRequestEntry(issueNumber,entry){
 const file=entry.file;QAMediaPicker.validate([file]);
 if(!entry.attachmentId){const path=QA.profile.user_id+'/'+crypto.randomUUID()+'.'+(file.name.split('.').pop().toLowerCase().replace(/[^a-z0-9]/g,'').slice(0,8)||'bin');
  const {error}=await QA.client.storage.from('qa-vnext-media').upload(path,file,{contentType:file.type,upsert:false});if(error)throw error;
  try{const registered=await rpc('qa_vnext_register_attachment',{p_job_id:jobId,p_scope:'ISSUE',p_issue_number:issueNumber,p_assignment_id:null,p_kind:file.type.startsWith('image/')?'IMAGE':'VIDEO',p_path:path,p_mime_type:file.type,p_size_bytes:file.size});if(!registered?.attachment_id)throw Error('ลงทะเบียนไฟล์แนบไม่สำเร็จ');entry.attachmentId=registered.attachment_id;}
  catch(e){try{await QA.client.storage.from('qa-vnext-media').remove([path]);}catch{}throw e;}
 }
 if((entry.note||'')!==entry.savedNote){if(entry.note||entry.savedNote!==undefined)await rpc('qa_v38_media_set_note',{p_attachment_id:entry.attachmentId,p_note:entry.note||''});entry.savedNote=entry.note||'';}
}
function issueLineEvent(event){
 const departments=[...new Set(event.new_departments||event.departments||[])].sort();
 const before=[...new Set(event.old_departments||[])].sort();
 if(!event.event_id||!departments.length||event.confirm_original||departments.join(',')===before.join(','))return null;
 return {...event,new_departments:departments};
}
function queueRequestEvents(events){events=events.map(issueLineEvent).filter(Boolean);if(!events.length)return;const key='qa-full-edit-lines:'+jobId;let prior=[];try{prior=JSON.parse(sessionStorage.getItem(key)||'[]');}catch{}const merged=new Map([...prior,...events].map(e=>[e.event_id,e]));sessionStorage.setItem(key,JSON.stringify([...merged.values()]));}
function requestLineRetry(){let b=$('retryRequestLines');if(!b){b=document.createElement('button');b.id='retryRequestLines';b.type='button';b.className='secondary no-print';$('feedback').insertAdjacentElement('afterend',b);}b.textContent='ส่ง LINE ที่ค้างอีกครั้ง';b.hidden=false;b.onclick=()=>sendRequestLines();if($('retryReceiverLine'))$('retryReceiverLine').hidden=true;}
let requestLinesBusy=false;
async function sendRequestLines(){if(requestLinesBusy)return;requestLinesBusy=true;const key='qa-full-edit-lines:'+jobId;try{let pending=JSON.parse(sessionStorage.getItem(key)||'[]');if($('retryRequestLines'))$('retryRequestLines').hidden=true;
 while(pending.length){const done=await notifyReceiverChange(pending[0]);if(!done){requestLineRetry();return;}pending.shift();sessionStorage.setItem(key,JSON.stringify(pending));}
 sessionStorage.removeItem(key);
 }finally{requestLinesBusy=false;}}
function formatRequestDate(date){
 return new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeZone:'Asia/Bangkok'}).format(new Date(date+'T00:00:00+07:00'));
}
function responseStatus(a,canReopen){
 const state=String(a.status||'').toUpperCase();let title;
 if(state==='CLOSED')title=assignmentStatus(a)==='สำเร็จ'?'รับรองแล้ว — สำเร็จ':'ผู้แจ้งตรวจสอบผ่านแล้ว — รอรับรอง';
 else if(state==='WAITING_REVIEW')title='ส่งงานแล้ว — รอฝ่ายผู้แจ้งตรวจรับ';
 else if(state==='IN_PROGRESS'&&a.approval_requested_at)title='ส่งให้หัวหน้าตรวจสอบแล้ว — รอหัวหน้าอนุมัติ';
 else if(state==='IN_PROGRESS'&&a.needs_rework)title='ส่งกลับแก้ไข';
 else if(state==='IN_PROGRESS')title='กำลังดำเนินการ — ยังไม่ได้ส่งตรวจรับ';
 else title=assignmentStatus(a);
 const approved=a.approved_at?'<p class="response-status-meta">หัวหน้าแผนกรับเรื่องอนุมัติเมื่อ '+esc(new Date(a.approved_at).toLocaleString('th-TH',{timeZone:'Asia/Bangkok'}))+'</p>':'';
 return '<section class="response-status-box" role="status"><h3>สถานะการส่งงาน</h3><p class="response-status-title">'+esc(title)+'</p>'+approved+'</section>';
}
async function loadCategoryNames(){const {data,error}=await QA.client.from('qa_settings').select('code,name').eq('setting_type','CATEGORY').range(0,999);if(error)throw error;categoryNames=new Map((data||[]).map(x=>[String(x.code),String(x.name||'')]));}
function categoryName(code,other=''){const key=String(code||'');return (categoryNames.get(key)||'ไม่พบชื่อประเภทปัญหา')+(String(other).trim()?': '+String(other).trim():'');}
const setNote=(s,bad=false)=>{$('feedback').textContent=s;$('feedback').style.color=bad?'#b91c1c':'#166534';};
async function rpc(name,args){const {data,error}=await QA.client.rpc(name,args);if(error)throw error;return data;}
function label(s){return s==='CLOSED'?'ตรวจสอบแล้ว':QAStatus.label(QAStatus.canonical(s));}
function assignmentName(a){return a.department_code+(a.self_response?' · ตอบเอง':'');}
function assignmentStatus(a,issue=null){
 if(a.status==='CLOSED'){
  const pairs=issue?[issue]:(a.issues||[]);
  return pairs.length&&pairs.every(i=>executiveCertificate(a,i))?'สำเร็จ':'ตรวจสอบแล้ว';
 }
 if(a.status==='CANCELLED'&&a.unrelated_requested_at)return 'ไม่เกี่ยวข้อง';
 if(a.unrelated_requested_at&&a.status!=='CANCELLED')return 'รอเลือกแผนก';
 if(a.status==='IN_PROGRESS'&&!a.approval_requested_at&&a.needs_rework)return 'ส่งกลับแก้ไข';
 if(a.self_response&&a.status==='IN_PROGRESS'){
  if(a.approval_requested_at)return 'รอหัวหน้าตรวจ';
  if(a.requester_review_reason)return 'ส่งกลับแก้ไข';
  return 'รอบันทึกคำตอบ';
 }
 return label(a.status);
}
function canAppendIssue(){return detail.is_requester&&['user','department_admin'].includes(QA.profile?.role)&&!detail._catalogOnly;}
function canSelfRespond(){return canAppendIssue()&&QA.profile.department===detail.from_department;}
async function selfAction(issueId,action,button,assignment,fields={}){
 button.disabled=true;
 try{
  if(window.QAWork&&!await QAWork.flushAll())throw Error('ยังมีคอมเมนต์ที่บันทึกไม่สำเร็จ');
  const {draftKey,editorKey}=button.closest('.department-panel')?.dataset||{};
  const draft=responseDrafts.get(draftKey);
  if(draft&&draft.version!==assignment.version)throw Error('VERSION_CONFLICT');
  const result=await rpc('qa_r16_self_response',{p_issue_id:issueId,p_action:action,p_expected_version:assignment?.version??null,p_data:fields});
  if(draftKey)responseDrafts.delete(draftKey);
  if(editorKey)editingResponses.delete(editorKey);
  await render({issueId,assignmentId:result?.assignment_id??assignment?.assignment_id,navigate:true});
  setNote(({START:'กรอกคำตอบในส่วนของผู้แจ้งได้เลย',SUBMIT:QA.profile.role==='department_admin'?'บันทึกคำตอบแล้ว':'ส่งให้หัวหน้าตรวจแล้ว',APPROVE:'อนุมัติคำตอบแล้ว',RETURN:'ส่งกลับให้ผู้แจ้งแก้ไขแล้ว'})[action]);
 }catch(error){setNote('บันทึกคำตอบไม่สำเร็จ: '+requestEditError(error),true);}
 finally{button.disabled=false;}
}
const signedUrls=new Map();
async function getUrl(path,download=false){
 const key=JSON.stringify([path,download]),cached=signedUrls.get(key);
 if(cached&&cached.expires>Date.now())return cached.promise;
 const entry={expires:Date.now()+14*60*1000};
 entry.promise=(async()=>{const {data,error}=await QA.client.storage.from('qa-vnext-media').createSignedUrl(path,900,download?{download:true}:undefined);if(error)throw error;return data.signedUrl;})();
 signedUrls.set(key,entry);try{return await entry.promise;}catch(error){if(signedUrls.get(key)===entry)signedUrls.delete(key);throw error;}
}
async function loadMedia(){try{return {rows:await rpc('qa_v52_media_list',{p_job_id:jobId}),roundReady:true};}
 catch(error){if(!['PGRST202','42883'].includes(String(error.code||'')))throw error;return {rows:await rpc('qa_vnext_media_list',{p_job_id:jobId}),roundReady:false};}}

function mediaFor(issueIds,assignmentId,canEdit=false,round=null){
 const inherited=detail?._executive?.sources?.[assignmentId];
 const permitted=media.filter(m=>(m.scope==='ISSUE'&&issueIds.includes(m.issue_id))||
  (m.scope==='ASSIGNMENT'&&(m.assignment_id===assignmentId||
    (!canEdit&&inherited?.source_assignment_id===m.assignment_id&&Number(m.response_round||1)<=inherited.through_round))
    &&(round===null||Number(m.response_round||1)===Number(round))));
 if(!permitted.length)return '';
 const cards=permitted.map(m=>{
  const image=m.kind==='IMAGE',path=esc(m.storage_path),data=`data-job-media-path="${path}" data-job-media-kind="${image?'IMAGE':'VIDEO'}"`;
  const preview=image
   ? `<button type="button" class="qa-media-picture" ${data} aria-label="ดูรูป"><img data-job-media-preview="${path}" alt="ภาพแนบ" loading="lazy"></button>`
   : `<video class="qa-media-video" data-job-media-preview="${path}" controls playsinline controlslist="nofullscreen" preload="metadata"></video>`;
  const open=`<button type="button" class="qa-media-open" ${data}>${image?'ดูรูป':'ดูวิดีโอเต็มจอ'}</button>`;
  const note=canEdit?`<label>หมายเหตุ<textarea class="media-note-input" data-attachment="${esc(m.attachment_id)}" maxlength="2000">${esc(m.note||'')}</textarea></label><button type="button" class="media-note-save" data-attachment="${esc(m.attachment_id)}">บันทึกหมายเหตุ</button>`:`<p class="media-note">${esc(m.note||'')}</p>`;
  return `<div class="media-item">${preview}${open} ${note}<button type="button" class="qa-media-open" data-job-media-download="${path}">ดาวน์โหลด</button></div>`;
 });
 return `<div class="media">${cards.join('')}</div>`;
}
const loadingPreviews=new WeakSet();
async function loadPreview(element){
 if(!element.isConnected||element.hasAttribute('src')||loadingPreviews.has(element))return;
 loadingPreviews.add(element);
 try{
  const url=await getUrl(element.dataset.jobMediaPreview);
  if(element.isConnected&&url)element.src=url;
 }catch{}finally{loadingPreviews.delete(element);}
}
const previewObserver=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
 for(const entry of entries)if(entry.isIntersecting){
  previewObserver.unobserve(entry.target);
  void loadPreview(entry.target);
 }
},{rootMargin:'160px'}):null;
function observePreviews(root){
 for(const element of root.querySelectorAll('[data-job-media-preview]:not([src])')){
  if(previewObserver)previewObserver.observe(element);
  else if(!element.closest('[hidden],details:not([open])'))void loadPreview(element);
 }
}
const captureArea=$('captureArea');
captureArea.addEventListener('toggle',event=>{
 if(event.target.tagName==='DETAILS'&&event.target.open)observePreviews(event.target);
},true);
captureArea.addEventListener('click',async event=>{
 const download=event.target.closest('button[data-job-media-download]');
 if(download){
  download.disabled=true;
  try{
   const url=await getUrl(download.dataset.jobMediaDownload,true);
   if(!url)throw new Error('ไม่พบลิงก์ไฟล์');
   const link=document.createElement('a');
   link.href=url;link.download='';document.body.append(link);link.click();link.remove();
  }catch(e){setNote('ดาวน์โหลดไม่สำเร็จ: '+e.message,true);}
  finally{download.disabled=false;}
  return;
 }
 const button=event.target.closest('button[data-job-media-path]');
 if(!button)return;
 QAMediaViewer.open(button,{
  kind:button.dataset.jobMediaKind,
  getSource:()=>getUrl(button.dataset.jobMediaPath),
  inlineVideo:button.closest('.media-item')?.querySelector('video')
 });
});

// The persisted routing event retains the sender's authorization and idempotency.
// Send the affected issue with its current receiving departments.
async function ensureHtml2Canvas(){if(window.html2canvas)return;
 await new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js';s.onload=resolve;s.onerror=()=>reject(new Error('โหลดเครื่องมือสร้างภาพไม่สำเร็จ'));document.head.append(s);});}
async function routedIssuePng(ev){
 await ensureHtml2Canvas();
 const live=(detail.assignments||[]).flatMap(a=>a.issues||[]).find(i=>String(i.issue_id)===String(ev.issue_id));
 const issue=live||{description:ev.issue_description,category_code:ev.category_code,category_other:ev.category_other,issue_number:ev.issue_number};
 if(!issue.description)throw new Error('ไม่พบข้อมูลปัญหาที่ส่งต่อ');
 const code=String(detail.car_code||jobId)+'-'+String(issue.issue_number||ev.issue_number||1).padStart(2,'0');
 const field=(key,val)=>'<div style="display:grid;grid-template-columns:155px minmax(0,1fr);gap:9px;line-height:1.6;overflow-wrap:anywhere"><b>'+esc(key)+'</b><span style="white-space:pre-wrap">'+esc(val||'-')+'</span></div>';
 const host=document.createElement('div');
 host.style.cssText='position:absolute;left:0;top:0;width:960px;background:#fff;padding:36px;font:18px Arial,Tahoma,sans-serif;line-height:1.65;z-index:999999;color:#172337';
 host.innerHTML='<h1 style="font-size:29px;line-height:1.35;margin:0 0 15px">Complain &amp; Action Tracking</h1><p style="margin:0 0 20px"><b>ใบแจ้งงาน:</b> '+esc(detail.car_code||jobId)+'</p>'+
   '<section style="padding:20px 22px;border:1px solid #d1d5db;border-radius:10px;margin-bottom:20px"><strong>1. ข้อมูลการแจ้งเรื่อง</strong><div style="display:grid;grid-template-columns:1fr 1fr;gap:9px 18px;margin-top:12px">'+
   field('ประเภท:',detail.source_type)+field('Serial:',detail.serial_no)+field('ลูกค้า:',detail.customer_name)+field('ประเทศ:',detail.country)+'</div></section>'+
   '<section style="padding:20px 22px;border:1px solid #d1d5db;border-radius:10px"><strong>2. รายละเอียดปัญหา · '+esc(code)+'</strong><div style="display:grid;gap:8px;margin-top:12px">'+
   field('Category:',categoryName(issue.category_code,issue.category_other||''))+field('ฝ่ายผู้แจ้ง:',detail.from_department==='SYSTEM'?'System Admin':detail.from_department)+field('ฝ่ายรับเรื่อง:',ev.new_departments.join(', '))+
   ((issue.request_due_date||detail.request_due_date)?field('วันกำหนดเสร็จ:',issue.request_due_date||detail.request_due_date):'')+field('รายละเอียดปัญหา:',issue.description)+'</div><div class="line-issue-media" style="display:flex;gap:10px;flex-wrap:wrap;margin-top:12px"></div></section>';
 const mediaBox=host.querySelector('.line-issue-media');
 const sourceMedia=media.filter(m=>m.scope==='ISSUE'&&String(m.issue_id)===String(ev.issue_id));
 await Promise.all(sourceMedia.map(async attachment=>{
  const card=document.createElement('div');card.style.cssText='width:170px;white-space:pre-wrap;overflow-wrap:anywhere;font-size:14px';
  mediaBox.append(card);
  if(attachment.kind==='IMAGE'){
   const image=document.createElement('img');image.crossOrigin='anonymous';image.alt='ภาพประกอบ';
   image.style.cssText='display:block;width:170px;height:125px;object-fit:contain';
   try{image.src=await getUrl(attachment.storage_path);card.append(image);}catch{card.textContent='เปิดภาพประกอบไม่สำเร็จ';}
  }else card.textContent='วิดีโอแนบ';
  if(attachment.note){const note=document.createElement('p');note.textContent=attachment.note;card.append(note);}
 }));
 document.body.append(host);
 try {
  const images=[...host.querySelectorAll('img')];
  if(images.length){
   let timeout;
   await Promise.race([
    Promise.all(images.map(image=>image.decode?.().catch(()=>{})||Promise.resolve())),
    new Promise(resolve=>{timeout=setTimeout(resolve,6500);})
   ]).finally(()=>clearTimeout(timeout));
  }
  const canvas=await html2canvas(host,{scale:1,backgroundColor:'#fff',useCORS:true,logging:false});
  return canvas.toDataURL('image/png').split(',')[1];
 }finally{host.remove();}
}
function receiverChangeRetryButton(ev){let b=document.getElementById('retryReceiverLine');
 if(!b){b=document.createElement('button');b.id='retryReceiverLine';b.type='button';b.className='secondary';$('feedback').insertAdjacentElement('afterend',b);}
 b.textContent='ส่งรูปปัญหาเข้า LINE อีกครั้ง';b.onclick=()=>notifyReceiverChange(ev);b.hidden=false;
}
async function notifyReceiverChange(ev){
 const btn=document.getElementById('retryReceiverLine');if(btn)btn.hidden=true;
 const event=issueLineEvent(ev);
 if(!event){sessionStorage.removeItem('qa-v49-pending-line:'+jobId);return true;}
 try{setNote('บันทึกแผนกแล้ว กำลังส่งรูปปัญหาเข้า LINE...');
  const png=await routedIssuePng(event);
  const {data,error}=await QA.client.functions.invoke('vnext-receiver-change-line',{body:{event_id:ev.event_id,png_base64:png}});
  if(error)throw new Error(error.message||String(error));
  if(data?.error)throw new Error(data.error);
  if(data?.skipped)throw new Error(data.reason||'ยังไม่ตั้งค่ากลุ่ม LINE');
  if(!data?.sent)throw new Error('LINE ไม่ยืนยันการส่ง');
  sessionStorage.removeItem('qa-v49-pending-line:'+jobId);
  setNote(data.already_sent?'เปลี่ยนแผนกสำเร็จ และรูปปัญหาส่งไปแล้ว':'เปลี่ยนแผนกสำเร็จ และส่งรูปปัญหาเข้า LINE แล้ว');return true;
 }catch(e){setNote('เปลี่ยนแผนกใน Supabase สำเร็จแล้ว แต่ LINE ยังไม่สำเร็จ: '+e.message,true);receiverChangeRetryButton(ev);return false;}
}

function captureDetailFocus(){
 const fold=[...document.querySelectorAll('.issue-disclosure')].find(n=>n.open);
 const focused=fold?.querySelector('.workflow-focus');
 return {issueId:fold?.dataset.issueId,assignmentId:focused?.dataset.assignment,
  departmentOpen:[...document.querySelectorAll('.department-disclosure[open]')].map(n=>n.dataset.departmentFold),
  sourceOpen:[...document.querySelectorAll('.issue-department-group')].filter(g=>g._sourceDisclosure?.open).map(g=>g.dataset.assignment),
  historyOpen:[...document.querySelectorAll('[data-round-key][open]')].map(n=>n.dataset.roundKey)};
}
function jobSendRights(a,options={}){
 const q=QAWorkflow.permissions(QA.profile,detail,a,options);
 if(!a.self_response&&q.system&&q.canEdit){q.canHeadSend=true;q.canRequestApproval=false;}
 return q;
}
function nextDetailStep(a,issue){
 if(!a||a._catalogRead||detail._catalogOnly||(issue&&a._actionIssueIds&&!a._actionIssueIds.includes(String(issue.issue_id))))return null;
 const q=QAWorkflow.permissions(QA.profile,detail,a,{legacyLocked:a._legacyLocked===true});
 if(q.canResolveUnrelated)return {text:'รอคุณเลือกแผนกผู้รับผิดชอบใหม่',selector:'.unrelated-routing button'};
 if(q.canFinalReview)return {text:'รอคุณตรวจรับงาน',selector:'[data-response-action="REQUESTER_PASS"]',review:true};
 if(q.canApprove)return {text:'รอคุณอนุมัติ',selector:'[data-response-action="APPROVE"]',review:true};
 if(q.canAccept&&!q.system)return {text:'รอคุณรับงาน',selector:'[data-response-action="ACCEPT"]'};
 if(q.canEdit)return {text:a.needs_rework&&q.responsible?'รอคุณแก้ไขคำตอบที่ส่งกลับ':'รอคุณดำเนินการ',selector:'[data-guide-edit], [data-response-action="SUBMIT"], [data-response-action="HEAD_SEND"], [data-response-action="REQUEST_APPROVAL"], [data-response-action="SAVE_DRAFT"]'};
 if(q.system&&detail._executive&&a.status==='CLOSED'&&!a.unrelated_requested_at&&issue&&!executiveCertificate(a,issue))return {text:'รอคุณรับรอง',selector:'[data-action="CERTIFY"]',review:true};
 return null;
}
function applyStepGuide(group,a,issue){
 group.querySelectorAll('.next-step-hint').forEach(n=>n.remove());
 group.querySelectorAll('.next-step-primary').forEach(n=>n.classList.remove('next-step-primary','next-step-review'));
 const step=nextDetailStep(a,issue);if(!step)return;
 const button=[...group.querySelectorAll(step.selector)].find(b=>!b.hidden);if(!button)return;
 // CSS also marks the actual submit buttons when the editor is opened.
 button.classList.add('next-step-primary');if(step.review)button.classList.add('next-step-review');
 const hint=document.createElement('p');hint.className='next-step-hint';hint.textContent=step.text;
 const panel=group.querySelector('.unaccepted-actions,.department-panel,.executive-actions')||group;
 panel.prepend(hint);
 if(step.review)group.querySelectorAll('.current-round-disclosure').forEach(n=>n.open=true);
}
function guideDetail(context={}){
 const all=detail?.assignments||[],rights=a=>QAWorkflow.permissions(QA.profile,detail,a,{legacyLocked:a._legacyLocked===true});
 const actionable=all.filter(a=>(a.issues||[]).some(i=>nextDetailStep(a,i)));
 const pending=actionable.filter(a=>{const q=rights(a);return q.canResolveUnrelated||q.canFinalReview||q.canApprove;});
 const hashIssue=QAStatus.issueFromHash(location.hash);
 const initial=!context.action&&!context.navigate&&!context.issueId&&!context.assignmentId;
 // A read-only visit starts at the status flow. A URL department/hash alone
 // must not turn somebody else's update into an action for this user.
 if(initial&&!actionable.length){
  document.querySelectorAll('.workflow-focus').forEach(n=>{n.classList.remove('workflow-focus');n.querySelector(':scope > .workflow-focus-hint')?.remove();});
  return;
 }
 const candidates=initial?actionable:all;
 let issueId=context.issueId||hashIssue,assignment=all.find(a=>String(a.assignment_id)===String(context.assignmentId));
 // After finishing a review, lead to the next pending decision when there is one.
 if(['APPROVE','RETURN','REQUESTER_PASS','UNRELATED_CONFIRM'].includes(context.action)&&pending.length){assignment=pending[0];issueId=assignment.issues?.[0]?.issue_id;}
 if(!assignment&&issueId)assignment=candidates.find(a=>(a.issues||[]).some(i=>String(i.issue_id)===String(issueId)&&(!initial||nextDetailStep(a,i)))&&(!trackerDepartment||a.department_code===trackerDepartment));
 if(!assignment&&trackerDepartment)assignment=candidates.find(a=>a.department_code===trackerDepartment);
 if(!assignment)assignment=candidates.find(a=>pending.includes(a))||candidates[0];
 if(assignment&&(!issueId||initial&&!assignment.issues?.some(i=>String(i.issue_id)===String(issueId)&&nextDetailStep(assignment,i))))issueId=assignment.issues?.find(i=>nextDetailStep(assignment,i))?.issue_id;
 if(!assignment)return;
 const folds=[...document.querySelectorAll('.issue-disclosure')];
 const applies=f=>f.dataset.assignmentIds.split(',').includes(String(assignment.assignment_id));
 const fold=folds.find(f=>applies(f)&&String(f.dataset.issueId)===String(issueId))||folds.find(applies);
 if(!fold)return;fold._openIssue();
 const group=[...fold.querySelectorAll('.issue-operation-group')].find(g=>g.dataset.assignment===String(assignment.assignment_id));
 const departmentFold=group?.closest('.department-disclosure');
 if(departmentFold)departmentFold.open=true;
 if(!nextDetailStep(assignment,(assignment.issues||[]).find(i=>String(i.issue_id)===fold.dataset.issueId))&&!context.action)return;
 const source=[...fold.querySelectorAll('.received-issues')].find(n=>n.querySelector('.unaccepted-actions')?.dataset.assignment===String(assignment.assignment_id))||
  [...document.querySelectorAll('.issue-department-group')].find(g=>g.dataset.assignment===String(assignment.assignment_id))?._sourceDisclosure;
 const q=rights(assignment),review=q.canApprove||q.canFinalReview,unrelated=q.canResolveUnrelated;
 if(source?.tagName==='DETAILS')source.open=review||(context.sourceOpen||[]).includes(String(assignment.assignment_id));
 for(const round of fold.querySelectorAll('[data-round-key]'))round.open=(context.historyOpen||[]).includes(round.dataset.roundKey);
 const panel=group?.querySelector('.department-panel');
 if(review&&panel?.querySelector('.current-round-disclosure'))panel.querySelector('.current-round-disclosure').open=true;
 const returnResult=panel?.querySelector('.requester-return-result');
 const handoffResult=context.action==='ACCEPT'&&q.system&&QAWorkflow.awaitingDepartmentWork(assignment);
 const rollbackNote=context.rollbackReason?group?.querySelector('.workflow-reason-note[data-action=ADMIN_ROLLBACK]'):null;
 const target=rollbackNote||(handoffResult?(group?.querySelector('.system-accept-note')||source?.querySelector('.system-accept-note')||group||source):returnResult|| (unrelated?source?.querySelector('.unrelated-routing')||group?.querySelector('.unrelated-routing'):
   q.canAccept?(group?.querySelector('.unaccepted-actions')||source?.querySelector('.unaccepted-actions')):context.action==='SAVE_DRAFT'?panel?.querySelector('.department-action-bar')||panel:panel||group||source));
 if(!target)return;
 if(initial){target.scrollIntoView?.({block:'nearest'});return;}
 document.querySelectorAll('.workflow-focus').forEach(n=>{n.classList.remove('workflow-focus');n.querySelector(':scope > .workflow-focus-hint')?.remove();});
 target.classList.add('workflow-focus');target.dataset.assignment=assignment.assignment_id;target.tabIndex=-1;
 const hint=document.createElement('p');hint.className='workflow-focus-hint';hint.setAttribute('role','status');
 hint.textContent=unrelated?'รอคุณพิจารณาแผนกรับผิดชอบ':review?(q.canFinalReview?'รอคุณตรวจสอบรายละเอียดและไฟล์แนบ แล้วเลือกผลตรวจด้านล่าง':'รอคุณตรวจสอบรายละเอียดและไฟล์แนบ แล้วเลือกอนุมัติหรือส่งกลับด้านล่าง'):
  q.canAccept?'รับงานของแผนก '+assignment.department_code+' ได้ที่นี่':q.canEdit?(context.action==='SAVE_DRAFT'?'บันทึกคำตอบข้อนี้แล้ว':'กดแก้ไขคำตอบในปัญหาที่ต้องการ'):'ผลการดำเนินการล่าสุดของแผนก '+assignment.department_code;
 if(!rollbackNote&&!returnResult&&!handoffResult)target.prepend(hint);
 target.focus?.({preventScroll:true});
 target.scrollIntoView?.({behavior:window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches?'auto':'smooth',block:'start'});
}

// Phase 3: the historical assignment ID is retained; pre-split records are not new per-issue decisions.
const phase3LegacyMeta=Object.freeze({"98ed1ace-0fb9-4062-a51e-9984cf17a626":{"kind":"original","issue":2,"other":1,"roundCount":1},"ded9ec7d-81fd-5c3b-8b1d-39567799b540":{"kind":"new","issue":1,"other":2,"roundCount":0},"31075ce0-197e-4e38-a8cc-19279b124c07":{"kind":"original","issue":3,"other":2,"roundCount":0},"f311171e-0336-5a56-8962-0dc42456e97d":{"kind":"new","issue":2,"other":3,"roundCount":0}});
function phase3LegacyNotice(a){
 return String(a?.assignment_id||'')==='bd2c716a-c5a7-4640-9c78-8536cca64112' && (a.issues||[]).length>1?'<p class="shared-response-note">คำตอบร่วม</p>':'';
}
function phase3LegacyRoundLabel(a,roundNo){
 const m=phase3LegacyMeta[String(a?.assignment_id||'')];
 return m?.kind==='original'&&(a.issues||[]).length===1&&Number(a.issues[0].issue_number)===m.issue&&Number(roundNo)<=m.roundCount?' · ประวัติร่วมก่อนแยกงาน':'';
}

function phase4Author(a,issue){
 const issueId=String(issue?.issue_id||'');if(!issueId)return '';
 const values=issueResponse(a,issueId).values;
 if(!['problem_analysis','corrective_action','preventive_action'].some(k=>String(values?.[k]||'').trim()))return '';
 const events=detail._workflow_history||[];
 const lastFail=events.filter(e=>String(e.assignment_id)===String(a.assignment_id)&&e.action==='REQUESTER_FAIL').at(-1);
 const result=events.filter(e=>String(e.assignment_id)===String(a.assignment_id)&&((e.action==='SAVE_DRAFT'&&!e.details?.kind)||(a.self_response&&e.details?.kind==='SELF_RESPONSE'&&['REQUEST_APPROVAL','REQUESTER_PASS'].includes(e.action)))&&String(e.details?.issue_id||'')===issueId&&(!lastFail||Date.parse(e.created_at)>=Date.parse(lastFail.created_at))).at(-1);
 return result?.actor_name||'ไม่พบชื่อผู้ตอบที่ยืนยันได้';
}
function phase4AuthorHtml(a,issue){const author=phase4Author(a,issue);return author?'<p class="phase4-author"><b>ผู้ตอบ:</b> '+esc(author)+'</p>':'';}
function catalogPanel(assignment,onlyReading,issue=null){
 const panel=document.createElement('section');panel.className='catalog-department-panel';
 const notes=detail._sharedNotes?.assignments?.[assignment.assignment_id]||{};
 const fields=(response)=>Object.entries({receiver_problem_detail:'รายละเอียดจากผู้รับงาน',problem_analysis:'วิเคราะห์สาเหตุ',corrective_action:'การแก้ปัญหา',preventive_action:'การป้องกัน'}).filter(([key])=>String(response?.[key]||'').trim()).map(([key,title])=>'<section class="response-field-card"><b>'+esc(title)+'</b><div class="read-text">'+esc(response[key])+'</div></section>').join('');
 const response=issue?issueResponse(assignment,String(issue.issue_id)).values:assignment;
 const comments=Object.entries({analysis:'System Admin — วิเคราะห์สาเหตุ',fix:'System Admin — การแก้ปัญหา',prevent:'System Admin — การป้องกัน'}).filter(([k])=>String(notes.comments?.[k]||'').trim()).map(([k,title])=>'<p><b>'+esc(title)+':</b> '+esc(notes.comments[k])+'</p>').join('');
 const prior=(completedRounds.get(String(assignment.assignment_id))||[]).slice().sort((a,b)=>Number(a.round_no)-Number(b.round_no));
 const rounds=prior.map(r=>'<details class="prior-round-disclosure"><summary>คำตอบรอบ '+esc(r.round_no)+esc(phase3LegacyRoundLabel(assignment,r.round_no))+'</summary>'+fields(r)+(r.rejection_reason?'<p>'+esc(r.rejection_reason)+'</p>':'')+mediaFor([],assignment.assignment_id,false,r.round_no)+'</details>').join('');
 const currentRound=prior.length?Math.max(...prior.map(r=>Number(r.round_no)||0))+1:1;
 panel.innerHTML=(assignment.unrelated_requested_at&&assignment.unrelated_reason?'<p><b>เหตุผลแจ้งไม่เกี่ยวข้อง:</b> '+esc(assignment.unrelated_reason)+'</p>':'')+(fields(response)||'<p class="muted">ยังไม่มีคำตอบ</p>')+comments+(notes.qa_note?'<p><b>หมายเหตุ QA:</b> '+esc(notes.qa_note)+'</p>':'')+(notes.review_comment?'<p><b>ความคิดเห็นตรวจรับ:</b> '+esc(notes.review_comment)+'</p>':'')+mediaFor([],assignment.assignment_id,false,currentRound)+(assignment.responsible_name?'<p class="response-footer-meta"><b>ผู้รับผิดชอบ:</b> '+esc(assignment.responsible_name)+'</p>':'')+rounds;
 return panel;
}
function appendCatalogUnassigned(parent,issues){
 if(!issues.length)return;
 const section=document.createElement('section');
 section.className='sheet catalog-unassigned';
 section.innerHTML='<h2>รายละเอียดที่ยังไม่ได้ระบุแผนกรับเรื่อง</h2>';
 for(const issue of [...issues].sort((a,b)=>Number(a.issue_number)-Number(b.issue_number))){
  const article=document.createElement('article');
  article.id='catalog-issue-'+issue.issue_id;
  article.innerHTML='<h3>'+esc(issue.issue_number)+'. '+esc(categoryName(issue.category_code,issue.category_other||'')||'รายละเอียดปัญหา')+
   '</h3><p class="expanded-issue-description">'+esc(issue.description||'')+'</p>';
  article.insertAdjacentHTML('beforeend',mediaFor([issue.issue_id],null,false));article.append(buildIssueFacts(issue,issue.request_due_date));
  if(QA.profile.role==='system_admin'&&issue.issue_id!=='legacy')mountAdminIssueMenu(article.querySelector('h3'),issue);
  section.append(article);
 }
 parent.append(section);
}
function detailState(state){const host=$('captureArea');if(host){host.dataset.detailState=state;host.setAttribute('aria-busy',String(state==='loading'));}const loading=$('detailLoading');if(loading)loading.hidden=state!=='loading';$('pdfButton').disabled=state!=='ready';}
const workflowReasonLabels={
 ADMIN_ROLLBACK:'เหตุผลที่ System Admin ย้อนสถานะ',
 RETURN:'เหตุผลที่หัวหน้าแผนกส่งกลับแก้ไข'
};
function assignmentReasons(rows){
 const byAssignment=new Map();
 if(!Array.isArray(rows))return byAssignment;
 for(const row of rows){
  if(!Object.hasOwn(workflowReasonLabels,row.action)||typeof row.reason!=='string'||!row.reason.trim())continue;
  const key=String(row.assignment_id);
  if(!byAssignment.has(key))byAssignment.set(key,[]);
  byAssignment.get(key).push(row);
 }
 return byAssignment;
}
function workflowReasonNote(event){
 const note=document.createElement('aside');
 note.className='workflow-reason-note';
 note.dataset.action=event.action;
 const heading=document.createElement('strong');
 heading.textContent=event.kind==='EXEC_RECHECK'?'เหตุผลที่ส่งให้ตรวจสอบอีกครั้ง':event.kind==='ADMIN_RETURN_TO_OWNER'?'เหตุผลที่ System Admin ส่งกลับแก้ไข':workflowReasonLabels[event.action];
 const reason=document.createElement('p');
 reason.textContent=event.reason;
 note.append(heading,reason);
 const date=new Date(event.created_at);
 if(Number.isFinite(date.getTime())){
  const time=document.createElement('time');
  time.dateTime=date.toISOString();
  time.textContent=date.toLocaleString('th-TH',{timeZone:'Asia/Bangkok'});
  note.append(time);
 }
 return note;
}
async function render(requestedFocus={}){
 closeAdminStatusMenu();
 if(!await flushDamageDrafts()){setNote('ยังมีมูลค่าความเสียหายที่บันทึกไม่สำเร็จ',true);return false;}
 if(activePickers.some(p=>p.isPreparing())){setNote(QAMediaPicker.preparingMessage);return false;}if(window.QAWork&&!await QAWork.flushAll()){setNote('ยังมีคอมเมนต์ที่บันทึกไม่สำเร็จ กรุณาตรวจสอบก่อนเปลี่ยนหน้า',true);return false;}const focusContext={...captureDetailFocus(),...requestedFocus};$('requestHeaderEditor')?._dispose?.();detailState('loading');damageDrafts.clear();activePickers.forEach(p=>p.destroy());activePickers=[];clearTimeout(departmentHighlightTimer);if(!jobId){setNote('ไม่พบหมายเลขงาน',true);detailState('error');return false;}
 try{
 // These secured reads use the same job ID and do not depend on one another.
 // Settle every read so optional history errors cannot reject an unread promise.
 signedUrls.clear();
 previewObserver?.disconnect();
 // A shared meeting view must never silently fall back to a department-only dataset.
 const shared=await rpc('qa_meeting_view_v1',{p_job_id:jobId});
 const catalog=shared?.catalog;
 if(!catalog||!Array.isArray(catalog.assignments)||!Array.isArray(shared?.detail?.assignments))throw Error('ข้อมูลใบงานรวมไม่สมบูรณ์');
 const catalogOnly=catalog.workflow_visible!==true;
 const loaded=await Promise.allSettled([
  loadCategoryNames(),catalogOnly?shared.detail:rpc('qa_vnext_job_detail',{p_job_id:jobId}),
  {rows:shared.media,roundReady:true},shared.rounds,shared.timeline,
  catalogOnly?{issues:{},assignments:{}}:rpc('qa_workflow_notes_v1',{p_job_id:jobId}),
  shared.reasons,shared.damage,shared.executive,
  !catalogOnly&&QA.profile.role==='system_admin'?rpc('qa_admin_status_options_v1',{p_job_id:jobId}):{},
  !catalogOnly&&QA.profile.role==='system_admin'?rpc('qa_admin_partial_options_v1',{p_job_id:jobId}):{}]);
 $('catalogReadOnly').hidden=!catalogOnly;
 $('pdfButton').hidden=catalogOnly;
 $('jobHistory').hidden=false;
 for(const index of [0,1,5])if(loaded[index].status==='rejected')throw loaded[index].reason;
 detail=loaded[1].value;
 detail._catalogOnly=catalogOnly;
 detail._adminStatusOptions=loaded[9]?.status==='fulfilled'?loaded[9].value:{};
 detail._partialOptions=loaded[10]?.status==='fulfilled'?loaded[10].value:{};
 if(QA.profile.role==='system_admin'&&loaded[10]?.status==='rejected')console.warn('Partial trash options unavailable',loaded[10].reason);
 if(!catalogOnly&&QA.profile.role==='system_admin'&&loaded[9]?.status==='rejected')console.warn('Admin status options unavailable',loaded[9].reason);
 detail._sharedNotes=shared.notes||{issues:{},assignments:{}};
 const executive=loaded[8]?.status==='fulfilled'?loaded[8].value:null;
 detail._executive=Array.isArray(executive?.certifications)?executive:null;
 if(QA.profile.role==='system_admin'&&detail._executive===null&&!catalogOnly&&loaded[8]?.status==='rejected'){
  setNote('เปิดขั้นรับรองไม่ได้ กรุณาตรวจสอบการติดตั้ง SQL ขั้นรับรอง',true);
 }
 if(QA.profile?.role==='viewer'||catalogOnly)detail.can_manage_issues=false;
 detail._workflow_history=loaded[4].status==='fulfilled'?loaded[4].value:[];
 const workflowRows=catalogOnly?[]:(detail.assignments||[]);
 const authorizedAssignments=catalogOnly?[]:QAWorkflow.visibleAssignments(QA.profile,detail,workflowRows);
 const authorizedById=new Map(authorizedAssignments.map(a=>[String(a.assignment_id),a]));
 const readRows=new Map();
 // Merge issue IDs as well as assignment IDs. A department's workflow subset
 // must not overwrite the complete list returned by the catalog.
 for(const a of [...catalog.assignments,...shared.detail.assignments,...workflowRows]){
  const key=String(a.assignment_id),old=readRows.get(key)||{};
  const items=new Map((old.issues||[]).map(i=>[String(i.issue_id),i]));
  for(const i of a.issues||[])items.set(String(i.issue_id),{...items.get(String(i.issue_id)),...i});
  readRows.set(key,{...old,...a,issues:[...items.values()].sort((x,y)=>Number(x.issue_number)-Number(y.issue_number))});
 }
 detail.assignments=[...readRows.values()].map(a=>{
  const auth=authorizedById.get(String(a.assignment_id));
  // Only the secured workflow result supplies action controls and versions.
  if(!auth)return {...a,_catalogRead:true,_actionIssueIds:[]};
  const actionIds=(auth.issues||[]).map(i=>String(i.issue_id));
  auth._actionIssueIds=actionIds;
  return {...a,...auth,issues:a.issues,_actionIssueIds:actionIds};
 });
 const assignedIds=new Set(detail.assignments.flatMap(a=>(a.issues||[]).map(i=>String(i.issue_id))));
 detail._unassignedIssues=(catalog.unassigned_issues||[]).filter(i=>!assignedIds.has(String(i.issue_id)));
 media=loaded[2].status==='fulfilled'?loaded[2].value.rows:[];mediaRoundReady=loaded[2].status==='fulfilled'&&loaded[2].value.roundReady;
 if(loaded[2].status==='rejected')setNote('โหลดไฟล์แนบไม่ครบ: '+(loaded[2].reason?.message||'ตรวจสอบสิทธิ์ Supabase'),true);
 // Correction history remains supplementary and may fail independently.
 let archived=loaded[3].status==='fulfilled'?loaded[3].value:[],roundLoadWarning='';
 if(loaded[3].status==='rejected'){const error=loaded[3].reason;roundLoadWarning='โหลดประวัติการแก้ไขไม่สำเร็จ: '+(error?.message||String(error));console.warn('Correction rounds unavailable:',error);}
 completedRounds=new Map();for(const row of (Array.isArray(archived)?archived:[])){const key=String(row.assignment_id);if(!completedRounds.has(key))completedRounds.set(key,[]);completedRounds.get(key).push(row);}
 if(roundLoadWarning)setNote(roundLoadWarning,true);
 detail.assignments=(detail.assignments||[]).filter(a=>(a.issues||[]).length>0).sort((a,b)=>String(a.department_code).localeCompare(String(b.department_code))||String(a.assignment_id).localeCompare(String(b.assignment_id)));
 if(!Array.isArray(media))media=[];
 if(detail.assignments.some(a=>QAWorkflow.permissions(QA.profile,detail,a).canResolveUnrelated)){try{const rec=await rpc('qa_vnext_receivers',{});receivingDepartments=Array.isArray(rec)?rec.map(x=>({code:String(x.department_code||x.code||''),enabled:x.enabled!==false})).filter(x=>x.code&&x.enabled):[];}catch(_e){receivingDepartments=[];}}
 const appendBtn=$('appendIssueBtn');if(appendBtn){
  appendBtn.hidden=!canAppendIssue();
  appendBtn.onclick=async()=>{if(appendBtn.disabled)return;appendBtn.disabled=true;
   try{await openRequestHeaderEditor(true);}catch(error){setNote('เปิดฟอร์มเพิ่มปัญหาไม่ได้: '+requestEditError(error),true);}
   finally{appendBtn.disabled=false;}};
 }
 const editBtn=$('editRequestBtn');if(editBtn){editBtn.hidden=!detail.can_manage_issues;editBtn.textContent='แก้ไขใบแจ้ง';editBtn.onclick=async()=>{if(editBtn.disabled)return;editBtn.disabled=true;try{await openRequestHeaderEditor();}catch(e){setNote('เปิดแก้ไขใบแจ้งไม่ได้: '+requestEditError(e),true);}finally{editBtn.disabled=false;}};}

 if(!catalogOnly){
 const pendingLine=sessionStorage.getItem('qa-v49-pending-line:'+jobId);if(pendingLine){try{receiverChangeRetryButton(JSON.parse(pendingLine));}catch(_e){sessionStorage.removeItem('qa-v49-pending-line:'+jobId);}}
 const warning=sessionStorage.getItem('qa-v38-line-warning:'+jobId);if(warning){setNote('บันทึกใบงานแล้ว แต่แจ้งเตือน LINE ไม่สำเร็จ: '+warning,true);sessionStorage.removeItem('qa-v38-line-warning:'+jobId);}
 if(sessionStorage.getItem('qa-full-edit-lines:'+jobId))requestLineRetry();
 }
 $('details').innerHTML=`<dl class="record-facts"><div><dt>Serial Number</dt><dd>${esc(detail.serial_no||'-')}</dd></div><div><dt>ลูกค้า</dt><dd>${esc(detail.customer_name||'-')}</dd></div><div><dt>ประเทศ</dt><dd>${esc(detail.country||'-')}</dd></div></dl>${String(detail.requester_remark||'').trim()?'<p class="record-remark"><b>Remark:</b> '+esc(detail.requester_remark)+'</p>':''}`;
 const list=$('assignments');list.replaceChildren();
 const unassigned=detail._unassignedIssues||[];
 if(!detail.assignments?.length){
  if(unassigned.length){
   appendCatalogUnassigned(list,unassigned);
   if(unassigned.some(issue=>issue.issue_id&&issue.issue_id!=='legacy'))appendDamageTotal(list.lastElementChild,loaded[7]);
   renderTracker(detail);detailState('ready');return true;
  }
  const forwarding=(detail._workflow_history||[]).some(isForwardHistory);
  list.innerHTML='<section class="sheet">'+(forwarding?'งานนี้ส่งต่อแล้ว':'ใบงานนี้ยังไม่มีรายละเอียดฝ่ายรับเรื่อง')+'</section>';
  renderTracker(detail);
  renderHistory(loaded[4]);
  if(forwarding){
   $('jobHistory').querySelector('details').open=true;
   document.querySelectorAll('.tracker-stages [data-step]').forEach(n=>{n.classList.remove('current','done');n.removeAttribute('aria-current');});
  }
  detailState('ready');return true;
 }
 // Section 2 is one permanent container. Every issue remains visible in order.
 const issueSheet=document.createElement('section');issueSheet.className='sheet issues-section';issueSheet.id='allIssues';
 issueSheet.innerHTML='<h2>รายละเอียด</h2><div id="allIssueCards"></div>';
 list.append(issueSheet);
 const issueHost=issueSheet.querySelector('#allIssueCards');
 // Shared issue number: multiple departments must show exactly the same code.
 const issueCodeFor=(a,i)=>String(detail.car_code||detail.job_id)+'-'+String(i.issue_number||1).padStart(2,'0');
 const displayedIssues=new Set();
 for(const a of detail.assignments){
  const deptGroup=document.createElement('div');deptGroup.className='issue-department-group';
  deptGroup.dataset.departmentCode=a.department_code;
  deptGroup.dataset.assignment=a.assignment_id;
  deptGroup.id='issue-dept-'+encodeURIComponent(a.assignment_id);
  const issueItems=[...(a.issues||[])].sort((x,y)=>Number(x.issue_number)-Number(y.issue_number));
  const cards=[];
  for(const i of issueItems){
   // An issue can be assigned to multiple departments. Show it in each department group,
   // so the flow button consistently takes the user to that department's issues.
   const uniqueKey=String(a.assignment_id)+':'+String(i.issue_id);
   if(displayedIssues.has(uniqueKey))continue;
   displayedIssues.add(uniqueKey);

   // The detail view is read-only for issuer data; edit through openRequestHeaderEditor().
   cards.push(`<article class="issue issue-card" id="issue-${esc(i.issue_id)}-${esc(a.assignment_id)}" data-issue-id="${esc(i.issue_id)}"><h3><span class="issue-code">${esc(issueCodeFor(a,i))}</span> · ปัญหา ${esc(i.issue_number)} <span class="issue-category">${esc(categoryName(i.category_code,i.category_other||''))}</span></h3><p><b>รายละเอียดปัญหา :</b> ${esc(i.description)}</p>${media.some(m=>m.scope==='ISSUE'&&m.issue_id===i.issue_id)?'<b>ไฟล์แนบจากผู้แจ้ง</b>':''}${mediaFor([i.issue_id],null,false)}</article>`);
  }
  if(a._catalogRead){deptGroup.innerHTML=cards.join('');deptGroup.append(catalogPanel(a,catalogOnly));}
  else deptGroup.innerHTML=`<h3 class="issue-dept-title">แผนก ${esc(a.department_code||'-')}</h3>${cards.join('')||'<p class="muted">ไม่มีรายการปัญหาสำหรับแผนกนี้</p>'}`;
  issueHost.append(deptGroup);
 }
 // Keep each response beside its own assignment issues; never guess a per-issue mapping.
 for(const a of authorizedAssignments.filter(a=>a.issues?.length)){
 const rights=jobSendRights(a,{hasResponseFiles:media.some(m=>m.scope==='ASSIGNMENT'&&m.assignment_id===a.assignment_id)});
 const mine=rights.own||rights.system;
 const isRequester=detail.is_requester||QA.profile?.role==='system_admin';
 // Department heads of the reporting department are the only intended final reviewers.
 const isFinalReviewer=!a.self_response&&rights.canFinalReview;
 const el=document.createElement('section');el.className='sheet department-panel';
 el.dataset.assignment=a.assignment_id;el.dataset.departmentCode=a.department_code;
 const isResponsible=String(a.responsible_user||'')===String(QA.profile?.user_id||'');
 const responseEditable=a.self_response?canSelfRespond()&&isResponsible&&a.status==='IN_PROGRESS':rights.canEdit;
 const pendingHeadReview=a.status==='IN_PROGRESS'&&Boolean(a.approval_requested_at);
 const showResponse=!QAWorkflow.awaitingDepartmentWork(a)&&(a.status!=='OPEN'||Boolean(a.responsible_user||a.accepted_at));
 // A requester should not see an empty Section 3 before the receiving department accepts.
 // Keep it available for the receiving department (including its acceptance controls).
 if(detail.is_requester && !mine && !showResponse && !rights.canResolveUnrelated && !QAWorkflow.awaitingDepartmentWork(a))continue;
 const priorRounds=(completedRounds.get(String(a.assignment_id))||[]).slice().sort((x,y)=>Number(x.round_no)-Number(y.round_no));
 const roundNumber=(priorRounds.length?Math.max(...priorRounds.map(r=>Number(r.round_no)||0)):0)+1;
 // A previously rejected job without a saved archive is NOT safe to edit: its old text
 // may still reside in the current assignment. Preserve it until audited repair SQL runs.
 const hasLegacyUnarchivedFailure=!a.self_response&&a.status==='IN_PROGRESS'&&!!String(a.requester_review_reason||'').trim()&&!a.approval_requested_at&&priorRounds.length===0;
 a._legacyLocked=hasLegacyUnarchivedFailure;
 const viewAssignment=detail.assignments.find(x=>String(x.assignment_id)===String(a.assignment_id));if(viewAssignment)viewAssignment._legacyLocked=hasLegacyUnarchivedFailure;
 const canEditCurrent=responseEditable&&!hasLegacyUnarchivedFailure;
 const canEditResponseMedia=loaded[2].status==='fulfilled'&&canEditCurrent&&isResponsible&&!a.self_response&&(!priorRounds.length||mediaRoundReady);
 const afterRejection=priorRounds.length>0&&a.status==='IN_PROGRESS'&&!a.approval_requested_at;
 const hasCurrentResponse=['receiver_problem_detail','problem_analysis','corrective_action','preventive_action'].some(k=>String(a[k]||'').trim())||media.some(m=>m.scope==='ASSIGNMENT'&&m.assignment_id===a.assignment_id&&Number(m.response_round||1)===roundNumber);
 const hideEmptyRework=afterRejection&&!canEditCurrent&&!hasCurrentResponse;
 const rejectedReason=String(a.requester_review_reason||priorRounds[priorRounds.length-1]?.rejection_reason||'').trim();
 const hasCurrentRound=showResponse&&!hideEmptyRework&&(hasCurrentResponse||a.issues.some(issue=>
  Object.values(issueResponse(a,String(issue.issue_id)).values).some(value=>String(value||'').trim())));
 const multipleRounds=priorRounds.length+(hasCurrentRound?1:0)>1;
 const foldCurrent=multipleRounds&&hasCurrentRound;
 const earlier=priorRounds.map(r=>`<section class="response-prior-round" ${multipleRounds?'data-round-no="'+esc(r.round_no)+'"':''}><h3>การแก้ไขครั้งที่ ${esc(r.round_no)}${esc(phase3LegacyRoundLabel(a,r.round_no))}</h3><p class="muted">เหตุผลที่ส่งกลับ: ${esc(r.rejection_reason||'-')}</p><p><b>รายละเอียดปัญหา/ข้อบกพร่อง:</b> ${esc(r.receiver_problem_detail||'-')}</p><p><b>วิเคราะห์สาเหตุ:</b> ${esc(r.problem_analysis||'-')}</p><p><b>การแก้ปัญหา:</b> ${esc(r.corrective_action||'-')}</p><p><b>การป้องกัน:</b> ${esc(r.preventive_action||'-')}</p><p><b>กำหนดเสร็จ:</b> ${esc(r.due_date||'-')}</p><h3>ไฟล์แนบการแก้ไขรอบนี้</h3>${mediaRoundReady?mediaFor([],a.assignment_id,false,Number(r.round_no)):'<p class="muted">เปิดไฟล์แนบรอบนี้ไม่ได้</p>'}</section>`).join('');
 const oldDataNotice=hasLegacyUnarchivedFailure?'<div class="rework-unarchived">แก้ไขคำตอบเดิมไม่ได้ · ติดต่อผู้ดูแล</div>':'';
 // Files attached in earlier rounds are view-only on rework; historical text is immutable in the DB.
 const systemAcceptNote=String(a.system_accept_comment||'').trim();
 const systemAcceptHtml=systemAcceptNote?'<aside class="system-accept-note"><h3>หมายเหตุจาก System Admin (รับงานแทน)</h3><p>'+esc(systemAcceptNote)+'</p></aside>':'';
 const responseMedia=showResponse?(priorRounds.length&&!mediaRoundReady?'<p class="action-note">เปิดไฟล์แนบตามรอบไม่ได้ · ติดต่อผู้ดูแล</p>':mediaFor([],a.assignment_id,canEditResponseMedia,roundNumber)):'';
 const issueNumbers=(a.issues||[]).map(i=>String(i.issue_number)).join(', ');
 el.innerHTML=`<h3 class="response-title">การดำเนินงาน — ${esc(assignmentName(a))} · ปัญหา ${esc(issueNumbers)} <span class="badge">${esc(assignmentStatus(a))}</span></h3>
 ${systemAcceptHtml}
 ${showResponse?(hideEmptyRework?`${earlier}${oldDataNotice}<p class="requester-return-result" role="status"><strong>ตรวจสอบไม่ผ่าน — ส่งกลับแก้ไข</strong><span>${esc(rejectedReason||'รอแผนกดำเนินการแก้ไข')}</span></p><div class="no-print actions"></div>`:`${earlier}${oldDataNotice}
 ${foldCurrent?'<details class="prior-round-disclosure current-round-disclosure" data-round-key="'+esc(a.assignment_id+':'+roundNumber)+'"><summary>การแก้ไขครั้งที่ '+roundNumber+'</summary>':''}
 <p class="prior-shared-answer muted" hidden>คำตอบร่วม</p><div class="response-fields-grid"><label class="field response-field-card response-extra-detail" data-field-step="1">รายละเอียดปัญหา/ข้อบกพร่อง<textarea class="recv" ${!canEditCurrent?'disabled':''}>${esc(a.receiver_problem_detail||'')}</textarea></label>
 <label class="field response-field-card" data-field-step="2">วิเคราะห์สาเหตุ<textarea class="analysis" ${!canEditCurrent?'disabled':''}>${esc(a.problem_analysis||'')}</textarea></label>
 <label class="field response-field-card" data-field-step="3">การแก้ปัญหา<textarea class="fix" ${!canEditCurrent?'disabled':''}>${esc(a.corrective_action||'')}</textarea></label>
 <label class="field response-field-card" data-field-step="4">การป้องกัน<textarea class="prevent" ${!canEditCurrent?'disabled':''}>${esc(a.preventive_action||'')}</textarea></label></div>
 ${responseMedia?'<h3>ไฟล์แนบฝ่ายรับเรื่อง</h3>':''}<div class="current-response-media" ${responseMedia?'':'hidden'}>${responseMedia}</div>
 ${(a.responsible_name||a.responsible_user)?'<p class="response-footer-meta"><b>ผู้รับผิดชอบ:</b> '+esc(a.responsible_name||a.responsible_user)+'</p>':''}
 ${canEditResponseMedia?'<div class="response-picker no-print"></div>':''}${canEditCurrent&&!a.self_response?'<p class="response-draft-state no-print" role="status" aria-live="polite"></p>':''}
 ${foldCurrent?'</details>':''}
 <div class="no-print actions"></div>
 ${a.self_response?(a.requester_review_reason?'<p class="qa-self-response-reason"><b>เหตุผลที่ส่งกลับ:</b> '+esc(a.requester_review_reason)+'</p>':''):''}`) : ''}${!showResponse?'<p class="operation-waiting">รอการรับเรื่อง/ดำเนินงาน</p><div class="no-print actions"></div>':''}`;
 if(a.unrelated_requested_at){const note=document.createElement('p');note.className='shared-response-note';note.textContent=(a.status==='CANCELLED'?'ไม่เกี่ยวข้อง: ':'รอพิจารณาฝ่ายรับเรื่อง: ')+(a.unrelated_reason||'แจ้งว่าไม่เกี่ยวข้อง');el.prepend(note);}
 const actions=el.querySelector('.actions');
 function btn(text,action,color='secondary'){const b=document.createElement('button');b.type='button';b.textContent=text;b.className=color+(['HEAD_SEND','APPROVE'].includes(action)?' role-send-green':'');b.dataset.responseAction=action;b.onclick=()=>act(a,action,el);actions.append(b);}
 if(a.self_response){
  const issueId=a.issues[0].issue_id;
  const selfButton=(text,action,values)=>{
   const b=document.createElement('button');b.type='button';b.className='secondary';b.textContent=text;
   b.dataset.responseAction=action;b.onclick=()=>{const data=values?.();if(data!==false)void selfAction(issueId,action,b,a,data);};
   actions.append(b);
  };
  if(canEditCurrent)selfButton(QA.profile.role==='department_admin'?'บันทึกคำตอบ':'ส่งงานให้หัวหน้า','SUBMIT',()=>{
   const inputs={problem_analysis:el.querySelector('.analysis'),corrective_action:el.querySelector('.fix'),preventive_action:el.querySelector('.prevent')};
   for(const input of Object.values(inputs))if(!input.value.trim()){setNote('กรอกคำตอบให้ครบทั้งสามช่อง',true);input.focus();return false;}
   return Object.fromEntries(Object.entries(inputs).map(([key,input])=>[key,input.value]));
  });
  if(QA.profile.role==='department_admin'&&QA.profile.department===a.department_code&&!isResponsible&&pendingHeadReview){
   selfButton('อนุมัติคำตอบ','APPROVE');
   selfButton('ส่งกลับแก้ไข','RETURN',()=>{
    let input=el.querySelector('.qa-self-return');
    if(!input){const field=document.createElement('label');field.className='field';field.textContent='เหตุผลที่ส่งกลับ';input=document.createElement('textarea');input.className='qa-self-return';input.maxLength=2000;field.append(input);actions.before(field);input.focus();return false;}
    if(!input.value.trim()){setNote('กรุณาระบุเหตุผลที่ส่งกลับ',true);input.focus();return false;}
    return {reason:input.value.trim()};
   });
  }
 }else{
 if(rights.canAccept)btn('รับงาน','ACCEPT');
 if(canEditCurrent){
  btn('บันทึกคำตอบ','SAVE_DRAFT');
  if(rights.canHeadSend)btn('ส่งงาน','HEAD_SEND');
  if(rights.canRequestApproval)btn('ส่งงานให้หัวหน้าตรวจ','REQUEST_APPROVAL');
 }
 if(rights.canReopenResponse)btn('แก้ไขคำตอบ','REOPEN_RESPONSE');
 if(rights.canApprove){btn('ส่งงาน','APPROVE');btn('ส่งกลับให้แก้ไข','RETURN','danger');}
 if(isFinalReviewer){btn('ผ่าน','REQUESTER_PASS');btn('ไม่ผ่าน','REQUESTER_FAIL','danger');}
 // Direct forwarding replaces new unrelated-return requests. Existing pending cases remain resolvable.
 if(rights.canResolveUnrelated){
  const routing=document.createElement('div');routing.className='unrelated-routing no-print';
  routing.innerHTML='<h3>เลือกแผนกผู้รับผิดชอบใหม่</h3><div class="unrelated-choices"><label><input type="radio" name="unrelated-'+esc(a.assignment_id)+'" value="change" checked> เลือกแผนกใหม่</label><label><input type="radio" name="unrelated-'+esc(a.assignment_id)+'" value="cancel"> ยืนยันไม่เกี่ยวข้อง</label><label><input type="radio" name="unrelated-'+esc(a.assignment_id)+'" value="reject"> ให้แผนกเดิมรับเรื่อง</label></div><div class="unrelated-target-fields"><label>ปัญหาที่ต้องการเปลี่ยน<select class="unrelated-issue">'+a.issues.map(i=>'<option value="'+esc(i.issue_id)+'">ปัญหา '+esc(i.issue_number)+' · '+esc(i.description)+'</option>').join('')+'</select></label><label>ฝ่ายรับเรื่องใหม่<select class="unrelated-target"><option value="">เลือกแผนกใหม่</option>'+receivingDepartments.filter(d=>d.code!==a.department_code).map(d=>'<option value="'+esc(d.code)+'">'+esc(d.code)+'</option>').join('')+'</select></label></div>';
  for(const input of routing.querySelectorAll('input[type=radio]'))input.onchange=()=>{routing.querySelector('.unrelated-target-fields').hidden=input.value!=='change';};
  const confirmButton=document.createElement('button');confirmButton.type='button';confirmButton.textContent='ยืนยัน';confirmButton.onclick=()=>{const choice=routing.querySelector('input[type=radio]:checked')?.value;if(!choice){setNote('กรุณาเลือกผลการพิจารณาก่อนยืนยัน',true);return;}if(choice==='change')resolveUnrelatedReceiver(a,routing,confirmButton);else if(choice==='reject')act(a,'UNRELATED_REJECT',el);else act(a,'UNRELATED_CONFIRM',el);};routing.append(confirmButton);el.append(routing);
 }
 }
 if(rights.system&&a.responsible_user&&!a.unrelated_requested_at&&
    (['IN_PROGRESS','WAITING_REVIEW'].includes(a.status)||a.status==='CLOSED'&&!detail._executive)&&!(a.status==='IN_PROGRESS'&&a.needs_rework&&!a.approval_requested_at)){
  const button=document.createElement('button');
  button.type='button';
  button.className='danger admin-return-to-owner';
  button.textContent='ส่งกลับให้ผู้รับผิดชอบแก้ไข';
  button.onclick=()=>adminReturnToOwner(a,button);
  actions.append(button);
 }
 for(const btnNote of el.querySelectorAll('.media-note-save'))btnNote.addEventListener('click',async()=>{
  const input=[...el.querySelectorAll('.media-note-input')].find(x=>x.dataset.attachment===btnNote.dataset.attachment);
  if(!input)return;btnNote.disabled=true;try{await rpc('qa_v38_media_set_note',{p_attachment_id:btnNote.dataset.attachment,p_note:input.value});setNote('บันทึกหมายเหตุเรียบร้อย');}catch(e){setNote('บันทึกหมายเหตุไม่สำเร็จ: '+e.message,true)}finally{btnNote.disabled=false}
 });
 if(el.querySelector('.response-fields-grid')){
  const fields=new Map(Object.entries({'.analysis':'problem_analysis','.fix':'corrective_action','.prevent':'preventive_action'}));
  const editors=new Map(),outputs=new Map();
  for(const [selector] of fields){
   const input=el.querySelector(selector),output=document.createElement('div');
   output.className='read-text';input.after(output);
   editors.set(selector,input);outputs.set(selector,output);
  }
  const state=el.querySelector('.response-draft-state');
  const legacy=el.querySelector('.prior-shared-answer');
  const picker=el.querySelector('.response-picker');
  const editButton=document.createElement('button');
  editButton.type='button';editButton.dataset.guideEdit='1';editButton.className='secondary';editButton.textContent='แก้ไขคำตอบ';
  if(canEditCurrent)actions.prepend(editButton);
  const editActions=[...actions.querySelectorAll('[data-response-action]')].filter(button=>
   ['SAVE_DRAFT','HEAD_SEND','REQUEST_APPROVAL','SUBMIT'].includes(button.dataset.responseAction));
  function showEditor(on){
   for(const [selector,input] of editors){
    input.hidden=!on;outputs.get(selector).hidden=on;
    if(selector==='.recv'&&input.closest('.response-extra-detail'))input.closest('.response-extra-detail').hidden=!on;
   }
   for(const button of editActions)button.hidden=!on&&['SAVE_DRAFT','SUBMIT'].includes(button.dataset.responseAction);
   editButton.hidden=on;
   if(state)state.hidden=!on;
   if(picker)picker.hidden=!on;
  }
  const key=String(a.assignment_id)+':'+roundNumber;
  if(canEditResponseMedia){
   el.dataset.queueKey=key;
   if(!responseQueues.has(key))responseQueues.set(key,[]);
   const entries=responseQueues.get(key),registeredIds=new Set(media.map(m=>String(m.attachment_id)));
   for(let index=entries.length-1;index>=0;index--){
    if(entries[index].attachmentId&&registeredIds.has(String(entries[index].attachmentId))
      &&entries[index].savedNote===(entries[index].note||''))entries.splice(index,1);
   }
   const currentFiles=media.filter(m=>m.scope==='ASSIGNMENT'&&m.assignment_id===a.assignment_id&&Number(m.response_round||1)===roundNumber);
   activePickers.push(QAMediaPicker.mount(picker,{entries,existing:()=>({
    images:currentFiles.filter(m=>m.kind==='IMAGE').length,videos:currentFiles.filter(m=>m.kind==='VIDEO').length
   }),onChange:()=>{
    if($('feedback').textContent===QAMediaPicker.preparingMessage&&!activePickers.some(p=>p.isPreparing()))setNote('');
   },onError:message=>setNote(message,true)}));
  }
  const dirty=()=>{
   responseDrafts.set(el.dataset.draftKey,{issueId:el.dataset.issueId,version:a.version,values:Object.fromEntries([...editors].map(([selector,input])=>[selector,input.value]))});
   if(state){state.textContent='มีคำตอบที่ยังไม่ได้บันทึก';state.dataset.state='unsaved';}
  };
  if(canEditCurrent){
   for(const input of editors.values())input.addEventListener('input',dirty);
   editButton.onclick=()=>{
    editingResponses.add(el.dataset.editorKey);
    const currentRound=el.querySelector('.current-round-disclosure');if(currentRound)currentRound.open=true;
   showEditor(true);editors.get('.analysis').focus();
   };
  }
  el._mountIssue=issue=>{
   const issueId=String(issue.issue_id);
   el.dataset.issueId=issueId;
   el.dataset.draftKey=key+':'+issueId;
   el.dataset.editorKey=String(a.assignment_id)+':'+issueId;
   const saved=responseDrafts.get(el.dataset.draftKey);
   const current=issueResponse(a,issueId);
   const authorNode=el.querySelector('.phase4-author'),author=phase4Author(a,issue);if(authorNode){authorNode.textContent=author?'ผู้ตอบ: '+author:'';authorNode.hidden=!author;}
   let anyAnswer=false;
   for(const [selector,field] of fields){
    const value=String(current.values[field]||'');
    anyAnswer ||= Boolean(value.trim());
    const input=editors.get(selector);
    input.value=saved?.values[selector]??value;
    input.readOnly=Boolean(saved&&saved.version!==a.version);
    outputs.get(selector).textContent=value||'—';
   }
   legacy.hidden=!current.shared||!anyAnswer;
   if(state){
    state.textContent=saved&&saved.version!==a.version?'ใบงานเปลี่ยนระหว่างแก้ไข คัดลอกข้อความฉบับร่างไว้ก่อนเปิดข้อมูลล่าสุด':
     saved?'มีคำตอบที่ยังไม่ได้บันทึก':anyAnswer?'คำตอบที่บันทึกไว้':'ยังไม่มีคำตอบที่บันทึก';
    state.dataset.state=saved?'unsaved':anyAnswer?'draft':'empty';
   }
   showEditor(canEditCurrent&&(Boolean(saved)||editingResponses.has(el.dataset.editorKey)));
  };
 }
 const group=[...issueHost.querySelectorAll('.issue-department-group')].find(g=>g.dataset.assignment===String(a.assignment_id));
 // A single-issue assignment has an unambiguous mapping. A multi-issue
 // assignment retains one clearly labelled shared response instead of duplicating it.
 const responseHost=group&&((a.issues||[]).length===1?group.querySelector('.issue-card'):group);
 (responseHost||issueHost).append(el);
 if(actions.children.length){const outside=document.createElement('div');outside.className='department-action-bar no-print';outside.dataset.assignment=a.assignment_id;outside.append(...Array.from(actions.childNodes));actions.remove();el.append(outside);}
 }
 const reasons=assignmentReasons(loaded[6]?.status==='fulfilled'?loaded[6].value:[]);
 organizeDetailPanels(issueSheet,issueHost,focusContext.departmentOpen,reasons);
 appendCatalogUnassigned(list,unassigned);
 appendDamageTotal(unassigned.length?list.lastElementChild:issueSheet,loaded[7]);
 if(!catalogOnly)QAWork.mount({detail,jobId,notes:{issues:{...detail._sharedNotes.issues,...loaded[5].value.issues},assignments:{...detail._sharedNotes.assignments,...loaded[5].value.assignments}},root:issueSheet,media,getUrl,rpc,note:setNote,render,
  queueEvents:queueRequestEvents,sendEvents:sendRequestLines,complete:returnHome,prepareForward:async(a,issueId)=>!activePickers.some(p=>p.isPreparing())&&![...responseDrafts.keys()].some(key=>key.startsWith(String(a.assignment_id)+':'))&&![...responseQueues.entries()].some(([key,rows])=>key.startsWith(String(a.assignment_id)+':')&&rows.length)});
 renderTracker(detail);
 renderHistory(loaded[4]);
 detailState('ready');
 const browseIssue=fromAllJobs&&!requestedFocus.action&&QAStatus.issueFromHash(location.hash)&&!(detail.assignments||[]).some(a=>(a.issues||[]).some(i=>nextDetailStep(a,i))); 
 if(browseIssue){
  const fold=[...issueHost.children].find(node=>node.dataset.issueId===browseIssue);
  fold?._openIssue();
 }else if(!catalogOnly)guideDetail(focusContext);
 return true;
 }catch(e){const message=['PGRST202','42883'].includes(String(e.code||''))?'ไม่พบ RPC ที่จำเป็นสำหรับใบงานรวม กรุณาตรวจสอบ SQL ใน Supabase':e.message;setNote('อ่านใบงานไม่สำเร็จ: '+message,true);$('details').textContent='โปรดตรวจสิทธิ์ หรือกลับไปเปิดใบงานเดิม';$('assignments').replaceChildren();detailState('error');return false;}}
// Each issue is one collapsed list row. Move bound assignment forms between
// issue folds so a shared response has exactly one live editor and one version.
const issueDamageFormat=new Intl.NumberFormat('th-TH',{minimumFractionDigits:2,maximumFractionDigits:2});
const damageDrafts=new Map();
let damageSaveQueue=Promise.resolve();
function canEditDamage(){
 return ['system_admin','department_admin'].includes(QA.profile?.role);
}
function formatDamageAmount(amount){
 return amount==null?'':issueDamageFormat.format(amount)+' บาท';
}
function showDamageTotal(amount){
 const output=$('issueDamageTotal');
 if(output)output.textContent=amount==null?'—':formatDamageAmount(amount);
}
function appendDamageTotal(container,result){
 const row=document.createElement('div');
 row.className='issue-damage-total';
 const label=document.createElement('span');
 label.id='issueDamageTotalLabel';label.textContent='มูลค่าความเสียหายรวม :';
 const total=document.createElement('output');
 total.id='issueDamageTotal';total.setAttribute('aria-labelledby',label.id);total.setAttribute('aria-live','polite');
 row.append(label,total);container.append(row);
 showDamageTotal(result.status==='fulfilled'?result.value:null);
}
function mountDamageAmount(field,issue){
 const text=document.createElement('span');text.className='issue-damage-value';
 const showValue=()=>{text.textContent=formatDamageAmount(issue.damage_amount_thb);};
 showValue();
 field.append(text);
 if(!canEditDamage()||detail._catalogOnly||!detail.assignments.some(a=>!a._catalogRead&&(a._actionIssueIds||[]).includes(String(issue.issue_id))))return;

 text.classList.add('issue-damage-print');
 const editor=document.createElement('span');editor.className='issue-damage-editor no-print';
 const input=document.createElement('input');
 input.type='text';input.inputMode='decimal';input.autocomplete='off';input.maxLength=13;
 input.pattern='[0-9]{1,10}([.][0-9]{1,2})?';
 input.className='issue-damage-input';
 input.setAttribute('aria-label','มูลค่าความเสียหาย ปัญหา '+issue.issue_number+' (บาท)');
 const feedback=document.createElement('small');feedback.className='issue-damage-save-status';
 feedback.id='damage-save-'+issue.issue_id;feedback.setAttribute('role','status');
 input.setAttribute('aria-describedby',feedback.id);
 editor.append(input,'บาท',feedback);field.append(editor);

 let expected=issue.damage_amount_thb??null;
 let timer,pending,conflict=false;
 const expectedText=()=>String(expected??'');
 input.value=expectedText();
 const changed=()=>input.value!==expectedText();
 const valid=()=>input.validity.valid;
 const message=(value,error=false)=>{
  feedback.textContent=value;
  feedback.dataset.error=String(error);
 };
 function schedule(){
  clearTimeout(timer);
  timer=setTimeout(save,550);
 }
 function save(){
  clearTimeout(timer);
  if(pending)return pending;
  if(!changed())return Promise.resolve(true);
  if(conflict||!valid())return Promise.resolve(false);
  message('กำลังบันทึก…');
  pending=damageSaveQueue.then(async()=>{
   if(!valid()||conflict)return false;
   if(!changed())return true;
   const draft=input.value;
   try{
    const result=await rpc('qa_issue_set_damage_thb_v1',{
     p_job_id:jobId,p_issue_id:issue.issue_id,p_amount:draft||null,p_expected_amount:expected
    });
    expected=result.damage_amount_thb??null;
    issue.damage_amount_thb=expected;
    showValue();
    showDamageTotal(result.total_damage_thb);
    if(!result.saved){
     conflict=true;
     message('ยอดล่าสุด '+(formatDamageAmount(expected)||'เว้นว่าง')+' กรุณาแก้ยอดอีกครั้งเพื่อบันทึก',true);
     return false;
    }
    if(input.value===draft){
     input.value=expectedText();
     message('บันทึกแล้ว');
    }
    return true;
   }catch(error){
    message(error?.message?.includes('DAMAGE_ADMIN_REQUIRED')?'บัญชีนี้ไม่มีสิทธิ์แก้ไขยอด':'บันทึกยอดไม่สำเร็จ กรุณาลองอีกครั้ง',true);
    return false;
   }
  }).then(saved=>{
   pending=null;
   clearTimeout(timer);
   if(!valid())message('กรอกตัวเลขและทศนิยมไม่เกิน 2 ตำแหน่ง',true);
   else if(saved&&changed())schedule();
   return saved;
  });
  damageSaveQueue=pending;
  return pending;
 }
 input.addEventListener('input',()=>{
  clearTimeout(timer);
  conflict=false;
  const invalid=!valid();
  if(invalid)input.setAttribute('aria-invalid','true');
  else input.removeAttribute('aria-invalid');
  if(invalid)message('กรอกตัวเลขและทศนิยมไม่เกิน 2 ตำแหน่ง',true);
  else if(changed()){
   message('กำลังบันทึก…');
   schedule();
  }else message('');
 });
 input.addEventListener('blur',()=>{void save();});
 damageDrafts.set(String(issue.issue_id),{
  unsaved:()=>Boolean(pending)||changed(),
  async flush(){
   while(pending||changed()){
    if(!await save())return false;
   }
   return true;
  }
 });
}
async function flushDamageDrafts(){
 const saved=await Promise.all([...damageDrafts.values()].map(draft=>draft.flush()));
 return saved.every(Boolean);
}
window.addEventListener('beforeunload',event=>{
 if(responseDrafts.size||[...responseQueues.values()].some(queue=>queue.length)||[...damageDrafts.values()].some(draft=>draft.unsaved())){
  event.preventDefault();
  event.returnValue='';
 }
});
const issueDueDateFormat=new Intl.DateTimeFormat('th-TH',{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'Asia/Bangkok'});
function buildIssueFacts(issue,requesterDue){
 const facts=document.createElement('dl');facts.className='issue-facts';
 const addFact=(className,label,value,date)=>{
  const group=document.createElement('div');
  group.className=className;
  const term=document.createElement('dt'),description=document.createElement('dd');
  term.textContent=label;
  if(date){
   const time=document.createElement('time');time.dateTime=date;time.textContent=value;
   description.append(time);
  }else description.textContent=value;
  group.append(term,description);facts.append(group);
  return description;
 };
 const occurrence=String(issue.occurrence_type??'').trim().toUpperCase();
 if(occurrence==='OLD'||occurrence==='NEW')addFact('issue-occurrence','ประเภท',occurrence==='OLD'?'ปัญหาเก่า':'ปัญหาใหม่');
 if(requesterDue)addFact('issue-request-due','กำหนดเสร็จ',issueDueDateFormat.format(new Date(requesterDue+'T00:00:00+07:00')),requesterDue);
 if(issue.issue_id&&issue.issue_id!=='legacy'){
  const field=addFact('issue-damage-row','มูลค่าความเสียหาย','');field.className='issue-damage-fact';
  mountDamageAmount(field,issue);
 }
 return facts;
}
function organizeDetailPanels(issueSheet,issueHost,openDepartments=[],reasons=new Map()){
 const compactAdmin=String(QA.profile?.role||'').toLowerCase()==='system_admin';
 const assignments=detail.assignments||[],issues=new Map(),groups=new Map(),sourceCards=new Map();
 for(const a of assignments)for(const i of a.issues||[]){const key=String(i.issue_id);if(!issues.has(key))issues.set(key,{issue:i,assignments:[]});issues.get(key).assignments.push(a);}
 const foldDepartments=true; // All departments are visible; only actionable sections open automatically.
 const openSet=new Set(openDepartments);
 const storage=document.createElement('div');storage.className='issue-response-storage';storage.hidden=true;
 const cardBank=document.createElement('div'),panelBank=document.createElement('div');storage.append(cardBank,panelBank);
 const attention=a=>{const text=a._catalogRead||a.self_response?'':QAWorkflow.reviewAttention(QA.profile,detail,a);return text?'<span class="review-attention"><span aria-hidden="true">●</span> '+esc(text)+'</span>':'';};
 const statusBadge=(a,issue=null)=>'<span class="issue-status '+esc(QAStatus.canonical(a.status))+'">'+esc(assignmentStatus(a,issue))+'</span>';
 const badge=a=>attention(a)+statusBadge(a);
 for(const original of [...issueHost.querySelectorAll('.issue-department-group')]){
  const a=assignments.find(x=>String(x.assignment_id)===original.dataset.assignment);if(!a)continue;
  const panel=original.querySelector('.department-panel,.catalog-department-panel');if(panel)panel.remove();
  for(const card of [...original.querySelectorAll('.issue-card')]){card.querySelector(':scope>h3')?.remove();for(const p of card.querySelectorAll(':scope>p:not(.muted)'))p.remove();if(compactAdmin){card.dataset.referenceCode=card.querySelector('.issue-code')?.textContent||'';card.classList.add('admin-source-card');for(const n of [...card.children])if(n.matches('h3,p:not(.muted)'))n.remove();}
   sourceCards.set(String(a.assignment_id)+':'+card.dataset.issueId,card);cardBank.append(card);}
  const group=document.createElement('section');group.className='issue-department-group issue-operation-group'+(compactAdmin?' admin-operation-group':'');group.id=original.id;group.dataset.assignment=a.assignment_id;group.dataset.departmentCode=a.department_code;
  group.innerHTML='<div class="operation-department-heading"><strong>'+esc(assignmentName(a))+'</strong>'+badge(a)+'</div>'+phase3LegacyNotice(a);
  for(const event of reasons.get(String(a.assignment_id))||[]){
   if(event.action==='RETURN'&&a.self_response&&a.requester_review_reason===event.reason)continue;
   group.append(workflowReasonNote(event));
  }
  const accepted=!QAWorkflow.awaitingDepartmentWork(a)&&(Boolean(a.accepted_at||a.responsible_user)||['IN_PROGRESS','WAITING_REVIEW','CLOSED'].includes(a.status)),q=QAWorkflow.permissions(QA.profile,detail,a);
  const sources=document.createElement('div');sources.hidden=true;sources.className='received-issues';sources.dataset.filterAssignment=String(a.assignment_id);sources.innerHTML='<div class="source-issue-holder"></div>';
  if(a._catalogRead){group.append(sources,panel);}
  else if(!accepted){
   const dept=document.createElement('strong');dept.className='source-department-label';dept.textContent=a.department_code;group._sourceDepartmentLabel=dept;group.append(sources);
   if(panel){panel.querySelector('.response-title')?.remove();panel.querySelectorAll('.operation-waiting').forEach(n=>n.remove());panel.className='unaccepted-actions';if(panel.querySelector('button,.system-accept-note'))group.append(panel);}
  }else if(panel){panel.querySelector('.response-title')?.remove();group.append(sources,panel);}else group.append(sources);
  group._sourceDisclosure=sources;group._sourceParent=sources.parentElement;group._accepted=accepted;
  groups.set(String(a.assignment_id),group);panelBank.append(group);
 }
 issueHost.replaceChildren();issueSheet.append(storage);
 const count=document.createElement('p');count.className='section-count';count.textContent=(issues.size+(detail._unassignedIssues||[]).length)+' ปัญหา · '+new Set(assignments.map(a=>a.department_code)).size+' แผนก';issueSheet.querySelector('h2').after(count);
 let activeIssue=null;const folds=[];
 for(const {issue:i,assignments:related} of [...issues.values()].sort((a,b)=>Number(a.issue.issue_number)-Number(b.issue.issue_number))){
  const fold=document.createElement('details');fold.className='issue-disclosure'+(compactAdmin?' admin-compact-issue':'');fold.dataset.issueId=String(i.issue_id);fold.dataset.assignmentIds=related.map(a=>String(a.assignment_id)).join(',');
  const classification=window.QAIssueClassification;
  const level=String(i.severity_code??'').trim().toUpperCase();
  const severityCode=/^S[1-4]$/.test(level)?level:'';
  const severityBadge=severityCode?(classification?.badge(severityCode)||'<span class="qa-severity '+severityCode+'">'+severityCode+'</span>'):'';
  const issueLabel='ปัญหา '+i.issue_number+': '+i.description+(severityCode?' · ระดับความรุนแรง '+severityCode:'');
  fold.innerHTML='<summary aria-label="'+esc(issueLabel)+'"><span class="issue-row-number">'+esc(i.issue_number)+'.</span><span class="issue-row-description"><span class="issue-row-name" title="'+esc(i.description)+'">'+esc(categoryName(i.category_code,i.category_other||''))+'</span>'+severityBadge+'</span><span class="issue-row-departments">'+related.map(a=>'<span class="issue-department-state" data-filter-assignment="'+esc(a.assignment_id)+'"><span class="issue-responsible-department">'+esc(assignmentName(a))+'</span>'+statusBadge(a,i)+'</span>').join('')+'</span><span class="issue-row-chevron" aria-hidden="true"></span></summary>';
  // Show each issue's facts once, above all of its receiving departments.
  const body=document.createElement('div');body.className='issue-disclosure-body';
  body.innerHTML='<div class="issue-source-before-work"></div><div class="admin-department-list"></div><h3 class="issue-operations-title" hidden></h3><div class="issue-operation-host" hidden></div>';
  fold.append(body);
  const requesterDue=i.request_due_date||detail.request_due_date;
  const facts=buildIssueFacts(i,requesterDue);
  if(facts.childElementCount)body.prepend(facts);
  const local=related.find(a=>a.department_code===detail.from_department);
  if(canSelfRespond()&&!related.some(a=>a.self_response)&&related.some(a=>['OPEN','IN_PROGRESS','WAITING_REVIEW'].includes(a.status))
     &&(!local||local.status==='OPEN'&&!local.responsible_user&&!local.unrelated_requested_at)){
   const b=document.createElement('button');b.type='button';b.className='secondary no-print';
   b.textContent='ตอบปัญหาเอง';b.onclick=()=>selfAction(i.issue_id,'START',b);
   body.querySelector('.issue-source-before-work').before(b);
  }
  if(detail._catalogOnly){
   const description=document.createElement('p');description.className='expanded-issue-description';
   description.textContent=i.description||'';description.insertAdjacentHTML('beforeend',mediaFor([i.issue_id],null,false));body.prepend(description);const comment=detail._sharedNotes?.issues?.[i.issue_id];if(comment){const p=document.createElement('p');p.textContent='System Admin: '+comment;description.after(p);}
  }
  if(compactAdmin&&related.length!==1){const slot=document.createElement('span');slot.className='issue-admin-menu-slot';fold.querySelector('.issue-row-description').after(slot);mountAdminIssueMenu(slot,i);}
  if(compactAdmin&&related.length===1){const header=fold.querySelector('.issue-department-state');if(header)mountAdminStatusMenu(header,related[0],i,true);}
  const departmentFolds=new Map();
  if(foldDepartments&&related.length>1){
   const departmentsHost=body.querySelector('.admin-department-list');
   for(const a of related){
    const departmentFold=document.createElement('details');
    departmentFold.className='department-disclosure';
    departmentFold.dataset.filterAssignment=String(a.assignment_id);
    departmentFold.dataset.departmentFold=String(i.issue_id)+':'+String(a.assignment_id);
    departmentFold.open=openSet.has(departmentFold.dataset.departmentFold)||Boolean(nextDetailStep(a,i));
    const summary=document.createElement('summary');
    summary.innerHTML='<strong>'+esc(assignmentName(a))+'</strong>'+badge(a);
    if(compactAdmin)mountAdminStatusMenu(summary,a,i);
    departmentFold.append(summary);
    departmentsHost.append(departmentFold);
    departmentFolds.set(String(a.assignment_id),departmentFold);
   }
  }
  const mount=()=>{
   if(activeIssue===fold)return;
   for(const other of folds)if(other!==fold)other.open=false;
   for(const files of issueSheet.querySelectorAll('.live-source-attachments')){for(const card of [...files.querySelectorAll(':scope>.issue-card')])cardBank.append(card);files.hidden=true;}
   for(const n of issueHost.querySelectorAll('[data-extra-read-pair]'))n.remove();
   // Return the previous issue's controls to storage before attaching this issue.
   for(const group of groups.values()){
    for(const card of [...group._sourceDisclosure.querySelectorAll('.source-issue-holder > .issue-card')])cardBank.append(card);
    const sources=group._sourceDisclosure;group._sourceParent.prepend(sources);if(sources?.tagName==='DETAILS')sources.open=false;panelBank.append(group);
   }
   const host=body.querySelector('.issue-operation-host');
   for(const a of related){let group=groups.get(String(a.assignment_id));if(!group)continue;if(!a._catalogRead&&a._actionIssueIds&&!a._actionIssueIds.includes(String(i.issue_id))){const read=document.createElement('section');read.className='catalog-department-panel';read.dataset.extraReadPair='1';const incoming=window.QAWork?.incomingContext(a,i,detail._workflow_history,media,getUrl);if(incoming)read.append(incoming);read.append(catalogPanel(a,false,i));const dest=departmentFolds.get(String(a.assignment_id))||host;dest.querySelector(':scope > .catalog-department-panel')?.remove();dest.append(read);continue;}if(a._catalogRead){group.querySelector('.catalog-department-panel')?.remove();group.append(catalogPanel(a,true,i));}group.querySelector('.department-panel')?._mountIssue?.(i);group.querySelectorAll(':scope > .phase4-incoming').forEach(n=>n.remove());const incoming=window.QAWork?.incomingContext(a,i,detail._workflow_history,media,getUrl);if(incoming){const ownPanel=group.querySelector('.department-panel,.unaccepted-actions,.catalog-department-panel');if(ownPanel)ownPanel.before(incoming);else group.append(incoming);}const card=sourceCards.get(String(a.assignment_id)+':'+String(i.issue_id));if(card){if(compactAdmin){const duplicate=related.indexOf(a)>0;for(const n of card.children)if(n.matches('b,.media,.muted'))n.hidden=duplicate;group._sourceDisclosure.hidden=true;group.querySelector('.operation-department-heading').hidden=related.length===1;card.classList.toggle('admin-duplicate-source',duplicate);}
   group._sourceDisclosure.querySelector('.source-issue-holder').append(card);}group.classList.toggle('admin-department-frame',compactAdmin&&related.length>1);const departmentFold=departmentFolds.get(String(a.assignment_id));mountExecutiveControls(group,a,i,related);applyStepGuide(group,a,i);if(departmentFold){departmentFold.append(group);}else if(!group._accepted)body.querySelector('.issue-source-before-work').append(group);else host.append(group);}
   const files=body.querySelector('.live-source-attachments');const first=related.length?sourceCards.get(String(related[0].assignment_id)+':'+String(i.issue_id)):null;if(files&&first&&first.querySelector('.media')){files.append(first);files.hidden=false;}for(const a of related){const group=groups.get(String(a.assignment_id));if(group){const legacyDue=group.querySelector('.response-due-row');if(legacyDue)legacyDue.hidden=Boolean(requesterDue);group._sourceDisclosure.hidden=true;group.classList.toggle('live-single-department',related.length===1);group.querySelector('.operation-department-heading').hidden=related.length===1||departmentFolds.has(String(a.assignment_id));}}
   const hasOperations=host.children.length>0;host.hidden=!hasOperations;body.querySelector('.issue-operations-title').hidden=true;
   activeIssue=fold;
  };
  fold._openIssue=()=>{mount();fold.open=true;observePreviews(fold);};
  fold.addEventListener('toggle',()=>{if(fold.open){mount();observePreviews(fold);}});
  // Mounted on demand; guideDetail opens the relevant fold after render is ready.
  folds.push(fold);issueHost.append(fold);
 }
 // Old correction rounds stay inside their assignment and start collapsed too.
 for(const prior of issueSheet.querySelectorAll('.response-prior-round[data-round-no]')){
  const fold=document.createElement('details');
  fold.className='prior-round-disclosure';
  fold.dataset.roundKey=prior.closest('.department-panel').dataset.assignment+':'+prior.dataset.roundNo;
  const title=prior.querySelector('h3'),summary=document.createElement('summary');
  summary.textContent=title.textContent;title.remove();
  prior.replaceWith(fold);fold.append(summary,prior);
 }
}
const historyActions={
 OPEN_JOB:'เปิดใบงาน',APPEND_ISSUES:'เพิ่มปัญหา',ACCEPT:'รับงาน',SAVE_DRAFT:'บันทึกคำตอบฉบับร่าง',
 REOPEN_RESPONSE:'เปิดคำตอบกลับมาแก้ไข',REQUEST_APPROVAL:'ส่งคำตอบให้หัวหน้าแผนกตรวจ',
 HEAD_SEND:'ส่งให้ฝ่ายผู้แจ้งตรวจรับ',APPROVE:'อนุมัติและส่งให้ฝ่ายผู้แจ้งตรวจรับ',
 RETURN:'ส่งคำตอบกลับให้แก้ไข',REQUESTER_PASS:'ตรวจรับผ่านและปิดงาน',REQUESTER_FAIL:'ตรวจรับไม่ผ่านและส่งกลับให้แก้ไข',
 ADMIN_ROLLBACK:'ย้อนสถานะ',UNRELATED_REQUEST:'แจ้งไม่เกี่ยวข้อง',UNRELATED_CONFIRM:'ยืนยันถอดแผนก',
 UNRELATED_REJECT:'ยืนยันให้แผนกเดิมรับเรื่อง',UNRELATED_CHANGE_RECEIVER:'เปลี่ยนฝ่ายรับเรื่อง',
 UNRELATED_RESTORE_ORIGINAL:'คืนงานให้แผนกเดิม'
};
const historyStatusNames={
 OPEN:'รอรับงาน',IN_PROGRESS:'กำลังดำเนินงาน',WAITING_REVIEW:'รอฝ่ายผู้แจ้งตรวจรับ',
 HEAD_REVIEW:'รอหัวหน้าตรวจ',REWORK:'ส่งกลับแก้ไข',CLOSED:'ตรวจสอบแล้ว',CANCELLED:'ยกเลิก'
};
const historyDate=new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeZone:'Asia/Bangkok'});
const historyTime=new Intl.DateTimeFormat('th-TH',{timeStyle:'medium',timeZone:'Asia/Bangkok'});
function isForwardHistory(event){
 return ['DIRECT_FORWARD','FORWARD_RECEIVED'].includes(event.details?.kind);
}
function timelineEntries(events){
 const entries=[],groups=new Map();
 for(const event of events){
  const key=event.event_group;
  const existing=key&&groups.get(key);
  const receiving=event.details?.kind==='FORWARD_RECEIVED';
  if(existing){
   if(receiving)existing.receivers.push(event);
   if(['DIRECT_FORWARD','REQUEST_FULL_UPDATED'].includes(event.details?.kind))existing.event=event;
   continue;
  }
  const entry={event,receivers:receiving?[event]:[]};
  entries.push(entry);
  if(key)groups.set(key,entry);
 }
 return entries;
}
function historyTitle(event,previous){
 const details=event.details||{};
 if(details.kind==='ADMIN_STATUS_MAINTENANCE')return ({RELEASE:'คืนงานให้แผนก',RETURN_OWNER:'ย้อนสถานะเป็นกำลังดำเนินการ',RETURN_REVIEW:'ย้อนสถานะเป็นรอตรวจสอบ',WITHDRAW_UNRELATED:'ถอนการแจ้งไม่เกี่ยวข้อง',CANCEL_FORWARD:'ยกเลิกการส่งต่อ',CHANGE_FORWARD:'เปลี่ยนแผนกที่ส่งต่อ'}[details.operation]||'จัดการสถานะงาน')+' · '+event.department_code;
 if(details.kind==='EXEC_CERTIFY')return 'รับรองแล้ว · สำเร็จ · '+event.department_code;
 if(details.kind==='EXEC_RECHECK')return 'ส่งให้ตรวจสอบอีกครั้ง · '+event.department_code;
 if(isForwardHistory(event)){
  const from=details.source_department||event.department_code;
  const to=(details.departments||[]).join(', ');
  const verb=details.mode==='share'?'เพิ่มแผนกร่วมดำเนินการ':'ส่งต่องาน';
  return to?verb+' '+from+' → '+to:verb;
 }
 if(event.action==='OPEN_JOB'){
  return event.department_code?(event.department_code==='SYSTEM'?'System Admin':event.department_code)+' เปิดใบงาน':'เปิดใบงาน';
 }
 if(['REQUEST_HEADER_UPDATED','REQUEST_FULL_UPDATED'].includes(details.kind))return 'แก้ไขข้อมูลใบแจ้ง';
 if(details.kind==='ADMIN_RETURN_TO_OWNER')return 'ส่งกลับให้ผู้รับผิดชอบแก้ไข';
 if(details.kind==='SELF_RESPONSE'){
  if(event.action==='APPROVE')return 'อนุมัติคำตอบ';
  if(event.action==='REQUESTER_PASS')return 'บันทึกคำตอบเอง';
 }
 if(event.action==='REQUEST_APPROVAL'&&previous==='REWORK')return 'ส่งคำตอบที่แก้แล้วให้ตรวจ';
 return historyActions[event.action]||event.action;
}
function historyActor(event){
 const role=event.actor_role;
 const department=event.actor_department||(role?null:event.department_code);
 const names={requester:'ผู้แจ้ง',user:'ผู้ใช้งาน',department_admin:'หัวหน้าแผนก',system_admin:'System Admin',viewer:'ผู้ดูงาน'};
 const requester=['OPEN_JOB','APPEND_ISSUES'].includes(event.action);
 const operator=role==='user'&&['ACCEPT','SAVE_DRAFT','REOPEN_RESPONSE','REQUEST_APPROVAL'].includes(event.action)
  &&!['REQUEST_HEADER_UPDATED','REQUEST_FULL_UPDATED'].includes(event.details?.kind);
 const caption=requester?'ผู้แจ้ง':operator?'ผู้รับผิดชอบ':names[role];
 const deptLabel=department&&department!=='SYSTEM'&&role!=='system_admin'?department:'';
 const context=[caption,deptLabel].filter(Boolean).join(' ');
 return [event.actor_name,context].filter(Boolean).join(' · ');
}
function historyStatus(entry){
 const {event,receivers}=entry;
 if(isForwardHistory(event)){
  const departments=event.details.departments||[];
  const receiving=departments.length===1&&receivers.find(row=>row.department_code===departments[0]);
  const label=receiving&&historyStatusNames[receiving.next_status];
  return label?[receiving.next_status,departments[0]+' '+label]:null;
 }
 let code=event.next_status;
 if(event.action==='REQUEST_APPROVAL')code='HEAD_REVIEW';
 else if(['RETURN','REQUESTER_FAIL'].includes(event.action)||event.details?.kind==='ADMIN_RETURN_TO_OWNER')code='REWORK';
 else if(event.prior_status===event.next_status)return null;
 return historyStatusNames[code]?[code,historyStatusNames[code]]:null;
}
function renderHistory(result){
 const box=$('historyRows');
 box.replaceChildren();
 if(result.status==='rejected'){
  box.textContent='ไม่สามารถโหลดประวัติการดำเนินงาน';
  return;
 }
 const list=document.createElement('ol');list.className='job-timeline';
 const assignmentStatuses=new Map();
 for(const entry of timelineEntries(result.value||[])){
  const event=entry.event;
  const row=document.createElement('li'),time=document.createElement('time'),body=document.createElement('div');
  row.className=isForwardHistory(event)?'timeline-forward':'';
  body.className='timeline-event';
  const date=new Date(event.created_at);
  time.dateTime=event.created_at;
  if(Number.isFinite(date.getTime()))time.textContent=historyDate.format(date)+' · '+historyTime.format(date);
  const action=document.createElement('div'),title=document.createElement('strong');
  action.className='timeline-action';
  title.textContent=historyTitle(event,assignmentStatuses.get(event.assignment_id));
  action.append(title);body.append(action);
  const status=historyStatus(entry);
  if(status){
   const badge=document.createElement('span');
   badge.className='timeline-status '+status[0];badge.textContent=status[1];action.append(badge);
   if(event.assignment_id&&!isForwardHistory(event))assignmentStatuses.set(event.assignment_id,status[0]);
  }
  const actor=historyActor(event);
  if(actor){
   const line=document.createElement('p');line.className='timeline-actor';line.textContent=actor;body.append(line);
  }
  const reason=event.details?.reason;
  if(String(reason??'').trim()){
   const line=document.createElement('p');line.className='timeline-reason';line.textContent='เหตุผล: '+reason;body.append(line);
  }
  const numbers=event.details?.issue_numbers;
  const issue=event.details?.issue_number;
  if(numbers?.length||issue&&(isForwardHistory(event)||['EXEC_CERTIFY','EXEC_RECHECK'].includes(event.details?.kind))){
   const line=document.createElement('p');line.className='timeline-actor';
   line.textContent='ปัญหา '+(numbers?.join(', ')||issue);
   body.append(line);
  }
  if(isForwardHistory(event)){
   const previous=window.QAWork?.buildForwardSnapshot(event,media,getUrl);
   if(previous)body.append(previous);
  }
  row.append(time,body);list.append(row);
 }
 if(list.childElementCount)box.append(list);
 else box.textContent='ยังไม่มีประวัติการดำเนินงาน';
}
function renderTracker(d){
 const all=d.assignments||[],issueId=null;
 // URL department/assignment/hash are navigation hints only, never visibility filters.
 const requestedDepartment='';
 const departments=[...new Set(all.map(a=>String(a.department_code)))];
 let selectedDepartment=departments.find(code=>code.toLowerCase()===requestedDepartment.toLowerCase())||'';
 const chips=$('departmentChips');chips.replaceChildren();chips.hidden=departments.length<=1;
 function updateTracker(){
  const assignments=all;
  const status=QAStatus.aggregate(assignments),current=QAStatus.stage(status),ids=new Set(assignments.map(a=>String(a.assignment_id)));
  $('jobTrackerNumber').textContent=d.car_code||d.job_id;
  $('trackerScope').textContent='สถานะรวมของใบงาน';
   const returned=status==='IN_PROGRESS'&&assignments.length>0&&assignments.every(a=>a.needs_rework&&!a.approval_requested_at);
  $('jobTracker').setAttribute('aria-label','ข้อมูลใบงาน · '+(returned?'ส่งกลับแก้ไข':status==='WAITING_REVIEW'?'รอฝ่ายผู้แจ้งตรวจรับ':(status==='CLOSED'?(assignments.filter(a=>a.status==='CLOSED').every(a=>assignmentStatus(a)==='สำเร็จ')?'สำเร็จ':'ตรวจสอบแล้ว'):QAStatus.label(status))));
  const origin=d.from_department==='SYSTEM'?'System Admin':d.from_department||'-';
  const self=assignments.some(a=>a.self_response),receivers=[...new Set(assignments.filter(a=>!a.self_response).map(a=>a.department_code))];
  $('recordOrigin').textContent=origin+(self?' · ตอบเอง':'');
  $('recordReceivers').textContent=receivers.join(', ')||'-';
  $('recordReceivers').hidden=self&&!receivers.length;
  $('recordOrigin').closest('.record-route')?.setAttribute('aria-label',self&&!receivers.length?'แผนกผู้แจ้งตอบเอง':'แผนกผู้แจ้งถึงแผนกรับเรื่อง');
  if($('recordRouteArrow'))$('recordRouteArrow').hidden=$('recordReceivers').hidden;
  $('jobTracker').classList.toggle('is-mixed',status==='MIXED');
  let progressStage=current;
  const certified=$('executiveStep');
  if(certified){
   certified.hidden=QA.profile.role!=='system_admin'||!d._executive;
   certified.parentElement.classList.toggle('has-executive-step',!certified.hidden);
   const pairs=assignments.filter(a=>a.status!=='CANCELLED'&&!a._catalogRead)
    .flatMap(a=>(a.issues||[]).filter(i=>!issueId||String(i.issue_id)===issueId).map(i=>[a,i]));
   const eligible=pairs.filter(([a])=>a.status==='CLOSED'&&!a.unrelated_requested_at);
   const complete=pairs.length>0&&pairs.every(([a,i])=>a.status==='CLOSED'&&executiveCertificate(a,i));
   if(complete&&!certified.hidden)progressStage=4;
   certified.classList.toggle('done',complete);
   certified.classList.toggle('ready',eligible.some(([a,i])=>!executiveCertificate(a,i)));
   certified.parentElement.classList.toggle('awaiting-certification',!certified.hidden&&current===3&&!complete&&eligible.length>0);
   certified.querySelector('.track-node').textContent=complete?'✓':'5';
   certified.querySelector('.track-label').textContent=complete?'สำเร็จ':'รับรอง';
   const allPairs=assignments.filter(a=>a.status!=='CANCELLED').flatMap(a=>(a.issues||[]).map(i=>[a,i]));const allComplete=allPairs.length>0&&allPairs.every(([a,i])=>a.status==='CLOSED'&&executiveCertificate(a,i));const closedLabel=$('jobTracker').querySelector('.track-closed-label');if(closedLabel)closedLabel.textContent=certified.hidden&&allComplete?'สำเร็จ':'ตรวจสอบแล้ว';
   certified.disabled=eligible.length===0;
   certified.onclick=()=>{
    const [assignment,issue]=eligible.find(([a,i])=>!executiveCertificate(a,i))||eligible[0]||[];
    if(!assignment)return;
    guideDetail({assignmentId:assignment.assignment_id,issueId:issue.issue_id,navigate:true});
    const group=[...document.querySelectorAll('.issue-disclosure[open] .issue-operation-group')]
     .find(node=>node.dataset.assignment===String(assignment.assignment_id));
    group?.querySelector('.executive-actions [data-action="CERTIFY"]')?.focus();
   };
  }
  document.querySelectorAll('.tracker-stages [data-step]').forEach((el,i)=>{
   el.classList.toggle('done',progressStage>=0&&i<progressStage);el.classList.toggle('current',i===progressStage);
   if(i===progressStage)el.setAttribute('aria-current','step');else el.removeAttribute('aria-current');
   el.querySelector('.track-node').textContent=progressStage>=0&&i<progressStage?'✓':String(i+1);
  });
  document.querySelector('.tracker-stages')?.style.setProperty('--track-progress',String(Math.max(0,progressStage)*(certified&&!certified.hidden?20:25))+'%');
  [...chips.children].forEach(b=>{const active=b.dataset.department===selectedDepartment;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));});
  // Never hide issues or departments in the detail view, even when a chip is selected.
  document.querySelectorAll('[data-department-filtered]').forEach(node=>delete node.dataset.departmentFiltered);
  const count=document.querySelector('#allIssues>.section-count');if(count){const issues=new Set(assignments.flatMap(a=>(a.issues||[]).map(i=>String(i.issue_id))));count.textContent=(issues.size+(d._unassignedIssues||[]).length)+' ปัญหา · '+new Set(assignments.map(a=>a.department_code)).size+' แผนก';}
 }
 function choose(code){selectedDepartment=selectedDepartment===code?'':code;trackerDepartment=selectedDepartment;updateTracker();if(selectedDepartment){const a=all.find(a=>a.department_code===selectedDepartment);if(a)guideDetail({assignmentId:a.assignment_id,navigate:true});}}
 if(departments.length>1){
  const any=document.createElement('button');any.type='button';any.dataset.department='';any.textContent='ทั้งหมด';any.onclick=()=>{selectedDepartment='';trackerDepartment='';updateTracker();};chips.append(any);
  departments.forEach(code=>{const b=document.createElement('button');b.type='button';b.dataset.department=code;b.textContent=code+' · '+(QAStatus.aggregate(all.filter(a=>a.department_code===code))==='CLOSED'?(all.filter(a=>a.department_code===code&&a.status==='CLOSED').every(a=>assignmentStatus(a)==='สำเร็จ')?'สำเร็จ':'ตรวจสอบแล้ว'):QAStatus.label(QAStatus.aggregate(all.filter(a=>a.department_code===code))));b.onclick=()=>choose(code);chips.append(b);});
 }
 updateTracker();
}
window.addEventListener('hashchange',()=>{if(detail){renderTracker(detail);guideDetail({issueId:QAStatus.issueFromHash(location.hash),navigate:true});}});

async function resolveUnrelatedReceiver(a,root,button){
 if(!QAWorkflow.permissions(QA.profile,detail,a).canResolveUnrelated){setNote('เฉพาะหัวหน้าฝ่ายผู้แจ้งหรือ System Admin เท่านั้นที่พิจารณาได้',true);return;}
 const issueId=root.querySelector('.unrelated-issue').value,target=root.querySelector('.unrelated-target').value;
 if(!target){setNote('กรุณาเลือกฝ่ายรับเรื่องใหม่',true);return;}
 const issue=a.issues.find(i=>String(i.issue_id)===issueId);if(!issue)return;
 if(!confirm('ย้ายเฉพาะปัญหา '+issue.issue_number+' จาก '+a.department_code+' ไป '+target+'?\nปัญหาข้ออื่นของแผนกนี้และฝ่ายรับเรื่องอื่นยังคงเดิม'))return;
 button.disabled=true;
 try{
  const result=await rpc('qa_phase4_resolve_v1',{p_issue_id:issueId,p_assignment_id:a.assignment_id,p_expected_version:a.version,p_department:target});
  await render();
  
  if(result.event_id){const event={event_id:result.event_id,issue_id:issueId,issue_number:issue.issue_number,old_departments:result.old_departments,new_departments:result.new_departments};sessionStorage.setItem('qa-v49-pending-line:'+jobId,JSON.stringify(event));await notifyReceiverChange(event);}
  else setNote('เปลี่ยนฝ่ายรับเรื่องแล้ว');
 }catch(e){setNote('เปลี่ยนฝ่ายรับเรื่องไม่สำเร็จ: '+e.message,true);button.disabled=false;}
}
let returnWarning='';
async function returnHome(action){
 returnWarning='';
 if(!window.QAReturn?.isTerminal(action))return false;
 if(activePickers.some(p=>p.isPreparing())||responseDrafts.size||[...responseQueues.values()].some(queue=>queue.length)){setNote(returnWarning='ทำรายการสำเร็จแล้ว — ยังมีข้อมูลหรือไฟล์ของงานส่วนอื่นที่ยังไม่ได้บันทึก จึงคงหน้านี้ไว้');return false;}
 try{if(JSON.parse(sessionStorage.getItem('qa-full-edit-lines:'+jobId)||'[]').length){setNote(returnWarning='ทำรายการสำเร็จแล้ว แต่ยังมีการแจ้ง LINE ที่ค้าง กรุณากดส่งซ้ำก่อนออกจากหน้านี้',true);return false;}}catch{}
 if(!await flushDamageDrafts()){setNote(returnWarning='ทำรายการสำเร็จแล้ว แต่ยังมีมูลค่าความเสียหายที่บันทึกไม่สำเร็จ',true);return false;}
 if(!await QAWork.flushAll()){setNote(returnWarning='ทำรายการสำเร็จแล้ว — ยังมีคอมเมนต์ที่บันทึกไม่สำเร็จ จึงคงหน้านี้ไว้',true);return false;}
 return QAReturn.home(action);
}
function issueResponse(assignment,issueId){
 if(!(assignment.issues||[]).some(i=>String(i.issue_id)===String(issueId)))return {values:{},shared:false};
 const parts=assignment.issue_response_parts;
 if(!parts)return {values:assignment,shared:(assignment.issues||[]).length>1};
 if(parts.answers?.[issueId])return {values:parts.answers[issueId],shared:false};
 const usesBase=parts.base_ids?.includes(issueId);
 return {values:usesBase?parts.base:{},shared:usesBase&&parts.base_ids.length>1};
}
async function saveIssueDraft(assignment,draftKey){
 const draft=responseDrafts.get(draftKey);
 const {issueId,values}=draft;
 const expected=assignment.version;
 if(draft.version!==expected)throw new Error('VERSION_CONFLICT');
 const data={
  problem_analysis:values['.analysis'],
  corrective_action:values['.fix'],
  preventive_action:values['.prevent']
 };
 const saved=await rpc('qa_save_issue_response_v1',{
  p_assignment_id:assignment.assignment_id,p_issue_id:issueId,p_expected_version:expected,p_data:data
 });
 const version=Number(saved.version);
 if(!Number.isInteger(version)||version<=expected)throw new Error('INVALID_SAVED_VERSION');
 assignment.version=version;
 for(const [key,otherDraft] of responseDrafts){
  if(key.startsWith(String(assignment.assignment_id)+':')&&otherDraft.version===expected)otherDraft.version=version;
 }
 const check=await rpc('qa_vnext_job_detail',{p_job_id:jobId});
 const stored=(check.assignments||[]).find(row=>String(row.assignment_id)===String(assignment.assignment_id));
 if(!stored||Number(stored.version)!==version)throw new Error('VERSION_CONFLICT');
 const storedValues=issueResponse(stored,issueId).values;
 if(Object.entries(data).some(([field,value])=>String(storedValues[field]??'')!==value.replace(/^ +| +(?![\s\S])/g,''))){
  throw new Error('ตรวจสอบคำตอบที่บันทึกไม่สำเร็จ ข้อความที่กรอกยังอยู่');
 }
 Object.assign(assignment,stored);
 responseDrafts.delete(draftKey);
 return saved;
}
const pendingAssignmentActions=new Set();
const draftActions=['SAVE_DRAFT','REQUEST_APPROVAL','HEAD_SEND'];
const submitActions=['REQUEST_APPROVAL','HEAD_SEND'];
async function act(a,action,el){
 if(pendingAssignmentActions.has(a.assignment_id))return;
 if((a.issues||[]).length>1&&action!=='SAVE_DRAFT'&&!confirm('งานเก่านี้ใช้สถานะร่วมกันทั้งข้อ '+a.issues.map(i=>i.issue_number).join(', ')+' การดำเนินการจะมีผลกับทุกข้อที่ใช้ Assignment นี้ หากต้องการแก้เพียงข้อเดียว ให้ยกเลิกและติดต่อผู้ดูแล ยืนยันดำเนินการทั้งชุดหรือไม่?'))return;
 const {issueId,editorKey,draftKey,queueKey}=el.dataset;
 if(!await QAWork.flushAll()){setNote('ยังมีคอมเมนต์ที่บันทึกไม่สำเร็จ',true);return;}
 if(pendingAssignmentActions.has(a.assignment_id)||el.dataset.issueId!==issueId)return;
 if(activePickers.some(p=>p.isPreparing())){setNote(QAMediaPicker.preparingMessage);return;}
 if(!(action==='HEAD_SEND'?jobSendRights(a,{legacyLocked:a._legacyLocked===true}).canHeadSend:QAWorkflow.allowed(action,QA.profile,detail,a,{legacyLocked:a._legacyLocked===true}))){setNote('บัญชีนี้ไม่มีสิทธิ์ทำรายการนี้ในสถานะปัจจุบัน',true);return;}
 let data={};
 let forwardPlan={departments:[],note:''};
 if(['HEAD_SEND','APPROVE'].includes(action)){try{forwardPlan=QAWork.readSendForward(el,issueId);}catch(e){setNote(e.message,true);return;}if(pendingAssignmentActions.has(a.assignment_id)||el.dataset.issueId!==issueId||!el.isConnected)return;}
 if(action==='UNRELATED_REQUEST'){const reason=prompt('แจ้งไม่เกี่ยวข้องกับแผนก '+a.department_code+' ก่อนรับงาน\nครอบคลุมปัญหา '+a.issues.map(i=>i.issue_number).join(', ')+' ที่แผนกนี้ได้รับ\nระบุเหตุผลเพื่อส่งให้หัวหน้าฝ่ายผู้แจ้งพิจารณา');if(!reason?.trim())return;data={reason:reason.trim()};}
 if(action==='UNRELATED_CONFIRM'&&!confirm('ยืนยันว่าแผนก '+a.department_code+' ไม่เกี่ยวข้องกับปัญหา '+a.issues.map(i=>i.issue_number).join(', ')+' ทั้งหมดที่แผนกนี้ได้รับ?\nจะยกเลิกเฉพาะการมอบหมายให้แผนกนี้ แผนกอื่นคงเดิม'))return;
 if(['REQUESTER_PASS','REQUESTER_FAIL'].includes(action)){const note=el.querySelector('.live-final-review-comment')?.value.trim()||'';if(action==='REQUESTER_FAIL'&&!note){setNote('กรุณาระบุความคิดเห็นก่อนตรวจรับไม่ผ่าน',true);return;}data={reason:note};}
 if(action==='RETURN'){const reason=prompt(action==='RETURN'?'ระบุเหตุผลที่ไม่อนุมัติ':'ระบุเหตุผลที่ไม่ผ่าน');if(!reason?.trim())return;data={reason:reason.trim()};}

 if(['REQUESTER_PASS','UNRELATED_REJECT'].includes(action)&&!confirm('ยืนยันการดำเนินการ?'))return;
 const actionBar=document.querySelector('.department-action-bar[data-assignment="'+CSS.escape(String(a.assignment_id))+'"]');
 const buttons=[...(actionBar?.querySelectorAll('button')||[])];
 pendingAssignmentActions.add(a.assignment_id);el.inert=true;
 buttons.forEach(b=>{b.disabled=true;b.setAttribute('aria-busy','true');b.dataset.originalText=b.textContent;});
 const pressed=buttons.find(b=>b.dataset.responseAction===action);
 if(pressed)pressed.textContent='กำลังบันทึก...';
 try{setNote('กำลังบันทึก...');let expected=a.version;
 if(draftActions.includes(action)){
  const drafts=submitActions.includes(action)
   ? [...responseDrafts].filter(([key])=>key.startsWith(String(a.assignment_id)+':'))
   : [...responseDrafts].filter(([key])=>key===draftKey);
  if(drafts.some(([,draft])=>draft.version!==a.version||!a.issues.some(issue=>String(issue.issue_id)===draft.issueId))){
   throw new Error('VERSION_CONFLICT');
  }
  for(const [key] of drafts)await saveIssueDraft(a,key);
  expected=a.version;
  await uploadResponse(a.assignment_id,responseQueues.get(queueKey)||[]);
  responseQueues.delete(queueKey);
 }
 if(['REQUESTER_PASS','REQUESTER_FAIL'].includes(action))await rpc('qa_workflow_review_v1',{p_assignment_id:a.assignment_id,p_action:action,p_expected_version:expected,p_comment:data.reason||''});
 else if(['HEAD_SEND','APPROVE'].includes(action)){
  const result=await rpc('qa_role_send_v1',{p_assignment_id:a.assignment_id,p_issue_id:issueId||a.issues?.[0]?.issue_id,p_expected_version:expected,p_action:action,p_departments:forwardPlan.departments,p_note:forwardPlan.note});
  if(result?.event_id){queueRequestEvents([result]);try{await sendRequestLines();}catch(error){console.warn('Forward notification pending',error);}}
 }
 else if(action!=='SAVE_DRAFT')await rpc('qa_vnext_assignment_action',{p_assignment_id:a.assignment_id,p_action:action,p_expected_version:expected,p_data:data});
 if(action==='REOPEN_RESPONSE')editingResponses.add(editorKey);
 else if(action==='SAVE_DRAFT')editingResponses.delete(editorKey);
 else if(submitActions.includes(action)){
  for(const key of editingResponses)if(key.startsWith(String(a.assignment_id)+':'))editingResponses.delete(key);
 }
 if(await returnHome(action))return;
 if(!returnWarning)setNote(action==='REOPEN_RESPONSE'?'เปิดแก้ไขแล้ว — แก้ข้อมูลและส่งตรวจใหม่':action==='SAVE_DRAFT'?(jobSendRights(a).canHeadSend?'บันทึกแบบร่างแล้ว — ยังไม่ได้ส่งงาน':'บันทึกแบบร่างแล้ว — ยังไม่ได้ส่งหัวหน้าตรวจสอบ'):['REQUEST_APPROVAL','HEAD_SEND'].includes(action)?'ส่งงานสำเร็จ':'บันทึกสำเร็จ');await render({issueId,assignmentId:a.assignment_id,action});
 }catch(e){
  if(String(e.message||e).includes('VERSION_CONFLICT')){setNote('ข้อมูลใบงานถูกอัปเดตระหว่างเปิดหน้านี้ ยังไม่ได้ส่งงาน ข้อความที่กรอกยังอยู่ กรุณาคัดลอกไว้ก่อนเปิดข้อมูลล่าสุดแล้วส่งใหม่',true);}
  else if(String(e.message||e).includes('LAST_RECEIVER_ASSIGN_REPLACEMENT'))setNote('กรุณาเลือกแผนกใหม่ก่อนยืนยันไม่เกี่ยวข้องของแผนกสุดท้าย',true);
  else{const state=el.querySelector('.response-draft-state');if(state&&['SAVE_DRAFT','REQUEST_APPROVAL','HEAD_SEND'].includes(action)){state.textContent='บันทึก/ส่งงานยังไม่ครบ — ตรวจข้อความแจ้งข้อผิดพลาดแล้วกดอีกครั้ง ยังไม่ได้ส่ง';state.dataset.state='unsaved';}setNote('ไม่สามารถบันทึกได้: '+e.message,true);}
 }finally{el.inert=false;pendingAssignmentActions.delete(a.assignment_id);buttons.forEach(b=>{b.disabled=false;b.removeAttribute('aria-busy');if(b.dataset.originalText)b.textContent=b.dataset.originalText;});}
}
function executiveCertificate(assignment,issue){
 return detail?._executive?.certifications.find(item=>item.assignment_id===assignment.assignment_id&&item.issue_id===issue.issue_id);
}

function mountExecutiveControls(group,assignment,issue,related){
 group.querySelector('.executive-actions')?.remove();
 group.querySelector('.executive-transfer-note')?.remove();
 const transfer=detail?._executive?.transfers?.find(item=>item.assignment_id===assignment.assignment_id&&item.issue_id===issue.issue_id);
 if(transfer){
  const note=document.createElement('aside');note.className='workflow-reason-note executive-transfer-note';
  const label=document.createElement('strong'),text=document.createElement('p');
  label.textContent='เหตุผลที่ส่งต่อจาก '+transfer.source_department;text.textContent=transfer.reason;
  note.append(label,text);group.querySelector('.operation-department-heading').after(note);
 }
 if(!detail?._executive||QA.profile.role!=='system_admin'||assignment._catalogRead||
   assignment.status!=='CLOSED'||assignment.unrelated_requested_at)return;
 const actions=document.createElement('div');actions.className='executive-actions no-print';
 const add=(label,action,style)=>{
  const button=document.createElement('button');button.type='button';button.className=style;
  button.textContent=label;button.dataset.action=action;
  button.onclick=()=>void openExecutiveAction(assignment,issue,related,action);
  actions.append(button);
 };
 // Additional forwarding is now mounted once in the department action area.
 add('ส่งกลับ','RETURN','secondary');
 const certified=executiveCertificate(assignment,issue);
 if(certified){
  const label=document.createElement('span');
  label.className='executive-certified';label.textContent='✓ รับรองแล้ว';
  label.title=new Date(certified.certified_at).toLocaleString('th-TH',{timeZone:'Asia/Bangkok'});
  actions.append(label);
 }else add('รับรอง','CERTIFY','executive-certify');
 group.append(actions);
}

let adminStatusMenuCleanup=null;
function closeAdminStatusMenu(){if(adminStatusMenuCleanup)adminStatusMenuCleanup();}
function mountAdminMenu(header,label,entries){
 if(QA.profile.role!=='system_admin'||!header||!entries.length)return;
 const trigger=document.createElement('button');trigger.type='button';trigger.className='admin-status-dots no-print';trigger.textContent='⋯';trigger.title=label;trigger.setAttribute('aria-label',label);trigger.setAttribute('aria-haspopup','menu');trigger.setAttribute('aria-expanded','false');
 trigger.onclick=e=>{e.preventDefault();e.stopPropagation();const wasOpen=trigger.getAttribute('aria-expanded')==='true';closeAdminStatusMenu();if(wasOpen)return;
  const menu=document.createElement('div');menu.className='admin-status-popover no-print';menu.setAttribute('role','menu');
  for(const entry of entries){const item=document.createElement('button');item.type='button';item.setAttribute('role','menuitem');item.textContent=entry.label;if(entry.danger)item.classList.add('admin-delete-item');item.onclick=e=>{e.stopPropagation();closeAdminStatusMenu();void entry.run();};menu.append(item);}
  document.body.append(menu);
  const r=trigger.getBoundingClientRect();menu.style.left=Math.max(8,Math.min(r.right-menu.offsetWidth,innerWidth-menu.offsetWidth-8))+'px';menu.style.top=(r.bottom+menu.offsetHeight+8>innerHeight?Math.max(8,r.top-menu.offsetHeight-4):r.bottom+4)+'px';trigger.setAttribute('aria-expanded','true');
  const outside=e=>{if(!menu.contains(e.target)&&!trigger.contains(e.target))closeAdminStatusMenu();};const key=e=>{if(e.key==='Escape'){closeAdminStatusMenu();trigger.focus();}};
  adminStatusMenuCleanup=()=>{menu.remove();trigger.setAttribute('aria-expanded','false');document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',key);window.removeEventListener('resize',closeAdminStatusMenu);window.removeEventListener('scroll',closeAdminStatusMenu,true);adminStatusMenuCleanup=null;};
  document.addEventListener('pointerdown',outside);document.addEventListener('keydown',key);window.addEventListener('resize',closeAdminStatusMenu);window.addEventListener('scroll',closeAdminStatusMenu,true);
  menu.querySelector('button')?.focus();
 };
 header.append(trigger);return trigger;
}
window.QAAdminMenu=mountAdminMenu;
function mountAdminStatusMenu(header,a,i,singleDepartment=false){
 if(QA.profile.role!=='system_admin')return;
 const options=detail?._adminStatusOptions?.[a.assignment_id],entries=[];
 if(!a._catalogRead&&!a.self_response&&(a.issues||[]).length===1&&options?.version===a.version&&Array.isArray(options.actions)&&options.actions.length)entries.push({label:'จัดการสถานะงาน',run:()=>openAdminStatus(a,i,options)});
 const plan=detail?._partialOptions?.departments?.[String(i.issue_id)+':'+String(a.assignment_id)];
 if(singleDepartment){
  const issuePlan=detail?._partialOptions?.issues?.[String(i.issue_id)];
  if(issuePlan)entries.push({label:'ลบข้อปัญหานี้',danger:true,run:()=>openAdminPartialDelete(i,null,issuePlan)});
 }else if(!a._catalogRead&&plan)entries.push({label:'ลบแผนกนี้',danger:true,run:()=>openAdminPartialDelete(i,a,plan)});
 mountAdminMenu(header,'เมนู '+a.department_code,entries);
}
function mountAdminIssueMenu(header,i){
 const plan=detail?._partialOptions?.issues?.[String(i.issue_id)];
 if(QA.profile.role==='system_admin'&&plan)mountAdminMenu(header,'เมนูข้อปัญหา '+i.issue_number,[{label:'ลบข้อปัญหานี้',danger:true,run:()=>openAdminPartialDelete(i,null,plan)}]);
}
function partialDeleteMessage(code){
 const messages={LAST_ISSUE:'ไม่สามารถลบข้อปัญหาสุดท้ายของใบงานได้ หากต้องการลบทั้งใบงานให้ใช้ปุ่มลบใบงาน',LAST_DEPARTMENT:'ไม่สามารถลบแผนกสุดท้ายที่รับผิดชอบข้อปัญหานี้ได้',LAST_ACTIVE_ASSIGNMENT:'ใบงานต้องมีแผนกที่รับผิดชอบเหลืออยู่',RESTORE_CHILD_FIRST:'กรุณากู้คืนแผนกที่อยู่ในถังขยะของข้อปัญหานี้ก่อน',LEGACY_UNLINKED:'ใบงานเก่ามีงานที่ยังไม่ได้ผูกกับข้อปัญหา จึงไม่สามารถลบแยกได้อย่างปลอดภัย',SHARED_ASSIGNMENT:'รายการนี้ใช้คำตอบร่วมหลายข้อ ไม่สามารถลบแยกได้อย่างปลอดภัย',DUPLICATE_DEPARTMENT:'ข้อปัญหานี้มีรายการของแผนกเดียวกันมากกว่าหนึ่งรายการ จึงไม่สามารถลบแยกได้',LINKED_HISTORY:'มีประวัติส่งต่อหรือคำตอบร่วมกับแผนกอื่น จึงไม่สามารถลบแยกได้อย่างปลอดภัย',LINKED_MEDIA:'มีไฟล์ที่อ้างอิงข้ามข้อปัญหาหรือแผนก จึงไม่สามารถลบแยกได้',PARTIAL_MEDIA_CONFLICT:'พบรูปหรือไฟล์ที่ใช้ร่วมกับงานอื่นหรือหาไฟล์ต้นฉบับไม่พบ จึงยังไม่ลบรายการ',PARTIAL_NOTIFICATION_BUSY:'มีการแจ้งเตือนที่กำลังส่งอยู่ กรุณาลองอีกครั้งภายหลัง',VERSION_CONFLICT:'มีการแก้ไขใบงานระหว่างเปิดหน้านี้ กรุณาเปิดใบงานใหม่',PARTIAL_SCHEMA_CHANGED:'โครงสร้างฐานข้อมูลเปลี่ยน กรุณาให้ผู้ดูแลตรวจสอบก่อนลบ',NOT_FOUND:'ไม่พบรายการนี้ กรุณาเปิดใบงานใหม่'};
 const text=String(code||'');for(const [key,value] of Object.entries(messages))if(text.includes(key))return value;
 if(/lock timeout|deadlock|55P03|40P01/i.test(text))return 'มีผู้ใช้งานกำลังแก้ไขข้อมูล กรุณาลองใหม่อีกครั้ง';
 return text||'ไม่สามารถย้ายรายการไปถังขยะได้';
}
async function openAdminPartialDelete(i,a,plan){
 if(QA.profile.role!=='system_admin'||document.querySelector('.executive-dialog'))return;
 const dialog=document.createElement('dialog');dialog.className='executive-dialog admin-status-dialog';
 dialog.innerHTML='<form novalidate><h3></h3><p class="muted admin-scope"></p><p class="partial-message"></p><p class="executive-error" role="alert"></p><div class="executive-actions"><button type="button" class="secondary executive-cancel">ยกเลิก</button><button type="submit" class="partial-delete-confirm">ย้ายไปถังขยะ</button></div></form>';
 const form=dialog.querySelector('form'),cancel=form.querySelector('.executive-cancel'),submit=form.querySelector('[type=submit]'),error=form.querySelector('.executive-error');
 form.querySelector('h3').textContent=a?'ลบแผนกนี้':'ลบข้อปัญหานี้';
 form.querySelector('.admin-scope').textContent=(detail.car_code||jobId)+' · ข้อ '+i.issue_number+(a?' · '+a.department_code:'');
 form.querySelector('.partial-message').textContent=plan.allowed?(a?'รายการของแผนกนี้ในข้อปัญหาที่เลือก':'ข้อปัญหานี้และทุกแผนกในข้อนี้')+' จะถูกย้ายไปถังขยะ คำตอบและไฟล์แนบจะถูกเก็บไว้ สามารถกู้คืนใน Settings ได้':partialDeleteMessage(plan.reason);
 if(!plan.allowed){submit.hidden=true;cancel.textContent='ปิด';}
 cancel.onclick=()=>dialog.close();dialog.addEventListener('close',()=>dialog.remove(),{once:true});dialog.addEventListener('cancel',e=>{if(cancel.disabled)e.preventDefault();});
 document.body.append(dialog);dialog.showModal();
 const token=detail._partialOptions?.token;
 form.onsubmit=async e=>{e.preventDefault();if(submit.disabled||!plan.allowed||!token)return;
  if(activePickers.some(p=>p.isPreparing())||responseDrafts.size||[...responseQueues.values()].some(q=>q.length)){error.textContent='กรุณาบันทึกคำตอบและไฟล์แนบก่อนลบรายการ';return;}
  submit.disabled=true;cancel.disabled=true;error.textContent='';
  try{if(!await flushDamageDrafts()||window.QAWork&&!await QAWork.flushAll())throw Error('ยังมีข้อมูลที่บันทึกไม่สำเร็จ');
   const result=await rpc('qa_admin_partial_archive_v1',{p_job_id:jobId,p_issue_id:i.issue_id,p_assignment_id:a?.assignment_id||null,p_expected_token:token});if(result?.success!==true)throw Error('ย้ายรายการไม่สำเร็จ');
  }catch(e){error.textContent=partialDeleteMessage(e?.message||e);submit.disabled=false;cancel.disabled=false;return;}
  dialog.close();
  try{if(await render({action:'ADMIN_PARTIAL_ARCHIVE'}))setNote('ย้ายรายการไปถังขยะแล้ว');else setNote('ทำรายการแล้ว กรุณาเปิดใบงานใหม่',true);}catch(e){setNote('ทำรายการแล้ว กรุณาเปิดใบงานใหม่',true);}
 };
}
const adminStatusLabels={RELEASE:'ย้อนกลับเป็นรอรับงาน',WITHDRAW_UNRELATED:'ถอนการแจ้งไม่เกี่ยวข้อง',RETURN_OWNER:'ย้อนกลับเป็นกำลังดำเนินการ',RETURN_REVIEW:'ย้อนกลับเป็นรอตรวจสอบ',CANCEL_FORWARD:'ยกเลิกการส่งต่อแผนกนี้',CHANGE_FORWARD:'เปลี่ยนแผนกปลายทาง'};
async function openAdminStatus(a,i,options){
 if(QA.profile.role!=='system_admin'||document.querySelector('.executive-dialog'))return;
 const dialog=document.createElement('dialog');dialog.className='executive-dialog admin-status-dialog';
 dialog.innerHTML='<form novalidate><h3>จัดการสถานะงาน</h3><p class="muted admin-scope"></p><p class="admin-current"></p><fieldset><legend>ต้องการดำเนินการ</legend><div class="admin-status-choices"></div></fieldset><label class="admin-target-field" hidden>แผนกปลายทาง<select name="target"><option value="">เลือกแผนก</option></select></label><p class="executive-error" role="alert"></p><div class="executive-actions"><button type="button" class="secondary executive-cancel">ยกเลิก</button><button type="submit">ยืนยันการเปลี่ยน</button></div></form>';
 const form=dialog.querySelector('form'),cancel=form.querySelector('.executive-cancel'),submit=form.querySelector('[type=submit]'),error=form.querySelector('.executive-error'),target=form.elements.target,field=form.querySelector('.admin-target-field');
 dialog.querySelector('.admin-scope').textContent=(detail.car_code||jobId)+' · ข้อ '+i.issue_number+' · '+a.department_code;
 dialog.querySelector('.admin-current').textContent='สถานะปัจจุบัน: '+(a.unrelated_requested_at?'รอเลือกแผนก':a.status==='IN_PROGRESS'&&a.approval_requested_at?'รอหัวหน้าตรวจ':assignmentStatus(a,i));
 for(const key of options.actions){if(!Object.hasOwn(adminStatusLabels,key))continue;const label=document.createElement('label'),input=document.createElement('input');input.type='radio';input.name='operation';input.value=key;label.append(input,document.createTextNode(' '+adminStatusLabels[key]));form.querySelector('.admin-status-choices').append(label);}
 for(const code of options.targets||[])target.add(new Option(code,code));
 const selected=()=>form.querySelector('[name=operation]:checked')?.value;
 form.onchange=e=>{if(e.target.name==='operation'){field.hidden=selected()!=='CHANGE_FORWARD';error.textContent='';}};
 cancel.onclick=()=>dialog.close();dialog.addEventListener('close',()=>dialog.remove(),{once:true});dialog.addEventListener('cancel',e=>{if(cancel.disabled)e.preventDefault();});
 document.body.append(dialog);dialog.showModal();
 form.onsubmit=async e=>{e.preventDefault();if(submit.disabled)return;const action=selected();
  if(!action){error.textContent='กรุณาเลือกวิธีดำเนินการ';form.querySelector('[name=operation]')?.focus();return;}
  if(action==='CHANGE_FORWARD'&&!target.value){error.textContent='กรุณาเลือกแผนกปลายทาง';target.focus();return;}
  if(activePickers.some(p=>p.isPreparing())||[...responseDrafts.keys()].some(k=>k.startsWith(String(a.assignment_id)+':'))||[...responseQueues.entries()].some(([k,v])=>k.startsWith(String(a.assignment_id)+':')&&v.length)){error.textContent='กรุณาบันทึกคำตอบและไฟล์แนบก่อนจัดการสถานะ';return;}
  submit.disabled=true;cancel.disabled=true;error.textContent='';let result;
  try{if(!await flushDamageDrafts()||window.QAWork&&!await QAWork.flushAll())throw Error('ยังมีข้อมูลที่บันทึกไม่สำเร็จ');
   result=await rpc('qa_admin_status_apply_v1',{p_assignment_id:a.assignment_id,p_issue_id:i.issue_id,p_expected_version:a.version,p_action:action,p_target:action==='CHANGE_FORWARD'?target.value:null});
  }catch(e){const msg=String(e?.message||e);error.textContent=/VERSION_CONFLICT|ADMIN_ACTION_NOT_ALLOWED|INVALID_ADMIN_TARGET/.test(msg)?'สถานะงานหรือสิทธิ์เปลี่ยนแล้ว กรุณาเปิดใบงานใหม่':requestEditError(e);submit.disabled=false;cancel.disabled=false;return;}
  dialog.close();
  if(result?.event_id){try{queueRequestEvents([result]);await sendRequestLines();}catch(e){console.warn('Receiver change notification pending',e);}}
  try{if(await render({action:'ADMIN_STATUS',issueId:i.issue_id,assignmentId:result?.assignment_id||a.assignment_id}))setNote('จัดการสถานะเรียบร้อยแล้ว');else setNote('ทำรายการแล้ว กรุณาเปิดใบงานใหม่',true);}catch(e){setNote('ทำรายการแล้ว กรุณาเปิดใบงานใหม่',true);}
 };
}

async function openExecutiveAction(assignment,issue,related,action){
 if(document.querySelector('.executive-dialog'))return;
 const titles={FORWARD:'ส่งต่อแผนก',RETURN:'ส่งกลับ',CERTIFY:'รับรอง'};
 const dialog=document.createElement('dialog');dialog.className='executive-dialog';
 dialog.innerHTML=`<form><h3>${titles[action]}</h3><p class="muted">${esc(detail.car_code||jobId)} · ข้อ ${esc(issue.issue_number)} · แผนก ${esc(assignment.department_code)}</p>
 ${action==='FORWARD'?'<label>แผนกปลายทาง<select name="target" required><option value="">เลือกแผนก</option></select></label>':''}
 ${action==='RETURN'?'<fieldset><legend>ส่งกลับไปที่</legend><label><input name="destination" type="radio" value="RETURN_OWNER" checked> ผู้รับผิดชอบ · ดำเนินการแก้ไข</label><label><input name="destination" type="radio" value="RETURN_REVIEW"> ตรวจสอบอีกครั้ง · รอตรวจรับใหม่</label></fieldset>':''}
 ${action!=='CERTIFY'?'<label>เหตุผล<textarea name="reason" required maxlength="2000" rows="3"></textarea></label>':''}
 <p class="executive-error" role="alert"></p><div class="executive-actions"><button type="button" class="secondary executive-cancel">ยกเลิก</button><button type="submit" class="${action==='CERTIFY'?'executive-certify':''}">ยืนยัน${titles[action]}</button></div></form>`;
 const form=dialog.querySelector('form'),submit=form.querySelector('[type=submit]'),cancel=form.querySelector('.executive-cancel'),error=dialog.querySelector('.executive-error');
 cancel.onclick=()=>dialog.close();
 dialog.addEventListener('close',()=>dialog.remove(),{once:true});
 dialog.addEventListener('cancel',event=>{if(cancel.disabled)event.preventDefault();});
 document.body.append(dialog);dialog.showModal();
 if(action==='FORWARD'){
  submit.disabled=true;
  try{
   const assigned=new Set(related.map(a=>a.department_code));
   const rows=await rpc('qa_workflow_receivers_v1',{});
   if(!dialog.open)return;
   const options=(rows||[]).filter(r=>r.enabled!==false).map(r=>r.department_code||r.code)
    .filter(code=>code&&!assigned.has(code));
   for(const code of new Set(options))form.elements.target.add(new Option(code,code));
   if(!options.length){error.textContent='ไม่มีแผนกปลายทางที่เลือกได้';return;}
   submit.disabled=false;
  }catch(e){error.textContent='โหลดแผนกปลายทางไม่สำเร็จ: '+e.message;return;}
 }
 form.onsubmit=async event=>{
  event.preventDefault();if(submit.disabled)return;
  const reason=form.elements.reason?.value.trim()||'';
  if(action!=='CERTIFY'&&!reason){error.textContent='กรุณาระบุเหตุผล';return;}
  submit.disabled=true;cancel.disabled=true;error.textContent='';
  let result;
  try{
   if(!await flushDamageDrafts()||window.QAWork&&!await QAWork.flushAll())throw Error('ยังมีข้อมูลที่บันทึกไม่สำเร็จ');
   result=await rpc('qa_executive_action_v1',{
    p_assignment_id:assignment.assignment_id,p_issue_id:issue.issue_id,p_expected_version:assignment.version,
    p_action:action==='RETURN'?form.elements.destination.value:action,p_reason:reason,p_target:form.elements.target?.value||null
   });
  }catch(e){
   const code=String(e?.message||e);
   error.textContent=code.includes('EXECUTIVE_NO_SELF_REVIEWER')?'แผนกนี้ไม่มีหัวหน้าคนอื่นสำหรับตรวจสอบคำตอบนี้':
    code.includes('VERSION_CONFLICT')?'ใบงานมีข้อมูลใหม่ กรุณาเปิดรายละเอียดล่าสุดก่อนทำรายการ':requestEditError(e);
   submit.disabled=false;cancel.disabled=false;return;
  }
  dialog.close();
  if(action==='FORWARD'&&result?.event_id){
   queueRequestEvents([result]);
   await sendRequestLines();
  }
  if(await render({action:'EXECUTIVE',issueId:issue.issue_id,assignmentId:result?.assignment_id||assignment.assignment_id})){
   setNote(action==='CERTIFY'?'รับรองแล้ว':action==='FORWARD'?'ส่งต่อแผนกแล้ว':'ส่งกลับแล้ว');
  }
 };
}

async function adminReturnToOwner(assignment,button){
 if(button.disabled)return;
 if(activePickers.some(p=>p.isPreparing())){setNote(QAMediaPicker.preparingMessage,true);return;}
 const recipient=assignment.responsible_name||'ผู้รับผิดชอบคนเดิม';
 const reason=prompt('ระบุเหตุผลที่ส่งกลับให้ '+recipient+' แก้ไข');
 if(reason===null)return;
 if(!reason.trim()){setNote('กรุณาระบุเหตุผลที่ส่งกลับแก้ไข',true);return;}
 if(reason.trim().length>2000){setNote('เหตุผลต้องไม่เกิน 2,000 ตัวอักษร',true);return;}
 button.disabled=true;
 try{
  if(window.QAWork&&!await QAWork.flushAll()){setNote('ยังมีคอมเมนต์ที่บันทึกไม่สำเร็จ',true);return;}
  await rpc('qa_admin_return_to_owner_v1',{
   p_assignment_id:assignment.assignment_id,p_expected_version:assignment.version,p_reason:reason.trim()
  });
  if(await render({assignmentId:assignment.assignment_id,rollbackReason:true})){
   setNote('ส่งกลับให้ '+recipient+' แก้ไขแล้ว');
  }
 }catch(error){
  const code=String(error.message||error);
  const message=code.includes('RETURN_OWNER_NOT_ACTIVE')?'ผู้รับผิดชอบเดิมไม่สามารถรับงานในแผนกนี้ได้':
   code.includes('ALREADY_RETURNED_TO_OWNER')?'ใบงานนี้ส่งกลับให้ผู้รับผิดชอบแก้ไขแล้ว':requestEditError(error);
  setNote('ส่งกลับแก้ไขไม่สำเร็จ: '+message,true);
 }finally{button.disabled=false;}
}
async function uploadResponse(assignmentId,entries){
 for(const entry of entries){const file=entry.file;QAMediaPicker.validate([file]);
  if(!entry.attachmentId){const ext=file.name.split('.').pop().toLowerCase().replace(/[^a-z0-9]/g,'').slice(0,8)||'bin',path=`${QA.profile.user_id}/${crypto.randomUUID()}.${ext}`;
   const {error}=await QA.client.storage.from('qa-vnext-media').upload(path,file,{contentType:file.type,upsert:false});if(error)throw error;
   try{const registered=await rpc('qa_vnext_register_attachment',{p_job_id:jobId,p_scope:'ASSIGNMENT',p_issue_number:null,p_assignment_id:assignmentId,p_kind:file.type.startsWith('image/')?'IMAGE':'VIDEO',p_path:path,p_mime_type:file.type,p_size_bytes:file.size});if(!registered?.attachment_id)throw Error('ลงทะเบียนไฟล์แนบไม่สำเร็จ');entry.attachmentId=registered.attachment_id;}
   catch(e){try{await QA.client.storage.from('qa-vnext-media').remove([path]);}catch{}throw e;}
  }
  const note=entry.note||'';if(entry.savedNote!==note){if(note||entry.savedNote!==undefined)await rpc('qa_v38_media_set_note',{p_attachment_id:entry.attachmentId,p_note:note});entry.savedNote=note;}
 }
}
// Structured A4 document: text stays selectable and sections may flow across pages.
// Detail and attachment data are already scoped by the server-side V38 RPCs.
async function exportStructuredPdf(preview){return QALiveReport.open(preview,{detail:{...detail,assignments:detail.assignments.filter(a=>!a._catalogRead)},media,jobId,rpc,getUrl,rounds:completedRounds,history:detail._workflow_history||[]});}
$('pdfButton').onclick=async()=>{
 const preview=window.open('','_blank');
 if(!preview){setNote('กรุณาอนุญาต Pop-up สำหรับ PDF',true);return;}
 try{
  preview.document.title='กำลังเตรียมรายงาน';
  if(preview.document.body)preview.document.body.textContent='กำลังเตรียมรายงาน...';
  if(!window.QALiveReport?.open)await QAFeatureScript.load('workflow-report.js?v=r16');
  if(!preview.closed)await exportStructuredPdf(preview);
 }catch(e){try{preview.close()}catch{}setNote('Export PDF ไม่สำเร็จ: '+e.message,true);}
};

async function openInboxNotice(id){
 if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id||''))return;
 try{
  const args={p_notification_id:id,p_job_id:jobId};
  let notice;
  try{notice=await rpc('qa_in_app_notification_open_v1',args);}
  catch(error){
   if(error?.code)throw error;
   await new Promise(resolve=>setTimeout(resolve,600));
   notice=await rpc('qa_in_app_notification_open_v1',args);
  }
  if(!notice)return;
  const folds=[...document.querySelectorAll('.issue-disclosure')];
  const fold=folds.find(node=>node.dataset.issueId===notice.issue_id)
   ||folds.find(node=>node.dataset.assignmentIds.split(',').includes(notice.assignment_id));
  fold?._openIssue();
  const group=fold&&[...fold.querySelectorAll('.issue-operation-group')].find(node=>node.dataset.assignment===notice.assignment_id);
  const departmentFold=group?.closest('.department-disclosure');
  if(departmentFold)departmentFold.open=true;
  let target;
  if(notice.kind==='ADMIN_COMMENT'){
   if(notice.field==='problem')target=fold?.querySelector('.live-source .live-comment:not([hidden])')||fold?.querySelector('.live-source');
   else if(['analysis','fix','prevent'].includes(notice.field)){
    const field=group?.querySelector('.live-answer-row[data-field="'+notice.field+'"]');
    target=field?.querySelector('.live-comment:not([hidden])')||field;
   }
  }else if(['ADMIN_ROLLBACK','RETURN','REQUESTER_FAIL'].includes(notice.kind)){
   target=group?.querySelector('.workflow-reason-note[data-action="'+notice.kind+'"],.requester-return-result');
  }else if(notice.kind==='CERTIFICATION_PENDING'){
   target=group?.querySelector('.executive-actions [data-action="CERTIFY"]');
  }else if(notice.kind==='REQUESTER_PASS'){
   target=group?.querySelector('.live-review-result');
  }
  target ||= group?.querySelector('.unaccepted-actions,.department-panel')||group||fold||$('details');
  target.classList.add('qa-notification-target');
  if(!target.matches('button,a[href]'))target.tabIndex=-1;
  target.focus({preventScroll:true});
  target.scrollIntoView?.({block:'center'});
 }catch(error){
  setNote('เปิดใบงานแล้ว แต่ยังบันทึกสถานะอ่านไม่สำเร็จ กรุณาเปิดจากกระดิ่งอีกครั้ง',true);
 }
}
async function boot(){for(let i=0;i<160&&!QA.profile;i++)await new Promise(r=>setTimeout(r,100));if(!QA.profile){setNote('Login ไม่พร้อม',true);detailState('error');return;}const params=new URLSearchParams(location.search);
 if(params.get('notification')==='1'&&/^[a-f\d-]{36}$/i.test(params.get('assignment')||'')){
  if(!await render({assignmentId:params.get('assignment'),rollbackReason:params.get('rollback-reason')==='1'}))return;
 }else if(!await render())return;
 await openInboxNotice(params.get('notice'));
 if(!detail._catalogOnly)await window.QAReadState?.markOpened({...detail,assignments:detail.assignments.filter(a=>!a._catalogRead)});}
boot();
})();
