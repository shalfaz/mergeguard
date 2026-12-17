import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "MergeGuard — Pull Request Security",
  description: "Automated security and bug review for GitHub pull requests.",
  icons: {
    icon: "/logo/mergegaurd_favicon.jpg",
    shortcut: "/logo/mergegaurd_favicon.jpg",
    apple: "/logo/mergegaurd_favicon.jpg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
