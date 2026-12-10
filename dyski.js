// ===== Forms: the one switch =====
// live: false makes every form show "Test only" and send nothing.
// liveEvents: residencies whose booking and grant forms really send. A residency must be Active in the dashboard CONFIG first.
const DYSKI_FORMS = {
  live: true,
  router: 'https://script.google.com/macros/s/AKfycbxP5o9crXw8zhKPzKrnHNs-j2BV1Df0eq2g6sfv8fTKwges_7gXE7xClD58jgmkev6c/exec',
  liveEvents: ['SOUNDING_GROUND', 'SOUND_MAPS_2027'],
  // the separate Dyski contact script (paste its web app address here); empty uses the bookings router
  // the Kit form every mailing list sign up goes to (form "dyski.co sign up": no confirmation email, no Kit branding)
  kit: 'https://app.kit.com/forms/10312635/subscriptions',
  contact: 'https://script.google.com/macros/s/AKfycbypXsRAbvBdLrs7sZtnDv37Qt5nL7MsLbTUSl7Q7i5DgP2DbDqLkl1iWCjEuw0uqzCu/exec',
  thanks: {
    booking: "Thank you. Your booking request has been sent. We'll be in touch with payment details.",
    grant: "Thank you. Your application has been sent. We'll be in touch once applications close.",
    contact: "Thank you. Your message has been sent. We'll reply soon.",
    subscribe: 'Thank you.'
  }
};
function dyskiSend(fd){
  // Spam trap: the hidden box is named dyski_hp because browsers autofill a box called company and real people were being dropped. The router still checks company, so pass it on under that name.
  if(fd.has('dyski_hp')){const hp=fd.get('dyski_hp');fd.delete('dyski_hp');fd.set('company',hp||'')}
  const to=(fd.get('formType')==='contact'&&DYSKI_FORMS.contact)?DYSKI_FORMS.contact:DYSKI_FORMS.router;
  return fetch(to,{method:'POST',body:fd,mode:'no-cors'}).catch(()=>{});
}
function dyskiPage(){const m=document.querySelector('meta[name=dyski-page]');return (m&&m.content)||document.title.replace(/\s*·\s*Dyski$/,'')||location.pathname}
function dyskiDone(f,text){
  const m=f.querySelector('.done');
  [...f.children].forEach(c=>{if(c===m||c.classList.contains('hp')||c.type==='hidden')return;if(c.matches('label,button,input,textarea,select')||c.querySelector('input:not([type=hidden]),textarea,select,button'))c.hidden=true});
  if(m){m.textContent=text;m.hidden=false;m.setAttribute('role','status')}
}
function dyskiForms(){
  document.querySelectorAll('form.inert').forEach(f=>{
    const kind=f.dataset.kind==='grants'?'grant':f.dataset.kind;
    const ev=(f.querySelector('[name=eventId]')||{}).value||'';
    const live=DYSKI_FORMS.live&&(((kind==='booking'||kind==='grant')&&DYSKI_FORMS.liveEvents.includes(ev))||kind==='contact'||kind==='subscribe');
    const st=f.querySelector('[name=formStart]'); if(st)st.value=String(Date.now());
    if(!live){f.setAttribute('novalidate','');f.addEventListener('submit',e=>{e.preventDefault();const m=f.querySelector('.done');if(m){m.textContent='Test only, nothing was sent.';m.hidden=false}});return}
    f.removeAttribute('novalidate');
    ['name','email','statement','EMAIL'].forEach(n=>{const i=f.querySelector('[name='+n+']');if(i)i.required=true});
    ['roomType','paymentPlan'].forEach(n=>{const r=f.querySelector('[name='+n+']');if(r)r.required=true});
    f.addEventListener('submit',e=>{
      e.preventDefault();
      if(kind==='subscribe'){
        const em=f.querySelector('[name=EMAIL]').value.trim(); const trap=f.querySelector('.hp input');
        dyskiDone(f,DYSKI_FORMS.thanks.subscribe);
        // Kit sometimes holds a sign up back for a quick robot check; then the thank you message links to it.
        if(!(trap&&trap.value)){const b=new URLSearchParams();b.set('email_address',em);fetch(DYSKI_FORMS.kit,{method:'POST',body:b,headers:{Accept:'application/json'}}).then(r=>r.json()).then(j=>{
          if(!j||j.status!=='quarantined'||!j.url)return;const m=f.querySelector('.done');if(!m)return;
          m.textContent='Thank you. To finish signing up, please complete ';const a=document.createElement('a');a.href=j.url;a.target='_blank';a.rel='noopener';a.textContent='this quick check';m.append(a,'.');
        }).catch(()=>{})}
        return;
      }
      const fd=new FormData(f);
      if(kind==='contact'){fd.set('formType','contact');fd.set('eventId','CONTACT');fd.set('page',dyskiPage());fd.set('pageUrl',location.href);fd.set('event','Contact from: '+dyskiPage()+' ('+location.href+')');fd.set('formStart',st?st.value:String(Date.now()-5000))}
      dyskiSend(fd);
      dyskiDone(f,DYSKI_FORMS.thanks[kind]);
    });
  });
}

{
  const cur=document.body.dataset.cur;
  if(cur){const a=document.querySelector('.dyskibar a[data-k="'+cur+'"]');if(a)a.setAttribute('aria-current','page')}
  const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.querySelectorAll('.show').forEach(box=>{
    const track=box.querySelector('.track');const n=track.children.length;
    let count=box.nextElementSibling&&box.nextElementSibling.classList.contains('count')?box.nextElementSibling:null;
    if(n<2){if(count)count.remove();return}
    if(!count){count=document.createElement('p');count.className='count';box.after(count)}
    let i=0,timer,paused=false;
    const label=document.createElement('span');
    const bp=document.createElement('button');bp.type='button';bp.textContent='\u2039';bp.setAttribute('aria-label','Previous image');
    const bn=document.createElement('button');bn.type='button';bn.textContent='\u203a';bn.setAttribute('aria-label','Next image');
    count.textContent='';count.append(bp,label,bn);
    const go=k=>{i=(k+n)%n;track.style.transform='translateX('+(-100*i)+'%)';label.textContent=(i+1)+' of '+n};
    const p=document.createElement('button');p.className='p';p.type='button';p.tabIndex=-1;p.setAttribute('aria-hidden','true');
    const q=document.createElement('button');q.className='n';q.type='button';q.tabIndex=-1;q.setAttribute('aria-hidden','true');
    box.append(p,q);
    const restart=()=>{clearInterval(timer);if(!reduce&&!paused)timer=setInterval(()=>go(i+1),3000)};
    [p,bp].forEach(b=>b.addEventListener('click',()=>{go(i-1);restart()}));
    [q,bn].forEach(b=>b.addEventListener('click',()=>{go(i+1);restart()}));
    [box,count].forEach(el=>{el.addEventListener('mouseenter',()=>{paused=true;restart()});el.addEventListener('mouseleave',()=>{paused=false;restart()});el.addEventListener('focusin',()=>{paused=true;restart()});el.addEventListener('focusout',()=>{paused=false;restart()})});
    go(0);restart();
  });
  dyskiForms();
}

{
  // Places left: a booking form with data-places asks the bookings router how many places are left.
  // The dashboard is the source: rooms with a name or a held Role are taken, and so is anyone who has paid but has no room yet.
  // Above the "show the number at" setting (WEBSITE tab, default 6) nothing is shown. At zero the form becomes a waiting list note.
  // If the router does not answer, nothing changes on the page.
  document.querySelectorAll('form[data-places]').forEach(f=>{
    const ev=(f.querySelector('[name=eventId]')||{}).value||'';
    if(!ev||!DYSKI_FORMS.liveEvents.includes(ev))return;
    fetch(DYSKI_FORMS.router+'?places='+encodeURIComponent(ev)).then(r=>r.json()).then(d=>{
      if(!d||!d.ok||typeof d.left!=='number')return;
      const show=typeof d.showAt==='number'?d.showAt:6;
      let text='';
      if(d.left<=0)text='Fully booked. To join the waiting list, email hello@dyski.co';
      else if(d.left===1)text='Last place';
      else if(d.left<=2)text='Last '+d.left+' places';
      else if(d.left<=show)text=d.left+' places left';
      if(!text)return;
      if(d.left<=0){dyskiDone(f,text);[...f.children].forEach(c=>{if(!c.classList.contains('done'))c.hidden=true});const m=f.querySelector('.done');if(m)m.innerHTML='Fully booked. To join the waiting list, email <a href="mailto:hello@dyski.co?subject='+encodeURIComponent('Waiting list: '+dyskiPage())+'">hello@dyski.co</a>';return}
      const p=document.createElement('p');p.className='small placesleft';p.setAttribute('role','status');p.textContent=text;
      const h=f.querySelector('h3');if(h)h.after(p);else f.prepend(p);
      document.querySelectorAll('[data-places-note="'+ev+'"]').forEach(n=>{n.textContent=' '+text+'.'});
    }).catch(()=>{});
  });
}

{
  const bar=document.querySelector('.dyskibar');const b=bar&&bar.querySelector('.menu');
  if(b){b.addEventListener('click',()=>{const o=bar.classList.toggle('open');b.setAttribute('aria-expanded',String(o));b.textContent=o?'Close':'Menu'})}
}

{
  // Archive: count and list every residency whose start date has passed, so the number keeps itself right
  const data=document.getElementById('runlist-data'),ol=document.querySelector('.runlist');
  if(data&&ol){
    const M=['January','February','March','April','May','June','July','August','September','October','November','December'];
    const today=new Date().toISOString().slice(0,10);
    const done=JSON.parse(data.textContent).filter(r=>r.start<=today);
    ol.textContent='';
    done.forEach(r=>{const li=document.createElement('li');li.textContent=r.name+', '+M[+r.start.slice(5,7)-1]+' '+(+r.start.slice(8))+', '+r.start.slice(0,4);ol.appendChild(li)});
    document.querySelectorAll('.runcount').forEach(el=>el.textContent=done.length);
  }
}

{
  // Funded places: hide grant deadlines once they have passed
  const list=document.querySelector('.deadlines');
  if(list){
    const today=new Date().toISOString().slice(0,10);let left=0;
    list.querySelectorAll('[data-until]').forEach(li=>{if(li.dataset.until<today)li.remove();else left++});
    const none=document.querySelector('.nodeadlines');if(none&&!left)none.hidden=false;
  }
}

{
  // Contact: opens a panel from the side instead of a separate page, and records the page it was opened from
  const links=()=>document.querySelectorAll('a[data-contact],a[href$="contact-form"]');
  if(!/contact-form$/.test(location.pathname)){
    let panel,scrim,opener,last;
    const pageName=dyskiPage;
    const build=()=>{
      scrim=document.createElement('div');scrim.className='cscrim';scrim.hidden=true;
      panel=document.createElement('div');panel.className='cpanel';panel.hidden=true;
      panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');panel.setAttribute('aria-labelledby','cp-to');
      panel.innerHTML='<form class="cpform" data-kind="contact" data-action="" novalidate>'
       +'<input type="hidden" name="formType" value="contact"><input type="hidden" name="page"><input type="hidden" name="pageUrl"><input type="hidden" name="formStart">'
       +'<div class="hp" aria-hidden="true"><input type="text" name="dyski_hp" tabindex="-1" autocomplete="off"></div>'
       +'<p class="cprow" id="cp-to"><span class="k">To:</span> Dyski</p>'
       +'<p class="cprow"><label for="cp-name">Name:</label><input id="cp-name" name="name" autocomplete="name" required></p>'
       +'<p class="cprow"><label for="cp-email">From:</label><input id="cp-email" name="email" type="email" autocomplete="email" placeholder="Your email address" required></p>'
       +'<div class="cprow cpmsg"><label for="cp-msg">Message:</label><textarea id="cp-msg" name="message" required></textarea></div>'
       +'<p class="cpalt">Or email <a href="mailto:hello@dyski.co">hello@dyski.co</a></p><p class="cpfrom"></p><p class="done" hidden>Test only, nothing was sent.</p>'
       +'<div class="cpbtns"><button type="submit" class="send">Send email</button><button type="button" class="cancel">Cancel</button></div></form>';
      document.body.append(scrim,panel);
      const f=panel.querySelector('form');
      f.addEventListener('submit',e=>{e.preventDefault();
        const bad=[...f.querySelectorAll('[required]')].find(x=>!x.checkValidity());
        if(bad){bad.focus();return}
        const done=f.querySelector('.done');
        if(!DYSKI_FORMS.live){done.textContent='Test only, nothing was sent.';done.hidden=false;return}
        const fd=new FormData(f);
        fd.set('eventId','CONTACT');fd.set('event','Contact from: '+f.page.value+' ('+f.pageUrl.value+')');
        dyskiSend(fd);
        f.querySelectorAll('.cprow,.cpfrom,.cpalt').forEach(r=>r.hidden=true);
        f.querySelector('.send').hidden=true;f.querySelector('.cancel').textContent='Close';
        done.textContent=DYSKI_FORMS.thanks.contact;done.hidden=false;done.setAttribute('role','status');
        f.dataset.sent='1'});
      panel.querySelector('.cancel').addEventListener('click',close);
      scrim.addEventListener('click',close);
      panel.addEventListener('keydown',e=>{
        if(e.key==='Escape'){close();return}
        if(e.key!=='Tab')return;
        const fs=[...panel.querySelectorAll('input:not([type=hidden]):not([tabindex="-1"]),textarea,button')];
        const a=fs[0],z=fs[fs.length-1];
        if(e.shiftKey&&document.activeElement===a){e.preventDefault();z.focus()}
        else if(!e.shiftKey&&document.activeElement===z){e.preventDefault();a.focus()}
      });
    };
    const open=from=>{
      if(!panel)build();
      opener=from;const f=panel.querySelector('form');
      f.page.value=pageName();f.pageUrl.value=location.href;f.formStart.value=Date.now();
      panel.querySelector('.cpfrom').textContent='Sent from: '+pageName();
      f.querySelector('.done').hidden=true;
      if(f.dataset.sent){f.reset();delete f.dataset.sent;f.querySelectorAll('.cprow,.cpfrom,.cpalt').forEach(r=>r.hidden=false);f.querySelector('.send').hidden=false;f.querySelector('.cancel').textContent='Cancel'}
      panel.hidden=false;scrim.hidden=false;document.documentElement.style.overflow='hidden';
      requestAnimationFrame(()=>{panel.classList.add('on');scrim.classList.add('on')});
      setTimeout(()=>panel.querySelector('#cp-name').focus(),50);
    };
    function close(){
      panel.classList.remove('on');scrim.classList.remove('on');document.documentElement.style.overflow='';
      clearTimeout(last);last=setTimeout(()=>{panel.hidden=true;scrim.hidden=true},300);
      if(opener)opener.focus();
    }
    document.addEventListener('click',e=>{
      const a=e.target.closest('a');
      if(!a||!(a.hasAttribute('data-contact')||/contact-form$/.test(a.getAttribute('href')||'')))return;
      if(e.metaKey||e.ctrlKey||e.shiftKey)return;
      e.preventDefault();
      const bar=document.querySelector('.dyskibar.open');if(bar)bar.querySelector('.menu').click();
      open(a);
    });
  }
}
