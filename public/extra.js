// Diet and Gym tabs
(function(){
  function $(id){ return document.getElementById(id); }
  function iso(d){ var m=d.getMonth()+1, x=d.getDate(); return d.getFullYear()+'-'+(m<10?'0':'')+m+'-'+(x<10?'0':'')+x; }
  function api(method,url,body){
    return fetch(url,{method:method,headers:{'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined})
      .then(function(r){ return r.json().catch(function(){return null;}).then(function(d){
        if(!r.ok) throw new Error(d&&d.error ? d.error : 'The server is out of date. Press Ctrl+C in the terminal, then run: npm start');
        return d; }); })
      .catch(function(e){ if(e instanceof TypeError) throw new Error('Cannot reach the server. Open http://localhost:3000 (not the file) and make sure npm start is running.'); throw e; });
  }
  function li(left, onDelete, label){
    var item=document.createElement('li'); item.className='item';
    var l=document.createElement('div'); l.appendChild(left); item.appendChild(l);
    if(onDelete){ var b=document.createElement('button'); b.className='del'; b.type='button'; b.textContent='Delete'; b.setAttribute('aria-label','Delete '+label); b.onclick=onDelete; item.appendChild(b); }
    return item;
  }
  function tagged(tag, rest){ var f=document.createDocumentFragment(), t=document.createElement('span'); t.className='tag'; t.textContent=tag; f.appendChild(t); f.appendChild(document.createTextNode(rest)); return f; }
  function empty(ul,msg){ ul.innerHTML=''; var p=document.createElement('p'); p.className='empty-msg'; p.textContent=msg; ul.appendChild(p); }

  // tabs
  var loaded={};
  document.querySelectorAll('[data-tab]').forEach(function(btn){
    btn.addEventListener('click', function(){
      document.querySelectorAll('[data-tab]').forEach(function(b){ b.classList.toggle('on', b===btn); });
      ['dash','diet','gym'].forEach(function(t){ $('tab-'+t).hidden = t!==btn.dataset.tab; });
      if(!loaded[btn.dataset.tab]){ loaded[btn.dataset.tab]=1; if(btn.dataset.tab==='diet') loadDiet(); if(btn.dataset.tab==='gym') loadGym(); }
    });
  });

  // ---------- Diet ----------
  var targets={kcal:2000,protein:100,carbs:250,fat:65}, meals=[];
  $('ddate').value=iso(new Date());
  $('ddate').addEventListener('change', loadDiet);

  function loadDiet(){
    Promise.all([api('GET','/api/targets'), api('GET','/api/meals?date='+$('ddate').value)])
      .then(function(r){ targets=r[0]; meals=r[1]; renderDiet(); })
      .catch(function(e){ $('mmsg').textContent=e.message; });
  }

  function renderDiet(){
    var tot={kcal:0,protein:0,carbs:0,fat:0};
    meals.forEach(function(m){ tot.kcal+=m.kcal; tot.protein+=m.protein; tot.carbs+=m.carbs; tot.fat+=m.fat; });
    var box=$('macros'); box.innerHTML='';
    [['Calories','kcal',' kcal'],['Protein','protein',' g'],['Carbs','carbs',' g'],['Fat','fat',' g']].forEach(function(r){
      var v=Math.round(tot[r[1]]), t=targets[r[1]], d=document.createElement('div'); d.className='m';
      d.innerHTML='<div class="top"><span></span><span></span></div><div class="progress'+(v>t?' over':'')+'"><i></i></div>';
      d.querySelector('span').textContent=r[0];
      d.querySelectorAll('span')[1].textContent=v+' / '+t+r[2];
      d.querySelector('i').style.width=Math.min(100,v/t*100)+'%';
      box.appendChild(d);
    });
    var ul=$('meals');
    if(!meals.length){ empty(ul,'Nothing logged for this day. Add your first food.'); return; }
    ul.innerHTML='';
    meals.forEach(function(m){
      ul.appendChild(li(tagged(m.meal, m.name+': '+m.protein+'P / '+m.carbs+'C / '+m.fat+'F, '+m.kcal+' kcal'), function(){
        api('DELETE','/api/meals/'+m.id).then(loadDiet).catch(function(e){ $('mmsg').textContent=e.message; });
      }, m.name));
    });
  }

  $('mform').addEventListener('submit', function(e){
    e.preventDefault();
    api('POST','/api/meals',{date:$('ddate').value, meal:$('meal').value, name:$('fname').value, protein:+$('fp').value, carbs:+$('fc').value, fat:+$('ff').value})
      .then(function(m){ ['fname','fp','fc','ff'].forEach(function(i){ $(i).value=''; }); $('mmsg').textContent=m.name+' added: '+m.kcal+' kcal.'; loadDiet(); })
      .catch(function(err){ $('mmsg').textContent=err.message; });
  });

  // Mifflin-St Jeor BMR x activity, plus a goal adjustment. Protein 2 g/kg, fat 25% of calories, carbs fill the rest.
  $('cform').addEventListener('submit', function(e){
    e.preventDefault();
    api('GET','/api/state').then(function(st){
      var kg=st.weights.length?st.weights[st.weights.length-1].kg:0, cm=+st.height;
      if(!kg||!cm) throw new Error('Log a weight and enter your height on the Dashboard tab first.');
      var bmr=10*kg+6.25*cm-5*(+$('age').value)+($('sex').value==='m'?5:-161);
      var kcal=Math.round(bmr*(+$('act').value)+(+$('aim').value));
      var protein=Math.round(2*kg), fat=Math.round(0.25*kcal/9), carbs=Math.max(0,Math.round((kcal-protein*4-fat*9)/4));
      return api('PUT','/api/targets',{kcal:kcal,protein:protein,carbs:carbs,fat:fat});
    }).then(function(t){ targets=t; $('cmsg').textContent='Saved: '+t.kcal+' kcal, '+t.protein+'g protein, '+t.carbs+'g carbs, '+t.fat+'g fat.'; renderDiet(); })
      .catch(function(err){ $('cmsg').textContent=err.message; });
  });

  // ---------- Gym ----------
  var DAYS=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'], split=['','','','','','',''], sets=[], prs=[];
  $('gdate').value=iso(new Date());
  $('gdate').addEventListener('change', loadSets);
  DAYS.forEach(function(d,i){
    var w=document.createElement('div'); w.innerHTML='<label for="sp'+i+'">'+d+'</label><input id="sp'+i+'" maxlength="30">'; $('split').appendChild(w);
  });

  function loadGym(){
    api('GET','/api/split').then(function(s){ split=s; s.forEach(function(n,i){ $('sp'+i).value=n; }); showSplit(); }).catch(function(e){ $('smsg').textContent=e.message; });
    loadSets();
  }
  function showSplit(){
    var p=$('gdate').value.split('-'), idx=(new Date(+p[0],+p[1]-1,+p[2]).getDay()+6)%7;
    $('gsplit').textContent=split[idx]||'Not set';
  }
  $('split-save').addEventListener('click', function(){
    var days=DAYS.map(function(d,i){ return $('sp'+i).value; });
    api('PUT','/api/split',{days:days}).then(function(s){ split=s; showSplit(); $('smsg').textContent='Split saved.'; }).catch(function(e){ $('smsg').textContent=e.message; });
  });

  function loadSets(){
    api('GET','/api/sets?date='+$('gdate').value).then(function(r){ sets=r.sets; prs=r.prs; renderGym(); }).catch(function(e){ $('gmsg').textContent=e.message; });
  }
  function renderGym(){
    showSplit();
    var vol=0; sets.forEach(function(s){ vol+=s.reps*s.kg; });
    $('gtotal').textContent=sets.length?sets.length+' sets, total volume '+Math.round(vol)+' kg (reps × weight).':'';
    var ul=$('sets');
    if(!sets.length) empty(ul,'No sets logged for this day.'); else {
      ul.innerHTML='';
      sets.forEach(function(s){
        ul.appendChild(li(tagged(s.exercise, s.reps+' × '+s.kg+' kg'), function(){
          api('DELETE','/api/sets/'+s.id).then(loadSets).catch(function(e){ $('gmsg').textContent=e.message; });
        }, s.exercise+' set'));
      });
    }
    var pl=$('prs');
    if(!prs.length) empty(pl,'Log a set to start your records.'); else {
      pl.innerHTML=''; prs.forEach(function(p){ pl.appendChild(li(tagged(p.exercise, p.kg+' kg'))); });
    }
  }
  $('sform').addEventListener('submit', function(e){
    e.preventDefault();
    api('POST','/api/sets',{date:$('gdate').value, exercise:$('ex').value, reps:+$('reps').value, kg:+$('kg').value})
      .then(function(s){ $('reps').value=''; $('gmsg').textContent=s.exercise+': '+s.reps+' × '+s.kg+' kg added.'; loadSets(); })
      .catch(function(err){ $('gmsg').textContent=err.message; });
  });
})();
