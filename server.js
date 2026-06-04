require('dotenv').config();
const express = require('express');
const session = require('express-session');
const path = require('path');
const bcrypt = require('bcrypt');
const multer = require('multer');
const crypto = require('crypto');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const upload = multer({ dest: path.join(__dirname, 'public', 'uploads') });

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(session({
  secret: process.env.SESSION_SECRET || 'dev-secret',
  resave: false,
  saveUninitialized: false
}));

app.use((req, res, next) => {
  if (req.session.merchantId) res.locals.merchant = db.getMerchantById(req.session.merchantId);
  if (req.session.customerId) res.locals.customer = db.getCustomerById(req.session.customerId);
  if (req.session.runnerId) res.locals.runner = db.getRunnerById(req.session.runnerId);
  if (req.session.isAdmin) res.locals.isAdmin = true;
  if (!req.session.cart) req.session.cart = [];
  res.locals.cart = req.session.cart;
  next();
});

function requireMerchant(req, res, next) { if (!req.session.merchantId) return res.redirect('/merchant/login'); next(); }
function requireCustomer(req, res, next) { if (!req.session.customerId) return res.redirect('/customer/login'); next(); }
function requireRunner(req, res, next) { if (!req.session.runnerId) return res.redirect('/runner/login'); next(); }
function requireAdmin(req, res, next) { if (!req.session.isAdmin) return res.redirect('/admin/login'); next(); }

// ==================== HOME ====================
app.get('/', (req, res) => {
  const merchants = db.getAllMerchants();
  res.render('index', { title: 'Quick 2 Pay', merchants });
});

// ==================== SMS MONITOR ====================
app.get('/sms-monitor', (req, res) => {
  res.render('merchant/sms-monitor');
});

// ==================== SMS LOG VIEWER ====================
app.get('/sms-log', (req, res) => {
  const logs = db.getSmsLogs(50);
  res.render('admin/sms-log', { logs });
});

// ==================== MERCHANT ROUTES ====================
app.get('/merchant/register', (req, res) => res.render('merchant/register', { title: 'Open Your Shop', error: null }));
app.post('/merchant/register', upload.fields([{ name: 'photo', maxCount: 1 }, { name: 'store_logo', maxCount: 1 }]), async (req, res) => {
  const { name, surname, store_name, store_address, store_suburb, store_type, email, phone, payment_method, bank_name, account_number, cashsend_phone, payout_interval, password } = req.body;
  if (!name || !store_name || !store_address || !email || !password) {
    return res.render('merchant/register', { title: 'Open Your Shop', error: 'Required fields missing.' });
  }
  if (db.getMerchantByEmail(email)) return res.render('merchant/register', { title: 'Open Your Shop', error: 'Email already registered.' });
  if (payment_method === 'bank' && (!bank_name || !account_number)) {
    return res.render('merchant/register', { title: 'Open Your Shop', error: 'Bank details are required for bank payouts.' });
  }
  if (payment_method === 'cashsend' && !cashsend_phone) {
    return res.render('merchant/register', { title: 'Open Your Shop', error: 'Phone number is required for cash send.' });
  }
  
  const hash = await bcrypt.hash(password, 10);
  db.addMerchant({
    name, surname, store_name, store_address, store_suburb,
    store_type: store_type || 'fastfood', email, phone,
    payment_method: payment_method || 'bank',
    bank_name: payment_method === 'bank' ? bank_name : null,
    account_number: payment_method === 'bank' ? account_number : null,
    cashsend_phone: payment_method === 'cashsend' ? cashsend_phone : null,
    payout_interval: parseInt(payout_interval) || 2,
    password_hash: hash,
    photo: req.files['photo'] ? '/uploads/' + req.files['photo'][0].filename : null,
    store_logo: req.files['store_logo'] ? '/uploads/' + req.files['store_logo'][0].filename : null
  });
  
  const m = db.getMerchantByEmail(email);
  req.session.merchantId = m.id;
  res.redirect('/merchant/dashboard');
});

app.get('/merchant/login', (req, res) => res.render('merchant/login', { title: 'Merchant Login', error: null }));
app.post('/merchant/login', async (req, res) => {
  const { email, password } = req.body;
  const m = db.getMerchantByEmail(email);
  if (!m || !await bcrypt.compare(password, m.password_hash)) {
    return res.render('merchant/login', { title: 'Merchant Login', error: 'Invalid credentials.' });
  }
  req.session.merchantId = m.id;
  res.redirect('/merchant/dashboard');
});

app.get('/merchant/logout', (req, res) => { req.session.merchantId = null; res.redirect('/'); });

app.get('/merchant/dashboard', requireMerchant, (req, res) => {
  const m = db.getMerchantById(req.session.merchantId);
  const products = db.getProductsByMerchantId(m.id);
  const orders = db.getOrdersByMerchantId(m.id);
  res.render('merchant/dashboard', { merchant: m, products, orders });
});

app.post('/merchant/products/add', requireMerchant, upload.single('image'), (req, res) => {
  const { name, description, price, stock, category } = req.body;
  db.addProduct({
    merchant_id: req.session.merchantId,
    name, description,
    price: parseFloat(price),
    image_url: req.file ? '/uploads/' + req.file.filename : null,
    stock: parseInt(stock) || 1,
    category: category || 'general'
  });
  res.redirect('/merchant/dashboard');
});

app.post('/merchant/orders/:ref/status', requireMerchant, (req, res) => {
  const { prep_status } = req.body;
  if (['preparing', 'done'].includes(prep_status)) {
    db.updatePrepStatus(req.params.ref, prep_status);
  }
  res.redirect('/merchant/dashboard');
});

// ==================== CUSTOMER ROUTES ====================
app.get('/customer/register', (req, res) => res.render('customer/register', { title: 'Create Account', error: null }));
app.post('/customer/register', upload.single('photo'), async (req, res) => {
  const { name, surname, address, email, password } = req.body;
  if (!name || !email || !password) {
    return res.render('customer/register', { title: 'Create Account', error: 'Required fields missing.' });
  }
  if (db.getCustomerByEmail(email)) return res.render('customer/register', { title: 'Create Account', error: 'Email already registered.' });
  
  const hash = await bcrypt.hash(password, 10);
  db.addCustomer({
    name, surname, address: address || null,
    password_hash: hash,
    photo: req.file ? '/uploads/' + req.file.filename : null
  });
  
  const c = db.getCustomerByEmail(email);
  req.session.customerId = c.id;
  res.redirect('/');
});

app.get('/customer/login', (req, res) => res.render('customer/login', { title: 'Login', error: null }));
app.post('/customer/login', async (req, res) => {
  const { email, password } = req.body;
  const c = db.getCustomerByEmail(email);
  if (!c || !await bcrypt.compare(password, c.password_hash)) {
    return res.render('customer/login', { title: 'Login', error: 'Invalid credentials.' });
  }
  req.session.customerId = c.id;
  res.redirect('/');
});

app.get('/customer/logout', (req, res) => { req.session.customerId = null; res.redirect('/'); });

app.get('/customer/orders', requireCustomer, (req, res) => {
  const orders = db.getCustomerOrders(req.session.customerId);
  res.render('customer/orders', { orders });
});

// ==================== SHOP & ORDERING ====================
app.get('/shop/:id', (req, res) => {
  const merchant = db.getMerchantById(parseInt(req.params.id));
  if (!merchant) return res.status(404).send('Shop not found');
  const products = db.getProductsByMerchantId(merchant.id);
  res.render('shop/view', { shop: merchant, products });
});

app.post('/shop/:id/cart/add', (req, res) => {
  const product = db.getProductById(parseInt(req.body.product_id));
  if (!product) return res.status(404).send('Product not found');
  const existing = req.session.cart.find(i => i.id === product.id);
  if (existing) {
    existing.quantity = (existing.quantity || 1) + 1;
  } else {
    req.session.cart.push({ id: product.id, name: product.name, price: product.price, quantity: 1 });
  }
  res.redirect(`/shop/${req.params.id}`);
});

app.get('/checkout', requireCustomer, (req, res) => {
  if (!req.session.cart || !req.session.cart.length) return res.redirect('/');
  const customer = db.getCustomerById(req.session.customerId);
  res.render('shop/checkout', { error: null, customer });
});

app.post('/checkout', requireCustomer, (req, res) => {
  const cart = req.session.cart;
  if (!cart || !cart.length) return res.redirect('/');
  
  const c = db.getCustomerById(req.session.customerId);
  const { delivery_type, delivery_address, merchant_id } = req.body;
  const merchant = db.getMerchantById(parseInt(merchant_id));
  if (!merchant) return res.render('shop/checkout', { error: 'Invalid shop.', customer: c });
  
  const finalAddress = delivery_address || c.address;
  if (!finalAddress) {
    return res.render('shop/checkout', { error: 'Delivery address is required.', customer: c });
  }
  if (delivery_address && delivery_address !== c.address) {
    db.updateCustomerAddress(c.id, delivery_address);
  }
  
  const subtotal = cart.reduce((s, i) => s + i.price * (i.quantity || 1), 0);
  const orderRef = `Q2P-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  
  db.createOrder({
    merchant_id: merchant.id,
    customer_id: c.id,
    order_reference: orderRef,
    product_ids: cart.map(i => `${i.id}:${i.quantity || 1}`).join(','),
    subtotal,
    customer_name: c.full_name,
    customer_phone: '',
    customer_address: finalAddress,
    delivery_type: delivery_type || 'pickup',
    delivery_address: finalAddress
  });
  
  req.session.cart = [];
  res.redirect(`/order/${orderRef}`);
});

app.get('/order/:ref', (req, res) => {
  const order = db.getOrderByReference(req.params.ref);
  if (!order) return res.status(404).send('Order not found');
  const merchant = db.getMerchantById(order.merchant_id);
  res.render('shop/order-status', { order, merchant, platformPayshapId: process.env.PLATFORM_PAYSHAP_ID });
});

app.get('/api/order/:ref/status', (req, res) => {
  const order = db.getOrderByReference(req.params.ref);
  if (!order) return res.status(404).json({ error: 'Not found' });
  const runner = order.runner_id ? db.getRunnerById(order.runner_id) : null;
  res.json({
    payment_status: order.payment_status,
    status: order.status,
    prep_status: order.prep_status,
    delivery_status: order.delivery_status,
    runner_name: runner ? runner.full_name : null,
    runner_phone: runner ? runner.phone : null,
    runner_photo: runner ? runner.photo : null
  });
});

// ==================== SMS PAYMENT WEBHOOK ====================
app.post('/api/sms-payment', (req, res) => {
  const { sender, message, reference } = req.body;
  console.log(`📱 SMS from ${sender}: ${message ? message.substring(0, 50) : 'no message'}`);

  let orderRef = reference;
  if (!orderRef && message) {
    const match = message.match(/(Q2P-[A-Z0-9]+)/i);
    if (match) orderRef = match[1].toUpperCase();
  }

  // Always log the incoming SMS
  db.addSmsLog({ sender, message, reference: orderRef, status: orderRef ? 'matched' : 'no-reference' });

  if (!orderRef) return res.json({ success: false, message: 'No reference found' });

  const order = db.getOrderByReference(orderRef);
  if (!order) {
    db.addSmsLog({ sender, message, reference: orderRef, status: 'no-order' });
    return res.json({ success: false, message: 'No matching order' });
  }

  if (order.payment_status === 'paid') return res.json({ success: true, message: 'Already paid' });

  db.updateOrderPayment(orderRef);
  db.addSmsLog({ sender, message, reference: orderRef, status: 'paid' });
  console.log(`✅ Order ${orderRef} PAID via SMS`);
  res.json({ success: true, message: 'Payment confirmed', orderRef });
});

// ==================== PAYMENT WEBHOOK (generic) ====================
app.post('/api/payment-confirm', (req, res) => {
  const { reference, amount, message } = req.body;
  let orderRef = reference;
  
  if (!orderRef && message) {
    const match = message.match(/(Q2P-[A-Z0-9]+)/i);
    if (match) orderRef = match[1].toUpperCase();
  }
  
  console.log(`💰 Payment received: ${orderRef} - R${amount}`);
  
  if (!orderRef) return res.json({ success: false, message: 'No reference found' });
  
  const order = db.getOrderByReference(orderRef);
  if (!order) return res.json({ success: false, message: 'Order not found' });
  if (order.payment_status === 'paid') return res.json({ success: true, message: 'Already paid' });
  
  db.updateOrderPayment(orderRef);
  console.log(`✅ Order ${orderRef} marked as PAID`);
  res.json({ success: true, message: 'Payment confirmed', orderRef });
});

// ==================== RUNNER ROUTES ====================
app.get('/runner/register', (req, res) => res.render('runner/register', { title: 'Become a Delivery Partner', error: null }));
app.post('/runner/register', upload.single('photo'), async (req, res) => {
  const { name, surname, phone, email, vehicle_type, password } = req.body;
  if (!name || !phone || !email || !password) {
    return res.render('runner/register', { title: 'Become a Delivery Partner', error: 'Name, phone, email, and password are required.' });
  }
  if (db.getRunnerByPhone(phone)) return res.render('runner/register', { title: 'Become a Delivery Partner', error: 'Phone already registered.' });
  if (db.getRunnerByEmail(email)) return res.render('runner/register', { title: 'Become a Delivery Partner', error: 'Email already registered.' });
  
  const hash = await bcrypt.hash(password, 10);
  db.addRunner({
    name, surname, phone, email,
    vehicle_type: vehicle_type || 'bicycle',
    password_hash: hash,
    photo: req.file ? '/uploads/' + req.file.filename : null
  });
  
  res.redirect('/runner/login');
});

app.get('/runner/login', (req, res) => res.render('runner/login', { title: 'Delivery Partner Login', error: null }));
app.post('/runner/login', async (req, res) => {
  const { phone, password } = req.body;
  const r = db.getRunnerByPhone(phone);
  if (!r || !await bcrypt.compare(password, r.password_hash)) {
    return res.render('runner/login', { title: 'Delivery Partner Login', error: 'Invalid credentials.' });
  }
  req.session.runnerId = r.id;
  db.updateRunnerStatus(r.id, 'online');
  res.redirect('/runner/dashboard');
});

app.get('/runner/logout', (req, res) => {
  if (req.session.runnerId) db.updateRunnerStatus(req.session.runnerId, 'offline');
  req.session.runnerId = null;
  res.redirect('/');
});

app.get('/runner/dashboard', requireRunner, (req, res) => {
  const r = db.getRunnerById(req.session.runnerId);
  const available = db.getAvailableDeliveries();
  const myDeliveries = db.getRunnerDeliveries(r.id);
  res.render('runner/dashboard', { runner: r, available, myDeliveries });
});

app.post('/runner/deliveries/:id/accept', requireRunner, (req, res) => {
  db.assignRunner(parseInt(req.params.id), req.session.runnerId);
  res.redirect('/runner/dashboard');
});

app.post('/runner/deliveries/:id/status', requireRunner, (req, res) => {
  const { status } = req.body;
  if (status === 'delivered') {
    db.completeDelivery(parseInt(req.params.id), req.session.runnerId);
  } else {
    db.updateDeliveryStatus(parseInt(req.params.id), status);
  }
  res.redirect('/runner/dashboard');
});

// ==================== ADMIN ROUTES ====================
app.get('/admin/login', (req, res) => {
  res.render('admin/login', { title: 'Admin Login', error: null });
});

app.post('/admin/login', (req, res) => {
  const { password } = req.body;
  if (password === process.env.ADMIN_PASSWORD) {
    req.session.isAdmin = true;
    return res.redirect('/admin/dashboard');
  }
  res.render('admin/login', { title: 'Admin Login', error: 'Invalid admin password.' });
});

app.get('/admin/logout', (req, res) => {
  req.session.isAdmin = false;
  res.redirect('/');
});

app.get('/admin/dashboard', requireAdmin, (req, res) => {
  const merchants = db.getAllMerchants();
  res.render('admin/dashboard', { title: 'Admin Dashboard', merchants });
});

app.post('/admin/shops/:id/delete', requireAdmin, (req, res) => {
  db.deleteMerchant(parseInt(req.params.id));
  res.redirect('/admin/dashboard');
});

// ==================== START ====================
db.dbReady.then(() => {
  app.listen(PORT, () => console.log(`🟢 Quick 2 Pay running at http://localhost:${PORT}`));
});