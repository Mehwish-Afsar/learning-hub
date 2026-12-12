require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const app = require('./app');
const User = require('./models/User');

const PORT = process.env.PORT;
const MONGO_URI = process.env.MONGO_URI;

async function seedAdmin() {
  const email = process.env.ADMIN_EMAIL;
  if (await User.findOne({ email })) return;
  const password = await bcrypt.hash(process.env.ADMIN_PASSWORD, 10);
  await User.create({ name: 'Admin', email, password, role: 'admin' });
  console.log('Admin account created:', email);
}

async function start() {
  for (let i = 1; i <= 10; i++) {
    try {
      await mongoose.connect(MONGO_URI);
      break;
    } catch (err) {
      console.log("MongoDB Error:", err.message);
      if (i === 10) process.exit(1);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
  console.log('Connected to MongoDB');
  await seedAdmin();
  app.listen(PORT, () => console.log(`LearnHub API listening on port ${PORT}`));
}
start();
