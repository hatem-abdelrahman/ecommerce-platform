import { BadRequestException, Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { mkdir, writeFile } from 'fs/promises';
import { join } from 'path';

export interface UploadedImageFile {
  mimetype: string;
  size: number;
  buffer: Buffer;
}

const ALLOWED_MIME_TYPES: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

@Injectable()
export class MediaService {
  private readonly uploadDir = join(process.cwd(), 'uploads');

  async saveProductImage(file?: UploadedImageFile): Promise<{ url: string }> {
    if (!file) {
      throw new BadRequestException('Image file is required');
    }

    const ext = ALLOWED_MIME_TYPES[file.mimetype];
    if (!ext) {
      throw new BadRequestException(
        'Unsupported image type. Allowed: JPEG, PNG, WebP',
      );
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      throw new BadRequestException('Image size must not exceed 5MB');
    }

    await mkdir(this.uploadDir, { recursive: true });
    const filename = `${randomUUID()}${ext}`;
    await writeFile(join(this.uploadDir, filename), file.buffer);

    return { url: `/uploads/${filename}` };
  }
}
