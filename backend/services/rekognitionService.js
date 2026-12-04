const { RekognitionClient, CompareFacesCommand, DetectFacesCommand } = require("@aws-sdk/client-rekognition");
const { s3Location } = require("./storageService");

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
 * Rekognition reads the CNIC straight from the private bucket.
 *
 * @param {string} cnicRef      - storage reference ("s3:<key>") of the CNIC image (source)
 * @param {Buffer} selfieBytes  - selfie image bytes (target)
 * @returns {{ similarity: number, confidence_band: "high"|"medium"|"no_match" }}
 */
async function compareFaces(cnicRef, selfieBytes) {
  const command = new CompareFacesCommand({
    SourceImage:        { S3Object: s3Location(cnicRef) },
    TargetImage:        { Bytes: selfieBytes },
    SimilarityThreshold: 0, // return all matches; we apply our own band logic
  });

  let result;
  try {
    result = await getClient().send(command);
  } catch (err) {
    // CompareFaces says only "invalid parameters" when either image has no face;
    // anything else (S3 access, throttling, outage) is a real error, not a mismatch.
    if (err.name === "InvalidParameterException" || err.name === "InvalidImageFormatException") {
      return { similarity: 0, confidence_band: "no_match", reason: await whichImageHasNoFace(selfieBytes) };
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

// Called only after CompareFaces failed: if the selfie has a face, the CNIC didn't.
async function whichImageHasNoFace(selfieBytes) {
  try {
    const { FaceDetails = [] } = await getClient().send(new DetectFacesCommand({ Image: { Bytes: selfieBytes } }));
    return FaceDetails.length ? "no_face_in_cnic" : "no_face_in_selfie";
  } catch {
    return "no_face";
  }
}

module.exports = { compareFaces };
