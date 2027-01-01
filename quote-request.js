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
const edgeConfig = bookingConfig.edge;
let edgeToken = '', edgeWidget = null, edgeLoading = false;
const EDGE_ENDPOINT='https://restore-theory-quote-prod.arsenij-moshko.workers.dev/v1/quote';
try {
    let configured = bookingConfig.endpoint;
    if (edgeConfig?.enabled === true) {
        provider = 'edge';
        // Fail closed; never silently fall back to FormSubmit when the edge transport is selected.
        configured = edgeConfig.endpoint === EDGE_ENDPOINT && /^[A-Za-z0-9_-]{10,100}$/.test(edgeConfig.siteKey || '') ? edgeConfig.endpoint : '';
    }
    if (provider !== 'edge' && !configured && bookingConfig.formsubmit?.verified) {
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
const deliveryNotice = document.getElementById('rt-delivery-notice');
deliveryNotice.hidden = Boolean(endpoint);
deliveryNotice.textContent = endpoint
    ? ''
    : 'Online requests are temporarily unavailable. You can send these details by text or call Ace.';
document.getElementById('quote-delivery-help').textContent =
    'Ace will confirm your appointment and final price.';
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
    const zip = booking.zip.value;
    coverageStatus.textContent = /^[0-9]{5}$/.test(zip)
        ? (zip === '92131' ? '92131 is listed for Scripps Ranch. Ace will confirm the exact service location.'
            : 'Ace will check coverage for this ZIP before confirming the appointment.') : '';
}

// All steps share the original form and delivery path; no external scheduling
// widgets, paid map API, location permission, or new tracking dependency.
const stepPanels = [...quoteForm.querySelectorAll('[data-step]')];
const backButton = document.getElementById('rt-step-back');
const nextButton = document.getElementById('rt-step-next');
const stepCount = document.getElementById('rt-step-count');
const stepProgress = document.getElementById('rt-step-progress');
const wizardError = document.getElementById('rt-wizard-error');
const wizardSummary = document.getElementById('rt-wizard-summary');
const vehicleChoices = document.getElementById('rt-vehicle-choices');
const serviceChoices = document.getElementById('rt-service-choices');
let step = 0;
quoteForm.noValidate = true;
const primarySizes = ['sedan', 'mid-suv', 'large-suv'];
const vehicleIcons = {
    sedan:'M4 22h4l3-8 9-5h18l10 8 12 2 3 7H3v-4z M15 14h20l8 6H12z',
    'mid-suv':'M4 24V13l8-5h32l10 10 7 4v5H3v-3z M13 13h14v9H10z M31 13h11l8 9H31z',
    'large-suv':'M3 24V11l9-6h35l11 6 4 13v4H3z M10 11h16v11H10z M30 11h15l10 11H30z'
};
function buildVehicleCard(id) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.size = id;
    button.setAttribute('aria-pressed', 'false');
    const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 66 34'); svg.setAttribute('aria-hidden','true');
    const path = document.createElementNS(svg.namespaceURI,'path');
    path.setAttribute('d',vehicleIcons[id] || vehicleIcons['large-suv']); svg.append(path);
    for (const cx of [15,49]) {
        const circle = document.createElementNS(svg.namespaceURI,'circle');
        circle.setAttribute('cx',cx); circle.setAttribute('cy',27); circle.setAttribute('r',4);
        circle.setAttribute('fill','#19291e'); svg.append(circle);
    }
    const label = document.createElement('strong');
    label.textContent = {sedan:'Sedan / Coupe','mid-suv':'Midsize SUV','large-suv':'Large SUV'}[id] || rtPricing.vehicles[id].name;
    button.append(svg,label);
    button.addEventListener('click', () => {
        booking.size.value=id;
        booking.size.dispatchEvent(new Event('input',{bubbles:true}));
        advance();
    });
    vehicleChoices.append(button);
}
for (const id of primarySizes) buildVehicleCard(id);
// Previously supported links remain editable without advertising extra sizes.
if (booking.size.value && !primarySizes.includes(booking.size.value)) buildVehicleCard(booking.size.value);
for (const id of ['essential','interior-only']) {
    const button=document.createElement('button');
    button.type='button'; button.dataset.service=id; button.setAttribute('aria-pressed','false');
    const img=document.createElement('img');
    img.src=id==='essential'?'/images/areas/portfolio-poway.webp':'/images/areas/portfolio-university-city.webp';
    img.alt=''; img.loading='eager'; img.decoding='async'; img.width=320; img.height=160;
    const name=document.createElement('strong'); name.textContent=rtPricing.services[id].name;
    const caption=document.createElement('span'); caption.className='rt-choice-sub'; caption.textContent=id==='essential'?'Inside & out':'Interior only';
    const price=document.createElement('span'); price.className='rt-choice-price';
    button.append(img,name,caption,price);
    button.addEventListener('click',()=> {
        booking.service.value=id; booking.service.dispatchEvent(new Event('input',{bubbles:true})); advance();
    });
    serviceChoices.append(button);
}
function syncWizard() {
    for (const button of vehicleChoices.querySelectorAll('button')) button.setAttribute('aria-pressed',String(booking.size.value===button.dataset.size));
    for (const button of serviceChoices.querySelectorAll('button')) {
        const id=button.dataset.service;
        button.setAttribute('aria-pressed',String(booking.service.value===id));
        const price=booking.size.value?rtStartingPrice(id,booking.size.value):rtPricing.services[id].base;
        button.querySelector('.rt-choice-price').textContent=price===null?'Quote required':'From $'+price;
    }
    const service=rtGetService(booking.service.value);
    const vehicle=rtPricing.vehicles[booking.size.value];
    const preference=[booking.date.value,booking.time.value].filter(Boolean).join(' · ') || 'Flexible appointment';
    wizardSummary.textContent=[service?.name,vehicle?.name||'Vehicle size flexible',booking.zip.value?'ZIP '+booking.zip.value:'',preference].filter(Boolean).join(' · ');
}
function startEdgeChallenge() {
    if (provider!=='edge' || !endpoint || edgeLoading || edgeWidget!==null) return;
    edgeLoading=true;
    let container=document.getElementById('rt-edge-challenge');
    if(!container){container=document.createElement('div');container.id='rt-edge-challenge';submit.parentElement.before(container);}
    const render=()=>{
        edgeLoading=false;
        try { edgeWidget=window.turnstile.render(container,{sitekey:edgeConfig.siteKey,action:'quote_request',size:window.innerWidth<390?'compact':'flexible',appearance:'interaction-only','response-field':false,
            callback:token=>{edgeToken=token;},'expired-callback':()=>{edgeToken='';},'error-callback':()=>{edgeToken='';},'timeout-callback':()=>{edgeToken='';}}); }
        catch { edgeToken=''; }
    };
    if(window.turnstile?.render){render();return;}
    const script=document.createElement('script');script.async=true;script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.onload=render;script.onerror=()=>{edgeLoading=false;edgeToken='';script.remove();};document.head.append(script);
}
function resetEdgeChallenge() {
    if(provider!=='edge')return;edgeToken='';
    try{if(edgeWidget!==null)window.turnstile.reset(edgeWidget);}catch{/* direct call/text remains available */}
}
function showStep(index,moveFocus=true) {
    step=index; wizardError.textContent='';
    stepPanels.forEach((panel,i)=>panel.hidden=i!==index);
    stepCount.textContent='Step '+(index+1)+' of '+stepPanels.length;
    stepProgress.value=index+1;
    backButton.hidden=index===0;
    nextButton.hidden=index===4;
    syncWizard();
    if(index===4)startEdgeChallenge();
    if (moveFocus) {
        const heading=stepPanels[index].querySelector('h2');
        heading.focus({preventScroll:true});
        const rect=heading.getBoundingClientRect();
        if(rect.top<75 || rect.bottom>window.innerHeight-120) heading.scrollIntoView({block:'start',behavior:'instant'});
    }
}
function invalid(control,index,message) {
    if (step!==index) showStep(index);
    wizardError.textContent=message;
    if (control && !control.hidden) { control.setCustomValidity(message); control.reportValidity(); }
    return false;
}
function validateStep(index) {
    if (index===0 && !/^[0-9]{5}$/.test(booking.zip.value)) return invalid(booking.zip,0,'Enter a 5-digit service ZIP code.');
    if (index===2 && !rtGetService(booking.service.value)) return invalid(null,2,'Choose Full Detail or Interior Detail.');
    if (index===3 && (booking.date.validity.badInput || (booking.date.value && booking.date.value<localDate()))) return invalid(booking.date,3,'Choose today or a future date.');
    if (index===4 && !booking.phone.checkValidity()) return invalid(booking.phone,4,booking.phone.validationMessage||'Enter your phone number.');
    return true;
}
function advance() {
    if (phase!=='editing' || step>=4 || !validateStep(step)) return;
    showStep(step+1);
}
function validateWizard() {
    for (const index of [0,2,3,4]) if (!validateStep(index)) return false;
    return true;
}
backButton.addEventListener('click',()=>{if(phase==='editing' && step>0) showStep(step-1);});
nextButton.addEventListener('click',advance);
quoteForm.querySelector('[data-skip-size]').addEventListener('click',()=>{
    booking.size.value=''; booking.size.dispatchEvent(new Event('input',{bubbles:true}));advance();
});
quoteForm.querySelector('[data-skip-date]').addEventListener('click',()=>{
    booking.date.value=''; booking.time.value=''; booking.date.dispatchEvent(new Event('input',{bubbles:true}));advance();
});
for(const control of [booking.zip,booking.date,booking.phone]) control.addEventListener('input',()=>{control.setCustomValidity('');wizardError.textContent='';});
showStep(0,false);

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
// Keep delivery feedback in the viewport after a user-initiated action, even
// on short mobile screens. Instant movement respects reduced-motion settings.
function revealDeliveryStatus({focus = true} = {}) {
    if (focus) status.focus({preventScroll: true});
    const rect = status.getBoundingClientRect();
    const top = window.visualViewport?.offsetTop || 0;
    const bottom = top + (window.visualViewport?.height || window.innerHeight);
    if (rect.top < top + 64 || rect.bottom > bottom - 64) {
        status.scrollIntoView({block:'center',behavior:'instant'});
    }
}
function showUncertain(id, reveal = true) {
    status.textContent = 'Your request may already have arrived. We could not verify delivery. To avoid sending it twice, please call or use Continue to Text and mention reference ' + id + '.';
    if (reveal) revealDeliveryStatus();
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
    syncWizard();
});
showEstimate();
if (uncertainRef) showUncertain(uncertainRef, false);

quoteForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (phase !== 'editing' || performance.now() - lastDraft < 1200) return;
    if (step !== 4) { advance(); return; }
    if (booking.website.value) return;
    const byText = event.submitter?.value === 'sms';
    if (!byText && !endpoint) {
        status.textContent = 'Please use Text Details or call Ace. Online delivery is not connected yet.';
        revealDeliveryStatus();
        return;
    }
    const phone = booking.phone.value.trim();
    if (!/^\+?[0-9(). -]+$/.test(phone) || !/^1?[0-9]{10}$/.test(phone.replace(/\D/g, ''))) {
        booking.phone.setCustomValidity('Enter a 10-digit U.S. phone number, including the area code.');
    }
    booking.date.min = localDate();
    if (!validateWizard()) return;
    if(!byText&&uncertainRef){showUncertain(uncertainRef);return;}
    if(!byText&&provider==='edge'&&!edgeToken){
        startEdgeChallenge();
        status.textContent='Please complete the quick security check or contact Ace directly by text or phone.';
        revealDeliveryStatus();return;
    }
    const request = Object.fromEntries([...new FormData(quoteForm)].map(([name, value]) => [name, value.trim()]));
    // Existing CRM importer requires a nonempty customerName. This explicit
    // missing-value marker is not an assumed or collected customer name.
    request.customerName = 'Not provided';
    delete request.website;
    delete request.delivery;
    delete request['cf-turnstile-response'];
    if (requestedAreaName) request.requestedArea = requestedAreaName;
    const selectedService = rtGetService(request.service);
    if (!selectedService || (request.size && !Object.hasOwn(rtPricing.vehicles, request.size))) return;
    const sizeName = rtPricing.vehicles[request.size]?.name || 'Not specified';
    // Keep selected vehicle and preferred appointment visible in the existing CRM columns.
    if (!request.vehicle && request.size) request.vehicle = sizeName;
    const preferred = [request.date,request.time].filter(Boolean).join(' · ');
    const originalNotes = request.notes;
    request.notes = [originalNotes,preferred ? 'Preferred appointment: '+preferred : '',requestedAreaName ? 'Requested area: '+requestedAreaName : ''].filter(Boolean).join(' | ').slice(0,320);

    phase = 'preparing';
    fields.disabled = true;
    let identity;
    try {
        // An ambiguous online request keeps its original reference, even if the
        // customer updates details before sending a follow-up text. Do not mint
        // another lead identity or imply that the original delivery succeeded.
        identity = byText && uncertainRef
            ? {requestId: uncertainRef, accepted: false}
            : await window.rtLeadTracking.prepare(request);
    }
    catch {
        unlock();
        status.textContent = 'Unable to prepare your request. Please retry or call Ace.';
        revealDeliveryStatus();
        return;
    }
    requestId = identity.requestId;
    if (identity.accepted && !byText) {
        phase = 'accepted';
        fields.disabled = true;
        status.textContent = 'This request has already been received. Please call or text Ace for an update.';
        revealDeliveryStatus();
        return;
    }
    if (byText) {
        phase = 'editing';
        fields.disabled = false;
        const message = [
            uncertainRef
                ? "Hi Ace, I tried to request a mobile detail online, but delivery wasn’t confirmed. Here are my current details."
                : "Hi Ace, I’d like to request a mobile detail.",
            'Reference: ' + requestId,
            'Phone: ' + request.phone,
            'Vehicle size: ' + sizeName,
            'Service: ' + selectedService.name,
            'Condition: ' + (request.condition || 'Not specified'),
            'ZIP: ' + request.zip,
            'Preferred appointment: ' + (request.date || 'Date flexible') + ' · ' + (request.time || 'Time flexible'),
        ];
        if (request.vehicle && request.vehicle !== sizeName) message.push('Vehicle: ' + request.vehicle);
        if (request.requestedArea) message.push('Requested area: ' + request.requestedArea);
        if (request.email) message.push('Email: ' + request.email);
        if (originalNotes) message.push('Notes: ' + originalNotes);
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
    revealDeliveryStatus();
    requestId ??= crypto.randomUUID();
    retryRequest = {...request, requestId, createdAt: identity.createdAt};
    const edgeMeasurement=provider==='edge' && window.rtLeadTracking.canMeasureExplicitly?.()===true;
    if (identity.attribution && (provider!=='edge'||edgeMeasurement)) {
        for (const [key, value] of Object.entries(identity.attribution)) retryRequest['attribution_' + key] = value;
    }
    const amount = rtStartingPrice(request.service, request.size);
    let payload = retryRequest;
    if(provider==='edge') {
        payload={...retryRequest,version:1,measurementAllowed:edgeMeasurement,testLead:false,website:'',turnstileToken:edgeToken};
        edgeToken='';
    }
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
    const timeout = setTimeout(() => controller.abort(), provider==='edge'?15000:90000);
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
            if (response.status < 500 && !(provider==='edge'&&response.status===409) && (explicitRejection || activationRequired)) {
                clearUncertain(requestId);
                resetEdgeChallenge();
                unlock();
                window.rtTrack?.('booking_submission_failed', {service: request.service, delivery_provider: provider});
                status.textContent = 'Delivery could not be confirmed. The service did not accept the request. Please retry, text these details, or call Ace.';
                revealDeliveryStatus();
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
    revealDeliveryStatus();
    if (window.rtLeadTracking.accept(requestId) && (provider!=='edge'||edgeMeasurement)) {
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
