// Starts ONE in-memory MongoDB for the whole test run (jest.config.js → globalSetup).
//
// Why one shared server on a low port:
//  · Each test file used to start its own server; files starting at the same
//    moment could grab the same port ("Port … already in use").
//  · Supertest starts the app on a random *ephemeral* port (listen(0)). MongoDB
//    used to pick a random high port too, and macOS let both claim the same
//    number (one on 127.0.0.1, one on all addresses). A test request then reached
//    MongoDB instead of the app → random "Parse Error: Expected HTTP/" failures.
//    Ports below 32768 are never handed out by listen(0) (ephemeral ranges start
//    at 32768 on Linux and 49152 on macOS), so MongoDB lives there.
// Every test file connects with its own database name (see mongoTestHelper.js).
const { MongoMemoryServer } = require("mongodb-memory-server");

module.exports = async () => {
  let lastError;
  for (let attempt = 0; attempt < 5; attempt++) {
    const port = 20000 + Math.floor(Math.random() * 10000); // 20000–29999
    try {
      const mongod = await MongoMemoryServer.create({ instance: { port, ip: "127.0.0.1" } });
      globalThis.__MONGOD__ = mongod;
      // Test workers start after this runs and inherit the environment.
      process.env.TEST_MONGO_URI = mongod.getUri();
      return;
    } catch (err) {
      lastError = err; // port taken by something else — try another
    }
  }
  throw lastError;
};
