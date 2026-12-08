import "@fontsource-variable/inter";
import "./style.css";
export const metadata = {
  title: "VoiceOps | Travel desk",
  description: "Multilingual voice support for disrupted journeys.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
