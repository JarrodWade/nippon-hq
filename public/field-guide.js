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
    id: "forward", title: "Forward a booking email", tags: "hotel flight train confirmation verification verify sender address missing mail inbox",
    steps: [
      "Open Profile → Forwarding Emails. Add your sending address and confirm it from your inbox. If you sent mail before verification, forward it again.",
      "In Journey, tap + beside Documents. Copy the address under Forward bookings to. Forward the confirmation there from your verified address.",
      "Review the waiting email, choose the trip and approve it. The email and attachments stay in your private Documents. Use Save recommended in Review documents to save the ready plans together.",
    ],
  },
  {
    id: "import", title: "Import photos, files or a daily plan", tags: "handwritten notes camera screenshot HEIC scan document upload itinerary Word Excel xlsx docx PDF Google Sheets Docs spreadsheet review booking retry failed sections select all approve all recommended travelers stay hotel date range year",
    steps: [
      "In Journey, tap Add → Import bookings or Review documents. Add a clear photo of each page, a PDF, a .docx or an .xlsx, or paste text. Remove private details before sending to the assistant.",
      "Export Google Docs or Sheets as Word, Excel or PDF first. A shared link alone won’t work. For an unreadable iPhone photo, try a screenshot.",
      "Tap Review. If hotel ranges omit the year, check the suggested year or enter the starting year, then tap Apply. For older activity rows choose Review as hotel or Edit type & details → Hotel.",
      "Flights default to you. If the passenger name differs, only the schedule is saved. Stays and ground travel default to Everyone. You can still change travelers.",
      "Tap Save recommended to save ready plans and matching dates and cities in one step. Undo reverses the itinerary changes. Use Review first and Save selected to make your own choices. Check unusual dates, duplicate bookings and optional ideas separately.",
      "Long Word and text PDF plans are read in sections. The app retries unfinished sections once when time and usage allow. Partial reviews leave trip and city dates unchanged. In Review documents, tap Retry unfinished sections to keep completed sections. For a partial Import bookings preview, paste the missing part separately.",
      "Review up to 20 waiting documents or upload 8 sources at once. Save up to 180 plans at a time. Original booking uploads stay with the uploader. Share a separate ticket file only with the people who should see its entire contents.",
    ],
  },
  {
    id: "bookings", title: "Find or add flights, trains and stays", tags: "shortcuts booking lists hotel manual tickets airline stations arrival overnight stay reservation passengers solo",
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
    id: "backlog", title: "Save an idea and schedule it", tags: "backlog activity activities place restaurant cafe unscheduled move date day",
    steps: [
      "Tap Journey → Add → Activity. Give it a title and leave Date empty to save it in Backlog.",
      "In Backlog, tap Schedule and choose a day. Leave Time blank for a flexible stop.",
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
    id: "settings", title: "Change trip settings and preferences", tags: "shared notes dates transport destination currency change walking transit",
    steps: [
      "Open Journey → Settings or tap the trip name → Trip Settings. Check travel mode and currency after changing the destination.",
      "Turn on Transit beside Weather in Journey for suggested routes. Tap a route for Maps or Leave by to estimate when to go for a timed stop. Transit starts off for each person on each trip. Booked travel and map pins stay visible either way.",
      "In Trip Preferences, enter a note and tap Share with everyone on this trip. Chat can use it. Keep private information out of shared notes.",
    ],
  },
  {
    id: "chat", title: "Use Chat to update the plan", tags: "assistant grok capabilities suggestions undo changes limits private",
    steps: [
      "Ask Chat for ideas or help with your itinerary. For a clear offer to save a place, reply yes or name the places and day.",
      "Review any confirmation prompt. Look for a saved result before assuming a change went through. Check Journey before retrying.",
      "Send a ticket screenshot without a caption. Tap Save ticket to keep a private copy in Wallet. Trip plan edits are shared. Log spending in Expenses.",
    ],
  },
  {
    id: "tickets", title: "Save and share tickets", tags: "wallet admission QR codes passes PDF concert museum entry boarding screenshot offline",
    steps: [
      "Send a screenshot in Chat and tap Save ticket. Edit lets you change the activity. If Chat misses a ticket, open the photo and tap Add as ticket.",
      "Open Journey → Wallet → Tickets. Tap + Ticket for photos, PDFs or an issuer link. After approving a forwarded email, review possible tickets in Wallet. Use a screenshot if the email only displays a remote image.",
      "Tap Link on a suggested activity or choose one yourself, then save. Open View tickets in Journey and swipe between files. Use ••• in Wallet to share a ticket. Each traveler you select sees the entire file or link, so save separate codes as separate files.",
      "In Offline essentials, prepare the trip and save the selected tickets. Test in airplane mode. Copies can remain readable for up to seven days after sharing ends. Changing codes need the issuer’s live link or app.",
    ],
  },
  {
    id: "wallet", title: "Keep a receipt private", tags: "wallet shopping purchase QR tax-free tax free customs receipts pictures offline",
    steps: [
      "Open Journey → Wallet → Receipts → + Receipt. Save up to four photos for one purchase. For a QR link, save a screenshot of the actual receipt too.",
      "Only you can see these purchases in the app. Tap a receipt to zoom in or edit its amount. Totals count each priced purchase once, grouped by currency.",
      "Use Save offline on your own phone. Check Offline essentials before leaving. Anyone using this unlocked device can open the copy for up to seven days after a refresh.",
    ],
  },
  {
    id: "expenses", title: "Log or split an expense", tags: "costs money spending receipt photo draft dollars yen USD JPY tracker payment",
    steps: [
      "Choose USD or JPY in Trip Settings. In Expenses, type an amount and description and tap Draft, or add a receipt photo.",
      "Check the total, payer and shares before logging. Drafts and photos are visible to everyone on the trip.",
      "USD stays in Nippon HQ. Tracker delivery is only available for eligible yen expenses on a JPY trip.",
    ],
  },
  {
    id: "offline", title: "Keep a trip available offline", tags: "no internet airplane plane wifi download passphrase refresh device copy",
    steps: [
      "While online, open Journey → Offline → Prepare this trip on the phone you’ll carry. Choose what to save, then tap Save encrypted copy.",
      "An extra passphrase cannot be recovered. Without one, anyone using your unlocked phone can open the copy.",
      "Test in airplane mode. Copies expire after 7 days. Revoked tickets may remain readable until the next successful online check or expiry. Use Refresh online after changes and reselect files and QR images. Chat and edits need a connection.",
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
  const terms = words.filter(word => !/^(how|can|do|i|we|the|a|an|my|our|in|to|on|is|where|you|please|with)$/.test(word));
  return topics.filter(({title, tags, steps}) => {
    const text = [title, tags, ...steps].join(" ").toLowerCase();
    return terms.every(word => text.includes(word));
  });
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
    bookings: ["Add a booking", "?panel=add"],
    backlog: ["Backlog", "?jump=backlog"],
    settings: ["Trip Settings", "?panel=settings"],
    drive: ["Trip Settings", "?panel=settings"],
    expenses: ["Expenses", "/expenses"],
    tickets: ["Tickets", "/wallet"],
    wallet: ["Receipts", "/wallet?tab=receipts"],
    chat: ["Chat", "/chat"],
  };
  const [label, path] = links[id] ?? ["Journey", ""];
  return { label, href: base + path };
}
