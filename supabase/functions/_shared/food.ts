// Pure food-scan logic shared by the edge function (Deno) and node tests. No imports, no I/O:
// the model call is passed in, so tests use mocked responses and never hit the real API.

export type ScanItem = {
  name: string;
  grams: number;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  /** 0..1, the model's own confidence that the item and its portion are right. */
  confidence: number;
};

/** Upload caps. The app resizes to 1024 px JPEG (~150-300 KB) before sending. */
export const MAX_IMAGE_BYTES = 1_500_000;
export const MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type MediaType = (typeof MEDIA_TYPES)[number];
export const MAX_ITEMS = 15;

/** JSON schema for structured outputs. Ranges are not supported there, so validateScan checks them. */
export const SCAN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['items'],
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'grams', 'kcal', 'protein_g', 'carbs_g', 'fat_g', 'confidence'],
        properties: {
          name: { type: 'string' },
          grams: { type: 'number' },
          kcal: { type: 'number' },
          protein_g: { type: 'number' },
          carbs_g: { type: 'number' },
          fat_g: { type: 'number' },
          confidence: { type: 'number' },
        },
      },
    },
  },
} as const;

export const SCAN_PROMPT = `You estimate nutrition from a photo of a meal for a fitness app used mostly in India.

List each distinct food or drink you can see. For each item give a short everyday name (for example "Dal tadka", "Roti", "Jeera rice", "Aloo gobi sabzi", "Paneer butter masala", "Chicken biryani", "Idli", "Masala dosa", "Samosa", "Masala chai", "Grilled chicken", "Caesar salad"), the estimated edible weight in grams (for drinks, treat 1 ml as 1 g), kcal, protein, carbs and fat in grams for that whole portion, and your confidence from 0 to 1.

Typical Indian serving sizes, use them to judge portions against the plate and bowls:
- 1 katori (small steel bowl) of dal, sabzi, curry or rajma: about 150 g
- 1 roti or chapati (about 15 cm across): about 35-40 g, about 110 kcal with no ghee; add about 45 kcal per tsp of ghee you can see
- 1 phulka (thin, small): about 25 g. 1 paratha: about 80-100 g
- 1 cup of cooked rice: about 150-180 g. A restaurant plate of biryani: about 300-350 g
- 1 idli: about 40 g. 1 plain or masala dosa: about 100-150 g without the filling and chutneys
- 1 samosa: about 60-80 g, deep fried
- 1 cup of chai with milk and sugar: about 150 ml
Home-style Indian dishes often contain oil or ghee that you cannot see; include a typical amount.
For other cuisines use standard portions and common recipes.

Rules:
- Only list food you can actually see. Do not invent items. If the photo shows no food, return an empty items list.
- Count pieces you can see (3 rotis is one item "Roti" with the weight of all three, and say "x3" in the name).
- Numbers are estimates. Use whole numbers or one decimal. Lower your confidence when the portion is hidden, the dish is ambiguous, or oil and sugar are unknown.
- Reply with JSON only.`;

export type ValidOk = { ok: true; items: ScanItem[] };
export type ValidErr = { ok: false; error: string };

const num = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max;
const round1 = (x: number) => Math.round(x * 10) / 10;

/** Checks the model's JSON (string or parsed) against the schema plus sane ranges. Never throws. */
export function validateScan(raw: unknown): ValidOk | ValidErr {
  let data = raw;
  if (typeof raw === 'string') {
    try { data = JSON.parse(raw); } catch { return { ok: false, error: 'not JSON' }; }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: false, error: 'not an object' };
  const items = (data as { items?: unknown }).items;
  if (!Array.isArray(items)) return { ok: false, error: 'items is not a list' };
  if (items.length > MAX_ITEMS) return { ok: false, error: 'too many items' };
  const out: ScanItem[] = [];
  for (const [i, it] of items.entries()) {
    if (!it || typeof it !== 'object') return { ok: false, error: `item ${i} is not an object` };
    const r = it as Record<string, unknown>;
    const name = typeof r.name === 'string' ? r.name.trim() : '';
    if (!name || name.length > 80) return { ok: false, error: `item ${i} name` };
    // Upper bounds are "one plate" sanity limits, not nutrition facts.
    if (!num(r.grams, 3000) || !num(r.kcal, 5000) || !num(r.protein_g, 500) || !num(r.carbs_g, 1000) || !num(r.fat_g, 500)) {
      return { ok: false, error: `item ${i} numbers` };
    }
    if (!num(r.confidence, 1)) return { ok: false, error: `item ${i} confidence` };
    // Macros can't hold more energy than the item (4/4/9 kcal per g, with slack for rounding and fibre).
    const macroKcal = r.protein_g * 4 + r.carbs_g * 4 + r.fat_g * 9;
    if (macroKcal > r.kcal * 1.5 + 30) return { ok: false, error: `item ${i} macros exceed kcal` };
    out.push({
      name, grams: round1(r.grams), kcal: round1(r.kcal), protein_g: round1(r.protein_g),
      carbs_g: round1(r.carbs_g), fat_g: round1(r.fat_g), confidence: Math.round(r.confidence * 100) / 100,
    });
  }
  return { ok: true, items: out };
}

/** What a model call gives back: why it stopped, and its text. */
export type ModelReply = { stop: string; text: string };
export type CallModel = () => Promise<ModelReply>;

export type ScanOutcome =
  | { ok: true; items: ScanItem[]; attempts: number }
  | { ok: false; reason: 'invalid' | 'refused' | 'api_error'; attempts: number; detail: string };

/**
 * Calls the model, validates, retries ONCE on invalid output, then gives up cleanly.
 * API errors are not retried here: the SDK already retries transient failures.
 */
export async function analyzeFood(call: CallModel): Promise<ScanOutcome> {
  let detail = '';
  for (let attempt = 1; attempt <= 2; attempt++) {
    let reply: ModelReply;
    try {
      reply = await call();
    } catch (e) {
      return { ok: false, reason: 'api_error', attempts: attempt, detail: e instanceof Error ? e.message : String(e) };
    }
    if (reply.stop === 'refusal') return { ok: false, reason: 'refused', attempts: attempt, detail: 'refusal' };
    const v = reply.stop === 'max_tokens' ? { ok: false as const, error: 'cut off (max_tokens)' } : validateScan(reply.text);
    if (v.ok) return { ok: true, items: v.items, attempts: attempt };
    detail = v.error;
  }
  return { ok: false, reason: 'invalid', attempts: 2, detail };
}

/** Friendly text for the app. The app then opens manual add. */
export function friendlyError(reason: string): string {
  switch (reason) {
    case 'rate_limited': return 'You have scanned a lot today. Add this meal by hand, or scan again later.';
    case 'bad_image': return 'That photo could not be read. Try a smaller, clearer photo, or add the meal by hand.';
    case 'refused': return 'We could not analyse this photo. Please add the meal by hand.';
    default: return 'We could not read this meal right now. Add the items by hand below.';
  }
}

// Magic bytes, so a renamed file can't pretend to be an image.
const SIGNATURES: Record<MediaType, (b: Uint8Array) => boolean> = {
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/png': (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  'image/webp': (b) => b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45,
};

/** Validates the decoded upload. Returns an error string, or null when fine. */
export function checkImage(bytes: Uint8Array, mediaType: unknown): string | null {
  if (!MEDIA_TYPES.includes(mediaType as MediaType)) return 'unsupported image type';
  if (bytes.length < 12) return 'image too small';
  if (bytes.length > MAX_IMAGE_BYTES) return 'image too large';
  if (!SIGNATURES[mediaType as MediaType](bytes)) return 'file is not the image type it claims';
  return null;
}
