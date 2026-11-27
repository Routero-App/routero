import type { Metadata } from "next";
import "../styles/globals.css";
import { AppProvider } from "../context/AppProvider";
import { AppShell } from "../components/AppShell";

export const metadata: Metadata = {
  title: "Routero · Sales & Delivery",
  description: "Point of sale, customers, inventory, deliveries, and collections for distributors.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/icons/icon-192.png",
    apple: "/icons/icon-180.png",
  },
  openGraph: {
    title: "Routero · Sales & Delivery",
    description: "Point of sale, customers, inventory, deliveries, and collections for distributors.",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <AppProvider>
          <AppShell>{children}</AppShell>
        </AppProvider>
      </body>
    </html>
  );
}
