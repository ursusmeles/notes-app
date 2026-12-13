export type Attachment = { id: string; name: string; type: string; size: number };
export const attachmentLimit: number;
export const attachmentId: RegExp;
export const attachmentTypes: Readonly<Record<string, string>>;
export function attachmentType(name: string): string | undefined;
export function validAttachment(file: unknown): file is Attachment;
