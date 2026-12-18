
/* Rangresha frontend
   Google Apps Script + Google Sheets
   Google Identity Services authentication
*/

const API_URL =
    'https://script.google.com/macros/s/AKfycbwB7BFRw435TnYeCoilaRBe7Af8EpgmiLi2EbfipRbRWSdB7HSmVagz5vXnRRuT4X_U/exec';

// Replace with your Google OAuth Client ID
const GOOGLE_CLIENT_ID =
    '1086669464056-0rl1er3mlqfa9blbs4i761m3l8gksp09.apps.googleusercontent.com';

let googleIdToken = null;
let loggedInEmail = null;

let products = [];
let sales = [];
let customers = [];
let selected = null;
let scanner = null;
let lastInvoice = null;

const $ = id => document.getElementById(id);

const money = n =>
    '₹' + Number(n || 0).toLocaleString('en-IN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });

function setText(id, value) {
    const el = $(id);

    if (!el) {
        console.warn('Missing HTML element:', id);
        return;
    }

    el.textContent = value ?? '';
}

function setValue(id, value) {
    const el = $(id);
    if (el) el.value = value ?? '';
}

function toast(msg) {
    const t = $('toast');

    if (!t) {
        console.log(msg);
        return;
    }

    t.textContent = msg;
    t.classList.add('show');

    setTimeout(() => {
        t.classList.remove('show');
    }, 3000);
}

function decodeJwtPayload(token) {
    try {
        const payload = token.split('.')[1];
        const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
        return JSON.parse(atob(base64));
    } catch (e) {
        return {};
    }
}

// GOOGLE LOGIN

function handleGoogleLogin(response) {
    if (!response || !response.credential) {
        toast('Google login failed. Please try again.');
        return;
    }

    googleIdToken = response.credential;

    // Used only for displaying the signed-in account.
    // Actual token verification happens on the Apps Script backend.
    const user = decodeJwtPayload(googleIdToken);

    loggedInEmail = user.email || '';

    setText('loginMessage', 'Signed in as ' + loggedInEmail);
    setText('loggedInEmail', loggedInEmail);

    const loginSection = $('loginSection');
    const appSection = $('app');

    if (loginSection) loginSection.classList.add('hidden');
    if (appSection) appSection.classList.remove('hidden');

    setConnected(false, 'Connecting to Google Sheets...');

    refresh();
}

function initializeGoogleLogin() {
    if (
        !GOOGLE_CLIENT_ID ||
        GOOGLE_CLIENT_ID.startsWith('YOUR_')
    ) {
        setText(
            'loginMessage',
            'Please configure your Google OAuth Client ID in app.js.'
        );
        return;
    }

    if (!window.google?.accounts?.id) {
        setTimeout(initializeGoogleLogin, 500);
        return;
    }

    google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: handleGoogleLogin,
        auto_select: false,
        cancel_on_tap_outside: true
    });

    const button = $('googleSignIn');

    if (button) {
        button.innerHTML = '';

        google.accounts.id.renderButton(button, {
            theme: 'outline',
            size: 'large',
            shape: 'rectangular',
            text: 'signin_with',
            width: 280
        });
    }
}

function logout() {
    googleIdToken = null;
    loggedInEmail = null;

    products = [];
    sales = [];
    customers = [];
    selected = null;
    lastInvoice = null;

    if (window.google?.accounts?.id) {
        google.accounts.id.disableAutoSelect();
    }

    if ($('app')) $('app').classList.add('hidden');
    if ($('loginSection')) $('loginSection').classList.remove('hidden');

    setConnected(false, 'Not connected');
    setText('loginMessage', 'Please sign in with your authorized Google account.');
    toast('You have been logged out.');
}

// API CONNECTION

function api(action, data = {}) {
    return new Promise((resolve, reject) => {
        if (!googleIdToken) {
            return reject(new Error('Please sign in with Google first.'));
        }

        if (!API_URL || API_URL.startsWith('PASTE_')) {
            return reject(new Error('Add your Apps Script Web App URL.'));
        }

        const cb = 'rangresha_cb_' +
            Date.now() + '_' + Math.floor(Math.random() * 1e5);

        const script = document.createElement('script');

        const timer = setTimeout(() => {
            cleanup();
            reject(new Error(
                'Request timed out. Check internet and Apps Script deployment.'
            ));
        }, 20000);

        function cleanup() {
            clearTimeout(timer);
            delete window[cb];
            script.remove();
        }

        window[cb] = res => {
            cleanup();

            if (res && res.ok) {
                resolve(res);
            } else {
                reject(new Error(res?.error || 'Request failed.'));
            }
        };

        script.onerror = () => {
            cleanup();
            reject(new Error(
                'Could not connect to Google Sheets. Check API URL and deployment.'
            ));
        };

        const params = new URLSearchParams({
            action,
            idToken: googleIdToken,
            callback: cb,
            payload: JSON.stringify(data)
        });

        script.src = API_URL + '?' + params.toString();
        document.body.appendChild(script);
    });
}

// CONNECTION STATUS

function setConnected(ok, msg) {
    const el = $('connection');
    if (!el) return;

    el.textContent =
        msg || (ok ? 'Connected to Google Sheets' : 'Not connected');

    el.style.background = ok ? '#e8f5ed' : '#f4edf0';
    el.style.color = ok ? '#217a50' : '#641b32';
}

// REFRESH DATA

async function refresh() {
    if (!googleIdToken) return;

    try {
        const r = await api('bootstrap');

        products = r.products || [];
        sales = r.sales || [];
        customers = r.customers || [];

        renderAll();

        setConnected(true, 'Connected to Google Sheets');

        setText(
            'scanMessage',
            'Ready. Scan a product barcode or enter its Product ID.'
        );

    } catch (e) {
        setConnected(false, e.message);
        setText('scanMessage', e.message);
        toast(e.message);
    }
}

// DASHBOARD

function renderAll() {
    setText('statProducts', products.length);

    setText(
        'statStock',
        products.reduce((a, p) => a + Number(p.stock || 0), 0)
    );

    setText(
        'statSales',
        money(sales.reduce((a, s) => a + Number(s.netSale || 0), 0))
    );

    renderProducts();
    renderSales();
    renderCustomers();
}

// PRODUCTS

function renderProducts() {
    const search = $('productSearch');
    const q = search ? search.value.toLowerCase() : '';

    const rows = products.filter(p =>
        [p.productId, p.name, p.barcode]
            .join(' ')
            .toLowerCase()
            .includes(q)
    );

    const body = $('productsBody');
    if (!body) return;

    body.innerHTML = rows.length
        ? rows.map(p => `
            <tr>
                <td>${esc(p.productId)}</td>
                <td>${esc(p.name)}</td>
                <td>${money(p.sellPrice)}</td>
                <td>${Number(p.stock || 0)}</td>
            </tr>
        `).join('')
        : '<tr><td colspan="4" class="empty">No matching products.</td></tr>';
}

// SALES HISTORY

function renderSales() {
    const search = $('salesSearch');
    const q = search ? search.value.toLowerCase() : '';

    const rows = sales.filter(s =>
        [s.invoice, s.productName, s.customerName, s.mobile]
            .join(' ')
            .toLowerCase()
            .includes(q)
    );

    const body = $('salesBody');
    if (!body) return;

    body.innerHTML = rows.length
        ? rows.slice().reverse().map(s => `
            <tr>
                <td>${esc(s.date)}</td>
                <td>${esc(s.invoice)}</td>
                <td>${esc(s.productName)}</td>
                <td>${esc(s.customerName || 'Walk-in')}</td>
                <td>${Number(s.quantity || 0)}</td>
                <td>${money(s.netSale)}</td>
            </tr>
        `).join('')
        : '<tr><td colspan="6" class="empty">No sales found.</td></tr>';
}

// CUSTOMERS

function renderCustomers() {
    const search = $('customerSearch');
    const q = search ? search.value.toLowerCase() : '';

    const rows = customers.filter(c =>
        [c.name, c.mobile].join(' ').toLowerCase().includes(q)
    );

    const body = $('customersBody');
    if (!body) return;

    body.innerHTML = rows.length
        ? rows.map(c => `
            <tr>
                <td>${esc(c.name)}</td>
                <td>${esc(c.mobile)}</td>
                <td>${Number(c.orders || 0)}</td>
                <td>${money(c.totalSpend)}</td>
            </tr>
        `).join('')
        : '<tr><td colspan="4" class="empty">No customers yet.</td></tr>';
}

// HTML ESCAPE

function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, c => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    }[c]));
}

// PRODUCT LOOKUP

async function lookup() {
    const input = $('barcodeInput');
    const code = input ? input.value.trim() : '';

    if (!code) {
        return toast('Scan or enter a barcode first.');
    }

    try {
        const r = await api('lookup', { code });

        selected = r.product;

        $('selectedProduct')?.classList.remove('hidden');

        setText('pName', selected.name);
        setText(
            'pMeta',
            selected.productId + ' • Barcode: ' + selected.barcode
        );
        setText('pPrice', money(selected.sellPrice));
        setText('pStock', 'Available stock: ' + selected.stock);

        setValue('sellingPrice', selected.sellPrice);
        setValue('quantity', 1);
        setValue('discount', 0);

        if ($('saveSaleBtn')) $('saveSaleBtn').disabled = false;

        calc();
        toast('Product found.');

    } catch (e) {
        selected = null;

        $('selectedProduct')?.classList.add('hidden');

        if ($('saveSaleBtn')) $('saveSaleBtn').disabled = true;

        toast(e.message);
    }
}

// BILL CALCULATION

function calc() {
    const qty = Math.max(0, Number($('quantity')?.value) || 0);
    const price = Math.max(0, Number($('sellingPrice')?.value) || 0);
    const discount = Math.max(0, Number($('discount')?.value) || 0);

    const total = qty * price;
    const net = Math.max(0, total - discount);

    setText('billTotal', money(total));
    setText('billDiscount', money(discount));
    setText('netPayable', money(net));
}

// INVOICE

function populateInvoice(sale, invoice) {
    lastInvoice = {
        ...sale,
        productName: selected?.name || '',
        invoice
    };

    const invoiceData = {
        invoiceNumber: invoice,
        invoiceDate: new Date().toLocaleString('en-IN'),
        invoiceCustomer: sale.customerName || 'Walk-in Customer',
        invoiceMobile: sale.mobile || '-',
        invoiceProduct: selected?.name || '',
        invoiceQty: sale.quantity,
        invoicePrice: money(sale.sellPrice),
        invoiceAmount: money(sale.sellPrice * sale.quantity),
        invoiceTotal: money(sale.sellPrice * sale.quantity),
        invoiceDiscount: money(sale.discount),
        invoiceNet: money(
            (sale.sellPrice * sale.quantity) - sale.discount
        ),
        invoicePayment: sale.paymentMode
    };

    Object.entries(invoiceData).forEach(([id, value]) => {
        setText(id, value);
    });

    setText('invoicePhone', '+91 9011998124');
    setText('invoiceInstagram', 'rangresha_official');
    setText('invoiceFacebook', 'rangresha_official');
}

function printInvoice() {
    if (!lastInvoice) {
        return toast('Please save a sale before printing an invoice.');
    }

    window.print();
}

// SAVE SALE

async function saveSale() {
    if (!selected) return;

    const data = {
        productId: selected.productId,
        customerName: $('customerName')?.value.trim() || '',
        mobile: $('customerMobile')?.value.trim() || '',
        quantity: Number($('quantity')?.value),
        sellPrice: Number($('sellingPrice')?.value),
        discount: Number($('discount')?.value),
        paymentMode: $('paymentMode')?.value || ''
    };

    if (!Number.isInteger(data.quantity) || data.quantity < 1) {
        return toast('Enter a valid whole-number quantity.');
    }

    if (
        !Number.isFinite(data.sellPrice) ||
        !Number.isFinite(data.discount) ||
        data.sellPrice < 0 ||
        data.discount < 0
    ) {
        return toast('Enter a valid price and discount.');
    }

    if (data.discount > data.sellPrice * data.quantity) {
        return toast('Discount cannot exceed bill total.');
    }

    const productForInvoice = selected;

    if ($('saveSaleBtn')) $('saveSaleBtn').disabled = true;

    try {
        const r = await api('sale', data);

        selected = productForInvoice;

        populateInvoice(data, r.invoice);

        toast('Sale saved. Invoice: ' + r.invoice);

        setValue('barcodeInput', '');
        setValue('customerName', '');
        setValue('customerMobile', '');

        $('selectedProduct')?.classList.add('hidden');

        selected = null;

        await refresh();

        setTimeout(() => {
            window.print();
        }, 300);

    } catch (e) {
        toast(e.message);

    } finally {
        if ($('saveSaleBtn')) {
            $('saveSaleBtn').disabled = !selected;
        }
    }
}

// ADD PRODUCT

async function saveProduct() {
    const productId = $('newId')?.value.trim() || '';
    const productName = $('newName')?.value.trim() || '';

    const costField = $('newCost');
    const barcodeField = $('newBarcode');

    const data = {
        productId,
        name: productName,
        purchasePrice: costField ? Number(costField.value) : 0,
        sellPrice: Number($('newSell')?.value),
        barcode: barcodeField
            ? barcodeField.value.trim()
            : productId,
        stock: Number($('newStock')?.value)
    };

    if (!data.productId || !data.name) {
        return toast('Product ID and name are required.');
    }

    if (
        [data.purchasePrice, data.sellPrice, data.stock]
            .some(n => !Number.isFinite(n) || n < 0)
    ) {
        return toast('Enter valid non-negative amounts and stock.');
    }

    if (!Number.isInteger(data.stock)) {
        return toast('Opening stock must be a whole number.');
    }

    try {
        await api('addProduct', data);

        toast('Product added.');

        $('productForm')?.classList.add('hidden');

        ['newId', 'newName', 'newCost', 'newSell', 'newBarcode']
            .forEach(id => setValue(id, ''));

        setValue('newStock', 1);

        await refresh();

    } catch (e) {
        toast(e.message);
    }
}

// CAMERA BARCODE SCANNER

async function toggleCamera() {
    if (scanner) {
        await scanner.stop().catch(() => {});
        scanner.clear();
        scanner = null;

        $('reader')?.classList.add('hidden');

        setText('cameraBtn', '▣ Scan with camera');
        return;
    }

    if (!window.Html5Qrcode) {
        return toast('Camera scanner library did not load.');
    }

    $('reader')?.classList.remove('hidden');
    setText('cameraBtn', 'Stop camera');

    scanner = new Html5Qrcode('reader');

    try {
        await scanner.start(
            { facingMode: 'environment' },
            {
                fps: 10,
                qrbox: { width: 240, height: 120 }
            },
            async text => {
                setValue('barcodeInput', text);

                await scanner.stop();
                scanner.clear();
                scanner = null;

                $('reader')?.classList.add('hidden');
                setText('cameraBtn', '▣ Scan with camera');

                lookup();
            },
            () => {}
        );

    } catch (e) {
        scanner = null;

        $('reader')?.classList.add('hidden');
        setText('cameraBtn', '▣ Scan with camera');

        toast('Camera unavailable. Allow camera permission and use HTTPS.');
    }
}

// TAB NAVIGATION

document.querySelectorAll('.tab').forEach(button => {
    button.addEventListener('click', () => {
        document.querySelectorAll('.tab')
            .forEach(x => x.classList.remove('active'));

        document.querySelectorAll('.panel')
            .forEach(x => x.classList.remove('active'));

        button.classList.add('active');

        const panel = $('panel-' + button.dataset.tab);
        if (panel) panel.classList.add('active');
    });
});

// EVENT LISTENERS

if ($('lookupBtn')) $('lookupBtn').onclick = lookup;

if ($('barcodeInput')) {
    $('barcodeInput').addEventListener('keydown', e => {
        if (e.key === 'Enter') lookup();
    });
}

if ($('cameraBtn')) $('cameraBtn').onclick = toggleCamera;
if ($('saveSaleBtn')) $('saveSaleBtn').onclick = saveSale;
if ($('refreshBtn')) $('refreshBtn').onclick = refresh;

if ($('addProductBtn')) {
    $('addProductBtn').onclick = () =>
        $('productForm')?.classList.remove('hidden');
}

if ($('cancelProductBtn')) {
    $('cancelProductBtn').onclick = () =>
        $('productForm')?.classList.add('hidden');
}

if ($('saveProductBtn')) $('saveProductBtn').onclick = saveProduct;

if ($('logoutBtn')) $('logoutBtn').onclick = logout;

['quantity', 'sellingPrice', 'discount'].forEach(id => {
    if ($(id)) $(id).addEventListener('input', calc);
});

if ($('productSearch')) {
    $('productSearch').addEventListener('input', renderProducts);
}

if ($('salesSearch')) {
    $('salesSearch').addEventListener('input', renderSales);
}

if ($('customerSearch')) {
    $('customerSearch').addEventListener('input', renderCustomers);
}

if ($('printInvoiceBtn')) {
    $('printInvoiceBtn').onclick = printInvoice;
}

// START APPLICATION

document.addEventListener('DOMContentLoaded', () => {
    if ($('app')) $('app').classList.add('hidden');

    initializeGoogleLogin();
});
