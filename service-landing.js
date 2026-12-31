document.addEventListener('DOMContentLoaded', () => {
    const panel = document.querySelector('.rt-service-price-panel');
    if (!panel || typeof rtPricing === 'undefined') return;
    const serviceId = panel.dataset.serviceId;
    const select = panel.querySelector('select');
    const amount = panel.querySelector('#rt-service-price');
    const note = panel.querySelector('#rt-service-price-note');
    rtPopulateVehicleSizes(select);
    const requestedSize = new URLSearchParams(location.search).get('size');
    select.value = Object.hasOwn(rtPricing.vehicles, requestedSize) ? requestedSize : '';
    const update = () => {
        const price = rtStartingPrice(serviceId, select.value || 'sedan');
        amount.textContent = price === null ? 'Quote required' : 'From $' + price;
        note.classList.toggle('sr-only', price !== null);
        note.textContent = !select.value ? 'Starting price for a standard sedan. Choose a size for your vehicle. Ace confirms the final quote before work begins.'
            : price === null
            ? 'Send your vehicle details for an individual quote. Ace will confirm the price before work begins.'
            : 'Starting price for ' + rtPricing.vehicles[select.value].name + '. Ace confirms the final quote before work begins.';
        for (const link of document.querySelectorAll('a[href^="/request-a-quote/"]')) {
            link.href = rtQuoteLink(link, serviceId, select.value);
        }
    };
    select.addEventListener('change', update);
    window.addEventListener('pageshow', update);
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
