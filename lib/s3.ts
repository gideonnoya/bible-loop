import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { NodeHttpHandler } from "@smithy/node-http-handler";
import { TRANSLATIONS, isTranslationId, type TranslationId } from "./bible";

const BUCKET = "assets";

const FILESETS = new Set(Object.values(TRANSLATIONS).map((translation) => translation.fileset));

let client: S3Client | null = null;

function setting(name: "MY_AWS_REGION" | "MY_AWS_ENDPOINT_URL_S3" | "MY_AWS_ACCESS_KEY_ID" | "MY_AWS_SECRET_ACCESS_KEY") {
  return process.env[name];
}

function s3() {
  const region = setting("MY_AWS_REGION");
  const endpoint = setting("MY_AWS_ENDPOINT_URL_S3");
  const accessKeyId = setting("MY_AWS_ACCESS_KEY_ID");
  const secretAccessKey = setting("MY_AWS_SECRET_ACCESS_KEY");
  if (!region || !endpoint || !accessKeyId || !secretAccessKey) {
    throw new Error("Audio storage is not configured.");
  }
  if (!client) {
    client = new S3Client({
      region,
      endpoint,
      forcePathStyle: true,
      credentials: { accessKeyId, secretAccessKey },
      // Node's HTTP handler, not fetch. A cached fetch would reuse the first
      // object for every later chapter.
      requestHandler: new NodeHttpHandler(),
    });
  }
  return client;
}

export function translationTextId(translation: TranslationId) {
  return TRANSLATIONS[translation].textId;
}

export function isSafeAudioFile(fileset: string, file: string) {
  if (!FILESETS.has(fileset)) return false;
  if (!file.endsWith(".mp3")) return false;
  if (file.includes("/") || file.includes("\\") || file.includes("..")) return false;
  return /^[\w.\- ]+$/.test(file);
}

export async function readTextObject(translation: TranslationId, book: string, chapter: number) {
  const key = `text/${translationTextId(translation)}/${book}/${chapter}.json`;
  const object = await s3().send(new GetObjectCommand({ Bucket: BUCKET, Key: key }));
  const body = await object.Body?.transformToString();
  if (!body) return null;
  return JSON.parse(body) as {
    translation: string;
    book: string;
    chapter: number;
    verses: { verse: number; text: string }[];
  };
}

export async function signAudio(fileset: string, file: string) {
  if (!isSafeAudioFile(fileset, file)) return null;
  const command = new GetObjectCommand({ Bucket: BUCKET, Key: `${fileset}/${file}` });
  const url = await getSignedUrl(s3(), command, { expiresIn: 60 * 60 });
  return url;
}

export async function openAudio(fileset: string, file: string) {
  if (!isSafeAudioFile(fileset, file)) return null;
  const object = await s3().send(
    new GetObjectCommand({ Bucket: BUCKET, Key: `${fileset}/${file}` }),
  );
  if (!object.Body) return null;
  return {
    stream: object.Body.transformToWebStream(),
    contentLength: object.ContentLength,
  };
}

export function parseTranslationParam(value: string | null): TranslationId | null {
  if (!value || !isTranslationId(value)) return null;
  return value;
}
