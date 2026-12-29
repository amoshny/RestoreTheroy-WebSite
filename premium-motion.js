/* Progressive, decorative motion only. Content is never hidden or deferred. */
function initPremiumMotion() {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (reduced.matches || (!window.gsap && typeof Element.prototype.animate !== 'function')) return;

  const active = new Map();
  const gsap=window.gsap;
  let serial=0;
  const cancel = element => {
    const animation=active.get(element);
    if (animation) {
      active.delete(element);
      if (animation.kill) { animation.kill(); gsap.set(element,{clearProps:'opacity,transform,clipPath'}); }
      else animation.cancel();
    }
  };
  function play(element, keyframes, duration, id, delay=0) {
    if (!element || reduced.matches || document.hidden) return;
    cancel(element);
    if (gsap) {
      const token=++serial;
      const start={...keyframes[0]}, end={...keyframes[1]};
      const heroCycle=id==='rt-premium-hero';
      // GSAP handles the same photo/price/handle targets as PR76. Never animate layout.
      const tween=gsap.fromTo(element,start,{...end,duration:duration/(heroCycle?2000:1000),ease:heroCycle?'sine.inOut':'power3.out',
        ...(heroCycle?{repeat:1,yoyo:true}:{}),delay:delay/1000,id:id+'-'+token,overwrite:'auto',onComplete:()=>{
          if (active.get(element)===tween) { active.delete(element); gsap.set(element,{clearProps:'opacity,transform,clipPath'}); }
        }});
      active.set(element,tween);
    } else {
      const animation = element.animate(keyframes, {duration,delay,easing:'cubic-bezier(.22,.61,.36,1)',id});
      active.set(element,animation);
      const cleanup=()=>{ if(active.get(element)===animation) active.delete(element); };
      animation.addEventListener('finish',cleanup,{once:true});
      animation.addEventListener('cancel',cleanup,{once:true});
    }
  }
  // One decorative entrance, only after the real lazy photo(s) have loaded.
  // Content is never hidden, and no late effect runs after leaving the viewport.
  let observer;
  const pending = new Map();
  const inView = element => {
    const r = element.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    const width = Math.max(0, Math.min(r.right, window.innerWidth) - Math.max(0, r.left));
    const height = Math.max(0, Math.min(r.bottom, window.innerHeight) - Math.max(0, r.top));
    return (width * height) / (r.width * r.height) >= .12;
  };
  function reveal(target) {
    if (!inView(target) || reduced.matches) return;
    if (target.matches('.rt-pgh-split')) {
      // Never transform the slider: its physical drag coordinate stays exact.
      play(target, [{ opacity: .56 }, { opacity: 1 }], 600, 'rt-premium-compare');
    } else {
      // The photo, not its label/link, moves inside its existing frame.
      const frames = target.matches('.rt-area-image-card img, .rt-service-gallery-item img')
        ? [{ opacity: .30, transform: 'scale(1.105)' }, { opacity: 1, transform: 'scale(1)' }]
        : [{ opacity: .35 }, { opacity: 1 }];
      play(target, frames, 650, 'rt-premium-photo');
    }
  }
  function prepareReveal(target) {
    const images = target.matches('img') ? [target] : [...target.querySelectorAll('img')];
    if (!images.length) return;
    const cleanup = () => {
      for (const image of images) {
        image.removeEventListener('load', ready);
        image.removeEventListener('error', cleanup);
      }
      pending.delete(target);
    };
    const ready = () => {
      if (reduced.matches || images.some(image => image.complete && !image.naturalWidth)) {
        cleanup();
        return;
      }
      if (!images.every(image => image.complete && image.naturalWidth)) return;
      cleanup();
      reveal(target);
    };
    // Install one-shot listeners before rechecking to cover a cached image race.
    pending.set(target, cleanup);
    for (const image of images) {
      if (!image.complete) {
        image.addEventListener('load', ready, { once: true });
        image.addEventListener('error', cleanup, { once: true });
      }
    }
    ready();
  }
  if ('IntersectionObserver' in window) {
    observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting || entry.intersectionRatio < .12) continue;
        observer.unobserve(entry.target);
        prepareReveal(entry.target);
      }
    }, { threshold: .12 });
    const media = document.querySelectorAll(
      '.rt-area-image-card img, .rt-service-gallery-item img, .rt-about-photo img, .rt-about-evidence img, .rt-pgh-split'
    );
    // Batch reads before observing. Never animate content in the initial viewport.
    const below = [...media].filter(element => {
      const rect = element.getBoundingClientRect();
      return rect.width === 0 || rect.top >= window.innerHeight;
    });
    below.forEach(element => observer.observe(element));
  }

  // Progressive GSAP section reveals. Arm only still-offscreen, noninteractive
  // typography once the real library is ready. No full-to-dim flash at fast wheel speed.
  // Trigger below the 85% line, above the sticky mobile booking dock. Never arm CTA,
  // links, controls or initially visible content. No JS/reduced-motion means fully visible.
  let headingObserver, headingFrame=0,lastY=window.scrollY,lastJumpAt=-Infinity;
  const armedHeadings=new Map(), animatedHeadingTargets=new Set();
  const restoreHeading=element=>{
    headingObserver?.unobserve(element);
    armedHeadings.delete(element);
    try {if(gsap)gsap.set(element,{clearProps:'opacity,transform'});}
    catch {element.style.removeProperty('opacity');element.style.removeProperty('transform');}
  };
  const clearArmed=()=>{
    for(const element of [...armedHeadings.keys()])restoreHeading(element);
    if(headingFrame)cancelAnimationFrame(headingFrame);headingFrame=0;
  };
  if(gsap && 'IntersectionObserver' in window) {
    try {
      headingObserver=new IntersectionObserver(entries=>{
        let order=0;
        for(const entry of entries) {
          if(!entry.isIntersecting || !armedHeadings.has(entry.target)) continue;
          const element=entry.target, config=armedHeadings.get(element);
          headingObserver.unobserve(element);armedHeadings.delete(element);
          const rect=element.getBoundingClientRect();
          // Hash/keyboard jumps, inactive/hidden tabs, or a target already passed do
          // not wait for an effect or remain faint. Slow/normal scroll gets the reveal.
          if(reduced.matches || document.hidden || rect.bottom<=0 || rect.top<window.innerHeight*.22 || Math.abs(window.scrollY-lastY)>window.innerHeight*.72 || performance.now()-lastJumpAt<80 || element.contains(document.activeElement)) {
            restoreHeading(element);continue;
          }
          try {animatedHeadingTargets.add(element);play(element,[config.from,{opacity:1,transform:'translateY(0)'}],
            config.small?520:620,config.small?'rt-premium-card-copy':'rt-premium-section-heading',Math.min(order++,2)*70);}
          catch {restoreHeading(element);}
        }
      },{threshold:0,rootMargin:'0px 0px -15% 0px'});
      const text=document.querySelectorAll('main section h2, main section .rt-package-scope, main section .rt-package-highlights, main section .review-text, main section .rt-about-principles li, main section .rt-service-checklist, main section .rt-service-steps, main section .rt-service-review-grid blockquote');
      // Batch geometry reads before writes, and never arm an initially visible element.
      const eligible=[...text].filter(el=>{const r=el.getBoundingClientRect();return r.width&&r.height&&r.top>=window.innerHeight+1&&!el.querySelector('a,button,input,select,textarea,[tabindex]')&&!el.contains(document.activeElement);});
      for(const element of eligible) {
        const small=!element.matches('h2');
        const from={opacity:small ? .36 : .18,transform:small?'translateY(18px)':'translateY(24px)'};
        armedHeadings.set(element,{small,from});
        gsap.set(element,from);
        headingObserver.observe(element);
      }
      // Instant jumps can bypass an observer intersection entirely. Restore skipped
      // targets immediately rather than leaving stale opacity on subsequent backscroll.
      window.addEventListener('scroll',()=>{
        if((!armedHeadings.size&&!animatedHeadingTargets.size)||headingFrame)return;
        headingFrame=requestAnimationFrame(()=>{
          headingFrame=0;
          const y=window.scrollY,jump=Math.abs(y-lastY)>window.innerHeight*.72;
          lastY=y;
          if(jump){lastJumpAt=performance.now();for(const element of animatedHeadingTargets)if(active.has(element))cancel(element);}
          for(const element of animatedHeadingTargets)if(!active.has(element))animatedHeadingTargets.delete(element);
          const passed=[...armedHeadings.keys()].filter(el=>{const r=el.getBoundingClientRect();return r.bottom<=0||(jump&&r.top<window.innerHeight&&r.bottom>0);});
          passed.forEach(restoreHeading);
        });
      },{passive:true});
      document.addEventListener('focusin',event=>{
        for(const element of armedHeadings.keys())if(element.contains(event.target))restoreHeading(element);
        for(const element of active.keys())if(element.contains(event.target))cancel(element);
      });
      document.addEventListener('visibilitychange',()=>{if(document.hidden){clearArmed();for(const element of [...active.keys()])cancel(element);}});
    } catch {clearArmed();headingObserver?.disconnect();}
  }

  // First viewport: keep the photo visible; a cinematic settling crop on actual photo only.
  const hero=document.querySelector('.rt-hero-photo, .rt-service-hero-image img');
  const animateHero=()=>{ if(hero?.naturalWidth && inView(hero) && !reduced.matches) {
    // Match the painted photo exactly at start and end; late GSAP arrival never snaps the crop.
    play(hero,[{opacity:1,transform:'scale(1)'},{opacity:1,transform:'scale(1.045)'},{opacity:1,transform:'scale(1)'}],1100,'rt-premium-hero');
  }};
  if(hero) { if(hero.complete) animateHero(); else hero.addEventListener('load',animateHero,{once:true}); }
  const loadScript = src => new Promise((resolve,reject)=>{
    const script=document.createElement('script'); script.src=src; script.async=true;
    script.onload=resolve; script.onerror=reject; document.head.append(script);
  });
  // Lenis is deliberately desktop mouse-wheel only. No touch emulation, no anchor takeover.
  let lenis, raf, islandCleanup, islandObserver;
  const desktop=window.matchMedia('(hover: hover) and (pointer: fine)');
  const canSmooth=()=>desktop.matches && !navigator.maxTouchPoints && !reduced.matches;
  const stopLenis=()=>{ if(lenis) {lenis.destroy(); lenis=null;} if(raf) cancelAnimationFrame(raf); raf=0; };
  if(canSmooth()) loadScript('/vendor/lenis-1.3.32.min.js').then(()=>{
    if(!canSmooth() || typeof window.Lenis!=='function') return;
    lenis=new window.Lenis({duration:.7,lerp:.14,smoothWheel:true,syncTouch:false,
      autoRaf:false,anchors:false,
      // Wheel over the before/after region is normal page scrolling. Slider pointer
      // and keyboard controls remain untouched by Lenis, avoiding native/smooth races.
      virtualScroll:({event,deltaX,deltaY})=>{
        const target=event.target;
        const nativeControl=target?.closest?.('.rt-mobile-menu[open] nav, dialog, input, textarea, select, [contenteditable], [data-lenis-prevent], [data-lenis-prevent-wheel]');
        const horizontalGesture=event.shiftKey||Math.abs(deltaX)>Math.abs(deltaY)||Math.abs(event.deltaX||0)>Math.abs(event.deltaY||0);
        if(event.type==='wheel' && (event.ctrlKey || nativeControl || horizontalGesture)) {
          // Public Lenis reset stops a pending glide and syncs to actual scroll before
          // yielding to a true native/nested control; no competing loop overrides it.
          if(lenis?.isScrolling==='smooth')lenis.reset(); return false;
        }
        return true;
      }});
    const step=t=>{ if(!lenis) return; lenis.raf(t);raf=requestAnimationFrame(step); };
    raf=requestAnimationFrame(step);
  }).catch(()=>{});
  desktop.addEventListener('change',()=>{ if(!canSmooth()) stopLenis(); });
  // Real React Bits AnimatedContent is isolated to a non-semantic accent below the fold.
  // Static accent and original heading stay visible if vendor loading fails or JS is off.
  const accent=document.querySelector('.rt-editorial-accent');
  if(gsap && accent && 'IntersectionObserver' in window) {
    let islandLoading=false,scrollPlugin;
    islandObserver=new IntersectionObserver(async entries=>{
      if(!entries.some(entry=>entry.isIntersecting) || reduced.matches || islandLoading || islandCleanup) return;
      islandLoading=true;
      try {
        scrollPlugin=scrollPlugin||loadScript('/vendor/ScrollTrigger-3.15.1.min.js');
        await scrollPlugin;
        const mod=await import('/vendor/reactbits-island.js');
        if(!reduced.matches && inView(accent)) {
          islandCleanup=mod.mountEditorialAccent(accent);
          islandObserver.disconnect();
        }
      } catch { islandObserver.disconnect(); }
      finally { islandLoading=false; }
    },{threshold:.2});
    islandObserver.observe(accent);
  }
  window.addEventListener('pagehide',()=>{stopLenis();clearArmed();headingObserver?.disconnect();islandObserver?.disconnect();islandCleanup?.();});
  // The existing pricing handlers synchronously set the real amount and href first.
  // This listener decorates the new value only; no counter, interpolation or delay.
  for (const [selector, priceSelector] of [
    ['#rt-vehicle-size', '#auto-detailing [data-starting-price]'],
    ['#rt-service-size', '#rt-service-price']
  ]) {
    const select = document.querySelector(selector);
    if (!select) continue;
    const prices = [...document.querySelectorAll(priceSelector)];
    const values = new Map(prices.map(price => [price, price.textContent]));
    window.addEventListener('pageshow', () => {
      prices.forEach(price => values.set(price, price.textContent));
    });
    select.addEventListener('change', () => {
      for (const price of prices) {
        const value = price.textContent;
        if (value !== values.get(price)) {
          play(price, [{ opacity: .84, transform: 'translateY(2px)' },
            { opacity: 1, transform: 'translateY(0)' }], 180, 'rt-premium-price');
        }
        values.set(price, value);
      }
    });
  }

  // Feedback on the existing comparison handle, not an automatic before/after sweep.
  document.querySelectorAll('.rt-pgh-split[role="slider"]').forEach(slider => {
    const feedback = () => {
      observer?.unobserve(slider);
      pending.get(slider)?.();
      cancel(slider);
      play(slider.querySelector('.rt-pgh-compare-line'),
        [{ opacity: .86 }, { opacity: 1 }], 160, 'rt-premium-handle');
    };
    let touchStart;
    slider.addEventListener('pointerdown', event => {
      if (event.pointerType === 'touch') {
        touchStart = { id: event.pointerId, value: slider.getAttribute('aria-valuenow') };
        return;
      }
      feedback();
    }, { passive: true });
    slider.addEventListener('pointerup', event => {
      if (touchStart?.id === event.pointerId && slider.getAttribute('aria-valuenow') !== touchStart.value) feedback();
      touchStart = null;
    }, { passive: true });
    const clearTouch = () => { touchStart = null; };
    slider.addEventListener('pointercancel', clearTouch, { passive: true });
    slider.addEventListener('lostpointercapture', clearTouch, { passive: true });
    slider.addEventListener('keydown', event => {
      if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) feedback();
    });
  });

  // Stop decorative effects immediately if the user's motion preference changes.
  reduced.addEventListener('change', () => {
    if (!reduced.matches) return;
    observer?.disconnect();clearArmed();headingObserver?.disconnect();
    stopLenis(); islandObserver?.disconnect(); islandCleanup?.();
    [...pending.values()].forEach(cleanup => cleanup());
    [...active.keys()].forEach(cancel);
  });
}

// Optional motion loads asynchronously, and only starts after core page handlers.
// A slow or failed extra request can never hold up DOMContentLoaded or booking.
function startPremiumMotion() {
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const domReady=document.readyState==='complete' || performance.getEntriesByType('navigation')[0]?.domContentLoadedEventEnd>0;
  const ready=domReady?Promise.resolve():new Promise(resolve=>document.addEventListener('DOMContentLoaded',resolve,{once:true}));
  const vendor = window.gsap ? Promise.resolve() : new Promise(resolve=>{
    const script=document.createElement('script'); script.async=true;script.src='/vendor/gsap-3.15.1.min.js';
    script.onload=resolve;script.onerror=resolve; document.head.append(script);
  });
  Promise.all([ready,vendor]).then(initPremiumMotion);
}
startPremiumMotion();
