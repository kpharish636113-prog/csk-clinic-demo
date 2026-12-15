import { BadRequestException } from '@nestjs/common';

export function validateStaffDataUrl(
  value: string | undefined,
  allowedMimeTypes: string[],
  maxBytes: number,
  label: string,
): void {
  if (!value) return;
  const match = /^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match || !allowedMimeTypes.includes(match[1])) {
    throw new BadRequestException(`${label} must be a supported image or PDF file.`);
  }
  const bytes = Buffer.from(match[2], 'base64');
  if (!bytes.length || bytes.toString('base64') !== match[2]) {
    throw new BadRequestException(`${label} contains invalid base64 data.`);
  }
  if (bytes.length > maxBytes) {
    throw new BadRequestException(`${label} must be smaller than ${Math.ceil(maxBytes / 1024 / 1024)} MB.`);
  }

  const matchesContent = match[1] === 'image/jpeg'
    ? bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
    : match[1] === 'image/png'
      ? [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, index) => bytes[index] === byte)
      : match[1] === 'image/webp'
        ? bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP'
        : bytes.toString('ascii', 0, 5) === '%PDF-';
  if (!matchesContent) {
    throw new BadRequestException(`${label} content does not match its file type.`);
  }
}
