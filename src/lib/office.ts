export const WORD = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export const EXCEL = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export const OFFICE_HELP = "Use a readable, unencrypted .docx or .xlsx up to 8 MB. For old, complex or scanned files, export a PDF or paste the plan.";
export function officeMime(name: string, type: string) {
  if (/\.docx$/i.test(name) || type === WORD) return WORD;
  if (/\.xlsx$/i.test(name) || type === EXCEL) return EXCEL;
  return null;
}
export function legacyOffice(name: string, type: string) {
  return /\.(doc|xls|docm|xlsm|xlsb)$/i.test(name) || /msword|ms-excel|macroenabled/i.test(type);
}
