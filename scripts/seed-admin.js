// One-time script to create the first admin account.
// Run: node scripts/seed-admin.js
// Edit the credentials below before running.
require("dotenv").config({ path: require("path").join(__dirname, "../.env") });
require("dns").setServers(["8.8.8.8", "8.8.4.4", "1.1.1.1"]);

const mongoose = require("mongoose");
const bcrypt   = require("bcryptjs");
const User     = require("../models/User");

const ADMIN = {
  name:     "Admin",
  email:    "admin@curesense.com",
  password: "Admin@1234",
};

(async () => {
  await mongoose.connect(process.env.MONGODB_URI, { dbName: process.env.MONGODB_DB || "curesense" });
  console.log("[DB] Connected");

  const existing = await User.findOne({ email: ADMIN.email });
  if (existing) {
    console.log(`[Skip] ${ADMIN.email} already exists (role: ${existing.role}). Use scripts/set-password.js to change its password.`);
    process.exit(0);
  }

  await User.create({
    name:           ADMIN.name,
    email:          ADMIN.email,
    role:           "admin",
    is_verified:    true,
    email_verified: true,
    password_hash:  await bcrypt.hash(ADMIN.password, 12),
  });
  console.log(`[OK] Admin created → ${ADMIN.email}`);
  process.exit(0);
})().catch(err => { console.error(err); process.exit(1); });
