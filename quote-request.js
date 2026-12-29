const quoteForm = document.getElementById('rt-quote-form');
const fields = document.getElementById('rt-quote-fields');
const booking = quoteForm.elements;
const draftLink = document.getElementById('rt-quote-draft');
const desktopDraft = document.getElementById('rt-text-desktop-fallback');
const draftSummary = document.getElementById('rt-text-summary');
const copyStatus = document.getElementById('rt-copy-status');
const status = document.getElementById('rt-quote-status');
const submit = document.getElementById('rt-booking-submit');
const estimateAmount = document.getElementById('rt-estimate-amount');
const estimateDetail = document.getElementById('rt-estimate-detail');
const coverageStatus = document.getElementById('rt-zip-status');
const bookingConfig = window.restoreIntegrations?.booking || {};
let endpoint;
let provider = 'custom';
try {
    let configured = bookingConfig.endpoint;
    if (!configured && bookingConfig.formsubmit?.verified) {
        configured = bookingConfig.formsubmit.endpoint;
        provider = 'formsubmit';
    }
    const address = new URL(configured);
    if (address.protocol === 'https:' && !address.username && !address.password) endpoint = address.href;
} catch { /* The visible text option stays available until delivery is configured. */ }

rtPopulateVehicleSizes(booking.size);
for (const [id, service] of Object.entries(rtPricing.services)) {
    booking.service.add(new Option(service.name + ' · from $' + service.base, id));
}
const requestedService = new URLSearchParams(location.search).get('service');
if (Object.hasOwn(rtPricing.services, requestedService)) booking.service.value = requestedService;
const requestedSize = new URLSearchParams(location.search).get('size');
if (Object.hasOwn(rtPricing.vehicles, requestedSize)) {
    booking.size.value = requestedSize;
}
if (requestedService === 'deep-clean' || new URLSearchParams(location.search).get('extra') === 'deep-clean') {
    booking.notes.value = 'Please quote deep cleaning or extraction as an extra treatment.';
}
// Keep the neighborhood selected in the area hub without adding another required field.
let requestedAreaName = '';
const requestedArea = new URLSearchParams(location.search).get('area');
if (requestedArea && /^[a-z0-9-]{1,50}$/.test(requestedArea)) {
    fetch('/service-areas.json').then(response => response.ok ? response.json() : [])
        .then(areas => {
            const area = Array.isArray(areas) && areas.find(item => item.slug === requestedArea);
            if (!area) return;
            requestedAreaName = area.name;
            const notice = document.getElementById('rt-requested-area');
            notice.textContent = 'Requested area: ' + area.name + '. Ace will confirm the exact location.';
            notice.hidden = false;
        }).catch(() => { /* A ZIP can still be entered if the area lookup is unavailable. */ });
}
const localDate = () => new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit'
}).format(new Date());
booking.date.min = localDate();
submit.disabled = !endpoint;
document.getElementById('rt-delivery-notice').textContent = endpoint
    ? 'Send your request online. Ace will confirm the final quote and appointment with you.'
    : 'Online requests are temporarily unavailable. You can send these details by text or call Ace.';
document.getElementById('quote-delivery-help').textContent =
    'Photos help with stains and heavy buildup. You can send them directly to Ace in your messaging app.';
fields.disabled = false;

function showEstimate() {
    const service = rtGetService(booking.service.value);
    const amount = rtStartingPrice(booking.service.value, booking.size.value);
    estimateAmount.textContent = !service ? 'Choose a service'
        : !booking.size.value ? 'From $' + service.base + ' (standard sedan)'
        : amount === null ? 'Individual quote required' : '$' + amount;
    estimateDetail.textContent = booking.condition.value === '0'
        ? 'This is a starting estimate. Ace will assess the condition and confirm the final quote before work begins.'
        : Number(booking.condition.value) >= 4
        ? 'Heavy buildup, stains or pet hair may need extra treatment. Ace will review your vehicle and agree any extra charge with you first.'
        : 'Starting estimate. Ace confirms the final price before work begins.';
    const selectedVehicle = Object.hasOwn(rtPricing.vehicles, booking.size.value) ? rtPricing.vehicles[booking.size.value] : null;
    if (selectedVehicle) estimateDetail.textContent = selectedVehicle.name + '. ' + estimateDetail.textContent;
    document.querySelector('#rt-optional-details summary').textContent = selectedVehicle
        ? 'Change vehicle size or add appointment details (optional)'
        : 'Add vehicle details or preferred appointment (optional)';
    const zip = booking.zip.value;
    coverageStatus.textContent = /^[0-9]{5}$/.test(zip)
        ? (zip === '92131' ? '92131 is listed for Scripps Ranch. Ace will confirm the exact service location.'
            : 'Ace will check coverage for this ZIP before confirming the appointment.') : '';
}

let phase = 'editing';
let lastDraft = -Infinity;
let requestId;
let retryRequest;
// A lost response does not prove delivery failed. Keep the reference, not contact data.
const uncertainKey = 'rt.delivery-uncertain.v1';
let uncertainRef = '';
try { uncertainRef = sessionStorage.getItem(uncertainKey) || ''; } catch { /* Storage is optional. */ }
function rememberUncertain(id) {
    uncertainRef = id;
    try { sessionStorage.setItem(uncertainKey, id); } catch { /* In-memory guard still works. */ }
}
function clearUncertain(id) {
    if (uncertainRef !== id) return;
    uncertainRef = '';
    try { sessionStorage.removeItem(uncertainKey); } catch { /* Storage is optional. */ }
}
function showUncertain(id) {
    status.textContent = 'Your request may already have arrived. We could not verify delivery. To avoid sending it twice, please call or use Continue to Text and mention reference ' + id + '.';
    status.focus({preventScroll: true});
}
const unlock = () => {
    phase = 'editing';
    fields.disabled = false;
    submit.disabled = !endpoint;
    quoteForm.removeAttribute('aria-busy');
    submit.textContent = 'Request a Detail';
};
quoteForm.addEventListener('input', event => {
    if (typeof event.target.setCustomValidity === 'function') event.target.setCustomValidity('');
    if (phase !== 'editing') return;
    requestId = undefined;
    retryRequest = undefined;
    draftLink.hidden = true;
    draftLink.removeAttribute('href');
    desktopDraft.hidden = true;
    draftSummary.textContent = '';
    copyStatus.textContent = '';
    status.textContent = '';
    showEstimate();
});
showEstimate();
if (uncertainRef) showUncertain(uncertainRef);

quoteForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (phase !== 'editing' || performance.now() - lastDraft < 1200) return;
    if (booking.website.value) return;
    const byText = event.submitter?.value === 'sms';
    if (!byText && !endpoint) {
        status.textContent = 'Please use Text Details or call Ace. Online delivery is not connected yet.';
        return;
    }
    if (!booking.customerName.value.trim()) booking.customerName.setCustomValidity('Please enter your first name.');
    const phone = booking.phone.value.trim();
    if (!/^\+?[0-9(). -]+$/.test(phone) || !/^1?[0-9]{10}$/.test(phone.replace(/\D/g, ''))) {
        booking.phone.setCustomValidity('Enter a 10-digit U.S. phone number, including the area code.');
    }
    booking.date.min = localDate();
    if (!quoteForm.reportValidity()) return;
    const request = Object.fromEntries([...new FormData(quoteForm)].map(([name, value]) => [name, value.trim()]));
    delete request.website;
    delete request.delivery;
    if (requestedAreaName) request.requestedArea = requestedAreaName;
    const selectedService = rtGetService(request.service);
    if (!selectedService || (request.size && !Object.hasOwn(rtPricing.vehicles, request.size))) return;
    const sizeName = rtPricing.vehicles[request.size]?.name || 'Not specified';

    phase = 'preparing';
    fields.disabled = true;
    let identity;
    try { identity = await window.rtLeadTracking.prepare(request); }
    catch {
        unlock();
        status.textContent = 'Unable to prepare your request. Please retry or call Ace.';
        return;
    }
    requestId = identity.requestId;
    if (identity.accepted && !byText) {
        phase = 'accepted';
        fields.disabled = true;
        status.textContent = 'This request has already been received. Please call or text Ace for an update.';
        return;
    }
    if (byText) {
        phase = 'editing';
        fields.disabled = false;
        const message = [
            "Hi Ace, I’d like to request a mobile detail.",
            'Reference: ' + requestId,
            'Name: ' + request.customerName,
            'Phone: ' + request.phone,
            'Vehicle size: ' + sizeName,
            'Service: ' + selectedService.name,
            'Condition: ' + (request.condition || 'Not specified'),
            'ZIP: ' + request.zip,
            'Preferred appointment: ' + (request.date || 'Date flexible') + ' · ' + (request.time || 'Time flexible'),
        ];
        if (request.vehicle) message.push('Vehicle: ' + request.vehicle);
        if (request.requestedArea) message.push('Requested area: ' + request.requestedArea);
        if (request.email) message.push('Email: ' + request.email);
        if (request.notes) message.push('Notes: ' + request.notes);
        lastDraft = performance.now();
        const text = message.join('\n');
        draftLink.href = rtSmsHref(text);
        draftSummary.textContent = text;
        desktopDraft.hidden = false;
        if (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) {
            draftLink.hidden = false;
            status.textContent = 'Your text draft is ready. Add photos if you like and tap Send in your messaging app. The request is not sent until you do.';
            draftLink.click();
        } else {
            status.textContent = 'Your booking details are ready to copy. Send them to Ace at (858) 888-2707; this has not submitted a request.';
        }
        return;
    }

    // Changing a field must not bypass an unresolved delivery attempt.
    if (uncertainRef) {
        unlock();
        showUncertain(uncertainRef);
        return;
    }
    phase = 'sending';
    fields.disabled = true;
    quoteForm.setAttribute('aria-busy', 'true');
    submit.textContent = 'Sending…';
    status.textContent = 'Sending your booking request… Please keep this page open until delivery is confirmed.';
    requestId ??= crypto.randomUUID();
    retryRequest = {...request, requestId, createdAt: identity.createdAt};
    if (identity.attribution) {
        for (const [key, value] of Object.entries(identity.attribution)) retryRequest['attribution_' + key] = value;
    }
    const amount = rtStartingPrice(request.service, request.size);
    let payload = retryRequest;
    if (provider === 'formsubmit') {
        payload = {
            ...retryRequest,
            // Versioned transport field for the private mailbox importer. Encoding is NOT encryption.
            rt_envelope: 'RTP1:' + btoa(Array.from(new TextEncoder().encode(JSON.stringify({
                ...retryRequest, version: 1, measurementAllowed: window.rtLeadTracking.canMeasure()
            })), byte => String.fromCharCode(byte)).join('')),
            service: selectedService.name,
            size: sizeName,
            starting_estimate: !request.size ? 'From $' + selectedService.base + ' (standard sedan; size not specified)' : amount === null ? 'Individual quote required' : '$' + amount,
            _subject: 'Restore Theory · Booking request ' + requestId,
            _template: 'table',
            _url: 'https://restoretheory.net/request-a-quote/',
            _honey: '',
        };
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 90000);
    // The transport can take tens of seconds. Never imply success before acknowledgement
    // or offer a second submission while the first one is in flight.
    const slowNotice = setTimeout(() => {
        if (phase !== 'sending') return;
        status.textContent = 'Still sending. Please keep this page open and do not submit again. If you need help, mention reference ' + requestId + ' when you ';
        const callLink = document.createElement('a');
        callLink.href = 'tel:+18588882707';
        callLink.textContent = 'call Ace';
        status.append(callLink, '.');
    }, 8000);

    // Mark the attempt before network I/O so refreshing during delivery cannot resend it.
    rememberUncertain(requestId);
    window.rtTrack?.('booking_submission_attempt', {service: request.service, delivery_provider: provider});
    try {
        const response = await fetch(endpoint, {
            method: 'POST',
            headers: {'Content-Type': 'application/json', 'Accept': 'application/json'},
            body: JSON.stringify(payload),
            signal: controller.signal,
        });
        // Read a response body even on HTTP 4xx: FormSubmit can return an
        // explicit rejection there. An unreadable body remains uncertain.
        let result;
        try { result = await response.json(); } catch { result = null; }
        const explicitRejection = provider === 'formsubmit'
            ? (result?.success === false || String(result?.success).trim().toLowerCase() === 'false')
            : result?.ok === false;
        const activationRequired = provider === 'formsubmit' && /needs? activation|activation required|activate (?:the|your|this) form|confirm your email/i.test(String(result?.message || ''));
        const accepted = response.ok && (provider === 'formsubmit'
            ? (result?.success === true || String(result?.success).trim().toLowerCase() === 'true') && !activationRequired
            : result?.ok === true && result.requestId === requestId);
        if (!accepted) {
            // A 5xx response may follow an accepted request, so do not let
            // its error body authorize an automatic resend.
            if (response.status < 500 && (explicitRejection || activationRequired)) {
                clearUncertain(requestId);
                unlock();
                window.rtTrack?.('booking_submission_failed', {service: request.service, delivery_provider: provider});
                status.textContent = 'Delivery could not be confirmed. The service did not accept the request. Please retry, text these details, or call Ace.';
                status.focus({preventScroll: true});
                return;
            }
            throw Error('Delivery outcome unknown');
        }
    } catch {
        unlock();
        window.rtTrack?.('booking_delivery_uncertain', {service: request.service, delivery_provider: provider});
        showUncertain(requestId);
        return;
    } finally {
        clearTimeout(timeout);
        clearTimeout(slowNotice);
    }
    clearUncertain(requestId);
    phase = 'accepted';
    quoteForm.removeAttribute('aria-busy');
    submit.textContent = 'Request Received';
    status.textContent = 'Request received! Ace will review your details and get back to you as soon as possible.';
    status.focus({preventScroll: true});
    if (window.rtLeadTracking.accept(requestId)) {
        window.rtTrack?.('booking_request_submitted', {service: request.service, lead_id: requestId});
    }
});
document.getElementById('rt-copy-summary')?.addEventListener('click', async () => {
    try {
        await navigator.clipboard.writeText(draftSummary.textContent);
        copyStatus.textContent = 'Copied. Send the message to Ace at (858) 888-2707.';
    } catch {
        copyStatus.textContent = 'Select the details above and copy them manually.';
    }
});
