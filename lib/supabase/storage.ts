import { getSupabaseBrowserClient } from './client';

export type StorageBucket =
  | 'employee-documents'
  | 'attendance-files'
  | 'payroll-sheets'
  | 'payslips'
  | 'client-invoices';

export interface UploadOptions {
  bucket: StorageBucket;
  path: string;
  file: File | Blob;
  contentType?: string;
  upsert?: boolean;
}

export async function uploadFileToSupabase({
  bucket,
  path,
  file,
  contentType,
  upsert = false,
}: UploadOptions): Promise<{ path: string; publicUrl?: string; error?: string }> {
  const supabase = getSupabaseBrowserClient();

  const { data, error } = await supabase.storage.from(bucket).upload(path, file, {
    contentType: contentType || file.type,
    upsert,
  });

  if (error) {
    return { path: '', error: error.message };
  }

  const { data: publicUrlData } = supabase.storage.from(bucket).getPublicUrl(data.path);

  return {
    path: data.path,
    publicUrl: publicUrlData?.publicUrl,
  };
}

export async function getSignedDownloadUrl(
  bucket: StorageBucket,
  path: string,
  expiresInSeconds = 3600
): Promise<{ signedUrl?: string; error?: string }> {
  const supabase = getSupabaseBrowserClient();

  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, expiresInSeconds);

  if (error) {
    return { error: error.message };
  }

  return { signedUrl: data.signedUrl };
}

export async function deleteFileFromSupabase(
  bucket: StorageBucket,
  paths: string[]
): Promise<{ error?: string }> {
  const supabase = getSupabaseBrowserClient();

  const { error } = await supabase.storage.from(bucket).remove(paths);

  if (error) {
    return { error: error.message };
  }

  return {};
}
