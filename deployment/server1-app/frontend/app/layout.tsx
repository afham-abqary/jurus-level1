import "./globals.css";
import { Providers } from "./providers";
import { Nav } from "../components/Nav";
import { Footer } from "../components/Footer";

export const metadata = {
  title: "HealthConnect — Community Healthcare Platform",
  description: "National Community Healthcare Agency citizen portal",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>
          <Nav />
          <main className="container">{children}</main>
          <Footer />
        </Providers>
      </body>
    </html>
  );
}
