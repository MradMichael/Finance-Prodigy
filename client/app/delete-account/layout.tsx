import type { Metadata } from "next";

// App plan item 9: the page Google Play links to for deleting an account without the app.
export const metadata: Metadata = { title: "Delete your account · ESSA" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
