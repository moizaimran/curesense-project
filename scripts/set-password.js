// Sets a new password for any account and signs it out everywhere.
// Run: node scripts/set-password.js <email> <new-password>
require("dotenv").config({ path: require("path").join(__dirname, "../.env") });
require("dns").setServers(["8.8.8.8", "8.8.4.4", "1.1.1.1"]);

const mongoose = require("mongoose");
const bcrypt   = require("bcryptjs");
const User     = require("../models/User");
const { revokeAllForUser } = require("../services/tokenService");
const { isStrongPassword, WEAK_PASSWORD_MESSAGE } = require("../utils/validation");

(async () => {
  const [email, newPassword] = process.argv.slice(2);
  if (!email || !newPassword) throw new Error("Usage: node scripts/set-password.js <email> <new-password>");
  if (!isStrongPassword(newPassword)) throw new Error(WEAK_PASSWORD_MESSAGE);

  await mongoose.connect(process.env.MONGODB_URI, { dbName: process.env.MONGODB_DB || "curesense" });

  const user = await User.findOneAndUpdate(
    { email: email.toLowerCase().trim() },
    { $set: { password_hash: await bcrypt.hash(newPassword, 12), failed_logins: 0, locked_until: null }, $inc: { token_version: 1 } },
    { new: true },
  );
  if (!user) throw new Error(`No user with email: ${email}`);
  await revokeAllForUser(user._id, "password_change");

  console.log(`[Done] Password set for ${user.email} (${user.role}); all sessions signed out`);
  process.exit(0);
})().catch(err => { console.error(err.message); process.exit(1); });
