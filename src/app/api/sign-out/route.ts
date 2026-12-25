import { NextResponse } from "next/server";

/** End the Clerk session on the client sign-out page, then return to the email gate. */
export async function GET(request: Request) {
  return NextResponse.redirect(new URL("/sign-out", request.url), 303);
}
