const mongoose = require("mongoose");

// Every test file gets its own database on the shared in-memory server started in
// globalSetup.js, so files running in parallel never see each other's data.
const connect = async () => {
  const uri = process.env.TEST_MONGO_URI;
  if (!uri) throw new Error("TEST_MONGO_URI is not set — run tests through jest (globalSetup starts MongoDB)");
  const dbName = `test_w${process.env.JEST_WORKER_ID || 0}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  await mongoose.connect(uri, { dbName });
};

const closeDatabase = async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.connection.close();
};

const clearDatabase = async () => {
  const collections = mongoose.connection.collections;
  for (const key in collections) {
    await collections[key].deleteMany({});
  }
};

module.exports = { connect, closeDatabase, clearDatabase };
