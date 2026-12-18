import * as faceapi from '@vladmandic/face-api';

const MODEL_URLS = [
  'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15/model/',
  'https://unpkg.com/@vladmandic/face-api@1.7.15/model/',
] as const;
let modelLoadPromise: Promise<void> | null = null;
const loadedModels = { detector: false, landmarks: false, recognition: false, tinyDetector: false };

export interface FaceScanResult {
  descriptors: number[][];
  faceCount: number;
}

export interface FaceCandidate {
  mediaId: string;
  distance: number;
}

export async function loadFaceModels(onProgress?: (message: string) => void) {
  if (!modelLoadPromise) {
    modelLoadPromise = (async () => {
      let lastError: unknown = null;
      for (let sourceIndex = 0; sourceIndex < MODEL_URLS.length; sourceIndex += 1) {
        const modelUrl = MODEL_URLS[sourceIndex];
        try {
          const sourceLabel = sourceIndex === 0 ? 'primary model CDN' : 'backup model CDN';
          if (!loadedModels.detector) {
            onProgress?.('Loading face detection model from the ' + sourceLabel + '…');
            await faceapi.nets.ssdMobilenetv1.loadFromUri(modelUrl);
            loadedModels.detector = true;
          }
          if (!loadedModels.landmarks) {
            onProgress?.('Loading face landmarks…');
            await faceapi.nets.faceLandmark68Net.loadFromUri(modelUrl);
            loadedModels.landmarks = true;
          }
          if (!loadedModels.recognition) {
            onProgress?.('Loading face recognition model…');
            await faceapi.nets.faceRecognitionNet.loadFromUri(modelUrl);
            loadedModels.recognition = true;
          }
          if (!loadedModels.tinyDetector) {
            onProgress?.('Loading lightweight selfie detection fallback…');
            await faceapi.nets.tinyFaceDetector.loadFromUri(modelUrl);
            loadedModels.tinyDetector = true;
          }
          return;
        } catch (error) {
          lastError = error;
          onProgress?.('A model source could not be reached. Trying the backup source…');
        }
      }
      const detail = lastError instanceof Error ? lastError.message : String(lastError ?? 'Unknown model loading error');
      throw new Error('CatEye AI could not download its face models. Check your internet connection or allow cdn.jsdelivr.net / unpkg.com in your browser. Details: ' + detail);
    })().catch((error) => {
      modelLoadPromise = null;
      throw error;
    });
  }
  await modelLoadPromise;
  onProgress?.('CatEye AI is ready on this device.');
}

async function decodeImage(blob: Blob): Promise<{ image: HTMLImageElement; url: string }> {
  const url = URL.createObjectURL(blob);
  const image = new Image();
  image.decoding = 'async';
  image.src = url;
  try {
    await image.decode();
    return { image, url };
  } catch {
    URL.revokeObjectURL(url);
    throw new Error('This image could not be decoded by the browser.');
  }
}

export async function extractFaceDescriptors(blob: Blob): Promise<FaceScanResult> {
  if (!blob.type.startsWith('image/')) return { descriptors: [], faceCount: 0 };
  const { image, url } = await decodeImage(blob);
  try {
    let detections = await faceapi
      .detectAllFaces(image, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.28, maxResults: 100, inputSize: 512 }))
      .withFaceLandmarks()
      .withFaceDescriptors();

    // Front-camera selfies can be softer, smaller or more compressed than event photos.
    // Retry with TinyFaceDetector before concluding there is no face in the capture.
    if (detections.length === 0) {
      detections = await faceapi
        .detectAllFaces(image, new faceapi.TinyFaceDetectorOptions({ inputSize: 512, scoreThreshold: 0.2 }))
        .withFaceLandmarks()
        .withFaceDescriptors();
    }
    return {
      descriptors: detections.map((detection) => Array.from(detection.descriptor)),
      faceCount: detections.length,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function findFaceMatches(
  selfie: Blob,
  indexed: Array<{ mediaId: string; descriptors: number[][] }>,
  threshold = 0.55,
): Promise<FaceCandidate[]> {
  const selfieScan = await extractFaceDescriptors(selfie);
  if (selfieScan.faceCount !== 1) {
    throw new Error(
      selfieScan.faceCount === 0
        ? 'No face found in this selfie. Try a clear, front-facing photo.'
        : 'More than one face found. Please use a selfie with only one person.',
    );
  }

  const reference = new Float32Array(selfieScan.descriptors[0]);
  const matches: FaceCandidate[] = [];
  for (const item of indexed) {
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const descriptor of item.descriptors) {
      if (descriptor.length !== reference.length) continue;
      const distance = faceapi.euclideanDistance(reference, new Float32Array(descriptor));
      if (distance < bestDistance) bestDistance = distance;
    }
    if (bestDistance <= threshold) matches.push({ mediaId: item.mediaId, distance: bestDistance });
  }
  return matches.sort((a, b) => a.distance - b.distance);
}
