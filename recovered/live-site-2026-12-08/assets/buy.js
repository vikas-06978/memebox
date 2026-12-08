// Hosted checkout and existing purchase recovery. The server controls availability,
// prices, payment verification and license delivery.
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const T = (key, ...subs) => (window.MemeSite ? window.MemeSite.t(key, ...subs) : key);
  const params = new URLSearchParams(location.search);
  let orderId = /^MB[A-HJ-NP-Z2-9]{10}$/.test(params.get('order') || '') ? params.get('order') : '';
  let pollTimer = 0;
  let gateway = null, gatewayOrder = null, buying = false, sdkReady = null, purchasesEnabled = false;
  let selectedProduct = null, checkingOrder = false, nextCheckAt = 0, licenseEdited = false;
  const statusCache = new Map();
  const productLabels = {};
  let historyOrders = [], gatewayTimer = 0, statusAttempts = 0;
  let storageKey = 'memebox-test-checkout', purchaseKeyStorage = 'memebox-purchase-key';
  const passedKey = new URLSearchParams(location.hash.slice(1)).get('license');
  if (passedKey) history.replaceState(null,'',location.pathname+location.search);
  function restoreKey() {
    try { const key=passedKey || localStorage.getItem(purchaseKeyStorage); if (/^MBX-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(key||'')) $('for-key').value=key; } catch {}
  }
  async function checkout(body) {
    const r = await fetch('/api/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(25000) });
    const data = await r.json();
    if (!r.ok || !data.ok) { if (r.status === 429) nextCheckAt = Date.now() + Math.max(1, Number(r.headers.get('Retry-After')) || 60) * 1000; throw Object.assign(new Error(data.error || T('buy_err_generic')), { code: data.code }); }
    return data;
  }
  function loadCheckout() {
    if (gateway?.provider === 'cashfree' ? window.Cashfree : window.Razorpay) return Promise.resolve();
    if (!sdkReady) sdkReady = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = gateway?.provider === 'cashfree' ? 'https://sdk.cashfree.com/js/v3/cashfree.js' : 'https://checkout.razorpay.com/v1/checkout.js';
      const timer = setTimeout(() => script.onerror(), 15000);
      script.onload = () => { clearTimeout(timer); resolve(); };
      script.onerror = () => { clearTimeout(timer); sdkReady = null; script.remove(); reject(new Error('Checkout could not load. Try again later.')); };
      document.head.append(script);
    });
    return sdkReady;
  }
  const validReceipt = saved => /^MB[A-HJ-NP-Z2-9]{10}$/.test(saved?.orderId || '') && /^[a-f0-9]{64}$/.test(saved?.recoveryToken || '');
  const purchaseName = receipt => productLabels[receipt.product] || 'Purchase';
  const purchasePrice = receipt => Number.isFinite(receipt.amount) && ['INR', 'USD'].includes(receipt.currency)
    ? new Intl.NumberFormat('en', { style: 'currency', currency: receipt.currency }).format(receipt.amount / 100) : '';
  const purchaseStatus = receipt => receipt.refundDecision
    ? 'Refund reviewed · access ' + (receipt.refundDecision === 'keep_access' ? 'retained' : 'adjusted')
    : receipt.refundedAmount > 0 && receipt.status === 'review'
    ? (receipt.refundedAmount < receipt.amount ? 'Partial refund · access review' : 'Refund processed · access review')
    : ({fulfilled:'Paid',pending:'Awaiting successful payment',refunded:'Refunded',review:'Needs review'})[receipt.status] || 'Check status';
  function saveHistory() {
    try { localStorage.setItem(storageKey, JSON.stringify(historyOrders)); } catch { /* Storage is optional. */ }
  }
  function renderHistory() {
    $('gateway-history').replaceChildren(...historyOrders.map(receipt => new Option(
      [purchaseName(receipt), purchasePrice(receipt), purchaseStatus(receipt), receipt.status === 'fulfilled' && receipt.keySuffix ? 'Key …' + receipt.keySuffix : '', receipt.orderId].filter(Boolean).join(' · '),
      receipt.orderId, false, receipt.orderId === gatewayOrder?.orderId)));
    $('gateway-history-label').hidden = historyOrders.length < 2;
  }
  function renderPurchase(receipt) {
    $('gateway-summary').hidden = !receipt;
    if (!receipt) return;
    const mode = receipt.licenseMode === 'existing' ? 'Added to your existing key' : receipt.licenseMode === 'new' ? 'New license' : '';
    $('gateway-summary').textContent = [purchaseName(receipt), purchasePrice(receipt), purchaseStatus(receipt), mode, 'Order ' + receipt.orderId].filter(Boolean).join(' · ');
  }
  async function checkGateway(receipt = gatewayOrder, force = false) {
    if (!receipt || checkingOrder) return;
    const cached = statusCache.get(receipt.orderId);
    if (Date.now() < nextCheckAt && (force || !(cached?.order.status === 'fulfilled' && Date.now()-cached.at < 30000))) { $('gateway-message').textContent = 'Please wait ' + Math.ceil((nextCheckAt-Date.now())/1000) + ' seconds before checking again.'; return; }
    clearTimeout(gatewayTimer);
    checkingOrder = true; $('closed').hidden = true;
    $('gateway-message').textContent = 'Checking this order with ' + (gateway?.provider === 'cashfree' ? 'Cashfree' : 'Razorpay') + '…';
    $('gateway-check').disabled = true;
    let order;
    try {
      if (!force && cached && Date.now()-cached.at < (cached.order.status === 'fulfilled' ? 30000 : 0)) order = cached.order;
      else { ({order} = await checkout({ action: 'status', ...receipt })); statusCache.set(receipt.orderId, {order, at:Date.now()}); }
    } catch (error) {
      $('gateway-message').textContent = error.name === 'TimeoutError' ? 'Status check timed out. Your order is saved; try again shortly.' : error.message;
      clearTimeout(gatewayTimer); return;
    } finally { checkingOrder = false; $('gateway-check').disabled = false; }
    if (receipt.orderId !== gatewayOrder?.orderId) { checkGateway().catch(e=>alertBox(e.message)); return; }
    Object.assign(receipt, { product: order.product, amount: order.amount, currency: order.currency, status: order.status, licenseMode: order.licenseMode, refundedAmount: order.refundedAmount,
      refundDecision: order.refundResolution?.decision || '',
      keySuffix: order.status === 'fulfilled' ? order.licenseKey?.slice(-4) : '' });
    saveHistory(); renderHistory(); renderPurchase(receipt);
    clearTimeout(gatewayTimer);
    $('gateway-message').textContent = order.refundResolution ? 'Refund reviewed. ' + (order.refundResolution.decision === 'keep_access' ? 'Your access was kept unchanged.' : 'Your access was adjusted. Other valid purchases remain available.')
      : order.refundedAmount > 0 ? (order.status === 'refunded' ? 'Refund processed. This purchase has been refunded.' : 'Refund processed. Access adjustment needs review; contact support with your order code.')
      : order.status === 'pending' ? 'No successful payment has been confirmed for this order. Checking status does not open checkout. If you have not paid, choose a product to start payment.'
      : order.status === 'fulfilled' ? 'Payment verified. Your key is ready below.'
      : 'This payment needs review. Contact support with your order code.';
    if (order.status === 'fulfilled' && order.licenseKey && !licenseEdited) { $('for-key').value = order.licenseKey; updateLicenseChoice(); try {localStorage.setItem(purchaseKeyStorage,order.licenseKey);} catch {} }
    if (order.status === 'fulfilled') showStatus({ ...order, status: 'approved' });
    else if (order.refundedAmount > 0) showStatus(order);
    else { $('key-box').hidden = true; $('key').textContent = ''; $('status').hidden = true; }
    if (order.status === 'pending' && statusAttempts++ < 10) gatewayTimer = setTimeout(() => checkGateway(receipt).catch(e => alertBox(e.message)), 60000);
  }
  $('gateway-check').addEventListener('click', () => { statusAttempts = 0; checkGateway(gatewayOrder, true).catch(e => alertBox(e.message)); });
  $('gateway-history').addEventListener('change', () => {
    licenseEdited = false;
    gatewayOrder = historyOrders.find(o => o.orderId === $('gateway-history').value);
    renderPurchase(gatewayOrder);
    $('key-box').hidden = true; $('status').hidden = true; statusAttempts = 0;
    checkGateway().catch(e => alertBox(e.message));
  });
  $('gateway-new').addEventListener('click', () => {
    if (!purchasesEnabled) return;
    $('choose').hidden = false; $('status').hidden = true;
    $('checkout-details').hidden = true; $('key-box').hidden = true;
    renderPurchase(null);
    $('gateway-message').textContent = 'Your previous order can still be checked until you start another checkout.';
  });
  async function buyGateway(product) {
    const customerPhone = $('checkout-phone').value.trim();
    if (gateway?.provider === 'cashfree' && !/^(?:[0-9]{10}|\+[1-9][0-9]{7,14})$/.test(customerPhone)) throw new Error('Enter your 10-digit phone number, or an international number starting with +.');
    const forKey = $('for-key').value.trim();
    await loadCheckout();
    const { checkout: o } = await checkout({ action: 'create', product, currency: $('checkout-currency').value, forKey, seasonCapability: 4, customerPhone });
    licenseEdited = false;
    gatewayOrder = { orderId: o.orderId, recoveryToken: o.recoveryToken, product: o.product, amount: o.amount, currency: o.currency,
      status: 'pending', licenseMode: forKey ? 'existing' : 'new' };
    const receipt = gatewayOrder;
    historyOrders = [receipt, ...historyOrders.filter(item => item.orderId !== receipt.orderId)].slice(0, 100);
    renderHistory(); renderPurchase(receipt); statusAttempts = 0; clearTimeout(gatewayTimer);
    // Recovery secret stays in this browser, never in a query string, analytics or Referer.
    try { localStorage.setItem(storageKey, JSON.stringify(historyOrders)); } catch {
      $('gateway-message').textContent = 'Keep this tab open. This browser could not save payment recovery.';
    }
    $('gateway-check').hidden = false; $('gateway-new').hidden = !purchasesEnabled;
    $('choose').hidden = true; $('closed').hidden = true; $('checkout-details').hidden = true;
    $('order-id').textContent = o.orderId;
    if (gateway.provider === 'cashfree') {
      const sdk=window.Cashfree({mode:'sandbox'});
      $('gateway-message').textContent='Opening Cashfree sandbox. No real money is collected.';
      const result=await sdk.checkout({paymentSessionId:o.paymentSessionId,redirectTarget:'_self',timeout:20000});
      if(result?.error){$('gateway-message').textContent='Checkout closed or payment failed. ' + (result.error.message || 'Check this order before starting another payment.');return;}
      if (result?.redirect) { $('gateway-message').textContent='Redirecting to Cashfree. Payment has not been completed yet.'; return; }
      $('gateway-message').textContent='Checking payment with Cashfree…';
      await checkout({action:'confirm',...receipt});
      await checkGateway(receipt);
      return;
    }
    const dialog = new window.Razorpay({ key: o.keyId, order_id: o.gatewayOrderId, amount: o.amount, currency: o.currency,
      name: 'MemeBox', description: (o.testMode ? 'TEST: ' : '') + (productLabels[product] || product),
      handler: async result => {
        $('gateway-message').textContent = 'Verifying payment…';
        try {
          await checkout({ action: 'confirm', ...receipt, paymentId: result.razorpay_payment_id, signature: result.razorpay_signature });
          await checkGateway(receipt);
        } catch (e) { alertBox(e.message); }
      }, modal: { ondismiss: () => { $('gateway-message').textContent = 'Checkout closed. No key is issued until payment is verified. You can check its status below.'; } },
    });
    dialog.on('payment.failed', () => { $('gateway-message').textContent = 'Payment failed. Check its status before starting another payment.'; });
    dialog.open();
  }
  const wanted = /^(pass|char|chars|filter|outfit|season)_[a-z0-9_-]{2,30}$/.test(params.get('product') || '') ? params.get('product') : '';

  function showError(text) {
    $('error').textContent = text;
    $('error').hidden = !text;
  }

  async function api(method, body, query = '') {
    const res = await fetch('/api/order' + query, method === 'GET' ? {} : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error(res.status === 429 ? T('err_too_many') : data.error || T('buy_err_generic'));
    return data;
  }

  // UPI QR code on a canvas (no inline SVG or styles, so the page CSP stays strict).
  function drawQr(text) {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    const canvas = $('qr');
    const quiet = 4;
    const scale = Math.floor(canvas.width / (n + quiet * 2));
    const offset = Math.floor((canvas.width - scale * n) / 2);
    const g = canvas.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.fillStyle = '#000';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) g.fillRect(offset + c * scale, offset + r * scale, scale, scale);
    canvas.dataset.text = text; // for tests and for anyone curious
  }

  function remember(id) {
    orderId = id;
    const u = new URL(location.href);
    u.searchParams.set('order', id);
    history.replaceState(null, '', u);
  }

  function updateLicenseChoice() {
    $('checkout-continue').textContent = $('for-key').value.trim() ? 'Add to my existing license · Continue to payment' : 'Continue to payment';
  }
  $('for-key').addEventListener('input', () => {
    licenseEdited = true;
    $('for-key').removeAttribute('aria-invalid'); $('license-choice-error').hidden = true;
    updateLicenseChoice();
    // This is checkout prefill only. Explicitly clearing it never revokes a license.
    const key = $('for-key').value.trim();
    try {
      if (!key) localStorage.removeItem(purchaseKeyStorage);
      else if (/^MBX-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/i.test(key)) localStorage.setItem(purchaseKeyStorage,key.toUpperCase());
    } catch {}
  });
  $('for-key-new').addEventListener('click', () => {
    $('for-key').value = '';
    $('for-key').dispatchEvent(new Event('input', { bubbles: true }));
    $('for-key').type = 'password';
    $('for-key-toggle').textContent = 'Show key';
    $('for-key-toggle').setAttribute('aria-pressed', 'false');
    $('closed').hidden = true;
    $('license-choice').open = true;
    $('for-key').focus({preventScroll:true});
  });
  $('for-key-toggle').addEventListener('click', () => {
    const show = $('for-key').type === 'password';
    $('for-key').type = show ? 'text' : 'password';
    $('for-key-toggle').textContent = show ? 'Hide key' : 'Show key';
    $('for-key-toggle').setAttribute('aria-pressed', String(show));
  });
  $('checkout-continue').addEventListener('click', () => { if (selectedProduct) buy(selectedProduct, true); });
  $('checkout-back').addEventListener('click', () => {
    $('checkout-details').hidden = true; $('choose').hidden = false; $('closed').hidden = true;
  });
  async function buy(product, confirmed = false) {
    if (!purchasesEnabled) { alertBox('New payments are paused. You can still check an existing order.'); return; }
    if (gateway?.provider === 'cashfree' && !confirmed) {
      selectedProduct = product;
      const card = document.querySelector('[data-product="' + product + '"]')?.closest('.product');
      updateLicenseChoice();
      $('selected-product').textContent = card ? card.querySelector('h2').textContent + ' · ' + card.querySelector('.price').textContent : product;
      $('choose').hidden = true; $('checkout-details').hidden = false; $('closed').hidden = true;
      $('gateway-notice').scrollIntoView({block:'start'}); $('checkout-phone').focus({preventScroll:true});
      return;
    }
    if (buying) return;
    selectedProduct = product;
    buying = true;
    for(const id of ['for-key','for-key-toggle','for-key-new']) $(id).disabled=true;
    document.querySelectorAll('#products button').forEach(b => { b.disabled = true; });
    showError('');
    try {
      if (gateway) { await buyGateway(product); return; }
      const forKey = $('for-key').value.trim();
      const o = await api('POST', { action: 'create', product, ...(forKey ? { forKey } : {}) });
      remember(o.orderId);
      $('amount').textContent = '₹' + o.amount;
      $('what').textContent = T('buy_name_' + o.product);
      $('note').textContent = 'MemeBox ' + o.orderId;
      $('upi-link').href = o.upiUrl;
      drawQr(o.upiUrl);
      $('choose').hidden = true;
      $('pay').hidden = false;
      $('utr').focus();
    } catch (err) {
      const message=err.code==='inactive_license'?T('buy_inactive_key'):err.message;
      alertBox(message);
      if (err.code === 'inactive_license') {
        $('license-choice').open = true;
        $('license-choice-error').textContent = message; $('license-choice-error').hidden = false;
        $('for-key').setAttribute('aria-invalid','true');
        $('for-key').disabled = false;
        $('for-key').focus(); $('for-key').select();
      }
    } finally {
      buying = false;
      for(const id of ['for-key','for-key-toggle','for-key-new']) $(id).disabled=false;
      document.querySelectorAll('#products button').forEach(b => { b.disabled = false; });
    }
  }

  function alertBox(text) {
    $('closed').textContent = text;
    $('closed').hidden = false;
    $('closed').setAttribute('role', 'alert');
    $('closed').scrollIntoView({block: 'center', behavior: 'smooth'});
    if (/phone number/.test(text)) $('checkout-phone').focus({preventScroll: true});
  }

  function showStatus(order) {
    $('activate-key').hidden = !/^MBX-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/.test(order.licenseKey || '');
    if($('receipt-tools'))$('receipt-tools').hidden=true;
    $('key-purchase').hidden = true;
    $('choose').hidden = true;
    $('pay').hidden = order.status !== 'new';
    $('status').hidden = order.status === 'new';
    $('order-id').textContent = order.orderId;
    $('key-box').hidden = true;
    $('key').textContent = '';
    clearTimeout(pollTimer);
    if (gateway && order.refundResolution) {
      $('status-title').textContent = 'Refund reviewed';
      $('status-text').textContent = order.refundResolution.decision === 'keep_access'
        ? 'Your access was kept unchanged after the refund review.'
        : 'Your access was adjusted after the refund review. Other valid purchases remain available.';
      if (order.licenseKey) {
        $('key').textContent = order.licenseKey;
        $('key-purchase').textContent = 'Your existing license key · ' + purchaseName(order);
        $('key-purchase').hidden = false; $('key-box').hidden = false;
      }
    } else if (gateway && order.refundedAmount > 0) {
      $('status-title').textContent = 'Refund processed';
      $('status-text').textContent = order.status === 'refunded'
        ? 'This purchase was fully refunded and its access was removed. Other valid purchases remain available.'
        : 'Your refund is processed. The access adjustment is under review; contact support with your order code.';
    } else if (order.status === 'waiting') {
      $('status-title').textContent = T('buy_waiting_title');
      $('status-text').textContent = T('buy_waiting_text', order.amount);
      pollTimer = setTimeout(() => refresh(), 20000);
    } else if (order.status === 'approved') {
      let tools=$('receipt-tools');if(!tools){tools=document.createElement('div');tools.id='receipt-tools';const button=document.createElement('button');button.type='button';button.id='save-purchase-receipt';button.textContent='Save my purchase receipt';const link=document.createElement('a');link.href='/purchases';link.textContent='Your purchases & expiry';const note=document.createElement('p');note.textContent='Your receipt restores this purchase without email. Keep the file private.';tools.append(button,document.createTextNode(' '),link,note);$('status').append(tools);}
      $('receipt-tools').hidden=!(gatewayOrder?.orderId===order.orderId&&validReceipt(gatewayOrder));
      $('save-purchase-receipt').onclick=()=>{const receipt={version:1,orderId:order.orderId,recoveryToken:gatewayOrder?.orderId===order.orderId?gatewayOrder.recoveryToken:null,title:purchaseName(order),currency:order.currency,amount:order.amount,key:order.licenseKey};const url=URL.createObjectURL(new Blob([JSON.stringify(receipt,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='MemeBox-'+order.orderId+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};

      $('status-title').textContent = T('buy_ok_title');
      $('status-text').textContent = T('buy_ok_text')+(order.accessUntil?' Active until '+new Date(order.accessUntil).toLocaleString()+'. No automatic renewal.':'');
      $('key').textContent = order.licenseKey;
      if (gateway) {
        $('key-purchase').textContent = [purchaseName(order), purchasePrice(order), order.licenseMode === 'existing'
          ? 'This purchase was added to the same license key. Your earlier purchases stay on that key.'
          : 'This is the license key for this purchase.'].join(' · ');
        $('key-purchase').hidden = false;
      }
      $('key-box').hidden = false;
    } else if (order.status === 'rejected') {
      $('status-title').textContent = T('buy_rejected_title');
      $('status-text').textContent = T('buy_rejected_text');
    }
  }

  async function refresh() {
    try {
      const { order } = await api('GET', null, '?id=' + encodeURIComponent(orderId));
      if (order.status === 'new') {
        // Came back before entering the UTR: start over with a fresh order.
        orderId = '';
        return;
      }
      showStatus(order);
    } catch {
      pollTimer = setTimeout(() => refresh(), 60000);
    }
  }

  $('claim').addEventListener('submit', async (e) => {
    e.preventDefault();
    const utr = $('utr').value.replace(/\s+/g, '');
    if (!/^\d{12}$/.test(utr)) { showError(T('buy_err_utr')); return; }
    showError('');
    const button = e.submitter || $('claim').querySelector('button');
    button.disabled = true;
    try {
      const { order } = await api('POST', { action: 'claim', orderId, utr });
      showStatus(order);
    } catch (err) {
      showError(err.message);
    } finally {
      button.disabled = false;
    }
  });

  $('copy').addEventListener('click', () => {
    navigator.clipboard.writeText($('key').textContent).then(() => { $('copy').textContent = T('buy_copied'); }, () => {});
  });

  // Products and whether payments are open come from the site settings. Wait for the
  // translations too, or the cards show raw keys like "buy_for" when the config wins the race.
  const translations = window.MemeSite ? window.MemeSite.ready.catch(() => {}) : Promise.resolve();
  Promise.all([fetch('/api/config').then((r) => r.json()), translations]).then(([c]) => {
    c.products = { ...c.products, ...c.seasonalProducts };
    purchasesEnabled = !!c.payments;
    gateway = c.checkout;
    if (!purchasesEnabled) { $('closed').hidden = false; $('choose').hidden = true; }
    if (!purchasesEnabled && !gateway) return;
    if (gateway?.mode === 'live') { storageKey = 'memebox-live-checkout'; purchaseKeyStorage = 'memebox-live-purchase-key'; }
    restoreKey();
    for (const [id, p] of Object.entries(c.products || {})) {
      productLabels[id] = p.kind === 'season' ? p.name : p.proSeconds || p.maxSeconds ? T('buy_name_' + id)
        : p.addons?.length ? (id === 'chars_eight' ? T('buy_chars_all') : T('buy_char_title', id.replace(/^char_/, '').replace(/^./, c => c.toUpperCase())))
        : p.unlimited ? 'MemeBox Pro' : T('buy_more_pics', p.pictureSlots);
    }
    if (gateway) {
      $('gateway-title').textContent = (gateway.mode === 'test' ? 'Test checkout · ' : 'Secure checkout · ') + (gateway.provider === 'cashfree' ? 'Cashfree' : 'Razorpay');
      $('gateway-notice').hidden = false;
      $('gateway-description').textContent = (gateway.mode === 'test' ? 'No real money is collected. Your key is issued only after the server verifies payment.' : 'Pay securely with Razorpay. Your license is available after payment is verified.') + (!purchasesEnabled ? ' New purchases are paused; existing orders can still be checked.' : '');
      $('checkout-phone-label').hidden = gateway.provider !== 'cashfree';
      $('checkout-license-slot').append($('license-choice'));
      $('license-choice').open = !!$('for-key').value.trim() || gateway.provider === 'cashfree';
      updateLicenseChoice();
      document.querySelector('[data-t="buy_intro"]').hidden = true;
      document.querySelector('[data-t="buy_help"]').textContent = (gateway.mode === 'test' ? 'Test payments' : 'Payments') + ' are verified automatically. Problems? Write with your order code to';
      if (gateway.currencies.includes('USD')) {
        const option = document.createElement('option'); option.value = 'USD'; option.textContent = 'USD $'; $('checkout-currency').append(option);
      }
      if (params.get('currency') === 'USD' && gateway.currencies.includes('USD')) $('checkout-currency').value = 'USD';
      if (!params.has('currency') && gateway.currencies.includes('USD')) {
        try { if (!/^Asia\/(Kolkata|Calcutta)$/.test(Intl.DateTimeFormat().resolvedOptions().timeZone)) $('checkout-currency').value='USD'; } catch { /* The visible currency selector remains available. */ }
      }
      $('checkout-currency').addEventListener('change', () => {
        for (const card of document.querySelectorAll('#products .product')) {
          const button = card.querySelector('button'); const p = c.products[button.dataset.product];
          const text = $('checkout-currency').value === 'USD' ? '$' + p.usd.toFixed(2) : '₹' + p.inr;
          card.querySelector('.price').textContent = text; button.textContent = T('buy_for', text);
        }
      });
      try {
        const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
        historyOrders = (Array.isArray(saved) ? saved : [saved]).filter(validReceipt).slice(0, 100);
        if (historyOrders.length) {
          gatewayOrder = historyOrders[0]; renderHistory(); $('gateway-check').hidden = false; $('gateway-new').hidden = !purchasesEnabled;
          checkGateway().catch(e => alertBox(e.message));
        }
      } catch { /* Storage is optional. */ }
    }
    const box = $('products');
    for (const [id, p] of Object.entries(c.products || {})) {
      // Off-season collections are chosen in the gallery, without dozens of price cards here.
      if (id.startsWith('season_week-') && id !== wanted) continue;
      const isPass = p.proSeconds > 0 || p.maxSeconds > 0;
      const isChar = Array.isArray(p.addons) && p.addons.length > 0;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'primary';
      const cardPrice = gateway && $('checkout-currency').value === 'USD' ? '$' + p.usd.toFixed(2) : '₹' + p.inr;
      b.textContent = T('buy_for', cardPrice);
      b.dataset.product = id;
      b.addEventListener('click', () => buy(id));
      const card = document.createElement('article');
      card.className = 'card product' + (p.unlimited || p.maxSeconds ? ' best' : '') + (isChar ? ' char' : '');
      const h = document.createElement('h2');
      h.textContent = p.kind === 'season' ? p.name : isPass ? T('buy_name_' + id) : isChar ? (id === 'chars_eight' ? T('buy_chars_all') : T('buy_char_title', id.replace(/^char_/, '').replace(/^./, (c) => c.toUpperCase()))) : p.unlimited ? 'MemeBox Pro' : T('buy_more_pics', p.pictureSlots);
      const d = document.createElement('p');
      d.className = 'muted';
      d.textContent = p.kind === 'season' ? (p.accessTerm==='festival-end'?'Access ends '+new Date(p.accessUntil).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'})+' IST.':p.accessTerm==='permanent'?'One-time purchase; no calendar expiry.':'Seven calendar days from verified payment. If verified now: until '+new Date(Date.now()+7*86400000).toLocaleString()+'. No automatic renewal.')+' Requires MemeBox '+(p.minimumVersion||'1.4.0')+' or later.' : isPass ? T(p.maxSeconds ? 'buy_pass_desc_max' : 'buy_pass_desc_pro')
        : isChar ? T('buy_char_desc') : p.unlimited ? T('buy_pro_desc') : T('buy_pics_desc', p.pictureSlots);
      const price = document.createElement('p');
      price.className = 'price';
      price.textContent = cardPrice;
      card.append(h, price, d, b);
      box.append(card);
    }
    if (orderId && !gateway) refresh();
    else if (gateway && params.get('currency') && !gateway.currencies.includes(params.get('currency'))) {
      alertBox('The requested currency is not available. Review the displayed currency and price before choosing a product.');
    } else if (purchasesEnabled && wanted && (c.products || {})[wanted]) buy(wanted); // came from a Buy button on /pricing
  }).catch(() => alertBox(T('buy_err_load')));
})();
