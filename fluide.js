/* Narabu : fenêtres qui sortent, barre du bas, bouton position. */
(()=>{const $=i=>document.getElementById(i),RM=matchMedia('(prefers-reduced-motion: reduce)');
/* 1. une fenêtre fermée finit son mouvement avant de disparaître */
const ID=['posAsk','qAsk','eggD','modal'],vu={};
function bye(e){if(RM.matches||e.dataset.bye!=null)return;e.setAttribute('data-bye','');clearTimeout(e._b);e._b=setTimeout(()=>{e.removeAttribute('data-bye');e.style.removeProperty('--dy')},215)}
function suis(e){if(!e||vu[e.id])return;vu[e.id]=1;let on=!e.hidden&&e.style.display!=='none'&&(e.id!=='modal'&&e.id!=='posAsk'||e.style.display==='flex');
 new MutationObserver(()=>{const n=!e.hidden&&e.style.display!=='none'&&(e.id!=='modal'&&e.id!=='posAsk'||e.style.display==='flex');if(n===on)return;on=n;if(n){clearTimeout(e._b);e.removeAttribute('data-bye');e.style.removeProperty('--dy')}else bye(e)}).observe(e,{attributes:true,attributeFilter:['hidden','style']})}
ID.forEach(i=>suis($(i)));new MutationObserver(()=>ID.forEach(i=>suis($(i)))).observe(document.body,{childList:true});
/* 2. tirer une fenêtre vers le bas la ferme */
let P=null;
document.addEventListener('touchstart',e=>{P=null;if(innerWidth>820||e.touches.length>1)return;const b=e.target.closest('#posAsk .box,#qAsk .box,#eggD .box,#chsh .chs');if(!b||b.scrollTop>0||e.target.closest('input'))return;P={b,y:e.touches[0].clientY,x:e.touches[0].clientX,d:0,t:performance.now(),on:0}},{passive:true});
document.addEventListener('touchmove',e=>{if(!P||P.on<0)return;const d=e.touches[0].clientY-P.y,x=e.touches[0].clientX-P.x;if(!P.on){if(Math.abs(d)+Math.abs(x)<4)return;if(d<=0||Math.abs(x)>d||!e.cancelable){P.on=-1;return}P.on=1;P.b.style.animation='none';P.b.style.transition='none'}
 e.preventDefault();P.d=Math.max(0,d);P.b.style.transform=`translateY(${P.d}px)`},{passive:false});
function lache(){if(!P||P.on<1){P=null;return}const {b,d,t}=P,v=d/(performance.now()-t);P=null;const par=b.parentElement,x=b.querySelector('.nx,.mx');
 if(x&&(d>110||(d>36&&v>.55))){if(par.id==='chsh'){b.style.transition='transform .2s ease-in';b.style.transform='translateY(100%)';x.click();return}
  par.style.setProperty('--dy',d+'px');b.style.cssText='';x.click()}
 else{b.style.transition='transform .42s var(--res)';b.style.transform='none';setTimeout(()=>{b.style.transition=b.style.transform=''},430)}}
addEventListener('touchend',lache);addEventListener('touchcancel',lache);
/* 3. la pastille de la barre du bas suit l'onglet choisi */
const n=$('bnav');if(n){const k=document.createElement('i');k.className='bnp fixe';n.prepend(k);
 const pose=()=>{const a=n.querySelector('[aria-current=page]');k.style.opacity=a?1:0;if(a)k.style.transform=`translateX(${a.offsetLeft+a.offsetWidth/2-27}px)`};
 pose();requestAnimationFrame(()=>requestAnimationFrame(()=>k.classList.remove('fixe')));new MutationObserver(pose).observe(n,{subtree:true,attributes:true,attributeFilter:['aria-current']});addEventListener('resize',pose)}
/* 4. bouton position */
const m=$('moi');if(m)m.addEventListener('click',()=>{const b=document.querySelector('.me-f')||$('locBtn');if(b)b.click()});
})();
