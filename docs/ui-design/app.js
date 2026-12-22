const variant=document.body.className, A=variant==='A', B=variant==='B'
const root=document.querySelector('#app')
const icons=['M3 4h18v16H3z M7 8h6 M10 12h8 M6 16h5','M3 19h18V9l-6 3V8l-6 3V4H3z M7 16h2m4 0h3','M3 5h18v16H3z M3 10h18 M8 3v4m8-4v4','M3 7l9-4 9 4v10l-9 4-9-4z M3 7l9 5 9-5 M12 12v9','M12 3L2 8l10 5 10-5z M2 12l10 5 10-5 M2 16l10 5 10-5','M9 5H4v16h16V5h-5 M9 3h6v4H9z M8 14l3 3 5-6','M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M4 21a8 7 0 0 1 16 0']
const icon=i=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+icons[i]+'"/></svg>'
const pages=['計画','設備','稼働日','金型','BOM','実績','利用者']
const btn=(label,action,c='')=>`<button class="${c}" data-act="${action}">${label}</button>`
const escapeText=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;')
const pad=n=>String(n).padStart(2,'0')
let d, page=0, expanded=A, machine=false, filter='', query='', zoom=48, offset=0, selected=1, mold, panel='', draft=[], openRows=new Set(), notice='', day=22
const job=id=>d.tasks.find(t=>t.id==id)
const product=id=>d.molds.find(m=>m.id===id)
const group=id=>d.tasks.filter(t=>t.mold===id)
const clock=h=>pad(Math.floor(h)%24)+':'+pad(Math.round(h*60)%60)
const date=h=>'12/'+(22+Math.floor(h/24))
const stamp=h=>date(h)+' '+clock(h)
const range=t=>clock(t.start)+' – '+clock(t.end)
const finish=m=>Math.max(...group(m.id).map(t=>t.actual?.end??t.end))
const risk=m=>finish(m)>m.due
const status=t=>t.actual?.end?'完了':t.actual?'加工中':t.flag==='保留'?'保留':'未着手'
const late=t=>!t.actual&&t.start<d.now||status(t)==='加工中'&&t.end<d.now
const code=t=>draft.some(x=>x.id===t.id)?'変更中':late(t)?'遅延':t.flag||status(t)
const marks={'遅延':'!','完了':'✓','未着手':'○','加工中':'▶','保留':'Ⅱ','固定予定':'◆','変更中':'✎'}
const badge=s=>`<span class="tag" data-state="${s}">${marks[s]||''} ${s}</span>`
const today=t=>t.start<24&&t.end>0
const free=k=>!d.tasks.some(t=>t.machine===k&&t.actual&&!t.actual.end)
const matches=t=>[t.mold,product(t.mold).name,product(t.mold).customer,t.machine,t.part,t.process,t.worker].join(' ').toLowerCase().includes(query.toLowerCase())
function visible(t){
 return matches(t)&&(!filter||filter==='本日'&&today(t)||filter==='遅延'&&late(t)||filter==='納期注意'&&risk(product(t.mold))||filter==='空き'&&free(t.machine)||status(t)===filter&&today(t))
}
function summary(){
 let list=[['本日',d.tasks.filter(today).length],...['加工中','未着手','完了'].map(s=>[s,d.tasks.filter(t=>today(t)&&status(t)===s).length]),['遅延',d.tasks.filter(late).length],['納期注意',d.molds.filter(risk).length],['空き',d.machines.filter(free).length]]
 return '<section class="summary">'+list.map(([s,n],i)=>btn(`<span>${['本日の予定','加工中','未着手','完了','開始・終了遅れ','納期注意','記録上の空き'][i]}</span><strong>${n}</strong>${i===6?'台':i===5?'型':'件'}`,'filter:'+s,(filter===s?'active ':'')+(i===4||i===5?'alert':''))).join('')+'</section>'
}
function search(){
 return `<input type="search" id="search" placeholder="金型・部品・取引先・設備" aria-label="検索" value="${escapeText(query)}">`
}
function lane(ts,m){
 let ticks='', bars=''
 for(let i=0;i<zoom;i++){
 let h=i+offset
 ticks+=`<i class="${h%24<8||h%24>=17?'night':h%24===12?'break':''}" style="left:${i*100/zoom}%;width:${100/zoom}%"></i>`
 }
 for(let original of ts){
 let t=draft.find(x=>x.id===original.id)||original
 let l=Math.max(offset,t.start),r=Math.min(offset+zoom,t.end)
 let info=t.mold+' '+product(t.mold).name+' ｜ '+t.part+' '+t.process+' ｜ '+t.machine+' '+range(t)+' ｜ '+code(t)+' '+t.worker
 let label=machine?t.mold.slice(-4)+' '+t.part:t.process
 let width=(r-l)*(document.body.clientWidth-(B?500:A?600:480))/zoom
 if(width<94)label=machine?t.part:({'MC加工':'MC','ワイヤー':'W','トライ':'試'}[label]||label)
 if(width<54)label=''
 if(r>l)bars+=`<button class="bar" data-state="${code(t)}" draggable="${!t.actual&&!t.flag}" title="${info}" aria-label="${info}" data-act="job:${t.id}" style="left:${(l-offset)*100/zoom}%;width:${(r-l)*100/zoom}%">${marks[code(t)]} ${label}</button>`
 if(t.actual)bars+=`<b class="actual" title="実績 ${range({...t.actual,end:t.actual.end||d.now})}" style="left:${(t.actual.start-offset)*100/zoom}%;width:${((t.actual.end||d.now)-t.actual.start)*100/zoom}%"></b>`
 }
 return '<div class="lane">'+ticks+bars+(m?`<em title="納期 ${stamp(m.due)}" style="left:${(m.due-offset)*100/zoom}%">⚑</em>`:'')+'</div>'
}
function detailRow(t){
 return `<div class="row child"><button class="left" data-act="job:${t.id}"><b>${B?t.mold+' ':''}${t.part}${t.part===t.process?'':'　'+t.process}</b><span>${t.machine}</span>${badge(code(t))}${B?'<span>'+range(t)+'</span>':''}</button>${lane([t])}</div>`
}
function gantt(){
 let shown=d.tasks.filter(visible),rows='',ticks='',days=''
 const step=zoom===48?3:zoom===24?2:1
 for(let i=0;i<zoom;i+=step)ticks+='<span>'+pad((offset+i)%24)+'</span>'
 for(let i=0;i<zoom;i+=24)days+='<b>'+date(offset+i)+'（'+ '火水木金土日月'[Math.floor((offset+i)/24)%7]+'）</b>'
 if(machine){
 for(let k of d.machines){
 let ts=shown.filter(t=>t.machine===k).sort((a,b)=>a.start-b.start)
 if(!ts.length)continue
 let next=ts.find(t=>t.start>=d.now)
 let load=ts.filter(today).reduce((n,t)=>n+t.end-t.start,0)
 rows+=`<div class="row"><button class="left" data-act="equip:${k}"><b>${k}</b><span>${free(k)?'空き':'加工中'} ・ ${load}h</span><small>${next?'次 '+stamp(next.start):'次なし'}</small></button>${lane(ts)}</div>`
 if(openRows.has(k)) rows+=ts.map(detailRow).join('')
 }
 }else for(let m of d.molds){
 let ts=shown.filter(t=>t.mold===m.id),all=group(m.id)
 if(!ts.length)continue
 let n=all.filter(t=>status(t)==='完了').length,opened=openRows.has(m.id)
 rows+=`<div class="row parent"><button class="left" data-act="fold:${m.id}" aria-expanded="${opened||B}"><b>${opened||B?'▾':'▸'} ${m.name}<small>${m.id}　${all[0].part}</small></b><span class="progress">${n} / ${all.length} 工程<meter min="0" max="${all.length}" value="${n}"></meter></span><span class="${risk(m)?'alert':''}">${risk(m)?'! ':''}${stamp(m.due)}<small>${risk(m)?'超過 '+(finish(m)-m.due)+'h':lateAny(all)?'開始遅れ':'残 '+(m.due-finish(m))+'h'}</small></span></button>${lane(ts,m)}</div>`
 if(opened||B)rows+=ts.map(detailRow).join('')
 }
 let position=(d.now-offset)*100/zoom
 return `<div class="board"><div class="sheet"><div class="row axis"><div class="left">${machine?'<b>設備</b><span>状態・本日予定</span>次の開始':'<b>金型名 / 番号</b><span>完了数</span>納期 / 余裕'}</div><div class="scale"><div>${days}</div><div>${ticks}</div>${position>=0&&position<=100?'<strong style="left:'+position+'%">11:30</strong>':''}</div></div>${rows||'<p>該当する工程がありません。条件を解除してください。</p>'}${position>=0&&position<=100?'<div class="now" style="left:calc(var(--left) + (100% - var(--left)) * '+position/100+')"></div>':''}</div></div>`
}
const lateAny=ts=>ts.some(late)
function plan(){
 let t=job(selected)
 return summary()+`<div class="tools"><div class="seg">${btn('金型別','mold',machine?'':'active')+btn('機械別','machine',machine?'active':'')}</div>${(offset>0?btn('‹','prev'):'')}${btn(date(offset)+' 〜 '+date(offset+zoom-1),'today')}${(offset+zoom<48?btn('›','next'):'')}<div class="seg">${[12,24,48].map((z,i)=>btn(['12時間','1日','2日'][i],'zoom:'+z,z===zoom?'active':'')).join('')}</div>${search()}${btn(filter?filter+' ×':'解除','reset')}<div class="spacer"></div>${!B?btn((machine?d.machines:d.molds.map(x=>x.id)).every(x=>openRows.has(x))?'全収納':'全展開','all'):''}</div>
 ${draft.length?'<div class="pending">✎ 未保存 '+draft.length+' 工程　'+btn('破棄','cancel')+btn('変更を確認','review','primary')+'</div>':''}
 ${gantt()}
 ${B?'<div class="dock">'+t.mold+'　'+t.part+'　'+t.process+'　'+t.machine+'　'+stamp(t.start)+' 〜 '+clock(t.end)+'　'+btn('工程詳細 ↵','job:'+selected)+'　↑ ↓ で工程を選択</div>':''}
 <footer>${Object.keys(marks).map(badge).join('')}<span>━ 実績　⚑ 納期　▧ 時間外</span></footer>`
}
const table=(heads,rows)=>'<table><thead><tr>'+heads.split(' ').map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table>'
const options=(list,val)=>list.map(x=>'<option '+(x===val?'selected':'')+'>'+x+'</option>').join('')
function content(){
 let m=product(mold),ts=group(mold),t=job(selected)
 let pick='<select aria-label="対象金型" id="pick">'+d.molds.map(x=>'<option value="'+x.id+'" '+(x.id===mold?'selected':'')+'>'+x.id+'　'+x.name+'</option>').join('')+'</select>'
 if(page===1)return table('設備 対応工程 現在 本日予定(h) 次の開始 操作',d.machines.map(k=>{
 let list=d.tasks.filter(x=>x.machine===k).sort((a,b)=>a.start-b.start)
 return [k,list[0].process,free(k)?'空き':badge('加工中'),list.filter(today).reduce((a,b)=>a+b.end-b.start,0),list.find(x=>x.start>d.now)?stamp(list.find(x=>x.start>d.now).start):'—',btn('予定を見る','show:'+k)+btn('編集','settings:'+k)]
 }))
 if(page===2)return `<div class="split"><article><h2>2026年 12月</h2><div class="month">${[...'月火水木金土日'].map(x=>'<b>'+x+'</b>').join('')}<span></span>${Array.from({length:31},(_,i)=>btn(i+1,'day:'+(i+1),day===i+1?'active':i%7>=4&&i%7<6?'weekend':'')).join('')}</div></article><article><h2>12月${day}日</h2><label>勤務区分<select>${options(['通常勤務','休日'],[5,6].includes((day)%7)?'休日':'通常勤務')}</select></label><label>勤務時間<input value="08:00 – 17:00"></label><label>休憩<input value="12:00 – 13:00"></label><label><input type="checkbox"> 夜間稼働を許可</label><p>Excel 月別取込</p><input type="file" accept=".xlsx"></article></div>`
 if(page===3)return '<div class="tools">'+search()+'</div><div class="split">'+table('金型 取引先 納期 工程完了',d.molds.filter(x=>group(x.id).some(matches)).map(x=>[btn(x.id+'　'+x.name,'pick:'+x.id,x===m?'active':''),x.customer,stamp(x.due)+(risk(x)?' ⚠':''),group(x.id).filter(y=>status(y)==='完了').length+' / '+group(x.id).length]))+`<article><small>${m.id}　${m.customer}</small><h2>${m.name}</h2>納期　${stamp(m.due)}<p>最終予定　${stamp(finish(m))}</p>${ts.map(x=>'<p>'+badge(code(x))+'　'+x.part+'　'+x.process+'　'+x.machine+'</p>').join('')}${btn('BOMを開く','page:4')+btn('計画へ','show:'+m.id,'primary')}</article></div>`
 if(page===4)return '<div class="tools">'+pick+'</div><div class="split">'+table('部品 寸法(mm) 数量 必要工程 操作',[...new Set(ts.map(x=>x.part))].filter(p=>!['型組','トライ'].includes(p)).map(p=>{
 let items=ts.filter(x=>x.part===p)
 return [p,items[0].size,items[0].qty,items.map(x=>x.process).join(' → '),btn('編集','edit:'+items[0].id)]
 }))+`<article><h2>プレート一括登録</h2>${['PB','PP','SB','SP','DB1','DP'].map(p=>'<label><input type="checkbox" '+(ts.some(x=>x.part===p)?'disabled':'')+'> '+p+(ts.some(x=>x.part===p)?'　登録済み':'')+'</label>').join('')}<label>共通寸法（mm）<input value="${ts[0].size}"></label><label>数量<input type="number" min="1" value="1"></label>${btn('必要工程を選ぶ','stages','primary')}</article>`
 if(page===5)return '<div class="tools">'+search()+'　'+btn('本日','worktoday',filter?'active':'')+btn('全件','reset')+'</div><div class="split">'+table('対象工程 設備 予定 状態',d.tasks.filter(x=>matches(x)&&(!filter||today(x))).map(x=>[btn(x.mold+'　'+x.part+' '+x.process,'work:'+x.id,x===t?'active':''),x.machine,date(x.start)+' '+range(x),badge(code(x))]))+`<article><h2>${t.mold}　${t.part} / ${t.process}</h2><p>${product(t.mold).name}　${t.machine}　指示数 ${t.qty}</p><form id="record"><label>実作業者<select name="worker">${options(d.workers,t.worker)}</select></label>${['開始','終了'].map((s,i)=>{let h=i?t.actual?.end??d.now:t.actual?.start??t.start;return '<label>'+s+'日時<input required type="datetime-local" name="'+(i?'end':'start')+'" value="2026-12-'+(22+Math.floor(h/24))+'T'+clock(h)+'"></label>'}).join('')}<label>完了数量<input required type="number" name="qty" min="1" max="${t.qty}" value="${t.qty}"></label><p id="duration"></p><details><summary>修正理由・履歴</summary><input name="reason" placeholder="修正理由（任意）"><p>${t.actual?.end?range(t.actual)+' '+t.worker+' '+t.actual.qty+'個':'完了記録なし'}</p></details><button class="primary">${t.actual?.end?'実績を修正':'完了を登録'}</button></form></article></div>`
 return table('氏名 権限 状態',d.workers.map((x,i)=>[x,i?'工程担当者':'管理者','有効']))
}
function drawer(){
 let t=job(selected),m=product(t.mold)
 let inner={
 job:`<h2>${t.part} ｜ ${t.process}</h2>${badge(code(t))}<h3>${m.id}　${m.name}</h3>${m.customer}　納期 ${stamp(m.due)}<hr>設備　${t.machine}　／　${t.worker}<p>予定　${stamp(t.start)} – ${clock(t.end)}</p><p>実績　${t.actual?stamp(t.actual.start)+' – '+(t.actual.end?clock(t.actual.end):'作業中'):'未登録'}</p><p>指示数　${t.qty} 個</p>${btn('実績入力','work:'+t.id,'primary')+btn('金型詳細','detail')}<hr>${t.actual||t.flag?'実績あり・固定・保留の工程はこの試作では移動不可':btn('開始を1時間遅らせる','shift')}<h3>同じ金型の予定</h3>${group(t.mold).map(x=>'<p>'+stamp(x.start)+'　'+x.process+'　'+badge(code(x))+'</p>').join('')}`,
 review:'<h2>日程変更の確認</h2>'+draft.map(x=>'<article>'+x.mold+'　'+x.process+'　'+x.machine+'<p>'+stamp(job(x.id).start)+' → '+stamp(x.start)+'</p>終了 '+clock(job(x.id).end)+' → '+clock(x.end)+(x.end>product(x.mold).due?'　⚠ 納期超過':'')+'</article>').join('')+btn('破棄','cancel')+btn('確定する','save','primary'),
 stages:'<h2>必要工程</h2>'+['MC加工','研磨','放電','ワイヤー'].map(x=>'<label><input type="checkbox"> '+x+'</label>').join('')+'<p>次に今回予定化する工程・ロットを指定</p>',
 edit:'<h2>部品を編集</h2><label>名称<input value="'+t.part+'"></label><label>寸法（mm）<input value="'+t.size+'"></label><label>数量<input type="number" min="1" value="'+t.qty+'"></label>'+btn('必要工程','stages'),
 settings:'<h2>設備設定</h2><label>設備名<input value="'+t.machine+'"></label><label>工程<input value="'+t.process+'"></label><label><input type="checkbox"> 使用停止</label><p>停止前に未着手予定を確認</p>'+btn('予定を確認','show:'+t.machine),
 add:'<h2>予定を追加</h2>'+btn('BOMから予定を追加','page:4')+'<p>その他の入口（設計例）</p><article>名称のみ／飛び込み／固定予定<hr>型組・トライ<hr>ワイヤー修理加工</article>'
 }[panel]
 return inner?'<aside aria-label="詳細">'+btn('閉じる ×','close')+inner+'</aside>':''
}
function render(){
 let old=document.querySelector('.board'),y=old?.scrollTop||0,x=old?.scrollLeft||0
 root.innerHTML=`<nav class="${expanded?'wide':''}"><div class="logo"><i></i>${expanded||B?'KPLAN':'KP'}</div>${!A&&!B?btn(expanded?'‹ 縮小':'☰','nav'):''}${pages.map((s,i)=>btn(icon(i)+s,'page:'+i,page===i?'active':'')).join('')}<small>案 ${variant}</small></nav><main><header><h1>${['生産計画','設備管理','稼働日管理','金型一覧','BOM・部品','今日の作業','利用者'][page]}</h1><span>2026年12月22日（火）　11:30</span><div class="spacer"></div><small>試作 ${variant}　／　架空データ</small>${page===0?btn('＋ 予定を追加','add','primary'):btn('計画へ戻る','page:0')}</header>${notice?'<div role="status">'+notice+btn('×','dismiss')+'</div>':''}${page?'<div class="content">'+content()+'</div>':plan()}</main>${drawer()}`
 let board=document.querySelector('.board')
 if(board)board.scrollTo(x,y)
 if(page===5)duration()
}
function duration(){
 let f=new FormData(document.querySelector('#record'))
 const hour=k=>(Date.parse(f.get(k)+'Z')-Date.parse(d.date+'T00:00Z'))/3600000
 let start=hour('start'),end=hour('end'),rest=0
 for(let h=12;h<48;h+=24)rest+=Math.max(0,Math.min(h+1,end)-Math.max(h,start))
 let ok=start>=0&&end>start&&end<=d.now&&end-start>rest
 document.querySelector('#duration').textContent=ok?'休憩 '+Math.round(rest*60)+'分控除　実働 '+Math.round((end-start-rest)*60)+'分':'当日11:30までで開始・終了を確認してください'
 return ok?{start,end,qty:Number(f.get('qty')),worker:f.get('worker')}:null
}
root.onsubmit=e=>{
 e.preventDefault()
 let a=duration()
 if(!a)return
 let t=job(selected)
 if(a.qty!==t.qty){document.querySelector('#duration').textContent='この試作では全数完了のみ登録できます';return}
 if(draft.length){notice='計画の変更を確定または破棄してから登録してください';render();return}
 t.actual=a;t.worker=a.worker
 notice=t.mold+' '+t.part+'　実績を反映しました（試作内のみ）'
 render()
}
function move(id,delta){
 let t=job(id)
 if(!delta||t.actual||t.flag||draft.length)return
 let changes=[],end=-1
 for(let j of group(t.mold).slice(group(t.mold).indexOf(t))){
 let shift=j===t?delta:Math.max(0,end-j.start)
 if(!shift)break
 let n={...j,start:j.start+shift,end:j.end+shift}
 if(j.flag||j.actual||n.start<d.now||n.end>48||group(t.mold).some(p=>p.start<t.start&&p.end>n.start)||d.tasks.some(p=>p.id!==j.id&&p.machine===j.machine&&p.start<n.end&&p.end>n.start)){
 notice='移動できません。現在時刻・先行工程・固定・設備重複・表示範囲を確認してください。';panel='';render();return
 }
 changes.push(n);end=n.end
 }
 draft=changes;panel='review';render()
}
root.onclick=e=>{
 let a=e.target.closest('[data-act]')?.dataset.act
 if(!a)return
 let [k,v]=a.split(':'),n=Number(v)
 notice='';panel=''
 switch(k){
 case 'nav':expanded=!expanded;break
 case 'page':page=n;query=filter='';break
 case 'mold':machine=false;if(filter==='空き')filter='';break
 case 'machine':machine=true;break
 case 'filter':filter=filter===v?'':v;machine=filter==='空き';query='';break
 case 'prev':offset=Math.max(0,offset-zoom);break
 case 'next':offset=Math.min(48-zoom,offset+zoom);break
 case 'today':offset=0;break
 case 'zoom':zoom=n;offset=n===12?6:0;break
 case 'reset':filter=query='';break
 case 'fold':case 'equip':if(B&&k==='fold'){mold=v;page=3;break} if(openRows.has(v))openRows.delete(v);else openRows.add(v);break
 case 'all':openRows=new Set((machine?d.machines:d.molds.map(x=>x.id)).every(x=>openRows.has(x))?[]:[...d.machines,...d.molds.map(x=>x.id)]);break
 case 'job':case 'edit':selected=n;panel=k;break
 case 'settings':selected=d.tasks.find(t=>t.machine===v).id;panel=k;break
 case 'add':case 'review':case 'stages':panel=k;break
 case 'pick':mold=v;break
 case 'detail':mold=job(selected).mold;page=3;query='';break
 case 'show':page=0;query=v;filter='';machine=d.machines.includes(v);break
 case 'day':day=n;break
 case 'work':selected=n;if(page!==5)query=filter='';page=5;break
 case 'worktoday':filter='本日';break
 case 'shift':if(draft.length){panel='review';break}move(selected,1);return
 case 'save':draft.forEach(x=>Object.assign(job(x.id),x));notice='日程を確定しました（試作内のみ）'
 case 'cancel':draft=[];break
 }
 render()
}
root.onchange=e=>{if(e.target.id==='pick'){mold=e.target.value;render()}}
root.oninput=e=>{
 if(e.target.id==='search'&&!e.isComposing){query=e.target.value;let cursor=e.target.selectionStart;render();let input=document.querySelector('#search');input.focus();input.setSelectionRange(cursor,cursor)}
 else if(e.target.form?.id==='record')duration()
}
document.onkeydown=e=>{
 if(e.key==='Escape'&&panel){panel='';render();return}
 if(!B||page||panel||e.target!==document.body)return
 if(e.key==='Enter')panel='job'
 else if(['ArrowDown','ArrowUp'].includes(e.key))selected=Math.min(d.tasks.length,Math.max(1,selected+(e.key==='ArrowDown'?1:-1)))
 else return
 e.preventDefault();render();document.querySelector('.child [data-act="job:'+selected+'"]')?.scrollIntoView({block:'nearest'})
}
let drag
root.ondragstart=e=>{if(e.target.matches('.bar'))drag=[Number(e.target.dataset.act.split(':')[1]),e.clientX,e.target.parentElement.clientWidth]}
root.ondragover=e=>{if(drag)e.preventDefault()}
root.ondrop=e=>{if(drag){e.preventDefault();move(drag[0],Math.round((e.clientX-drag[1])*zoom*2/drag[2])/2);drag=null}}
root.ondragend=()=>drag=null
async function start(){
 d=location.protocol==='file:'?window.sample:await (await fetch('../sample-data.json')).json()
 mold=d.molds[0].id
 if(A)openRows.add(mold)
 render()
}
start()
