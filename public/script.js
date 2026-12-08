(() => {
  const START = new Date(2026, 11, 14);
  const WEEKS = Array.from({length:4}, (_,i) => {
    const start = new Date(START); start.setDate(start.getDate()+7*i);
    const end = new Date(start); end.setDate(end.getDate()+6);
    return {number:i+1,start,end};
  });
  const $ = id => document.getElementById(id);
  let data = blankData(), editing = false;
  const today = new Date(); today.setHours(0,0,0,0);
  let activeWeek = Math.max(0, Math.min(3, Math.floor((today-START)/604800000)));
  if (today < START) activeWeek = 0;

  function blankWeek(){ return {topics:[],problems:[],resources:[]}; }
  function blankData(){ return Array.from({length:4},blankWeek); }
  async function api(method,url,body){
    const res=await fetch(url,{method,credentials:'same-origin',headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined});
    let json=null; try{json=await res.json();}catch{}
    if(!res.ok){const err=new Error((json&&json.error)||'Request failed');err.status=res.status;throw err;}
    return json;
  }
  async function refresh(){
    try{data=await api('GET','/api/weeks');}catch(e){console.error(e);}
    renderItems();
  }
  function handleWriteError(e){
    if(e.status===401){setEditing(false);openModal();$('loginError').textContent='Session expired. Log in again.';return;}
    const note=$('editNote'),old=note.innerHTML;
    note.innerHTML='<span>⚠</span> '+esc(e.message);
    setTimeout(()=>{note.innerHTML=old;},4000);
  }
  function esc(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
  function safeUrl(s){try{const u=new URL(s);return ['http:','https:'].includes(u.protocol)?u.href:null;}catch{return null;}}
  function dateShort(d){return d.toLocaleDateString('en-GB',{day:'2-digit',month:'short'}).toUpperCase();}
  function dateLong(d){return d.toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'}).toUpperCase();}
  function weekStatus(i){
    const start=WEEKS[i].start,end=new Date(WEEKS[i].end);end.setHours(23,59,59,999);
    if(today<start)return 'UP NEXT';
    if(today<=end)return 'IN PROGRESS';
    return 'COMPLETED';
  }
  function renderTimeline(){
    $('timeline').innerHTML=WEEKS.map((w,i)=>{
      const status=weekStatus(i), selected=i===activeWeek;
      return `<button class="week-node ${selected?'selected':''} ${status==='COMPLETED'?'done':''}" data-week="${i}">
        <span class="node-top"><span class="node-dot"></span><b class="node-number">0${i+1}</b></span>
        <span class="node-week">WEEK 0${i+1}</span><span class="node-dates">${dateShort(w.start)} — ${dateShort(w.end)}</span>
        <span class="node-state">${status}</span></button>`;
    }).join('');
    document.querySelectorAll('.week-node').forEach(b=>b.addEventListener('click',()=>selectWeek(+b.dataset.week)));
  }
  function renderItems(){
    const w=data[activeWeek];
    $('topicsList').innerHTML=w.topics.map(t=>`<li>${esc(t.title)}${editing?`<button class="delete" data-id="${t.id}" aria-label="Delete topic">×</button>`:''}</li>`).join('');
    $('problemsList').innerHTML=w.problems.map(p=>`<div class="link-row"><a href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">${esc(p.title)}</a><span><a class="open-link" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">OPEN ↗</a>${editing?` <button class="delete" data-id="${p.id}" aria-label="Delete problem">×</button>`:''}</span></div>`).join('');
    $('resourcesList').innerHTML=w.resources.map(r=>`<div class="resource-link"><a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.title)}</a>${editing?`<button class="delete" data-id="${r.id}" aria-label="Delete resource">×</button>`:''}</div>`).join('');
    $('topicsEmpty').classList.toggle('has-items',w.topics.length>0);
    $('problemsEmpty').classList.toggle('has-items',w.problems.length>0);
    $('resourcesEmpty').classList.toggle('has-items',w.resources.length>0);
    document.querySelectorAll('.delete').forEach(b=>b.addEventListener('click',async()=>{
      try{await api('DELETE','/api/items/'+b.dataset.id);await refresh();}catch(e){handleWriteError(e);}
    }));
  }
  function renderWeek(){
    const w=WEEKS[activeWeek],status=weekStatus(activeWeek);
    $('weekEyebrow').textContent=`// WEEK 0${activeWeek+1} · ${dateShort(w.start)}—${dateShort(w.end)}`;
    $('weekTitle').innerHTML=`WEEK <em>0${activeWeek+1}</em>`;
    $('weekCounter').textContent=`0${activeWeek+1} / 04`;
    $('weekDates').textContent=`${dateLong(w.start)} — ${dateLong(w.end)}`;
    $('weekStatus').textContent=status;
    $('prevWeek').disabled=activeWeek===0;$('nextWeek').disabled=activeWeek===3;
    renderTimeline();renderItems();
  }
  function selectWeek(i){activeWeek=i;renderWeek();}
  function addForm(formId,kind,titleId,urlId){
    $(formId).addEventListener('submit',async e=>{
      e.preventDefault();if(!editing)return;
      const title=$(titleId).value.trim(),url=safeUrl($(urlId).value.trim());
      if(!title||!url){$(urlId).setCustomValidity('Enter a valid http(s) URL');$(urlId).reportValidity();return;}
      $(urlId).setCustomValidity('');
      try{await api('POST','/api/items',{week:activeWeek,kind,title,url});$(formId).reset();await refresh();}catch(err){handleWriteError(err);}
    });
  }
  $('topicForm').addEventListener('submit',async e=>{
    e.preventDefault();if(!editing)return;const value=$('topicInput').value.trim();if(!value)return;
    try{await api('POST','/api/items',{week:activeWeek,kind:'topics',title:value});$('topicForm').reset();await refresh();}catch(err){handleWriteError(err);}
  });
  addForm('problemForm','problems','problemTitle','problemUrl');
  addForm('resourceForm','resources','resourceTitle','resourceUrl');
  $('prevWeek').addEventListener('click',()=>selectWeek(Math.max(0,activeWeek-1)));
  $('nextWeek').addEventListener('click',()=>selectWeek(Math.min(3,activeWeek+1)));
  function setEditing(value){
    editing=value;document.body.classList.toggle('editing',editing);
    $('editButtonText').textContent=editing?'LOG OUT':'MEMBER LOGIN';
    $('editButton').querySelector('.edit-dot').style.background=editing?'#8ca9bd':'#b97576';
    $('editNote').style.display=editing?'block':'none';renderItems();
  }
  function openModal(){$('loginModal').hidden=false;$('username').focus();}
  function closeModal(){$('loginModal').hidden=true;$('loginError').textContent='';}
  $('editButton').addEventListener('click',async()=>{if(editing){try{await api('POST','/api/logout');}catch{}setEditing(false);}else openModal();});
  $('closeModal').addEventListener('click',closeModal);
  $('loginModal').addEventListener('click',e=>{if(e.target===$('loginModal'))closeModal();});
  $('loginForm').addEventListener('submit',async e=>{
    e.preventDefault();
    try{
      await api('POST','/api/login',{username:$('username').value,password:$('password').value});
      closeModal();$('loginForm').reset();setEditing(true);
    }catch(err){
      $('loginError').textContent=err.status===401?'Incorrect username or password. Try again.':err.message;
    }
  });
  // Small, CSS-animated snowfall; no external script or canvas required.
  const snow=$('snow');
  for(let i=0;i<34;i++){
    const f=document.createElement('i');f.className='flake';
    f.style.left=(Math.random()*100)+'%';f.style.animationDuration=(9+Math.random()*17)+'s';
    f.style.animationDelay=(-Math.random()*24)+'s';f.style.opacity=(.18+Math.random()*.45);
    f.style.transform=`scale(${.55+Math.random()*1.3})`;snow.appendChild(f);
  }
  renderWeek();
  (async()=>{
    await refresh();
    try{const me=await api('GET','/api/me');if(me.authenticated)setEditing(true);}catch{}
  })();
})();