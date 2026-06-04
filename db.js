const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, 'quick2pay.db');
let db;

async function initDB() {
  const SQL = await initSqlJs();
  if (fs.existsSync(DB_PATH)) {
    const buffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(buffer);
  } else {
    db = new SQL.Database();
  }
  createTables();
  return db;
}

function saveDB() {
  fs.writeFileSync(DB_PATH, Buffer.from(db.export()));
}

function createTables() {
  db.run(`
    CREATE TABLE IF NOT EXISTS merchants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      surname TEXT,
      full_name TEXT,
      photo TEXT,
      store_name TEXT NOT NULL,
      store_address TEXT NOT NULL,
      store_suburb TEXT,
      store_logo TEXT,
      store_type TEXT DEFAULT 'fastfood',
      email TEXT NOT NULL UNIQUE,
      phone TEXT,
      payment_method TEXT NOT NULL DEFAULT 'bank',
      bank_name TEXT,
      account_number TEXT,
      cashsend_phone TEXT,
      payout_interval INTEGER DEFAULT 2,
      password_hash TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      surname TEXT,
      full_name TEXT,
      photo TEXT,
      address TEXT,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      merchant_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      price REAL NOT NULL,
      image_url TEXT,
      stock INTEGER DEFAULT 1,
      category TEXT DEFAULT 'general',
      is_active INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (merchant_id) REFERENCES merchants(id)
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      merchant_id INTEGER NOT NULL,
      customer_id INTEGER NOT NULL,
      order_reference TEXT UNIQUE NOT NULL,
      product_ids TEXT NOT NULL,
      subtotal REAL NOT NULL,
      delivery_fee REAL DEFAULT 0,
      platform_fee REAL DEFAULT 0,
      total_amount REAL NOT NULL,
      customer_name TEXT,
      customer_phone TEXT,
      customer_address TEXT,
      delivery_type TEXT DEFAULT 'pickup',
      delivery_address TEXT,
      status TEXT DEFAULT 'pending',
      prep_status TEXT DEFAULT 'pending',
      payment_status TEXT DEFAULT 'unpaid',
      runner_id INTEGER,
      delivery_status TEXT,
      merchant_payout REAL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS runners (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      surname TEXT,
      full_name TEXT,
      photo TEXT,
      phone TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      vehicle_type TEXT DEFAULT 'bicycle',
      password_hash TEXT NOT NULL,
      status TEXT DEFAULT 'offline',
      total_earnings REAL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS platform_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_reference TEXT NOT NULL,
      amount REAL NOT NULL,
      fee REAL NOT NULL,
      merchant_payout REAL NOT NULL,
      merchant_id INTEGER NOT NULL,
      status TEXT DEFAULT 'pending',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS sms_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sender TEXT,
      message TEXT,
      reference TEXT,
      status TEXT DEFAULT 'received',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);
  saveDB();
}

function run(sql, params = []) { db.run(sql, params); saveDB(); }
function get(sql, params = []) {
  const s = db.prepare(sql); s.bind(params);
  if (s.step()) { const r = s.getAsObject(); s.free(); return r; }
  s.free(); return null;
}
function all(sql, params = []) {
  const s = db.prepare(sql); s.bind(params);
  const rows = [];
  while (s.step()) rows.push(s.getAsObject());
  s.free(); return rows;
}

// ---------- Merchant ----------
function addMerchant(data) {
  run(`INSERT INTO merchants (name, surname, full_name, photo, store_name, store_address, store_suburb, store_logo, store_type, email, phone, payment_method, bank_name, account_number, cashsend_phone, payout_interval, password_hash)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [data.name, data.surname, `${data.name} ${data.surname||''}`.trim(), data.photo, data.store_name, data.store_address, data.store_suburb, data.store_logo, data.store_type, data.email, data.phone, data.payment_method, data.bank_name, data.account_number, data.cashsend_phone, data.payout_interval, data.password_hash]);
}
function getMerchantByEmail(email) { return get('SELECT * FROM merchants WHERE email = ?', [email]); }
function getMerchantById(id) { return get('SELECT * FROM merchants WHERE id = ?', [id]); }
function getAllMerchants() { return all('SELECT m.*, (SELECT COUNT(*) FROM products WHERE merchant_id = m.id) as product_count FROM merchants m ORDER BY m.id DESC'); }
function deleteMerchant(merchantId) {
  run('DELETE FROM orders WHERE merchant_id = ?', [merchantId]);
  run('DELETE FROM products WHERE merchant_id = ?', [merchantId]);
  run('DELETE FROM platform_transactions WHERE merchant_id = ?', [merchantId]);
  run('DELETE FROM merchants WHERE id = ?', [merchantId]);
}

// ---------- Customer ----------
function addCustomer(data) {
  run('INSERT INTO customers (name, surname, full_name, photo, address, email, password_hash) VALUES (?,?,?,?,?,?,?)',
    [data.name, data.surname, `${data.name} ${data.surname||''}`.trim(), data.photo, data.address || null, data.email, data.password_hash]);
}
function getCustomerByEmail(email) { return get('SELECT * FROM customers WHERE email = ?', [email]); }
function getCustomerById(id) { return get('SELECT * FROM customers WHERE id = ?', [id]); }
function updateCustomerAddress(id, address) { run('UPDATE customers SET address = ? WHERE id = ?', [address, id]); }

// ---------- Product ----------
function addProduct(data) {
  run('INSERT INTO products (merchant_id, name, description, price, image_url, stock, category) VALUES (?,?,?,?,?,?,?)',
    [data.merchant_id, data.name, data.description, data.price, data.image_url, data.stock, data.category]);
}
function getProductsByMerchantId(merchantId) { return all('SELECT * FROM products WHERE merchant_id = ? AND is_active = 1', [merchantId]); }
function getProductById(id) { return get('SELECT * FROM products WHERE id = ?', [id]); }
function updateProduct(id, data) {
  run('UPDATE products SET name=?, description=?, price=?, stock=?, category=?, image_url=? WHERE id=?',
    [data.name, data.description, data.price, data.stock, data.category, data.image_url, id]);
}
function deleteProduct(id) { run('UPDATE products SET is_active = 0 WHERE id = ?', [id]); }

// ---------- Order ----------
function createOrder(data) {
  const platformFee = data.subtotal * (parseFloat(process.env.PLATFORM_FEE_PERCENT || 10) / 100);
  const total = data.subtotal + (data.delivery_fee || 0);
  const merchantPayout = total - platformFee - (data.delivery_fee || 0);
  
  run(`INSERT INTO orders (merchant_id, customer_id, order_reference, product_ids, subtotal, delivery_fee, platform_fee, total_amount, customer_name, customer_phone, customer_address, delivery_type, delivery_address, merchant_payout)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [data.merchant_id, data.customer_id, data.order_reference, data.product_ids, data.subtotal, data.delivery_fee || 0, platformFee, total, data.customer_name, data.customer_phone, data.customer_address, data.delivery_type || 'pickup', data.delivery_address || '', merchantPayout]);
  
  run('INSERT INTO platform_transactions (order_reference, amount, fee, merchant_payout, merchant_id) VALUES (?,?,?,?,?)',
    [data.order_reference, total, platformFee, merchantPayout, data.merchant_id]);
    
  return { orderRef: data.order_reference, total, platformFee, merchantPayout };
}
function getOrderByReference(ref) { return get('SELECT * FROM orders WHERE order_reference = ?', [ref]); }
function updateOrderPayment(ref) { run("UPDATE orders SET payment_status = 'paid', status = 'paid', updated_at = CURRENT_TIMESTAMP WHERE order_reference = ?", [ref]); }
function updatePrepStatus(ref, status) { run('UPDATE orders SET prep_status = ?, updated_at = CURRENT_TIMESTAMP WHERE order_reference = ?', [status, ref]); }
function getOrdersByMerchantId(merchantId) { return all('SELECT * FROM orders WHERE merchant_id = ? ORDER BY created_at DESC', [merchantId]); }
function getCustomerOrders(customerId) { return all('SELECT o.*, m.store_name FROM orders o JOIN merchants m ON m.id = o.merchant_id WHERE o.customer_id = ? ORDER BY o.created_at DESC', [customerId]); }

// ---------- Runner ----------
function addRunner(data) {
  run('INSERT INTO runners (name, surname, full_name, photo, phone, email, vehicle_type, password_hash) VALUES (?,?,?,?,?,?,?,?)',
    [data.name, data.surname, `${data.name} ${data.surname||''}`.trim(), data.photo, data.phone, data.email, data.vehicle_type, data.password_hash]);
}
function getRunnerByPhone(phone) { return get('SELECT * FROM runners WHERE phone = ?', [phone]); }
function getRunnerByEmail(email) { return get('SELECT * FROM runners WHERE email = ?', [email]); }
function getRunnerById(id) { return get('SELECT * FROM runners WHERE id = ?', [id]); }
function updateRunnerStatus(id, status) { run('UPDATE runners SET status = ? WHERE id = ?', [status, id]); }
function getAvailableDeliveries() {
  return all("SELECT o.*, m.store_name FROM orders o JOIN merchants m ON m.id = o.merchant_id WHERE o.delivery_type = 'delivery' AND o.payment_status = 'paid' AND o.delivery_status IS NULL ORDER BY o.created_at ASC");
}
function assignRunner(orderId, runnerId) {
  run('UPDATE orders SET runner_id = ?, delivery_status = ? WHERE id = ?', [runnerId, 'assigned', orderId]);
  updateRunnerStatus(runnerId, 'busy');
}
function updateDeliveryStatus(orderId, status) {
  run('UPDATE orders SET delivery_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [status, orderId]);
}
function getRunnerDeliveries(runnerId) {
  return all("SELECT o.*, m.store_name FROM orders o JOIN merchants m ON m.id = o.merchant_id WHERE o.runner_id = ? AND o.delivery_status != 'delivered' ORDER BY o.created_at DESC", [runnerId]);
}
function completeDelivery(orderId, runnerId) {
  const order = get('SELECT * FROM orders WHERE id = ?', [orderId]);
  if (order) {
    const deliveryFee = order.delivery_fee || 0;
    run('UPDATE runners SET total_earnings = total_earnings + ?, status = ? WHERE id = ?', [deliveryFee, 'online', runnerId]);
    updateDeliveryStatus(orderId, 'delivered');
  }
}

// ---------- SMS Log ----------
function addSmsLog(data) {
  run('INSERT INTO sms_logs (sender, message, reference, status) VALUES (?,?,?,?)',
    [data.sender, data.message, data.reference, data.status || 'received']);
}
function getSmsLogs(limit = 50) {
  return all('SELECT * FROM sms_logs ORDER BY created_at DESC LIMIT ?', [limit]);
}

// ---------- Payouts ----------
function getPendingPayouts() {
  return all("SELECT merchant_id, m.store_name, m.payment_method, m.bank_name, m.account_number, m.cashsend_phone, m.payout_interval, SUM(merchant_payout) as total_payout, COUNT(*) as order_count FROM orders o JOIN merchants m ON m.id = o.merchant_id WHERE o.payment_status = 'paid' AND o.merchant_payout > 0 GROUP BY merchant_id");
}

const dbReady = initDB();

module.exports = {
  addMerchant, getMerchantByEmail, getMerchantById, getAllMerchants, deleteMerchant,
  addCustomer, getCustomerByEmail, getCustomerById, updateCustomerAddress,
  addProduct, getProductsByMerchantId, getProductById, updateProduct, deleteProduct,
  createOrder, getOrderByReference, updateOrderPayment, updatePrepStatus, getOrdersByMerchantId, getCustomerOrders,
  addRunner, getRunnerByPhone, getRunnerByEmail, getRunnerById, updateRunnerStatus, getAvailableDeliveries, assignRunner, updateDeliveryStatus, getRunnerDeliveries, completeDelivery,
  addSmsLog, getSmsLogs,
  getPendingPayouts,
  run, dbReady
};