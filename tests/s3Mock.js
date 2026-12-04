// In-memory stand-in for S3, so tests never touch AWS.
// Usage (in a test file, before requiring the app):
//   jest.mock("@aws-sdk/client-s3",          () => require("./s3Mock").clientModule);
//   jest.mock("@aws-sdk/s3-request-presigner", () => require("./s3Mock").presignerModule);
//   const s3 = require("./s3Mock");   // s3.objects: Map<key, { body, contentType }>
process.env.S3_MEDIA_BUCKET ??= "curesense-test";
process.env.AWS_REGION ??= "ap-southeast-2";

const objects = new Map();
let putCount = 0;
const failures = { put: null };

class Command {
  constructor(input) { this.input = input; }
}
class PutObjectCommand extends Command {}
class GetObjectCommand extends Command {}
class DeleteObjectCommand extends Command {}
class CopyObjectCommand extends Command {}

class S3Client {
  async send(cmd) {
    const { Key } = cmd.input;
    if (cmd instanceof PutObjectCommand) {
      if (failures.put) throw failures.put;
      objects.set(Key, {
        body: cmd.input.Body, contentType: cmd.input.ContentType,
        contentDisposition: cmd.input.ContentDisposition,
      });
      putCount += 1;
      return {};
    }
    if (cmd instanceof CopyObjectCommand) {
      const sourceKey = decodeURIComponent(cmd.input.CopySource.split("/").slice(1).join("/"));
      const source = objects.get(sourceKey);
      if (!source) throw Object.assign(new Error("NoSuchKey"), { name: "NoSuchKey" });
      objects.set(Key, { ...source });
      return {};
    }
    if (cmd instanceof GetObjectCommand) {
      const obj = objects.get(Key);
      if (!obj) throw Object.assign(new Error("NoSuchKey"), { name: "NoSuchKey" });
      return { Body: { transformToByteArray: async () => new Uint8Array(obj.body) }, ContentType: obj.contentType };
    }
    if (cmd instanceof DeleteObjectCommand) {
      objects.delete(Key);
      return {};
    }
    throw new Error(`s3Mock: unsupported command ${cmd.constructor.name}`);
  }
}

async function getSignedUrl(_client, cmd, { expiresIn }) {
  const { Bucket, Key, ResponseContentDisposition } = cmd.input;
  const disposition = ResponseContentDisposition ? `&response-content-disposition=${encodeURIComponent(ResponseContentDisposition)}` : "";
  return `https://${Bucket}.s3.${process.env.AWS_REGION}.amazonaws.com/${Key}?X-Amz-Expires=${expiresIn}${disposition}&X-Amz-Signature=test`;
}

function reset() {
  objects.clear();
  failures.put = null;
  putCount = 0;
}

function puts() {
  return putCount;
}

// Storage reference "s3:<key>" → the object stored for it
function objectFor(ref) {
  return objects.get(String(ref).replace(/^s3:/, ""));
}

module.exports = {
  objects,
  failures,
  reset,
  puts,
  objectFor,
  clientModule: { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, CopyObjectCommand },
  presignerModule: { getSignedUrl },
};
