// Public, offline-safe instructions. Keep private values and actual trip data out.
export const topics = [
  {
    id: "start", title: "Create your first trip", tags: "getting started setup new dates country destination",
    steps: [
      "On All Trips, tap New Trip. Give it a name and add dates if you know them.",
      "Choose the destination, travel mode and currency. Check the defaults before saving.",
      "Open Journey → Settings → Cities → + City. Choose a matching result for local time and weather.",
    ],
  },
  {
    id: "invite", title: "Invite someone to a trip", tags: "friend family join share sharing member guest invitation link",
    steps: [
      "In Journey, tap the traveler pictures beside Add. The owner can tap Invite beside a friend, or Create invite link and send it privately.",
      "Friends have 14 days to accept or decline in All Trips. Cancel a pending invite in Trip members. A link works separately. Each traveler needs an approved account.",
      "Members share the schedule and expenses. Booking documents need separate access. Your Chat stays private. Revoke unused links in Trip members.",
    ],
  },
  {
    id: "friends", title: "Add or remove a friend", tags: "search display name friend request code cancel accept decline remove unfriend profile",
    steps: [
      "Open Profile → Friends. Search for their display name, check the picture and tap Add friend. Only approved travelers with active profiles can be found.",
      "They can accept or decline in All Trips, even before their first trip. Requests expire in 14 days. You can cancel a sent request in Profile → Friends.",
      "Friends can invite each other to trips. Removing a friend cancels pending direct invitations. To end access to an existing trip, the owner must remove that member separately.",
    ],
  },
  {
    id: "forward", title: "Forward a booking email", tags: "import tickets hotel flight train reservation confirmation verification verify sender address missing mail inbox",
    steps: [
      "Open Profile → Forwarding Emails. Verify the address you’ll send from. If you forwarded a message before verifying, send it again.",
      "In Journey, tap + beside Documents. Copy the address under Forward bookings to and forward the original email there.",
      "Choose the trip and approve the waiting email. The original and attachments stay in your private Documents.",
      "For itinerary plans, open Review documents → Save recommended. For tickets, open Wallet → Tickets and review the suggested files or links. Approving the email alone doesn’t save a ticket.",
    ],
  },
  {
    id: "import", title: "Import photos, files or a daily plan", tags: "handwritten notes camera screenshot HEIC scan documents upload itinerary Word Excel xlsx docx PDF Google Sheets Docs spreadsheet review bookings select all approve all recommended travelers dates",
    steps: [
      "Open Journey → Add → Import bookings. If you see Review documents instead, you already have items waiting. You can also tap + beside Documents.",
      "Add clear photos of individual pages, a PDF, .docx or .xlsx file, or paste text. Export Google Docs as Word or PDF and Google Sheets as Excel first. A shared link alone won’t work.",
      "Review up to 20 waiting documents or upload up to 8 sources at once. Remove sensitive details you don’t want the assistant to read.",
      "Flights start with you. If the passenger name differs, only the schedule is saved. Stays and ground travel start with Everyone. Check the travelers before saving.",
      "Save recommended adds ready plans and matching dates and cities together. Check flagged dates, duplicates and optional ideas separately. To choose yourself, tap Review first, then Save selected. Save up to 180 plans at once.",
    ],
  },
  {
    id: "review", title: "Fix or ignore an import", tags: "ignore undo skip remove wrong incorrect duplicate type missing year hotel spreadsheet workbook xlsx dates check-in checkout check out retry failed unfinished sections partial import documents",
    steps: [
      "Open Review documents. Tap Edit type & details to correct a booking. If a hotel appears as an activity, choose Hotel and check the dates.",
      "Check inferred checkouts against your bookings. A later stay can suggest the previous hotel’s end date. If a year is missing, check the starting year before tapping Apply.",
      "Tap Ignore to skip a row or Undo to bring it back before saving. In Review documents, finish with Save selected or Save ignored choices. The original stays in Documents.",
      "If a long plan is incomplete, tap Retry unfinished sections to keep the parts already read. For a one-time Import bookings preview, paste the missing section separately. Partial reviews leave trip and city dates unchanged.",
    ],
  },
  {
    id: "bookings", title: "Find or add flights, trains and stays", tags: "shortcuts booking lists hotel manual airline stations arrival overnight stay reservation passengers solo",
    steps: [
      "In Journey, tap Add and choose Flight, Train or Hotel. Use local dates and times at each end. Check the arrival date on overnight trips.",
      "Journey shows your flights, trains, stays and other transport. Food, coffee, events, sights and their backlog are shared.",
      "Open Flights and tap a traveler’s name to see their flights. A shared booking appears under each selected name. Edits apply to the same booking.",
      "Choose Everyone or individual travelers for the schedule. For another ticket on the same service, add a separate reservation. The booker controls who can see its confirmation and documents.",
      "Being on the schedule or having a seat does not grant ticket access. Removing access cannot erase downloaded files or immediately clear offline copies.",
      "Flights start with you, including imports. Trains, stays and other transport start with Everyone. Review the selection before saving.",
      "To see saved bookings, tap Flights, Trains or Stays just above the dates in Journey.",
    ],
  },
  {
    id: "backlog", title: "Save, schedule or move an activity", tags: "backlog ideas activities flexible stops reorder drag handle iPhone unscheduled day date time hotel calendar",
    steps: [
      "In Journey, tap Backlog → Add an activity. Pick a category, then tap a place suggestion to save it immediately. Or type a title and tap Add.",
      "Tap Schedule and choose a day. If you’ve added a hotel, look for the stay beside the date. Leave Time blank to keep the stop flexible.",
      "Drag a flexible stop by its handle to reorder it within the day. You can also tap ••• → Up or Down. For a timed stop, edit its time.",
      "Use ••• → To backlog on a flexible stop, or To backlog on a timed one. Changes to shared activities appear for everyone on the trip.",
    ],
  },
  {
    id: "nearby", title: "Find saved places near you", tags: "near me nearby backlog map pin maps link Google walking distance filters city category food coffee cafe restaurant",
    steps: [
      "Open Backlog and filter by type or city. Tap Near me to use your location once on this device. Tap it again to clear it.",
      "Places with saved pins show estimated distances. Use Update location after moving, or limit the list by estimated walking time.",
      "Tap Walk or Directions to open Maps without scheduling the stop. Check the route there. To fix a pin, edit the activity title and choose the correct place suggestion.",
    ],
  },
  {
    id: "drive", title: "Plan a drive", tags: "driving car road trip directions route legs map",
    steps: [
      "In Journey → Settings, set Travel to Driving and save.",
      "Tap Add → Activity and choose Travel. Enter a title, From and To. Use the departure city’s local date and time.",
      "Save one activity per driving day as stops become known. Open the map for directions and allow time for breaks.",
    ],
  },
  {
    id: "cities", title: "Add a city or fix its local time", tags: "time zone timezone country location dates reorder notes delete",
    steps: [
      "Open Journey → Settings → Cities. Tap + City or pick a city and tap Edit.",
      "Type the name and choose the correct search result. Check the region and time zone, add dates or notes, then save.",
      "To remove a city, open Edit and confirm Delete. Bookings and activities stay on the trip.",
    ],
  },
  {
    id: "reminders", title: "Set departure reminders", tags: "flight train alerts notifications iPhone",
    steps: [
      "Open Nippon HQ from the iPhone Home Screen. In Journey → Settings → Details, expand Departure reminders if available.",
      "Tap Turn on for this trip and allow notifications. Use the same setting to turn them off.",
      "Alerts cover eligible flights and Japanese train departures for you or everyone. Check the schedule yourself in case an alert is delayed.",
    ],
  },
  {
    id: "weather", title: "See weather in Journey", tags: "rain forecast city high low Celsius Fahrenheit units climate conditions",
    steps: [
      "Tap Weather at the top of Journey or beside a date. Choose a city to see the next seven local dates and rain chances. On transfer days, +1 means there’s another stop.",
      "A month marked avg shows historical averages. Stale readings are older forecasts. Use my location sends a rounded position only when tapped.",
      "In Profile, change Temperature or turn Show weather in Journey on or off for yourself. Journey → Weather still works when day forecasts are off.",
    ],
  },
  {
    id: "settings", title: "Change trip settings and preferences", tags: "leave by routes transfer estimates shared notes dates transport destination currency change walking transit",
    steps: [
      "Open Journey → Settings or tap the trip name → Trip Settings. Check travel mode and currency after changing the destination.",
      "Turn on Transit beside Weather for suggested routes between stops. It starts off and remembers your choice for this trip. Booked travel and map pins stay visible either way.",
      "Tap a route for Google Maps. For a timed stop, tap Leave by, enter travel time and how early to arrive, then tap Save estimate. Only you see this estimate.",
      "In Trip Preferences, enter a note and tap Share with everyone on this trip. Chat can use it. Keep private information out of shared notes.",
    ],
  },
  {
    id: "chat", title: "Use Chat to update the plan", tags: "reservation comparison restaurant booking screenshot assistant grok capabilities suggestions recommendations numbers follow up undo changes limits usage private delete clear history",
    steps: [
      "Ask for a few places, then say “add them all”, “just the first two” or “pick a Sapporo day”. Check the places and choose Backlog or a date. Tap Confirm to share them.",
      "Check other edits before tapping Confirm trip change. Use Undo to reverse a change. Attach a PDF, DOCX or XLSX to open document review.",
      "Send a reservation screenshot. Chat compares the schedule with Journey. Confirm a match, or tap Add to Journey or Adjust in Journey to review the details before saving.",
      "For a receipt, choose Save privately or Group expense. Creating a shared draft makes the whole photo visible to the trip.",
      "Send a ticket screenshot without a caption and review it before saving. The trash button clears your private chat, photos and summary. Tickets you saved in Wallet stay there.",
      "Open Profile → Your Grok usage for the last 24 hours. One reply can use several requests. Imports count too.",
    ],
  },
  {
    id: "tickets", title: "Save tickets from Chat, email or files", tags: "wallet trip add upload tickets screenshots screeny photos QR codes passes PDF concert museum admission boarding pass issuer link forwarded emails attachments",
    steps: [
      "Send a ticket screenshot in Chat with no caption. Check the name, date and suggested activity. Tap Save ticket for a private copy, or Edit to make changes.",
      "If Chat misses a ticket, tap your sent photo → Add as ticket. You can also open Journey → Wallet → Tickets → + Ticket for photos, PDFs or an issuer link.",
      "After approving a forwarded email, open Wallet → Tickets. Review possible tickets or tap Add from Documents. Check More tickets from this email for additional files. If a static QR appears only in the email, save a screenshot.",
      "For a changing barcode or an app-only pass, use the issuer’s live link or app. A screenshot can go stale. Links need internet.",
    ],
  },
  {
    id: "ticket-sharing", title: "Link, share or find tickets", tags: "saved tickets add attach boarding passes activity event itinerary journey edit group friend permission access private revoke QR multiple codes file past tickets gate",
    steps: [
      "In Wallet → Tickets, tap ••• beside your ticket. Choose Activity or tap Link on a suggested match, then save. Linking a ticket to a group activity doesn’t share the photo.",
      "In Chat, tap Edit on the preview. If there’s no match, Create shared activity opens a separate form. Save the activity, then save the ticket.",
      "To share, open ••• → Share with, select travelers and save. Each person can see the entire file, including every page. Save separate QR codes as separate files if each person needs only one.",
      "Tap View tickets on the Journey activity or open Wallet → Tickets. Swipe between files. Look under Past tickets for older dates.",
      "To stop sharing, deselect the traveler and save. Downloaded copies can remain. Offline copies can last up to seven days.",
    ],
  },
  {
    id: "wallet", title: "Keep receipts in your private Wallet", tags: "receipts receipt photo pictures purchase shopping total tax-free tax free customs QR offline personal price",
    steps: [
      "For personal purchases, open Journey → Wallet → Receipts → + Receipt. For a group split, use Expenses instead. Expense photos are visible to the trip.",
      "Save up to four photos per purchase. If a QR opens an online receipt, capture the receipt itself too. Add an optional amount or mark Tax-free purchase to find it later.",
      "Tap a receipt to zoom in. My total counts each priced purchase once and keeps currencies separate. Use Tax-free to filter the list.",
      "Check for Available offline or tap Save offline. Find your copies in Offline essentials → Open receipts. Anyone using the unlocked phone can view them for up to seven days. Receipts stay online if this trip uses an extra offline passphrase.",
    ],
  },
  {
    id: "expenses", title: "Log or split an expense", tags: "group shared costs money spending receipt photo draft dollars yen USD JPY tracker payment",
    steps: [
      "Choose USD or JPY in Trip Settings. In Expenses, type an amount and description and tap Draft, or add a receipt photo.",
      "Check the total, payer and shares before logging. Drafts and photos are visible to everyone on the trip.",
      "USD stays in Nippon HQ. Tracker delivery is only available for eligible yen expenses on a JPY trip.",
    ],
  },
  {
    id: "offline", title: "Prepare a trip for offline use", tags: "offline essentials airplane mode no internet wifi download passphrase refresh device copy expired wallet tickets QR",
    steps: [
      "While online, open Journey → Offline → Prepare this trip on the phone you’ll carry. Ticket images and PDFs start selected under Wallet tickets. Choose any other documents and QR images you need.",
      "Tap Save encrypted copy. Without an extra passphrase, anyone using the unlocked device can open it. A forgotten passphrase can’t be recovered.",
      "Test in airplane mode. Open Offline essentials, choose the trip and check Wallet tickets. Issuer links, changing codes, Chat and edits need a connection.",
      "Use Refresh online after changes. Recheck all selections because refresh replaces the copy. Trip copies last seven days. Japan Entry QR images last 24 hours.",
    ],
  },
  {
    id: "entry", title: "Find Japan Entry QR", tags: "visit japan web arrival immigration customs airport QR code",
    steps: [
      "Open Journey → Entry QR on a trip that includes Japan. Follow the Visit Japan Web instructions there.",
      "Check each traveler’s code before arrival. Offline QR images expire after 24 hours. Refresh and check them on this device before arrival.",
    ],
  },
  {
    id: "history", title: "Check or undo a trip change", tags: "history mistake restore accidentally delete wrong day",
    steps: [
      "Tap the trip name at the top, then History. Check who made the change and which items it affected.",
      "Use Undo when offered. If a later edit prevents undo, check the current itinerary before correcting it manually.",
    ],
  },
  {
    id: "motion", title: "See optional animations", tags: "motion animation reduced Daruma cat train windows scenery petals iPhone Safari accessibility",
    steps: [
      "Nippon HQ respects your device’s reduced motion preference. You can use everything with motion reduced.",
      "If you’re comfortable with animations on iPhone, open Settings → Accessibility → Motion and turn off Reduce Motion.",
      "Tap the Daruma in Profile to see it wobble. Look for passing scenery in the train windows the next time you sign in.",
    ],
  },
  {
    id: "phone", title: "Install on iPhone or fix a stale view", tags: "Safari home screen PWA app refresh reload update missing stuck sign in trouble troubleshooting",
    steps: [
      "In Safari, open Nippon HQ and tap Share → Add to Home Screen. Open the icon and sign in there too.",
      "If plans look outdated, reconnect and check the trip name and account. Reopen the app before entering anything twice.",
      "Refresh any offline copy separately. Avoid clearing website data if you rely on saved copies.",
    ],
  },
];

export function findTopic(id) {
  return topics.find(topic => topic.id === id);
}

export function searchTopics(query) {
  const words = query.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  if (query.trim() && !words.length) return [];
  const terms = words.filter(word => !/^(how|can|do|i|we|the|a|an|my|our|in|to|on|is|are|where|you|please|with|from|of|for|it|this|that|as)$/.test(word));
  // Rank the actual task above topics that only mention it in passing.
  return topics.flatMap(topic => {
    const title = topic.title.toLowerCase();
    const tags = topic.tags.toLowerCase();
    const steps = topic.steps.join(" ").toLowerCase();
    let score = 0;
    for (const term of terms) {
      if (title.includes(term)) score += 3;
      else if (tags.includes(term)) score += 2;
      else if (steps.includes(term)) score += 1;
      else return [];
    }
    return [{ topic, score }];
  }).sort((a, b) => b.score - a.score).map(row => row.topic);
}

// Fragments keep trip context out of HTTP requests and service worker cache keys.
export function safeTrip(id) {
  return typeof id === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(id) ? id : "";
}

export function bookingLinks(trip) {
  if (!safeTrip(trip)) return [];
  return ["Flights", "Trains", "Stays"].map(label => {
    const kind = label.toLowerCase();
    return { kind, label, href: "/trips/" + trip + "/" + kind };
  });
}

export function guideHref(trip, topic) {
  const params = new URLSearchParams();
  if (safeTrip(trip)) params.set("trip", trip);
  if (findTopic(topic)) params.set("topic", topic);
  return "/field-guide.html" + (params.size ? "#" + params : "");
}

// Only navigation. Never accept a URL, command or label from chat text or an action payload.
export function destination(id, trip, fromChat = false) {
  if (!findTopic(id)) return null;
  const base = safeTrip(trip) ? "/trips/" + trip : "";
  if ((id === "weather" && !base) || id === "motion") return { label: "My profile", href: "/profile" };
  if (id === "friends") return { label: "Friends", href: "/profile?section=friends" };
  if (id === "forward") return { label: "Forwarding Emails", href: "/profile?section=forwarding" +
    (base && fromChat ? "&return=" + encodeURIComponent(base + "/chat") : "") };
  if (id === "offline") return { label: "Offline essentials", href: "/offline.html" + (base ? "?trip=" + trip : "") };
  if (!base || id === "start" || id === "phone") return { label: "All Trips", href: "/" };
  const links = {
    cities: ["Cities", "?panel=cities"],
    reminders: ["Departure reminders", "?panel=reminders"],
    weather: ["Weather", "?panel=weather"],
    history: ["History", "?panel=history"],
    invite: ["Trip members", "?panel=members"],
    import: ["Review imports", "?panel=import"],
    review: ["Review imports", "?panel=import"],
    bookings: ["Add a booking", "?panel=add"],
    backlog: ["Backlog", "?jump=backlog"],
    nearby: ["Backlog", "?jump=backlog"],
    settings: ["Trip Settings", "?panel=settings"],
    drive: ["Trip Settings", "?panel=settings"],
    expenses: ["Expenses", "/expenses"],
    tickets: ["Tickets", "/wallet"],
    "ticket-sharing": ["Tickets", "/wallet"],
    wallet: ["Receipts", "/wallet?tab=receipts"],
    chat: ["Chat", "/chat"],
  };
  const [label, path] = links[id] ?? ["Journey", ""];
  return { label, href: base + path };
}
