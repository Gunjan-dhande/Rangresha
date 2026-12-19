/* Rangresha frontend
   Google Apps Script + Google Sheets
   Google Identity Services authentication
   Updated: colour/design product fields + multi-product cart.
*/

const API_URL = 'https://script.google.com/macros/s/AKfycbwB7BFRw435TnYeCoilaRBe7Af8EpgmiLi2EbfipRbRWSdB7HSmVagz5vXnRRuT4X_U/exec';
const GOOGLE_CLIENT_ID = '1086669464056-0rl1er3mlqfa9blbs4i761m3l8gksp09.apps.googleusercontent.com';

let googleIdToken = null;
let loggedInEmail = null;
let products = [];
let sales = [];
let customers = [];
let selected = null;
let scanner = null;
let lastInvoice = null;
let cart = [];

const $ = id => document.getElementById(id);
const money = n => '₹' + Number(n || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2, maximumFractionDigits: 2
});

function setText(id, value) {
    const el = $(id);
    if (!el) { console.warn('Missing HTML element:', id); return; }
    el.textContent = value ?? '';
}
function setValue(id, value) { const el = $(id); if (el) el.value = value ?? ''; }
function toast(msg) {
    const t = $('toast');
    if (!t) { console.log(msg); return; }
    t.textContent = msg; t.classList.add('show');
    setTimeout(() => t.classList.remove('show'), 3000);
}
function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
}
function decodeJwtPayload(token) {
    try {
        const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
        return JSON.parse(atob(payload));
    } catch (e) { return {}; }
}

// LOGIN

function handleGoogleLogin(response) {
    if (!response || !response.credential) return toast('Google login failed. Please try again.');
    googleIdToken = response.credential;
    loggedInEmail = decodeJwtPayload(googleIdToken).email || '';
    setText('loginMessage', 'Signed in as ' + loggedInEmail);
    setText('loggedInEmail', loggedInEmail);
    $('loginSection')?.classList.add('hidden');
    $('app')?.classList.remove('hidden');
    setConnected(false, 'Connecting to Google Sheets...');
    refresh();
}

function initializeGoogleLogin() {
    if (!GOOGLE_CLIENT_ID || GOOGLE_CLIENT_ID.startsWith('YOUR_')) {
        setText('loginMessage', 'Please configure your Google OAuth Client ID in app.js.');
        return;
    }
    if (!window.google?.accounts?.id) {
        setTimeout(initializeGoogleLogin, 500);
        return;
    }
    google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID, callback: handleGoogleLogin,
        auto_select: false, cancel_on_tap_outside: true
    });
    const button = $('googleSignIn');
    if (button) {
        button.innerHTML = '';
        google.accounts.id.renderButton(button, {
            theme: 'outline', size: 'large', shape: 'rectangular',
            text: 'signin_with', width: 280
        });
    }
}

function logout() {
    googleIdToken = null; loggedInEmail = null;
    products = []; sales = []; customers = []; selected = null;
    cart = []; lastInvoice = null;
    if (window.google?.accounts?.id) google.accounts.id.disableAutoSelect();
    $('app')?.classList.add('hidden');
    $('loginSection')?.classList.remove('hidden');
    setConnected(false, 'Not connected');
    setText('loginMessage', 'Please sign in with your authorized Google account.');
    toast('You have been logged out.');
}

// API

function api(action, data = {}) {
    return new Promise((resolve, reject) => {
        if (!googleIdToken) return reject(new Error('Please sign in with Google first.'));
        if (!API_URL || API_URL.startsWith('PASTE_')) return reject(new Error('Add your Apps Script Web App URL.'));

        const cb = 'rangresha_cb_' + Date.now() + '_' + Math.floor(Math.random() * 1e5);
        const script = document.createElement('script');
        const timer = setTimeout(() => {
            cleanup();
            reject(new Error('Request timed out. Check internet and Apps Script deployment.'));
        }, 25000);
        function cleanup() { clearTimeout(timer); delete window[cb]; script.remove(); }

        window[cb] = res => {
            cleanup();
            if (res?.ok) resolve(res);
            else reject(new Error(res?.error || 'Request failed.'));
        };
        script.onerror = () => {
            cleanup();
            reject(new Error('Could not connect to Google Sheets. Check API URL and deployment.'));
        };
        const params = new URLSearchParams({
            action, idToken: googleIdToken, callback: cb, payload: JSON.stringify(data)
        });
        script.src = API_URL + '?' + params.toString();
        document.body.appendChild(script);
    });
}

function setConnected(ok, msg) {
    const el = $('connection');
    if (!el) return;
    el.textContent = msg || (ok ? 'Connected to Google Sheets' : 'Not connected');
    el.style.background = ok ? '#e8f5ed' : '#f4edf0';
    el.style.color = ok ? '#217a50' : '#641b32';
}

async function refresh() {
    if (!googleIdToken) return;
    try {
        const r = await api('bootstrap');
        products = r.products || []; sales = r.sales || []; customers = r.customers || [];
        renderAll();
        setConnected(true, 'Connected to Google Sheets');
        setText('scanMessage', 'Ready. Scan a barcode or enter Product ID.');
    } catch (e) {
        setConnected(false, e.message);
        setText('scanMessage', e.message);
        toast(e.message);
    }
}

// DASHBOARD / TABLES

function renderAll() {
    setText('statProducts', products.length);
    setText('statStock', products.reduce((a, p) => a + Number(p.stock || 0), 0));
    setText('statSales', money(sales.reduce((a, s) => a + Number(s.netSale || 0), 0)));
    renderProducts(); renderSales(); renderCustomers();
}

function renderProducts() {
    const q = $('productSearch')?.value.toLowerCase() || '';
    const rows = products.filter(p =>
        [p.productId, p.name, p.barcode, p.colour, p.design].join(' ').toLowerCase().includes(q)
    );
    const body = $('productsBody');
    if (!body) return;
    body.innerHTML = rows.length ? rows.map(p => `
        <tr>
            <td>${esc(p.productId)}</td>
            <td>${esc(p.name)}</td>
            <td>${esc(p.colour || '-')}</td>
            <td>${esc(p.design || '-')}</td>
            <td>${money(p.sellPrice)}</td>
            <td>${Number(p.stock || 0)}</td>
        </tr>`).join('') :
        '<tr><td colspan="6" class="empty">No matching products.</td></tr>';
}

function renderSales() {
    const q = $('salesSearch')?.value.toLowerCase() || '';
    const rows = sales.filter(s =>
        [s.invoice, s.productName, s.customerName, s.mobile, s.colour, s.design]
            .join(' ').toLowerCase().includes(q)
    );
    const body = $('salesBody');
    if (!body) return;
    body.innerHTML = rows.length ? rows.slice().reverse().map(s => `
        <tr>
            <td>${esc(s.date)}</td><td>${esc(s.invoice)}</td>
            <td>${esc(s.productName)}${s.colour ? ' – ' + esc(s.colour) : ''}</td>
            <td>${esc(s.customerName || 'Walk-in')}</td>
            <td>${Number(s.quantity || 0)}</td><td>${money(s.netSale)}</td>
        </tr>`).join('') :
        '<tr><td colspan="6" class="empty">No sales found.</td></tr>';
}

function renderCustomers() {
    const q = $('customerSearch')?.value.toLowerCase() || '';
    const rows = customers.filter(c => [c.name, c.mobile].join(' ').toLowerCase().includes(q));
    const body = $('customersBody');
    if (!body) return;
    body.innerHTML = rows.length ? rows.map(c => `
        <tr><td>${esc(c.name)}</td><td>${esc(c.mobile)}</td>
        <td>${Number(c.orders || 0)}</td><td>${money(c.totalSpend)}</td></tr>`).join('') :
        '<tr><td colspan="4" class="empty">No customers yet.</td></tr>';
}

// ADD PRODUCT FORM: inject Colour and Design fields without requiring new HTML IDs.

function ensureProductExtraFields() {
    const form = $('productForm');
    if (!form || $('newColour')) return;
    const nameField = $('newName');
    const anchor = nameField?.closest('.field') || nameField?.parentElement;
    const wrap = document.createElement('div');
    wrap.className = 'rr-extra-fields';
    wrap.innerHTML = `
      <div class="field" style="margin-top:10px">
        <label for="newColour">Product Colour</label>
        <input id="newColour" type="text" placeholder="e.g. Maroon, Navy Blue, Green">
      </div>
      <div class="field" style="margin-top:10px">
        <label for="newDesign">Design / Pattern</label>
        <input id="newDesign" type="text" placeholder="e.g. Checks, Floral, Zari Border">
      </div>`;
    if (anchor?.parentNode) anchor.parentNode.insertBefore(wrap, anchor.nextSibling);
    else form.appendChild(wrap);
}

// SALE CART UI

function ensureCartUI() {
    if ($('rrCartPanel')) return;
    const selectedBox = $('selectedProduct');
    if (!selectedBox) return;

    const panel = document.createElement('section');
    panel.id = 'rrCartPanel';
    panel.style.cssText = 'margin-top:16px;padding:14px;border:1px solid #eadde2;border-radius:12px;background:#fff';
    panel.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
        <h3 style="margin:0;color:#451124">Sale Cart</h3>
        <span id="rrCartCount" style="font-weight:700;color:#451124">0 items</span>
      </div>
      <div style="overflow-x:auto;margin-top:10px">
        <table style="width:100%;border-collapse:collapse;min-width:520px">
          <thead><tr style="background:#451124;color:#fff">
            <th style="padding:8px;text-align:left">Product</th>
            <th style="padding:8px">Colour / Design</th>
            <th style="padding:8px">Qty</th>
            <th style="padding:8px">Rate</th>
            <th style="padding:8px">Discount</th>
            <th style="padding:8px">Net</th>
            <th style="padding:8px">Remove</th>
          </tr></thead>
          <tbody id="rrCartBody"><tr><td colspan="7" style="padding:12px;text-align:center">No products added yet.</td></tr></tbody>
        </table>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:20px;flex-wrap:wrap;margin-top:12px">
        <strong id="rrCartGross">Subtotal: ₹0.00</strong>
        <strong id="rrCartDiscount">Discount: ₹0.00</strong>
        <strong id="rrCartNet" style="color:#451124;font-size:18px">Payable: ₹0.00</strong>
      </div>
      <button type="button" id="rrCheckoutBtn" style="margin-top:12px;background:#451124;color:white;border:0;border-radius:7px;padding:11px 18px;font-weight:700" disabled>Complete Sale & Generate Invoice</button>`;
    selectedBox.insertAdjacentElement('afterend', panel);
    $('rrCheckoutBtn').addEventListener('click', checkoutCart);

    // Existing Save Sale button now adds the currently selected product to cart.
    const oldSave = $('saveSaleBtn');
    if (oldSave) {
        oldSave.textContent = 'Add to Cart';
        oldSave.disabled = true;
        oldSave.onclick = addSelectedToCart;
    }
    renderCart();
}

function renderCart() {
    if (!$('rrCartBody')) return;
    const body = $('rrCartBody');
    body.innerHTML = cart.length ? cart.map((item, index) => `
      <tr style="border-bottom:1px solid #eee">
        <td style="padding:8px"><b>${esc(item.name)}</b><br><small>${esc(item.productId)}</small></td>
        <td style="padding:8px;text-align:center">${esc(item.colour || '-')} / ${esc(item.design || '-')}</td>
        <td style="padding:8px;text-align:center">${item.quantity}</td>
        <td style="padding:8px;text-align:right">${money(item.sellPrice)}</td>
        <td style="padding:8px;text-align:right">${money(item.discount)}</td>
        <td style="padding:8px;text-align:right">${money(item.quantity * item.sellPrice - item.discount)}</td>
        <td style="padding:8px;text-align:center"><button type="button" data-remove-cart="${index}" style="color:#a01836">Remove</button></td>
      </tr>`).join('') :
      '<tr><td colspan="7" style="padding:12px;text-align:center;color:#777">No products added yet.</td></tr>';

    body.querySelectorAll('[data-remove-cart]').forEach(btn => {
        btn.addEventListener('click', () => {
            cart.splice(Number(btn.dataset.removeCart), 1);
            renderCart();
        });
    });

    const gross = cart.reduce((a, x) => a + x.quantity * x.sellPrice, 0);
    const discount = cart.reduce((a, x) => a + x.discount, 0);
    const net = gross - discount;
    setText('rrCartCount', cart.length + (cart.length === 1 ? ' item' : ' items'));
    setText('rrCartGross', 'Subtotal: ' + money(gross));
    setText('rrCartDiscount', 'Discount: ' + money(discount));
    setText('rrCartNet', 'Payable: ' + money(net));
    if ($('rrCheckoutBtn')) $('rrCheckoutBtn').disabled = cart.length === 0;
}

async function lookup() {
    const code = $('barcodeInput')?.value.trim() || '';
    if (!code) return toast('Scan or enter a barcode first.');
    try {
        const r = await api('lookup', { code });
        selected = r.product;
        ensureCartUI();
        $('selectedProduct')?.classList.remove('hidden');
        setText('pName', selected.name);
        setText('pMeta', selected.productId + ' • ' +
            (selected.colour || 'Colour not set') + ' • ' +
            (selected.design || 'Design not set') + ' • Barcode: ' + selected.barcode);
        setText('pPrice', money(selected.sellPrice));
        setText('pStock', 'Available stock: ' + selected.stock);
        setValue('sellingPrice', selected.sellPrice);
        setValue('quantity', 1);
        setValue('discount', 0);
        if ($('saveSaleBtn')) $('saveSaleBtn').disabled = false;
        calc();
        toast('Product found. Add it to the cart.');
    } catch (e) {
        selected = null;
        $('selectedProduct')?.classList.add('hidden');
        if ($('saveSaleBtn')) $('saveSaleBtn').disabled = true;
        toast(e.message);
    }
}

function calc() {
    const qty = Math.max(0, Number($('quantity')?.value) || 0);
    const price = Math.max(0, Number($('sellingPrice')?.value) || 0);
    const discount = Math.max(0, Number($('discount')?.value) || 0);
    setText('billTotal', money(qty * price));
    setText('billDiscount', money(discount));
    setText('netPayable', money(Math.max(0, qty * price - discount)));
}

function addSelectedToCart() {
    if (!selected) return toast('Select a product first.');
    const quantity = Number($('quantity')?.value);
    const sellPrice = Number($('sellingPrice')?.value);
    const discount = Number($('discount')?.value || 0);
    if (!Number.isInteger(quantity) || quantity < 1) return toast('Enter a valid whole-number quantity.');
    if (![sellPrice, discount].every(Number.isFinite) || sellPrice < 0 || discount < 0) {
        return toast('Enter a valid price and discount.');
    }
    if (quantity > Number(selected.stock)) return toast('Insufficient stock. Available: ' + selected.stock);
    if (discount > quantity * sellPrice) return toast('Discount cannot exceed this product line total.');

    // Same product can be merged only if price and colour/design identity match.
    const existing = cart.find(x => x.productId === selected.productId && x.sellPrice === sellPrice);
    if (existing) {
        if (existing.quantity + quantity > Number(selected.stock)) {
            return toast('Cart quantity exceeds available stock for this product.');
        }
        existing.quantity += quantity;
        existing.discount += discount;
    } else {
        cart.push({
            productId: selected.productId, name: selected.name,
            colour: selected.colour || '', design: selected.design || '',
            stock: Number(selected.stock), quantity, sellPrice, discount
        });
    }
    renderCart();
    toast(selected.name + ' added to cart.');
    setValue('barcodeInput', '');
    selected = null;
    $('selectedProduct')?.classList.add('hidden');
    if ($('saveSaleBtn')) $('saveSaleBtn').disabled = true;
}

async function checkoutCart() {
    if (!cart.length) return toast('Add products to the cart first.');
    const customerName = $('customerName')?.value.trim() || '';
    const mobile = $('customerMobile')?.value.trim() || '';
    const paymentMode = $('paymentMode')?.value || 'UPI';
    const saleItems = cart.map(x => ({
        productId: x.productId, quantity: x.quantity,
        sellPrice: x.sellPrice, discount: x.discount
    }));

    $('rrCheckoutBtn').disabled = true;
    try {
        const r = await api('sale', { items: saleItems, customerName, mobile, paymentMode });
        const invoiceItems = cart.map(x => ({ ...x }));
        populateInvoice({
            customerName, mobile, paymentMode,
            items: invoiceItems,
            grossTotal: r.grossTotal,
            discountTotal: r.discountTotal,
            netSale: r.netSale
        }, r.invoice);
        toast('Sale saved. Invoice: ' + r.invoice);
        cart = [];
        renderCart();
        setValue('barcodeInput', '');
        setValue('customerName', '');
        setValue('customerMobile', '');
        await refresh();
        setTimeout(() => window.print(), 300);
    } catch (e) {
        toast(e.message);
    } finally {
        if ($('rrCheckoutBtn')) $('rrCheckoutBtn').disabled = cart.length === 0;
    }
}

// INVOICE: existing invoice fields are populated with combined sale details.
// For a dedicated per-line invoice table, see the HTML note in the included README.

function populateInvoice(sale, invoice) {
    lastInvoice = { ...sale, invoice };
    const items = sale.items || [];
    const totalQty = items.reduce((a, x) => a + Number(x.quantity || 0), 0);

    const body = $('invoiceItemsBody');
    if (body) {
        body.innerHTML = items.map((item, index) => {
            const lineTotal = Number(item.quantity || 0) * Number(item.sellPrice || 0);
            const lineDiscount = Number(item.discount || 0);
            const description = [
                item.name || 'Product',
                item.colour ? 'Colour: ' + item.colour : '',
                item.design ? 'Design: ' + item.design : '',
                item.productId ? 'ID: ' + item.productId : ''
            ].filter(Boolean).join(' • ');
            return `<tr>
                <td>${String(index + 1).padStart(2, '0')}</td>
                <td>${esc(description)}</td>
                <td>${Number(item.quantity || 0)}</td>
                <td>${money(item.sellPrice)}</td>
                <td>${money(lineTotal)}</td>
            </tr>`;
        }).join('') || '<tr><td colspan="5">No products</td></tr>';
    }

    const gross = Number(sale.grossTotal ?? items.reduce((a, x) =>
        a + Number(x.quantity || 0) * Number(x.sellPrice || 0), 0));
    const discount = Number(sale.discountTotal ?? items.reduce((a, x) =>
        a + Number(x.discount || 0), 0));
    const net = Number(sale.netSale ?? Math.max(0, gross - discount));
    const paid = String(sale.paymentMode || '').toLowerCase() === 'credit' ? 0 : net;
    const data = {
        invoiceNumber: invoice,
        invoiceDate: new Date().toLocaleString('en-IN'),
        invoiceCustomer: sale.customerName || 'Walk-in Customer',
        invoiceMobile: sale.mobile || '-',
        invoicePayment: sale.paymentMode || '-',
        invoiceTotal: money(gross),
        invoiceDiscount: money(discount),
        invoiceNet: money(net),
        invoicePaid: money(paid),
        invoiceBalance: money(Math.max(0, net - paid))
    };
    Object.entries(data).forEach(([id, value]) => setText(id, value));
}
function printInvoice() {
    if (!lastInvoice) return toast('Please complete a sale before printing an invoice.');
    window.print();
}

// ADD PRODUCT

async function saveProduct() {
    const productId = $('newId')?.value.trim() || '';
    const name = $('newName')?.value.trim() || '';
    const data = {
        productId, name,
        purchasePrice: Number($('newCost')?.value || 0),
        sellPrice: Number($('newSell')?.value),
        barcode: $('newBarcode')?.value.trim() || productId,
        stock: Number($('newStock')?.value),
        colour: $('newColour')?.value.trim() || '',
        design: $('newDesign')?.value.trim() || ''
    };
    if (!data.productId || !data.name) return toast('Product ID and name are required.');
    if ([data.purchasePrice, data.sellPrice, data.stock].some(n => !Number.isFinite(n) || n < 0)) {
        return toast('Enter valid non-negative amounts and stock.');
    }
    if (!Number.isInteger(data.stock)) return toast('Opening stock must be a whole number.');

    try {
        await api('addProduct', data);
        toast('Product added with colour/design details.');
        $('productForm')?.classList.add('hidden');
        ['newId', 'newName', 'newCost', 'newSell', 'newBarcode', 'newColour', 'newDesign']
            .forEach(id => setValue(id, ''));
        setValue('newStock', 1);
        await refresh();
    } catch (e) { toast(e.message); }
}

// CAMERA SCANNER

async function toggleCamera() {
    if (scanner) {
        await scanner.stop().catch(() => {});
        scanner.clear(); scanner = null;
        $('reader')?.classList.add('hidden');
        setText('cameraBtn', '▣ Scan with camera');
        return;
    }
    if (!window.Html5Qrcode) return toast('Camera scanner library did not load.');
    $('reader')?.classList.remove('hidden');
    setText('cameraBtn', 'Stop camera');
    scanner = new Html5Qrcode('reader');
    try {
        await scanner.start({ facingMode: 'environment' },
            { fps: 10, qrbox: { width: 240, height: 120 } },
            async text => {
                setValue('barcodeInput', text);
                await scanner.stop(); scanner.clear(); scanner = null;
                $('reader')?.classList.add('hidden');
                setText('cameraBtn', '▣ Scan with camera');
                lookup();
            }, () => {});
    } catch (e) {
        scanner = null; $('reader')?.classList.add('hidden');
        setText('cameraBtn', '▣ Scan with camera');
        toast('Camera unavailable. Allow camera permission and use HTTPS.');
    }
}

// EVENTS

document.querySelectorAll('.tab').forEach(button => {
    button.addEventListener('click', () => {
        document.querySelectorAll('.tab').forEach(x => x.classList.remove('active'));
        document.querySelectorAll('.panel').forEach(x => x.classList.remove('active'));
        button.classList.add('active');
        $('panel-' + button.dataset.tab)?.classList.add('active');
    });
});

if ($('lookupBtn')) $('lookupBtn').onclick = lookup;
if ($('barcodeInput')) $('barcodeInput').addEventListener('keydown', e => {
    if (e.key === 'Enter') lookup();
});
if ($('cameraBtn')) $('cameraBtn').onclick = toggleCamera;
if ($('saveSaleBtn')) {
    $('saveSaleBtn').textContent = 'Add to Cart';
    $('saveSaleBtn').onclick = addSelectedToCart;
}
if ($('refreshBtn')) $('refreshBtn').onclick = refresh;
if ($('addProductBtn')) $('addProductBtn').onclick = () => {
    $('productForm')?.classList.remove('hidden');
    ensureProductExtraFields();
};
if ($('cancelProductBtn')) $('cancelProductBtn').onclick = () => $('productForm')?.classList.add('hidden');
if ($('saveProductBtn')) $('saveProductBtn').onclick = saveProduct;
if ($('logoutBtn')) $('logoutBtn').onclick = logout;
['quantity', 'sellingPrice', 'discount'].forEach(id => {
    if ($(id)) $(id).addEventListener('input', calc);
});
if ($('productSearch')) $('productSearch').addEventListener('input', renderProducts);
if ($('salesSearch')) $('salesSearch').addEventListener('input', renderSales);
if ($('customerSearch')) $('customerSearch').addEventListener('input', renderCustomers);
if ($('printInvoiceBtn')) $('printInvoiceBtn').onclick = printInvoice;

document.addEventListener('DOMContentLoaded', () => {
    $('app')?.classList.add('hidden');
    ensureCartUI();
    initializeGoogleLogin();
});

// Ensure injected cart UI is created after login if markup is rendered late.
const rrCartObserver = new MutationObserver(() => {
    if ($('selectedProduct') && !$('rrCartPanel')) ensureCartUI();
});
rrCartObserver.observe(document.documentElement, { childList: true, subtree: true });
