document.addEventListener('DOMContentLoaded', () => {
    const panel = document.querySelector('.rt-service-price-panel');
    if (!panel || typeof rtPricing === 'undefined') return;
    const serviceId = panel.dataset.serviceId;
    const select = panel.querySelector('select');
    const amount = panel.querySelector('#rt-service-price');
    const note = panel.querySelector('#rt-service-price-note');
    rtPopulateVehicleSizes(select);
    select.value = 'sedan';
    const update = () => {
        const price = rtStartingPrice(serviceId, select.value);
        amount.textContent = price === null ? 'Quote required' : '$' + price;
        note.textContent = price === null
            ? 'Send your vehicle details for an individual quote. Ace will confirm the price before work begins.'
            : 'Starting price for ' + rtPricing.vehicles[select.value].name + '. Ace confirms the final quote before work begins.';
        for (const link of document.querySelectorAll('a[href^="/request-a-quote/"]')) {
            const url = new URL('/request-a-quote/', location.origin);
            url.searchParams.set('service', serviceId);
            if (select.value) url.searchParams.set('size', select.value);
            for (const key of ['gclid', 'gbraid', 'wbraid', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) {
                const value = new URLSearchParams(location.search).get(key);
                if (value) url.searchParams.set(key, value);
            }
            link.href = url.pathname + url.search;
        }
    };
    select.addEventListener('change', update);
    update();
    const dialog = document.querySelector('.rt-service-lightbox');
    if (!dialog) return;
    const image = dialog.querySelector('img');
    const caption = dialog.querySelector('p');
    const close = dialog.querySelector('.rt-service-lightbox-close');
    let trigger;
    document.querySelectorAll('.rt-service-gallery-item').forEach(button => {
        button.addEventListener('click', () => {
            trigger = button;
            image.src = button.dataset.full;
            image.alt = button.dataset.caption;
            caption.textContent = button.dataset.caption;
            dialog.showModal();
        });
    });
    close.addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => { image.removeAttribute('src'); trigger?.focus(); });
});
