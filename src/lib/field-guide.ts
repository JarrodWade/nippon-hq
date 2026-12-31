import { findTopic } from "../../public/field-guide.js";

// Deliberately separate app instructions from travel research and write commands.
// A topic match alone (e.g. "hotel", "drive", "flight") is never enough.
export function guideTopic(text: string) {
  const question = text.toLowerCase().replaceAll("’", "'").trim()
    .replace(/^(?:hey|hi|please|hey grok|grok)[,!]?\s+/, "").replace(/[.!?]+$/, "");
  if (question.length > 200 || /[!?;\n]|https?:|\b(?:then|also|and (?:add|save|book|move|remove|delete))\b/.test(question)) return;
  if (/^(?:(?:show|open) (?:me )?(?:the )?)?(?:field guide|nippon hq help|app help)$/.test(question)) return "index";
  if (!/^(?:how (?:do (?:i|we)|can (?:i|we)|to|does|would i|should i)|where (?:do i|can i|should i|is|are)|can i|can you (?:show|tell|teach) me how|help(?: me)? (?:with|to|forward|import|upload)|i (?:need help|can'?t|want to know how)|why can'?t i)\b/.test(question)) return;
  const has = (pattern: RegExp) => pattern.test(question);
  // Booking management with a carrier and route planning are travel questions.
  if (has(/\b(?:save money|save on|luggage|baggage|upgrade|reschedule|boarding group|extra passenger|seat assignment)\b/)) return;
  if (has(/^(?:how (?:do i|can i|to)|can i) (?:get to|travel|walk|drive|fly|book|cancel|change my flight)\b/)) return;
  if (has(/\b(?:reduced? motion|(?:see|turn on|enable|show|restore) (?:the |app |nippon hq |daruma |train windows? )*animations?|daruma (?:move|animate)|train windows? (?:move|animate))\b/)) return "motion";
  if (has(/\b(?:add|edit|correct|remove|delete|reorder|manage) (?:a |my |the |this |new )*(?:city|cities)\b|\b(?:fix|change|correct)\b.*\btime ?zone\b|\bcities (?:in|on) (?:journey|my trip)\b/)) return "cities";
  if (has(/\b(?:departure reminders?|(?:train|flight) (?:alerts?|reminders?)|trip notifications?)\b/)) return "reminders";
  if (has(/\b(?:show|hide|enable|disable|turn on|turn off|find|see|change|open)\b.*\b(?:weather in journey|journey weather|weather (?:setting|display)|temperature units?)\b/)) return "weather";
  if (has(/\b(?:show|hide|enable|disable|toggle|turn on|turn off) (?:the )?(?:suggested )?(?:transit|routes between stops)(?: in journey)?$/)) return "settings";
  if (has(/\b(?:leave by|save (?:a |my |an )?(?:travel|transit) estimate|suggested transit)\b/) &&
      !has(/\b(?:airport|station|hotel|catch|flight|train)\b/)) return "settings";
  if (has(/\b(?:ignore|ignored|skip|skipped|wrong type|incorrect type|check[- ]?out|inferred|retry|resume)\b/) &&
      has(/\b(?:imports?|imported|documents?|sections?|uploads?|review|rows?)\b/)) return "review";
  if (has(/\b(?:year|date ranges?)\b.*\b(?:import|spreadsheet|workbook|xlsx)\b/)) return "review";
  if (has(/\b(?:undo|trip history)\b/)) return "history";
  if (has(/\bchat\b/) && has(/\b(?:reservations?|bookings?|receipts?|confirmations?)\b/) &&
      has(/\b(?:send|check|compare|upload|photo|screenshot)\b/)) return "chat";
  if (has(/\b(?:clear(?:ing)? (?:my |the )?chat|grok (?:usage|limit|requests)|chat (?:history|privacy|limits?))\b/)) return "chat";
  if (has(/\b(?:receipt wallet|my purchases|private receipts?|shopping receipts?|tax[- ]free receipts?)\b|\breceipts?\b.*\b(?:private|offline|wallet|tax[- ]free)\b/)) return "wallet";
  if (has(/\breceipts?\b/) && has(/\b(?:log|split|expenses?|group|payer|tracker)\b/)) return "expenses";
  if (has(/\b(?:save|store|keep|upload|add|photograph|find|open)\b.*\breceipts?\b/)) return "wallet";
  if (has(/\b(?:entry qr|japan qr|visit japan web)\b/) && has(/\b(?:find|open|save|upload|see|view|offline)\b/)) return "entry";
  if (has(/\b(?:tickets?|boarding pass(?:es)?)\b/) &&
      !has(/\b(?:ticket access|access to (?:a |my |the )?ticket|buy|book|price|cheap|discount|fare|refund|transfer|purchase|sell|reserve)\b/)) {
    if (has(/\b(?:offline|airplane mode|without (?:wifi|internet))\b/)) return "offline";
    if (has(/\bforward\b/)) return "forward";
    if (has(/\b(?:share|unshare|revoke|view|past)\b/) ||
        has(/\b(?:link|attach|add)\b.*\b(?:event|activity|journey|itinerary)\b/)) return "ticket-sharing";
    if (has(/\b(?:forwarded|emailed|screenshots?|screeny|rotating|dynamic|issuer|attachments?)\b/)) return "tickets";
    if (has(/\b(?:link|attach)\b/) ||
        has(/\b(?:where (?:are|is)|find|see)\b.*\b(?:my|saved|wallet|journey)\b/)) return "ticket-sharing";
    if (has(/\b(?:save|store|upload|import|open|keep|add|wallet|chat)\b/)) return "tickets";
  }
  if ((has(/\bforward(?:ed|ing)?\b/) && has(/\b(?:address|e?mails?|inbox|confirmations?|tickets?|bookings?|reservations?|hotel|flight|train|documents?)\b/)) ||
      has(/\bverif(?:y|ication)\b.*\b(?:e?mail|sender|address)\b/)) return "forward";
  if (has(/\b(?:select|approve|use|save)\b.*\brecommended\b.*\b(?:import|plans?|bookings?)\b/)) return "import";
  if (has(/\b(?:import(?:ed)?|upload(?:ed)?|scan|attach|review)\b/) &&
      has(/\b(?:files?|photos?|images?|plans?|itinerary|itineraries|documents?|bookings?|confirmations?|reservations?|hotels?|flights?|trains?|pdfs?|word|excel|sheets?|docs?|xlsx|docx|notes|screenshots?|boarding pass)\b/)) return "import";
  if (has(/\b(?:create|make|start|set up|add) (?:a |my |our )?(?:new |first )?trip\b/)) return "start";
  if (has(/\b(?:find|search for) (?:a |my |new )*friends?(?: by (?:display )?name| in (?:the )?(?:app|profile|nippon hq))?$/)) return "friends";
  if (has(/\b(?:friend code|friend request|(?:become|be) (?:a )?friends?|unfriend|friends in profile|(?:add|remove) (?:a |my |new )*friends?|friend search)\b/) &&
      !has(/\b(?:to|from) (?:the |my |a |this )?trip\b/)) return "friends";
  if (has(/\b(?:invite link|trip members|join (?:a |the )?trip|share (?:a |my |our |this |the )?trip)\b/) ||
      has(/\binvite\b/) && (has(/\b(?:trip|app|someone|people|member|friend|traveler)\b/) && !has(/\b(?:dinner|lunch|party|drinks)\b/))) return "invite";
  if (has(/\b(?:trip settings|trip preferences|shared notes)\b|\b(?:change|set|edit|update)\b.*\b(?:trip dates|trip currency|travel mode|destination country)\b/)) return "settings";
  if (has(/\b(?:use near me|update (?:my )?location in (?:the )?backlog|filter (?:my |the )?backlog)\b/) ||
      (has(/\b(?:backlog|saved places)\b/) && has(/\b(?:near me|nearby|walking distance|map pins?)\b/) &&
       has(/\b(?:show|find|filter|sort|use|see)\b/))) return "nearby";
  if (has(/\b(?:drag|reorder|move)\b.*\b(?:stops?|activities|flexible cards?)\b/)) return "backlog";
  if (has(/\bbacklog\b/) && !has(/\b(?:how (?:do|can) (?:i|we) (?:get|travel|walk|drive)|near|nearby|open now)\b/)) return "backlog";
  if (has(/\b(?:add|save|schedule|move)\b.*\b(?:activity|idea|activities|ideas)\b/)) return "backlog";
  if (has(/\b(?:add|enter|record|save)\b.*\b(?:drive|driving leg|road trip leg)\b|\bdriving mode\b/)) return "drive";
  if (has(/\b(?:grant|revoke|share|manage|give|remove)\b.*\b(?:ticket access|access to (?:a |my |the )?(?:ticket|reservation|booking)|booking access)\b/)) return "bookings";
  if (has(/\b(?:see|find|show|assign|edit|choose|change)\b.*\b(?:everyone's flights|all (?:the )?flights|flights in journey|flight passengers|travelers on (?:a |my |the )?flight)\b/)) return "bookings";
  if (has(/\b(?:add|enter|record|save) (?:a |an |the |my |our |this |new |another |return |existing |international )*(?:flight|train|stay|hotel|booking|reservation)\b/)) return "bookings";
  if (has(/\b(?:log|split|record|enter|upload|add)\b.*\b(?:expense|expenses|spending|receipt|costs)\b|\bexpenses tab\b/)) return "expenses";
  if (has(/\b(?:use (?:it |this )?offline|offline essentials|offline copy|offline mode)\b|\b(?:trip|journey|app|plans|nippon hq)\b.*\boffline\b|\boffline\b.*\btrip\b/)) return "offline";
  if (has(/\b(?:home screen|install (?:the app|nippon hq)|sign in to nippon hq)\b/)) return "phone";
  if (has(/\b(?:use chat|chat work|trip assistant work|use grok)\b/)) return "chat";
}

export function guideAnswer(text: string) {
  const id = guideTopic(text);
  if (!id) return;
  const topic = findTopic(id);
  return {
    text: topic ? topic.steps.map((step, i) => (i + 1) + ". " + step).join("\n") :
      "Search the Field Guide for step-by-step help with trips, bookings and expenses.",
    actions: [{ kind: "field-guide", itemId: id, label: "Field Guide" }],
    expenseId: null, isDemo: false,
  };
}
