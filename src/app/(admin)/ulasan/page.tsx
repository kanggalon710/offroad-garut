import type { Metadata } from "next";

import { UlasanAdminClient } from "@/components/admin/ulasan-client";

export const metadata: Metadata = {
  title: "Kelola Ulasan - Admin Offroad Garut",
  robots: { index: false },
};

export default function UlasanAdminPage() {
  return <UlasanAdminClient />;
}
