// Extends app.json. google-services.json (Android push via FCM) is kept out of git:
// locally it's read from ./google-services.json, and on EAS Build from the
// GOOGLE_SERVICES_JSON file variable (eas env:set --type file).
const fs = require("fs");

module.exports = ({ config }) => {
  const googleServicesFile =
    process.env.GOOGLE_SERVICES_JSON || (fs.existsSync("./google-services.json") ? "./google-services.json" : undefined);
  return {
    ...config,
    android: { ...config.android, ...(googleServicesFile ? { googleServicesFile } : {}) },
  };
};
