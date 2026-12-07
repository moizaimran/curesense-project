// Stops the shared in-memory MongoDB started in globalSetup.js.
module.exports = async () => {
  await globalThis.__MONGOD__?.stop();
};
