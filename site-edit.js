/* Editor del sitio público.
   - Los cambios se guardan en Supabase (tabla site_content) y se cachean en este navegador.
   - Solo un administrador autenticado puede activar el modo edición (?edit=1).
   - El contenido guardado se sanea antes de publicarse para evitar inyección de scripts. */
(function(){
  'use strict';
  var KEY='srl_site_edits_v2', TABLE='site_content';
  var TEXT_SEL=[
    'main h1','main h2','main h3','main .eyebrow','main .hero-lead','main .sec-intro',
    'main .lead','main .person-badge','main .person-role','main .person-bio','main .person-tags li',
    'main .step h3','main .step p','main .route h3','main .route>p','main .route li','main .route-note',
    'main .result-kicker','main .result-who','main .metric-label','main .result-foot',
    'main .pub-head h3','main .pub-title b','main .pub-title small','main .pub-journal',
    'main .contact-note','main .form-foot .form-note',
    'footer .foot-statement p','footer .foot-brand p','footer .foot-col h3','footer .foot-col li',
    'footer .foot-legal span','header .nav-link','header .nav-btn'
  ].join(',');
  var IMG_SEL='main img';

  var data={text:{},images:{}};
  var editing=false, currentImg=null;

  function readLocal(){
    try{
      var o=JSON.parse(localStorage.getItem(KEY));
      if(o&&typeof o==='object'){
        data.text=o.text||{}; data.images=o.images||{};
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
  /* Cambia el texto sin perder los adornos SVG (como el subrayado del título). */
  function putText(el,html){
<<<<<<< HEAD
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
  function pintarLineas(el){
    [].slice.call(el.querySelectorAll('[data-linea]')).forEach(function(m){
      var path=m.querySelector('svg path');
      if(path) path.style.stroke=m.getAttribute('data-linea');
    });
=======
    /* Si el texto no cambió, se deja el original con sus enlaces y adornos. */
    var tmp=document.createElement('div'); tmp.innerHTML=html;
    var actual=el.cloneNode(true);
    [].slice.call(actual.querySelectorAll('svg')).forEach(function(n){ n.remove(); });
    var plano=function(n){ return n.textContent.replace(/\s+/g,' ').trim(); };
    if(plano(tmp)===plano(actual)) return;
    var deco=[].slice.call(el.querySelectorAll('svg')).map(function(svg){
      return {svg:svg, cls:svg.parentNode===el?'':String(svg.parentNode.className).split(' ')[0]};
    });
    el.innerHTML=html;
    deco.forEach(function(d){
      var box=d.cls?el.querySelector('.'+d.cls):el;
      if(box) box.appendChild(d.svg);
    });
>>>>>>> parent of d5b4b7f (Commit)
  }
  function apply(){
    textEls().forEach(function(el,i){
      var v=data.text['t'+i];
      if(typeof v==='string') putText(el,sanitize(v));
    });
    imgEls().forEach(function(el,i){
      var v=safeImage(data.images['i'+i]);
      if(v) el.src=v;
    });
  }

  /* Sanea el HTML editable: solo formato en línea, sin scripts ni atributos peligrosos. */
  function sanitize(html){
    var allowed={B:1,I:1,EM:1,STRONG:1,BR:1,SPAN:1,SMALL:1,SUP:1,SUB:1,MARK:1,A:1};
    var box=document.createElement('div');
    box.innerHTML=html;
    [].slice.call(box.querySelectorAll('script,style,iframe,object,embed,link,meta,form,input,button,textarea,select,svg')).forEach(function(n){ n.remove(); });
    [].slice.call(box.querySelectorAll('*')).forEach(function(n){
      var color=n.style&&n.style.color;
      [].slice.call(n.attributes).forEach(function(a){
        if(a.name==='data-linea'&&/^#[0-9a-f]{6}$/i.test(a.value)) return;
        if(n.tagName==='A'){
          if(a.name==='target'||a.name==='rel') return;
          if(a.name==='href'&&/^(https?:|mailto:|tel:|#|[\w-]+\.html)/i.test(a.value)) return;
        }
        if(a.name!=='class'||!(n.className||'').split(/\s+/).every(function(c){return /^[a-z0-9_-]+$/i.test(c);})) n.removeAttribute(a.name);
      });
      if(color) n.setAttribute('style','color: '+color);
      if(!allowed[n.tagName]){
        while(n.firstChild) n.parentNode.insertBefore(n.firstChild,n);
        n.parentNode.removeChild(n);
      }
    });
    return box.innerHTML;
  }

  function loadRemote(){
    if(!(window.SRL&&window.SRL.sb)) return;
    window.SRL.sb.from(TABLE).select('key,value').then(function(r){
      if(r.error||!Array.isArray(r.data)) return;
      var changed=false;
      r.data.forEach(function(row){
        if(!row||typeof row.key!=='string') return;
        var m=/^v2_([ti]\d+)$/.exec(row.key); if(!m) return;
        if(m[1][0]==='t'){ data.text[m[1]]=row.value; changed=true; }
        else { data.images[m[1]]=safeImage(row.value); changed=true; }
      });
      if(changed){ apply(); writeLocal(); }
    }).catch(function(){});
  }

  function collect(){
    textEls().forEach(function(el,i){
      if(el.style.color){
        var todo=document.createElement('span'); todo.style.color=el.style.color;
        while(el.firstChild) todo.appendChild(el.firstChild);
        el.appendChild(todo); el.style.color='';
      }
      var v=sanitize(el.innerHTML);
      if(v!==el.innerHTML) putText(el,v);
      data.text['t'+i]=v;
    });
  }

  function save(){
    collect();
    writeLocal();
    if(!(window.SRL&&window.SRL.sb)){ status('Guardado en este navegador.'); return; }
    var rows=[];
    Object.keys(data.text).forEach(function(k){ rows.push({key:'v2_'+k,value:data.text[k]}); });
    Object.keys(data.images).forEach(function(k){ if(safeImage(data.images[k])) rows.push({key:'v2_'+k,value:data.images[k]}); });
    if(!rows.length){ status('No hay cambios que guardar.'); return; }
    status('Guardando…');
    window.SRL.sb.from(TABLE).upsert(rows,{onConflict:'key'}).then(function(r){
      if(r.error){ status('No se pudo publicar. Revisa la política de site_content.'); return; }
      status('Publicado para todos los visitantes.');
    }).catch(function(){ status('No se pudo publicar. Revisa tu conexión.'); });
  }

  function status(msg){
    var el=document.getElementById('srlEditStatus');
    if(el) el.textContent=msg;
  }

  function restore(){
    if(!confirm('¿Restablecer todo el contenido editado del sitio? Esta acción no se puede deshacer.')) return;
    try{localStorage.removeItem(KEY);}catch(e){}
    data={text:{},images:{}};
    if(window.SRL&&window.SRL.sb){
      window.SRL.sb.from(TABLE).delete().neq('key','').then(function(){ location.reload(); }).catch(function(){ location.reload(); });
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
  function quitarColor(){
    var el=recuperar(); if(!el) return;
    [el].concat([].slice.call(el.querySelectorAll('[style]'))).forEach(function(n){ n.style.color=''; });
  }
  function colorLinea(color){
    var m=document.querySelector('.hero h1 .mark'); if(!m) return;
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
    p.style.cssText='position:fixed;left:12px;bottom:12px;z-index:9999;width:178px;padding:14px;display:grid;gap:10px;background:#fff;color:#0e283a;border:1px solid #d3dce3;border-radius:12px;box-shadow:0 10px 30px rgba(14,40,58,.25);font:600 12px/1.3 system-ui,sans-serif';
    var campo='display:flex;align-items:center;justify-content:space-between;gap:8px';
    var boton='padding:7px;border:1px solid #9fb0bd;border-radius:8px;background:#f1f6f9;color:#0e283a;font:inherit;cursor:pointer';
    p.innerHTML='<b>Colores</b>'+
      '<label style="'+campo+'">Letras <input type="color" data-c="texto" value="#0a7b94"></label>'+
      '<button type="button" data-b="quitar" style="'+boton+'">Color original</button>'+
      '<label style="'+campo+'">Línea <input type="color" data-c="linea" value="#e9a23b"></label>'+
      '<button type="button" data-b="mover" style="'+boton+'">Poner línea en la selección</button>';
    document.body.appendChild(p);
    var linea=p.querySelector('[data-c="linea"]');
    var actual=document.querySelector('.hero h1 [data-linea]');
    if(actual) linea.value=actual.getAttribute('data-linea');
    document.addEventListener('selectionchange',function(){
      var sel=window.getSelection();
      if(sel.rangeCount&&bloqueDe(sel.getRangeAt(0).commonAncestorContainer)) seleccion=sel.getRangeAt(0).cloneRange();
    });
    p.addEventListener('mousedown',function(e){ if(e.target.tagName==='BUTTON') e.preventDefault(); });
    p.querySelector('[data-c="texto"]').addEventListener('change',function(){ colorTexto(this.value); });
    linea.addEventListener('input',function(){ colorLinea(this.value); });
    p.querySelector('[data-b="quitar"]').addEventListener('click',quitarColor);
    p.querySelector('[data-b="mover"]').addEventListener('click',function(){ moverLinea(linea.value); });
  }

  function enable(){
    if(editing) return;
    editing=true;
    document.body.classList.add('editing');
    panelColores();
    textEls().forEach(function(el,i){
      el.setAttribute('contenteditable','true');
      el.setAttribute('spellcheck','false');
      el.setAttribute('data-edit-key','t'+i);
    });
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
    var bar=document.getElementById('srlEditBar');
    if(bar) bar.classList.add('on');
    status('Haz clic en un texto para editarlo o en una imagen para reemplazarla.');
  }

  function init(){
    readLocal();
    apply();
    loadRemote();

    if(!document.getElementById('srlEditBar')){
      var bar=document.createElement('div');
      bar.className='edit-bar';
      bar.id='srlEditBar';
      bar.setAttribute('role','region');
      bar.setAttribute('aria-label','Editor del sitio');
      bar.innerHTML='<b>Modo edición</b><small id="srlEditStatus"></small>'+
        '<button class="btn" type="button" data-edit-save>Guardar y publicar</button>'+
        '<button class="btn l" type="button" data-edit-reset>Restablecer</button>'+
        '<button class="btn l" type="button" data-edit-exit>Salir</button>';
      document.body.appendChild(bar);
      var input=document.createElement('input');
      input.type='file'; input.accept='image/*'; input.id='srlImgInput'; input.hidden=true;
      document.body.appendChild(input);

      bar.querySelector('[data-edit-save]').addEventListener('click',save);
      bar.querySelector('[data-edit-reset]').addEventListener('click',restore);
      bar.querySelector('[data-edit-exit]').addEventListener('click',function(){
        try{localStorage.removeItem('srl_edit');}catch(e){}
        location.href=location.pathname;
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
            var key=currentImg.getAttribute('data-edit-key-img')||'i'+imgEls().indexOf(currentImg);
            currentImg.setAttribute('data-edit-key-img',key);
            data.images[key]=url;
            currentImg.src=url;
            status('Imagen lista. Pulsa «Guardar y publicar».');
          };
          img.src=reader.result;
        };
        reader.readAsDataURL(file);
      });
    }

    function maybeEnable(){
      var wantsEdit=/[?&]edit=1/.test(location.search);
      var user=window.SRL_SITE;
      if(wantsEdit&&user&&user.rol==='admin') enable();
      else if(wantsEdit&&user&&user.rol!=='admin') status('Solo un administrador puede editar el sitio.');
    }
    if(window.SRL_SITE!==undefined) maybeEnable();
    document.addEventListener('srl:session',function(){ maybeEnable(); });
  }

  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',init);
  else init();
})();
