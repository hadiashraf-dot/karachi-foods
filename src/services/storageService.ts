import { requireSupabase } from './supabase';

const MENU_BUCKET = 'menu-images';
const RECEIPT_BUCKET = 'payment-receipts';
const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const RECEIPT_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export async function uploadImageToStorage(
  file: File,
  folder: 'menu' | 'categories' | 'branding'
): Promise<string> {
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    throw new Error('Please upload a valid image file (JPG, PNG, WebP, or GIF).');
  }
  if (file.size > MAX_FILE_BYTES) {
    throw new Error('Image file must be smaller than 5 MB.');
  }

  const sb = requireSupabase();
  const ext = file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
  const fileName = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;

  const { error: uploadError } = await sb.storage.from(MENU_BUCKET).upload(fileName, file, {
    cacheControl: '3600',
    upsert: false,
    contentType: file.type,
  });

  if (uploadError) {
    throw new Error(uploadError.message || 'Image upload failed. Verify storage bucket policies.');
  }

  const { data } = sb.storage.from(MENU_BUCKET).getPublicUrl(fileName);
  if (!data?.publicUrl) {
    throw new Error('Unable to generate public image URL.');
  }

  return data.publicUrl;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TRACKING_CODE_REGEX = /^DF-[0-9]+-[A-F0-9]{6,}$/i;
const RECEIPT_EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

/**
 * Upload a customer payment receipt screenshot into the PRIVATE `payment-receipts` bucket
 * under the validated order path `receipts/<restaurant_id>/<tracking_code>/<filename>`.
 * Must be called AFTER place_order succeeds so the storage policy can verify the order.
 */
export async function uploadPaymentReceipt(
  file: File,
  restaurantId: string,
  trackingCode: string
): Promise<string> {
  if (!RECEIPT_MIME_TYPES.has(file.type)) {
    throw new Error('Please upload a receipt image in JPG, PNG, or WebP format.');
  }
  if (file.size > MAX_FILE_BYTES) {
    throw new Error('Receipt image must be smaller than 5 MB.');
  }

  const cleanRestaurantId = restaurantId.trim().toLowerCase();
  const cleanTrackingCode = trackingCode.trim().toUpperCase();
  if (!UUID_REGEX.test(cleanRestaurantId)) {
    throw new Error('Invalid restaurant reference for receipt upload.');
  }
  if (!TRACKING_CODE_REGEX.test(cleanTrackingCode)) {
    throw new Error('Invalid order tracking code for receipt upload.');
  }

  const sb = requireSupabase();
  const ext = RECEIPT_EXT_BY_MIME[file.type] || 'jpg';
  const objectPath = `receipts/${cleanRestaurantId}/${cleanTrackingCode}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;

  const { error: uploadError } = await sb.storage.from(RECEIPT_BUCKET).upload(objectPath, file, {
    cacheControl: '3600',
    upsert: false,
    contentType: file.type,
  });

  if (uploadError) {
    throw new Error(
      uploadError.message ||
        'Receipt upload failed. Confirm the payment-receipts storage bucket migration has been applied.'
    );
  }

  return objectPath;
}

/**
 * Generate a short-lived signed URL for an admin to inspect a private payment receipt screenshot.
 */
export async function getPaymentReceiptSignedUrl(
  objectPath: string,
  expiresInSeconds = 300
): Promise<string> {
  const sb = requireSupabase();
  const { data, error } = await sb.storage
    .from(RECEIPT_BUCKET)
    .createSignedUrl(objectPath, expiresInSeconds);

  if (error || !data?.signedUrl) {
    throw new Error(error?.message || 'Unable to generate secure link for receipt preview.');
  }
  return data.signedUrl;
}
