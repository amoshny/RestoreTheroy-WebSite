// Clarity is separate from existing Google measurement: explicit opt-in only.
function createClarityConsent(win, doc, tracking) {
    'use strict';
    const key = 'rt.clarity-consent.v1';
    const ttl = 180 * 86400000;
    const isAllowed = () => {
        if (win.navigator.globalPrivacyControl === true || !tracking.canMeasure()) return false;
        // The existing Google controller does not synchronize its in-memory
        // setting across tabs; honor a persisted denial independently.
        try {
            const choice = JSON.parse(win.localStorage.getItem('rt.ads-consent.v1'));
            return !(choice?.granted === false && Number.isFinite(choice.at)
                && choice.at <= Date.now() && Date.now() - choice.at < ttl);
        } catch { return false; }
    };
    const paths = new Set(['/', '/essential-detail/', '/interior-detailing/']);
    const sensitive = 'form, input:not([type="range"]):not([type="checkbox"]):not([type="radio"]), textarea, [contenteditable="true"]';
    const safePage = () => paths.has(win.location.pathname) && !win.location.search && !win.location.hash
        && !doc.querySelector(sensitive)
        && (!doc.referrer || (() => { try {
            const ref = new URL(doc.referrer);
            return !ref.search && !ref.hash && ref.pathname !== '/request-a-quote/';
        } catch { return false; } })());
    let script = null, stopped = false;
    function saved() {
        try {
            const v = JSON.parse(win.localStorage.getItem(key));
            return v?.granted === true && Number.isFinite(v.at) && v.at <= Date.now() && Date.now() - v.at < ttl;
        } catch { return false; }
    }
    const selected = () => isAllowed() && saved();
    function store(granted) {
        try {
            win.localStorage.setItem(key, JSON.stringify({granted, at: Date.now()}));
        } catch { /* Fail closed when storage is unavailable. */ }
    }
    function signal(granted) {
        if (typeof win.clarity === 'function') win.clarity('consentv2', {
            analytics_Storage: granted ? 'granted' : 'denied',
            ad_Storage: 'denied'
        });
    }
    function stop(force = false) {
        if (!script || (stopped && !force)) return;
        stopped = true;
        // Stop before revoking, and again after denial: denial alone can restart
        // a cookieless session. The queued commands also cover an in-flight load.
        if (typeof win.clarity === 'function') {
            win.clarity('stop');
            signal(false);
            win.clarity('stop');
        }
        script.remove();
    }
    function sync() {
        if (!selected() || !safePage()) { stop(); return; }
        if (script || stopped || typeof win.clarity !== 'undefined'
            || doc.querySelector('script[src*="clarity.ms/"]')) return;
        win.clarity = function () { (win.clarity.q ||= []).push(arguments); };
        signal(true);
        script = doc.createElement('script');
        script.async = true;
        script.src = 'https://www.clarity.ms/tag/100ssr5lueg';
        // Recheck on completion, including consent revoked during the network request.
        script.addEventListener('load', () => {
            if (stopped || !selected() || !safePage()) stop(true);
        });
        doc.head.append(script);
    }
    function set(granted) {
        store(granted === true && isAllowed());
        sync();
    }
    function changed() {
        if (!isAllowed()) store(false);
        sync();
    }
    win.addEventListener('rt-consent-change', changed);
    win.addEventListener('storage', e => {
        if (e.key === key || e.key === 'rt.ads-consent.v1' || e.key === null) {
            if (e.key === 'rt.ads-consent.v1') {
                try { if (JSON.parse(e.newValue)?.granted === false) store(false); }
                catch { store(false); }
            }
            sync();
        }
    });
    win.addEventListener('pageshow', sync);
    win.addEventListener('popstate', sync);
    win.addEventListener('hashchange', sync);
    if (typeof win.MutationObserver === 'function') {
        new win.MutationObserver(() => { if (script && !safePage()) stop(); })
            .observe(doc.body, {childList: true, subtree: true});
    }
    changed();
    return Object.freeze({set, selected, isAllowed, deferred: () => stopped});
}
if (typeof module !== 'undefined' && module.exports) module.exports = {createClarityConsent};
// Optional measurement choices. These controls never block booking, phone or SMS.
if (typeof window !== 'undefined') (() => {
    const tracking = window.rtLeadTracking;
    if (!tracking || document.getElementById('rt-privacy-choices')) return;
    const clarity = createClarityConsent(window, document, tracking);
    const style = document.createElement('link');
    style.rel = 'stylesheet';
    style.href = '/consent-controls.css?v=pr28-review';
    document.head.append(style);
    const panel = document.createElement('section');
    panel.id = 'rt-privacy-choices';
    panel.setAttribute('aria-labelledby', 'rt-privacy-title');
    panel.hidden = true;
    panel.innerHTML = `<div class="rt-privacy-inner"><h2 id="rt-privacy-title" tabindex="-1">Optional measurement</h2>
<p>We use optional measurement to understand which ads bring inquiries. You can turn it off at any time without affecting booking, calls or texts. <a href="/privacy/#privacy-storage">Privacy details</a></p>
<p class="rt-privacy-state" aria-live="polite"></p>
<div class="rt-privacy-actions"><button type="button" data-choice="allow">Allow measurement</button><button type="button" data-choice="deny">No thanks</button></div><p>Optional Microsoft Clarity records clicks, scrolling and page interactions with masked content on eligible public service pages. Off unless you explicitly allow it. <a href="/privacy/#privacy-storage">Details</a></p><p class="rt-clarity-state" aria-live="polite"></p><div class="rt-privacy-actions"><button type="button" data-choice="clarity-allow">Allow session analytics</button><button type="button" data-choice="clarity-deny">Turn off session analytics</button><button type="button" data-choice="close">Close</button></div></div>`;
    // Normal document flow: does not cover the sticky call bar, forms or lightbox.
    document.body.insertBefore(panel, document.body.firstChild);
    const openButton = document.createElement('button');
    openButton.type = 'button';
    openButton.className = 'rt-privacy-open';
    openButton.textContent = 'Privacy choices';
    openButton.setAttribute('aria-controls', panel.id);
    openButton.setAttribute('aria-expanded', 'false');
    (document.querySelector('body > footer.rt-footer') || document.body).append(openButton);
    let returnFocus = null;
    const state = panel.querySelector('.rt-privacy-state');
    const allow = panel.querySelector('[data-choice="allow"]');
    const deny = panel.querySelector('[data-choice="deny"]');
    const clarityState = panel.querySelector('.rt-clarity-state');
    const allowClarity = panel.querySelector('[data-choice="clarity-allow"]');
    const denyClarity = panel.querySelector('[data-choice="clarity-deny"]');
    function refresh() {
        allowClarity.disabled = !clarity.isAllowed() || clarity.selected();
        denyClarity.disabled = !clarity.selected();
        clarityState.textContent = !clarity.selected() ? 'Session analytics is off.'
            : clarity.deferred() ? 'Session analytics is allowed on your next eligible page.'
            : 'Session analytics is allowed on eligible public pages.';
        const choice = tracking.consentState();
        allow.disabled = choice === 'gpc';
        deny.textContent = choice === 'granted' ? 'Turn off measurement' : 'No thanks';
        state.textContent = choice === 'gpc' ? 'Global Privacy Control is on. Optional measurement stays off.'
            : choice === 'granted' ? 'Optional measurement is allowed. You can turn it off here at any time.'
            : 'Optional measurement is off.';
    }
    function open(manual) {
        refresh();
        returnFocus = manual ? document.activeElement : null;
        panel.hidden = false;
        openButton.setAttribute('aria-expanded', 'true');
        if (manual) panel.querySelector('h2').focus();
    }
    function close() {
        panel.hidden = true;
        openButton.setAttribute('aria-expanded', 'false');
        if (returnFocus?.isConnected) returnFocus.focus({preventScroll: true});
        else if (panel.contains(document.activeElement)) {
            // Keep keyboard focus usable without scrolling to the footer.
            const next = document.querySelector('header a, main a, main button');
            next?.focus({preventScroll: true});
        }
    }
    openButton.addEventListener('click', () => open(true));
    panel.addEventListener('click', event => {
        const action = event.target.closest('[data-choice]')?.dataset.choice;
        if (!action) return;
        if (action === 'clarity-allow' || action === 'clarity-deny') {
            clarity.set(action === 'clarity-allow');
            refresh();
        } else if (action !== 'close') tracking.setConsent(action === 'allow');
        close();
    });
    panel.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); close(); } });
    window.addEventListener('rt-consent-change', refresh);
    window.addEventListener('storage', refresh);
})();
