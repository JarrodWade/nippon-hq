import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { clerkConfigured, clerkPublishableKey, clerkSecretKey } from "@/lib/clerk-keys";

const configured = clerkConfigured();

export default configured
  ? clerkMiddleware({
      publishableKey: clerkPublishableKey(),
      secretKey: clerkSecretKey(),
      signInUrl: "/unlock",
      signUpUrl: "/unlock",
    })
  : function proxy() {
      return NextResponse.next();
    };

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
    "/__clerk/(.*)",
  ],
};
