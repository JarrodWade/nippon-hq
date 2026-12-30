import { ClerkProvider } from "@clerk/nextjs";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { OfflineGuard } from "@/components/OfflineGuard";
import { SafeAreaInsets } from "@/components/SafeAreaInsets";
import { clerkConfigured, clerkPublishableKey } from "@/lib/clerk-keys";
import "./globals.css";

export const metadata: Metadata = {
  title: "Nippon HQ",
  description: "Trip companion for Japan",
  applicationName: "Nippon HQ",
  appleWebApp: {
    capable: true,
    title: "Nippon HQ",
    // Let the Home Screen shell reserve the status bar above the page.
    statusBarStyle: "default",
  },
  icons: {
    icon: [
      { url: "/icons/icon-192.png?v=ivory", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png?v=ivory", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png?v=ivory", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f2f2f7",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{var t=localStorage.getItem('nippon-hq:theme')==='dark'?'dark':'light';document.documentElement.dataset.theme=t;var m=document.querySelector('meta[name=\"theme-color\"]');if(m)m.setAttribute('content',t==='light'?'#f2f2f7':'#000000');}catch(e){}",
          }}
        />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta property="og:title" content="Nippon HQ" />
        <meta property="og:image" content="/og.jpg" />
        <meta property="og:image:type" content="image/jpeg" />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta name="twitter:card" content="summary_large_image" />
      </head>
      <body>
        <SafeAreaInsets />
        <OfflineGuard />
        {clerkConfigured() ? (
          <ClerkProvider publishableKey={clerkPublishableKey()} signInUrl="/unlock" signUpUrl="/unlock">
            {children}
          </ClerkProvider>
        ) : (
          children
        )}
      </body>
    </html>
  );
}
