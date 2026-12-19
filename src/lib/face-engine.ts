import * as faceapi from '@vladmandic/face-api';

const MODEL_URLS = [
  'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15/model/',
  'https://unpkg.com/@vladmandic/face-api@1.7.15/model/',
] as const;
let modelLoadPromise: Promise<void> | null = null;
let backendPromise: Promise<string> | null = null;
const loadedModels = { detector: false, landmarks: false, recognition: false, tinyDetector: false };

type TensorFlowBackendApi = {
  setBackend: (backend: 'webgl' | 'cpu') => Promise<boolean>;
  ready: () => Promise<void>;
  getBackend: () => string;
  enableProdMode?: () => void;
};
const tfBackend = faceapi.tf as unknown as TensorFlowBackendApi;

export interface FaceScanResult {
  descriptors: number[][];
  faceCount: number;
}

export interface FaceCandidate {
  mediaId: string;
  distance: number;
}

export interface FaceScanOptions {
  /** Downscale large camera-roll images before neural inference. */
  maxDimension?: number;
  /** Try the lightweight detector first on one-person guest selfies. */
  preferTinyDetector?: boolean;
  onProgress?: (message: string) => void;
}

function withTimeout<T>(promise: PromiseLike<T>, timeoutMs: number, message: string): Promise<T> {
  let timeoutId: number | undefined;
  const timeout = new Promise<T>((_resolve, reject) => {
    timeoutId = window.setTimeout(() => reject(new Error(message)), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timeoutId !== undefined) window.clearTimeout(timeoutId);
  });
}

async function prepareTensorFlowBackend(onProgress?: (message: string) => void): Promise<string> {
  if (!backendPromise) {
    backendPromise = (async () => {
      onProgress?.('Preparing hardware-accelerated AI…');
      try {
        const enabled = await tfBackend.setBackend('webgl');
        await tfBackend.ready();
        if (enabled && tfBackend.getBackend() === 'webgl') {
          try { tfBackend.enableProdMode?.(); } catch { /* Production mode is an optional optimisation. */ }
          return 'WebGL';
        }
      } catch {
        // Some older mobile browsers cannot initialise WebGL; use TFJS CPU as a safe fallback.
      }
      onProgress?.('GPU acceleration is unavailable. Preparing compatibility mode…');
      await tfBackend.setBackend('cpu');
      await tfBackend.ready();
      try { tfBackend.enableProdMode?.(); } catch { /* Production mode is an optional optimisation. */ }
      return 'CPU';
    })().catch((error) => {
      backendPromise = null;
      throw new Error('The AI engine could not initialise on this browser. Update Chrome or try another device. ' +
        (error instanceof Error ? error.message : String(error)));
    });
  }
  return backendPromise;
}

export async function loadFaceModels(onProgress?: (message: string) => void) {
  if (!modelLoadPromise) {
    modelLoadPromise = (async () => {
      const backend = await withTimeout(
        prepareTensorFlowBackend(onProgress),
        20_000,
        'AI engine setup took too long. Close other camera apps and retry.',
      );
      onProgress?.(backend === 'WebGL' ? 'GPU acceleration ready. Loading face models…' : 'Compatibility mode ready. Loading face models…');
      let lastError: unknown = null;
      for (let sourceIndex = 0; sourceIndex < MODEL_URLS.length; sourceIndex += 1) {
        const modelUrl = MODEL_URLS[sourceIndex];
        try {
          const sourceLabel = sourceIndex === 0 ? 'primary model CDN' : 'backup model CDN';
          if (!loadedModels.detector) {
            onProgress?.('Loading face detection model from the ' + sourceLabel + '…');
            await withTimeout(faceapi.nets.ssdMobilenetv1.loadFromUri(modelUrl), 25_000, 'Face detection model download timed out. Check your connection and retry.');
            loadedModels.detector = true;
          }
          if (!loadedModels.landmarks) {
            onProgress?.('Loading face landmarks…');
            await withTimeout(faceapi.nets.faceLandmark68Net.loadFromUri(modelUrl), 20_000, 'Face landmarks model download timed out. Check your connection and retry.');
            loadedModels.landmarks = true;
          }
          if (!loadedModels.recognition) {
            onProgress?.('Loading face recognition model…');
            await withTimeout(faceapi.nets.faceRecognitionNet.loadFromUri(modelUrl), 20_000, 'Face recognition model download timed out. Check your connection and retry.');
            loadedModels.recognition = true;
          }
          if (!loadedModels.tinyDetector) {
            onProgress?.('Loading lightweight mobile face detector…');
            await withTimeout(faceapi.nets.tinyFaceDetector.loadFromUri(modelUrl), 20_000, 'Mobile face detector download timed out. Check your connection and retry.');
            loadedModels.tinyDetector = true;
          }
          return;
        } catch (error) {
          lastError = error;
          onProgress?.('A model source could not be reached. Trying the backup source…');
        }
      }
      const detail = lastError instanceof Error ? lastError.message : String(lastError ?? 'Unknown model loading error');
      throw new Error('CatEye AI could not prepare its face models. Check your connection and allow cdn.jsdelivr.net / unpkg.com. Details: ' + detail);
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
    await withTimeout(image.decode(), 12_000, 'The selected selfie took too long to decode. Choose a smaller JPG or PNG photo.');
    if (!image.naturalWidth || !image.naturalHeight) throw new Error('The selected photo is empty or invalid.');
    return { image, url };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error instanceof Error ? error : new Error('This image could not be decoded by the browser.');
  }
}

function makeInferenceSource(image: HTMLImageElement, maxDimension: number): HTMLImageElement | HTMLCanvasElement {
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  const longest = Math.max(width, height);
  if (longest <= maxDimension) return image;

  const scale = maxDimension / longest;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser could not prepare the selfie for AI analysis.');
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export async function extractFaceDescriptors(blob: Blob, options: FaceScanOptions = {}): Promise<FaceScanResult> {
  if (!blob.type.startsWith('image/')) return { descriptors: [], faceCount: 0 };
  const maxDimension = Math.max(640, Math.min(3200, options.maxDimension ?? 2400));
  const { image, url } = await decodeImage(blob);
  try {
    options.onProgress?.('Optimising the photo for on-device AI…');
    const source = makeInferenceSource(image, maxDimension);
    let detections: Awaited<ReturnType<typeof runTiny>> = [];

    const runTiny = () => faceapi
      .detectAllFaces(source, new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.12 }))
      .withFaceLandmarks()
      .withFaceDescriptors()
      .run();
    const runSsd = () => faceapi
      .detectAllFaces(source, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.24, maxResults: 100 }))
      .withFaceLandmarks()
      .withFaceDescriptors()
      .run();

    if (options.preferTinyDetector) {
      options.onProgress?.('Detecting your face with the lightweight mobile AI model…');
      try {
        detections = await withTimeout(runTiny(), 18_000, 'Face detection is taking too long on this device. Try a smaller, well-lit selfie.');
      } catch (tinyError) {
        if (tinyError instanceof Error && tinyError.message.includes('taking too long')) throw tinyError;
        options.onProgress?.('Trying the high-accuracy face detector…');
        detections = await withTimeout(runSsd(), 18_000, 'Face detection is taking too long on this device. Try a smaller, well-lit selfie.');
      }
      if (detections.length === 0) {
        options.onProgress?.('Checking once more with the high-accuracy face detector…');
        detections = await withTimeout(runSsd(), 18_000, 'Face detection is taking too long on this device. Try a smaller, well-lit selfie.');
      }
    } else {
      options.onProgress?.('Detecting faces in the photograph…');
      detections = await withTimeout(runSsd(), 25_000, 'Face indexing took too long for this photo. The photo remains retryable.');
      if (detections.length === 0) {
        options.onProgress?.('Trying the lightweight face detector…');
        detections = await withTimeout(runTiny(), 18_000, 'Face indexing took too long for this photo. The photo remains retryable.');
      }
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
  threshold = 0.6,
): Promise<FaceCandidate[]> {
  const selfieScan = await extractFaceDescriptors(selfie, { maxDimension: 1280, preferTinyDetector: true });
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
