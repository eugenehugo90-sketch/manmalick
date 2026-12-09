require('dotenv').config();
const path = require('path');
const express = require('express');
const cors = require('cors');
const { Pool } = require('pg');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(__dirname));

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL && process.env.DATABASE_URL.includes('localhost')
    ? false
    : { rejectUnauthorized: false }
});

async function initDB() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      name VARCHAR(120) NOT NULL,
      email VARCHAR(150) UNIQUE NOT NULL,
      whatsapp VARCHAR(40) DEFAULT '',
      status VARCHAR(30) DEFAULT 'pending',
      sales_count INT DEFAULT 0,
      earnings_tsh BIGINT DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS videos (
      id SERIAL PRIMARY KEY,
      title VARCHAR(200) NOT NULL,
      video_url TEXT NOT NULL,
      poster_url TEXT DEFAULT '',
      is_vip BOOLEAN DEFAULT FALSE,
      price_tsh INT DEFAULT 0,
      admin_id INT REFERENCES users(id) ON DELETE SET NULL,
      admin_name VARCHAR(120) DEFAULT 'Admin',
      sales_count INT DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS broadcasts (
      id SERIAL PRIMARY KEY,
      message TEXT NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
  `);
}

app.get('/api/health', async (req, res) => {
  try {
    const r = await pool.query('SELECT NOW()');
    res.json({ ok: true, time: r.rows[0].now });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ==================== USERS / ADMINS ====================
app.get('/api/users', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM users ORDER BY id DESC');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Imeshindwa kusoma users' });
  }
});

app.post('/api/users', async (req, res) => {
  try {
    const { name, email, whatsapp = '', status = 'pending' } = req.body;
    if (!name || !email) {
      return res.status(400).json({ error: 'Jina na email vinahitajika' });
    }
    const { rows } = await pool.query(
      `INSERT INTO users (name, email, whatsapp, status)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [name.trim(), email.trim().toLowerCase(), whatsapp.trim(), status]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'Email hii tayari imesajiliwa' });
    }
    res.status(500).json({ error: 'Imeshindwa kuhifadhi user' });
  }
});

app.patch('/api/users/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { status, add_sales = 0, add_earnings_tsh = 0 } = req.body;
    const { rows } = await pool.query(
      `UPDATE users
       SET status = COALESCE($1, status),
           sales_count = sales_count + $2,
           earnings_tsh = earnings_tsh + $3
       WHERE id = $4
       RETURNING *`,
      [status ?? null, Number(add_sales) || 0, Number(add_earnings_tsh) || 0, id]
    );
    if (!rows.length) return res.status(404).json({ error: 'User hajapatikana' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Imeshindwa kusasisha user' });
  }
});

app.delete('/api/users/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { rowCount } = await pool.query('DELETE FROM users WHERE id = $1', [id]);
    if (!rowCount) return res.status(404).json({ error: 'User hajapatikana' });
    res.json({ deleted: true, id });
  } catch (err) {
    res.status(500).json({ error: 'Imeshindwa kufuta user' });
  }
});

// ==================== VIDEOS ====================
app.get('/api/videos', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM videos ORDER BY id DESC');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Imeshindwa kusoma videos' });
  }
});

app.post('/api/videos', async (req, res) => {
  try {
    const {
      title,
      video_url,
      poster_url = '',
      is_vip = false,
      price_tsh = 0,
      admin_id = null,
      admin_name = 'Admin'
    } = req.body;

    if (!title || !video_url) {
      return res.status(400).json({ error: 'Kichwa na link ya video vinahitajika' });
    }

    const { rows } = await pool.query(
      `INSERT INTO videos (title, video_url, poster_url, is_vip, price_tsh, admin_id, admin_name)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [title.trim(), video_url.trim(), poster_url.trim(), Boolean(is_vip), Number(price_tsh) || 0, admin_id, admin_name]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Imeshindwa kuhifadhi video' });
  }
});

app.post('/api/videos/:id/sale', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { rows } = await pool.query(
      `UPDATE videos
       SET sales_count = sales_count + 1
       WHERE id = $1
       RETURNING *`,
      [id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Video haikupatikana' });

    const video = rows[0];
    if (video.admin_id) {
      await pool.query(
        `UPDATE users
         SET sales_count = sales_count + 1,
             earnings_tsh = earnings_tsh + $1
         WHERE id = $2`,
        [Number(video.price_tsh) || 0, video.admin_id]
      );
    }
    res.json(video);
  } catch (err) {
    res.status(500).json({ error: 'Imeshindwa kurekodi mauzo' });
  }
});

app.delete('/api/videos/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { rowCount } = await pool.query('DELETE FROM videos WHERE id = $1', [id]);
    if (!rowCount) return res.status(404).json({ error: 'Video haikupatikana' });
    res.json({ deleted: true, id });
  } catch (err) {
    res.status(500).json({ error: 'Imeshindwa kufuta video' });
  }
});

// ==================== BROADCASTS ====================
app.get('/api/broadcasts', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM broadcasts ORDER BY id DESC LIMIT 20');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Imeshindwa kupata jumbe' });
  }
});

app.post('/api/broadcasts', async (req, res) => {
  try {
    const { message } = req.body;
    if (!message || !message.trim()) {
      return res.status(400).json({ error: 'Andika ujumbe kwanza' });
    }
    const { rows } = await pool.query(
      'INSERT INTO broadcasts (message) VALUES ($1) RETURNING *',
      [message.trim()]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Imeshindwa kutuma ujumbe' });
  }
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

initDB()
  .then(() => {
    app.listen(PORT, () => console.log(`BONGO TAMU server inawaka port ${PORT}`));
  })
  .catch((err) => {
    console.error('Hitilafu ya kuanzisha DB:', err);
    process.exit(1);
  });
