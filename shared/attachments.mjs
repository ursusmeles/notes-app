export const attachmentLimit = 20 * 1024 * 1024;
export const attachmentId = /^[a-f0-9]{64}$/;
export const attachmentTypes = Object.freeze({
  pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  odt: 'application/vnd.oasis.opendocument.text', rtf: 'application/rtf', txt: 'text/plain',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ods: 'application/vnd.oasis.opendocument.spreadsheet', csv: 'text/csv',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odp: 'application/vnd.oasis.opendocument.presentation',
});

export function attachmentType(name) {
  const ext = name.split('.').at(-1)?.toLowerCase();
  return ext && Object.hasOwn(attachmentTypes, ext) ? attachmentTypes[ext] : undefined;
}

export function validAttachment(file) {
  return !!file && typeof file.id === 'string' && attachmentId.test(file.id) &&
    typeof file.name === 'string' && file.name.length > 0 && file.name.length <= 180 &&
    !/[\\/\u0000-\u001f\u007f]/u.test(file.name) && !!file.type && attachmentType(file.name) === file.type &&
    Number.isSafeInteger(file.size) && file.size > 0 && file.size <= attachmentLimit;
}
