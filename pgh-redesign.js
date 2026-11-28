document.addEventListener('DOMContentLoaded', () => {
  document.body.classList.add('rt-enhanced');
  const more = document.querySelector('.rt-compare-more');
  more?.addEventListener('click', () => {
    const expanded = more.getAttribute('aria-expanded') !== 'true';
    more.setAttribute('aria-expanded', String(expanded));
    more.textContent = expanded ? 'Show Fewer Results' : 'View More Results';
    document.getElementById('rt-before-after-grid')?.classList.toggle('is-expanded', expanded);
  });
  const ticker = document.querySelector('.rt-pgh-ticker');
  if (ticker) {
    const groups = [...ticker.querySelectorAll('.rt-pgh-ticker-group')];
    const base = groups[0]?.innerHTML;
    const fill = () => {
      if (!base || groups.length !== 2) return;
      for (const group of groups) {
        group.innerHTML = base;
        group.style.minWidth = '0';
        while (group.getBoundingClientRect().width < window.innerWidth + 100) group.innerHTML += base;
        group.style.minWidth = '';
      }
    };
    fill();
    document.fonts?.ready.then(fill);
    window.addEventListener('resize', fill, { passive: true });
    const pause = ticker.querySelector('.rt-pgh-ticker-toggle');
    pause?.addEventListener('click', () => {
      const stopped = ticker.classList.toggle('is-paused');
      pause.setAttribute('aria-pressed', String(stopped));
      pause.textContent = stopped ? 'Play' : 'Pause';
    });
  }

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
    slider.addEventListener('pointerdown', event => {
      slider.setPointerCapture(event.pointerId);
      move(event);
    });
    slider.addEventListener('pointermove', event => {
      if (slider.hasPointerCapture(event.pointerId)) move(event);
    });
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
