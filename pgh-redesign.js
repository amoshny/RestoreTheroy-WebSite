document.addEventListener('DOMContentLoaded', () => {
  document.body.classList.add('rt-enhanced');
  const more = document.querySelector('.rt-compare-more');
  more?.addEventListener('click', () => {
    const expanded = more.getAttribute('aria-expanded') !== 'true';
    more.setAttribute('aria-expanded', String(expanded));
    more.textContent = expanded ? 'Show Fewer Results' : 'View More Results';
    document.getElementById('rt-before-after-grid')?.classList.toggle('is-expanded', expanded);
  });
  for (const slider of document.querySelectorAll('.rt-pgh-split[role="slider"]')) {
    let position = 50;
    const update = value => {
      position = Math.max(0, Math.min(100, value));
      slider.style.setProperty('--compare-position', position + '%');
      slider.setAttribute('aria-valuenow', String(Math.round(position)));
      slider.setAttribute('aria-valuetext', `${Math.round(position)} percent before photo`);
    };
    const move = event => {
      const bounds = slider.getBoundingClientRect();
      update((event.clientX - bounds.left) / bounds.width * 100);
    };
    let gesture = null;
    slider.addEventListener('dragstart', event => event.preventDefault());
    slider.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0) return;
      slider.setPointerCapture(event.pointerId);
      gesture = { id: event.pointerId, x: event.clientX, y: event.clientY,
        direction: event.pointerType === 'touch' ? null : 'horizontal' };
      if (gesture.direction === 'horizontal') move(event);
    });
    slider.addEventListener('pointermove', event => {
      if (!gesture || gesture.id !== event.pointerId || !slider.hasPointerCapture(event.pointerId)) return;
      if (!gesture.direction) {
        const dx = Math.abs(event.clientX - gesture.x), dy = Math.abs(event.clientY - gesture.y);
        if (Math.max(dx, dy) <= 6) return;
        gesture.direction = dx > dy ? 'horizontal' : 'vertical';
      }
      if (gesture.direction === 'horizontal') move(event);
    });
    slider.addEventListener('pointerup', event => {
      if (!gesture || gesture.id !== event.pointerId) return;
      // A tap is a deliberate position choice; a vertical swipe is not.
      const distance = Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y);
      if (gesture.direction === 'horizontal' || (!gesture.direction && distance <= 6)) move(event);
      gesture = null;
    });
    const cancel = event => {
      if (gesture?.id === event.pointerId) gesture = null;
    };
    slider.addEventListener('pointercancel', cancel);
    slider.addEventListener('lostpointercapture', cancel);
    slider.addEventListener('keydown', event => {
      let next = position;
      if (event.key === 'ArrowLeft') next -= 5;
      else if (event.key === 'ArrowRight') next += 5;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = 100;
      else return;
      event.preventDefault();
      update(next);
    });
  }
});
