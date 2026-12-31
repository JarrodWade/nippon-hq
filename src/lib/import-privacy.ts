import type { ImportItem } from "./contract";

// Old waiting previews can still contain verbatim ticket lines. Shared
// activity fields never need a collection code or a reservation reference.
const ticketDetail = /(?:予約番号|引換票|引取番号|申込番号|整理番号|受付番号|発券番号|認証番号|座席|指定席|\bseat(?:s|ing)?\s*(?:[:#]|number|\d)|訂位代號|預訂編號|\b(?:confirmation|pnr|passcode|password|pin|voucher|reservation|pickup|pick[- ]up|booking|ticket|access|collection|redemption)\s*(?:number|no\.?|id|code|ref(?:erence)?|#|[:：])|\b(?:confirmation|pnr|passcode|password|pin)\s+[a-z0-9-]*\d)/i;

export function publicActivity(item: ImportItem): ImportItem {
  if (item.kind !== "idea" || item.category === "travel") return item;
  const code = item.confirmation?.trim().toLowerCase();
  const sensitive = (text: string) => ticketDetail.test(text.normalize("NFKC")) ||
    !!(code && text.toLowerCase().includes(code));
  // A label and its secret can be on different lines in old previews.
  const notes = sensitive(item.notes) ? "" : item.notes;
  const title = sensitive(item.title) ? "Event" : item.title;
  return {
    ...item, title, notes: title !== item.title ? "Check original: verify the event name." : notes,
    area: item.area && sensitive(item.area) ? null : item.area,
    city: item.city && sensitive(item.city) ? null : item.city,
    url: item.url && sensitive(item.url) ? null : item.url,
    confirmation: null, travelers: null, seat: null, car: null,
  };
}
