/* Sitewide continuation of PR77. Loads only following actual scroll and window.load.
   No React runtime, new media or additional network origins. All content is a static fallback. */
(()=>{
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const net=navigator.connection;
  if(reduced.matches||document.hidden||net?.saveData||/^(slow-)?2g$/.test(net?.effectiveType||'')||
     !('IntersectionObserver'in window)||!document.querySelector('main')||document.body.classList.contains('rt-quote-body'))return;
  const script=src=>new Promise((resolve,reject)=>{
    const el=document.createElement('script');el.src=src;el.async=true;el.onload=resolve;el.onerror=reject;document.head.append(el);
  });
  const desktop=matchMedia('(hover: hover) and (pointer: fine)');
  const controls='a,button,input,select,textarea,summary,details,[tabindex],[contenteditable],[role="slider"],[role="button"],form,dialog';
  const headingSelector='main :is(section,article).rt-detail-section h2, main :is(section,article).rt-detail-section h3';
  const imageSelector='main :is(section,article).rt-detail-section .rt-detail-photo img, main :is(section,article).rt-detail-section .rt-interior-grid img, main :is(section,article).rt-detail-section .rt-case-card img, main :is(section,article).rt-detail-section .rt-blog-card img, main :is(section,article).rt-detail-section .rt-area-image-card img';
  const geometry=el=>el.getBoundingClientRect();
  const focused=el=>{const a=document.activeElement;return a&&a!==document.body&&a!==document.documentElement&&(el.contains(a)||a.contains(el));};
  const offscreen=el=>{const b=geometry(el);return b.width>0&&b.height>0&&b.top>=innerHeight+2;};
  const headings=[...document.querySelectorAll(headingSelector)].filter(el=>!el.closest(controls)&&!el.querySelector(controls));
  const photos=[...document.querySelectorAll(imageSelector)].filter(el=>!el.closest('header,form,dialog,details,[role="slider"]'));
  const all=[...new Set([...headings,...photos])];
  // If a short page contains no remaining eligible content, avoid GSAP entirely on mobile.
  if(!all.some(offscreen)&&!desktop.matches)return;
  let gsap,observer,lenis,lenisTick,frame=0,lastY=scrollY,lastJump=-Infinity,stopped=false;
  const armed=new Map(),active=new Map(),listeners=new Map(),seen=new WeakSet();
  function restore(el){
    const config=armed.get(el)||active.get(el);
    observer?.unobserve(el);armed.delete(el);active.delete(el);
    if(!config)return;
    try{config.tween?.kill();gsap?.set(el,{clearProps:'opacity,transform'});}
    catch {}
    el.style.opacity=config.opacity;
    el.style.transform=config.transform;
  }
  function clearAll(){
    const targets=new Set([...armed.keys(),...active.keys()]);
    for(const el of targets)restore(el);
    for(const [el,listener] of listeners){el.removeEventListener('load',listener);el.removeEventListener('error',listener);}
    listeners.clear();observer?.disconnect();
    if(frame)cancelAnimationFrame(frame);frame=0;
    if(lenisTick){gsap?.ticker.remove(lenisTick);lenisTick=null;}
    lenis?.destroy();lenis=null;
  }
  function disable(){stopped=true;clearAll();}
  function arm(el){
    if(stopped||reduced.matches||seen.has(el)||!offscreen(el)||focused(el))return;
    const image=el.tagName==='IMG';
    if(image&&(!el.complete||!el.naturalWidth))return;
    const from=image?{opacity:.38}:{opacity:.18,y:24};
    const config={image,from,opacity:el.style.opacity,transform:el.style.transform};
    seen.add(el);armed.set(el,config);
    try{gsap.set(el,from);observer.observe(el);}catch{restore(el);}
  }
  function reveal(el,order){
    const config=armed.get(el);if(!config)return;
    observer.unobserve(el);
    const b=geometry(el);
    if(stopped||reduced.matches||document.hidden||b.bottom<=0||b.top<innerHeight*.18||
       performance.now()-lastJump<80||Math.abs(scrollY-lastY)>innerHeight*.72||
       focused(el)){restore(el);return;}
    armed.delete(el);active.set(el,config);
    try{
      config.tween=gsap.fromTo(el,config.from,{opacity:1,...(config.image?{}:{y:0}),duration:config.image ? .60 : .62,
        delay:Math.min(order,2)*.07,ease:'power3.out',id:config.image?'rt-sitewide-photo':'rt-sitewide-heading',
        overwrite:'auto',onComplete:()=>restore(el)});
    }catch{restore(el);}
  }
  function afterGSAP(){
    if(stopped||reduced.matches||document.hidden)return;
    gsap=window.gsap;
    if(!gsap||gsap.version!=='3.15.1')return;
    observer=new IntersectionObserver(entries=>{let order=0;for(const entry of entries)if(entry.isIntersecting)reveal(entry.target,order++);},
      {threshold:0,rootMargin:'0px 0px -15% 0px'});
    // Read eligibility before writing styles. A visible/previously scrolled target is never dimmed.
    const eligible=all.filter(offscreen);
    for(const el of eligible){
      if(el.tagName!=='IMG'||el.complete){arm(el);continue;}
      const load=()=>{
        el.removeEventListener('load',load);el.removeEventListener('error',load);listeners.delete(el);
        // Slow photos that are already visible are left completely static.
        if(el.complete&&el.naturalWidth)arm(el);
      };
      listeners.set(el,load);el.addEventListener('load',load,{once:true});el.addEventListener('error',load,{once:true});
    }
    window.addEventListener('scroll',()=>{
      if(stopped||frame)return;
      frame=requestAnimationFrame(()=>{
        frame=0;const y=scrollY,jump=Math.abs(y-lastY)>innerHeight*.72;lastY=y;
        if(jump){lastJump=performance.now();for(const el of [...active.keys()])restore(el);}
        const passed=[...armed.keys()].filter(el=>{const b=geometry(el);return b.bottom<=0||(jump&&b.top<innerHeight&&b.bottom>0);});
        passed.forEach(restore);
      });
    },{passive:true});
    document.addEventListener('focusin',event=>{
      for(const el of new Set([...armed.keys(),...active.keys()]))if(el.contains(event.target)||event.target.contains(el))restore(el);
    });
    if(desktop.matches&&!navigator.maxTouchPoints){
      script('/vendor/lenis-1.3.32.min.js').then(()=>{
        if(stopped||reduced.matches||document.hidden||!desktop.matches||navigator.maxTouchPoints||typeof window.Lenis!=='function')return;
        lenis=new window.Lenis({duration:.7,lerp:.14,smoothWheel:true,syncTouch:false,autoRaf:false,anchors:false,
          virtualScroll:({event,deltaX,deltaY})=>{
            const native=event.target?.closest?.('.rt-mobile-menu[open] nav,dialog,input,textarea,select,[contenteditable],[data-lenis-prevent],[data-lenis-prevent-wheel]');
            const horizontal=event.shiftKey||Math.abs(deltaX)>Math.abs(deltaY)||Math.abs(event.deltaX||0)>Math.abs(event.deltaY||0);
            if(event.type==='wheel'&&(native||horizontal||event.ctrlKey)){if(lenis?.isScrolling==='smooth')lenis.reset();return false;}
            return true;
          }});
        lenisTick=t=>lenis?.raf(t*1000);gsap.ticker.add(lenisTick);
      }).catch(()=>{});
    }
  }
  reduced.addEventListener('change',()=>{if(reduced.matches)disable();});
  desktop.addEventListener('change',()=>{if(!desktop.matches&&lenis){gsap?.ticker.remove(lenisTick);lenisTick=null;lenis.destroy();lenis=null;}});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)disable();});
  window.addEventListener('pagehide',disable,{once:true});
  if(window.gsap)afterGSAP();else script('/vendor/gsap-3.15.1.min.js').then(()=>{try{afterGSAP();}catch{disable();}}).catch(()=>{});
})();
