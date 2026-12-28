import "./globals.css";

export const metadata = {
  title: "QueryCraft · Text to SQL",
  description: "Ask your database in plain English",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
