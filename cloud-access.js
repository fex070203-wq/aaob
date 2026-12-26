/* An Archive of Becoming — cloud access layer
 * Public visitors: read published timeline/calendar + explicitly public letters.
 * Owner: email/password Supabase Auth; can edit all content and read private letters.
 */
(() => {
  const cfg = window.ARCHIVE_SUPABASE_CONFIG || {};
  const configured = /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(cfg.url || '') &&
    !!cfg.anonKey && !String(cfg.anonKey).startsWith('YOUR_') &&
    !!cfg.adminEmail && !String(cfg.adminEmail).includes('YOUR_');
  let client = null;
  let isAdmin = false;
  let currentUser = null;
  let privateLetters = [];
  let cloudReady = false;
  let saving = false;

  const $ = id => document.getElementById(id);
  const notify = msg => { if (typeof toast === 'function') toast(msg); };
  const adminEmail = String(cfg.adminEmail || '').trim().toLowerCase();
  const publicLetters = () => (data.letters || []).filter(x => x.visibility === 'public');
  const ownerLetters = () => (data.letters || []).filter(x => x.visibility !== 'public');

  function setAdminUI() {
    document.body.classList.toggle('is-admin', isAdmin);
    $('adminLoginBtn').textContent = isAdmin ? '退出管理' : '管理员登录';
    $('adminLoginBtn').title = isAdmin ? `已登录：${currentUser?.email || ''}` : '管理员邮箱登录';
    $('addEvent').hidden = !isAdmin;
    $('addLetter').hidden = !isAdmin;
    if (!isAdmin) {
      $('letterPaper').classList.remove('open');
      openedLetter = null;
    }
    renderLetters();
  }

  function safeError(err) {
    console.error('[Archive]', err);
    return err?.message || '操作失败，请检查网络和 Supabase 配置。';
  }

  async function loadCloud() {
    if (!client) return;
    const { data: pub, error: pubError } = await client.from('archive_public').select('events,days,public_letters').eq('id', 1).maybeSingle();
    if (pubError) throw pubError;
    if (pub) {
      data.events = Array.isArray(pub.events) ? pub.events : [];
      data.days = pub.days && typeof pub.days === 'object' ? pub.days : {};
      data.letters = Array.isArray(pub.public_letters) ? pub.public_letters.map(x => ({...x, visibility:'public'})) : [];
    } else {
      data.events = structuredClone(defaultData.events);
      data.days = {};
      data.letters = structuredClone(defaultData.letters).map(x => ({...x, visibility:'private'}));
    }
    privateLetters = [];
    if (isAdmin) {
      const { data: priv, error: privError } = await client.from('archive_private').select('letters').eq('id', 1).maybeSingle();
      if (privError) throw privError;
      privateLetters = Array.isArray(priv?.letters) ? priv.letters : [];
      data.letters = [...data.letters, ...privateLetters.map(x => ({...x, visibility:'private'}))];
      // First-time setup: preserve any records already saved in this browser and seed the cloud.
      if (!pub && !priv) {
        const local = (() => { try { return JSON.parse(localStorage.getItem('archive-of-becoming-v1') || 'null'); } catch { return null; } })();
        if (local && (local.events?.length || local.letters?.length || Object.keys(local.days || {}).length)) {
          data.events = local.events || data.events;
          data.days = local.days || {};
          data.letters = (local.letters || []).map(x => ({...x, visibility:'private'}));
          await persistCloud(true);
        } else {
          await persistCloud(true);
        }
      }
    }
    cloudReady = true;
    syncTree();
    renderMonths();
    renderLetters();
  }

  async function persistPhotos() {
    const upload = async value => {
      if (typeof value !== 'string' || !value.startsWith('data:image/')) return value;
      const [meta, body] = value.split(',');
      const mime = (meta.match(/data:(.*?);/) || [])[1] || 'image/jpeg';
      const binary = atob(body);
      const bytes = new Uint8Array(binary.length);
      for (let i=0;i<binary.length;i++) bytes[i] = binary.charCodeAt(i);
      const ext = mime.includes('png') ? 'png' : 'jpg';
      const path = `${currentUser.id}/${Date.now()}-${crypto.randomUUID()}.${ext}`;
      const { error } = await client.storage.from('archive-media').upload(path, new Blob([bytes], {type:mime}), {contentType:mime, upsert:false});
      if (error) throw error;
      return client.storage.from('archive-media').getPublicUrl(path).data.publicUrl;
    };
    for (const ev of data.events) ev.photos = await Promise.all((ev.photos || []).map(upload));
    for (const rec of Object.values(data.days || {})) rec.photos = await Promise.all((rec.photos || []).map(upload));
  }

  async function persistCloud(silent=false) {
    if (!isAdmin || !client || !currentUser) { notify('请先使用管理员邮箱登录。'); return false; }
    if (saving) return false;
    saving = true;
    try {
      await persistPhotos();
      const pubLetters = publicLetters().map(({id,name,kind,content}) => ({id,name,kind,content}));
      const privLetters = ownerLetters().map(({id,name,kind,content}) => ({id,name,kind,content}));
      const pubRow = {id:1, events:data.events, days:data.days, public_letters:pubLetters};
      const privRow = {id:1, letters:privLetters};
      const [a,b] = await Promise.all([
        client.from('archive_public').upsert(pubRow, {onConflict:'id'}),
        client.from('archive_private').upsert(privRow, {onConflict:'id'})
      ]);
      if (a.error) throw a.error;
      if (b.error) throw b.error;
      privateLetters = privLetters;
      try { localStorage.setItem('archive-of-becoming-v1', JSON.stringify({events:data.events,days:data.days,letters:data.letters.map(({password,...x})=>x)})); } catch {}
      if (!silent) notify('已安全保存到云端。');
      return true;
    } catch (err) {
      notify(`云端保存失败：${safeError(err)}`);
      return false;
    } finally { saving = false; }
  }

  // Keep the SVG nodes in sync with the cloud data, including deletions.
  syncTree = function() {
    const ids = new Set((data.events || []).map(ev => String(ev.id)));
    document.querySelectorAll('.tree-node').forEach(node => { if (!ids.has(node.dataset.id)) node.remove(); });
    (data.events || []).forEach((ev,i) => {
      let node = document.querySelector(`.tree-node[data-id="${ev.id}"]`);
      if (!node) {
        node = document.createElementNS('http://www.w3.org/2000/svg','g');
        node.setAttribute('class','tree-node'); node.setAttribute('data-id',ev.id);
        node.setAttribute('transform',`translate(${95+(i*97)%690} ${95+(i*83)%560})`);
        node.innerHTML = '<circle r="5"/><text x="12" y="-12"></text><text class="date" x="12" y="4"></text>';
        node.addEventListener('click',() => openEvent(ev.id));
        $('treeNodes').appendChild(node);
      }
      const texts=node.querySelectorAll('text');
      if(texts[0]) texts[0].textContent=ev.name || '';
      if(texts[1]) texts[1].textContent=ev.date || '';
      const dot=node.querySelector('circle'); if(dot) dot.setAttribute('r',ev.text ? '7' : '5');
    });
  };

  // Replace local-only persistence with authenticated cloud persistence.
  saveData = function() { return persistCloud(false); };

  // Public users can open only published letters. Private letter names/content are never fetched for them.
  renderLetters = function() {
    const grid = $('envelopeGrid');
    grid.innerHTML = '';
    const visible = isAdmin ? (data.letters || []) : publicLetters();
    visible.forEach(l => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'envelope' + (l.visibility === 'private' ? ' private-envelope' : '');
      el.innerHTML = `<div class="env-label"><div class="kind">${escapeHTML(l.kind || 'A LETTER TO REMEMBER')}</div><div class="name">${escapeHTML(l.name)}</div><div class="date">${l.visibility === 'private' ? 'PRIVATE · ONLY YOU' : 'OPEN LETTER · FOR EVERYONE'}</div></div><div class="seal">✧</div>${l.visibility === 'private' ? '<span class="private-tag">PRIVATE</span>' : ''}`;
      el.addEventListener('click', () => openLetter(l.id));
      grid.appendChild(el);
    });
    if (!isAdmin) {
      const note = document.createElement('div');
      note.className = 'private-note';
      note.textContent = '私人信笺已妥善封存。只有档案主人登录后才能查看。';
      grid.appendChild(note);
    } else {
      const add = document.createElement('button');
      add.type = 'button'; add.className = 'envelope add admin-only'; add.innerHTML = '<span>＋</span>';
      add.addEventListener('click', () => editLetter(null));
      grid.appendChild(add);
    }
  };

  function openLetter(id) {
    const l = (data.letters || []).find(x => x.id === id);
    if (!l) return;
    if (l.visibility !== 'public' && !isAdmin) return notify('这封信是私人信笺，只有档案主人可以查看。');
    currentLetter = id; openedLetter = id;
    $('letterTitle').textContent = l.name;
    $('letterBody').textContent = l.content || '';
    $('editOpenedLetter').hidden = !isAdmin;
    const scene = $('openingScene');
    scene.classList.remove('show'); void scene.offsetWidth; scene.classList.add('show');
    $('letterPaper').classList.remove('open');
    setTimeout(() => { scene.classList.remove('show'); $('letterPaper').classList.add('open'); $('letterPaper').scrollIntoView({behavior:'smooth',block:'center'}); }, 1450);
  }

  // Rebind the editor controls to enforce owner-only editing in the interface as well as in RLS.
  openEvent = function(id) {
    currentEvent = id;
    const ev = data.events.find(x => x.id === id);
    $('eventModalTitle').textContent = ev ? (isAdmin ? 'Edit a moment' : 'A moment in time') : 'New branch';
    $('eventName').value = ev?.name || '';
    $('eventDate').value = ev?.date || '';
    $('eventText').value = ev?.text || '';
    eventPhotos = [...(ev?.photos || [])];
    renderPhotos('eventPhotoPreview', eventPhotos);
    ['eventName','eventDate','eventText','eventPhotos'].forEach(k => $(k).disabled = !isAdmin);
    $('deleteEvent').hidden = !isAdmin || !ev;
    $('saveEvent').hidden = !isAdmin;
    showModal('eventModal');
  };

  $('saveEvent').onclick = async () => {
    if (!isAdmin) return notify('只有档案主人可以编辑。');
    const name = $('eventName').value.trim();
    if (!name) return notify('请先填写节点名称');
    let ev = data.events.find(x => x.id === currentEvent);
    if (ev) Object.assign(ev, {name, date:$('eventDate').value, text:$('eventText').value, photos:eventPhotos});
    else data.events.push({id:'custom'+Date.now(),name,date:$('eventDate').value,text:$('eventText').value,photos:eventPhotos});
    if (await persistCloud()) { syncTree(); hideModal('eventModal'); }
  };
  $('deleteEvent').onclick = async () => {
    if (!isAdmin || !currentEvent) return;
    data.events = data.events.filter(x => x.id !== currentEvent);
    if (await persistCloud()) { document.querySelector(`.tree-node[data-id="${currentEvent}"]`)?.remove(); hideModal('eventModal'); }
  };

  editLetter = function(id) {
    if (!isAdmin) return notify('只有档案主人可以编辑信件。');
    currentLetter = id;
    const l = data.letters.find(x => x.id === id);
    $('letterEditHeading').textContent = l ? 'Edit this letter' : 'Create a letter';
    $('letterName').value = l?.name || '';
    $('letterKind').value = l?.kind || '';
    $('letterContent').value = l?.content || '';
    $('letterVisibility').value = l?.visibility || 'private';
    $('deleteLetter').hidden = !l;
    showModal('letterEditModal');
  };
  $('saveLetter').onclick = async () => {
    if (!isAdmin) return notify('只有档案主人可以编辑信件。');
    const name = $('letterName').value.trim();
    if (!name) return notify('请填写信封名称。');
    const l = data.letters.find(x => x.id === currentLetter);
    const obj = {id:l?.id || 'letter'+Date.now(),name,kind:$('letterKind').value,content:$('letterContent').value,visibility:$('letterVisibility').value};
    if (l) Object.assign(l,obj); else data.letters.push(obj);
    if (await persistCloud()) { renderLetters(); hideModal('letterEditModal'); $('letterPaper').classList.remove('open'); }
  };
  $('deleteLetter').onclick = async () => {
    if (!isAdmin || !currentLetter) return;
    data.letters = data.letters.filter(x => x.id !== currentLetter);
    if (await persistCloud()) { renderLetters(); hideModal('letterEditModal'); $('letterPaper').classList.remove('open'); }
  };
  $('addLetter').onclick = () => editLetter(null);
  $('editOpenedLetter').onclick = () => editLetter(openedLetter);
  $('unlockLetter')?.remove();
  $('closeLetter').onclick = () => { $('letterPaper').classList.remove('open'); openedLetter = null; };

  openDay = function(key) {
    currentDay = key;
    const rec = data.days[key] || {};
    $('dayHeading').textContent = key.replaceAll('-','.');
    $('dayText').value = rec.text || '';
    dayPhotos = [...(rec.photos || [])];
    renderPhotos('dayPhotoPreview', dayPhotos);
    $('dayText').readOnly = !isAdmin;
    $('dayPhotos').disabled = !isAdmin;
    $('clearDay').hidden = !isAdmin;
    $('saveDay').hidden = !isAdmin;
    showModal('dayModal');
  };
  $('saveDay').onclick = async () => {
    if (!isAdmin) return notify('只有档案主人可以编辑日历。');
    data.days[currentDay] = {text:$('dayText').value,photos:dayPhotos};
    if (await persistCloud()) { hideModal('dayModal'); renderMonths(); if (activeMonth !== null) showMonth(activeMonth); }
  };
  $('clearDay').onclick = async () => {
    if (!isAdmin) return;
    delete data.days[currentDay];
    if (await persistCloud()) { hideModal('dayModal'); renderMonths(); if (activeMonth !== null) showMonth(activeMonth); }
  };
  $('dayPhotos').onchange = async e => { if (!isAdmin) return; dayPhotos.push(...await compressFiles(e.target.files)); renderPhotos('dayPhotoPreview',dayPhotos); e.target.value=''; };
  $('eventPhotos').onchange = async e => { if (!isAdmin) return; eventPhotos.push(...await compressFiles(e.target.files)); renderPhotos('eventPhotoPreview',eventPhotos); e.target.value=''; };

  renderPhotos = function(id, photos) {
    const el = $(id); el.innerHTML = '';
    photos.forEach((p,i) => {
      const d = document.createElement('div'); d.className='photo-card';
      const img = document.createElement('img'); img.src=p; img.alt='照片预览'; d.appendChild(img);
      if (isAdmin) { const b=document.createElement('button'); b.type='button'; b.textContent='×'; b.setAttribute('aria-label','删除照片'); b.onclick=()=>{photos.splice(i,1);renderPhotos(id,photos);}; d.appendChild(b); }
      el.appendChild(d);
    });
  };

  async function refreshAuth(session) {
    currentUser = session?.user || null;
    isAdmin = !!currentUser && String(currentUser.email || '').toLowerCase() === adminEmail;
    setAdminUI();
    if (currentUser && !isAdmin) {
      await client.auth.signOut();
      currentUser = null; isAdmin = false; setAdminUI();
      $('authError').textContent = '这个账号没有档案管理员权限。';
      return;
    }
    try { await loadCloud(); }
    catch (err) { notify(`读取云端档案失败：${safeError(err)}`); }
  }

  $('adminLoginBtn').onclick = async () => {
    if (isAdmin) {
      await client.auth.signOut();
      notify('已退出管理后台。');
      return;
    }
    $('authError').textContent = '';
    $('adminEmail').value = adminEmail || '';
    showModal('authModal');
  };
  $('signInBtn').onclick = async () => {
    if (!client) return $('authError').textContent = '请先填写 Supabase 项目配置。';
    const email = $('adminEmail').value.trim();
    const password = $('adminPassword').value;
    if (!email || !password) return $('authError').textContent = '请输入邮箱和密码。';
    $('signInBtn').disabled = true;
    const {data:result,error} = await client.auth.signInWithPassword({email,password});
    $('signInBtn').disabled = false;
    if (error) return $('authError').textContent = error.message;
    if (email.toLowerCase() !== adminEmail) {
      await client.auth.signOut();
      return $('authError').textContent = '该邮箱不是此档案指定的管理员邮箱。';
    }
    hideModal('authModal'); $('adminPassword').value='';
    await refreshAuth(result.session);
    notify('欢迎回来，档案主人。');
  };

  async function init() {
    if (!configured || !window.supabase?.createClient) {
      $('adminLoginBtn').title = '请先配置 supabase-config.js';
      $('adminLoginBtn').onclick = () => { $('authError').textContent='请先编辑 supabase-config.js，填入项目 URL、anon key 和管理员邮箱。'; showModal('authModal'); };
      setAdminUI();
      return;
    }
    client = window.supabase.createClient(cfg.url, cfg.anonKey, {auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
    const {data:sessionData} = await client.auth.getSession();
    await refreshAuth(sessionData.session);
    client.auth.onAuthStateChange((_event, session) => { refreshAuth(session); });
  }

  // Fail closed: buttons are hidden until an authenticated owner session is confirmed.
  setAdminUI();
  init();
})();
