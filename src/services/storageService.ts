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

/**
 * Upload a customer payment receipt screenshot into the PRIVATE `payment-receipts` bucket.
 * Returns the storage object path (e.g. `receipts/173...jpg`) so only admins can view via signed URL.
 */
export async function uploadPaymentReceipt(file: File): Promise<string> {
  if (!RECEIPT_MIME_TYPES.has(file.type)) {
    throw new Error('Please upload a receipt image in JPG, PNG, or WebP format.');
  }
  if (file.size > MAX_FILE_BYTES) {
    throw new Error('Receipt image must be smaller than 5 MB.');
  }

  const sb = requireSupabase();
  const ext = file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
  const objectPath = `receipts/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;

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
