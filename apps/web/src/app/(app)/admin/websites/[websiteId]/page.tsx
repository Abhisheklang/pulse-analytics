import { WebsiteSettingsView } from "@/components/AccountScreens";
export default async function Page({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = await params;
  return <WebsiteSettingsView websiteId={websiteId} adminContext />;
}
