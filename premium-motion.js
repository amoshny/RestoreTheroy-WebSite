/* Progressive, decorative motion only. Content is never hidden or deferred. */
document.addEventListener('DOMContentLoaded', () => {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (reduced.matches || typeof Element.prototype.animate !== 'function') return;

  const active = new Map();
  const cancel = element => {
    active.get(element)?.cancel();
    active.delete(element);
  };
  function play(element, keyframes, duration, id) {
    if (!element || reduced.matches || document.hidden) return;
    cancel(element);
    const animation = element.animate(keyframes, {
      duration, easing: 'cubic-bezier(.22,.61,.36,1)', id
    });
    active.set(element, animation);
    const cleanup = () => {
      if (active.get(element) === animation) active.delete(element);
    };
    animation.addEventListener('finish', cleanup, { once: true });
    animation.addEventListener('cancel', cleanup, { once: true });
  }

  // A brief photographic entrance only for real images already below the fold.
  // No hidden-until-JS class, layout shift, animation loop, or new image requests.
  let observer;
  if ('IntersectionObserver' in window) {
    observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting || entry.intersectionRatio < .12) continue;
        observer.unobserve(entry.target);
        if (entry.target.matches('.rt-pgh-split')) {
          // Never transform the slider: its physical drag coordinate stays exact.
          play(entry.target, [{ opacity: .88 }, { opacity: 1 }], 360, 'rt-premium-compare');
        } else {
          // The photo, not its label/link, moves inside its existing frame.
          const frames = entry.target.matches('.rt-area-image-card img, .rt-service-gallery-item img')
            ? [{ opacity: .85, transform: 'scale(1.035)' }, { opacity: 1, transform: 'scale(1)' }]
            : [{ opacity: .88 }, { opacity: 1 }];
          play(entry.target, frames, 420, 'rt-premium-photo');
        }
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
      cancel(slider);
      play(slider.querySelector('.rt-pgh-compare-line'),
        [{ opacity: .86 }, { opacity: 1 }], 160, 'rt-premium-handle');
    };
    slider.addEventListener('pointerdown', feedback, { passive: true });
    slider.addEventListener('keydown', event => {
      if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) feedback();
    });
  });

  // Stop decorative effects immediately if the user's motion preference changes.
  reduced.addEventListener('change', () => {
    if (!reduced.matches) return;
    observer?.disconnect();
    [...active.keys()].forEach(cancel);
  });
}, { once: true });
