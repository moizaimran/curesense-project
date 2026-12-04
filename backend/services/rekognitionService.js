const { RekognitionClient, CompareFacesCommand } = require("@aws-sdk/client-rekognition");
const axios = require("axios");

let _client;
function getClient() {
  if (!_client) {
    _client = new RekognitionClient({
      region:      process.env.AWS_REGION || "ap-southeast-2",
      credentials: {
        accessKeyId:     process.env.AWS_ACCESS_KEY_ID,
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
      },
    });
  }
  return _client;
}

function bandFromScore(similarity) {
  if (similarity >= 85) return "high";
  if (similarity >= 70) return "medium";
  return "no_match";
}

/**
 * Compare a doctor's selfie against their CNIC photo using Rekognition.
 *
 * @param {string} cnicImageUrl  - Cloudinary HTTPS URL of the CNIC image (source)
 * @param {string} selfieBase64  - base64-encoded JPEG of the selfie (target)
 * @returns {{ similarity: number, confidence_band: "high"|"medium"|"no_match" }}
 */
async function compareFaces(cnicImageUrl, selfieBase64) {
  // Fetch CNIC bytes from Cloudinary
  let cnicBytes;
  try {
    const resp = await axios.get(cnicImageUrl, { responseType: "arraybuffer", timeout: 15000 });
    cnicBytes  = Buffer.from(resp.data);
  } catch (err) {
    throw new Error(`Failed to fetch CNIC image: ${err.message}`);
  }

  const selfieBytes = Buffer.from(selfieBase64, "base64");

  const command = new CompareFacesCommand({
    SourceImage:        { Bytes: cnicBytes },
    TargetImage:        { Bytes: selfieBytes },
    SimilarityThreshold: 0, // return all matches; we apply our own band logic
  });

  let result;
  try {
    result = await getClient().send(command);
  } catch (err) {
    // Rekognition throws InvalidParameterException when no face is detected
    if (err.name === "InvalidParameterException" || err.$metadata?.httpStatusCode === 400) {
      return { similarity: 0, confidence_band: "no_match" };
    }
    throw err;
  }

  if (!result.FaceMatches || result.FaceMatches.length === 0) {
    return { similarity: 0, confidence_band: "no_match" };
  }

  // FaceMatches is sorted descending by Similarity
  const topSimilarity = Math.round(result.FaceMatches[0].Similarity);
  return { similarity: topSimilarity, confidence_band: bandFromScore(topSimilarity) };
}

module.exports = { compareFaces };
