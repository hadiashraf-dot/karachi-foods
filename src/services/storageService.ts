import { requireSupabase } from './supabase';

const BUCKET_NAME = 'menu-images';
const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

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

  const { error: uploadError } = await sb.storage.from(BUCKET_NAME).upload(fileName, file, {
    cacheControl: '3600',
    upsert: false,
    contentType: file.type,
  });

  if (uploadError) {
    throw new Error(uploadError.message || 'Image upload failed. Verify storage bucket policies.');
  }

  const { data } = sb.storage.from(BUCKET_NAME).getPublicUrl(fileName);
  if (!data?.publicUrl) {
    throw new Error('Unable to generate public image URL.');
  }

  return data.publicUrl;
}
