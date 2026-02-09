// server.js
const express = require('express');
const { Pool } = require('pg');
const path = require('path');

const app = express();
const port = process.env.PORT || 3000;
const dotenv=require('dotenv')

dotenv.config()
// PostgreSQL connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
});

app.use(express.json());
app.use(express.static('public'));

// Initialize database tables
async function initDB() {
  const client = await pool.connect();
  try {
    console.log('Starting database initialization...');
    
    // Create categories table
    await client.query(`
      CREATE TABLE IF NOT EXISTS categories (
        id SERIAL PRIMARY KEY,
        name VARCHAR(100) NOT NULL UNIQUE,
        description TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    console.log('✓ Categories table created/verified');

    // Create tools table
    await client.query(`
      CREATE TABLE IF NOT EXISTS tools (
        id SERIAL PRIMARY KEY,
        name VARCHAR(100) NOT NULL,
        category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
        quantity INTEGER NOT NULL DEFAULT 0,
        location VARCHAR(100),
        status VARCHAR(50) DEFAULT 'Available',
        purchase_date DATE,
        price DECIMAL(10, 2),
        description TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    console.log('✓ Tools table created/verified');

    // Create borrowing_records table
    await client.query(`
      CREATE TABLE IF NOT EXISTS borrowing_records (
        id SERIAL PRIMARY KEY,
        tool_id INTEGER REFERENCES tools(id) ON DELETE CASCADE,
        borrower_name VARCHAR(100) NOT NULL,
        borrower_contact VARCHAR(100),
        borrow_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        expected_return_date DATE,
        actual_return_date TIMESTAMP,
        status VARCHAR(50) DEFAULT 'Borrowed',
        notes TEXT
      );
    `);
    console.log('✓ Borrowing records table created/verified');

    console.log('✅ Database tables initialized successfully!');
  } catch (err) {
    console.error('❌ Error initializing database:', err);
    console.error('Error details:', err.message);
    throw err;
  } finally {
    client.release();
  }
}

// Serve HTML pages
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/inventory', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'inventory.html'));
});

app.get('/borrowing', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'borrowing.html'));
});

// Categories endpoints
app.get('/api/categories', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM categories ORDER BY name');
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/categories', async (req, res) => {
  const { name, description } = req.body;
  try {
    const result = await pool.query(
      'INSERT INTO categories (name, description) VALUES ($1, $2) RETURNING *',
      [name, description]
    );
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/categories/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM categories WHERE id = $1', [req.params.id]);
    res.json({ message: 'Category deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Tools endpoints
app.get('/api/tools', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT t.*, c.name as category_name 
      FROM tools t
      LEFT JOIN categories c ON t.category_id = c.id
      ORDER BY t.id DESC
    `);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/tools', async (req, res) => {
  const { name, category_id, quantity, location, status, purchase_date, price, description } = req.body;
  try {
    const result = await pool.query(
      'INSERT INTO tools (name, category_id, quantity, location, status, purchase_date, price, description) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *',
      [name, category_id, quantity, location, status, purchase_date, price, description]
    );
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/tools/:id', async (req, res) => {
  const { name, category_id, quantity, location, status, purchase_date, price, description } = req.body;
  try {
    const result = await pool.query(
      'UPDATE tools SET name=$1, category_id=$2, quantity=$3, location=$4, status=$5, purchase_date=$6, price=$7, description=$8 WHERE id=$9 RETURNING *',
      [name, category_id, quantity, location, status, purchase_date, price, description, req.params.id]
    );
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/tools/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM tools WHERE id = $1', [req.params.id]);
    res.json({ message: 'Tool deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Borrowing records endpoints
app.get('/api/borrowing', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT b.*, t.name as tool_name, c.name as category_name
      FROM borrowing_records b
      JOIN tools t ON b.tool_id = t.id
      LEFT JOIN categories c ON t.category_id = c.id
      ORDER BY b.id DESC
    `);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/borrowing', async (req, res) => {
  const { tool_id, borrower_name, borrower_contact, expected_return_date, notes } = req.body;
  try {
    const result = await pool.query(
      'INSERT INTO borrowing_records (tool_id, borrower_name, borrower_contact, expected_return_date, notes) VALUES ($1, $2, $3, $4, $5) RETURNING *',
      [tool_id, borrower_name, borrower_contact, expected_return_date, notes]
    );
    
    // Update tool status
    await pool.query('UPDATE tools SET status = $1 WHERE id = $2', ['Borrowed', tool_id]);
    
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/borrowing/:id/return', async (req, res) => {
  try {
    const result = await pool.query(
      'UPDATE borrowing_records SET actual_return_date = CURRENT_TIMESTAMP, status = $1 WHERE id = $2 RETURNING *',
      ['Returned', req.params.id]
    );
    
    const toolId = result.rows[0].tool_id;
    await pool.query('UPDATE tools SET status = $1 WHERE id = $2', ['Available', toolId]);
    
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/borrowing/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM borrowing_records WHERE id = $1', [req.params.id]);
    res.json({ message: 'Borrowing record deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Dashboard stats
app.get('/api/stats', async (req, res) => {
  try {
    const totalTools = await pool.query('SELECT COUNT(*) FROM tools');
    const availableTools = await pool.query("SELECT COUNT(*) FROM tools WHERE status = 'Available'");
    const borrowedTools = await pool.query("SELECT COUNT(*) FROM tools WHERE status = 'Borrowed'");
    const activeLoans = await pool.query("SELECT COUNT(*) FROM borrowing_records WHERE status = 'Borrowed'");
    const totalCategories = await pool.query('SELECT COUNT(*) FROM categories');
    const totalValue = await pool.query('SELECT COALESCE(SUM(price * quantity), 0) as total FROM tools');
    
    res.json({
      totalTools: parseInt(totalTools.rows[0].count),
      availableTools: parseInt(availableTools.rows[0].count),
      borrowedTools: parseInt(borrowedTools.rows[0].count),
      activeLoans: parseInt(activeLoans.rows[0].count),
      totalCategories: parseInt(totalCategories.rows[0].count),
      totalValue: parseFloat(totalValue.rows[0].total)
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Recent activity
app.get('/api/recent-activity', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT b.*, t.name as tool_name 
      FROM borrowing_records b
      JOIN tools t ON b.tool_id = t.id
      ORDER BY b.borrow_date DESC
      LIMIT 5
    `);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Test database connection and start server
async function startServer() {
  try {
    console.log('Testing database connection...');
    const client = await pool.connect();
    console.log('✓ Database connected successfully!');
    client.release();
    
    await initDB();
    
    app.listen(port, () => {
      console.log(`✅ Server running on port ${port}`);
      console.log(`📱 Open http://localhost:${port} in your browser`);
    });
  } catch (err) {
    console.error('❌ Failed to start server:', err);
    console.error('Please check your DATABASE_URL environment variable');
    process.exit(1);
  }
}

startServer();