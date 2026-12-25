import { NextResponse } from "next/server";

const GROK_LOGOUT = "https://cursor.com/api/auth/logout";

/** End the Grok session on the published host, then the next app visit is the entry screen. */
export async function GET(request: Request) {
  const published = (process.env.CURSOR_APP_ID ?? "").trim() !== "";
  if (!published) {
    return NextResponse.redirect(new URL("/unlock", request.url), 303);
  }
  return NextResponse.redirect(GROK_LOGOUT, 303);
}
