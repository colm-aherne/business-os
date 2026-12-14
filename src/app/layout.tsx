import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: { default: "Ringly Manager", template: "%s · Ringly Manager" },
  description: "Run Ringly: leads, cold email, growth and sales in one place.",
  robots: { index: false, follow: false },
  // Opens full screen when added to an iPhone home screen.
  appleWebApp: { capable: true, title: "Ringly", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  themeColor: "#12262d",
  colorScheme: "dark",
  // Lets the app draw under the iPhone notch; the shell pads itself with safe-area insets.
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`dark ${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full bg-background text-foreground">
        <TooltipProvider delayDuration={300}>{children}</TooltipProvider>
        <Toaster theme="dark" position="bottom-right" />
      </body>
    </html>
  );
}
