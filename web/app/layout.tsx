import "@fontsource-variable/inter";
import "./style.css";
export const metadata = {
  title: "VoiceOps | Financial overview",
  description: "Explore the VoiceOps sample business ledger.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
