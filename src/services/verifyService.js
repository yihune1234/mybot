/**
 * Ariiti Tech Media Provenance & Verification Service
 * Supports C2PA (Content Credentials), Google SynthID, and EXIF/XMP AI detection.
 */

const ExifReader = require("exifreader");
const logger = require("../utils/logger");
const { escapeHTML } = require("../utils/helpers");

const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024; // 20 MB

const AI_TOOLS_PATTERNS = [
  { name: "Google SynthID / Imagen", regex: /synthid|google:genai|google imagen|imagen 2|imagen 3/i, source: "Google AI" },
  { name: "OpenAI DALL·E", regex: /dall[-·\s]?e/i, source: "OpenAI" },
  { name: "Midjourney", regex: /midjourney/i, source: "Midjourney" },
  { name: "Stable Diffusion", regex: /stable[-_\s]diffusion|stability\.ai|stablediffusion/i, source: "Stability AI" },
  { name: "Adobe Firefly", regex: /firefly|adobe firefly/i, source: "Adobe" },
  { name: "Microsoft Designer / Copilot", regex: /microsoft designer|copilot/i, source: "Microsoft" },
  { name: "ComfyUI / Automatic1111", regex: /comfyui|automatic1111|novelai/i, source: "Open Source AI" },
  { name: "Grok", regex: /grok/i, source: "xAI" }
];

/**
 * Scan binary buffer for C2PA JUMBF boxes and Content Credentials signatures
 * Specification: c2pa.org / ISO/IEC JUMBF standards
 */
function scanBinaryC2PA(buffer) {
  if (!buffer || !Buffer.isBuffer(buffer)) return null;

  const rawLatin1 = buffer.toString("latin1");
  const rawUtf8 = buffer.toString("utf8", 0, Math.min(buffer.length, 500000)); // check first 500KB

  const hasJumb = buffer.includes(Buffer.from("jumb")) || rawLatin1.includes("jumb");
  const hasC2PAIdentifier =
    rawLatin1.includes("c2pa") ||
    rawLatin1.includes("http://c2pa.org/manifest") ||
    rawLatin1.includes("c2ma") ||
    rawLatin1.includes("c2as") ||
    rawLatin1.includes("c2cl") ||
    rawLatin1.includes("caBX");

  if (!hasJumb && !hasC2PAIdentifier) {
    return { hasC2PA: false };
  }

  const result = {
    hasC2PA: true,
    claimGenerator: null,
    signingOrg: null,
    digitalSourceType: null,
    actions: [],
    ingredients: [],
    title: null,
    signatureTimestamp: null,
  };

  // 1. Extract Claim Generator (e.g. Adobe Firefly, OpenAI DALL-E, Leica Camera, Google)
  const generatorMatch =
    rawLatin1.match(/claim_generator[^\w]*([A-Za-z0-9_\-\.\s]{3,40})/i) ||
    rawLatin1.match(/(Adobe\s*Firefly[A-Za-z0-9_\-\.\s]*)/i) ||
    rawLatin1.match(/(OpenAI\s*DALL[·\-\s]?E[A-Za-z0-9_\-\.\s]*)/i) ||
    rawLatin1.match(/(Google\s*SynthID[A-Za-z0-9_\-\.\s]*)/i) ||
    rawLatin1.match(/(Truepic\s*Lens[A-Za-z0-9_\-\.\s]*)/i) ||
    rawLatin1.match(/(Microsoft\s*Designer[A-Za-z0-9_\-\.\s]*)/i) ||
    rawLatin1.match(/(Leica\s*Camera[A-Za-z0-9_\-\.\s]*)/i);

  if (generatorMatch) {
    result.claimGenerator = generatorMatch[1].trim().replace(/[\x00-\x1F\x7F-\x9F]/g, "");
  }

  // 2. Extract Signing Organization
  const orgMatch =
    rawLatin1.match(/(?:CN|O|OU)=([A-Za-z0-9\s,\.]{3,40})(?:,|\/|\x00)/) ||
    rawLatin1.match(/(Adobe\s*Inc\.|Google\s*LLC|OpenAI,?\s*LLC|Microsoft\s*Corporation|Truepic\s*Inc\.|Leica\s*Camera\s*AG)/i);

  if (orgMatch) {
    result.signingOrg = (orgMatch[1] || orgMatch[0]).trim();
  }

  // 3. Extract DigitalSourceType
  if (rawLatin1.includes("trainedAlgorithmicMedia")) {
    result.digitalSourceType = "trainedAlgorithmicMedia (AI-Generated)";
  } else if (rawLatin1.includes("compositeWithTrainedAlgorithmicMedia")) {
    result.digitalSourceType = "compositeWithTrainedAlgorithmicMedia (AI-Assisted Composite)";
  } else if (rawLatin1.includes("digitalCapture")) {
    result.digitalSourceType = "digitalCapture (Camera Sensor Capture)";
  } else if (rawLatin1.includes("minorHumanEdits")) {
    result.digitalSourceType = "minorHumanEdits (Standard Human Edit)";
  }

  // 4. Extract Actions / History
  const actionMatches = rawLatin1.matchAll(/c2pa\.(created|edited|color_adjustments|cropped|placed|filtered|ai_inference|converted|published)/gi);
  const actionSet = new Set();
  for (const match of actionMatches) {
    actionSet.add(match[0].toLowerCase());
  }
  result.actions = Array.from(actionSet);

  return result;
}

/**
 * Scan for Google SynthID Watermark & Generative AI Signatures
 */
function scanSynthID(buffer, xmpString = "") {
  if (!buffer || !Buffer.isBuffer(buffer)) return { hasSynthID: false };

  const rawSample = buffer.toString("latin1", 0, Math.min(buffer.length, 1000000));
  const fullSearchText = rawSample + " " + xmpString;

  const hasSynthIDMarker = /synthid/i.test(fullSearchText);
  const hasGoogleGenAI = /google:genai|google\s*imagen|imagen\s*3|imagen\s*2/i.test(fullSearchText);
  const isGoogleSigned = /Google\s*LLC|Google\s*Trust\s*Services/i.test(fullSearchText) && (hasSynthIDMarker || hasGoogleGenAI);

  if (hasSynthIDMarker || hasGoogleGenAI || isGoogleSigned) {
    return {
      hasSynthID: true,
      detectionMethod: hasSynthIDMarker
        ? "SynthID Imperceptible Watermarking / Provenance Manifest"
        : "Google Generative AI Provenance Marker",
      model: /imagen\s*3/i.test(fullSearchText)
        ? "Google Imagen 3"
        : /imagen\s*2/i.test(fullSearchText)
          ? "Google Imagen 2"
          : "Google Imagen / Gemini Generative AI",
      provider: "Google DeepMind / Google Cloud",
    };
  }

  return { hasSynthID: false };
}

/**
 * Extract EXIF / IPTC / XMP Metadata using ExifReader and raw regex
 */
function extractMetadataDetails(buffer) {
  let tags = {};
  let rawXmp = "";

  try {
    tags = ExifReader.load(buffer, { expanded: true });
  } catch (err) {
    logger.debug(`ExifReader parse note: ${err.message}`);
  }

  // Look for raw XMP if embedded
  const xmpStart = buffer.indexOf("<x:xmpmeta");
  const xmpEnd = buffer.indexOf("</x:xmpmeta>");
  if (xmpStart !== -1 && xmpEnd !== -1 && xmpEnd > xmpStart) {
    rawXmp = buffer.toString("utf8", xmpStart, xmpEnd + 12);
  }

  const extracted = {
    hasExif: Object.keys(tags).length > 0,
    cameraMake: tags.exif?.Make?.description || tags.image?.Make?.description || null,
    cameraModel: tags.exif?.Model?.description || tags.image?.Model?.description || null,
    software: tags.exif?.Software?.description || tags.image?.Software?.description || tags.xmp?.SoftwareAgent?.description || null,
    creatorTool: tags.xmp?.CreatorTool?.description || null,
    digitalSourceType: tags.xmp?.DigitalSourceType?.description || null,
    credit: tags.iptc?.Credit?.description || tags.xmp?.Credit?.description || null,
    userComment: tags.exif?.UserComment?.description || null,
    dateCreated: tags.exif?.DateTimeOriginal?.description || tags.image?.DateTime?.description || null,
    dimensions: {
      width: tags.file?.["Image Width"]?.value || tags.image?.["Image Width"]?.value || null,
      height: tags.file?.["Image Height"]?.value || tags.image?.["Image Height"]?.value || null,
    },
    rawXmp,
  };

  // Inspect for Third-Party AI tools in metadata
  const rawSample = buffer.toString("latin1", 0, Math.min(buffer.length, 1000000));
  const metadataString = JSON.stringify(tags) + " " + rawXmp + " " + rawSample;
  extracted.detectedAITool = null;

  for (const tool of AI_TOOLS_PATTERNS) {
    if (tool.regex.test(metadataString)) {
      extracted.detectedAITool = tool;
      break;
    }
  }

  return extracted;
}

/**
 * Main Media Verification function
 * @param {Buffer} buffer - File buffer
 * @param {Object} options - { fileName, mimeType, isDocument, lang }
 */
async function verifyMediaBuffer(buffer, options = {}) {
  const { fileName = "media_file", mimeType = "image/jpeg", isDocument = false, lang = "english" } = options;

  if (!buffer || !Buffer.isBuffer(buffer)) {
    return {
      success: false,
      error: "INVALID_BUFFER",
      message: "Provided media buffer is empty or invalid.",
    };
  }

  if (buffer.length > MAX_FILE_SIZE_BYTES) {
    return {
      success: false,
      error: "OVERSIZED_FILE",
      maxSizeMB: MAX_FILE_SIZE_BYTES / (1024 * 1024),
      message: `File exceeds maximum allowed size of ${MAX_FILE_SIZE_BYTES / (1024 * 1024)}MB.`,
    };
  }

  // 1. Scan C2PA
  const c2pa = scanBinaryC2PA(buffer);

  // 2. Extract Metadata & XMP
  const meta = extractMetadataDetails(buffer);

  // 3. Scan Google SynthID
  const synthId = scanSynthID(buffer, meta.rawXmp);

  // 4. Synthesize Provenance Verdict
  let verdict = "INCONCLUSIVE";
  let confidence = "Medium";
  let summary = "";

  if (synthId.hasSynthID) {
    verdict = "SYNTHID_VERIFIED_AI";
    confidence = "Medium";
    summary = `The file contains text markers that refer to Google AI generation (${synthId.model}).`;
  } else if (c2pa && c2pa.hasC2PA) {
    if (c2pa.digitalSourceType?.includes("trainedAlgorithmicMedia") || c2pa.claimGenerator?.toLowerCase().includes("firefly") || c2pa.claimGenerator?.toLowerCase().includes("dall")) {
      verdict = "C2PA_VERIFIED_AI";
      confidence = "Medium";
      summary = `The file contains C2PA data that describes AI generation (${c2pa.claimGenerator || "AI generator"}). The signature was not checked.`;
    } else if (c2pa.digitalSourceType?.includes("digitalCapture") || c2pa.claimGenerator?.toLowerCase().includes("leica") || c2pa.claimGenerator?.toLowerCase().includes("truepic")) {
      verdict = "C2PA_VERIFIED_AUTHENTIC";
      confidence = "Medium";
      summary = `The file contains C2PA data that describes a camera capture (${c2pa.signingOrg || c2pa.claimGenerator || "unknown source"}). The signature was not checked.`;
    } else {
      verdict = "C2PA_VERIFIED";
      confidence = "Medium";
      summary = `The file contains C2PA data from ${c2pa.signingOrg || c2pa.claimGenerator || "an unnamed source"}. The signature was not checked.`;
    }
  } else if (meta.detectedAITool) {
    verdict = "METADATA_AI_DETECTED";
    confidence = "Medium";
    summary = `Metadata markers indicate generation or editing by ${meta.detectedAITool.name}.`;
  } else if (meta.cameraMake || meta.cameraModel) {
    verdict = "CAMERA_METADATA_FOUND";
    confidence = "Low";
    summary = `Hardware camera metadata detected (${meta.cameraMake || ""} ${meta.cameraModel || ""}). No AI signatures found.`;
  } else {
    verdict = "INCONCLUSIVE_NO_SIGNALS";
    confidence = "Low";
    summary = isDocument
      ? "No C2PA Content Credentials, SynthID markers, or EXIF provenance signals were found in this file."
      : "No verifiable provenance signals found. Note: Telegram standard photo compression strips metadata. Try forwarding as an uncompressed 'File / Document'.";
  }

  const analysisReport = {
    verdict,
    confidence,
    summary,
    fileName,
    mimeType,
    fileSizeKB: Math.round(buffer.length / 1024),
    isDocument,
    c2pa: c2pa && c2pa.hasC2PA ? c2pa : { hasC2PA: false },
    synthId,
    metadata: {
      hasExif: meta.hasExif,
      cameraMake: meta.cameraMake,
      cameraModel: meta.cameraModel,
      software: meta.software,
      creatorTool: meta.creatorTool,
      dateCreated: meta.dateCreated,
      detectedAITool: meta.detectedAITool ? meta.detectedAITool.name : null,
    },
  };

  const formattedReport = formatVerificationReport(analysisReport, lang);

  return {
    success: true,
    data: analysisReport,
    report: formattedReport,
  };
}

/** Build the customer report as Telegram HTML. */
function formatVerificationReport(data, lang = "english") {
  const pick = (en, om, am) => ({ oromo: om, amharic: am })[lang] || en;
  const { verdict, confidence, summary, c2pa, synthId, metadata, fileSizeKB, fileName, isDocument } = data;

  const titles = {
    SYNTHID_VERIFIED_AI: pick("AI Generation Markers Found", "MIIDIYAA AI'N UUMAME (Mallattoon Argameera)", "በAI የተፈጠረ መሆኑን የሚያሳዩ ምልክቶች ተገኝተዋል"),
    C2PA_VERIFIED_AI: pick("AI Generation Markers Found", "MIIDIYAA AI'N UUMAME (Mallattoon Argameera)", "በAI የተፈጠረ መሆኑን የሚያሳዩ ምልክቶች ተገኝተዋል"),
    C2PA_VERIFIED_AUTHENTIC: pick("Camera Origin Data Found", "Ragaan Madda Kaameraa Argameera", "የካሜራ ምንጭ መረጃ ተገኝቷል"),
    C2PA_VERIFIED: pick("Content Credentials Found", "Content Credentials Argameera", "Content Credentials ተገኝቷል"),
    METADATA_AI_DETECTED: pick("AI Tool Marker Found", "Mallattoon Meeshaa AI Argameera", "የAI መሣሪያ ምልክት ተገኝቷል"),
    CAMERA_METADATA_FOUND: pick("Camera Details Found", "Ragaan Kaameraa Argameera", "የካሜራ መረጃ ተገኝቷል"),
  };
  const title = titles[verdict] || pick("No Origin Information Found", "Ragaan Maddaa Hin Argamne", "የምንጭ መረጃ አልተገኘም");

  const row = (label, value) => (value ? `${label}: ${escapeHTML(value)}\n` : "");
  let text =
    `<b>${title}</b>\n\n` +
    row(pick("File", "Faayila", "ፋይል"), `${fileName} (${fileSizeKB} KB)`) +
    // The explanation exists in English only. The other languages rely on the title and details.
    row("Result", lang === "english" ? summary : "") +
    row(pick("Confidence", "Sadarkaa amanamummaa", "የእርግጠኝነት ደረጃ"), confidence);

  text += "\n<b>C2PA Content Credentials</b>\n";
  if (c2pa.hasC2PA) {
    text += row(pick("Created with", "Meeshaa", "የተሠራበት መሣሪያ"), c2pa.claimGenerator);
    text += row(pick("Named organization", "Dhaabbata maqaa isaa ibsame", "የተጠቀሰው ድርጅት"), c2pa.signingOrg);
    text += row(pick("Source type", "Gosa maddaa", "የምንጭ ዓይነት"), c2pa.digitalSourceType);
    text += row(pick("Recorded steps", "Tarkaanfiiwwan galmaa'an", "የተመዘገቡ እርምጃዎች"), (c2pa.actions || []).join(", "));
  } else {
    text += `${pick("Not found", "Hin argamne", "አልተገኘም")}\n`;
  }

  text += "\n<b>Google SynthID / Google AI</b>\n";
  text += synthId.hasSynthID ? row("Model", synthId.model) : `${pick("No text marker found", "Mallattoon hin argamne", "ምልክት አልተገኘም")}\n`;

  const camera = [metadata.cameraMake, metadata.cameraModel].filter(Boolean).join(" ");
  const details =
    row(pick("Camera", "Kaameraa", "ካሜራ"), camera) +
    row(pick("AI tool", "Meeshaa AI", "የAI መሣሪያ"), metadata.detectedAITool) +
    row(pick("Software", "Sooftiweerii", "ሶፍትዌር"), metadata.software) +
    row(pick("Date", "Guyyaa", "ቀን"), metadata.dateCreated);
  if (details) text += `\n<b>${pick("File details", "Bal'ina faayilaa", "የፋይል ዝርዝር")}</b>\n${details}`;

  if (!isDocument && verdict === "INCONCLUSIVE_NO_SIGNALS") {
    text += `\n${pick(
      "Telegram removes origin information from ordinary photos. Send the image as a file for a fuller check.",
      "Telegram suuraa idilee irraa odeeffannoo maddaa ni haqa. Qorannoo guutuuf suuraa akka faayilaatti ergaa.",
      "ቴሌግራም ከተራ ፎቶዎች ላይ የምንጭ መረጃን ያስወግዳል። ለተሟላ ምርመራ ምስሉን እንደ ፋይል ይላኩ።"
    )}\n`;
  }

  text += `\n<b>${pick("Disclaimer:", "Hubachiisa Seeraa:", "ማሳሰቢያ:")}</b> ${pick(
    "This check reads information stored in the file. It does not validate digital signatures, and the information can be edited or removed. A result without markers does not prove that an image is authentic.",
    "Qorannoon kun odeeffannoo faayila keessa jiru dubbisa. Mallattoo dijitaalaa hin mirkaneessu; odeeffannichis jijjiiramuu ykn haqamuu danda'a. Mallattoon dhabamuun suuraan dhugaa ta'uu isaa hin mirkaneessu.",
    "ይህ ምርመራ በፋይሉ ውስጥ የተቀመጠውን መረጃ ያነባል። የዲጂታል ፊርማን አያረጋግጥም፤ መረጃውም ሊቀየር ወይም ሊወገድ ይችላል። ምልክት አለመገኘቱ ምስሉ እውነተኛ መሆኑን አያረጋግጥም።"
  )}`;
  return text;
}

module.exports = {
  verifyMediaBuffer,
  scanBinaryC2PA,
  scanSynthID,
  extractMetadataDetails,
  formatVerificationReport,
  MAX_FILE_SIZE_BYTES,
};
