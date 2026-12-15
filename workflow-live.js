/* Persisted workflow additions. Supabase RPCs enforce permissions; no demo data or AI. */
(()=>{'use strict';const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));let context=null,data={issues:{},assignments:{}},bindings=[],poll=null,channel=null,refreshing=false;const drafts=new Map();
const keyOf=t=>[t.p_assignment_id||'',t.p_issue_id||'',t.p_field].join(':');
function message(e){const s=e?.message||String(e);if(s.includes('UNRELATED_NOT_ALLOWED')||s.includes('UNRELATED_AFTER_ACCEPT_NOT_ALLOWED'))return 'สถานะงานเปลี่ยนแล้ว หรือไม่มีสิทธิ์แจ้งไม่เกี่ยวข้อง กรุณาเปิดใบงานใหม่';if(s.includes('ALREADY_CERTIFIED'))return 'งานนี้รับรองแล้ว ไม่สามารถส่งต่อเพิ่มเติมได้';if(s.includes('ADDITIONAL_FORWARD_NOT_ALLOWED'))return 'สถานะงานเปลี่ยนแล้ว กรุณาเปิดใบงานใหม่';if(s.includes('LEGACY_SHARED_HAS_HISTORY'))return 'งานเก่านี้มีข้อมูลหรือประวัติร่วมหลายข้อ จึงยังแยกอัตโนมัติไม่ได้ กรุณาติดต่อผู้ดูแล';if(s.includes('LEGACY_SHARED_ASSIGNMENT'))return 'งานเดิมใช้ร่วมหลายข้อ กรุณาติดต่อผู้ดูแลก่อนดำเนินการ';if(s.includes('LAST_RECEIVER_ASSIGN_REPLACEMENT'))return 'กรุณาจัดแผนกผู้รับผิดชอบใหม่ก่อนยกเลิกแผนกสุดท้าย';if(s.includes('DEPARTMENT_ALREADY_ASSIGNED'))return 'แผนกนี้อยู่ในปัญหานี้แล้ว กรุณาเลือกแผนกอื่น';if(s.includes('RESPONSIBLE_OR_HEAD_REQUIRED'))return 'เฉพาะผู้รับผิดชอบหรือหัวหน้าแผนกที่ส่งต่อได้';return s.includes('NOTE_CONFLICT')?'มีผู้แก้คอมเมนต์ช่องนี้แล้ว โปรดคัดลอกข้อความของคุณไว้ก่อนเปิดหน้าใหม่':s.includes('TARGET_REVIEW_FINISH_OR_REOPEN')?'แผนกปลายทางนี้กำลังรอตรวจรับหรือปิดงานแล้ว ต้องเปิดงานแผนกนั้นกลับก่อน จึงเพิ่มปัญหาให้ได้':s.includes('REOPEN_BEFORE_FORWARD')?'เปิดแก้ไขคำตอบก่อนส่งต่อแผนก':s.includes('VERSION_CONFLICT')?'ข้อมูลเปลี่ยนแล้ว กรุณาเปิดใบงานใหม่ก่อนทำรายการ':s;}
const value=t=>t.p_field==='problem'?String(data.issues?.[t.p_issue_id]||''):t.p_field==='qa_note'?String(data.assignments?.[t.p_assignment_id]?.qa_note||''):String(data.assignments?.[t.p_assignment_id]?.comments?.[t.p_field]||'');
function setValue(t,v){if(t.p_field==='problem'){data.issues||={};data.issues[t.p_issue_id]=v;}else{data.assignments||={};const a=data.assignments[t.p_assignment_id]||={};if(t.p_field==='qa_note')a.qa_note=v;else{a.comments||={};a.comments[t.p_field]=v;}}}
function api(args){return context.rpc('qa_workflow_notes_v1',{p_job_id:context.detail.job_id||context.jobId,...args});}
function annotation(target,title,editable,wide=false){const host=document.createElement('aside');host.className=wide?'live-qa-note':'live-comment';const heading=document.createElement('div');heading.className='live-note-heading';const label=document.createElement('b');label.textContent=title;const status=document.createElement('span');status.className='live-note-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');if(wide)heading.append(label);heading.append(status);host.append(heading);const current=value(target),key=keyOf(target);let input;
 const binding={target,host,status,key,editable,update:null};
 if(editable){input=document.createElement('textarea');input.maxLength=4000;input.rows=3;input.setAttribute('aria-label',(wide?title:'คอมเมนต์')+' · '+(target.p_issue_id||target.p_assignment_id)+' · '+target.p_field);input.placeholder=wide?'หมายเหตุ':'คอมเมนต์';let d=drafts.get(key);if(!d){d={target,known:current,text:current,busy:false,blocked:false,timer:null,error:null};drafts.set(key,d);}else if(!d.busy&&!d.error&&d.text===d.known){d.known=current;d.text=current;}input.value=d.text;host.append(input);
 const update=()=>{status.textContent=d.error?message(d.error):d.busy?'กำลังบันทึก…':d.text===d.known?'บันทึกแล้ว':'รอบันทึก…';host.classList.toggle('has-note-error',!!d.error);};d.notify=update;binding.update=()=>{if(!d.busy&&d.text===d.known&&!d.error){d.known=value(target);d.text=d.known;input.value=d.text;}update();};
 input.oninput=()=>{d.text=input.value;if(!d.blocked)d.error=null;clearTimeout(d.timer);d.timer=setTimeout(()=>save(d),450);update();};update();
 }else{const p=document.createElement('p');p.className='live-note-text';p.textContent=current;host.append(p);binding.update=()=>{if(target.p_field==='qa_note'&&data.assignments?.[target.p_assignment_id]?.can_qa_note&&host.isConnected){const next=annotation(target,title,true,wide);host.replaceWith(next);binding.update=null;return;}p.textContent=value(target);host.hidden=!p.textContent.trim();if(host.parentElement?.classList.contains('live-answer-row'))host.parentElement.classList.toggle('live-empty-comment',!p.textContent.trim());};host.hidden=!current.trim();}
 bindings.push(binding);return host;}
async function save(d){clearTimeout(d.timer);if(d.busy)return d.promise;if(d.blocked)return false;if(d.text===d.known&&!d.error)return true;d.busy=true;d.notify?.();d.promise=(async()=>{try{while(d.text!==d.known){const text=d.text;await api({...d.target,p_text:text,p_expected:d.known});d.known=text;d.retryDelay=2000;setValue(d.target,text);}d.error=null;return true;}catch(e){d.error=e;d.blocked=String(e?.message||e).includes('NOTE_CONFLICT');if(!d.blocked&&!/FORBIDDEN|ONLY|AUTH_REQUIRED|PROFILE_NOT_ACTIVE|INVALID_|NOTE_TOO_LONG|42501|PGRST301/.test((String(e?.code||'')+' '+String(e?.message||e)))){d.retryDelay=Math.min((d.retryDelay||1000)*2,30000);d.timer=setTimeout(()=>save(d),d.retryDelay);}return false;}finally{d.busy=false;d.notify?.();}})();return d.promise;}
async function flushAll(){const results=await Promise.all([...drafts.values()].map(save));return results.every(Boolean);}
window.addEventListener('beforeunload',e=>{if([...drafts.values()].some(d=>d.busy||d.text!==d.known)){e.preventDefault();e.returnValue='';}});
function source(issue){const row=document.createElement('section');row.className='live-answer-row live-source';const main=document.createElement('div');main.className='live-answer-main';const label=document.createElement('b');label.textContent='รายละเอียดปัญหา / ข้อบกพร่อง';const p=document.createElement('p');p.className='live-source-text';p.textContent=issue.description||'';main.append(label,p);const files=document.createElement('div');files.className='live-source-attachments';files.hidden=true;main.append(files);row.append(main,annotation({p_issue_id:issue.issue_id,p_field:'problem'},'System Admin',QA.profile.role==='system_admin'));if(row.lastElementChild.hidden)row.classList.add('live-empty-comment');return row;}
function mount(ctx){context=ctx;data=ctx.notes;bindings=[];
 for(const a of ctx.detail.assignments||[]){const panel=ctx.root.querySelector('.department-panel[data-assignment="'+CSS.escape(String(a.assignment_id))+'"],.unaccepted-actions[data-assignment="'+CSS.escape(String(a.assignment_id))+'"]');if(!panel)continue;panel.querySelector('.response-field-card[data-field-step="1"]')?.setAttribute('hidden','');
  for(const [step,field] of [[2,'analysis'],[3,'fix'],[4,'prevent']]){const left=panel.querySelector('.response-field-card[data-field-step="'+step+'"]');if(!left)continue;const row=document.createElement('div');row.className='live-answer-row';row.dataset.field=field;left.before(row);left.classList.add('live-answer-main');row.append(left,annotation({p_assignment_id:a.assignment_id,p_field:field},'System Admin',QA.profile.role==='system_admin'));if(row.lastElementChild.hidden)row.classList.add('live-empty-comment');}
  const fields=panel.querySelector('.response-fields-grid'),ownerNode=panel.querySelector('.response-responsible'),due=panel.querySelector('.response-due-row');
  if(fields&&(ownerNode||due)){const footer=document.createElement('div');footer.className='live-response-footer';fields.after(footer);if(ownerNode)footer.append(ownerNode);if(due)footer.append(due);}
  const qa=data.assignments?.[a.assignment_id]||{};panel.append(annotation({p_assignment_id:a.assignment_id,p_field:'qa_note'},'หมายเหตุ QA',qa.can_qa_note===true,true));
  if(qa.reviewed_at){
   const result=document.createElement('p');result.className='live-review-result';
   const date=document.createElement('time');date.dateTime=qa.reviewed_at;
   date.textContent=new Date(qa.reviewed_at).toLocaleString('th-TH',{timeZone:'Asia/Bangkok'});
   result.append(qa.passed?'ตรวจรับผ่านเมื่อ ':'ตรวจรับไม่ผ่านเมื่อ ',date);
   if(qa.review_comment)result.append(document.createElement('br'),'ความคิดเห็นตรวจรับ : '+qa.review_comment);
   panel.append(result);
  }
  if(QAWorkflow.permissions(QA.profile,ctx.detail,a).canFinalReview){const label=document.createElement('label');label.className='live-review-input';label.textContent='ความคิดเห็นตรวจรับ';const input=document.createElement('textarea');input.className='live-final-review-comment';input.maxLength=2000;input.placeholder='ผ่าน: เพิ่มความเห็นได้ · ไม่ผ่าน: ระบุสิ่งที่ต้องแก้';input.rows=2;label.append(input);const actions=panel.querySelector('.department-action-bar');if(actions)actions.before(label);else panel.append(label);}
  const rights=QAWorkflow.permissions(QA.profile,ctx.detail,a,{legacyLocked:a._legacyLocked===true});
  if(!a._catalogRead&&!a.self_response&&!a.unrelated_requested_at){
   if(canDeclareUnrelated(a,rights,QA.profile)){
    const button=document.createElement('button');button.type='button';button.className='secondary live-forward-button';button.textContent='ไม่เกี่ยวข้องกับแผนกฉัน';button.onclick=()=>forward(a,panel);
    (panel.querySelector('.department-action-bar')||panel).append(button);
   }
   if(panel.querySelector('[data-response-action="HEAD_SEND"],[data-response-action="APPROVE"]')&&(a.issues||[]).length===1){mountSendForward(a,panel);}
   if(canForwardMore(a,ctx.detail)){const b=document.createElement('button');b.type='button';b.className='secondary role-forward-more-button no-print';b.textContent='ส่งต่อแผนกเพิ่มเติม';b.onclick=()=>void forwardMore(a,panel);let bar=panel.querySelector('.department-action-bar');if(!bar){bar=document.createElement('div');bar.className='role-forward-more-actions no-print';panel.append(bar);}bar.append(b);}
  }
 }
 for(const fold of ctx.root.querySelectorAll('.issue-disclosure')){const issue=(ctx.detail.assignments||[]).flatMap(a=>a.issues||[]).find(i=>String(i.issue_id)===fold.dataset.issueId);if(!issue)continue;fold.querySelector('.issue-disclosure-body').prepend(source(issue));}
 for(const holder of ctx.root.querySelectorAll('.received-issues'))if(!holder.querySelector('.media,.issueFiles,.issue-reassign,.unaccepted-actions'))holder.hidden=true;
 startWatching();}
async function refresh(){if(refreshing||document.hidden||!context)return;refreshing=true;try{const next=await api({});data=next;bindings.forEach(b=>b.update?.());}catch(e){console.warn('Live annotations refresh:',e?.message||e);}finally{refreshing=false;}}
function startWatching(){clearInterval(poll);poll=setInterval(refresh,5000);if(channel&&QA.client.removeChannel)void QA.client.removeChannel(channel);channel=null;if(QA.client.channel){const id=context.detail.job_id||context.jobId;channel=QA.client.channel('qa-notes:'+id).on('postgres_changes',{event:'UPDATE',schema:'public',table:'qa_department_assignments',filter:'job_id=eq.'+id},refresh).on('postgres_changes',{event:'UPDATE',schema:'public',table:'qa_issue_items',filter:'job_id=eq.'+id},refresh).subscribe();}}
// Before acceptance: existing rules. After acceptance: responsible user, own head or system admin only.
function canDeclareUnrelated(a,rights,profile){
 if(a._catalogRead||a.self_response||a.unrelated_requested_at||a.approval_requested_at||a.approved_at)return false;
 if(a.status==='OPEN')return !!rights.canAccept&&!a.accepted_at&&!a.responsible_user;
 if(a.status!=='IN_PROGRESS'||!a.responsible_user||a._legacyLocked||(a.issues||[]).length!==1)return false;
 if(!unrelatedIssueAllowed(a,a.issues[0].issue_id))return false;
 return !!rights.canEdit&&(rights.system||(rights.own&&(rights.responsible||profile.role==='department_admin')));
}
function unrelatedIssueAllowed(a,issueId){
 const ids=Array.isArray(a._actionIssueIds)?a._actionIssueIds:(a.issues||[]).map(i=>i.issue_id);
 return !!issueId&&ids.some(id=>String(id)===String(issueId));
}
async function forward(a,panel){
 if(document.querySelector('.live-forward-dialog'))return;
 if(!await flushAll()){context.note('ยังมีคอมเมนต์ที่บันทึกไม่สำเร็จ',true);return;}
 if(document.querySelector('.live-forward-dialog'))return;
 const issues=(a.issues||[]).filter(i=>unrelatedIssueAllowed(a,i.issue_id));
 const activeId=panel.closest('.issue-disclosure')?.dataset.issueId||issues[0]?.issue_id;
 const issue=issues.find(i=>String(i.issue_id)===String(activeId));
 if(!issue){context.note('ไม่พบข้อปัญหาที่มีสิทธิ์ส่งต่อ',true);return;}
 const dialog=document.createElement('dialog');dialog.className='live-forward-dialog';
 dialog.innerHTML='<form novalidate><h3>ไม่เกี่ยวข้องกับแผนกฉัน</h3><fieldset><legend>ส่งให้แผนก</legend><div class="live-forward-targets"></div></fieldset><p class="muted">หากไม่ทราบแผนกปลายทาง ไม่ต้องเลือก</p><label>เหตุผล<textarea name="note" maxlength="2000" rows="3" required></textarea></label><p class="live-forward-error" role="alert"></p><div class="live-dialog-actions"><button type="button" class="secondary live-dialog-cancel">ยกเลิก</button><button type="submit" disabled>ส่งกลับผู้แจ้ง</button></div></form>';
 document.body.append(dialog);const form=dialog.querySelector('form'),error=dialog.querySelector('.live-forward-error'),submit=form.querySelector('[type=submit]'),reason=form.elements.note;
 let rows=[],ready=false,busy=false;
 const targets=()=>[...form.querySelectorAll('[name=department]:checked')].map(x=>x.value);
 const update=()=>{const has=targets().length>0;submit.textContent=has?'ยืนยันส่งต่อ':'ส่งกลับผู้แจ้ง';submit.disabled=busy||!ready;};
 const renderTargets=()=>{const share=false,previous=targets();const assigned=context.detail.assignments.filter(x=>(x.issues||[]).some(i=>String(i.issue_id)===String(issue.issue_id)));dialog.querySelector('.live-forward-targets').innerHTML=rows.filter(r=>r.enabled!==false&&(r.department_code||r.code)!==a.department_code&&!assigned.some(x=>x.department_code===(r.department_code||r.code)&&(share||x.self_response||!['OPEN','IN_PROGRESS'].includes(x.status)||x.approval_requested_at||x.unrelated_requested_at))).map(r=>{const d=r.department_code||r.code;return '<label class="live-forward-choice"><input type="checkbox" name="department" value="'+esc(d)+'" '+(previous.includes(d)?'checked':'')+'> '+esc(d)+'</label>';}).join('');update();};
 const close=()=>{dialog.close();dialog.remove();};dialog.querySelector('.live-dialog-cancel').onclick=()=>{if(!busy)close();};dialog.oncancel=e=>{if(busy)e.preventDefault();else dialog.remove();};
 const clearReasonError=()=>{reason.removeAttribute('aria-invalid');if(error.dataset.reasonError==='1'){error.textContent='';delete error.dataset.reasonError;}};
 form.oninput=()=>{if(reason.value.trim()&&reason.getAttribute('aria-invalid')==='true')clearReasonError();update();};
 form.onsubmit=async event=>{event.preventDefault();if(submit.disabled)return;const mode='transfer',depts=targets(),note=reason.value.trim();if(!note){reason.setAttribute('aria-invalid','true');error.dataset.reasonError='1';error.textContent='กรุณาระบุเหตุผล';reason.focus();return;}clearReasonError();error.textContent='';
  busy=true;submit.disabled=true;try{
   if(context.prepareForward&&!await context.prepareForward(a,issue.issue_id))throw Error('กรุณาบันทึกคำตอบและไฟล์แนบของคุณก่อนส่งต่อ');
   const result=await context.rpc('qa_role_unrelated_v1',{p_assignment_id:a.assignment_id,p_issue_id:issue.issue_id,p_departments:depts,p_expected_version:a.version,p_note:note});
   close();if(result?.event_id){context.queueEvents([result]);await context.sendEvents();}
   if(mode==='transfer'&&depts.length&&await context.complete?.('TRANSFER'))return;
   await context.render();
  }catch(e){error.textContent=message(e);busy=false;update();}
 };
 dialog.showModal();update();try{rows=await context.rpc('qa_workflow_receivers_v1',{});ready=true;renderTargets();}catch(e){error.textContent=message(e);}
}
// A head can choose a new receiving department only at final submission.
function mountSendForward(a,panel){
 const issue=a.issues[0],host=document.createElement('div');host.className='role-send-forward no-print';host.dataset.issueId=String(issue.issue_id);
 host.innerHTML='<label class="live-forward-choice"><input type="checkbox" class="role-send-toggle"> ส่งต่อแผนกอื่นด้วย</label><div class="role-send-fields" hidden><div class="live-forward-targets"></div><label>ข้อความถึงแผนกที่รับงานต่อ<textarea class="role-send-note" rows="3" maxlength="2000"></textarea></label><p class="live-forward-error" role="alert"></p></div>';
 const sendButtons=[...panel.querySelectorAll('[data-response-action="HEAD_SEND"],[data-response-action="APPROVE"]')];
 const toggle=host.querySelector('.role-send-toggle'),fields=host.querySelector('.role-send-fields'),target=host.querySelector('.live-forward-targets'),error=host.querySelector('.live-forward-error');
 let loading=false,ready=false;toggle.onchange=async()=>{fields.hidden=!toggle.checked;host.classList.toggle('is-forwarding',toggle.checked);for(const b of sendButtons)b.textContent=toggle.checked?'ส่งงานและส่งต่อ':'ส่งงาน';if(!toggle.checked||loading||ready)return;loading=true;host.dataset.ready='0';try{
  const rows=await context.rpc('qa_workflow_receivers_v1',{});const used=new Set(context.detail.assignments.filter(x=>(x.issues||[]).some(i=>String(i.issue_id)===String(issue.issue_id))).map(x=>x.department_code));used.add(a.department_code);
  const codes=[...new Set((rows||[]).filter(r=>r.enabled!==false).map(r=>r.department_code||r.code).filter(d=>d&&!used.has(d)))];
  target.innerHTML=codes.map(d=>'<label class="live-forward-choice"><input type="checkbox" class="role-send-dept" value="'+esc(d)+'"> '+esc(d)+'</label>').join('');
  ready=true;host.dataset.ready='1';error.textContent=codes.length?'':'ไม่มีแผนกปลายทางที่เลือกได้';
 }catch(e){error.textContent=message(e);}finally{loading=false;}};
 host.addEventListener('input',()=>{const input=host.querySelector('.role-send-note');if(input.value.trim())input.removeAttribute('aria-invalid');if(host.dataset.ready==='1')error.textContent='';});
 const bar=panel.querySelector('.department-action-bar');if(bar)bar.before(host);else panel.append(host);
}
function readSendForward(panel,issueId){
 const host=panel.querySelector('.role-send-forward');if(!host?.querySelector('.role-send-toggle')?.checked)return {departments:[],note:''};
 if(host.dataset.issueId!==String(issueId))throw Error('กรุณาเปิดข้อปัญหาที่ต้องการส่งงานใหม่');
 if(host.dataset.ready!=='1')throw Error('ยังโหลดรายชื่อแผนกไม่สำเร็จ');
 const departments=[...host.querySelectorAll('.role-send-dept:checked')].map(x=>x.value),note=host.querySelector('.role-send-note').value.trim();
 if(!departments.length){host.querySelector('.live-forward-error').textContent='กรุณาเลือกแผนกปลายทาง';host.querySelector('.role-send-dept')?.focus();throw Error('กรุณาเลือกแผนกปลายทาง');}if(!note){const input=host.querySelector('.role-send-note');input.setAttribute('aria-invalid','true');input.focus();host.querySelector('.live-forward-error').textContent='กรุณาระบุข้อความถึงแผนกที่รับงานต่อ';throw Error('กรุณาระบุข้อความถึงแผนกที่รับงานต่อ');}
 return {departments,note};
}

function canForwardMore(a,detail){
 const p=QA.profile||{},issue=a.issues?.[0];
 return !!issue&&a.issues.length===1&&!detail._catalogOnly&&!a._catalogRead&&!a.self_response&&!a.unrelated_requested_at&&!!a.responsible_user&&['WAITING_REVIEW','CLOSED'].includes(a.status)&&Array.isArray(detail._executive?.certifications)&&!detail._executive.certifications.some(c=>String(c.assignment_id)===String(a.assignment_id)&&String(c.issue_id)===String(issue.issue_id))&&(!a._actionIssueIds||a._actionIssueIds.includes(String(issue.issue_id)))&&(p.role==='system_admin'||(p.role==='department_admin'&&p.department===a.department_code));
}
async function forwardMore(a,panel){
 const ctx=context,issue=a.issues[0];if(!canForwardMore(a,ctx.detail)||document.querySelector('.live-forward-dialog'))return;
 const dialog=document.createElement('dialog');dialog.className='live-forward-dialog role-more-dialog';
 dialog.innerHTML='<form novalidate><h3>ส่งต่อแผนกเพิ่มเติม</h3><p class="muted role-more-scope"></p><fieldset><legend>เลือกแผนกปลายทาง</legend><div class="live-forward-targets"></div></fieldset><label>ข้อความถึงแผนกที่รับงานต่อ<textarea name="note" rows="3" maxlength="2000" required></textarea></label><p class="live-forward-error" role="alert"></p><div class="live-dialog-actions"><button type="button" class="secondary live-dialog-cancel">ยกเลิก</button><button type="submit" disabled>ยืนยันส่งต่อ</button></div></form>';
 dialog.querySelector('.role-more-scope').textContent=(ctx.detail.car_code||ctx.jobId)+' · ข้อ '+issue.issue_number+' · '+a.department_code;
 const form=dialog.querySelector('form'),target=form.querySelector('.live-forward-targets'),note=form.elements.note,error=form.querySelector('.live-forward-error'),submit=form.querySelector('[type=submit]');let busy=false,ready=false;
 const close=()=>{dialog.close();dialog.remove();};
 form.querySelector('.live-dialog-cancel').onclick=()=>{if(!busy)close();};dialog.oncancel=e=>{e.preventDefault();if(!busy)close();};
 form.oninput=()=>{if(note.value.trim())note.removeAttribute('aria-invalid');if(form.querySelector('[name=department]:checked')&&note.value.trim())error.textContent='';};
 form.onsubmit=async e=>{e.preventDefault();if(busy||!ready)return;const departments=[...form.querySelectorAll('[name=department]:checked')].map(n=>n.value),text=note.value.trim();
  if(!departments.length){error.textContent='กรุณาเลือกแผนกปลายทาง';target.querySelector('input')?.focus();return;}
  if(!text){error.textContent='กรุณาระบุข้อความส่งต่อ';note.setAttribute('aria-invalid','true');note.focus();return;}
  busy=true;submit.disabled=true;error.textContent='';let result;
  try{if(ctx!==context||!canForwardMore(a,ctx.detail))throw Error('กรุณาเปิดข้อมูลล่าสุดก่อนส่งต่อ');if(!await flushAll())throw Error('ยังมีคอมเมนต์ที่บันทึกไม่สำเร็จ');if(ctx.prepareForward&&!await ctx.prepareForward(a,issue.issue_id))throw Error('กรุณาบันทึกคำตอบและไฟล์แนบก่อนส่งต่อ');
   result=await ctx.rpc('qa_role_forward_more_v1',{p_assignment_id:a.assignment_id,p_issue_id:issue.issue_id,p_expected_version:a.version,p_departments:departments,p_note:text});
  }catch(e){error.textContent=message(e);busy=false;submit.disabled=false;return;}
  close();if(result?.event_id){try{ctx.queueEvents([result]);await ctx.sendEvents();}catch(e){console.warn('Forward notification pending',e);}}
  try{await ctx.render({issueId:issue.issue_id,assignmentId:a.assignment_id});ctx.note('ส่งต่อแผนกเรียบร้อยแล้ว');}catch(e){ctx.note('ส่งต่อแล้ว กรุณาเปิดใบงานใหม่',true);}
 };
 document.body.append(dialog);dialog.showModal();
 try{const rows=await ctx.rpc('qa_workflow_receivers_v1',{});if(!dialog.isConnected)return;const used=new Set(ctx.detail.assignments.filter(x=>(x.issues||[]).some(i=>String(i.issue_id)===String(issue.issue_id))).map(x=>x.department_code));used.add(a.department_code);
 const codes=[...new Set((rows||[]).filter(r=>r.enabled!==false).map(r=>r.department_code||r.code).filter(d=>d&&!used.has(d)))];
 target.innerHTML=codes.map(d=>'<label class="live-forward-choice"><input type="checkbox" name="department" value="'+esc(d)+'"> '+esc(d)+'</label>').join('');ready=codes.length>0;submit.disabled=!ready;if(!ready)error.textContent='ไม่มีแผนกปลายทางที่เลือกได้';
 }catch(e){error.textContent=message(e);}
}

async function savedFiles(host,id,media,getUrl){
 if(!getUrl)return;
 const files=media.filter(f=>f.scope==='ASSIGNMENT'&&String(f.assignment_id)===String(id));
 if(!files.length)return;
 const box=document.createElement('div');box.className='media live-forward-media';host.append(box);
 for(const f of files){
  const card=document.createElement('div');card.className='media-item';box.append(card);
  const source=()=>getUrl(f.storage_path);
  try{
   const url=await source();
   if(f.kind==='IMAGE'){
    const image=document.createElement('img');image.src=url;image.alt='ไฟล์ที่บันทึกไว้ก่อนส่งต่อ';
    card.append(QAMediaViewer.createTrigger(document,'IMAGE',source,{thumbnail:image}));
   }
   card.append(QAMediaViewer.createTrigger(document,f.kind,source));
   if(f.note){const note=document.createElement('p');note.textContent=f.note;card.append(note);}
  }catch{card.textContent='โหลดไฟล์เดิมไม่ได้ กรุณาเปิดใบงานอีกครั้ง';}
 }
}
function buildForwardSnapshot(event,media=[],getUrl){
 const history=event.details||{},old=history.saved_response||{};
 const fields=[
  ['วิเคราะห์สาเหตุ',old.problem_analysis],['การแก้ปัญหา',old.corrective_action],
  ['การป้องกัน',old.preventive_action],['คอมเมนต์รายละเอียดปัญหา',old.source_problem_comment],
  ['คอมเมนต์วิเคราะห์สาเหตุ',old.system_comments?.analysis],
  ['คอมเมนต์การแก้ปัญหา',old.system_comments?.fix],
  ['คอมเมนต์การป้องกัน',old.system_comments?.prevent],['หมายเหตุ QA',old.qa_note]
 ].filter(([,value])=>String(value??'').trim());
 const beforeTime=Date.parse(event.created_at);
 const files=media.filter(file=>file.scope==='ASSIGNMENT'
   &&String(file.assignment_id)===String(history.source_assignment_id)
   &&(!file.created_at||Date.parse(file.created_at)<=beforeTime));
 if(!fields.length&&!files.length&&!history.reason)return null;
 const disclosure=document.createElement('details');
 disclosure.className='timeline-forward-answer';
 const summary=document.createElement('summary');
 summary.textContent='คำตอบจาก '+(history.source_department||'แผนกก่อนหน้า')+(old.response_author?'':' (ข้อมูลเดิม)');
 disclosure.append(summary);
 const block=document.createElement('div');block.className='timeline-forward-answer-body';
 const author=document.createElement('p');author.textContent='ผู้ตอบ: '+(old.response_author||'ไม่พบชื่อผู้ตอบที่ยืนยันได้');block.append(author);
 if(!fields.length){const p=document.createElement('p');p.textContent='ไม่มีคำตอบที่บันทึกก่อนส่งต่อ';block.append(p);}
 for(const [label,value] of fields){
  const line=document.createElement('p'),name=document.createElement('b');
  name.textContent=label;
  line.append(name,' : ',value);block.append(line);
 }
 disclosure.append(block);
 if(files.length){
  const showFiles=()=>{
   if(!disclosure.open)return;
   disclosure.removeEventListener('toggle',showFiles);
   void savedFiles(block,history.source_assignment_id,files,getUrl);
  };
  disclosure.addEventListener('toggle',showFiles);if(disclosure.open)showFiles();
 }
 return disclosure;
}
function incomingContext(a,issue,events,media,getUrl){
 const found=(events||[]).filter(e=>e.details?.kind==='FORWARD_RECEIVED'&&String(e.assignment_id)===String(a.assignment_id)&&String(e.details.issue_id)===String(issue.issue_id));
 if(!found.length)return null;
 const host=document.createElement('section');host.className='phase4-incoming';const h=document.createElement('h3');h.textContent='ข้อมูลจากแผนกที่ส่งต่อ';host.append(h);
 found.forEach((event,index)=>{const d=event.details,section=document.createElement('details');section.className='phase4-incoming-entry';section.open=index===found.length-1;const title=document.createElement('summary');title.textContent=(d.source_department||'แผนกก่อนหน้า')+' → '+a.department_code;section.append(title);const p=document.createElement('p');p.textContent='ส่งต่อโดย: '+(event.actor_name||'ไม่ระบุ')+' · '+new Date(event.created_at).toLocaleString('th-TH',{timeZone:'Asia/Bangkok'});section.append(p);const reason=document.createElement('p');reason.textContent='เหตุผล: '+(d.reason||'ไม่ระบุ');section.append(reason);const exactAuthor=(events||[]).filter(h=>String(h.assignment_id)===String(d.source_assignment_id)&&h.action==='SAVE_DRAFT'&&!h.details?.kind&&String(h.details?.issue_id||'')===String(issue.issue_id)&&Date.parse(h.created_at)<=Date.parse(event.created_at)).at(-1)?.actor_name;const snapshot=buildForwardSnapshot({...event,details:{...d,saved_response:{...d.saved_response,response_author:d.saved_response?.response_author||exactAuthor}}},media,getUrl);if(snapshot){section.append(snapshot);snapshot.open=true;}host.append(section);});
 return host;
}
window.QAWork={mount,flushAll,readSendForward,source,buildForwardSnapshot,incomingContext,notes:()=>data,refresh,message};
})();
