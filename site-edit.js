/* Editor del sitio público.
   - Los cambios se guardan en Supabase (tabla site_content) y se cachean en este navegador.
   - Solo un administrador autenticado puede activar el modo edición (?edit=1).
   - El contenido guardado se sanea antes de publicarse para evitar inyección de scripts. */
(function(){
  'use strict';
  var PAGE=(function(){
    var f=(location.pathname.split('/').pop()||'index.html').toLowerCase().replace(/[^a-z0-9._-]/g,'_');
    var base=(!f||f==='index.html')?'index':f.replace(/\.html$/,'');
    if(base==='persona'){
      var pid='';
      try{ pid=(new URLSearchParams(location.search).get('id')||'').toLowerCase().replace(/[^a-z0-9_-]/g,''); }catch(e){}
      if(pid) return 'persona_'+pid;
    }
    return base;
  })();
  var KEY=PAGE==='index'?'srl_site_edits_v2':'srl_site_edits_v2_'+PAGE;
  var HIST_KEY='srl_site_hist_v1_'+PAGE, HIST_TTL=24*60*60*1000, HIST_MAX=10;
  var FAV_KEY='srl_site_favs_v1_'+PAGE, FAV_MAX=12, histTab='hist';
  var PREFIX=PAGE==='index'?'v2_':'v2_@'+PAGE+'_';
  var TABLE='site_content';
  function isMyKey(fullKey){
    if(typeof fullKey!=='string') return false;
    if(PAGE==='index') return fullKey.indexOf('v2_')===0 && fullKey.indexOf('v2_@')!==0;
    return fullKey.indexOf(PREFIX)===0;
  }
  function clone(o){ try{ return JSON.parse(JSON.stringify(o)); }catch(e){ return {text:{},images:{},blocks:{},hidden:{pubs:[]}}; } }
  function readHistory(){
    try{
      var raw=JSON.parse(localStorage.getItem(HIST_KEY)||'[]');
      if(!Array.isArray(raw)) return [];
      var now=Date.now();
      var kept=raw.filter(function(h){ return h&&typeof h.ts==='number'&&(now-h.ts)<=HIST_TTL&&h.state; });
      if(kept.length!==raw.length) writeHistory(kept);
      return kept;
    }catch(e){ return []; }
  }
  function writeHistory(list){
    var arr=clone(list).slice(0,HIST_MAX);
    while(arr.length){
      try{ localStorage.setItem(HIST_KEY,JSON.stringify(arr)); return true; }
      catch(e){
        // Primero quita imágenes de versiones anteriores antes de recortar entradas
        var stripped=false;
        for(var j=arr.length-1;j>=0;j--){
          if(arr[j]&&arr[j].state&&arr[j].state.images&&Object.keys(arr[j].state.images).length){
            arr[j].state.images={}; arr[j].noImgs=true; stripped=true; break;
          }
        }
        if(!stripped) arr.pop();
      }
    }
    try{ localStorage.removeItem(HIST_KEY); }catch(e){}
    return false;
  }
  function writeFavs(list){
    var arr=clone(list).slice(0,FAV_MAX);
    while(arr.length){
      try{ localStorage.setItem(FAV_KEY,JSON.stringify(arr)); return arr; }
      catch(e){ arr.pop(); }
    }
    try{ localStorage.setItem(FAV_KEY,'[]'); }catch(e){}
    return [];
  }
  function readFavs(){
    try{
      var raw=JSON.parse(localStorage.getItem(FAV_KEY)||'[]');
      return Array.isArray(raw)?raw.filter(function(f){ return f&&f.name&&f.state; }):[];
    }catch(e){ return []; }
  }
  function syncFavsRemote(list){
    if(!(window.SRL&&window.SRL.sb)) return;
    window.SRL.sb.from(TABLE).upsert({key:PREFIX+'__favs',value:JSON.stringify(list)},{onConflict:'key'}).catch(function(){});
  }
  function saveFav(name, state){
    var clean=String(name||'').trim()||('Diseño '+fmtAgo(Date.now()));
    var list=readFavs();
    list.unshift({name:clean,ts:Date.now(),state:clone(state||data)});
    var saved=writeFavs(list);
    syncFavsRemote(saved);
    renderHistory();
    status('Diseño «'+clean+'» guardado en Favoritos.');
  }
  function deleteFav(idx){
    var list=readFavs();
    list.splice(idx,1);
    var saved=writeFavs(list);
    syncFavsRemote(saved);
    renderHistory();
  }
  function pushHistory(label, state){
    var list=readHistory();
    var snap={ts:Date.now(),label:label||'Guardado',state:clone(state||data)};
    list.unshift(snap);
    writeHistory(list);
    renderHistory();
  }
  function fmtAgo(ts){
    var d=new Date(ts), hm=('0'+d.getHours()).slice(-2)+':'+('0'+d.getMinutes()).slice(-2);
    var mins=Math.max(0,Math.floor((Date.now()-ts)/60000));
    var ago=mins<1?'ahora':mins<60?'hace '+mins+' min':'hace '+Math.floor(mins/60)+' h';
    return hm+' · '+ago;
  }
  var TEXT_SEL=[
    'main h1','main h2','main h3','main .eyebrow','main .hero-lead','main .sec-intro',
    'main .lead','main .person-badge','main .person-bio','main .person-tags li',
    'main .f-info b','main .f-info small','main .cascade-tag','main .c-node b','main .c-node small',
    'main .step h3','main .step p','main .route h3','main .route>p','main .route li','main .route-note',
    'main .result-kicker','main .result-who','main .metric-label','main .result-foot',
    'main .pub-head h3','main .pub-title b','main .pub-title small','main .pub-journal',
    'main .hero-card .hc-label','main .hero-card .hc-big','main .hero-card .hc-sub',
    'main #homeResults .empty-panel b','main #homeResults .empty-panel p',
    'main #homeResults .pub-title b','main #homeResults .pub-title small','main #homeResults .pub-journal',
    'main .contact-note','main .form-foot .form-note',
    'footer .foot-statement p','footer .foot-brand p','footer .foot-col h3','footer .foot-col li',
    'footer .foot-legal span','header .nav-link','header .nav-btn',
    '.repo-hero h1','.repo-lead','.repo-trust','.repo-head h2','.repo-head p','.repo-cta h2','.repo-cta p',
    '.repo-stat span','.repo-brand b','.repo-brand span','.repo-copy span',
    'main .p-badge','main .p-card-foot small','main .p-role','main .p-bio','main .p-tags li',
    'main .p-meta-item small','main .p-meta-item p','main .p-box p','main .p-contact-head p',
    'main .team-head p','main .m-overview li span','main .m-lead','main .rules li > span:last-child',
    'main .c-lvl','main .c-link span','main .topic small','main .topic h3',
    'main .doc small','main .doc h3','main .doc p','main .doc .doc-state','main .team-cta p',
    'main .contact-list small','main .contact-list a','main .contact-list address','main .contact-list p'
  ].join(',');
  var IMG_SEL='main img, main .person-photo, main .f-photo, main .p-photo';

  var data={text:{},images:{},blocks:{},hidden:{pubs:[]},theme:{},hero:null};
  var THEME_DEFAULTS={clay:'#0894ad',amber:'#e9a23b',pine:'#0a1c2a',oat:'#f3f7f8',linen:'#fbfcfd',shadow:'#0a1c2a'};
  var THEME_PRESETS=[
    {name:'Synaptic', clay:'#0894ad', amber:'#e9a23b', pine:'#0a1c2a', oat:'#f3f7f8', linen:'#fbfcfd', shadow:'#0a1c2a'},
    {name:'Océano',   clay:'#0f62fe', amber:'#38bdf8', pine:'#0b192c', oat:'#f1f5fb', linen:'#ffffff', shadow:'#0b192c'},
    {name:'Esmeralda',clay:'#0d9488', amber:'#f59e0b', pine:'#062925', oat:'#f2f9f7', linen:'#fcfefd', shadow:'#062925'},
    {name:'Borgoña',  clay:'#9f1239', amber:'#fb7185', pine:'#280a16', oat:'#fdf4f6', linen:'#fffbfc', shadow:'#280a16'},
    {name:'Índigo',   clay:'#4f46e5', amber:'#a78bfa', pine:'#13112e', oat:'#f4f3ff', linen:'#fdfcff', shadow:'#13112e'},
    {name:'Pizarra',  clay:'#0284c7', amber:'#22d3ee', pine:'#111827', oat:'#eef2f6', linen:'#f9fbfd', shadow:'#111827'}
  ];
  function safeHex(v){ return typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v.trim())?v.trim().toLowerCase():''; }
  function hexRgb(h){ var n=parseInt(h.slice(1),16); return ((n>>16)&255)+','+((n>>8)&255)+','+(n&255); }
  function mixHex(h1,h2,t){
    var a=parseInt(h1.slice(1),16), b=parseInt(h2.slice(1),16);
    var r=Math.round(((a>>16)&255)*(1-t)+((b>>16)&255)*t);
    var g=Math.round(((a>>8)&255)*(1-t)+((b>>8)&255)*t);
    var bl=Math.round((a&255)*(1-t)+(b&255)*t);
    return '#'+((1<<24)+(r<<16)+(g<<8)+bl).toString(16).slice(1);
  }
  function applyTheme(){
    var root=document.documentElement.style;
    var t=data.theme||{};
    var clay=safeHex(t.clay), amber=safeHex(t.amber), pine=safeHex(t.pine), oat=safeHex(t.oat), linen=safeHex(t.linen), shadow=safeHex(t.shadow);
    if(clay){
      root.setProperty('--clay',clay);
      root.setProperty('--clay-deep',mixHex(clay,'#000000',0.2));
      root.setProperty('--clay-soft',mixHex(clay,'#ffffff',0.82));
    }else{
      root.removeProperty('--clay'); root.removeProperty('--clay-deep'); root.removeProperty('--clay-soft');
    }
    if(amber) root.setProperty('--amber',amber); else root.removeProperty('--amber');
    if(pine){
      root.setProperty('--pine',pine);
      root.setProperty('--pine-soft',mixHex(pine,'#ffffff',0.12));
    }else{
      root.removeProperty('--pine'); root.removeProperty('--pine-soft');
    }
    if(oat){
      root.setProperty('--oat',oat);
      root.setProperty('--oat-deep',mixHex(oat,'#000000',0.06));
    }else{
      root.removeProperty('--oat'); root.removeProperty('--oat-deep');
    }
    if(linen) root.setProperty('--linen',linen); else root.removeProperty('--linen');
    if(shadow){
      var rgb=hexRgb(shadow);
      root.setProperty('--shadow-soft','0 26px 56px -22px rgba('+rgb+',.34)');
      root.setProperty('--border','rgba('+rgb+',.14)');
      root.setProperty('--border-strong','rgba('+rgb+',.26)');
    }else{
      root.removeProperty('--shadow-soft'); root.removeProperty('--border'); root.removeProperty('--border-strong');
    }
    // Sincronizar rayita del titulo principal si no tiene data-linea propio
    var markSvg=document.querySelector('.hero h1 .mark svg path');
    if(markSvg && !document.querySelector('.hero h1 [data-linea]')){
      if(amber) markSvg.style.stroke=amber;
      else markSvg.style.stroke='';
    }
  }
  function activeLineKey(){
    var el=document.querySelector('.line-tab[aria-selected="true"]')||document.querySelector('.node[aria-pressed="true"]');
    return '__block__linedetail_'+(el?(el.getAttribute('data-line')||'cardio'):'cardio');
  }
  var BLOCKS=[
    {key:'__block__teamgrid', sel:'#coordinaciones'},
    {key:'__block__equipo_anterior', sel:'#coordinaciones-anteriores'},
    {key:'__block__foundergrid', sel:'.founder-grid'},
    {keyFn:activeLineKey, sel:'#lineDetail'}
  ];
  function blockKey(b){ return b.keyFn?b.keyFn():b.key; }
  var editing=false, currentImg=null;

  function readLocal(){
    try{
      var o=JSON.parse(localStorage.getItem(KEY));
      if(o&&typeof o==='object'){
        data.text=o.text||{}; data.images=o.images||{}; data.blocks=o.blocks||{};
        data.hidden={pubs:(o.hidden&&Array.isArray(o.hidden.pubs))?o.hidden.pubs:[]};
        data.theme=(o.theme&&typeof o.theme==='object')?o.theme:{};
        data.hero=(o.hero&&typeof o.hero==='object')?o.hero:null;
      }
    }catch(e){}
  }
  function writeLocal(){
    try{localStorage.setItem(KEY,JSON.stringify(data));}catch(e){}
  }
  function textEls(){ return [].slice.call(document.querySelectorAll(TEXT_SEL)); }
  function imgEls(){ return [].slice.call(document.querySelectorAll(IMG_SEL)); }
  function safeImage(v){
    return typeof v==='string'&&(/^data:image\//i.test(v)||/^https:\/\//i.test(v))?v:'';
  }
  function pathKey(el, prefix){
    var parts=[];
    var node=el;
    while(node && node.nodeType===1 && node!==document.body){
      var name=node.tagName.toLowerCase();
      if(node.id){ parts.unshift(name+'#'+node.id); break; }
      var idx=1, sib=node;
      while((sib=sib.previousElementSibling)) { if(sib.tagName===node.tagName) idx++; }
      parts.unshift(name+':'+idx);
      node=node.parentElement;
      if(node && (node.tagName==='MAIN' || node.tagName==='HEADER' || node.tagName==='FOOTER')){ parts.unshift(node.tagName.toLowerCase()); break; }
    }
    return prefix+':'+parts.join('>');
  }
  function setImage(el, url){
    if(!el) return;
    if(el.tagName==='IMG'){ el.src=url; return; }
    el.style.backgroundImage='url("'+url+'")';
    el.style.backgroundSize='cover';
    el.style.backgroundPosition='center';
    el.classList.add('has-photo');
    var hid = el.querySelector('.initials, span');
    if(hid) hid.style.opacity='0';
  }
  /* Copia del contenido original de cada bloque, tomada antes de aplicar o editar nada. */
  var originales=new WeakMap();
  function recordar(){
    textEls().forEach(function(el){ if(!originales.has(el)) originales.set(el,el.innerHTML); });
  }
  function plano(n){
    var c=n.cloneNode(true);
    [].slice.call(c.querySelectorAll('svg')).forEach(function(x){ x.remove(); });
    return c.textContent.replace(/\s+/g,' ').trim();
  }
  function pintarLineas(el){
    if(!el) return;
    var lista=[];
    if(el.hasAttribute&&el.hasAttribute('data-linea')) lista.push(el);
    lista=lista.concat([].slice.call(el.querySelectorAll('[data-linea]')));
    lista.forEach(function(m){
      var path=m.querySelector('svg path');
      if(path) path.style.stroke=m.getAttribute('data-linea');
    });
  }
  /* Cambia el texto sin perder los adornos SVG (como el subrayado del título) ni los enlaces. */
  function putText(el,html){
    var base=document.createElement('div');
    base.innerHTML=originales.has(el)?originales.get(el):el.innerHTML;
    var nuevo=document.createElement('div'); nuevo.innerHTML=html;
    if(plano(nuevo)===plano(base)&&!nuevo.querySelector('[style],[data-linea]')){
      if(el.innerHTML!==base.innerHTML) el.innerHTML=base.innerHTML;
      return;
    }
    var completo=[].slice.call(base.querySelectorAll('svg')).every(function(svg){
      var padre=svg.parentNode;
      if(padre===base){ nuevo.appendChild(svg); return true; }
      var cls=String(padre.className).split(' ')[0];
      var caja=cls&&nuevo.querySelector('.'+cls);
      if(!caja){
        /* Al reescribir se perdió el contenedor: se vuelve a crear alrededor de la misma palabra. */
        var palabra=plano(padre), w=document.createTreeWalker(nuevo,NodeFilter.SHOW_TEXT), t;
        while(palabra&&(t=w.nextNode())){
          var i=t.data.indexOf(palabra);
          if(i<0) continue;
          var resto=t.splitText(i); resto.splitText(palabra.length);
          caja=padre.cloneNode(false); caja.textContent=palabra;
          resto.parentNode.replaceChild(caja,resto);
          break;
        }
      }
      if(caja){ caja.appendChild(svg); return true; }
      /* La palabra subrayada cambió: se subraya la última palabra del bloque. */
      var w2=document.createTreeWalker(nuevo,NodeFilter.SHOW_TEXT), n, ultimo=null;
      while((n=w2.nextNode())) if(/[^\s.,;:!?]/.test(n.data)) ultimo=n;
      if(!ultimo) return false;
      var m=/([^\s.,;:!?]+)[\s.,;:!?]*$/.exec(ultimo.data);
      var r=ultimo.splitText(m.index); r.splitText(m[1].length);
      caja=padre.cloneNode(false); caja.textContent=m[1];
      r.parentNode.replaceChild(caja,r);
      caja.appendChild(svg);
      return true;
    });
    var fin=completo?nuevo.innerHTML:base.innerHTML;
    if(el.innerHTML!==fin) el.innerHTML=fin;
    pintarLineas(el);
  }
  function applyBlocks(){
    BLOCKS.forEach(function(b){
      var v = data.blocks && data.blocks[blockKey(b)];
      if(typeof v!=='string' || !v) return;
      var el = document.querySelector(b.sel);
      if(!el) return;
      el.innerHTML = sanitize(v,true);
      if(b.sel==='#lineDetail'){
        var route=el.querySelector('.lc-route');
        if(route&&!route.querySelector('ol')){
          var items=[].slice.call(route.children).filter(function(child){ return child.tagName==='LI'; });
          if(items.length){
            var list=document.createElement('ol');
            items.forEach(function(item){ list.appendChild(item); });
            route.appendChild(list);
          }
        }
      }
    });
  }
  function apply(){
    applyTheme();
    applyBlocks();
    if(data.hero && window.SRL_HERO && typeof window.SRL_HERO.setState==='function'){
      window.SRL_HERO.setState(data.hero);
    }
    textEls().forEach(function(el,i){
      var k = pathKey(el,'t');
      var v = data.text[k];
      if(typeof v!=='string') v = data.text['t'+i]; // compat con claves antiguas
      if(typeof v==='string') putText(el,sanitize(v));
    });
    imgEls().forEach(function(el,i){
      var k = pathKey(el,'i');
      var v = safeImage(data.images[k]);
      if(!v) v = safeImage(data.images['i'+i]);
      if(v) setImage(el, v);
    });
    syncHomeResults();
  }

  /* Sanea el HTML editable: sin scripts ni atributos peligrosos; conserva color y subrayado. */
  function sanitize(html, forBlock){
    var allowedTags={B:1,I:1,U:1,S:1,EM:1,STRONG:1,BR:1,SPAN:1,SMALL:1,SUP:1,SUB:1,MARK:1,A:1};
    var allowedAttrs={'class':1,src:1,alt:1,href:1,id:1,role:1,title:1,type:1,tabindex:1,'data-person-href':1,viewbox:1,fill:1,stroke:1,'stroke-width':1,'stroke-linecap':1,'stroke-linejoin':1,d:1,cx:1,cy:1,r:1,x:1,y:1,x1:1,y1:1,x2:1,y2:1,width:1,height:1,xmlns:1,'aria-hidden':1,'aria-label':1,loading:1,decoding:1,transform:1,points:1,'data-style':1};
    if(forBlock){
      ['P','DIV','UL','OL','LI','H1','H2','H3','H4','IMG','FIGURE','ARTICLE','SECTION','LABEL','SVG','PATH','CIRCLE','RECT','G','LINE','POLYLINE','POLYGON'].forEach(function(t){ allowedTags[t]=1; });
    }
    var box=document.createElement('div');
    box.innerHTML=html;
    [].slice.call(box.querySelectorAll(forBlock?'script,style,iframe,object,embed,link,meta,form,input,textarea,select,button,noscript':'script,style,iframe,object,embed,link,meta,form,input,button,textarea,select,svg')).forEach(function(n){ n.remove(); });
    [].slice.call(box.querySelectorAll('*')).forEach(function(n){
      if(n.classList && (n.classList.contains('tag-del')||n.classList.contains('tag-add')||n.classList.contains('move-controls'))){ n.remove(); return; }
      var color=n.style&&n.style.color;
      var stroke=n.style&&n.style.stroke;
      [].slice.call(n.attributes).forEach(function(a){
        var name=a.name.toLowerCase(), val=a.value||'';
        if(name==='style'){
          var ok;
          if(forBlock){
            ok=/^\s*(background-image\s*:\s*url\((https?:|data:image\/)[^)]*\)\s*;?\s*|background-size\s*:\s*[a-z%0-9, ]+\s*;?\s*|background-position\s*:\s*[a-z%0-9, ]+\s*;?\s*|opacity\s*:\s*[0-9.]+\s*;?\s*|color\s*:\s*[^;]+\s*;?\s*|stroke\s*:\s*[^;]+\s*;?\s*)*$/i.test(val);
          }else{
            ok=/^\s*(color\s*:\s*[^;]+\s*;?\s*|background-color\s*:\s*[^;]+\s*;?\s*|font-size\s*:\s*[0-9.]+(px|em|rem|%)\s*;?\s*|stroke\s*:\s*[^;]+\s*;?\s*)*$/i.test(val);
          }
          if(ok) return;
          n.removeAttribute(a.name);
          return;
        }
        if(a.name==='data-linea'&&/^#[0-9a-f]{6}$/i.test(val)) return;
        if(name.indexOf('on')===0){ n.removeAttribute(a.name); return; }
        if(n.tagName==='A'){
          if(a.name==='target'||a.name==='rel') return;
          if(a.name==='href'&&/^(https?:|mailto:|tel:|#|[\w-]+\.html|\.\/)/i.test(val)) return;
        }
        if(forBlock&&(allowedAttrs[name]||name.indexOf('data-')===0||name.indexOf('aria-')===0)){
          if((name==='href'||name==='src')&&/^\s*javascript:/i.test(val)) n.removeAttribute(a.name);
          if(name==='class'&&!val.split(/\s+/).every(function(c){return /^[a-z0-9_-]+$/i.test(c);})) n.removeAttribute(a.name);
          return;
        }
        if(a.name!=='class'||!(n.className||'').split(/\s+/).every(function(c){return /^[a-z0-9_-]+$/i.test(c);})) n.removeAttribute(a.name);
      });
      if(color) n.setAttribute('style','color: '+color);
      else if(stroke) n.setAttribute('style','stroke: '+stroke);
      if(!allowedTags[n.tagName]){
        while(n.firstChild) n.parentNode.insertBefore(n.firstChild,n);
        if(n.parentNode) n.parentNode.removeChild(n);
      }
    });
    return box.innerHTML;
  }

  function loadRemote(){
    if(!(window.SRL&&window.SRL.sb)||editing) return;
    window.SRL.sb.from(TABLE).select('key,value').then(function(r){
      if(r.error||!Array.isArray(r.data)||editing) return;
      var next={text:{},images:{},blocks:{},hidden:{pubs:[]},theme:{},hero:null};
      var hasMyRows=false;
      r.data.forEach(function(row){
        if(!row||!isMyKey(row.key)) return;
        hasMyRows=true;
        var k=row.key.slice(PREFIX.length);
        if(!k) return;
        if(k.indexOf('__block__')===0){ next.blocks[k]=row.value; return; }
        if(k.indexOf('__hidden__')===0){
          try{
            var h=JSON.parse(row.value);
            if(Array.isArray(h)) next.hidden={pubs:h};
          }catch(e){}
          return;
        }
        if(k==='__theme'){
          try{
            var th=JSON.parse(row.value);
            if(th&&typeof th==='object') next.theme=th;
          }catch(e){}
          return;
        }
        if(k==='__favs'){
          try{
            var fv=JSON.parse(row.value);
            if(Array.isArray(fv)) writeFavs(fv);
          }catch(e){}
          return;
        }
        if(k==='__hero'){
          try{
            var hr=JSON.parse(row.value);
            if(hr&&typeof hr==='object') next.hero=hr;
          }catch(e){}
          return;
        }
        if(k[0]==='t') next.text[k]=row.value;
        else if(k[0]==='i'){ var sv=safeImage(row.value); if(sv) next.images[k]=sv; }
      });
      var prevJson=JSON.stringify(data), nextJson=JSON.stringify(next);
      if(prevJson===nextJson) return;
      var hadHero=!!data.hero;
      var hadAny=Object.keys(data.text||{}).length||Object.keys(data.blocks||{}).length||Object.keys(data.theme||{}).length||hadHero;
      if(!hasMyRows&&!hadAny) return;
      // Si se restableció remotamente, devolver los textos modificados a su original antes de aplicar
      if(hadAny){
        textEls().forEach(function(el){
          var k=pathKey(el,'t');
          if(typeof data.text[k]==='string' && typeof next.text[k]!=='string' && originales.has(el)){
            el.innerHTML=originales.get(el);
          }
        });
      }
      data=next;
      if(hadHero && !next.hero && window.SRL_HERO && typeof window.SRL_HERO.reset==='function'){
        window.SRL_HERO.reset();
      }
      apply(); writeLocal();
      var curH=readHistory();
      if(curH.length===1 && curH[0].label==='Estado al abrir'){
        var st=curH[0].state||{};
        var wasEmpty=!Object.keys(st.text||{}).length&&!Object.keys(st.blocks||{}).length&&!Object.keys(st.theme||{}).length&&!st.hero;
        if(wasEmpty){ curH[0].state=clone(data); writeHistory(curH); renderHistory(); }
      }
    }).catch(function(){});
  }
  function subscribeRemote(){
    if(window.SRL&&window.SRL.sb&&typeof window.SRL.sb.channel==='function'){
      try{
        window.SRL.sb.channel('srl-site-live-'+PAGE)
          .on('postgres_changes',{event:'*',schema:'public',table:TABLE},function(){
            if(!editing) loadRemote();
          })
          .subscribe();
      }catch(e){}
    }
    window.addEventListener('focus',function(){ if(!editing) loadRemote(); });
    document.addEventListener('visibilitychange',function(){ if(!document.hidden&&!editing) loadRemote(); });
    setInterval(function(){ if(!document.hidden&&!editing) loadRemote(); },15000);
  }

  function collect(){
    [].slice.call(document.querySelectorAll('.tag-del,.tag-add,.move-controls')).forEach(function(n){ n.remove(); });
    var fresh={};
    textEls().forEach(function(el,i){
      if(el.style.color){
        var todo=document.createElement('span'); todo.style.color=el.style.color;
        while(el.firstChild) todo.appendChild(el.firstChild);
        el.appendChild(todo); el.style.color='';
      }
      var v=sanitize(el.innerHTML);
      putText(el,v);
      fresh[pathKey(el,'t')]=v;
    });
    data.text=fresh;
    BLOCKS.forEach(function(b){
      var el=document.querySelector(b.sel);
      if(el) data.blocks[blockKey(b)]=sanitize(el.innerHTML,true);
    });
    if(window.SRL_HERO && typeof window.SRL_HERO.getState==='function'){
      data.hero=window.SRL_HERO.getState();
    }
    if(document.body.classList.contains('editing')){
      setupTagEditors();
      setupMovableCards();
      syncHomeResults();
    }
  }

  function buildRows(d){
    var rows=[];
    Object.keys(d.text||{}).forEach(function(k){ rows.push({key:PREFIX+k,value:d.text[k]}); });
    Object.keys(d.images||{}).forEach(function(k){ if(safeImage(d.images[k])) rows.push({key:PREFIX+k,value:d.images[k]}); });
    Object.keys(d.blocks||{}).forEach(function(k){ if(typeof d.blocks[k]==='string') rows.push({key:PREFIX+k,value:d.blocks[k]}); });
    rows.push({key:PREFIX+'__hidden__pubs',value:JSON.stringify(d.hidden&&d.hidden.pubs?d.hidden.pubs:[])});
    rows.push({key:PREFIX+'__theme',value:JSON.stringify(d.theme||{})});
    if(d.hero) rows.push({key:PREFIX+'__hero',value:JSON.stringify(d.hero)});
    return rows;
  }
  function deleteMyRemoteKeys(keepMap){
    if(!(window.SRL&&window.SRL.sb)) return Promise.resolve();
    return window.SRL.sb.from(TABLE).select('key').then(function(r){
      if(r.error||!Array.isArray(r.data)) return;
      var del=r.data.map(function(row){ return row&&row.key; }).filter(function(k){
        if(k===PREFIX+'__favs') return false;
        if(PAGE==='index' && k==='hero_slides_v1' && !(keepMap && keepMap[k])) return true;
        return isMyKey(k) && !(keepMap && keepMap[k]);
      });
      if(!del.length) return;
      return window.SRL.sb.from(TABLE).delete().in('key',del);
    }).catch(function(){});
  }
  function save(){
    var previo=clone(data);
    collect();
    if(JSON.stringify(previo)!==JSON.stringify(data)) pushHistory('Antes de guardar',previo);
    pushHistory('Guardado',data);
    writeLocal();
    document.dispatchEvent(new CustomEvent('srl:editor-save'));
    if(!(window.SRL&&window.SRL.sb)){ status('Guardado en este navegador (historial 24h actualizado).'); return; }
    var rows=buildRows(data);
    if(!rows.length){ status('No hay cambios que guardar.'); return; }
    status('Guardando…');
    window.SRL.sb.from(TABLE).upsert(rows,{onConflict:'key'}).then(function(r){
      if(r.error){ status('No se pudo publicar. Revisa la política de site_content.'); return; }
      status('Publicado para todos los visitantes (copia en Historial 24h).');
    }).catch(function(){ status('No se pudo publicar. Revisa tu conexión.'); });
  }

  function applySnapshot(nextState, label){
    var previo=clone(data);
    var next=clone(nextState||{});
    data={text:next.text||{},images:next.images||{},blocks:next.blocks||{},hidden:next.hidden||{pubs:[]},theme:next.theme||{},hero:next.hero||null};
    pushHistory(label||'Antes de restaurar',previo);
    apply();
    writeLocal();
    if(!(window.SRL&&window.SRL.sb)){ location.reload(); return; }
    status('Aplicando diseño…');
    var rows=buildRows(data), keep={};
    rows.forEach(function(row){ keep[row.key]=1; });
    window.SRL.sb.from(TABLE).upsert(rows,{onConflict:'key'}).then(function(r){
      if(r&&r.error){ status('Se aplicó localmente, pero no se pudo publicar en la nube.'); return; }
      return deleteMyRemoteKeys(keep).then(function(){ location.reload(); });
    }).catch(function(){ status('No se pudo publicar el diseño.'); });
  }
  function restoreVersion(idx){
    var list=readHistory(), item=list[idx];
    if(!item||!item.state) return;
    if(!confirm('¿Restaurar la versión de '+fmtAgo(item.ts)+' en esta página?')) return;
    var next=clone(item.state);
    if(item.noImgs) next.images=clone(data.images||{});
    applySnapshot(next,'Antes de restaurar');
  }
  function applyFav(idx){
    var list=readFavs(), item=list[idx];
    if(!item||!item.state) return;
    if(!confirm('¿Aplicar el diseño favorito «'+item.name+'» en esta página?')) return;
    applySnapshot(item.state,'Antes de aplicar favorito');
  }
  function escHtml(s){
    return String(s==null?'':s).replace(/[&<>"']/g,function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; });
  }
  function renderHistory(){
    var panel=document.getElementById('srlHistPanel');
    if(!panel) return;
    var tabS='flex:1;padding:6px 8px;border:0;border-radius:8px;font:600 11.5px system-ui,sans-serif;cursor:pointer;';
    var tabsHtml='<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px">'+
      '<div style="display:flex;gap:4px;padding:3px;background:#eef3f6;border-radius:10px;flex:1">'+
        '<button type="button" data-htab="hist" style="'+tabS+(histTab==='hist'?'background:#fff;color:#0e283a;box-shadow:0 1px 3px rgba(0,0,0,.08)':'background:transparent;color:#4a5d6b')+'">Historial (24h)</button>'+
        '<button type="button" data-htab="favs" style="'+tabS+(histTab==='favs'?'background:#fff;color:#0e283a;box-shadow:0 1px 3px rgba(0,0,0,.08)':'background:transparent;color:#4a5d6b')+'">★ Favoritos</button>'+
      '</div>'+
      '<button type="button" data-hist-close style="border:0;background:none;font:inherit;cursor:pointer;font-size:16px">×</button>'+
    '</div>';
    var bodyHtml='';
    if(histTab==='favs'){
      var favs=readFavs();
      bodyHtml='<form data-fav-form style="display:flex;gap:6px;margin-bottom:10px">'+
        '<input type="text" data-fav-name placeholder="Nombre del diseño favorito" style="flex:1;min-width:0;padding:7px 10px;border:1px solid #b9c9d4;border-radius:999px;font:500 12px system-ui,sans-serif">'+
        '<button type="submit" style="padding:7px 12px;border:0;border-radius:999px;background:#0a7b94;color:#fff;font:600 11.5px system-ui,sans-serif;cursor:pointer;white-space:nowrap">★ Guardar</button>'+
      '</form>';
      if(!favs.length){
        bodyHtml+='<p style="margin:0;color:#4a5d6b;font-size:12px">Aún no tienes diseños favoritos guardados para esta página. Guarda el actual arriba o marca cualquiera del historial con ★.</p>';
      }else{
        bodyHtml+='<div style="display:grid;gap:6px;max-height:220px;overflow:auto">'+
          favs.map(function(f,i){
            return '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px;border:1px solid #d3dce3;border-radius:10px;background:#f8fbfc">'+
              '<div style="line-height:1.25;min-width:0"><b style="display:block;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+escHtml(f.name)+'</b><small style="color:#4a5d6b;font-size:11px">'+(f.ts?fmtAgo(f.ts):'Guardado')+'</small></div>'+
              '<div style="display:flex;gap:5px;flex:none">'+
                '<button type="button" data-fav-apply="'+i+'" style="padding:5px 10px;border:1px solid #0a7b94;border-radius:999px;background:#0a7b94;color:#fff;font:600 11px system-ui,sans-serif;cursor:pointer">Aplicar</button>'+
                '<button type="button" data-fav-del="'+i+'" title="Eliminar favorito" style="padding:5px 8px;border:1px solid #d3dce3;border-radius:999px;background:#fff;color:#4a5d6b;font:600 11px system-ui,sans-serif;cursor:pointer">×</button>'+
              '</div>'+
            '</div>';
          }).join('')+'</div>';
      }
    }else{
      var list=readHistory();
      if(!list.length){
        bodyHtml='<p style="margin:0;color:#4a5d6b;font-size:12px">Aún no hay versiones guardadas en las últimas 24 horas para esta página.</p>';
      }else{
        bodyHtml='<div style="display:grid;gap:6px;max-height:240px;overflow:auto">'+
          list.map(function(h,i){
            var tag=h.noImgs?' (sin imágenes)':'';
            return '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px;border:1px solid #d3dce3;border-radius:10px;background:#f8fbfc">'+
              '<div style="line-height:1.25"><b style="display:block;font-size:12px">'+fmtAgo(h.ts)+'</b><small style="color:#4a5d6b;font-size:11px">'+escHtml(h.label+tag)+'</small></div>'+
              '<div style="display:flex;gap:5px;flex:none">'+
                '<button type="button" data-hist-fav="'+i+'" title="Guardar en Favoritos" style="padding:5px 8px;border:1px solid #d3dce3;border-radius:999px;background:#fff;color:#0a7b94;font:700 11px system-ui,sans-serif;cursor:pointer">★</button>'+
                '<button type="button" data-hist-idx="'+i+'" style="padding:5px 10px;border:1px solid #0a7b94;border-radius:999px;background:#0a7b94;color:#fff;font:600 11px system-ui,sans-serif;cursor:pointer">Restaurar</button>'+
              '</div>'+
            '</div>';
          }).join('')+'</div>';
      }
    }
    panel.innerHTML=tabsHtml+bodyHtml;
    var closeBtn=panel.querySelector('[data-hist-close]');
    if(closeBtn) closeBtn.addEventListener('click',function(){ panel.hidden=true; panel.style.display='none'; });
    [].slice.call(panel.querySelectorAll('[data-htab]')).forEach(function(tb){
      tb.addEventListener('click',function(){ histTab=tb.getAttribute('data-htab'); renderHistory(); });
    });
    [].slice.call(panel.querySelectorAll('[data-hist-idx]')).forEach(function(b){
      b.addEventListener('click',function(){ restoreVersion(Number(b.getAttribute('data-hist-idx'))); });
    });
    [].slice.call(panel.querySelectorAll('[data-hist-fav]')).forEach(function(b){
      b.addEventListener('click',function(){
        var item=readHistory()[Number(b.getAttribute('data-hist-fav'))];
        if(!item||!item.state) return;
        var nm=prompt('Nombre para este diseño favorito:', item.label||'Diseño favorito');
        if(nm===null) return;
        histTab='favs';
        saveFav(nm, item.state);
      });
    });
    var fForm=panel.querySelector('[data-fav-form]');
    if(fForm) fForm.addEventListener('submit',function(ev){
      ev.preventDefault();
      collect();
      var inp=panel.querySelector('[data-fav-name]');
      saveFav(inp?inp.value:'', data);
    });
    [].slice.call(panel.querySelectorAll('[data-fav-apply]')).forEach(function(b){
      b.addEventListener('click',function(){ applyFav(Number(b.getAttribute('data-fav-apply'))); });
    });
    [].slice.call(panel.querySelectorAll('[data-fav-del]')).forEach(function(b){
      b.addEventListener('click',function(){
        if(confirm('¿Eliminar este diseño favorito?')) deleteFav(Number(b.getAttribute('data-fav-del')));
      });
    });
  }
  function toggleHistory(){
    var panel=document.getElementById('srlHistPanel'), bar=document.getElementById('srlEditBar');
    if(!panel) return;
    panel.hidden=!panel.hidden;
    panel.style.display=panel.hidden?'none':'block';
    if(!panel.hidden){
      if(bar){ panel.style.bottom=(bar.getBoundingClientRect().height+28)+'px'; }
      renderHistory();
    }
  }

  function status(msg){
    var el=document.getElementById('srlEditStatus');
    if(el) el.textContent=msg;
  }

  function restore(){
    var pageName=location.pathname.split('/').pop()||'index.html';
    if(!confirm('¿Restablecer solo esta página ('+pageName+') a su contenido original? No afectará a otras páginas. Se guardará una copia en Historial (24h).')) return;
    pushHistory('Antes de restablecer',data);
    try{localStorage.removeItem(KEY);}catch(e){}
    document.dispatchEvent(new CustomEvent('srl:editor-reset'));
    data={text:{},images:{},blocks:{},hidden:{pubs:[]},theme:{},hero:null};
    applyTheme();
    if(window.SRL&&window.SRL.sb){
      status('Restableciendo esta página…');
      deleteMyRemoteKeys(null).then(function(){ location.reload(); }).catch(function(){ location.reload(); });
    }else{
      location.reload();
    }
  }

  /* ===== Ventanita de colores (solo en modo edición) ===== */
  var seleccion=null;
  function bloqueDe(nodo){
    var e=nodo&&(nodo.nodeType===1?nodo:nodo.parentNode);
    return e&&e.closest('[data-edit-key]');
  }
  function recuperar(){
    if(!seleccion||!bloqueDe(seleccion.commonAncestorContainer)){ status('Primero selecciona un texto.'); return null; }
    var sel=window.getSelection();
    sel.removeAllRanges(); sel.addRange(seleccion);
    return bloqueDe(seleccion.commonAncestorContainer);
  }
  function colorTexto(color){
    if(!recuperar()) return;
    if(window.getSelection().isCollapsed){ status('Selecciona las letras que quieres colorear.'); return; }
    document.execCommand('styleWithCSS',false,true);
    document.execCommand('foreColor',false,color);
    seleccion=window.getSelection().getRangeAt(0).cloneRange();
  }
  function formatoTexto(cmd, val){
    if(!recuperar()) return;
    if(window.getSelection().isCollapsed){ status('Selecciona las letras que quieres formatear.'); return; }
    document.execCommand('styleWithCSS',false,true);
    document.execCommand(cmd,false,val||null);
    seleccion=window.getSelection().getRangeAt(0).cloneRange();
  }
  function tamanoTexto(delta){
    if(!recuperar()) return;
    var sel=window.getSelection();
    if(sel.isCollapsed){ status('Selecciona las letras para cambiar su tamaño.'); return; }
    var r=sel.getRangeAt(0);
    var anc=r.commonAncestorContainer.nodeType===1?r.commonAncestorContainer:r.commonAncestorContainer.parentNode;
    var cur=parseFloat(getComputedStyle(anc).fontSize)||16;
    var next=Math.max(11,Math.min(56,Math.round(cur+delta)));
    var sp=document.createElement('span');
    sp.style.fontSize=next+'px';
    sp.appendChild(r.extractContents());
    r.insertNode(sp);
    var nr=document.createRange();
    nr.selectNodeContents(sp);
    sel.removeAllRanges(); sel.addRange(nr);
    seleccion=nr.cloneRange();
  }
  function quitarColor(){
    var el=recuperar(); if(!el) return;
    [el].concat([].slice.call(el.querySelectorAll('[style]'))).forEach(function(n){ n.style.color=''; n.style.backgroundColor=''; n.style.fontSize=''; });
  }
  function colorLinea(color){
    var m=document.querySelector('.hero h1 [data-linea]')||document.querySelector('.hero h1 .mark'); if(!m) return;
    m.setAttribute('data-linea',color);
    pintarLineas(m.parentNode);
  }
  function moverLinea(color){
    var el=recuperar(), titulo=document.querySelector('.hero h1');
    var texto=seleccion&&seleccion.toString().trim();
    if(!el||el!==titulo||!texto){ status('Selecciona una palabra del título principal.'); return; }
    var r=seleccion.cloneRange(), vieja=titulo.querySelector('.mark'), svg=titulo.querySelector('svg.srl-linea, .mark svg');
    if(!svg) return;
    var caja=document.createElement('span');
    caja.className='mark'; caja.setAttribute('data-linea',color);
    svg.remove();
    caja.appendChild(r.extractContents());
    r.insertNode(caja);
    if(vieja&&vieja!==caja){
      [].slice.call(caja.querySelectorAll('.mark')).forEach(quitarCaja);
      if(vieja.parentNode) quitarCaja(vieja);
    }
    caja.appendChild(svg);
    pintarLineas(titulo);
    seleccion=null;
    status('Línea movida. Pulsa «Guardar y publicar».');
  }
  function quitarCaja(n){
    while(n.firstChild) n.parentNode.insertBefore(n.firstChild,n);
    n.remove();
  }
  function panelColores(){
    if(document.getElementById('srlColores')) return;
    var p=document.createElement('div');
    p.id='srlColores';
    p.style.cssText='position:fixed;left:12px;bottom:12px;z-index:9999;width:236px;padding:12px;display:grid;gap:10px;background:#fff;color:#0e283a;border:1px solid #d3dce3;border-radius:14px;box-shadow:0 16px 40px rgba(14,40,58,.24);font:600 12px/1.3 system-ui,sans-serif';
    var campo='display:flex;align-items:center;justify-content:space-between;gap:8px;font-weight:500';
    var boton='padding:7px 9px;border:1px solid #b9c9d4;border-radius:8px;background:#f1f6f9;color:#0e283a;font:600 11.5px system-ui,sans-serif;cursor:pointer';
    var tabBtn='flex:1;padding:6px;border:0;border-radius:8px;font:600 11.5px system-ui,sans-serif;cursor:pointer';
    p.innerHTML=
      '<div style="display:flex;gap:4px;padding:3px;background:#eef3f6;border-radius:10px">'+
        '<button type="button" data-tab="pal" style="'+tabBtn+';background:#fff;color:#0e283a;box-shadow:0 1px 3px rgba(0,0,0,.08)">Paleta</button>'+
        '<button type="button" data-tab="txt" style="'+tabBtn+';background:transparent;color:#4a5d6b">Texto</button>'+
      '</div>'+
      '<div data-pane="pal" style="display:grid;gap:8px">'+
        '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:5px">'+
          THEME_PRESETS.map(function(pr,idx){
            return '<button type="button" data-preset="'+idx+'" title="'+pr.name+'" style="display:flex;align-items:center;gap:4px;padding:5px 6px;border:1px solid #d3dce3;border-radius:8px;background:#fff;cursor:pointer;font:600 10.5px system-ui,sans-serif;color:#0e283a">'+
              '<span style="width:10px;height:10px;border-radius:50%;background:linear-gradient(135deg,'+pr.clay+' 50%,'+pr.amber+' 50%);flex:none"></span>'+
              '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+pr.name+'</span></button>';
          }).join('')+
        '</div>'+
        '<label style="'+campo+'">Acento / barra <input type="color" data-th="clay" value="'+(safeHex((data.theme||{}).clay)||THEME_DEFAULTS.clay)+'"></label>'+
        '<label style="'+campo+'">Secundario / rayita <input type="color" data-th="amber" value="'+(safeHex((data.theme||{}).amber)||THEME_DEFAULTS.amber)+'"></label>'+
        '<label style="'+campo+'">Oscuro / texto <input type="color" data-th="pine" value="'+(safeHex((data.theme||{}).pine)||THEME_DEFAULTS.pine)+'"></label>'+
        '<label style="'+campo+'">Fondo página <input type="color" data-th="oat" value="'+(safeHex((data.theme||{}).oat)||THEME_DEFAULTS.oat)+'"></label>'+
        '<label style="'+campo+'">Tarjetas / cabecera <input type="color" data-th="linen" value="'+(safeHex((data.theme||{}).linen)||THEME_DEFAULTS.linen)+'"></label>'+
        '<label style="'+campo+'">Sombreado <input type="color" data-th="shadow" value="'+(safeHex((data.theme||{}).shadow)||THEME_DEFAULTS.shadow)+'"></label>'+
        '<button type="button" data-b="reset-theme" style="'+boton+'">Paleta original</button>'+
      '</div>'+
      '<div data-pane="txt" style="display:none;gap:8px">'+
        '<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:5px">'+
          '<button type="button" data-fmt="bold" title="Negrita" style="'+boton+';font-weight:800">N</button>'+
          '<button type="button" data-fmt="italic" title="Cursiva" style="'+boton+';font-style:italic">K</button>'+
          '<button type="button" data-fmt="underline" title="Subrayado" style="'+boton+';text-decoration:underline">S</button>'+
          '<button type="button" data-fmt="strikeThrough" title="Tachado" style="'+boton+';text-decoration:line-through">T</button>'+
        '</div>'+
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:5px">'+
          '<button type="button" data-b="smaller" style="'+boton+'">Tamaño A-</button>'+
          '<button type="button" data-b="larger" style="'+boton+'">Tamaño A+</button>'+
        '</div>'+
        '<label style="'+campo+'">Color letras <input type="color" data-c="texto" value="#0a7b94"></label>'+
        '<label style="'+campo+'">Resaltado <input type="color" data-c="fondo" value="#fef08a"></label>'+
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:5px">'+
          '<button type="button" data-b="quitar" style="'+boton+'">Color original</button>'+
          '<button type="button" data-fmt="removeFormat" style="'+boton+'">Limpiar formato</button>'+
        '</div>'+
        '<label style="'+campo+'">Línea título <input type="color" data-c="linea" value="#e9a23b"></label>'+
        '<button type="button" data-b="mover" style="'+boton+'">Poner línea en la selección</button>'+
      '</div>';
    document.body.appendChild(p);
    var syncInputs=function(){
      var t=data.theme||{};
      ['clay','amber','pine','oat','linen','shadow'].forEach(function(k){
        var inp=p.querySelector('[data-th="'+k+'"]');
        if(inp) inp.value=safeHex(t[k])||THEME_DEFAULTS[k];
      });
    };
    var tabs=p.querySelectorAll('[data-tab]'), panes=p.querySelectorAll('[data-pane]');
    [].slice.call(tabs).forEach(function(tb){
      tb.addEventListener('click',function(){
        var id=tb.getAttribute('data-tab');
        [].slice.call(tabs).forEach(function(x){
          var on=x===tb;
          x.style.background=on?'#fff':'transparent';
          x.style.color=on?'#0e283a':'#4a5d6b';
          x.style.boxShadow=on?'0 1px 3px rgba(0,0,0,.08)':'none';
        });
        [].slice.call(panes).forEach(function(pn){ pn.style.display=(pn.getAttribute('data-pane')===id)?'grid':'none'; });
      });
    });
    [].slice.call(p.querySelectorAll('[data-preset]')).forEach(function(btn){
      btn.addEventListener('click',function(){
        var pr=THEME_PRESETS[Number(btn.getAttribute('data-preset'))];
        if(!pr) return;
        data.theme={clay:pr.clay,amber:pr.amber,pine:pr.pine,oat:pr.oat,linen:pr.linen,shadow:pr.shadow};
        applyTheme(); syncInputs(); writeLocal();
        status('Paleta «'+pr.name+'» aplicada. Pulsa «Guardar y publicar».');
      });
    });
    ['clay','amber','pine','oat','linen','shadow'].forEach(function(k){
      var inp=p.querySelector('[data-th="'+k+'"]');
      if(!inp) return;
      inp.addEventListener('input',function(){
        data.theme=data.theme||{};
        data.theme[k]=safeHex(inp.value);
        applyTheme(); writeLocal();
      });
    });
    p.querySelector('[data-b="reset-theme"]').addEventListener('click',function(){
      data.theme={}; applyTheme(); syncInputs(); writeLocal();
      status('Paleta original restaurada. Pulsa «Guardar y publicar».');
    });
    var linea=p.querySelector('[data-c="linea"]');
    var actual=document.querySelector('.hero h1 [data-linea]');
    if(actual) linea.value=actual.getAttribute('data-linea');
    document.addEventListener('selectionchange',function(){
      var sel=window.getSelection();
      if(sel.rangeCount&&bloqueDe(sel.getRangeAt(0).commonAncestorContainer)) seleccion=sel.getRangeAt(0).cloneRange();
    });
    p.addEventListener('mousedown',function(e){ if(e.target.tagName==='BUTTON') e.preventDefault(); });
    p.querySelector('[data-c="texto"]').addEventListener('change',function(){ colorTexto(this.value); });
    p.querySelector('[data-c="fondo"]').addEventListener('change',function(){ formatoTexto('hiliteColor',this.value); });
    [].slice.call(p.querySelectorAll('[data-fmt]')).forEach(function(b){
      b.addEventListener('click',function(){ formatoTexto(b.getAttribute('data-fmt')); });
    });
    p.querySelector('[data-b="smaller"]').addEventListener('click',function(){ tamanoTexto(-2); });
    p.querySelector('[data-b="larger"]').addEventListener('click',function(){ tamanoTexto(2); });
    linea.addEventListener('input',function(){ colorLinea(this.value); });
    p.querySelector('[data-b="quitar"]').addEventListener('click',quitarColor);
    p.querySelector('[data-b="mover"]').addEventListener('click',function(){ moverLinea(linea.value); });
  }

  function setupTagEditors(){
    [].slice.call(document.querySelectorAll('main .person-tags')).forEach(function(ul){
      if(!ul._tagBound){
        ul._tagBound=true;
        var handler = function(ev){
          if(!editing) return;
          var t = (ev.target && ev.target.nodeType===1) ? ev.target : (ev.target && ev.target.parentElement);
          if(!t || !t.closest) return;
          var del = t.closest('.tag-del');
          if(del){
            ev.preventDefault(); ev.stopPropagation();
            var li=del.closest('li');
            if(li) li.remove();
            return;
          }
          var add = t.closest('.tag-add');
          if(add){
            ev.preventDefault(); ev.stopPropagation();
            if(ul._adding) return;
            ul._adding = true;
            var li=document.createElement('li');
            li.textContent='Nueva etiqueta';
            li.setAttribute('contenteditable','true');
            li.setAttribute('spellcheck','false');
            makeTagRemovable(li);
            ul.insertBefore(li, add);
            setTimeout(function(){ ul._adding=false; try{ li.focus(); }catch(e){} }, 0);
            return;
          }
        };
        ul.addEventListener('mousedown', handler);
        ul.addEventListener('click', function(ev){
          var t = (ev.target && ev.target.nodeType===1) ? ev.target : (ev.target && ev.target.parentElement);
          if(t && t.closest && (t.closest('.tag-del') || t.closest('.tag-add'))){ ev.preventDefault(); ev.stopPropagation(); }
        });
      }
      Array.prototype.forEach.call(ul.querySelectorAll('li'), function(li){ makeTagRemovable(li); });
      if(!ul.querySelector('.tag-add')){
        var add=document.createElement('button');
        add.type='button';
        add.className='tag-add';
        add.textContent='+';
        add.title='Agregar etiqueta';
        add.setAttribute('contenteditable','false');
        ul.appendChild(add);
      }
    });
  }
  function makeTagRemovable(li){
    li.setAttribute('contenteditable','true');
    li.setAttribute('spellcheck','false');
    if(li.querySelector('.tag-del')) return;
    var b=document.createElement('button');
    b.type='button'; b.className='tag-del'; b.textContent='×'; b.title='Eliminar';
    b.setAttribute('contenteditable','false');
    li.appendChild(b);
  }
  function setupMovableCards(){
    var sels = ['.team-grid > article.person', '.founder-grid > .founder'];
    sels.forEach(function(sel){
      [].slice.call(document.querySelectorAll(sel)).forEach(function(card){
        if(card.querySelector('.move-controls')) return;
        card.style.position = card.style.position || 'relative';
        var box=document.createElement('div');
        box.className='move-controls';
        box.setAttribute('contenteditable','false');
        box.innerHTML = '<button type="button" class="move-btn" data-dir="up" title="Mover arriba">↑</button>'+
                        '<button type="button" class="move-btn" data-dir="down" title="Mover abajo">↓</button>';
        box.addEventListener('click', function(ev){
          var btn = ev.target.closest('.move-btn');
          if(!btn) return;
          ev.preventDefault(); ev.stopPropagation();
          var dir = btn.getAttribute('data-dir');
          var parent = card.parentElement;
          if(!parent) return;
          if(dir==='up' && card.previousElementSibling) parent.insertBefore(card, card.previousElementSibling);
          if(dir==='down' && card.nextElementSibling) parent.insertBefore(card.nextElementSibling, card);
        });
        card.appendChild(box);
      });
    });
  }

  /* ===== Manuscritos visibles en #homeResults: ocultar manualmente + texto editable ===== */
  function markText(el){
    if(!el) return;
    if(!originales.has(el)) originales.set(el,el.innerHTML);
    var k=pathKey(el,'t');
    el.setAttribute('contenteditable','true');
    el.setAttribute('spellcheck','false');
    el.setAttribute('data-edit-key',k);
    if(typeof data.text[k]==='string') putText(el,sanitize(data.text[k]));
  }
  function reloadHomeResults(){
    var root=document.getElementById('homeResults');
    if(!root||!(window.SRL&&window.SRL.sb)) return;
    var stTag={publicado:['Publicado','tag sage'],aceptado:['Aceptado','tag'],congreso:['Congreso','tag clay']};
    var esc=function(s){ return String(s==null?'':s).replace(/[&<>"']/g,function(c){
      return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];
    }); };
    window.SRL.sb.from('publicaciones').select('t,a,v,y,st,line,created_at').order('created_at',{ascending:false}).limit(20).then(function(r){
      if(r.error||!Array.isArray(r.data)||!r.data.length) return;
      var items=r.data.map(function(p,i){
        var s=stTag[p.st]||stTag.publicado;
        var pk=String(p.created_at||'')+'|'+String(p.t||'')+'|'+String(p.y||'');
        return '<li data-pub-key="'+esc(pk)+'"><a class="pub-row" href="repositorio.html">'+
          '<span class="pub-title"><b>'+esc(p.t)+'</b><small>'+esc(p.a||'')+'</small></span>'+
          '<span class="pub-journal">'+esc(p.line||'')+(p.y?' \u00b7 '+esc(p.y):'')+'</span>'+
          '<span class="'+s[1]+'">'+s[0]+'</span>'+
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>'+
        '</a></li>';
      }).join('');
      var anim=r.data.length>=2;
      var loop=items+(anim?items:'');
      root.innerHTML='<div class="empty-panel"><b>Manuscritos enviados</b><p style="margin-bottom:18px">Trabajos registrados en la liga, del m\u00e1s reciente al m\u00e1s antiguo.</p><div class="manuscript-scroll"><ul class="pub-list manuscript-track'+(anim?' is-animated':'')+'">'+loop+'</ul></div></div>';
    }).catch(function(){});
  }
  function syncHomeResults(){
    var root=document.getElementById('homeResults');
    if(!root) return;
    var hidden=(data.hidden&&Array.isArray(data.hidden.pubs))?data.hidden.pubs:[];
    [].slice.call(root.querySelectorAll('.pub-list>li[data-pub-key]')).forEach(function(li){
      var k=li.getAttribute('data-pub-key');
      if(hidden.indexOf(k)>=0){ li.remove(); return; }
      if(editing&&!li.querySelector('.pub-hide')){
        var b=document.createElement('button');
        b.type='button'; b.className='pub-hide'; b.textContent='\u00d7';
        b.title='Quitar este manuscrito de la lista';
        b.setAttribute('contenteditable','false');
        b.addEventListener('click',function(ev){
          ev.preventDefault(); ev.stopPropagation();
          if(hidden.indexOf(k)<0){ hidden.push(k); data.hidden.pubs=hidden; }
          li.remove(); writeLocal();
          status('Manuscrito ocultado. Pulsa \u00abGuardar y publicar\u00bb.');
          syncHomeResults();
        });
        li.appendChild(b);
      }
    });
    if(!editing) return;
    [].slice.call(root.querySelectorAll('.empty-panel b,.empty-panel p,.pub-title b,.pub-title small,.pub-journal')).forEach(markText);
    var panel=root.querySelector('.empty-panel');
    if(panel){
      var bar=panel.querySelector('.pub-edit-actions');
      if(!bar){
        bar=document.createElement('div');
        bar.className='pub-edit-actions';
        bar.style.cssText='display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:14px';
        var addBtn=document.createElement('button');
        addBtn.type='button'; addBtn.className='pub-restore'; addBtn.style.marginTop='0';
        addBtn.textContent='+ Agregar tarjeta';
        addBtn.addEventListener('click',function(ev){
          ev.preventDefault(); ev.stopPropagation();
          openPubPicker();
        });
        bar.appendChild(addBtn);
        panel.appendChild(bar);
      }
      var restBtn=bar.querySelector('.pub-restore-all');
      if(hidden.length&&!restBtn){
        restBtn=document.createElement('button');
        restBtn.type='button'; restBtn.className='pub-restore pub-restore-all'; restBtn.style.marginTop='0';
        restBtn.textContent='Mostrar todos ('+hidden.length+' ocultos)';
        restBtn.addEventListener('click',function(ev){
          ev.preventDefault(); ev.stopPropagation();
          data.hidden.pubs=[]; writeLocal();
          reloadHomeResults();
          status('Manuscritos restaurados. Pulsa \u00abGuardar y publicar\u00bb.');
        });
        bar.appendChild(restBtn);
      }else if(restBtn){
        if(!hidden.length) restBtn.remove();
        else restBtn.textContent='Mostrar todos ('+hidden.length+' ocultos)';
      }
    }
  }
  function openPubPicker(){
    var box=document.getElementById('srlPubPicker');
    if(!box){
      box=document.createElement('div');
      box.id='srlPubPicker';
      box.style.cssText='position:fixed;left:50%;top:50%;z-index:140;transform:translate(-50%,-50%);width:min(480px,calc(100vw - 32px));max-height:min(70vh,520px);overflow:auto;padding:18px;background:#fff;color:#0e283a;border:1px solid #b9c9d4;border-radius:16px;box-shadow:0 24px 60px rgba(14,40,58,.32);font:500 13px/1.4 system-ui,sans-serif';
      document.body.appendChild(box);
    }
    box.hidden=false;
    box.innerHTML='<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px"><b>Manuscritos disponibles</b><button type="button" data-pp-close style="border:0;background:none;font:inherit;font-size:18px;cursor:pointer">×</button></div><p style="margin:0;color:#4a5d6b">Cargando manuscritos…</p>';
    box.querySelector('[data-pp-close]').addEventListener('click',function(){ box.hidden=true; });
    if(!(window.SRL&&window.SRL.sb)){ box.querySelector('p').textContent='Sin conexión a Supabase.'; return; }
    window.SRL.sb.from('publicaciones').select('t,a,v,y,st,line,created_at').order('created_at',{ascending:false}).limit(40).then(function(r){
      if(r.error||!Array.isArray(r.data)||!r.data.length){
        box.innerHTML='<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px"><b>Manuscritos disponibles</b><button type="button" data-pp-close style="border:0;background:none;font:inherit;font-size:18px;cursor:pointer">×</button></div><p style="margin:0;color:#4a5d6b">No hay manuscritos registrados aún.</p>';
        box.querySelector('[data-pp-close]').addEventListener('click',function(){ box.hidden=true; });
        return;
      }
      var hidden=(data.hidden&&Array.isArray(data.hidden.pubs))?data.hidden.pubs:[];
      var esc=function(s){ return String(s==null?'':s).replace(/[&<>"']/g,function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); };
      var listHtml=r.data.map(function(p){
        var pk=String(p.created_at||'')+'|'+String(p.t||'')+'|'+String(p.y||'');
        var isHidden=hidden.indexOf(pk)>=0;
        return '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px;border:1px solid #d3dce3;border-radius:10px;background:'+(isHidden?'#f8fbfc':'#fff')+'">'+
          '<div style="min-width:0"><b style="display:block;font-size:13px">'+esc(p.t)+'</b><small style="color:#4a5d6b">'+esc(p.a||'')+(p.line?' · '+esc(p.line):'')+(p.y?' · '+esc(p.y):'')+'</small></div>'+
          (isHidden
            ? '<button type="button" data-pp-add="'+esc(pk)+'" style="flex:none;padding:6px 12px;border:0;border-radius:999px;background:#0a7b94;color:#fff;font:600 11.5px system-ui,sans-serif;cursor:pointer">+ Agregar</button>'
            : '<span style="flex:none;font-size:11px;font-weight:700;color:#2e7d5b">Ya visible</span>')+
        '</div>';
      }).join('');
      box.innerHTML='<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px"><b>Manuscritos disponibles ('+r.data.length+')</b><button type="button" data-pp-close style="border:0;background:none;font:inherit;font-size:18px;cursor:pointer">×</button></div>'+
        '<div style="display:grid;gap:8px">'+listHtml+'</div>';
      box.querySelector('[data-pp-close]').addEventListener('click',function(){ box.hidden=true; });
      [].slice.call(box.querySelectorAll('[data-pp-add]')).forEach(function(b){
        b.addEventListener('click',function(){
          var pk=b.getAttribute('data-pp-add');
          var i=hidden.indexOf(pk);
          if(i>=0) hidden.splice(i,1);
          data.hidden.pubs=hidden; writeLocal();
          reloadHomeResults();
          status('Manuscrito agregado. Pulsa «Guardar y publicar».');
          openPubPicker();
        });
      });
    }).catch(function(){});
  }
  function watchHome(){
    var root=document.getElementById('homeResults');
    if(!root||root._srlObserved) return;
    root._srlObserved=true;
    var timer=null;
    new MutationObserver(function(){
      if(!editing && !(data.hidden&&data.hidden.pubs&&data.hidden.pubs.length)) return;
      if(timer) clearTimeout(timer);
      timer=setTimeout(syncHomeResults,0);
    }).observe(root,{childList:true,subtree:true});
  }
  function syncLineDetail(){
    var ld=document.getElementById('lineDetail');
    if(!ld||!editing) return;
    ld.setAttribute('contenteditable','true');
    ld.setAttribute('spellcheck','false');
    ld.setAttribute('data-edit-key',activeLineKey());
    var route=ld.querySelector('.lc-route');
    if(route){
      route.setAttribute('contenteditable','true');
      route.setAttribute('spellcheck','false');
    }
  }

  function enable(){
    if(editing) return;
    editing=true;
    try{ localStorage.setItem('srl_edit','1'); }catch(e){}
    if(!readHistory().length){
      pushHistory('Estado al abrir',data);
    }
    document.body.classList.add('editing');
    panelColores();
    textEls().forEach(function(el,i){
      el.setAttribute('contenteditable','true');
      el.setAttribute('spellcheck','false');
      el.setAttribute('data-edit-key',pathKey(el,'t'));
    });
    syncLineDetail();
    syncHomeResults();
    imgEls().forEach(function(el,i){
      el.setAttribute('data-editable-img','true');
      el.addEventListener('click',function(ev){
        if(!editing) return;
        ev.preventDefault();
        currentImg=el;
        var input=document.getElementById('srlImgInput');
        if(input){ input.value=''; input.click(); }
      });
    });
    setupTagEditors();
    setupMovableCards();
    var bar=document.getElementById('srlEditBar');
    if(bar) bar.classList.add('on');
    document.dispatchEvent(new CustomEvent('srl:editor-state',{detail:{editing:true}}));
    status('Haz clic en un texto para editarlo o en una imagen para reemplazarla. En etiquetas usa + para agregar y × para quitar.');
  }

  function init(){
    recordar();
    readLocal();
    apply();
    loadRemote();
    subscribeRemote();
    watchHome();
    document.addEventListener('srl:line-detail-render',function(){
      if(!editing) return;
      applyBlocks();
      syncLineDetail();
    });

    if(!document.getElementById('srlEditBar')){
      var bar=document.createElement('div');
      bar.className='edit-bar';
      bar.id='srlEditBar';
      bar.setAttribute('role','region');
      bar.setAttribute('aria-label','Editor del sitio');
      bar.innerHTML='<b>Modo edición</b><small id="srlEditStatus"></small>'+
        (document.getElementById('heroMgrBtn')?'<button class="btn l" type="button" data-edit-hero>Portada e imágenes</button>':'')+
        '<button class="btn" type="button" data-edit-save>Guardar y publicar</button>'+
        '<button class="btn l" type="button" data-edit-history>Historial y favoritos</button>'+
        '<button class="btn l" type="button" data-edit-reset>Restablecer</button>'+
        '<button class="btn l" type="button" data-edit-exit>Salir</button>';
      document.body.appendChild(bar);
      var hist=document.createElement('div');
      hist.id='srlHistPanel';
      hist.hidden=true;
      hist.style.cssText='display:none;position:fixed;left:50%;bottom:112px;z-index:150;transform:translateX(-50%);width:min(380px,calc(100vw - 24px));max-height:55vh;overflow:auto;padding:14px;background:#fff;color:#0e283a;border:1px solid #b9c9d4;border-radius:14px;box-shadow:0 18px 50px rgba(14,40,58,.25);font:500 13px/1.4 system-ui,sans-serif';
      document.body.appendChild(hist);
      var input=document.createElement('input');
      input.type='file'; input.accept='image/*'; input.id='srlImgInput'; input.hidden=true;
      document.body.appendChild(input);

      var heroBtn=bar.querySelector('[data-edit-hero]');
      if(heroBtn) heroBtn.addEventListener('click',function(){
        var mgrBtn=document.getElementById('heroMgrBtn');
        if(mgrBtn) mgrBtn.click();
      });
      bar.querySelector('[data-edit-save]').addEventListener('click',save);
      bar.querySelector('[data-edit-history]').addEventListener('click',toggleHistory);
      bar.querySelector('[data-edit-reset]').addEventListener('click',restore);
      bar.querySelector('[data-edit-exit]').addEventListener('click',function(){
        try{localStorage.removeItem('srl_edit');}catch(e){}
        try{
          var next=new URL(location.href);
          next.searchParams.delete('edit');
          location.href=next.pathname+next.search+next.hash;
        }catch(e){
          location.href=location.pathname+location.hash;
        }
      });
      input.addEventListener('change',function(){
        var file=input.files&&input.files[0];
        if(!file||!currentImg) return;
        var reader=new FileReader();
        reader.onload=function(){
          var img=new Image();
          img.onload=function(){
            var max=1200, w=img.width, h=img.height;
            if(w>max){ h=Math.round(h*max/w); w=max; }
            var c=document.createElement('canvas'); c.width=w; c.height=h;
            c.getContext('2d').drawImage(img,0,0,w,h);
            var url=c.toDataURL('image/jpeg',.82);
            var key=pathKey(currentImg,'i');
            data.images[key]=url;
            setImage(currentImg,url);
            status('Imagen lista. Pulsa «Guardar y publicar».');
          };
          img.src=reader.result;
        };
        reader.readAsDataURL(file);
      });
    }

    function isGlobalAdmin(user){
      return !!(user&&user.rol==='admin'&&!user.esp);
    }
    function maybeEnable(){
      var keep=false;
      try{ keep=localStorage.getItem('srl_edit')==='1'; }catch(e){}
      var wantsEdit=/[?&]edit=1/.test(location.search)||keep;
      var user=window.SRL_SITE;
      if(wantsEdit&&isGlobalAdmin(user)) enable();
      else if(/[?&]edit=1/.test(location.search)&&user&&!isGlobalAdmin(user)) status('Solo un administrador general o administrativo puede editar esta página.');
    }
    document.addEventListener('click',function(ev){
      var a=ev.target&&ev.target.closest?ev.target.closest('a[href*="?edit=1"],a[href*="&edit=1"]'):null;
      if(!a) return;
      var url;
      try{ url=new URL(a.href,location.href); }catch(e){ return; }
      var norm=function(p){ return (p||'/').replace(/\/index\.html$/i,'/'); };
      if(url.origin!==location.origin||norm(url.pathname)!==norm(location.pathname)) return;
      ev.preventDefault();
      var prof=document.getElementById('profile');
      if(prof){
        prof.classList.remove('open');
        var pb=prof.querySelector('.profile-btn');
        if(pb) pb.setAttribute('aria-expanded','false');
      }
      if(isGlobalAdmin(window.SRL_SITE)){
        enable();
        try{
          var next=new URL(location.href);
          next.searchParams.set('edit','1');
          history.replaceState(null,'',next.pathname+next.search+next.hash);
        }catch(e){}
      }else if(window.SRL_SITE){
        status('Solo un administrador general o administrativo puede editar esta página.');
      }
    });
    if(window.SRL_SITE!==undefined) maybeEnable();
    document.addEventListener('srl:session',function(){ maybeEnable(); });
  }

  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',init);
  else init();
})();
